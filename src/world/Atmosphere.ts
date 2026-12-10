import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/** Night sky, oil lamps, dust in the air, and the film look (bloom, vignette, grain). */

function glowTexture(inner: string, outer: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, outer);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Lamp {
  readonly group = new THREE.Group();
  readonly light: THREE.PointLight;
  private flame: THREE.Sprite;
  private base: number;
  private seed = Math.random() * 100;

  constructor(position: THREE.Vector3, intensity: number, shadows: boolean, flameTex: THREE.Texture) {
    const clay = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.9 });
    const bowlProfile = [new THREE.Vector2(0.0, 0), new THREE.Vector2(0.07, 0.005), new THREE.Vector2(0.1, 0.03), new THREE.Vector2(0.11, 0.05), new THREE.Vector2(0.1, 0.055)];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 16), clay);
    bowl.castShadow = false;
    bowl.receiveShadow = true;
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 6), new THREE.MeshStandardMaterial({ color: 0x2a1d12 }));
    wick.position.set(0.06, 0.06, 0);
    this.flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: 0xffc27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flame.scale.set(0.22, 0.34, 1);
    this.flame.position.set(0.06, 0.15, 0);
    this.light = new THREE.PointLight(0xffa955, intensity, 9, 2);
    this.light.position.set(0.06, 0.25, 0);
    this.light.castShadow = shadows;
    if (shadows) {
      this.light.shadow.mapSize.set(512, 512);
      this.light.shadow.bias = -0.002;
      this.light.shadow.radius = 4;
    }
    this.base = intensity;
    this.group.add(bowl, wick, this.flame, this.light);
    this.group.position.copy(position);
  }

  update(t: number) {
    const n = Math.sin(t * 9.1 + this.seed) * 0.05 + Math.sin(t * 23.7 + this.seed * 2) * 0.04 + Math.sin(t * 3.3 + this.seed) * 0.05;
    this.light.intensity = this.base * (0.9 + n);
    this.flame.scale.set(0.2 + n * 0.2, 0.32 + n * 0.5, 1);
  }
}

export class Atmosphere {
  readonly composer: EffectComposer;
  readonly lamps: Lamp[] = [];
  readonly flameTex = glowTexture("rgba(255,240,200,1)", "rgba(255,140,40,0.6)");
  private dust: THREE.Points;
  private dustBase: Float32Array;
  private grade: ShaderPass;
  private bloom: UnrealBloomPass;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    quality: "high" | "low",
  ) {
    scene.background = new THREE.Color(0x05070c);
    scene.fog = new THREE.FogExp2(0x0a0806, 0.055);
    scene.add(new THREE.HemisphereLight(0x2b3a5c, 0x1a120b, 0.5));
    scene.add(this.sky());

    const moon = new THREE.DirectionalLight(0x9fb4ff, 0.55);
    moon.position.set(-6, 20, -8);
    moon.target.position.set(11, 0, 3);
    moon.castShadow = quality === "high";
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.camera.left = -14;
    moon.shadow.camera.right = 14;
    moon.shadow.camera.top = 14;
    moon.shadow.camera.bottom = -14;
    moon.shadow.bias = -0.001;
    scene.add(moon, moon.target);

    // Dust motes hanging in the lamp light.
    const count = quality === "high" ? 700 : 300;
    const pos = new Float32Array(count * 3);
    const volumes = [
      [6.5, 15.5, 0.2, 2.9, 7.2, 12.8],
      [7.2, 14.8, -1.5, 1.4, 21.2, 26.8],
      [12.2, 15.8, -1.4, 1.6, 13.2, 20.0],
    ];
    for (let i = 0; i < count; i++) {
      const v = volumes[i % volumes.length];
      pos[i * 3] = v[0] + Math.random() * (v[1] - v[0]);
      pos[i * 3 + 1] = v[2] + Math.random() * (v[3] - v[2]);
      pos[i * 3 + 2] = v[4] + Math.random() * (v[5] - v[4]);
    }
    this.dustBase = pos.slice();
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ size: 0.018, map: glowTexture("rgba(255,235,200,0.9)", "rgba(255,200,140,0.3)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd9a8, opacity: 0.55 }),
    );
    scene.add(this.dust);

    // Film look.
    const size = renderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === "high" ? 4 : 0 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.6, 0.82);
    this.bloom.enabled = quality === "high";
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 1.15 }, uGrain: { value: 0.045 }, uFade: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain; uniform float uFade; varying vec2 vUv;
        float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          vec2 d = vUv - 0.5;
          float v = smoothstep(0.85, 0.2, length(d) * uVignette);
          c.rgb *= mix(0.35, 1.0, v);
          c.rgb += (rand(vUv * 913.0 + uTime) - 0.5) * uGrain;
          c.rgb = mix(c.rgb, c.rgb * vec3(1.04, 0.99, 0.92), 0.6);
          c.rgb *= 1.0 - uFade;
          gl_FragColor = c;
        }`,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  private sky(): THREE.Object3D {
    const group = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(120, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {},
        vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: `varying vec3 vP; void main(){ float h = clamp(vP.y, 0.0, 1.0);
          vec3 zen = vec3(0.012,0.02,0.045); vec3 hor = vec3(0.07,0.075,0.11);
          vec3 c = mix(hor, zen, pow(h, 0.45));
          vec3 moonDir = normalize(vec3(-0.35, 0.55, -0.75));
          c += vec3(0.12,0.13,0.18) * pow(max(dot(vP, moonDir), 0.0), 40.0);
          gl_FragColor = vec4(c, 1.0); }`,
      }),
    );
    dome.position.set(11, 0, 10);
    group.add(dome);
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random();
      const v = Math.random() * 0.9 + 0.08;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(v);
      pos[i * 3] = 11 + 110 * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = 110 * Math.cos(phi);
      pos[i * 3 + 2] = 10 + 110 * Math.sin(phi) * Math.sin(theta);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.45, color: 0xdfe6ff, transparent: true, opacity: 0.85, fog: false, sizeAttenuation: true }));
    group.add(stars);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("rgba(240,244,255,1)", "rgba(160,180,255,0.25)"), fog: false, transparent: true, depthWrite: false }));
    moon.position.set(11 - 0.35 * 100, 0.55 * 100, 10 - 0.75 * 100);
    moon.scale.setScalar(16);
    group.add(moon);
    return group;
  }

  addLamp(position: THREE.Vector3, intensity: number, shadows: boolean): Lamp {
    const l = new Lamp(position, intensity, shadows, this.flameTex);
    this.lamps.push(l);
    this.scene.add(l.group);
    return l;
  }

  setFade(v: number) {
    this.grade.uniforms.uFade.value = v;
  }

  setSize(w: number, h: number) {
    this.composer.setSize(w, h);
  }

  update(dt: number, t: number) {
    for (const l of this.lamps) l.update(t);
    const p = this.dust.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(
        i,
        this.dustBase[i * 3] + Math.sin(t * 0.13 + i) * 0.25,
        this.dustBase[i * 3 + 1] + Math.sin(t * 0.09 + i * 1.7) * 0.18,
        this.dustBase[i * 3 + 2] + Math.cos(t * 0.11 + i * 0.7) * 0.25,
      );
    }
    p.needsUpdate = true;
    this.grade.uniforms.uTime.value = t % 100;
    void dt;
  }

  render() {
    this.composer.render();
  }
}
