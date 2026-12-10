import * as THREE from "three";

/**
 * Procedural, tileable surface textures (albedo + normal + roughness), generated on the GPU-less CPU at load.
 * No third-party image assets are needed, so there are no licensing questions for these surfaces.
 */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
}

/** Periodic value noise, so textures tile without seams. */
function makeNoise(seed: number) {
  const r = rng(seed);
  const table = new Float32Array(256 * 256);
  for (let i = 0; i < table.length; i++) table[i] = r();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number, period: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const w = (a: number, b: number) => table[(((a % period) + period) % period) * 256 + (((b % period) + period) % period)];
    const a = w(xi, yi);
    const b = w(xi + 1, yi);
    const c = w(xi, yi + 1);
    const d = w(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

function fbm(noise: ReturnType<typeof makeNoise>, u: number, v: number, base: number, octaves: number) {
  let sum = 0;
  let amp = 0.5;
  let freq = base;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u * freq, v * freq, freq);
    amp *= 0.5;
    freq *= 2;
  }
  return sum;
}

interface Built {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

function build(size: number, fn: (u: number, v: number, x: number, y: number) => { r: number; g: number; b: number; h: number; rough: number }, normalStrength = 2): Built {
  const albedo = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const height = new Float32Array(size * size);
  const rough = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = fn(x / size, y / size, x, y);
      const i = y * size + x;
      albedo[i * 4] = p.r * 255;
      albedo[i * 4 + 1] = p.g * 255;
      albedo[i * 4 + 2] = p.b * 255;
      albedo[i * 4 + 3] = 255;
      height[i] = p.h;
      const rv = Math.max(0, Math.min(1, p.rough)) * 255;
      rough[i * 4] = rv;
      rough[i * 4 + 1] = rv;
      rough[i * 4 + 2] = rv;
      rough[i * 4 + 3] = 255;
    }
  }
  const normal = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * normalStrength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * normalStrength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      normal[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      normal[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal[i + 3] = 255;
    }
  }
  const tex = (data: Uint8ClampedArray<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.flipY = false;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(albedo, true), normalMap: tex(normal, false), roughnessMap: tex(rough, false) };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Theban limestone bedrock: pale, banded, hewn, with occasional cracks. For the tunnel and the courtyard cliffs. */
export function rockTexture(size = 512): Built {
  const n = makeNoise(11);
  const n2 = makeNoise(23);
  const n3 = makeNoise(37);
  return build(size, (u, v) => {
    const big = fbm(n, u, v, 4, 5);
    const strata = Math.sin((v * 22 + big * 3.2) * Math.PI) * 0.5 + 0.5;
    const ridge = 1 - Math.abs(fbm(n2, u, v, 6, 4) - 0.5) * 2;
    const patch = clamp01((fbm(n3, u, v, 3, 3) - 0.52) * 6);
    const crack = Math.pow(ridge, 28) * patch;
    const pits = Math.pow(clamp01(fbm(n3, u + 0.37, v + 0.11, 16, 3) * 1.7 - 0.6), 2);
    const h = big * 0.8 + strata * 0.12 - crack * 0.35 - pits * 0.7;
    const tone = mix(0.6, 0.84, clamp01(big * 1.1)) - crack * 0.16 - strata * 0.05 - pits * 0.14;
    return { r: tone * 0.95, g: tone * 0.86, b: tone * 0.7, h, rough: 0.9 + crack * 0.1 };
  }, 2.6);
}

/** A soft, irregular stain for decals (ash, soot): colour with a noisy radial alpha falloff. */
export function stainTexture(rgb: [number, number, number], size = 256, seed = 5): THREE.Texture {
  const n = makeNoise(seed);
  const data = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const d = Math.hypot(u - 0.5, v - 0.5) * 2;
      const wob = fbm(n, u, v, 4, 4);
      const a = clamp01((1 - d / (0.55 + wob * 0.6)) * 1.6) * (0.55 + fbm(n, u + 0.3, v, 16, 3) * 0.6);
      const i = (y * size + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = clamp01(a) * 235;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Plastered chapel wall with a faded, damaged painted register. v runs from the floor (0) to 3 m (1). */
export function plasterTexture(size = 512): Built {
  const n = makeNoise(7);
  const n2 = makeNoise(31);
  return build(size, (u, v) => {
    const grain = fbm(n, u, v, 8, 4);
    const damage = fbm(n2, u, v, 3, 4);
    const fallen = damage > 0.62 ? clamp01((damage - 0.62) * 12) : 0; // patches where plaster fell away
    let r = 0.86, g = 0.79, b = 0.66;
    const vy = 1 - v; // 0 at the floor
    // A faded painted band between ~1.1 m and ~2.1 m: ochre, red-brown and grey-blue panels, deliberately illegible.
    if (vy > 0.37 && vy < 0.7) {
      const panel = Math.floor(u * 6);
      const palette = [
        [0.72, 0.52, 0.3],
        [0.62, 0.36, 0.26],
        [0.5, 0.56, 0.6],
        [0.74, 0.6, 0.36],
        [0.6, 0.42, 0.3],
        [0.52, 0.58, 0.58],
      ][panel % 6];
      const fade = 0.35 + grain * 0.25;
      r = mix(r, palette[0], fade);
      g = mix(g, palette[1], fade);
      b = mix(b, palette[2], fade);
      const border = Math.abs(vy - 0.37) < 0.008 || Math.abs(vy - 0.7) < 0.008 ? 0.6 : 0;
      r = mix(r, 0.3, border * 0.5);
      g = mix(g, 0.24, border * 0.5);
      b = mix(b, 0.2, border * 0.5);
    }
    if (vy < 0.12) {
      r *= 0.8;
      g *= 0.76;
      b *= 0.7;
    } // dado darkened by dust
    const dirt = grain * 0.18;
    r = mix(r - dirt, 0.6, fallen);
    g = mix(g - dirt, 0.53, fallen);
    b = mix(b - dirt, 0.43, fallen);
    return { r, g, b, h: grain * 0.25 - fallen * 0.6, rough: 0.85 + fallen * 0.1 };
  }, 2);
}

/** Dressed limestone blocks with mortar joints. For the royal burial chambers. */
export function masonryTexture(size = 512): Built {
  const n = makeNoise(5);
  const n2 = makeNoise(41);
  return build(size, (u, v) => {
    const rows = 4;
    const row = Math.floor(v * rows);
    const offset = row % 2 ? 0.5 : 0;
    const cols = 3;
    const bx = (u * cols + offset) % 1;
    const by = (v * rows) % 1;
    const joint = Math.min(bx, 1 - bx) * 3.2 < 0.035 || Math.min(by, 1 - by) < 0.035;
    const blockId = Math.floor(u * cols + offset) * 13 + row * 7;
    const tint = (Math.sin(blockId * 12.9898) * 43758.5453) % 1;
    const wear = fbm(n, u, v, 6, 5);
    const pits = Math.pow(fbm(n2, u, v, 24, 2), 6) * 2;
    const tone = 0.7 + Math.abs(tint) * 0.08 + wear * 0.12 - pits * 0.2;
    if (joint) return { r: 0.42, g: 0.37, b: 0.3, h: -0.6, rough: 1 };
    return { r: tone * 0.98, g: tone * 0.9, b: tone * 0.76, h: wear * 0.3 - pits, rough: 0.78 + wear * 0.12 };
  }, 2.2);
}

/** Desert floor and tomb debris: sand, grit and small stones. */
export function floorTexture(size = 512): Built {
  const n = makeNoise(17);
  const n2 = makeNoise(59);
  return build(size, (u, v) => {
    const dunes = fbm(n, u, v, 3, 5);
    const grit = fbm(n2, u, v, 48, 2);
    const stones = Math.pow(clamp01(fbm(n2, u + 0.3, v, 10, 3) * 1.6 - 0.6), 2) * 3;
    const tone = 0.55 + dunes * 0.25 + grit * 0.08 - stones * 0.12;
    return { r: tone * 0.95, g: tone * 0.83, b: tone * 0.64, h: dunes * 0.4 + grit * 0.1 + stones * 0.6, rough: 0.95 };
  }, 1.6);
}

/** Charred coffin wood with surviving specks of gold leaf. */
export function charredTexture(size = 256): Built {
  const n = makeNoise(73);
  return build(size, (u, v) => {
    const grain = Math.sin((u * 40 + fbm(n, u, v, 4, 4) * 6) * Math.PI);
    const cracks = Math.pow(Math.abs(Math.sin((u * 7 + v * 31 + fbm(n, u, v, 3, 3) * 4) * Math.PI)), 30);
    const gold = fbm(n, u * 3.1, v * 3.1, 16, 2) > 0.72 ? 1 : 0;
    if (gold) return { r: 0.78, g: 0.6, b: 0.22, h: 0.2, rough: 0.35 };
    const tone = 0.09 + (grain * 0.5 + 0.5) * 0.07 - cracks * 0.05;
    return { r: tone + cracks * 0.12, g: tone, b: tone * 0.9, h: grain * 0.2 - cracks * 0.6, rough: 0.92 };
  }, 3);
}

/** Sun-dried mud brick for the ruined pyramid on the hill. */
export function mudbrickTexture(size = 256): Built {
  const n = makeNoise(97);
  return build(size, (u, v) => {
    const rows = 8;
    const row = Math.floor(v * rows);
    const bx = (u * 4 + (row % 2) * 0.5) % 1;
    const by = (v * rows) % 1;
    const joint = bx < 0.04 || by < 0.08;
    const erosion = fbm(n, u, v, 5, 4);
    const tone = 0.33 + erosion * 0.12;
    if (joint) return { r: 0.24, g: 0.19, b: 0.15, h: -0.4, rough: 1 };
    return { r: tone * 1.05, g: tone * 0.86, b: tone * 0.66, h: erosion * 0.4, rough: 0.97 };
  }, 2);
}

/** Linen for kilts and wraps. */
export function linenTexture(size = 128): Built {
  const n = makeNoise(5);
  return build(size, (u, v) => {
    const weave = (Math.sin(u * 220) * Math.sin(v * 220)) * 0.04;
    const stain = fbm(n, u, v, 3, 3) * 0.12;
    const tone = 0.82 + weave - stain;
    return { r: tone, g: tone * 0.95, b: tone * 0.86, h: weave, rough: 0.95 };
  }, 1);
}
