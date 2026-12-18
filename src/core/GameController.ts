import * as THREE from "three";
import { Level } from "../world/Level";
import { Atmosphere } from "../world/Atmosphere";
import { PlayerController } from "../world/PlayerController";
import { InteractionManager } from "../world/InteractionManager";
import { SuspectFigure, ThothApparition, guardFigure } from "../world/Figures";
import { AudioManager } from "../audio/AudioManager";
import { Hud } from "../ui/Hud";
import { Cinematic } from "../ui/Cinematic";
import { EvidenceCard } from "../ui/EvidenceCard";
import { Notebook } from "../ui/Notebook";
import { InterrogationUI } from "../ui/Interrogation";
import { BoardUI } from "../ui/Board";
import { Archive } from "../ui/Archive";
import { Menu, loadSettings, type Settings } from "../ui/Menu";
import { h, show } from "../ui/dom";
import { api, ApiError, onToken, setToken, type EpisodeInfo, type ScriptLine } from "./api";
import { lang, onLang, t, tx } from "./i18n";
import { blankProgress, clearProgress, loadProgress, saveProgress, type Progress, type Stage } from "./Store";

/**
 * Runs the episode: EXPLORE → DISCOVER → COLLECT → INVESTIGATE → QUESTION → ANALYZE → CONCLUDE.
 * Owns the renderer, the world, and every overlay, and moves the player through the stages.
 */

const params = new URLSearchParams(location.search);
const DEBUG = params.has("debug") || params.has("e2e");
const FAST = params.has("fast");

export class GameController {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 300);
  private level!: Level;
  private atmo!: Atmosphere;
  private player!: PlayerController;
  private interactions!: InteractionManager;
  private suspect = new SuspectFigure();
  private guards = [guardFigure(), guardFigure()];
  private thoth!: ThothApparition;
  private audio = new AudioManager();
  private hud!: Hud;
  private cine!: Cinematic;
  private card!: EvidenceCard;
  private notebook!: Notebook;
  private interrogation!: InterrogationUI;
  private board!: BoardUI;
  private menu!: Menu;
  private archive!: Archive;
  /** Set by the capture hooks only. */
  private renderOff = false;
  /** While Thoth's stela stands, the player's own lamp is turned down so the stela's lamp lights the scene. */
  private lampScale = 1;
  private lampTarget = 1;
  private playOverlay!: HTMLElement;
  private episode!: EpisodeInfo;
  private settings: Settings = loadSettings();
  private progress: Progress = blankProgress();
  private aiMode: "live" | "offline" = "offline";
  private model: string | null = null;
  private stage: Stage = "menu";
  private clock = new THREE.Clock();
  private elapsed = 0;
  private cameraGoal: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private menuOrbit = 0;
  private busy = false;
  private errors: string[] = [];

  constructor(private container: HTMLElement) {}

  async boot() {
    const ui = document.getElementById("ui")!;
    // The server hands back an updated session token with every answer; keep it with the saved progress.
    onToken((t) => {
      if (!this.progress) return;
      this.progress.sessionId = t;
      saveProgress(this.progress);
    });
    try {
      const [health, episode] = await Promise.all([api.health(), api.episode()]);
      this.aiMode = health.ai;
      this.model = health.model;
      this.episode = episode;
    } catch {
      document.getElementById("loading")!.textContent = t("serverDown");
      throw new Error("server unreachable");
    }

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.settings.quality === "high" ? 1.5 : 1));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.append(this.renderer.domElement);
    this.scene.add(this.camera);

    this.level = new Level(this.settings.quality);
    this.scene.add(this.level.group);
    this.atmo = new Atmosphere(this.renderer, this.scene, this.camera, this.settings.quality);
    this.level.lampSpots.forEach((p, i) => this.atmo.addLamp(p, i === 2 ? 5 : 4, this.settings.quality === "high" && i !== 0));
    this.player = new PlayerController(this.camera, this.renderer.domElement, this.level);
    this.player.sensitivity = this.settings.sensitivity;
    this.player.onStep = (surface) => this.audio.sfx("step", surface);
    this.player.onLockChange = (locked) => this.onLockChange(locked);
    this.interactions = new InteractionManager(this.scene, this.atmo.flameTex);
    for (const ev of this.episode.evidence) {
      const p = this.level.anchors.get(ev.id);
      if (p) this.interactions.add({ id: ev.id, kind: "evidence", position: p, radius: 0.55, maxDistance: 2.8, enabled: true }, true);
    }
    this.interactions.add({ id: "npc", kind: "npc", position: this.level.npcSpot.clone().setY(0.9), radius: 0.7, maxDistance: 3.2, enabled: false }, false);

    this.suspect.group.position.copy(this.level.npcSpot);
    this.suspect.group.rotation.y = 0;
    this.guards.forEach((g, i) => {
      g.position.copy(this.level.guardSpots[i]);
      g.rotation.y = i ? -0.25 : 0.25;
    });
    this.thoth = new ThothApparition(this.atmo.flameTex);
    this.thoth.placeAt(this.level.thothSpot);
    this.scene.add(this.thoth.group);

    // Overlays.
    this.hud = new Hud(ui);
    this.cine = new Cinematic(ui);
    this.card = new EvidenceCard(ui);
    const titleById = (id: string) => tx(this.episode.evidence.find((e) => e.id === id)?.title);
    this.notebook = new Notebook(ui, () => this.progress.sessionId, lang, titleById);
    this.notebook.onClose = () => this.resumePlay();
    this.interrogation = new InterrogationUI(ui, {
      getSession: () => this.progress.sessionId,
      getLang: lang,
      audio: this.audio,
      episode: this.episode,
      voices: () => this.settings.voices && this.aiMode === "live",
      aiMode: () => this.aiMode,
      onEnd: () => void this.toBoard(),
      onNpc: (state, _emotion, broken) => {
        this.suspect.fear = state.fear;
        this.suspect.broken = broken;
      },
      onSpeak: (seconds) => this.suspect.speak(seconds),
      onTranscript: (entries) => {
        this.progress.transcript = entries;
        saveProgress(this.progress);
      },
    });
    this.board = new BoardUI(ui, () => this.progress.sessionId, lang, titleById);
    this.board.onPlacements = (p) => {
      this.progress.placements = p;
      saveProgress(this.progress);
    };
    this.board.onContinue = () => void this.toConclusion();
    this.menu = new Menu(ui, this.episode, this.settings);
    this.archive = new Archive(ui);
    this.archive.onStart = () => {
      this.archive.show(false);
      void this.newGame();
    };
    this.archive.onContinue = () => {
      this.archive.show(false);
      void this.continueGame();
    };
    this.archive.onBack = () => {
      this.archive.show(false);
      this.toMenu();
    };
    this.menu.onNew = () => this.openArchive();
    this.menu.onContinue = () => void this.continueGame();
    this.menu.onQuick = () => void this.quickInterrogation();
    this.menu.onResume = () => this.resumePlay();
    this.menu.onQuit = () => this.toMenu();
    this.menu.onSettings = (s) => this.applySettings(s);
    this.menu.onMusic = (on) => {
      this.audio.init();
      this.audio.setMusicEnabled(on);
      if (on && this.stage === "menu") this.audio.music("menu");
    };
    // Browsers only allow sound after the player's first click or key: start the title theme then.
    const unlockAudio = () => {
      removeEventListener("pointerdown", unlockAudio);
      removeEventListener("keydown", unlockAudio);
      this.audio.init();
      this.audio.setMusicEnabled(this.settings.music);
      if (this.stage === "menu") this.audio.music("menu");
    };
    addEventListener("pointerdown", unlockAudio);
    addEventListener("keydown", unlockAudio);
    this.menu.onLang = () => this.refreshLang();
    this.playOverlay = h("div", { class: "play-overlay hidden", "data-test": "play-overlay" }, h("div", { class: "play-inner", text: t("clickToPlay") }));
    this.playOverlay.addEventListener("click", () => this.player.lock());
    ui.append(this.playOverlay);
    onLang(() => this.refreshLang());

    this.bindKeys();
    addEventListener("resize", () => this.resize());
    addEventListener("error", (e) => this.errors.push(String(e.message)));
    document.getElementById("loading")?.remove();
    this.toMenu();
    this.renderer.setAnimationLoop(() => this.frame());
    if (DEBUG) this.exposeDebug();
  }

  // ───────────────────────────────── stages

  private toMenu() {
    this.stage = "menu";
    this.player.enabled = false;
    this.player.unlock();
    this.hud.visible(false);
    this.interrogation.close();
    this.board.close();
    this.menu.showPause(false);
    this.menu.showEnd(false);
    show(this.playOverlay, false);
    this.thoth.hide();
    this.lampTarget = 1;
    const saved = loadProgress();
    this.menu.showMain(true, !!saved && saved.stage !== "menu" && saved.stage !== "conclusion");
    this.menu.setAI(this.aiMode === "live" ? `${t("aiLive")} · ${this.model ?? ""}` : t("aiOffline"), this.aiMode === "live" ? "live" : "offline");
    this.placeSuspect(false);
    this.audio.music("menu");
  }

  private openArchive() {
    this.audio.init();
    this.audio.sfx("ui");
    const saved = loadProgress();
    this.menu.showMain(false);
    this.archive.show(true, !!saved && saved.stage !== "menu" && saved.stage !== "conclusion");
  }

  private async newGame() {
    if (this.busy) return;
    this.busy = true;
    this.audio.init();
    this.audio.sfx("ui");
    clearProgress();
    this.progress = blankProgress();
    setToken(null);
    try {
      const s = await api.session(lang());
      this.progress.sessionId = s.sessionId;
      this.aiMode = s.aiMode;
    } catch (e) {
      this.hud.toast(String((e as Error).message), "warn");
      this.busy = false;
      return;
    }
    for (const ev of this.episode.evidence) this.interactions.setEnabled(ev.id, true);
    this.menu.showMain(false);
    this.busy = false;
    await this.intro();
  }

  /**
   * Straight to the AI interrogation, for someone who has a minute to try it: the first three pieces of evidence are
   * already in the notebook, and the full investigation can still be played from the menu.
   */
  private async quickInterrogation() {
    if (this.busy) return;
    this.busy = true;
    this.audio.init();
    this.audio.sfx("ui");
    clearProgress();
    this.progress = blankProgress();
    setToken(null);
    const collected = this.episode.evidence.slice(0, this.episode.minEvidenceForInterrogation).map((e) => e.id);
    try {
      const s = await api.session(lang(), collected);
      this.progress.sessionId = s.sessionId;
      this.aiMode = s.aiMode;
    } catch (e) {
      this.hud.toast(String((e as Error).message), "warn");
      this.busy = false;
      return;
    }
    this.progress.collected = collected;
    this.progress.suspectArrived = true;
    for (const ev of this.episode.evidence) this.interactions.setEnabled(ev.id, !collected.includes(ev.id));
    this.menu.showMain(false);
    this.player.teleport(this.level.start.x, this.level.start.z + 4.5, Math.PI);
    this.busy = false;
    await this.startInterrogation();
  }

  private async continueGame() {
    const saved = loadProgress();
    if (!saved) return this.newGame();
    this.audio.init();
    this.progress = saved;
    setToken(saved.sessionId);
    let alive = false;
    if (saved.sessionId) {
      try {
        await api.evidence(saved.sessionId, lang());
        alive = true;
      } catch {
        alive = false;
      }
    }
    if (!alive) {
      setToken(null);
      const s = await api.session(lang(), saved.collected);
      this.progress.sessionId = s.sessionId;
      this.progress.interrogationStarted = false;
      this.progress.transcript = [];
      if (saved.stage === "interrogation" || saved.stage === "board") this.progress.stage = "explore";
      this.hud.toast(t("sessionLost"), "warn");
    }
    for (const ev of this.episode.evidence) this.interactions.setEnabled(ev.id, !this.progress.collected.includes(ev.id));
    this.menu.showMain(false);
    this.player.teleport(this.level.start.x, this.level.start.z + 4.5, Math.PI);
    this.placeSuspect(this.progress.suspectArrived || this.progress.collected.length >= this.episode.minEvidenceForInterrogation);
    if (this.progress.stage === "interrogation") return this.startInterrogation();
    if (this.progress.stage === "board") return this.toBoard();
    this.toExplore();
  }

  /** Story lines are voiced from recorded files, so they start the moment the line appears. */
  private voiceFor(l: ScriptLine): Promise<void> | null {
    if (!this.settings.voices || l.speaker === "caption" || !l.voice || lang() !== "ar") return null;
    return this.audio.playVoice(l.voice);
  }

  private async intro() {
    this.stage = "intro";
    this.progress.stage = "intro";
    saveProgress(this.progress);
    this.audio.music("explore");
    this.audio.ambience("night");
    const script = this.episode.script;
    // Cairo, 2026: the grandfather's book.
    for (const l of [...script.intro, ...script.briefing]) if (l.voice && this.settings.voices) void this.audio.preloadVoice(l.voice);
    this.cine.onSkip = () => this.audio.stopVoice();
    const r = await this.cine.play(script.intro, { voice: (l) => this.voiceFor(l), book: true, dark: true });
    // Thebes: the night forecourt of Nebamun's tomb. Thoth appears; the briefing.
    this.player.teleport(this.level.start.x, this.level.start.z, Math.PI, 0.12);
    this.cameraGoal = null;
    if (r !== "skipped") {
      this.audio.sfx("thoth");
      this.thoth.show();
      await this.cine.play(script.briefing, { voice: (l) => this.voiceFor(l) });
    }
    this.thoth.hide();
    this.toExplore();
  }

  private toExplore() {
    this.stage = "explore";
    this.progress.stage = "explore";
    saveProgress(this.progress);
    this.audio.music("explore");
    this.audio.ambience(this.level.kindAt(this.player.position.x, this.player.position.z) === "ext" ? "night" : "tomb");
    this.hud.visible(true);
    this.hud.setAI(this.aiMode, this.model);
    this.updateObjective();
    this.player.enabled = true;
    this.cameraGoal = null;
    show(this.playOverlay, !this.player.locked && !DEBUG);
    if (!DEBUG) this.player.lock();
  }

  private updateObjective() {
    const n = this.progress.collected.length;
    this.hud.setCounter(n, this.episode.evidence.length);
    this.hud.setObjective(n >= this.episode.minEvidenceForInterrogation ? t("objectiveQuestion") : t("objectiveFind"));
  }

  private placeSuspect(on: boolean) {
    const inScene = this.suspect.group.parent === this.scene;
    if (on && !inScene) {
      this.scene.add(this.suspect.group, ...this.guards);
      this.suspect.materialize();
    } else if (!on && inScene) {
      this.scene.remove(this.suspect.group, ...this.guards);
    }
    this.interactions.setEnabled("npc", on);
  }

  private async inspect(id: string) {
    const sid = this.progress.sessionId;
    if (!sid || this.busy) return;
    this.busy = true;
    try {
      const r = await api.collect(sid, id, lang());
      this.audio.sfx("discover");
      this.interactions.setEnabled(id, false);
      this.progress.collected = r.collected;
      saveProgress(this.progress);
      this.updateObjective();
      this.player.enabled = false;
      this.player.unlock();
      await this.card.open(r.evidence, (x) => tx(this.episode.evidence.find((e) => e.id === x)?.title));
      const hint = this.episode.script.evidenceHints[id];
      if (hint) {
        this.hud.remarkLine(tx({ ar: "تحوت", en: "Thoth" }), tx(hint));
        if (this.settings.voices && lang() === "ar") void this.audio.playVoice(`hint_${id}`);
      }
      if (r.canInterrogate && !this.progress.suspectArrived) {
        this.progress.suspectArrived = true;
        saveProgress(this.progress);
        this.placeSuspect(true);
        const line = this.episode.script.suspectArrives[0];
        setTimeout(() => {
          this.hud.remarkLine(tx({ ar: "تحوت", en: "Thoth" }), tx(line.text), 9000);
          const v = this.voiceFor(line);
          if (v) void v;
        }, 6800);
        this.hud.toast(t("objectiveQuestion"), "good");
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) await this.recoverSession();
      else this.hud.toast(String((e as Error).message), "warn");
    } finally {
      this.busy = false;
      if (this.stage === "explore") this.resumePlay();
    }
  }

  private async recoverSession() {
    setToken(null);
    const s = await api.session(lang(), this.progress.collected);
    this.progress.sessionId = s.sessionId;
    saveProgress(this.progress);
    this.hud.toast(t("sessionLost"), "warn");
  }

  private async startInterrogation() {
    const sid = this.progress.sessionId;
    if (!sid) return;
    this.stage = "interrogation";
    this.progress.stage = "interrogation";
    saveProgress(this.progress);
    this.player.enabled = false;
    this.player.unlock();
    show(this.playOverlay, false);
    this.hud.visible(false);
    this.placeSuspect(true);
    this.cameraGoal = { pos: new THREE.Vector3(11.0, 1.02, 9.85), look: new THREE.Vector3(11.0, 0.3, 8.4) };
    this.audio.music("interrogation");
    this.audio.ambience("tomb");
    let opening: string | null = null;
    let openingVoice: string | undefined;
    let state = { fear: 30, trust: 20, resolve: 70, suspicion: 55, cooperation: 25 };
    try {
      const r = await api.startInterrogation(sid, lang());
      opening = r.opening;
      openingVoice = r.openingVoice;
      state = r.state;
      this.aiMode = r.mode;
    } catch (e) {
      this.hud.toast(String((e as Error).message), "warn");
      this.toExplore();
      return;
    }
    const evidence = this.progress.collected.map((id) => ({ id, title: this.episode.evidence.find((e) => e.id === id)!.title }));
    const restore = this.progress.interrogationStarted ? this.progress.transcript : [];
    this.interrogation.open(evidence, opening, state, restore);
    if (!this.progress.interrogationStarted) {
      // Thoth's note goes in the record. It takes the caption only while his voice reads it; then the caption goes
      // back to the suspect's first words, as his own voice says them.
      const intro = this.voiceFor(this.episode.script.interrogationIntro[0]);
      this.interrogation.thoth(tx(this.episode.script.interrogationIntro[0].text), !!intro);
      void Promise.resolve(intro).then(() => {
        if (intro) this.interrogation.showLastLine();
        if (openingVoice && this.settings.voices && lang() === "ar") return this.audio.playVoice(openingVoice);
      });
      this.progress.interrogationStarted = true;
      saveProgress(this.progress);
    }
  }

  private async toBoard() {
    this.stage = "board";
    this.progress.stage = "board";
    saveProgress(this.progress);
    this.interrogation.close();
    this.audio.music("board");
    this.hud.visible(false);
    await this.board.open(this.progress.placements);
  }

  /** Stand Thoth's stela on the floor a couple of metres in front of the player, clear of the walls. */
  private placeThothAhead() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const at = (d: number) => new THREE.Vector3(this.camera.position.x + fwd.x * d, 0, this.camera.position.z + fwd.z * d);
    let spot = at(2.2);
    for (const d of [2.5, 2.2, 1.9, 2.8, 1.6]) {
      const c = at(d);
      if (!this.level.blocked(c.x, c.z, 0.62)) {
        spot = c;
        break;
      }
    }
    spot.y = this.level.floorAt(spot.x, spot.z);
    const ceil = this.level.ceilingAt(spot.x, spot.z);
    this.thoth.placeAt(spot, ceil == null ? Infinity : ceil - spot.y - 0.08);
  }

  /** Step back a little and look at the middle of the stela, so all of it is in frame. */
  private frameThoth() {
    const st = this.thoth.group.position;
    const target: [number, number, number] = [st.x, st.y + 0.95 * this.thoth.group.scale.y, st.z];
    const p = this.player.position;
    const away = new THREE.Vector3(p.x - st.x, 0, p.z - st.z);
    if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
    away.normalize();
    const back = { x: p.x + away.x * 0.6, z: p.z + away.z * 0.6 };
    const pts: [number, number][] = this.level.blocked(back.x, back.z, 0.32) ? [[p.x, p.z]] : [[p.x, p.z], [back.x, back.z]];
    void this.player.followPath(pts, 4.5, [target]);
  }

  private async toConclusion() {
    this.stage = "conclusion";
    this.progress.stage = "conclusion";
    saveProgress(this.progress);
    this.board.close();
    this.audio.music("end");
    this.placeThothAhead();
    this.thoth.show();
    this.lampTarget = 0.3;
    this.frameThoth();
    this.audio.sfx("thoth");
    await this.cine.play(this.episode.script.conclusion, { voice: (l) => this.voiceFor(l) });
    this.thoth.hide();
    this.lampTarget = 1;
    this.audio.sfx("page");
    this.menu.showEnd(true);
    clearProgress();
  }

  // ───────────────────────────────── input

  private bindKeys() {
    document.addEventListener("keydown", (e) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA";
      if (typing) return;
      if (e.code === "Tab") {
        e.preventDefault();
        if (this.stage !== "explore") return;
        if (this.notebook.isOpen) this.notebook.close();
        else this.openNotebook();
        return;
      }
      if (this.stage !== "explore" || this.card.isOpen || this.notebook.isOpen) return;
      if (e.code === "KeyE" && !e.repeat) {
        const f = this.interactions.focused;
        if (!f) return;
        if (f.kind === "evidence") void this.inspect(f.id);
        else void this.startInterrogation();
      } else if (e.code === "KeyF") {
        this.player.toggleLamp();
        this.audio.sfx("lamp");
      }
    });
    this.renderer.domElement.addEventListener("click", () => {
      if (this.stage === "explore" && !this.player.locked) this.player.lock();
    });
  }

  private openNotebook() {
    this.player.enabled = false;
    this.player.unlock();
    void this.notebook.open();
  }

  private resumePlay() {
    if (this.stage !== "explore") return;
    this.menu.showPause(false);
    this.player.enabled = true;
    if (!DEBUG) this.player.lock();
  }

  private onLockChange(locked: boolean) {
    if (this.stage !== "explore") return;
    show(this.playOverlay, !locked && !this.card.isOpen && !this.notebook.isOpen && !DEBUG);
    if (!locked && !this.card.isOpen && !this.notebook.isOpen && !this.busy && !DEBUG) {
      this.player.enabled = false;
      this.menu.showPause(true);
      show(this.playOverlay, false);
    } else if (locked) {
      this.menu.showPause(false);
      this.player.enabled = true;
    }
  }

  private applySettings(s: Settings) {
    this.audio.setVolume(s.volume);
    this.audio.setMusicEnabled(s.music);
    this.player.sensitivity = s.sensitivity;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, s.quality === "high" ? 1.5 : 1));
    this.resize();
  }

  private refreshLang() {
    this.hud.refreshLang();
    this.updateObjective();
    this.hud.setAI(this.aiMode, this.model);
    (this.playOverlay.firstChild as HTMLElement).textContent = t("clickToPlay");
  }

  private resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.atmo.setSize(innerWidth, innerHeight);
  }

  // ───────────────────────────────── frame

  private frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;
    if (this.stage === "menu") {
      this.menuOrbit += dt * 0.05;
      const x = 11 + Math.sin(this.menuOrbit) * 2.2;
      this.camera.position.set(x, 1.5, 1.2 + Math.cos(this.menuOrbit * 0.7) * 0.5);
      this.camera.lookAt(11, 1.4, 9);
    } else if (this.cameraGoal) {
      this.camera.position.lerp(this.cameraGoal.pos, Math.min(1, dt * 2.5));
      const m = new THREE.Matrix4().lookAt(this.camera.position, this.cameraGoal.look, new THREE.Vector3(0, 1, 0));
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      this.camera.quaternion.slerp(q, Math.min(1, dt * 2.5));
    } else {
      this.player.update(dt);
      if (this.stage === "explore") {
        const f = this.interactions.update(dt, this.camera);
        this.hud.setPrompt(
          f && !this.card.isOpen && !this.notebook.isOpen
            ? f.kind === "evidence"
              ? `[E] ${t("inspect")}: ${tx(this.episode.evidence.find((e) => e.id === f.id)?.title)}`
              : `[E] ${t("question")}: ${tx(this.episode.npc.name)}`
            : null,
        );
        const outside = this.level.kindAt(this.player.position.x, this.player.position.z) === "ext";
        this.audio.ambience(outside ? "night" : "tomb");
      }
    }
    if (this.stage !== "explore") this.interactions.update(dt, this.camera);
    this.suspect.lookAt(this.camera.position);
    this.suspect.update(dt);
    this.thoth.update(dt, this.camera);
    if (this.lampScale !== this.lampTarget) {
      const was = this.lampScale;
      this.lampScale += (this.lampTarget - this.lampScale) * Math.min(1, dt * 1.2);
      if (Math.abs(this.lampTarget - this.lampScale) < 0.01) this.lampScale = this.lampTarget;
      this.player.lamp.intensity *= this.lampScale / was;
    }
    this.atmo.update(dt, this.elapsed);
    if (!this.renderOff) this.atmo.render();
  }

  // ───────────────────────────────── test hooks (only with ?debug or ?e2e)

  private exposeDebug() {
    const self = this;
    (window as any).__LC = {
      get stage() {
        return self.stage;
      },
      get collected() {
        return [...self.progress.collected];
      },
      get focused() {
        return self.interactions.focused?.id ?? null;
      },
      get errors() {
        return [...self.errors];
      },
      get position() {
        return self.player.position.toArray();
      },
      get aiMode() {
        return self.aiMode;
      },
      get yaw() {
        return self.player.yaw;
      },
      get pointerLocked() {
        return self.player.locked;
      },
      /** What kind of space the player is standing in: ext, door, hall, tunnel, breach, king, queen. */
      get cell() {
        const p = self.player.position;
        return self.level.kindAt(p.x, p.z);
      },
      /** Stand 1.3 m from an evidence point (or the suspect) and look straight at it. */
      lookAt(id: string) {
        const target = id === "npc" ? self.level.npcSpot.clone().setY(0.9) : self.level.anchors.get(id)!;
        const candidates = [
          [1.3, 0],
          [-1.3, 0],
          [0, 1.3],
          [0, -1.3],
          [0.9, 0.9],
          [-0.9, 0.9],
          [0.9, -0.9],
          [-0.9, -0.9],
        ];
        for (const [dx, dz] of candidates) {
          const x = target.x + dx;
          const z = target.z + dz;
          if (self.level.blocked(x, z, 0.3)) continue;
          self.player.teleport(x, z, 0);
          const eye = self.camera.position.clone();
          const yaw = Math.atan2(-(target.x - eye.x), -(target.z - eye.z));
          const pitch = Math.atan2(target.y - eye.y, Math.hypot(target.x - eye.x, target.z - eye.z));
          self.player.teleport(x, z, yaw, pitch);
          return true;
        }
        return false;
      },
      walk(x: number, z: number) {
        self.player.teleport(x, z, Math.PI);
      },
      // ── capture helpers for filming the trailer (only with ?debug or ?e2e)
      /** Stand at [x, z] facing the given yaw/pitch (radians). */
      place(x: number, z: number, yaw: number, pitch = 0) {
        self.player.teleport(x, z, yaw, pitch);
      },
      /** Stand at [x, z] and look straight at the point [tx, ty, tz]. */
      aim(x: number, z: number, tx: number, ty: number, tz: number) {
        self.player.teleport(x, z, 0);
        const eye = self.camera.position.clone();
        const yaw = Math.atan2(-(tx - eye.x), -(tz - eye.z));
        const pitch = Math.atan2(ty - eye.y, Math.hypot(tx - eye.x, tz - eye.z));
        self.player.teleport(x, z, yaw, pitch);
      },
      /** Walk smoothly along floor points [x, z] in `seconds`, optionally looking at points [x, y, z]. */
      path(points: [number, number][], seconds: number, look?: [number, number, number][]) {
        return self.player.followPath(points, seconds, look);
      },
      get anchors() {
        return Object.fromEntries([...self.level.anchors].map(([k, v]) => [k, v.toArray()]));
      },
      get npcSpot() {
        return self.level.npcSpot.toArray();
      },
      /** Hide the on-screen HUD for clean shots. */
      hud(on: boolean) {
        document.body.classList.toggle("capture-clean", !on);
      },
      /** Hide cinematic subtitles and the skip button (the trailer adds its own titles). */
      subs(on: boolean) {
        document.body.classList.toggle("capture-nosubs", !on);
      },
      openArchive(page = 0) {
        self.openArchive();
        self.archive.go(page, true);
      },
      archivePage(page: number) {
        self.archive.go(page);
      },
      archiveAutoplay(ms = 1600) {
        self.archive.autoplay(ms);
      },
      /** Skip the 3D render while a full-screen page covers it (makes filming the UI much faster). */
      render(on: boolean) {
        self.renderOff = !on;
      },
      /** Replay the suspect's "materialise" effect (for filming his arrival). */
      materialize() {
        self.suspect.materialize();
      },
      /** Play the ending (Thoth appears in front of the camera). */
      ending() {
        return self.toConclusion();
      },
    };
    void FAST;
  }
}
