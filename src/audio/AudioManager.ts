/**
 * Procedural sound: night wind, tomb hum, footsteps, discovery chimes, a restrained score,
 * and playback of Gemini TTS voice lines (raw 16-bit PCM).
 */

type Mood = "none" | "menu" | "explore" | "interrogation" | "board" | "end";

export class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private voiceBus!: GainNode;
  private ambienceNodes: AudioNode[] = [];
  private musicTimer: number | null = null;
  private heartTimer: number | null = null;
  private voiceSrc: AudioBufferSourceNode | null = null;
  private tensionLevel = 0;
  private volume = 0.8;
  private mood: Mood = "none";
  private musicOn = true;
  /** The title-screen theme (Lyria), looped; the procedural score covers the rest of the game. */
  private themeBuf: AudioBuffer | null = null;
  private themeLoading: Promise<void> | null = null;
  private themeSrc: AudioBufferSourceNode | null = null;
  private themeGain: GainNode | null = null;

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = 0.35;
    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = 0.7;
    this.voiceBus = c.createGain();
    this.voiceBus.gain.value = 1;
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.voiceBus.connect(this.master);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  private noiseBuffer(seconds = 2, brown = true): AudioBuffer {
    const c = this.ctx!;
    const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  ambience(kind: "none" | "night" | "tomb") {
    if (!this.ctx) return;
    const c = this.ctx;
    for (const n of this.ambienceNodes) {
      try {
        (n as AudioScheduledSourceNode).stop?.();
      } catch {
        /* already stopped */
      }
      n.disconnect();
    }
    this.ambienceNodes = [];
    if (kind === "none") return;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(4);
    src.loop = true;
    const filt = c.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = kind === "night" ? 520 : 240;
    const g = c.createGain();
    g.gain.value = kind === "night" ? 0.16 : 0.1;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = c.createGain();
    lfoGain.gain.value = kind === "night" ? 220 : 60;
    lfo.connect(lfoGain).connect(filt.frequency);
    src.connect(filt).connect(g).connect(this.sfxBus);
    src.start();
    lfo.start();
    this.ambienceNodes.push(src, filt, g, lfo, lfoGain);
    if (kind === "tomb") {
      const hum = c.createOscillator();
      hum.frequency.value = 55;
      const hg = c.createGain();
      hg.gain.value = 0.035;
      hum.connect(hg).connect(this.sfxBus);
      hum.start();
      this.ambienceNodes.push(hum, hg);
    }
  }

  private tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType, bus: GainNode, attack = 0.02) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(gain, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(bus);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  /** Music on or off (the speaker button on the title screen); voices and sounds are not affected. */
  setMusicEnabled(on: boolean) {
    this.musicOn = on;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, 0.2);
    if (this.mood === "menu") {
      if (on) void this.startTheme();
      else this.stopTheme();
    }
  }

  private async loadTheme() {
    if (this.themeBuf || !this.ctx) return;
    if (!this.themeLoading) {
      this.themeLoading = (async () => {
        try {
          const r = await fetch("/media/music/menu_theme.mp3");
          this.themeBuf = await this.ctx!.decodeAudioData(await r.arrayBuffer());
        } catch {
          /* no theme: the title screen stays quiet */
        }
      })();
    }
    await this.themeLoading;
  }

  private async startTheme() {
    await this.loadTheme();
    if (!this.ctx || !this.themeBuf || this.mood !== "menu" || this.themeSrc || !this.musicOn) return;
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(this.master);
    const src = c.createBufferSource();
    src.buffer = this.themeBuf;
    // The file is already cross-faded into itself; skip the encoder's few milliseconds at each end.
    src.loop = true;
    src.loopStart = 0.03;
    src.loopEnd = this.themeBuf.duration - 0.03;
    src.connect(g);
    src.start(c.currentTime + 0.05, 0.03);
    g.gain.setTargetAtTime(0.5, c.currentTime, 0.9);
    this.themeSrc = src;
    this.themeGain = g;
  }

  private stopTheme() {
    if (!this.ctx || !this.themeSrc || !this.themeGain) return;
    const c = this.ctx;
    this.themeGain.gain.cancelScheduledValues(c.currentTime);
    this.themeGain.gain.setTargetAtTime(0, c.currentTime, 0.35);
    this.themeSrc.stop(c.currentTime + 1.8);
    this.themeSrc = null;
    this.themeGain = null;
  }

  music(mood: Mood) {
    if (!this.ctx || mood === this.mood) return;
    this.mood = mood;
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (mood !== "menu") this.stopTheme();
    if (mood === "none") return;
    if (mood === "menu") {
      void this.startTheme();
      return;
    }
    // D, F, A, C, E: a low, unresolved colour; a sparse pluck from a Phrygian-flavoured scale.
    const chords: Record<Exclude<Mood, "none">, number[][]> = {
      menu: [[73.4, 110, 146.8, 174.6], [65.4, 98, 130.8, 164.8]],
      explore: [[73.4, 110, 155.6], [69.3, 103.8, 146.8]],
      interrogation: [[61.7, 92.5, 123.5], [58.3, 87.3, 116.5]],
      board: [[73.4, 110, 146.8, 185], [82.4, 123.5, 164.8, 196]],
      end: [[73.4, 110, 146.8, 220], [87.3, 130.8, 174.6, 261.6]],
    };
    const scale = [293.7, 311.1, 370, 392, 440, 466.2, 523.3];
    let step = 0;
    const play = () => {
      const c = this.ctx!;
      const now = c.currentTime + 0.05;
      const chord = chords[mood as Exclude<Mood, "none">][step % 2];
      for (const f of chord) this.tone(f, now, 7.5, 0.05, "sine", this.musicBus, 2.2);
      if (mood !== "interrogation") {
        for (let i = 0; i < 3; i++) if (Math.random() < 0.55) this.tone(scale[Math.floor(Math.random() * scale.length)] / (Math.random() < 0.5 ? 2 : 1), now + 1 + i * 1.9, 2.2, 0.035, "triangle", this.musicBus, 0.01);
      }
      step++;
    };
    play();
    this.musicTimer = window.setInterval(play, 7000);
  }

  /** Heartbeat during the interrogation, faster as his fear rises. */
  tension(level: number) {
    this.tensionLevel = level;
    if (!this.ctx) return;
    if (level <= 0) {
      if (this.heartTimer) window.clearTimeout(this.heartTimer);
      this.heartTimer = null;
      return;
    }
    if (this.heartTimer) return;
    const beat = () => {
      if (!this.ctx || this.tensionLevel <= 0) {
        this.heartTimer = null;
        return;
      }
      const now = this.ctx.currentTime;
      const vol = 0.05 + this.tensionLevel * 0.12;
      this.tone(55, now, 0.18, vol, "sine", this.sfxBus, 0.005);
      this.tone(50, now + 0.22, 0.16, vol * 0.7, "sine", this.sfxBus, 0.005);
      this.heartTimer = window.setTimeout(beat, 1300 - this.tensionLevel * 650);
    };
    beat();
  }

  sfx(name: "step" | "discover" | "ui" | "page" | "reveal" | "thoth" | "lamp", surface = "") {
    if (!this.ctx) return;
    const c = this.ctx;
    const now = c.currentTime;
    if (name === "step") {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuffer(0.2, false);
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = surface === "ext" ? 900 : surface === "tunnel" ? 500 : 700;
      f.Q.value = 1.2;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.2);
    } else if (name === "discover") {
      [587.3, 880, 1174.7].forEach((f, i) => this.tone(f, now + i * 0.09, 1.8, 0.06, "sine", this.sfxBus, 0.01));
    } else if (name === "reveal") {
      [146.8, 220, 293.7, 440].forEach((f, i) => this.tone(f, now + i * 0.06, 3, 0.05, "triangle", this.sfxBus, 0.3));
    } else if (name === "thoth") {
      [440, 659.3, 880, 1318.5].forEach((f, i) => this.tone(f, now + i * 0.25, 4, 0.03, "sine", this.sfxBus, 0.8));
    } else if (name === "page") {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuffer(0.4, false);
      const f = c.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 2000;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.08, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start(now);
    } else if (name === "lamp") {
      this.tone(220, now, 0.15, 0.04, "square", this.sfxBus, 0.005);
    } else {
      this.tone(660, now, 0.08, 0.03, "sine", this.sfxBus, 0.003);
    }
  }

  /** Plays raw 16-bit little-endian PCM from Gemini TTS. Resolves when the line ends. */
  playPCM(base64: string, sampleRate: number): Promise<void> {
    if (!this.ctx) return Promise.resolve();
    this.stopVoice();
    const bin = atob(base64);
    const n = Math.floor(bin.length / 2);
    const buf = this.ctx.createBuffer(1, n, sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
      if (v >= 32768) v -= 65536;
      d[i] = v / 32768;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voiceBus);
    this.voiceSrc = src;
    return new Promise((resolve) => {
      src.onended = () => resolve();
      src.start();
    });
  }

  stopVoice() {
    try {
      this.voiceSrc?.stop();
    } catch {
      /* not playing */
    }
    this.voiceSrc = null;
  }

  private voiceCache = new Map<string, Promise<AudioBuffer | null>>();

  /** Fetch and decode a pre-recorded voice line once; later plays start instantly. */
  preloadVoice(id: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return Promise.resolve(null);
    let p = this.voiceCache.get(id);
    if (!p) {
      const ctx = this.ctx;
      p = fetch(`/media/voice/${id}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
      this.voiceCache.set(id, p);
    }
    return p;
  }

  /** Play a pre-recorded line (voices are recorded in advance, so there is no waiting on an AI service). */
  async playVoice(id: string): Promise<void> {
    if (!this.ctx) return;
    const buf = await this.preloadVoice(id);
    if (!buf || !this.ctx) return;
    this.stopVoice();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voiceBus);
    this.voiceSrc = src;
    this.duck(true);
    await new Promise<void>((resolve) => {
      src.onended = () => resolve();
      src.start();
    });
    if (this.voiceSrc === src) this.voiceSrc = null;
    this.duck(false);
  }

  /** Lower the music while someone speaks. */
  private duck(on: boolean) {
    if (!this.ctx || !this.musicBus) return;
    const g = this.musicBus.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(!this.musicOn ? 0 : on ? 0.12 : 0.35, this.ctx.currentTime, on ? 0.08 : 0.6);
  }
}
