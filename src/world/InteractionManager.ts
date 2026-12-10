import * as THREE from "three";

/** Finds what the player is looking at (evidence points, the suspect) and marks undiscovered evidence with a faint glint. */

export interface Interactable {
  id: string;
  kind: "evidence" | "npc";
  position: THREE.Vector3;
  radius: number;
  maxDistance: number;
  enabled: boolean;
  glint?: THREE.Sprite;
}

export class InteractionManager {
  readonly items = new Map<string, Interactable>();
  focused: Interactable | null = null;
  private ray = new THREE.Ray();
  private t = 0;

  constructor(
    private scene: THREE.Scene,
    private glintTex: THREE.Texture,
  ) {}

  add(item: Omit<Interactable, "glint">, withGlint: boolean) {
    const it: Interactable = { ...item };
    if (withGlint) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glintTex, color: 0xffd38a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      s.position.copy(item.position);
      s.scale.setScalar(0.22);
      this.scene.add(s);
      it.glint = s;
    }
    this.items.set(it.id, it);
    return it;
  }

  setEnabled(id: string, enabled: boolean) {
    const it = this.items.get(id);
    if (!it) return;
    it.enabled = enabled;
    if (it.glint) it.glint.visible = enabled;
  }

  update(dt: number, camera: THREE.PerspectiveCamera): Interactable | null {
    this.t += dt;
    const origin = camera.getWorldPosition(new THREE.Vector3());
    const dir = camera.getWorldDirection(new THREE.Vector3());
    this.ray.set(origin, dir);
    let best: Interactable | null = null;
    let bestDist = Infinity;
    for (const it of this.items.values()) {
      if (it.glint) {
        const d = origin.distanceTo(it.position);
        const near = THREE.MathUtils.clamp(1 - (d - 2) / 7, 0, 1);
        (it.glint.material as THREE.SpriteMaterial).opacity = it.enabled ? (0.25 + 0.35 * (Math.sin(this.t * 2.2 + it.position.x) * 0.5 + 0.5)) * near : 0;
        it.glint.scale.setScalar(0.16 + 0.06 * Math.sin(this.t * 2.2 + it.position.z));
      }
      if (!it.enabled) continue;
      const dist = origin.distanceTo(it.position);
      if (dist > it.maxDistance) continue;
      const closest = this.ray.closestPointToPoint(it.position, new THREE.Vector3());
      const off = closest.distanceTo(it.position);
      if (off <= it.radius && dist < bestDist && closest.clone().sub(origin).dot(dir) > 0) {
        best = it;
        bestDist = dist;
      }
    }
    this.focused = best;
    return best;
  }

  /** Points the camera at an item (used by tests and the "look" hint). */
  static yawPitchTo(from: THREE.Vector3, to: THREE.Vector3) {
    const d = new THREE.Vector3().subVectors(to, from);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    return { yaw, pitch };
  }
}
