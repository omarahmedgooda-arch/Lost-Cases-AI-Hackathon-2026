import * as THREE from "three";
import type { Level } from "./Level";

/** First-person movement: pointer-lock mouse look, WASD, collision against the cell grid and props. */

export class PlayerController {
  enabled = false;
  sensitivity = 1;
  yaw = 0;
  pitch = 0;
  readonly position = new THREE.Vector3();
  readonly lamp: THREE.PointLight;
  private velocity = new THREE.Vector2();
  private keys = new Set<string>();
  private bob = 0;
  private stepDistance = 0;
  private eye = 1.62;
  private smoothY = 0;
  onStep?: (surface: string) => void;
  onLockChange?: (locked: boolean) => void;
  /** A scripted walk (used to film smooth gameplay for the trailer). */
  private route?: {
    path: THREE.CatmullRomCurve3;
    look?: THREE.CatmullRomCurve3;
    duration: number;
    t: number;
    done: () => void;
  };

  constructor(
    private camera: THREE.PerspectiveCamera,
    private dom: HTMLElement,
    private level: Level,
  ) {
    this.lamp = new THREE.PointLight(0xffb066, 5.2, 9, 2);
    this.lamp.position.set(0.28, -0.25, -0.35);
    camera.add(this.lamp);

    document.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
    });
    document.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    document.addEventListener("mousemove", (e) => {
      if (!this.enabled || document.pointerLockElement !== this.dom) return;
      const k = 0.0022 * this.sensitivity;
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * k));
    });
    document.addEventListener("pointerlockchange", () => this.onLockChange?.(document.pointerLockElement === this.dom));
  }

  get locked() {
    return document.pointerLockElement === this.dom;
  }

  lock() {
    try {
      const p = this.dom.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === "function") p.catch(() => undefined);
    } catch {
      /* the browser may refuse without a user gesture */
    }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  teleport(x: number, z: number, yaw: number, pitch = 0) {
    this.position.set(x, this.level.floorAt(x, z), z);
    this.smoothY = this.position.y;
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0);
    this.apply(0);
  }

  /**
   * Walks along a smooth path through the given floor points [x, z] in a fixed time, easing in and out.
   * The head follows the path, or turns towards the look points [x, y, z] when they are given.
   */
  followPath(points: [number, number][], seconds: number, look?: [number, number, number][]) {
    const v = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    if (v.length === 1) v.push(v[0].clone());
    const path = new THREE.CatmullRomCurve3(v, false, "centripetal");
    let lookCurve: THREE.CatmullRomCurve3 | undefined;
    if (look?.length) {
      const lv = look.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      if (lv.length === 1) lv.push(lv[0].clone());
      lookCurve = new THREE.CatmullRomCurve3(lv, false, "centripetal");
    }
    this.route?.done();
    return new Promise<void>((done) => {
      this.route = { path, look: lookCurve, duration: Math.max(0.1, seconds), t: 0, done };
    });
  }

  get onRoute() {
    return !!this.route;
  }

  private followRoute(dt: number) {
    const r = this.route!;
    r.t += dt;
    const u = Math.min(1, r.t / r.duration);
    const e = u * u * (3 - 2 * u);
    const p = r.path.getPointAt(e);
    const moved = Math.hypot(p.x - this.position.x, p.z - this.position.z);
    this.position.x = p.x;
    this.position.z = p.z;
    const floor = this.level.floorAt(p.x, p.z);
    this.smoothY += (floor - this.smoothY) * Math.min(1, 12 * dt);
    this.position.y = this.smoothY;
    const eyeY = this.position.y + this.eye;
    let yaw = this.yaw;
    let pitch = this.pitch;
    if (r.look) {
      const q = r.look.getPointAt(e);
      yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
      pitch = Math.atan2(q.y - eyeY, Math.hypot(q.x - p.x, q.z - p.z));
    } else {
      const tan = r.path.getTangentAt(Math.min(0.999, e + 0.02));
      if (Math.hypot(tan.x, tan.z) > 1e-3) yaw = Math.atan2(-tan.x, -tan.z);
      pitch = 0;
    }
    // Turn the head gently instead of snapping.
    const k = Math.min(1, dt * 4);
    let dy = yaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * k;
    this.pitch += (pitch - this.pitch) * k;
    if (moved > 0.0005) {
      this.bob += moved * 6.5;
      this.stepDistance += moved;
      if (this.stepDistance > 0.62) {
        this.stepDistance = 0;
        this.onStep?.(this.level.kindAt(this.position.x, this.position.z));
      }
    } else {
      this.bob *= 0.9;
    }
    this.apply(moved / Math.max(dt, 1e-4));
    if (u >= 1) {
      const done = r.done;
      this.route = undefined;
      done();
    }
  }

  toggleLamp() {
    this.lamp.visible = !this.lamp.visible;
  }

  update(dt: number) {
    if (this.route) return this.followRoute(dt);
    if (this.enabled) {
      const fwd = (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
      const side = (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
      const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 3.4 : 2.1;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // Camera looks down -z at yaw 0.
      let tx = -sin * fwd + cos * side;
      let tz = -cos * fwd - sin * side;
      const len = Math.hypot(tx, tz);
      if (len > 0) {
        tx = (tx / len) * speed;
        tz = (tz / len) * speed;
      }
      const accel = len > 0 ? 10 : 12;
      this.velocity.x += (tx - this.velocity.x) * Math.min(1, accel * dt);
      this.velocity.y += (tz - this.velocity.y) * Math.min(1, accel * dt);
    } else {
      this.velocity.multiplyScalar(Math.max(0, 1 - 10 * dt));
    }

    const r = 0.3;
    const dx = this.velocity.x * dt;
    const dz = this.velocity.y * dt;
    const before = this.position.clone();
    if (!this.level.blocked(this.position.x + dx, this.position.z, r) && this.stepOk(this.position.x + dx, this.position.z)) this.position.x += dx;
    if (!this.level.blocked(this.position.x, this.position.z + dz, r) && this.stepOk(this.position.x, this.position.z + dz)) this.position.z += dz;
    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);

    const floor = this.level.floorAt(this.position.x, this.position.z);
    this.smoothY += (floor - this.smoothY) * Math.min(1, 12 * dt);
    this.position.y = this.smoothY;

    if (moved > 0.0005) {
      this.bob += moved * 6.5;
      this.stepDistance += moved;
      if (this.stepDistance > 0.62) {
        this.stepDistance = 0;
        this.onStep?.(this.level.kindAt(this.position.x, this.position.z));
      }
    } else {
      this.bob *= 0.9;
    }
    this.apply(moved / Math.max(dt, 1e-4));
  }

  private stepOk(x: number, z: number) {
    // Keep the head under low ceilings (the tunnel is barely taller than a man).
    const ceil = this.level.ceilingAt(x, z);
    return ceil === null || ceil - this.level.floorAt(x, z) > 1.7;
  }

  private apply(speed: number) {
    const bobAmt = Math.min(1, speed / 2.5);
    const ceil = this.level.ceilingAt(this.position.x, this.position.z);
    let eye = this.eye;
    if (ceil !== null) eye = Math.min(eye, ceil - this.position.y - 0.15);
    this.camera.position.set(this.position.x, this.position.y + eye + Math.sin(this.bob) * 0.035 * bobAmt, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob * 0.5) * 0.006 * bobAmt, "YXZ");
  }
}
