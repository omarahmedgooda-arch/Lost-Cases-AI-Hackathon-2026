import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";

/**
 * People of 1110 BC appear as "echoes": the memory the book reconstructs from the written record,
 * made of warm light and drifting sand rather than flesh. It is a deliberate style. The player is
 * inside a reconstruction, and the people in it are only as solid as the record that describes them.
 * Thoth appears as lines of gold drawn in the air.
 */

const UP = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Uniforms shared by every echo in the scene: time, the materialise sweep, and the floor height. */
const echo = { time: { value: 0 }, reveal: { value: 1 }, baseY: { value: 0 }, height: { value: 1.8 } };

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

interface EchoOpts {
  color: number;
  rim: number;
  base?: number;
  intensity?: number;
}

const ECHO_VERTEX = /* glsl */ `
  varying vec3 vN; varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** The materialise sweep: everything above a noisy line that rises from the floor is not built yet. */
const REVEAL_CUT = /* glsl */ `
  float h = (vW.y - uBaseY) / uHeight;
  float n = vnoise(vW * 11.0 + vec3(0.0, -uTime * 0.7, 0.0));
  float cut = h + n * 0.16 - (uReveal * 1.3 - 0.12);
  if (cut > 0.0) discard;
`;

/**
 * Writes the figure's nearest surface to the depth buffer (no colour), after the opaque scene.
 * The glowing pass then shades only that front surface, so the body reads as one form instead
 * of a stack of overlapping glass parts.
 */
function depthOnlyMaterial(side: THREE.Side) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: echo.time, uReveal: echo.reveal, uBaseY: echo.baseY, uHeight: echo.height },
    vertexShader: ECHO_VERTEX,
    fragmentShader: /* glsl */ `
      uniform float uTime, uReveal, uBaseY, uHeight;
      varying vec3 vN; varying vec3 vW;
      ${NOISE}
      void main() {
        ${REVEAL_CUT}
        gl_FragColor = vec4(0.0);
      }`,
    colorWrite: false,
    depthWrite: true,
    side,
  });
}

function addDepthPrepass(root: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const bySide = new Map<THREE.Side, THREE.ShaderMaterial>();
  for (const m of meshes) {
    const side = (m.material as THREE.Material).side;
    if (!bySide.has(side)) bySide.set(side, depthOnlyMaterial(side));
    const d = new THREE.Mesh(m.geometry, bySide.get(side)!);
    d.renderOrder = 5;
    m.renderOrder = 6;
    m.add(d);
  }
}

function echoMaterial(o: EchoOpts) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: echo.time,
      uReveal: echo.reveal,
      uBaseY: echo.baseY,
      uHeight: echo.height,
      uColor: { value: new THREE.Color(o.color) },
      uRim: { value: new THREE.Color(o.rim) },
      uBase: { value: o.base ?? 0.07 },
      uIntensity: { value: o.intensity ?? 1 },
      uFlicker: { value: 0 },
    },
    vertexShader: ECHO_VERTEX,
    fragmentShader: /* glsl */ `
      uniform float uTime, uReveal, uBaseY, uHeight, uBase, uIntensity, uFlicker;
      uniform vec3 uColor, uRim;
      varying vec3 vN; varying vec3 vW;
      ${NOISE}
      void main() {
        vec3 v = normalize(cameraPosition - vW);
        float facing = abs(dot(normalize(vN), v));
        float fres = pow(1.0 - facing, 2.4);
        ${REVEAL_CUT}
        float edge = smoothstep(-0.07, 0.0, cut) * step(uReveal, 0.995);
        float band = pow(0.5 + 0.5 * sin(vW.y * 46.0 - uTime * 2.4), 10.0);
        float grain = vnoise(vW * 70.0 + uTime * 1.3);
        float flick = 1.0 - uFlicker * (0.55 + 0.45 * sin(uTime * 27.0 + n * 9.0)) * 0.45;
        vec3 col = uColor * (uBase + band * 0.18 + grain * 0.06) + uRim * (fres * 1.35 + pow(fres, 6.0) * 1.2);
        col += uRim * edge * 2.4;
        gl_FragColor = vec4(col * uIntensity * flick, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Sand lifting off the figure: points scattered over its surface that rise and fade. */
function dustFor(root: THREE.Object3D, count: number, color: number, size = 9): THREE.Points {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()) as THREE.BufferGeometry;
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    parts.push(g);
  });
  const merged = mergeGeometries(parts);
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(merged)).build();
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const p = new THREE.Vector3();
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    sampler.sample(p);
    pos.set([p.x, p.y, p.z], i * 3);
    seed[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: echo.time, uReveal: echo.reveal, uHeight: echo.height, uColor: { value: new THREE.Color(color) }, uSize: { value: size * Math.min(2, window.devicePixelRatio || 1) }, uAmount: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSize, uReveal, uHeight;
      attribute float seed;
      varying float vA;
      void main() {
        float t = fract(uTime * (0.07 + seed * 0.11) + seed * 7.0);
        vec3 p = position;
        p.y += t * (0.07 + seed * 0.2);
        p.x += sin(uTime * 0.7 + seed * 40.0) * 0.03 * t;
        p.z += cos(uTime * 0.6 + seed * 31.0) * 0.03 * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (0.5 + seed) / max(0.3, -mv.z);
        float h = (modelMatrix * vec4(position, 1.0)).y / uHeight;
        vA = (1.0 - t) * smoothstep(0.0, 0.12, t) * step(h, uReveal * 1.2);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAmount;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c);
        if (d > 0.25) discard;
        gl_FragColor = vec4(uColor * smoothstep(0.25, 0.0, d) * vA * uAmount, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/** A limb segment with rounded ends and a slight muscle swell, from joint a to joint b. */
function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, mat: THREE.Material, bulge = 0.14): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const L = dir.length();
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 4; i++) {
    const t = (i / 4) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(t) * ra, -Math.cos(t) * ra * 0.8));
  }
  const N = 9;
  for (let i = 1; i < N; i++) {
    const t = i / N;
    pts.push(new THREE.Vector2(mix(ra, rb, t) * (1 + bulge * Math.sin(Math.PI * Math.pow(t, 0.75))), t * L));
  }
  for (let i = 4; i >= 0; i--) {
    const t = (i / 4) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(t) * rb, L + Math.cos(t) * rb * 0.8));
  }
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), mat);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

/** A body of revolution from a [radius, height] profile, optionally flattened front-to-back. */
function lathe(profile: [number, number][], mat: THREE.Material, sx = 1, sz = 1, seg = 24): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat);
  m.scale.set(sx, 1, sz);
  return m;
}

function blob(r: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), mat);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Head with jaw, nose, brow, ears and close-cropped hair; origin at the chin, face toward +z. */
function makeHead(skin: THREE.Material, hair: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const skull = lathe(
    [[0, 0], [0.028, 0.004], [0.05, 0.02], [0.066, 0.05], [0.075, 0.09], [0.082, 0.13], [0.086, 0.165], [0.083, 0.195], [0.07, 0.222], [0.042, 0.24], [0, 0.247]],
    skin, 0.88, 1.08,
  );
  skull.position.z = -0.006;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.05, 10), skin);
  nose.position.set(0, 0.112, 0.083);
  nose.rotation.x = Math.PI / 2 - 0.55;
  const brow = blob(0.05, skin, 1.25, 0.22, 0.38);
  brow.position.set(0, 0.148, 0.069);
  const lips = blob(0.022, skin, 1.3, 0.5, 0.6);
  lips.position.set(0, 0.058, 0.074);
  const earL = blob(0.024, skin, 0.45, 1.1, 0.8);
  const earR = earL.clone();
  earL.position.set(-0.077, 0.125, -0.006);
  earR.position.set(0.077, 0.125, -0.006);
  // Close-cropped hair: a closed shape that shows on the crown and the back of the head only.
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), hair);
  cap.scale.set(0.083, 0.078, 0.101);
  cap.position.set(0, 0.175, -0.025);
  g.add(skull, nose, brow, lips, earL, earR, cap);
  return g;
}

/** Torso from the base of the pelvis to the neck; origin at the pelvis floor, chest toward +z. */
function makeTorso(skin: THREE.Material, scale = 1): THREE.Mesh {
  const p: [number, number][] = [
    [0, 0], [0.09, 0.008], [0.14, 0.04], [0.152, 0.09], [0.146, 0.15], [0.132, 0.21], [0.138, 0.27], [0.152, 0.33],
    [0.163, 0.39], [0.168, 0.44], [0.165, 0.49], [0.146, 0.53], [0.105, 0.565], [0.06, 0.585], [0.05, 0.64], [0.046, 0.7], [0, 0.7],
  ];
  return lathe(p.map(([r, y]) => [r * scale, y * scale]), skin, 1.2, 0.68, 28);
}

/** Pleated linen kilt (shendyt): flares from the waist. */
function makeKilt(cloth: THREE.Material, top: number, bottom: number, length: number): THREE.Mesh {
  const prof: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    prof.push([mix(top, bottom, Math.pow(t, 0.8)), -t * length]);
  }
  prof.reverse();
  const m = lathe(prof, cloth, 1.15, 0.8, 36);
  (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
  return m;
}

const SKIN_GOLD = { color: 0x8a4a18, rim: 0xffb259, base: 0.06, intensity: 1 };
const CLOTH_GOLD = { color: 0xb08a5a, rim: 0xffe2a8, base: 0.09, intensity: 0.95 };

/**
 * Amenpanefer, kneeling on his heels with his hands bound in front of him.
 * He faces +z. Fear makes his echo flicker; when he gives up, his head drops and his light dims.
 */
export class SuspectFigure {
  readonly group = new THREE.Group();
  private torso = new THREE.Group();
  private head: THREE.Group;
  private mats: THREE.ShaderMaterial[] = [];
  private dust: THREE.Points;
  private t = 0;
  private revealTarget = 1;
  fear = 30;
  broken = false;
  private lookTarget = new THREE.Vector3();

  constructor() {
    const skin = echoMaterial(SKIN_GOLD);
    const cloth = echoMaterial(CLOTH_GOLD);
    const hair = echoMaterial({ color: 0x5a2c0c, rim: 0xd78a3a, base: 0.03, intensity: 0.8 });
    const rope = echoMaterial({ color: 0x5a3a18, rim: 0xd9a050, base: 0.05, intensity: 0.6 });
    this.mats.push(skin, cloth, hair, rope);

    // Legs folded under him: shins flat on the ground pointing back, thighs forward to the knees.
    for (const s of [-1, 1]) {
      const knee = V(0.11 * s, 0.075, 0.29);
      const ankle = V(0.1 * s, 0.065, -0.13);
      const hip = V(0.1 * s, 0.3, -0.04);
      this.group.add(limb(ankle, knee, 0.042, 0.052, skin, 0.22));
      this.group.add(limb(hip, knee, 0.078, 0.056, skin, 0.1));
      const foot = limb(ankle, V(0.1 * s, 0.035, -0.29), 0.036, 0.024, skin, 0.05);
      this.group.add(foot);
    }
    const kilt = makeKilt(cloth, 0.155, 0.24, 0.3);
    kilt.position.set(0, 0.42, 0.02);
    kilt.rotation.x = -0.75;
    this.group.add(kilt);

    this.torso.position.set(0, 0.24, -0.05);
    this.group.add(this.torso);
    this.torso.add(makeTorso(skin));
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.016, 8, 32), cloth);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.2, 0.7, 1);
    belt.position.y = 0.2;
    this.torso.add(belt);
    this.head = makeHead(skin, hair);
    this.head.position.set(0, 0.655, 0.012);
    this.torso.add(this.head);
    // Arms hang forward to hands bound in his lap.
    for (const s of [-1, 1]) {
      const shoulder = V(0.19 * s, 0.505, -0.005);
      const elbow = V(0.215 * s, 0.27, 0.07);
      const wrist = V(0.05 * s, 0.17, 0.22);
      const delt = blob(0.062, skin, 1, 1.05, 0.9);
      delt.position.copy(shoulder);
      this.torso.add(delt);
      this.torso.add(limb(shoulder, elbow, 0.052, 0.04, skin, 0.16));
      this.torso.add(limb(elbow, wrist, 0.04, 0.03, skin, 0.12));
      const hand = blob(0.036, skin, 0.75, 0.55, 1.25);
      hand.position.set(0.028 * s, 0.155, 0.245);
      hand.rotation.y = -0.6 * s;
      this.torso.add(hand);
    }
    for (let i = 0; i < 3; i++) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.005, 6, 18), rope);
      loop.position.set(-0.025 + i * 0.025, 0.17, 0.215);
      loop.rotation.y = Math.PI / 2;
      this.torso.add(loop);
    }
    const tail = limb(V(0, 0.16, 0.24), V(0.02, 0.06, 0.42), 0.006, 0.006, rope, 0);
    this.torso.add(tail);

    this.dust = dustFor(this.group, 650, 0xffb866, 6.5);
    addDepthPrepass(this.group);
    this.group.add(this.dust);
  }

  /** Build him out of the dark, from the ground up. */
  materialize() {
    echo.reveal.value = 0;
    this.revealTarget = 1;
  }

  lookAt(p: THREE.Vector3) {
    this.lookTarget.copy(p);
  }

  update(dt: number) {
    this.t += dt;
    echo.time.value += dt;
    echo.baseY.value = this.group.position.y;
    if (echo.reveal.value < this.revealTarget) echo.reveal.value = Math.min(this.revealTarget, echo.reveal.value + dt * 0.42);
    const flicker = Math.max(0, Math.min(1, (this.fear - 48) / 45)) * 0.8;
    for (const m of this.mats) {
      m.uniforms.uFlicker.value = flicker;
      m.uniforms.uIntensity.value += ((this.broken ? 0.7 : 1) - m.uniforms.uIntensity.value) * Math.min(1, dt);
    }
    const breathe = Math.sin(this.t * (this.fear > 60 ? 3.4 : 1.6)) * 0.012;
    this.torso.scale.set(1 + breathe * 0.4, 1 + breathe * 0.3, 1 + breathe);
    this.torso.position.x = this.fear > 55 ? (Math.random() - 0.5) * 0.0005 * (this.fear - 55) : 0;
    // Face the investigator; drop the head when he gives up.
    const local = this.group.worldToLocal(this.lookTarget.clone());
    const yaw = Math.atan2(local.x, local.z);
    const targetPitch = this.broken ? 0.5 : this.fear > 65 ? 0.2 : -0.06;
    this.head.rotation.y += (Math.max(-0.6, Math.min(0.6, yaw)) - this.head.rotation.y) * Math.min(1, 3 * dt);
    this.head.rotation.x += (targetPitch - this.head.rotation.x) * Math.min(1, 2 * dt);
    this.torso.rotation.x += ((this.broken ? 0.26 : 0.05) - this.torso.rotation.x) * Math.min(1, 1.5 * dt);
  }
}

/** A Medjay guard standing with his staff: a dimmer echo, so the suspect stays the centre of the scene. */
export function guardFigure(): THREE.Group {
  const g = new THREE.Group();
  const skin = echoMaterial({ ...SKIN_GOLD, intensity: 0.34, rim: 0xe09a55 });
  const cloth = echoMaterial({ ...CLOTH_GOLD, intensity: 0.3 });
  const hair = echoMaterial({ color: 0x4a2408, rim: 0xb06a2a, base: 0.03, intensity: 0.28 });
  const wood = echoMaterial({ color: 0x6a4420, rim: 0xffc27a, base: 0.1, intensity: 0.4 });
  for (const s of [-1, 1]) {
    const hip = V(0.095 * s, 0.9, 0);
    const knee = V(0.1 * s, 0.49, 0.02);
    const ankle = V(0.1 * s, 0.075, -0.01);
    g.add(limb(hip, knee, 0.075, 0.052, skin, 0.12));
    g.add(limb(knee, ankle, 0.05, 0.035, skin, 0.2));
    g.add(limb(ankle.clone().setZ(-0.04), V(0.1 * s, 0.03, 0.15), 0.035, 0.026, skin, 0.05));
  }
  const torso = makeTorso(skin, 1.04);
  torso.position.y = 0.82;
  g.add(torso);
  const kilt = makeKilt(cloth, 0.16, 0.23, 0.42);
  kilt.position.y = 1.03;
  g.add(kilt);
  const head = makeHead(skin, hair);
  head.position.set(0, 1.49, 0.012);
  g.add(head);
  for (const s of [-1, 1]) {
    const shoulder = V(0.2 * s, 1.345, 0);
    const delt = blob(0.064, skin, 1, 1.05, 0.9);
    delt.position.copy(shoulder);
    g.add(delt);
    // The right hand grips the staff at chest height; the left hangs at his side.
    const elbow = s > 0 ? V(0.28, 1.1, 0.06) : V(-0.23, 1.06, 0.0);
    const wrist = s > 0 ? V(0.27, 1.17, 0.2) : V(-0.24, 0.8, 0.03);
    g.add(limb(shoulder, elbow, 0.052, 0.041, skin, 0.16));
    g.add(limb(elbow, wrist, 0.041, 0.031, skin, 0.12));
    const hand = blob(0.036, skin, 0.8, 1.1, 0.7);
    hand.position.copy(wrist).add(V(0, -0.04, 0.01));
    g.add(hand);
  }
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 1.95, 10), wood);
  staff.position.set(0.27, 0.98, 0.21);
  g.add(staff);
  const dust = dustFor(g, 200, 0xd99a55, 5.5);
  addDepthPrepass(g);
  g.add(dust);
  return g;
}

/** Thoth as an emblem drawn in gold light: an ibis head beneath the moon's disc. */
export class ThothApparition {
  readonly group = new THREE.Group();
  private strokes: THREE.Mesh[] = [];
  private progress = 0;
  private target = 0;
  private t = 0;
  private halo: THREE.Sprite;

  constructor(glowTex: THREE.Texture) {
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.45), transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const P = (x: number, y: number) => new THREE.Vector3(x, y, 0);
    const outline = [
      P(-0.12, 0.0), P(-0.14, 0.25), P(-0.13, 0.45), P(-0.1, 0.62), P(0.0, 0.72), P(0.12, 0.7), P(0.2, 0.64),
      P(0.35, 0.58), P(0.5, 0.47), P(0.62, 0.33), P(0.7, 0.18), P(0.66, 0.2), P(0.57, 0.33), P(0.45, 0.45),
      P(0.28, 0.54), P(0.17, 0.56), P(0.1, 0.5), P(0.06, 0.35), P(0.05, 0.15), P(0.06, 0.0),
    ];
    const curve = new THREE.CatmullRomCurve3(outline, false, "catmullrom", 0.3);
    this.strokes.push(new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.008, 6, false), gold));
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 24), gold);
    eye.position.set(0.06, 0.62, 0);
    this.strokes.push(eye);
    const disc = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.008, 6, 64), gold);
    disc.position.set(0.02, 1.0, 0);
    this.strokes.push(disc);
    const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.008, 6, 64, Math.PI * 0.8), gold);
    crescent.position.set(0.02, 1.0, 0);
    crescent.rotation.z = Math.PI * 1.1;
    this.strokes.push(crescent);
    for (const s of this.strokes) {
      s.geometry.setDrawRange(0, 0);
      this.group.add(s);
    }
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc46b, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.scale.setScalar(2.4);
    this.halo.position.set(0.15, 0.55, -0.05);
    this.group.add(this.halo);
    this.group.visible = false;
  }

  show() {
    this.group.visible = true;
    this.target = 1;
  }

  hide() {
    this.target = 0;
  }

  update(dt: number, camera: THREE.Camera) {
    this.t += dt;
    this.progress += (this.target - this.progress) * Math.min(1, dt * (this.target ? 0.7 : 2));
    if (this.target === 0 && this.progress < 0.01) this.group.visible = false;
    for (const s of this.strokes) {
      const count = s.geometry.index ? s.geometry.index.count : s.geometry.getAttribute("position").count;
      s.geometry.setDrawRange(0, Math.floor(count * Math.min(1, this.progress * 1.2)));
    }
    (this.halo.material as THREE.SpriteMaterial).opacity = 0.28 * this.progress + Math.sin(this.t * 1.3) * 0.03 * this.progress;
    this.group.position.y = this.baseY + Math.sin(this.t * 0.8) * 0.05;
    const p = camera.getWorldPosition(new THREE.Vector3());
    this.group.rotation.y = Math.atan2(p.x - this.group.position.x, p.z - this.group.position.z);
  }

  baseY = 0;
  placeAt(v: THREE.Vector3) {
    this.group.position.copy(v);
    this.baseY = v.y;
  }
}
