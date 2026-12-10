import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { charredTexture, floorTexture, masonryTexture, mudbrickTexture, plasterTexture, rockTexture, stainTexture } from "./textures";

/**
 * The playable space: a night courtyard on the Theban hillside, the outer hall of Nebamun's tomb,
 * the robbers' tunnel, and the burial chambers of King Sobekemsaf II and Queen Nubkhaes.
 * The layout follows the Abbott Papyrus: the thieves mined into the pyramid's lower chamber
 * from the outer hall of Nebamun's tomb. Built from a cell grid (1 cell = 1 m).
 */

export type Kind = "solid" | "ext" | "door" | "hall" | "tunnel" | "breach" | "king" | "queen";
interface Cell {
  kind: Kind;
  floor: number;
  ceil: number | null;
}

export const W = 20;
export const D = 28;
const CLIFF = 6.5;

export interface Anchor {
  id: string;
  position: THREE.Vector3;
}

export interface Box {
  min: THREE.Vector2;
  max: THREE.Vector2;
}

export class Level {
  readonly group = new THREE.Group();
  readonly cells: Cell[][] = [];
  readonly corner: number[][] = [];
  readonly anchors = new Map<string, THREE.Vector3>();
  readonly boxes: Box[] = [];
  readonly lampSpots: THREE.Vector3[] = [];
  readonly npcSpot = new THREE.Vector3(11, 0, 8.4);
  readonly guardSpots = [new THREE.Vector3(9.95, 0, 7.9), new THREE.Vector3(12.05, 0, 7.9)];
  readonly start = new THREE.Vector3(11, 0, 1.6);
  readonly thothSpot = new THREE.Vector3(11, 2.3, 4.6);
  private quality: "high" | "low";

  constructor(quality: "high" | "low" = "high") {
    this.quality = quality;
    this.layout();
    this.computeCorners();
    this.buildGeometry();
    this.buildProps();
    this.buildOutside();
  }

  private set(x0: number, x1: number, z0: number, z1: number, kind: Kind, floor: number | ((x: number, z: number) => number), ceil: number | null | ((f: number) => number)) {
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const f = typeof floor === "function" ? floor(x, z) : floor;
        const c = typeof ceil === "function" ? ceil(f) : ceil;
        this.cells[x][z] = { kind, floor: f, ceil: c };
      }
  }

  private layout() {
    for (let x = 0; x < W; x++) {
      this.cells.push([]);
      for (let z = 0; z < D; z++) this.cells[x].push({ kind: "solid", floor: 0, ceil: 0 });
    }
    const tunnelFloor = (_x: number, z: number) => -0.12 - (z - 13) * 0.21;
    this.set(6, 15, 0, 4, "ext", 0, null);
    this.set(10, 11, 5, 5, "ext", 0, null);
    this.set(10, 11, 6, 6, "door", 0, 2.35);
    this.set(6, 15, 7, 12, "hall", 0, 3.0);
    this.set(14, 15, 13, 14, "tunnel", tunnelFloor, (f) => f + 1.95);
    this.set(13, 14, 15, 16, "tunnel", tunnelFloor, (f) => f + 1.9);
    this.set(12, 13, 17, 19, "tunnel", tunnelFloor, (f) => f + 1.9);
    this.set(12, 13, 20, 20, "breach", -1.6, 0.15);
    this.set(7, 14, 21, 26, "king", -1.6, 1.5);
    this.set(6, 6, 23, 24, "breach", -1.6, 0.15);
    this.set(2, 5, 22, 25, "queen", -1.6, 1.1);
  }

  walkable(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < W && z < D && this.cells[x][z].kind !== "solid";
  }

  private computeCorners() {
    for (let i = 0; i <= W; i++) {
      this.corner.push([]);
      for (let j = 0; j <= D; j++) {
        let sum = 0;
        let n = 0;
        for (const [dx, dz] of [
          [-1, -1],
          [0, -1],
          [-1, 0],
          [0, 0],
        ]) {
          const x = i + dx;
          const z = j + dz;
          if (this.walkable(x, z)) {
            sum += this.cells[x][z].floor;
            n++;
          }
        }
        this.corner[i].push(n ? sum / n : 0);
      }
    }
  }

  /** Floor height under a world position (bilinear over the cell corners). */
  floorAt(x: number, z: number): number {
    const ix = Math.max(0, Math.min(W - 1, Math.floor(x)));
    const iz = Math.max(0, Math.min(D - 1, Math.floor(z)));
    const fx = x - ix;
    const fz = z - iz;
    const a = this.corner[ix][iz];
    const b = this.corner[ix + 1][iz];
    const c = this.corner[ix][iz + 1];
    const d = this.corner[ix + 1][iz + 1];
    return a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + d * fx * fz;
  }

  ceilingAt(x: number, z: number): number | null {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (!this.walkable(ix, iz)) return 0;
    return this.cells[ix][iz].ceil;
  }

  kindAt(x: number, z: number): Kind {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    return this.walkable(ix, iz) ? this.cells[ix][iz].kind : "solid";
  }

  /** True when a circle of radius r at (x, z) overlaps rock or a prop. */
  blocked(x: number, z: number, r: number): boolean {
    for (let ix = Math.floor(x - r); ix <= Math.floor(x + r); ix++)
      for (let iz = Math.floor(z - r); iz <= Math.floor(z + r); iz++) {
        if (this.walkable(ix, iz)) continue;
        const cx = Math.max(ix, Math.min(x, ix + 1));
        const cz = Math.max(iz, Math.min(z, iz + 1));
        if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
      }
    for (const b of this.boxes) {
      const cx = Math.max(b.min.x, Math.min(x, b.max.x));
      const cz = Math.max(b.min.y, Math.min(z, b.max.y));
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    }
    return false;
  }

  private wallMaterialFor(kind: Kind): "rock" | "plaster" | "masonry" | "cliff" {
    if (kind === "ext") return "cliff";
    if (kind === "hall" || kind === "door") return "plaster";
    if (kind === "king" || kind === "queen" || kind === "breach") return "masonry";
    return "rock";
  }

  private buildGeometry() {
    const buckets: Record<string, THREE.BufferGeometry[]> = { rock: [], cliff: [], plaster: [], masonry: [], floor: [], ceilRock: [], ceilPlaster: [], ceilMasonry: [] };
    const noise = (x: number, y: number, z: number) =>
      Math.sin(x * 3.1 + z * 1.7) * 0.5 + Math.sin(y * 4.3 + x * 2.3) * 0.3 + Math.sin(z * 5.7 - y * 3.9) * 0.2;

    // Floors and ceilings.
    for (let x = 0; x < W; x++)
      for (let z = 0; z < D; z++) {
        const c = this.cells[x][z];
        if (c.kind === "solid") continue;
        const h = [this.corner[x][z], this.corner[x + 1][z], this.corner[x][z + 1], this.corner[x + 1][z + 1]];
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute([x, h[0], z, x, h[2], z + 1, x + 1, h[1], z, x + 1, h[3], z + 1], 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute([x / 2, z / 2, x / 2, (z + 1) / 2, (x + 1) / 2, z / 2, (x + 1) / 2, (z + 1) / 2], 2));
        g.setIndex([0, 1, 2, 2, 1, 3]);
        g.computeVertexNormals();
        buckets.floor.push(g);
        if (c.ceil !== null) {
          const cg = new THREE.PlaneGeometry(1, 1, 2, 2);
          cg.rotateX(Math.PI / 2);
          cg.translate(x + 0.5, c.ceil, z + 0.5);
          const uv = cg.getAttribute("uv") as THREE.BufferAttribute;
          const pos = cg.getAttribute("position") as THREE.BufferAttribute;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 2, pos.getZ(i) / 2);
          const key = c.kind === "hall" || c.kind === "door" ? "ceilPlaster" : c.kind === "king" || c.kind === "queen" || c.kind === "breach" ? "ceilMasonry" : "ceilRock";
          buckets[key].push(cg);
        }
      }

    // Walls along every edge between open space and rock, plus steps between different ceilings.
    const dirs = [
      { dx: 1, dz: 0 },
      { dx: -1, dz: 0 },
      { dx: 0, dz: 1 },
      { dx: 0, dz: -1 },
    ];
    for (let x = 0; x < W; x++)
      for (let z = 0; z < D; z++) {
        const c = this.cells[x][z];
        if (c.kind === "solid") continue;
        for (const { dx, dz } of dirs) {
          const nx = x + dx;
          const nz = z + dz;
          // Edge endpoints in world space, ordered so the face points into this cell.
          let ax: number, az: number, bx: number, bz: number;
          if (dx === 1) [ax, az, bx, bz] = [x + 1, z, x + 1, z + 1];
          else if (dx === -1) [ax, az, bx, bz] = [x, z + 1, x, z];
          else if (dz === 1) [ax, az, bx, bz] = [x + 1, z + 1, x, z + 1];
          else [ax, az, bx, bz] = [x, z, x + 1, z];
          const fa = this.corner[ax][az];
          const fb = this.corner[bx][bz];
          if (!this.walkable(nx, nz)) {
            const top = c.ceil ?? CLIFF;
            const mat = this.wallMaterialFor(c.kind);
            const rough = mat === "rock" || mat === "cliff";
            buckets[mat].push(this.wallQuad(ax, az, bx, bz, fa, fb, top, top, mat, rough ? (mat === "cliff" ? 0.22 : 0.1) : 0.015, noise));
          } else {
            const n = this.cells[nx][nz];
            const myTop = c.ceil ?? CLIFF;
            const theirTop = n.ceil ?? CLIFF;
            if (theirTop < myTop - 0.01) {
              // A lintel above a lower opening, seen from the taller side.
              const mat = c.kind === "ext" ? "cliff" : this.wallMaterialFor(c.kind);
              buckets[mat].push(this.wallQuad(ax, az, bx, bz, theirTop, theirTop, myTop, myTop, mat, mat === "cliff" ? 0.12 : 0.01, noise));
            }
          }
        }
      }

    const tex = {
      rock: rockTexture(this.quality === "high" ? 512 : 256),
      plaster: plasterTexture(this.quality === "high" ? 512 : 256),
      masonry: masonryTexture(this.quality === "high" ? 512 : 256),
      floor: floorTexture(this.quality === "high" ? 512 : 256),
    };
    const mats: Record<string, THREE.Material> = {
      rock: new THREE.MeshStandardMaterial({ ...tex.rock, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) }),
      cliff: new THREE.MeshStandardMaterial({ ...tex.rock, roughness: 1, color: 0xb8a58b, normalScale: new THREE.Vector2(1.4, 1.4) }),
      plaster: new THREE.MeshStandardMaterial({ ...tex.plaster, roughness: 1 }),
      masonry: new THREE.MeshStandardMaterial({ ...tex.masonry, roughness: 1 }),
      floor: new THREE.MeshStandardMaterial({ ...tex.floor, roughness: 1, color: 0xd9ccb8 }),
      ceilRock: new THREE.MeshStandardMaterial({ ...tex.rock, roughness: 1, color: 0x8f8170 }),
      ceilPlaster: new THREE.MeshStandardMaterial({ ...tex.rock, roughness: 1, color: 0x9a8c78 }),
      ceilMasonry: new THREE.MeshStandardMaterial({ ...tex.masonry, roughness: 1, color: 0xa39582 }),
    };
    for (const [key, list] of Object.entries(buckets)) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      merged.computeVertexNormals();
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.receiveShadow = true;
      mesh.castShadow = key !== "floor";
      mesh.name = `level-${key}`;
      this.group.add(mesh);
    }
  }

  private wallQuad(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    bottomA: number,
    bottomB: number,
    topA: number,
    topB: number,
    mat: string,
    roughness: number,
    noise: (x: number, y: number, z: number) => number,
  ): THREE.BufferGeometry {
    const len = Math.hypot(bx - ax, bz - az);
    const segU = roughness > 0.05 ? Math.max(2, Math.ceil(len / 0.25)) : 1;
    const height = Math.max(topA - bottomA, topB - bottomB);
    const segV = roughness > 0.05 ? Math.max(2, Math.ceil(height / 0.25)) : 1;
    // Inward normal: the edge runs a->b with the cell on its left.
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    const pos: number[] = [];
    const uv: number[] = [];
    for (let j = 0; j <= segV; j++)
      for (let i = 0; i <= segU; i++) {
        const t = i / segU;
        const s = j / segV;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const bottom = bottomA + (bottomB - bottomA) * t;
        const top = topA + (topB - topA) * t;
        const y = bottom + (top - bottom) * s;
        // Displace only interior vertices, so neighbouring walls meet without cracks.
        const interior = i > 0 && i < segU && j > 0 && j < segV;
        const d = interior ? noise(x, y, z) * roughness : 0;
        pos.push(x + nx * d, y, z + nz * d);
        const along = Math.abs(bx - ax) > Math.abs(bz - az) ? x : z;
        if (mat === "plaster") uv.push(along / 3, 1 - Math.max(0, Math.min(1, (y - bottom) / 3)));
        else uv.push(along / 2, y / 2);
      }
    const idx: number[] = [];
    for (let j = 0; j < segV; j++)
      for (let i = 0; i < segU; i++) {
        const a = j * (segU + 1) + i;
        const b = a + 1;
        const c = a + segU + 1;
        const d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private addBox(cx: number, cz: number, w: number, d: number) {
    this.boxes.push({ min: new THREE.Vector2(cx - w / 2, cz - d / 2), max: new THREE.Vector2(cx + w / 2, cz + d / 2) });
  }

  private buildProps() {
    const stone = new THREE.MeshStandardMaterial({ ...masonryTexture(256), roughness: 1, color: 0xd8cbb4 });
    const rockMat = new THREE.MeshStandardMaterial({ ...rockTexture(256), roughness: 1 });
    const charred = new THREE.MeshStandardMaterial({ ...charredTexture(256), metalness: 0.15 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.85 });
    const gesso = new THREE.MeshStandardMaterial({ color: 0xe6dcc6, roughness: 0.9 });
    const ink = new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 0.9 });

    const add = (m: THREE.Object3D, shadow = true) => {
      m.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = shadow;
          o.receiveShadow = true;
        }
      });
      this.group.add(m);
      return m;
    };

    // Commission's notes: a gessoed writing board resting on a stone block by the west wall of the hall.
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.6), stone);
    block.position.set(6.75, 0.275, 8.3);
    add(block);
    this.addBox(6.75, 8.3, 0.9, 0.6);
    const board = new THREE.Group();
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.3), wood);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.26), gesso);
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.011;
    board.add(plank, face);
    for (let i = 0; i < 6; i++) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.28 - (i % 3) * 0.05, 0.008), ink);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0.02, 0.012, -0.09 + i * 0.035);
      board.add(line);
    }
    board.position.set(6.85, 0.56, 8.3);
    board.rotation.y = 0.25;
    add(board);
    this.anchors.set("ev_inspection", new THREE.Vector3(6.85, 0.75, 8.3));
    this.lampSpots.push(new THREE.Vector3(7.3, 0.56, 8.05));

    // Rubble by the robbers' tunnel mouth in the back corner of the hall.
    const rubbleGeo = new THREE.DodecahedronGeometry(0.18, 0);
    for (let i = 0; i < 26; i++) {
      const r = new THREE.Mesh(rubbleGeo, rockMat);
      const a = i * 2.39;
      const rad = 0.2 + (i % 7) * 0.09;
      r.position.set(13.6 + Math.cos(a) * rad * 0.8, 0.08 + (i % 3) * 0.05, 12.4 + Math.sin(a) * rad * 0.5);
      r.scale.setScalar(0.5 + (i % 5) * 0.18);
      r.rotation.set(i, i * 0.7, i * 1.3);
      add(r);
    }
    this.addBox(13.6, 12.4, 0.9, 0.6);
    this.anchors.set("ev_breach", new THREE.Vector3(15.0, 0.9, 13.35));

    // Chisel marks where the tunnel breaks through the masonry blocking of the burial chamber.
    const marks = new THREE.Group();
    const markMat = new THREE.MeshStandardMaterial({ color: 0x3c332a, roughness: 1 });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07 + (i % 4) * 0.02, 0.02), markMat);
      m.position.set(0, (i % 6) * 0.12, Math.floor(i / 6) * 0.14);
      m.rotation.x = 0.35;
      marks.add(m);
    }
    marks.position.set(13.985, -1.2, 20.25);
    add(marks, false);
    const blockingRubble = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.22), stone);
      r.position.set(12.3 + (i % 4) * 0.4, -1.5 + Math.floor(i / 4) * 0.12, 20.6 + (i % 3) * 0.18);
      r.rotation.set(i * 0.5, i * 0.9, i * 0.3);
      blockingRubble.add(r);
    }
    add(blockingRubble);
    this.anchors.set("ev_toolmarks", new THREE.Vector3(13.8, -0.95, 20.45));

    // The king's chamber: an opened stone sarcophagus with its lid pushed aside.
    const sarc = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 1.05), stone);
    base.position.y = 0.475;
    const hollow = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 0.75), new THREE.MeshStandardMaterial({ color: 0x2e2822, roughness: 1 }));
    hollow.position.y = 0.6;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.22, 1.1), stone);
    lid.position.set(0.25, 0.2, 1.05);
    lid.rotation.set(0.32, 0.1, 0.06);
    sarc.add(base, hollow, lid);
    sarc.position.set(10.4, -1.6, 24.0);
    add(sarc);
    this.addBox(10.4, 24.0, 2.5, 1.05);
    this.addBox(10.65, 25.05, 2.6, 0.9);

    // Charred coffin boards dragged out beside the sarcophagus and burned: broken lengths lying every which way,
    // with flecks of the gilding the fire left behind.
    const boards: [number, number, number, number, number][] = [
      [12.1, 24.55, 0.85, 0.2, 0.35], [12.95, 24.75, 0.6, 0.18, 1.9], [12.4, 25.35, 0.7, 0.16, -0.6], [13.2, 25.3, 0.45, 0.2, 0.9],
      [11.85, 25.15, 0.5, 0.14, 2.6], [12.75, 25.65, 0.55, 0.18, 0.15], [13.35, 24.45, 0.4, 0.15, -1.2], [12.2, 24.1, 0.35, 0.16, 1.3],
    ];
    boards.forEach(([x, z, len, w, rot], i) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(len, 0.045 + (i % 2) * 0.02, w), charred);
      p.position.set(x, -1.575 + (i % 3) * 0.012, z);
      p.rotation.set((i % 3) * 0.05, rot, (i % 2) * 0.07 - 0.03);
      add(p);
    });
    const leaf = new THREE.MeshStandardMaterial({ color: 0xd9a63a, metalness: 1, roughness: 0.32, emissive: 0x3a2205 });
    for (let i = 0; i < 46; i++) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.022 + (i % 4) * 0.01, 0.016 + (i % 3) * 0.009), leaf);
      const a = i * 2.399;
      const r = 0.15 + ((i * 37) % 100) / 100 * 0.75;
      f.rotation.set(-Math.PI / 2 + (i % 5) * 0.12, 0, a);
      f.position.set(12.55 + Math.cos(a) * r, -1.592 + (i % 4) * 0.002, 24.95 + Math.sin(a) * r * 0.75);
      this.group.add(f);
    }
    // Ash and soot where the coffins burned: soft stains, not a hard disc.
    const ashMat = new THREE.MeshStandardMaterial({ map: stainTexture([24, 20, 16]), roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const ash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.8), ashMat);
    ash.rotation.x = -Math.PI / 2;
    ash.position.set(12.5, -1.597, 25.0);
    ash.receiveShadow = true;
    this.group.add(ash);
    const soot = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshStandardMaterial({ map: stainTexture([18, 15, 12], 256, 9), roughness: 1, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    soot.position.set(12.6, -0.75, 26.985);
    soot.rotation.y = Math.PI;
    this.group.add(soot);
    this.anchors.set("ev_coffins", new THREE.Vector3(12.6, -1.35, 25.0));
    this.lampSpots.push(new THREE.Vector3(7.6, -1.6, 21.6));

    // The queen's burial: a smaller, emptied chamber with a broken coffin base.
    const qbase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.45, 0.75), stone);
    qbase.position.set(3.9, -1.375, 24.2);
    add(qbase);
    this.addBox(3.9, 24.2, 1.9, 0.75);
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.14), charred);
      p.position.set(3.2 + i * 0.3, -1.58, 23.2 + (i % 2) * 0.2);
      p.rotation.y = i * 0.6;
      add(p);
    }
    this.anchors.set("ev_queen", new THREE.Vector3(3.9, -1.0, 23.6));

    // The commission's lamp by the entrance of the hall, near where the suspect will be brought.
    this.lampSpots.push(new THREE.Vector3(11.0, 0.0, 7.55));
  }

  private buildOutside() {
    // The hill above: a rough slab closing the top of the cliffs, and a ruined mud-brick pyramid.
    // The forecourt is cut into the hill, so the ground above surrounds it on every side but stays open over it.
    const hillMat = new THREE.MeshStandardMaterial({ ...floorTexture(256), roughness: 1, color: 0xa89880 });
    const slab = (x0: number, x1: number, z0: number, z1: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil(x1 - x0), Math.ceil(z1 - z0));
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const p = g.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const edge = x <= 6.01 || x >= 15.99 || z <= 5.01 || z <= -5.99 ? 0 : 1; // flat where it meets the cliff edge
        p.setY(i, CLIFF + edge * (Math.sin(x * 0.7) * 0.25 + Math.cos(z * 0.6) * 0.25 + Math.max(0, z - 5) * 0.1));
      }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, hillMat);
      m.receiveShadow = true;
      this.group.add(m);
    };
    slab(-10, 30, 5, 36);
    slab(-10, 6, -6, 5);
    slab(16, 30, -6, 5);
    slab(6, 16, -6, 0);

    const pyr = new THREE.ConeGeometry(4.6, 6.2, 4, 6);
    pyr.rotateY(Math.PI / 4);
    const pp = pyr.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const y = pp.getY(i);
      // Erode the upper part so it reads as a ruin, not a monument.
      const erosion = Math.max(0, y) * 0.12 * (Math.sin(i * 12.9898) * 0.5 + 0.5);
      pp.setX(i, pp.getX(i) * (1 - erosion));
      pp.setZ(i, pp.getZ(i) * (1 - erosion));
      if (y > 2.2) pp.setY(i, 2.2 + (y - 2.2) * 0.45);
    }
    pyr.computeVertexNormals();
    const pyramid = new THREE.Mesh(pyr, new THREE.MeshStandardMaterial({ ...mudbrickTexture(256), roughness: 1 }));
    pyramid.position.set(11.5, CLIFF + 2.4, 10.5);
    pyramid.castShadow = true;
    pyramid.receiveShadow = true;
    this.group.add(pyramid);

    // Boulders in the courtyard.
    const rockMat = new THREE.MeshStandardMaterial({ ...rockTexture(256), roughness: 1, color: 0xb9a78d });
    const spots = [
      [6.7, 0.8, 1.2],
      [15.2, 2.6, 0.9],
      [7.4, 3.9, 0.6],
      [14.4, 0.6, 0.7],
    ];
    for (const [x, z, s] of spots) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 1), rockMat);
      b.position.set(x, s * 0.45, z);
      b.scale.y = 0.7;
      b.castShadow = true;
      b.receiveShadow = true;
      this.group.add(b);
      this.addBox(x, z, s * 1.6, s * 1.6);
    }
  }
}
