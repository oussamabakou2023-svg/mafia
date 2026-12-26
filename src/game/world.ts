import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLOCK, GRID, PITCH, ROAD_W, SIDEWALK_H, WATER_Z, BOUND, blockCenter, roadCoord, mulberry32, clamp, type Vec2 } from './util';
import * as TX from './textures';
import { M } from './models';

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number; tag?: string }
export interface Circ { x: number; z: number; r: number; h: number }
export interface Landmark { name: string; x: number; z: number; face: 'N' | 'S'; cx: number; cz: number }
export interface Hit { t: number; nx: number; ny: number; nz: number }

type V3 = [number, number, number];

class Batch {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, uv: [number, number, number, number], col: V3 = [1, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(col[0], col[1], col[2]);
    }
    this.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // horizontal quad facing +y
  top(x0: number, x1: number, z0: number, z1: number, y: number, uvs: [number, number, number, number], col?: V3) {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], uvs, col);
  }
  // box with 4 walls (+optional top) -- uv in world metres / scale
  walls(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: V3, uo: number, s = 16) {
    const w = x1 - x0, d = z1 - z0;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [uo, y0 / s, uo + w / s, y1 / s], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [uo, y0 / s, uo + w / s, y1 / s], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [uo, y0 / s, uo + d / s, y1 / s], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [uo, y0 / s, uo + d / s, y1 / s], col);
  }
  solid(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: V3, uvScale = 0) {
    this.walls(x0, x1, y0, y1, z0, z1, col, 0, uvScale || 1e9);
    const s = uvScale || 1;
    this.top(x0, x1, z0, z1, y1, uvScale ? [x0 / s, z0 / s, x1 / s, z1 / s] : [0, 0, 1, 1], col);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, 0, 1, 1], col);
  }
  build(mat: THREE.Material, cast = true, receive = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }
}

class Inst {
  mesh: THREE.InstancedMesh;
  n = 0;
  private d = new THREE.Object3D();
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, max: number, cast = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = cast;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  add(x: number, y: number, z: number, ry = 0, s = 1, color?: THREE.Color) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.d.position.set(x, y, z);
    this.d.rotation.set(0, ry, 0);
    this.d.scale.setScalar(s);
    this.d.updateMatrix();
    this.mesh.setMatrixAt(this.n, this.d.matrix);
    if (color) this.mesh.setColorAt(this.n, color);
    this.n++;
  }
  done() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
function colored(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g.index ? g.toNonIndexed() : g;
}
const stripUv = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };


export class World {
  group = new THREE.Group();
  boxes: Box[] = [];
  circles: Circ[] = [];
  grid = new Map<number, { b: number[]; c: number[] }>();
  landmarks: Record<string, Landmark> = {};
  spots: Record<string, Vec2> = {};
  lamps: Vec2[] = [];
  explosiveSpots: Vec2[] = [];
  crateSpots: Vec2[] = [];
  parkRects: { x0: number; x1: number; z0: number; z1: number }[] = [];
  piers = [{ x: -150, w: 36 }, { x: 0, w: 40 }, { x: 150, w: 36 }];
  pierEnd = 420;
  facadeMats: THREE.MeshStandardMaterial[] = [];
  shopMats: THREE.MeshStandardMaterial[] = [];
  signMats: THREE.MeshStandardMaterial[] = [];
  glowMats: THREE.MeshStandardMaterial[] = [];
  lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc870, emissiveIntensity: 0 });
  asphaltMat!: THREE.MeshStandardMaterial;
  water!: THREE.Mesh;
  waterNormal!: THREE.Texture;
  rng = mulberry32(1932);
  batches = new Map<string, Batch>();
  mats = new Map<string, THREE.Material>();
  insts: Inst[] = [];
  lightHeads!: { red: Inst; yellow: Inst; green: Inst };
  signals: { x: number; z: number; dx: number; dz: number; off: number }[] = [];
  lightTime = 0;
  lastPhase = -1;
  quality: string;
  boats: THREE.Object3D[] = [];
  mapCanvas!: HTMLCanvasElement;
  traffic = { cycle: 28 };
  mapOrigin = { x0: -310, z0: -310 };

  constructor(quality: string) {
    this.quality = quality;
  }

  /* ----------------------------------------------------------- helpers */
  private R() { return this.rng(); }
  private batch(name: string) {
    let b = this.batches.get(name);
    if (!b) { b = new Batch(); this.batches.set(name, b); }
    return b;
  }
  addBox(minX: number, maxX: number, minZ: number, maxZ: number, h: number, tag?: string) {
    const b: Box = { minX, maxX, minZ, maxZ, h, tag };
    this.boxes.push(b);
    const idx = this.boxes.length - 1;
    for (let ix = Math.floor(minX / 32); ix <= Math.floor(maxX / 32); ix++)
      for (let iz = Math.floor(minZ / 32); iz <= Math.floor(maxZ / 32); iz++) this.cell(ix, iz).b.push(idx);
    return b;
  }
  addCirc(x: number, z: number, r: number, h = 3) {
    this.circles.push({ x, z, r, h });
    const idx = this.circles.length - 1;
    for (let ix = Math.floor((x - r) / 32); ix <= Math.floor((x + r) / 32); ix++)
      for (let iz = Math.floor((z - r) / 32); iz <= Math.floor((z + r) / 32); iz++) this.cell(ix, iz).c.push(idx);
  }
  private cell(ix: number, iz: number) {
    const k = (ix + 100) * 400 + (iz + 100);
    let c = this.grid.get(k);
    if (!c) { c = { b: [], c: [] }; this.grid.set(k, c); }
    return c;
  }

  /* ---------------------------------------------------------- collision */
  resolveCircle(p: { x: number; z: number }, r: number, nrm?: { x: number; z: number }): boolean {
    let hit = false;
    for (let it = 0; it < 2; it++) {
      const ix0 = Math.floor((p.x - r) / 32), ix1 = Math.floor((p.x + r) / 32), iz0 = Math.floor((p.z - r) / 32), iz1 = Math.floor((p.z + r) / 32);
      for (let ix = ix0; ix <= ix1; ix++)
        for (let iz = iz0; iz <= iz1; iz++) {
          const c = this.grid.get((ix + 100) * 400 + (iz + 100));
          if (!c) continue;
          for (const bi of c.b) {
            const b = this.boxes[bi];
            const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
            let dx = p.x - cx, dz = p.z - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 >= r * r) continue;
            hit = true;
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              dx /= d; dz /= d;
              p.x = cx + dx * r; p.z = cz + dz * r;
              if (nrm) { nrm.x = dx; nrm.z = dz; }
            } else {
              const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z;
              const m = Math.min(l, rr, t, bt);
              if (m === l) { p.x = b.minX - r; if (nrm) { nrm.x = -1; nrm.z = 0; } }
              else if (m === rr) { p.x = b.maxX + r; if (nrm) { nrm.x = 1; nrm.z = 0; } }
              else if (m === t) { p.z = b.minZ - r; if (nrm) { nrm.x = 0; nrm.z = -1; } }
              else { p.z = b.maxZ + r; if (nrm) { nrm.x = 0; nrm.z = 1; } }
            }
          }
          for (const ci of c.c) {
            const o = this.circles[ci];
            let dx = p.x - o.x, dz = p.z - o.z;
            const rr = r + o.r;
            const d2 = dx * dx + dz * dz;
            if (d2 >= rr * rr) continue;
            hit = true;
            const d = Math.sqrt(d2) || 0.001;
            dx /= d; dz /= d;
            p.x = o.x + dx * rr; p.z = o.z + dz * rr;
            if (nrm) { nrm.x = dx; nrm.z = dz; }
          }
        }
    }
    return hit;
  }
  /** keep entity inside the playable area (sea + city edge). returns true if corrected */
  constrain(p: { x: number; z: number }, r = 0.5): boolean {
    let hit = false;
    const ox = p.x, oz = p.z;
    p.x = clamp(p.x, -BOUND + r, BOUND - r);
    if (p.z < -BOUND + r) p.z = -BOUND + r;
    if (p.z > WATER_Z - 1.2 - r) {
      let ok = false;
      for (const pr of this.piers) {
        if (Math.abs(p.x - pr.x) < pr.w / 2 + 0.5) {
          ok = true;
          p.x = clamp(p.x, pr.x - pr.w / 2 + r, pr.x + pr.w / 2 - r);
          p.z = Math.min(p.z, this.pierEnd - r);
        }
      }
      if (!ok) p.z = WATER_Z - 1.2 - r;
    }
    if (p.x !== ox || p.z !== oz) hit = true;
    return hit;
  }
  groundY(x: number, z: number) {
    if (z > WATER_Z - 1) return 0.35;
    const bx = Math.round((x - 0) / PITCH + GRID / 2 - 0.5), bz = Math.round(z / PITCH + GRID / 2 - 0.5);
    const cx = blockCenter(bx), cz = blockCenter(bz);
    if (bx >= 0 && bx < GRID && bz >= 0 && bz < GRID && Math.abs(x - cx) < BLOCK / 2 && Math.abs(z - cz) < BLOCK / 2) return SIDEWALK_H;
    return 0;
  }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): Hit | null {
    let best: Hit | null = null;
    let tBest = maxT;
    // ground
    if (dy < -1e-6 && oy > 0) {
      const t = -oy / dy;
      if (t > 0 && t < tBest) { tBest = t; best = { t, nx: 0, ny: 1, nz: 0 }; }
    }
    const ex = ox + dx * maxT, ez = oz + dz * maxT;
    const x0 = Math.min(ox, ex), x1 = Math.max(ox, ex), z0 = Math.min(oz, ez), z1 = Math.max(oz, ez);
    const seen = new Set<number>();
    for (let ix = Math.floor(x0 / 32); ix <= Math.floor(x1 / 32); ix++)
      for (let iz = Math.floor(z0 / 32); iz <= Math.floor(z1 / 32); iz++) {
        const c = this.grid.get((ix + 100) * 400 + (iz + 100));
        if (!c) continue;
        for (const bi of c.b) {
          if (seen.has(bi)) continue;
          seen.add(bi);
          const b = this.boxes[bi];
          let tmin = 0, tmax = tBest;
          let nx = 0, ny = 0, nz = 0;
          const slab = (o: number, d: number, lo: number, hi: number, ax: number) => {
            if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
            let t1 = (lo - o) / d, t2 = (hi - o) / d;
            let sgn = -1;
            if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sgn = 1; }
            if (t1 > tmin) { tmin = t1; nx = ny = nz = 0; if (ax === 0) nx = sgn; else if (ax === 1) ny = sgn; else nz = sgn; }
            if (t2 < tmax) tmax = t2;
            return tmin <= tmax;
          };
          if (!slab(ox, dx, b.minX, b.maxX, 0)) continue;
          if (!slab(oy, dy, 0, b.h, 1)) continue;
          if (!slab(oz, dz, b.minZ, b.maxZ, 2)) continue;
          if (tmin > 0 && tmin < tBest) { tBest = tmin; best = { t: tmin, nx, ny, nz }; }
        }
        for (const ci of c.c) {
          if (seen.has(100000 + ci)) continue;
          seen.add(100000 + ci);
          const o = this.circles[ci];
          const fx = ox - o.x, fz = oz - o.z;
          const a = dx * dx + dz * dz;
          if (a < 1e-9) continue;
          const bq = 2 * (fx * dx + fz * dz), cq = fx * fx + fz * fz - o.r * o.r;
          const disc = bq * bq - 4 * a * cq;
          if (disc < 0) continue;
          const t = (-bq - Math.sqrt(disc)) / (2 * a);
          if (t > 0 && t < tBest) {
            const y = oy + dy * t;
            if (y < 0 || y > o.h) continue;
            tBest = t;
            const hx = fx + dx * t, hz = fz + dz * t;
            const l = Math.hypot(hx, hz) || 1;
            best = { t, nx: hx / l, ny: 0, nz: hz / l };
          }
        }
      }
    return best;
  }
  los(ax: number, az: number, bx: number, bz: number, y = 1.5) {
    const dx = bx - ax, dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return true;
    const h = this.raycast(ax, y, az, dx / d, 0, dz / d, d);
    return !h;
  }

  /* -------------------------------------------------------- road network */
  nodePos(i: number, j: number): Vec2 { return { x: roadCoord(i), z: roadCoord(j) }; }
  neighbors(i: number, j: number): [number, number][] {
    const r: [number, number][] = [];
    if (i > 0) r.push([i - 1, j]);
    if (i < GRID) r.push([i + 1, j]);
    if (j > 0) r.push([i, j - 1]);
    if (j < GRID) r.push([i, j + 1]);
    return r;
  }
  nearestNode(x: number, z: number): [number, number] {
    return [clamp(Math.round(x / PITCH + GRID / 2), 0, GRID), clamp(Math.round(z / PITCH + GRID / 2), 0, GRID)];
  }
  path(from: [number, number], to: [number, number]): [number, number][] {
    const key = (n: [number, number]) => n[0] * 10 + n[1];
    const prev = new Map<number, [number, number] | null>();
    prev.set(key(from), null);
    const q: [number, number][] = [from];
    while (q.length) {
      const c = q.shift()!;
      if (c[0] === to[0] && c[1] === to[1]) break;
      for (const n of this.neighbors(c[0], c[1])) {
        if (!prev.has(key(n))) { prev.set(key(n), c); q.push(n); }
      }
    }
    const out: [number, number][] = [];
    let cur: [number, number] | null = to;
    while (cur) { out.push(cur); cur = prev.get(key(cur)) ?? null; }
    return out.reverse();
  }
  /** returns 0 green, 1 yellow, 2 red for traffic travelling along axis ('x' => moving along x) */
  lightFor(i: number, j: number, axis: 'x' | 'z'): number {
    const t = (this.lightTime + (i * 7 + j * 3) * 2.3) % 28;
    if (axis === 'x') return t < 11 ? 0 : t < 13 ? 1 : 2;
    return t >= 14 && t < 25 ? 0 : t >= 25 && t < 27 ? 1 : 2;
  }
  ringPoint(bi: number, bj: number, u: number): Vec2 {
    const cx = blockCenter(bi), cz = blockCenter(bj), hh = BLOCK / 2 - 3.7;
    const L = hh * 2;
    u = ((u % (L * 4)) + L * 4) % (L * 4);
    const side = Math.floor(u / L);
    const t = (u % L) - hh;
    if (side === 0) return { x: cx + t, z: cz + hh };
    if (side === 1) return { x: cx + hh, z: cz - t };
    if (side === 2) return { x: cx - t, z: cz - hh };
    return { x: cx - hh, z: cz + t };
  }

  /* ------------------------------------------------------------- build */
  async build(scene: THREE.Scene, progress: (p: number, txt: string) => void) {
    const tick = () => new Promise<void>((r) => setTimeout(r, 0));
    scene.add(this.group);
    progress(0.05, 'textures');
    await tick();
    // materials
    const facades = TX.FACADE_STYLES.map((s, i) => TX.makeFacade(s, 100 + i * 17));
    this.facadeMats = facades.map((f) => new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.88, envMapIntensity: 0.5 }));
    const shops = [0, 1, 2, 3].map((i) => TX.makeShopfront(400 + i * 31));
    this.shopMats = shops.map((f) => new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.7, envMapIntensity: 0.6 }));
    await tick();
    const asphalt = TX.makeAsphalt();
    const sidewalk = TX.makeSidewalk();
    const grass = TX.makeGrass();
    const concrete = TX.makeConcrete();
    const wood = TX.makeWood();
    const roof = TX.makeRoof();
    const corr = TX.makeCorrugated();
    this.waterNormal = TX.makeWaterNormal();
    this.asphaltMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0, envMapIntensity: 0.8 });
    this.mats.set('sidewalk', new THREE.MeshStandardMaterial({ map: sidewalk, vertexColors: true, roughness: 0.9 }));
    this.mats.set('grass', new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1 }));
    this.mats.set('concrete', new THREE.MeshStandardMaterial({ map: concrete, vertexColors: true, roughness: 0.95 }));
    this.mats.set('wood', new THREE.MeshStandardMaterial({ map: wood, vertexColors: true, roughness: 0.85 }));
    this.mats.set('roof', new THREE.MeshStandardMaterial({ map: roof, vertexColors: true, roughness: 1 }));
    this.mats.set('trim', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    this.mats.set('metal', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6, envMapIntensity: 0.8 }));
    this.mats.set('marks', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.mats.set('metalwall', new THREE.MeshStandardMaterial({ map: corr, vertexColors: true, roughness: 0.6, metalness: 0.4 }));
    for (const [i, c] of [0x9a3b2a, 0x2f5d7a, 0x3d6b3c, 0xb88a2a, 0x7a3b52, 0x555a60].entries()) {
      const t = corr.clone();
      t.needsUpdate = true;
      this.mats.set('cont' + i, new THREE.MeshStandardMaterial({ map: t, color: c, roughness: 0.55, metalness: 0.5 }));
    }
    for (const [name, a, b] of [['awnR', '#9a2a2a', '#efe6d0'], ['awnG', '#235a40', '#efe6d0'], ['awnB', '#233a68', '#efe6d0']] as const) {
      this.mats.set(name, new THREE.MeshStandardMaterial({ map: TX.makeStripes(a, b), roughness: 0.9, side: THREE.DoubleSide }));
    }
    progress(0.12, 'ground');
    await tick();
    this.buildGround(scene, asphalt);
    this.makeInsts();

    const rows = GRID + 2;
    let done = 0;
    for (let bj = -1; bj <= GRID; bj++) {
      for (let bi = -1; bi <= GRID; bi++) {
        const ghost = bi < 0 || bj < 0 || bi >= GRID || bj >= GRID;
        if (ghost && bj >= GRID) continue; // sea side
        this.buildBlock(bi, bj, ghost);
      }
      done++;
      progress(0.15 + (done / rows) * 0.55, 'blocks');
      await tick();
    }
    progress(0.72, 'roads');
    await tick();
    this.buildRoads();
    this.buildHarbor(scene);
    progress(0.85, 'props');
    await tick();
    this.buildBackdrop(scene);
    this.finalize();
    progress(0.95, 'map');
    await tick();
    this.drawMinimap();
    progress(1, 'done');
  }

  private buildGround(scene: THREE.Scene, asphalt: THREE.Texture) {
    const mk = (w: number, d: number, x: number, z: number, y: number, mat: THREE.Material, rep: number) => {
      const g = new THREE.PlaneGeometry(w, d);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / rep, (uv.getY(i) * d) / rep);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    asphalt.repeat.set(1, 1);
    mk(2 * 300, 300 + 282, 0, (282 - 300) / 2, 0, this.asphaltMat, 16);
    const out = TX.makeGrass();
    const outMat = new THREE.MeshStandardMaterial({ map: out, color: 0x8a9a7a, roughness: 1 });
    mk(2400, 1230 + 330, 0, (330 - 1230) / 2, -0.06, outMat, 8);
    const apron = new THREE.MeshStandardMaterial({ map: TX.makeConcrete(), roughness: 0.95 });
    mk(600, 330 - 282, 0, (282 + 330) / 2, 0.01, apron, 16);
    // quay wall
    const q = new THREE.Mesh(new THREE.BoxGeometry(2400, 2.2, 1.2), new THREE.MeshStandardMaterial({ color: 0x4a4b4c, roughness: 0.95 }));
    q.position.set(0, -1.1, WATER_Z + 0.4);
    this.group.add(q);
    // water
    this.waterNormal.repeat.set(90, 90);
    const wm = new THREE.MeshStandardMaterial({ color: 0x0b2534, roughness: 0.14, metalness: 0.75, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.4 });
    const wg = new THREE.PlaneGeometry(4000, 3000);
    wg.rotateX(-Math.PI / 2);
    const uv = wg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 4000) / 24, (uv.getY(i) * 3000) / 24);
    this.water = new THREE.Mesh(wg, wm);
    this.water.position.set(0, -1.0, WATER_Z + 1500);
    this.group.add(this.water);
    this.waterNormal.repeat.set(1, 1);
    void scene;
  }

  private makeInsts() {
    const poleG = mergeGeometries([
      colored(new THREE.CylinderGeometry(0.1, 0.14, 6.2, 8).translate(0, 3.1, 0), 0x1d2a26),
      colored(new THREE.CylinderGeometry(0.22, 0.26, 0.5, 8).translate(0, 0.25, 0), 0x1d2a26),
      colored(new THREE.BoxGeometry(0.09, 0.09, 1.5).translate(0, 6.15, 0.7), 0x1d2a26),
    ].map(stripUv))!;
    const lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
    this.pole = new Inst(poleG, lampMat, 600);
    const headG = new THREE.SphereGeometry(0.3, 10, 8);
    headG.scale(1, 0.55, 1);
    this.lampHead = new Inst(headG, this.lampHeadMat, 600, false);
    const treeG = mergeGeometries([
      colored(new THREE.CylinderGeometry(0.14, 0.2, 2.6, 6).translate(0, 1.3, 0), 0x4a3524),
      colored(new THREE.IcosahedronGeometry(1.5, 1).scale(1, 0.9, 1).translate(0, 3.5, 0), 0x4a6a2a),
      colored(new THREE.IcosahedronGeometry(1.1, 1).translate(0.9, 4.2, 0.3), 0x56772f),
      colored(new THREE.IcosahedronGeometry(1.0, 1).translate(-0.8, 4.0, -0.4), 0x3f5e25),
    ].map(stripUv))!;
    this.trees = new Inst(treeG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), 500);
    const hyd = mergeGeometries([
      colored(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 8).translate(0, 0.35, 0), 0xa02020),
      colored(new THREE.SphereGeometry(0.17, 8, 6).translate(0, 0.75, 0), 0xa02020),
      colored(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 0.5, 0), 0xa02020),
    ].map(stripUv))!;
    const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
    this.hydrants = new Inst(hyd, solidMat, 200);
    const mail = mergeGeometries([
      colored(new THREE.BoxGeometry(0.6, 0.9, 0.5).translate(0, 1.0, 0), 0x234a8a),
      colored(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6).translate(0, 0.3, 0), 0x222222),
    ].map(stripUv))!;
    this.mailboxes = new Inst(mail, solidMat, 120);
    const bench = mergeGeometries([
      colored(new THREE.BoxGeometry(1.8, 0.08, 0.5).translate(0, 0.5, 0), 0x6a4a2a),
      colored(new THREE.BoxGeometry(1.8, 0.45, 0.07).translate(0, 0.8, -0.24), 0x6a4a2a),
      colored(new THREE.BoxGeometry(0.08, 0.5, 0.5).translate(-0.85, 0.25, 0), 0x1c1c1c),
      colored(new THREE.BoxGeometry(0.08, 0.5, 0.5).translate(0.85, 0.25, 0), 0x1c1c1c),
    ].map(stripUv))!;
    this.benches = new Inst(bench, solidMat, 200);
    const bin = mergeGeometries([colored(new THREE.CylinderGeometry(0.28, 0.24, 0.8, 8).translate(0, 0.4, 0), 0x2f3a2f), colored(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 8).translate(0, 0.83, 0), 0x1a1a1a)].map(stripUv))!;
    this.bins = new Inst(bin, solidMat, 200);
    const barrel = mergeGeometries([colored(new THREE.CylinderGeometry(0.4, 0.4, 1.0, 10).translate(0, 0.5, 0), 0x3d4a5a), colored(new THREE.TorusGeometry(0.4, 0.03, 4, 10).rotateX(Math.PI / 2).translate(0, 0.3, 0), 0x22282f), colored(new THREE.TorusGeometry(0.4, 0.03, 4, 10).rotateX(Math.PI / 2).translate(0, 0.7, 0), 0x22282f)].map(stripUv))!;
    this.barrels = new Inst(barrel, solidMat, 200);
    // traffic lights
    const post = mergeGeometries([colored(new THREE.CylinderGeometry(0.1, 0.12, 4.4, 6).translate(0, 2.2, 0), 0x16201b), colored(new THREE.BoxGeometry(0.42, 1.2, 0.3).translate(0, 4.5, 0.25), 0x0e0e0e)].map(stripUv))!;
    this.sigPosts = new Inst(post, solidMat, 220);
    const lampG = new THREE.CircleGeometry(0.14, 10);
    const mkLamp = (c: number) => new Inst(lampG, new THREE.MeshBasicMaterial({ color: c, toneMapped: false, side: THREE.DoubleSide }), 220, false);
    this.lightHeads = { red: mkLamp(0xff2a1a), yellow: mkLamp(0xffc01a), green: mkLamp(0x20ff60) };
    this.insts.push(this.pole, this.lampHead, this.trees, this.hydrants, this.mailboxes, this.benches, this.bins, this.barrels, this.sigPosts);
  }
  pole!: Inst; lampHead!: Inst; trees!: Inst; hydrants!: Inst; mailboxes!: Inst; benches!: Inst; bins!: Inst; barrels!: Inst; sigPosts!: Inst;

  private lamp(x: number, z: number, ry: number) {
    const y = this.groundY(x, z);
    this.pole.add(x, y, z, ry);
    const hx = x + Math.sin(ry) * 1.4, hz = z + Math.cos(ry) * 1.4;
    this.lampHead.add(hx, y + 6.1, hz, 0);
    this.addCirc(x, z, 0.3, 6);
    this.lamps.push({ x: hx, z: hz });
  }
  private tree(x: number, z: number) {
    const c = new THREE.Color().setHSL(0.24 + this.R() * 0.06, 0.4 + this.R() * 0.2, 0.7 + this.R() * 0.5);
    this.trees.add(x, this.groundY(x, z), z, this.R() * 6, 0.85 + this.R() * 0.5, c);
    this.addCirc(x, z, 0.4, 5);
  }

  /* -------------------------------------------------------------- blocks */
  private lotColor(): V3 {
    const k = 0.82 + this.R() * 0.3;
    return [k * (0.97 + this.R() * 0.06), k, k * (0.97 + this.R() * 0.06)];
  }
  private roofProps(x0: number, x1: number, z0: number, z1: number, y: number) {
    const tr = this.batch('trim');
    const n = 1 + Math.floor(this.R() * 3);
    for (let i = 0; i < n; i++) {
      const w = 1.5 + this.R() * 2.5, d = 1.5 + this.R() * 2.5;
      const px = x0 + 2 + this.R() * Math.max(0.1, x1 - x0 - 4 - w), pz = z0 + 2 + this.R() * Math.max(0.1, z1 - z0 - 4 - d);
      const k = 0.35 + this.R() * 0.2;
      tr.solid(px, px + w, y, y + 1.2 + this.R() * 1.2, pz, pz + d, [k, k, k * 1.05]);
    }
    if (this.R() < 0.35) {
      // water tower
      const px = (x0 + x1) / 2 + (this.R() - 0.5) * (x1 - x0) * 0.4, pz = (z0 + z1) / 2 + (this.R() - 0.5) * (z1 - z0) * 0.4;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tr.solid(px + dx * 1.2 - 0.1, px + dx * 1.2 + 0.1, y, y + 2.8, pz + dz * 1.2 - 0.1, pz + dz * 1.2 + 0.1, [0.2, 0.15, 0.1]);
      tr.solid(px - 1.6, px + 1.6, y + 2.8, y + 5.6, pz - 1.6, pz + 1.6, [0.34, 0.22, 0.14]);
      tr.solid(px - 1.7, px + 1.7, y + 5.6, y + 5.8, pz - 1.7, pz + 1.7, [0.2, 0.15, 0.1]);
    }
    if (this.R() < 0.25) {
      const px = x0 + 2 + this.R() * (x1 - x0 - 4);
      tr.solid(px, px + 0.9, y, y + 3.2, z0 + 2, z0 + 2.9, [0.4, 0.2, 0.15]);
    }
  }

  /** generic building. returns top height */
  private building(x0: number, x1: number, z0: number, z1: number, o: { floors: number; style?: number; ghost?: boolean; shop?: { n: boolean; s: boolean; e: boolean; w: boolean }; tiers?: boolean; noCollide?: boolean; tag?: string }) {
    const style = o.style ?? Math.floor(this.R() * this.facadeMats.length);
    const fb = this.batch('facade' + style);
    const col = this.lotColor();
    const uo = Math.floor(this.R() * 4) * 0.25;
    let H = o.floors * 4;
    const tr = this.batch('trim');
    const trimCol: V3 = [0.78 * col[0], 0.75 * col[1], 0.68 * col[2]];
    const wide = x1 - x0 >= 20 && z1 - z0 >= 20;
    if (o.tiers && o.floors >= 8 && wide) {
      const baseH = (o.floors - 3) * 4;
      fb.walls(x0, x1, 0, baseH, z0, z1, col, uo);
      this.batch('roof').top(x0, x1, z0, z1, baseH, [x0 / 8, z0 / 8, x1 / 8, z1 / 8], [0.8, 0.8, 0.8]);
      tr.solid(x0 - 0.25, x1 + 0.25, baseH - 0.1, baseH + 0.6, z0 - 0.25, z1 + 0.25, trimCol);
      const ins = 4;
      fb.walls(x0 + ins, x1 - ins, baseH, H, z0 + ins, z1 - ins, col, uo + 0.125);
      x0 += ins; x1 -= ins; z0 += ins; z1 -= ins;
    } else {
      fb.walls(x0, x1, 0, H, z0, z1, col, uo);
    }
    this.batch('roof').top(x0, x1, z0, z1, H, [x0 / 8, z0 / 8, x1 / 8, z1 / 8], [0.8, 0.8, 0.8]);
    tr.solid(x0 - 0.25, x1 + 0.25, H - 0.1, H + 0.7, z0 - 0.25, z1 + 0.25, trimCol);
    // parapet
    tr.solid(x0, x1, H + 0.7, H + 1.0, z0, z0 + 0.25, trimCol);
    tr.solid(x0, x1, H + 0.7, H + 1.0, z1 - 0.25, z1, trimCol);
    tr.solid(x0, x0 + 0.25, H + 0.7, H + 1.0, z0, z1, trimCol);
    tr.solid(x1 - 0.25, x1, H + 0.7, H + 1.0, z0, z1, trimCol);
    this.roofProps(x0, x1, z0, z1, H + 0.1);
    return H;
  }
  private shopStrip(side: 'n' | 's' | 'e' | 'w', x0: number, x1: number, z0: number, z1: number) {
    const si = Math.floor(this.R() * 4);
    const b = this.batch('shop' + si);
    const hgt = 4.5, o = 0.14;
    const u0 = Math.floor(this.R() * 3) * 0.25;
    const col: V3 = [1, 1, 1];
    if (side === 's') { const w = x1 - x0; b.quad([x0, 0, z1 + o], [x1, 0, z1 + o], [x1, hgt, z1 + o], [x0, hgt, z1 + o], [u0, 0, u0 + w / 16, 1], col); }
    if (side === 'n') { const w = x1 - x0; b.quad([x1, 0, z0 - o], [x0, 0, z0 - o], [x0, hgt, z0 - o], [x1, hgt, z0 - o], [u0, 0, u0 + w / 16, 1], col); }
    if (side === 'e') { const w = z1 - z0; b.quad([x1 + o, 0, z1], [x1 + o, 0, z0], [x1 + o, hgt, z0], [x1 + o, hgt, z1], [u0, 0, u0 + w / 16, 1], col); }
    if (side === 'w') { const w = z1 - z0; b.quad([x0 - o, 0, z0], [x0 - o, 0, z1], [x0 - o, hgt, z1], [x0 - o, hgt, z0], [u0, 0, u0 + w / 16, 1], col); }
    // awning (3D)
    if (this.R() < 0.6) {
      const am = ['awnR', 'awnG', 'awnB'][Math.floor(this.R() * 3)];
      const ab = this.batch(am);
      const d = 1.6, y0 = 3.4, y1 = 2.7;
      if (side === 's') { const a = x0 + 2, bq = x1 - 2; ab.quad([a, y1, z1 + o + d], [bq, y1, z1 + o + d], [bq, y0, z1 + o], [a, y0, z1 + o], [0, 0, (bq - a) / 3, 1]); }
      if (side === 'n') { const a = x0 + 2, bq = x1 - 2; ab.quad([bq, y1, z0 - o - d], [a, y1, z0 - o - d], [a, y0, z0 - o], [bq, y0, z0 - o], [0, 0, (bq - a) / 3, 1]); }
      if (side === 'e') { const a = z0 + 2, bq = z1 - 2; ab.quad([x1 + o + d, y1, bq], [x1 + o + d, y1, a], [x1 + o, y0, a], [x1 + o, y0, bq], [0, 0, (bq - a) / 3, 1]); }
      if (side === 'w') { const a = z0 + 2, bq = z1 - 2; ab.quad([x0 - o - d, y1, a], [x0 - o - d, y1, bq], [x0 - o, y0, bq], [x0 - o, y0, a], [0, 0, (bq - a) / 3, 1]); }
    }
  }

  private subdivide(x0: number, x1: number, z0: number, z1: number, bx: { x0: number; x1: number; z0: number; z1: number }, ghost: boolean, cx: number, cz: number, depth = 0) {
    const w = x1 - x0, d = z1 - z0;
    const unit = 4;
    const canX = w >= 24, canZ = d >= 24;
    if ((canX || canZ) && (depth < 1 || this.R() < 0.78) && (w > 28 || d > 28 || this.R() < 0.55)) {
      const splitX = canX && (!canZ || w > d || (w === d && this.R() < 0.5));
      if (splitX) {
        const k = Math.round(((0.38 + this.R() * 0.24) * w) / unit) * unit;
        const m = x0 + clamp(k, 12, w - 12);
        this.subdivide(x0, m, z0, z1, bx, ghost, cx, cz, depth + 1);
        this.subdivide(m, x1, z0, z1, bx, ghost, cx, cz, depth + 1);
      } else {
        const k = Math.round(((0.38 + this.R() * 0.24) * d) / unit) * unit;
        const m = z0 + clamp(k, 12, d - 12);
        this.subdivide(x0, x1, z0, m, bx, ghost, cx, cz, depth + 1);
        this.subdivide(x0, x1, m, z1, bx, ghost, cx, cz, depth + 1);
      }
      return;
    }
    const dc = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) / 330;
    const maxF = Math.round(THREE.MathUtils.lerp(12, 4, Math.min(1, dc)));
    const floors = ghost ? 4 + Math.floor(this.R() * 8) : 3 + Math.floor(this.R() * (maxF - 2));
    const eps = 0.01;
    const shop = { n: Math.abs(z0 - bx.z0) < eps, s: Math.abs(z1 - bx.z1) < eps, w: Math.abs(x0 - bx.x0) < eps, e: Math.abs(x1 - bx.x1) < eps };
    const H = this.building(x0, x1, z0, z1, { floors, ghost, tiers: true });
    if (!ghost) {
      this.addBox(x0, x1, z0, z1, H);
      if (shop.n) this.shopStrip('n', x0, x1, z0, z1);
      if (shop.s) this.shopStrip('s', x0, x1, z0, z1);
      if (shop.e) this.shopStrip('e', x0, x1, z0, z1);
      if (shop.w) this.shopStrip('w', x0, x1, z0, z1);
    }
    void cx; void cz;
  }

  private slab(bi: number, bj: number) {
    const cx = blockCenter(bi), cz = blockCenter(bj), h = BLOCK / 2;
    const sw = this.batch('sidewalk');
    sw.top(cx - h, cx + h, cz - h, cz + h, SIDEWALK_H, [(cx - h) / 8, (cz - h) / 8, (cx + h) / 8, (cz + h) / 8], [1, 1, 1]);
    const cu = this.batch('trim');
    const g: V3 = [0.5, 0.5, 0.48];
    cu.quad([cx - h, 0, cz + h], [cx + h, 0, cz + h], [cx + h, SIDEWALK_H, cz + h], [cx - h, SIDEWALK_H, cz + h], [0, 0, 1, 1], g);
    cu.quad([cx + h, 0, cz - h], [cx - h, 0, cz - h], [cx - h, SIDEWALK_H, cz - h], [cx + h, SIDEWALK_H, cz - h], [0, 0, 1, 1], g);
    cu.quad([cx + h, 0, cz + h], [cx + h, 0, cz - h], [cx + h, SIDEWALK_H, cz - h], [cx + h, SIDEWALK_H, cz + h], [0, 0, 1, 1], g);
    cu.quad([cx - h, 0, cz - h], [cx - h, 0, cz + h], [cx - h, SIDEWALK_H, cz + h], [cx - h, SIDEWALK_H, cz - h], [0, 0, 1, 1], g);
  }

  private streetFurniture(bi: number, bj: number) {
    const cx = blockCenter(bi), cz = blockCenter(bj), e = BLOCK / 2 - 1.2;
    // lamps near corners + mid-sides
    const spots: [number, number, number][] = [];
    for (const s of [-1, 1]) {
      spots.push([cx + s * 16, cz + e, s > 0 ? Math.PI : Math.PI], [cx + s * 16, cz - e, 0], [cx + e, cz + s * 16, -Math.PI / 2], [cx - e, cz + s * 16, Math.PI / 2]);
    }
    for (const [x, z, ry] of spots) this.lamp(x, z, ry);
    // trees
    for (const t of [-24, -8, 8, 24]) {
      if (this.R() < 0.75) this.tree(cx + t, cz + e - 1.0);
      if (this.R() < 0.75) this.tree(cx + t, cz - e + 1.0);
      if (this.R() < 0.75) this.tree(cx + e - 1.0, cz + t);
      if (this.R() < 0.75) this.tree(cx - e + 1.0, cz + t);
    }
    // small props
    const side = () => {
      const sd = Math.floor(this.R() * 4), t = (this.R() - 0.5) * 50;
      return sd === 0 ? { x: cx + t, z: cz + e - 0.6 } : sd === 1 ? { x: cx + t, z: cz - e + 0.6 } : sd === 2 ? { x: cx + e - 0.6, z: cz + t } : { x: cx - e + 0.6, z: cz + t };
    };
    for (let i = 0; i < 2; i++) { const p = side(); this.hydrants.add(p.x, SIDEWALK_H, p.z); this.addCirc(p.x, p.z, 0.25, 1); }
    if (this.R() < 0.6) { const p = side(); this.mailboxes.add(p.x, SIDEWALK_H, p.z, this.R() * 6); this.addCirc(p.x, p.z, 0.35, 1.5); }
    for (let i = 0; i < 2; i++) { const p = side(); this.bins.add(p.x, SIDEWALK_H, p.z); this.addCirc(p.x, p.z, 0.3, 1); }
    if (this.R() < 0.6) { const p = side(); const horiz = Math.abs(Math.abs(p.z - cz) - e) < 1.5; this.benches.add(p.x, SIDEWALK_H, p.z, horiz ? (p.z > cz ? Math.PI : 0) : (p.x > cx ? -Math.PI / 2 : Math.PI / 2)); }
  }

  private fillRes(bi: number, bj: number, ghost: boolean, rect?: { x0: number; x1: number; z0: number; z1: number }) {
    const cx = blockCenter(bi), cz = blockCenter(bj), h = BLOCK / 2 - 5;
    const bx = { x0: cx - h, x1: cx + h, z0: cz - h, z1: cz + h };
    const r = rect ?? bx;
    this.subdivide(r.x0, r.x1, r.z0, r.z1, bx, ghost, cx, cz);
  }

  private sign(tex: THREE.Texture, x: number, y: number, z: number, w: number, h: number, ry: number, emissive = true, collect = true) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: emissive ? 0.5 : 0, roughness: 0.6 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.group.add(m);
    if (collect) this.signMats.push(mat);
    return m;
  }

  private buildBlock(bi: number, bj: number, ghost: boolean) {
    this.slab(bi, bj);
    const key = `${bi},${bj}`;
    const kinds: Record<string, string> = {
      '1,1': 'restaurant', '3,1': 'pawn', '4,1': 'bar', '2,2': 'police', '1,3': 'garage', '2,3': 'bank', '4,4': 'hotel',
      '0,2': 'park', '5,2': 'park', '2,4': 'park', '3,3': 'office',
    };
    let kind = ghost ? 'res' : kinds[key] ?? 'res';
    if (bj === 5 && !ghost) kind = 'dock';
    if (!ghost) this.streetFurniture(bi, bj);
    if (kind === 'res' || kind === 'office') this.fillRes(bi, bj, ghost);
    else if (kind === 'park') this.buildPark(bi, bj);
    else if (kind === 'dock') this.buildDock(bi, bj);
    else this.buildLandmark(kind, bi, bj);
  }

  private buildPark(bi: number, bj: number) {
    const cx = blockCenter(bi), cz = blockCenter(bj), h = BLOCK / 2 - 4;
    const g = this.batch('grass');
    g.top(cx - h, cx + h, cz - h, cz + h, SIDEWALK_H + 0.03, [(cx - h) / 8, (cz - h) / 8, (cx + h) / 8, (cz + h) / 8], [0.9, 0.95, 0.85]);
    const c = this.batch('concrete');
    c.top(cx - 2.5, cx + 2.5, cz - h, cz + h, SIDEWALK_H + 0.05, [0, 0, 1, 12], [1, 1, 1]);
    c.top(cx - h, cx + h, cz - 2.5, cz + 2.5, SIDEWALK_H + 0.06, [0, 0, 12, 1], [1, 1, 1]);
    this.parkRects.push({ x0: cx - h, x1: cx + h, z0: cz - h, z1: cz + h });
    // fountain
    const tr = this.batch('trim');
    tr.solid(cx - 5, cx + 5, SIDEWALK_H, SIDEWALK_H + 0.8, cz - 5, cz + 5, [0.55, 0.55, 0.52]);
    tr.solid(cx - 4.4, cx + 4.4, SIDEWALK_H + 0.8, SIDEWALK_H + 0.82, cz - 4.4, cz + 4.4, [0.1, 0.25, 0.35]);
    tr.solid(cx - 0.6, cx + 0.6, SIDEWALK_H, SIDEWALK_H + 2.6, cz - 0.6, cz + 0.6, [0.6, 0.6, 0.58]);
    tr.solid(cx - 1.5, cx + 1.5, SIDEWALK_H + 2.6, SIDEWALK_H + 2.9, cz - 1.5, cz + 1.5, [0.6, 0.6, 0.58]);
    this.addBox(cx - 5, cx + 5, cz - 5, cz + 5, 1.2);
    for (let i = 0; i < 30; i++) {
      const x = cx + (this.R() - 0.5) * 2 * (h - 2), z = cz + (this.R() - 0.5) * 2 * (h - 2);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      this.tree(x, z);
    }
    for (const [dx, dz, ry] of [[0, 9, Math.PI], [0, -9, 0], [9, 0, -Math.PI / 2], [-9, 0, Math.PI / 2]] as [number, number, number][]) {
      this.benches.add(cx + dx + (dx === 0 ? 4 : 0), SIDEWALK_H, cz + dz + (dz === 0 ? 4 : 0), ry);
    }
    for (let i = 0; i < 4; i++) this.lamp(cx + (i < 2 ? -1 : 1) * 8, cz + (i % 2 ? 1 : -1) * 8, i * 1.57);
  }

  /* ---------------------------------------------------------- landmarks */
  private buildLandmark(kind: string, bi: number, bj: number) {
    const cx = blockCenter(bi), cz = blockCenter(bj), h = BLOCK / 2 - 5;
    const front: 'N' | 'S' = kind === 'garage' || kind === 'bank' || kind === 'hotel' ? 'N' : 'S';
    const f = front === 'S' ? 1 : -1;
    // local→world (lz measured from front edge going inward)
    const zf = (d: number) => cz + f * (h - d);
    const terr = kind === 'police' || kind === 'bank' ? 10 : 8;
    const depth = kind === 'hotel' ? 40 : 36;
    const za = zf(terr), zb = zf(terr + depth);
    const bz0 = Math.min(za, zb), bz1 = Math.max(za, zb);
    const styleMap: Record<string, number> = { restaurant: 6, pawn: 1, bar: 1, police: 3, garage: 3, bank: 4, hotel: 2 };
    const floors = kind === 'hotel' ? 16 : kind === 'bank' ? 6 : kind === 'police' ? 7 : kind === 'garage' ? 3 : 5;
    const x0 = cx - h, x1 = cx + h;
    const H = this.building(x0, x1, bz0, bz1, { floors, style: styleMap[kind], tiers: kind === 'hotel' });
    this.addBox(x0, x1, bz0, bz1, H, kind);
    // back lots
    const back0 = front === 'S' ? cz - h : bz1 + 0, back1 = front === 'S' ? bz0 : cz + h;
    const rect = front === 'S' ? { x0, x1, z0: cz - h, z1: bz0 } : { x0, x1, z0: bz1, z1: cz + h };
    void back0; void back1;
    this.fillRes(bi, bj, false, rect);
    // front side strip of sidewalk-level terrace
    const tr = this.batch('trim');
    const frontZ = front === 'S' ? bz1 : bz0; // wall z facing street
    const ry = front === 'S' ? 0 : Math.PI;
    const doorZ = frontZ + f * 4;
    const rot = ry;
    const landmark: Landmark = { name: kind, x: cx, z: frontZ + f * (terr * 0.5 + 1), face: front, cx, cz };
    this.landmarks[kind] = landmark;
    const o = 0.12 * f;
    const lit = (t: THREE.Texture, x: number, y: number, w: number, hh: number, zz = frontZ + o) => this.sign(t, x, y, zz + 0.03 * f, w, hh, rot);
    // ground floor facade strip: dark glass & door
    const shopTex = (() => {
      switch (kind) {
        case 'restaurant': return TX.makeSign(["VINCENZO'S", 'RISTORANTE'], { color: '#e6c36a', bg: '#1a0f0c', w: 640, h: 200 });
        case 'pawn': return TX.makeSign(["TONY'S", 'PAWN & ARMS'], { color: '#f0c850', bg: '#101a12', w: 640, h: 200 });
        case 'bar': return TX.makeSign(['LUCKY DICE', 'BAR & JAZZ'], { color: '#ff5fa2', bg: '#0b0610', w: 640, h: 200, neon: true });
        case 'police': return TX.makeSign(['IRON HARBOR', 'POLICE DEPT.'], { color: '#9fc3ff', bg: '#0a1020', w: 640, h: 200 });
        case 'garage': return TX.makeSign(["GINO'S GARAGE", 'REPAIRS • TAXIS'], { color: '#ffb347', bg: '#161008', w: 640, h: 200 });
        case 'bank': return TX.makeSign(['IRON HARBOR', 'BANK & TRUST'], { color: '#e8cf84', bg: '#0f1410', w: 640, h: 200 });
        default: return TX.makeSign(['CRANE HOTEL'], { color: '#6fe6ff', bg: '#05101a', w: 640, h: 200, neon: true });
      }
    })();
    const gw = kind === 'garage' ? 9 : 5;
    // doorway dark recess + frame
    const door = tr; // frame
    const dx0 = cx - gw / 2, dx1 = cx + gw / 2;
    const zface = frontZ + o;
    door.solid(dx0 - 0.3, dx0, 0, 4.2, Math.min(zface, zface + 0.4 * f), Math.max(zface, zface + 0.4 * f), [0.3, 0.25, 0.18]);
    door.solid(dx1, dx1 + 0.3, 0, 4.2, Math.min(zface, zface + 0.4 * f), Math.max(zface, zface + 0.4 * f), [0.3, 0.25, 0.18]);
    door.solid(dx0 - 0.3, dx1 + 0.3, 4.2, 4.6, Math.min(zface, zface + 0.4 * f), Math.max(zface, zface + 0.4 * f), [0.3, 0.25, 0.18]);
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(gw, 4.2), new THREE.MeshStandardMaterial({ color: kind === 'garage' ? 0x4a5560 : 0x0d0a08, roughness: 0.5, metalness: 0.3, emissive: 0xffc070, emissiveIntensity: 0 }));
    dm.position.set(cx, 2.1, zface + 0.05 * f);
    dm.rotation.y = rot;
    this.glowMats.push(dm.material as THREE.MeshStandardMaterial);
    this.group.add(dm);
    // big sign above door
    lit(shopTex, cx, 5.6, 9, 2.8);
    // side windows (display)
    const winTex = TX.makeShopfront(900 + bi * 7 + bj);
    const side = (xs: number) => {
      const ww = (x1 - x0) / 2 - gw / 2 - 2.5;
      const m = new THREE.MeshStandardMaterial({ map: winTex.map, emissiveMap: winTex.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
      this.shopMats.push(m);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(ww, 3.8), m);
      const uv = p.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ww / 16 + 0.3, uv.getY(i) * 0.9 + 0.1);
      p.position.set(cx + xs * (gw / 2 + 1.5 + ww / 2), 2.4, zface + 0.04 * f);
      p.rotation.y = rot;
      this.group.add(p);
    };
    if (kind !== 'garage') { side(-1); side(1); }
    // steps / terrace
    const stepsD = kind === 'bank' || kind === 'police' ? 4 : 1.2;
    tr.solid(cx - 8, cx + 8, SIDEWALK_H, SIDEWALK_H + 0.5, Math.min(frontZ, frontZ + f * stepsD), Math.max(frontZ, frontZ + f * stepsD), [0.6, 0.58, 0.54]);
    this.spots[kind + 'Door'] = { x: cx, z: frontZ + f * (stepsD + 2.5) };

    if (kind === 'restaurant') {
      const awn = this.batch('awnR');
      const d = 4.5;
      awn.quad([cx - 7, 4.4, frontZ + f * d], [cx + 7, 4.4, frontZ + f * d], [cx + 7, 5.2, frontZ + f], [cx - 7, 5.2, frontZ + f], [0, 0, 5, 1]);
      // terrace tables with umbrellas
      const tg = new THREE.CylinderGeometry(0.55, 0.55, 0.06, 12);
      const ug = new THREE.ConeGeometry(1.6, 0.7, 10);
      const tm = M(0xefe6d0, 0.6), um = M(0x9a2a2a, 0.8), pm = M(0x2a2a2a, 0.5, 0.5), cm = M(0x3b2a1c, 0.7);
      let k = 0;
      for (const tx of [-14, -9, 9, 14, -19, 19]) {
        const wx = cx + tx, wz = frontZ + f * 5.6;
        const g = new THREE.Group();
        const top = new THREE.Mesh(tg, tm); top.position.y = 0.75;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), pm); pole.position.y = 1.2;
        const um2 = new THREE.Mesh(ug, um); um2.position.y = 2.5;
        um2.castShadow = true;
        g.add(top, pole, um2);
        for (let c = 0; c < 4; c++) {
          const ch = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.4), cm);
          const a = (c / 4) * 6.283 + k;
          ch.position.set(Math.cos(a) * 0.95, 0.45, Math.sin(a) * 0.95);
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.05), cm);
          back.position.set(Math.cos(a) * 1.15, 0.7, Math.sin(a) * 1.15);
          back.rotation.y = -a + Math.PI / 2;
          g.add(ch, back);
        }
        g.position.set(wx, SIDEWALK_H, wz);
        this.group.add(g);
        this.addCirc(wx, wz, 1.0, 1);
        k++;
      }
      // string lights
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a0, toneMapped: false }), 60);
      const dd = new THREE.Object3D();
      for (let i = 0; i < 60; i++) {
        const t = i / 59;
        dd.position.set(cx - 22 + t * 44, 4.8 - Math.sin(t * Math.PI * 6) * 0.2 - 0.3, frontZ + f * 7.6);
        dd.updateMatrix();
        bulbs.setMatrixAt(i, dd.matrix);
      }
      this.group.add(bulbs);
    }
    if (kind === 'bar') {
      const neon = TX.makeSign(['★ JAZZ ★'], { color: '#59d8ff', bg: '#05080f', w: 256, h: 512, neon: true });
      this.sign(neon, cx - 8, 9, frontZ + 1.2 * f, 2.2, 5, rot);
      const dice = TX.makeSign(['⚀ ⚂ ⚅'], { color: '#ffd24a', bg: '#0a0504', w: 512, h: 128, neon: true });
      this.sign(dice, cx + 8, 8, frontZ + 0.2 * f, 6, 1.6, rot);
    }
    if (kind === 'pawn') {
      for (const dx of [-1.2, 0, 1.2]) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), M(0xd4a62a, 0.3, 0.9));
        ball.position.set(cx + 7.5 + dx * 0.9, 4.2 + (dx === 0 ? 0.5 : 0), frontZ + 0.7 * f);
        this.group.add(ball);
      }
      this.spots.shop = { x: cx, z: frontZ + f * 4.5 };
    }
    if (kind === 'police') {
      for (const s of [-1, 1]) {
        const lampM = new THREE.MeshStandardMaterial({ color: 0x2a60ff, emissive: 0x3070ff, emissiveIntensity: 1.5 });
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), lampM);
        l.position.set(cx + s * 4.2, 3.4, frontZ + f * 0.9);
        this.group.add(l);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 6), M(0xaaaaaa, 0.4, 0.8));
        pole.position.set(cx + s * 11, 4.5, frontZ + f * 3);
        this.group.add(pole);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.2), new THREE.MeshStandardMaterial({ color: s > 0 ? 0x1f3a8a : 0x8a1f1f, side: THREE.DoubleSide, roughness: 0.9 }));
        flag.position.set(cx + s * 11 + 1, 6.8, frontZ + f * 3);
        flag.rotation.y = Math.PI / 2;
        this.group.add(flag);
      }
    }
    if (kind === 'bank') {
      for (let i = -3; i <= 3; i++) {
        if (Math.abs(i) < 1) continue;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 9, 14), M(0xd6cfb8, 0.7));
        col.position.set(cx + i * 3.2, 4.5, frontZ + f * 4.8);
        col.castShadow = true;
        this.group.add(col);
        this.addCirc(cx + i * 3.2, frontZ + f * 4.8, 0.6, 9);
      }
      tr.solid(cx - 12, cx + 12, 9, 10, Math.min(frontZ, frontZ + f * 5.6), Math.max(frontZ, frontZ + f * 5.6), [0.8, 0.77, 0.7]);
      this.spots.bankDoor = { x: cx, z: frontZ + f * 6.5 };
    }
    if (kind === 'garage') {
      for (let i = 0; i < 5; i++) {
        const bx = cx - 14 + i * 1.1, bz = frontZ + f * 2.2;
        this.barrels.add(bx, SIDEWALK_H, bz, 0);
      }
      this.spots.garageDoor = { x: cx, z: frontZ + f * 7 };
      this.spots.garageCar = { x: cx + 14, z: frontZ + f * 13 };
    }
    if (kind === 'hotel') {
      const vs = TX.makeSign(['CRANE', 'HOTEL'], { color: '#7fe9ff', bg: '#04101a', w: 256, h: 640, neon: true });
      this.sign(vs, cx + 14, H - 14, frontZ + 1.2 * f, 4, 10, rot);
      const roofS = TX.makeSign(['CRANE HOTEL'], { color: '#7fe9ff', bg: '#04101a', w: 1024, h: 200, neon: true });
      this.sign(roofS, cx, H + 3.2, frontZ - 0.01 * f, 20, 4, rot, true);
      const canopy = this.batch('awnB');
      canopy.quad([cx - 8, 4.4, frontZ + f * 6], [cx + 8, 4.4, frontZ + f * 6], [cx + 8, 5.0, frontZ + f * 0.5], [cx - 8, 5.0, frontZ + f * 0.5], [0, 0, 6, 1]);
    }
    // landmark-specific spawn / door markers
    this.landmarks[kind].x = this.spots[kind + 'Door']?.x ?? landmark.x;
    this.landmarks[kind].z = this.spots[kind + 'Door']?.z ?? landmark.z;
    void doorZ;
  }

  /* ---------------------------------------------------------------- dock */
  private container(x: number, z: number, along: 'x' | 'z', y = 0, ci?: number) {
    const idx = ci ?? Math.floor(this.R() * 6);
    const b = this.batch('cont' + idx);
    const L = 12, W = 2.5, Hh = 2.6;
    const x0 = along === 'x' ? x - L / 2 : x - W / 2, x1 = along === 'x' ? x + L / 2 : x + W / 2;
    const z0 = along === 'x' ? z - W / 2 : z - L / 2, z1 = along === 'x' ? z + W / 2 : z + L / 2;
    const k = 0.85 + this.R() * 0.3;
    const col: V3 = [k, k, k];
    const s = 6;
    // sides get corrugation uv across length
    b.quad([x0, y, z1], [x1, y, z1], [x1, y + Hh, z1], [x0, y + Hh, z1], [0, 0, (x1 - x0) / s, 1], col);
    b.quad([x1, y, z0], [x0, y, z0], [x0, y + Hh, z0], [x1, y + Hh, z0], [0, 0, (x1 - x0) / s, 1], col);
    b.quad([x1, y, z1], [x1, y, z0], [x1, y + Hh, z0], [x1, y + Hh, z1], [0, 0, (z1 - z0) / s, 1], col);
    b.quad([x0, y, z0], [x0, y, z1], [x0, y + Hh, z1], [x0, y + Hh, z0], [0, 0, (z1 - z0) / s, 1], col);
    b.top(x0, x1, z0, z1, y + Hh, [0, 0, 1, 1], [k * 0.8, k * 0.8, k * 0.8]);
    if (y === 0) this.addBox(x0, x1, z0, z1, Hh * (this.R() < 0.3 ? 2 : 1));
    return { x0, x1, z0, z1 };
  }
  private crate(x: number, z: number, s = 1.4, y = 0) {
    const w = this.batch('wood');
    const k = 0.8 + this.R() * 0.3;
    w.solid(x - s / 2, x + s / 2, y, y + s, z - s / 2, z + s / 2, [k, k, k], 2);
    if (y === 0) this.addBox(x - s / 2, x + s / 2, z - s / 2, z + s / 2, s);
  }
  private buildDock(bi: number, bj: number) {
    const cx = blockCenter(bi), cz = blockCenter(bj), h = BLOCK / 2 - 5;
    const conc = this.batch('concrete');
    conc.top(cx - h - 5, cx + h + 5, cz - h - 5, cz + h + 5, SIDEWALK_H + 0.02, [(cx - h) / 16, (cz - h) / 16, (cx + h) / 16, (cz + h) / 16], [0.9, 0.9, 0.9]);
    const craneYard = bi === 2;
    // warehouse
    const wz0 = craneYard ? cz + 6 : cz - h, wz1 = craneYard ? cz + h : cz - h + 20;
    const mw = this.batch('metalwall');
    const hh = 12;
    const col: V3 = [0.85, 0.85, 0.8];
    mw.walls(cx - h, cx + h, 0, hh, wz0, wz1, col, 0, 4);
    this.batch('roof').top(cx - h, cx + h, wz0, wz1, hh, [0, 0, 7, 3], [0.9, 0.9, 0.9]);
    const tr = this.batch('trim');
    tr.solid(cx - h - 0.3, cx + h + 0.3, hh, hh + 0.5, wz0 - 0.3, wz1 + 0.3, [0.25, 0.25, 0.26]);
    this.addBox(cx - h, cx + h, wz0, wz1, hh, 'warehouse');
    const fz = craneYard ? wz0 : wz1; // door side
    void fz;
    const dirF = craneYard ? -1 : 1;
    tr.solid(cx - 5, cx + 5, 0, 7, fz - (craneYard ? 0.3 : -0.01), fz + (craneYard ? 0.01 : 0.3), [0.12, 0.1, 0.08]);
    const wt = TX.makeSign(craneYard ? ['CRANE & SONS', 'IMPORT / EXPORT'] : ['DOCK ' + (bi + 3), 'WAREHOUSE'], { color: '#e6e0c8', bg: '#1a1d20', w: 640, h: 200 });
    this.sign(wt, cx, 9, fz + dirF * -0.05 * -1 + (craneYard ? -0.1 : 0.1), 9, 2.8, craneYard ? Math.PI : 0, true);
    // lights over warehouse door
    for (const s of [-1, 1]) this.lampHead.add(cx + s * 7, 7.5, fz + dirF * 0.6, 0);
    this.lamps.push({ x: cx, z: fz + dirF * 3 });
    // containers
    if (craneYard) {
      // row west/east
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
        this.container(cx + sx * 22, cz - 22 + k * 12.5 + 6, 'z');
        if (this.R() < 0.6) this.container(cx + sx * 22, cz - 22 + k * 12.5 + 6, 'z', 2.6, 0);
      }
      // crates + barrels in the open yard
      for (let i = 0; i < 9; i++) { const x = cx + (this.R() - 0.5) * 24, z = cz - 20 + this.R() * 22; if (Math.hypot(x - cx, z - cz) < 7) continue; this.crate(x, z, 1.2 + this.R() * 0.6); }
      for (let i = 0; i < 6; i++) { const x = cx + (this.R() - 0.5) * 26, z = cz - 22 + this.R() * 26; this.barrels.add(x, SIDEWALK_H, z); this.addCirc(x, z, 0.42, 1); }
      this.spots.craneYard = { x: cx, z: cz - 6 };
      this.spots.contraband0 = { x: cx - 10, z: cz + 3 };
      this.spots.contraband1 = { x: cx, z: cz + 3 };
      this.spots.contraband2 = { x: cx + 10, z: cz + 3 };
      for (const dx of [-8, 0, 8]) this.explosiveSpots.push({ x: cx + dx + 4, z: cz - 12 });
      this.explosiveSpots.push({ x: cx - 12, z: cz - 3 }, { x: cx + 12, z: cz - 3 });
    } else {
      for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
        if (this.R() < 0.2) continue;
        const along: 'x' | 'z' = bi % 2 ? 'x' : 'z';
        const px = cx - 22 + k * 14.5, pz = cz - 4 + r * 9;
        this.container(along === 'x' ? px : px, pz, along === 'x' ? 'x' : 'x');
        if (this.R() < 0.35) this.container(px, pz, 'x', 2.6);
      }
      for (let i = 0; i < 6; i++) { const x = cx + (this.R() - 0.5) * 50, z = cz + 24 + (this.R() - 0.5) * 3; this.crate(x, z, 1.2 + this.R() * 0.8); }
    }
    for (let i = 0; i < 3; i++) this.lamp(cx - 22 + i * 22, cz + h + 4.4, Math.PI);
  }

  /* --------------------------------------------------------------- roads */
  private buildRoads() {
    const m = this.batch('marks');
    const yel: V3 = [0.95, 0.75, 0.15], wht: V3 = [0.85, 0.85, 0.82];
    const y = 0.035;
    const strip = (x0: number, x1: number, z0: number, z1: number, c: V3) => m.top(x0, x1, z0, z1, y, [0, 0, 1, 1], c);
    const edge = ROAD_W / 2 + 2;
    for (let j = 0; j <= GRID; j++)
      for (let i = 0; i <= GRID; i++) {
        const nx = roadCoord(i), nz = roadCoord(j);
        // horizontal segment to the next node in +x
        if (i < GRID) {
          const a = nx + edge + 2, b = nx + PITCH - edge - 2;
          strip(a, b, nz - 0.35, nz - 0.15, yel); strip(a, b, nz + 0.15, nz + 0.35, yel);
          for (const off of [-5.2, 5.2]) for (let x = a; x < b - 3; x += 9) strip(x, x + 3.5, nz + off - 0.1, nz + off + 0.1, wht);
          for (const off of [-9, 9]) strip(a, b, nz + off - 0.06, nz + off + 0.06, wht);
        }
        if (j < GRID) {
          const a = nz + edge + 2, b = nz + PITCH - edge - 2;
          strip(nx - 0.35, nx - 0.15, a, b, yel); strip(nx + 0.15, nx + 0.35, a, b, yel);
          for (const off of [-5.2, 5.2]) for (let z = a; z < b - 3; z += 9) strip(nx + off - 0.1, nx + off + 0.1, z, z + 3.5, wht);
          for (const off of [-9, 9]) strip(nx + off - 0.06, nx + off + 0.06, a, b, wht);
        }
        // crosswalks + signals
        const n = this.neighbors(i, j).length;
        if (n >= 3) {
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = i + dx, nj = j + dz;
            if (ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
            const d0 = 14, d1 = 17.5;
            if (dx !== 0) {
              const xa = nx + dx * d0, xb = nx + dx * d1;
              for (let k = -11; k <= 11; k += 1.6) strip(Math.min(xa, xb), Math.max(xa, xb), nz + k - 0.4, nz + k + 0.4, wht);
              const sx = nx + dx * 12.6;
              strip(Math.min(sx, sx + dx * 0.4), Math.max(sx, sx + dx * 0.4), nz + (dx > 0 ? 0 : -11.5), nz + (dx > 0 ? 11.5 : 0), wht);
            } else {
              const za = nz + dz * d0, zb = nz + dz * d1;
              for (let k = -11; k <= 11; k += 1.6) strip(nx + k - 0.4, nx + k + 0.4, Math.min(za, zb), Math.max(za, zb), wht);
              const sz = nz + dz * 12.6;
              strip(nx + (dz > 0 ? -11.5 : 0), nx + (dz > 0 ? 0 : 11.5), Math.min(sz, sz + dz * 0.4), Math.max(sz, sz + dz * 0.4), wht);
            }
          }
          // signal poles for each approach
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            // approach travelling along d = -(dx,dz) coming from side (dx,dz)
            const ni = i + dx, nj = j + dz;
            if (ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
            const mx = -dx, mz = -dz; // travel direction
            const rx = -mz, rz = mx; // right vector
            const px = nx - mx * 13.2 + rx * 13.2, pz = nz - mz * 13.2 + rz * 13.2;
            if (this.R() < 2) this.signals.push({ x: px, z: pz, dx: mx, dz: mz, off: 0 });
            this.sigPosts.add(px, SIDEWALK_H * 0, pz, Math.atan2(-mx, -mz) + Math.PI);
            this.addCirc(px, pz, 0.2, 4);
          }
        }
      }
  }
  signalFor(index: number) { return this.signals[index]; }
  /** which signal heads show which colour — rebuild instance matrices */
  updateSignals(force = false) {
    const phase = Math.floor(this.lightTime * 2);
    if (!force && phase === this.lastPhase) return;
    this.lastPhase = phase;
    const { red, yellow, green } = this.lightHeads;
    red.n = yellow.n = green.n = 0;
    for (const s of this.signals) {
      const [ni, nj] = this.nearestNode(s.x + s.dx * 13, s.z + s.dz * 13);
      const axis: 'x' | 'z' = Math.abs(s.dx) > 0 ? 'x' : 'z';
      const st = this.lightFor(ni, nj, axis);
      const ry = Math.atan2(-s.dx, -s.dz) + Math.PI;
      const ox = s.x + Math.sin(ry) * 0.41, oz = s.z + Math.cos(ry) * 0.41;
      const y = st === 2 ? 4.9 : st === 1 ? 4.5 : 4.1;
      (st === 2 ? red : st === 1 ? yellow : green).add(ox, y, oz, ry);
    }
    red.done(); yellow.done(); green.done();
  }

  /* -------------------------------------------------------------- harbor */
  private buildHarbor(scene: THREE.Scene) {
    void scene;
    const wood = this.batch('wood');
    const tr = this.batch('trim');
    for (const p of this.piers) {
      wood.top(p.x - p.w / 2, p.x + p.w / 2, WATER_Z - 1, this.pierEnd, 0.3, [0, 0, p.w / 4, (this.pierEnd - WATER_Z + 1) / 4], [1, 1, 1]);
      // pilings
      tr.solid(p.x - p.w / 2, p.x - p.w / 2 + 0.4, -1, 0.3, WATER_Z, this.pierEnd, [0.2, 0.15, 0.1]);
      tr.solid(p.x + p.w / 2 - 0.4, p.x + p.w / 2, -1, 0.3, WATER_Z, this.pierEnd, [0.2, 0.15, 0.1]);
      for (let z = WATER_Z + 6; z < this.pierEnd; z += 12) {
        this.barrels.add(p.x - p.w / 2 + 0.5, 0.3, z);
        this.barrels.add(p.x + p.w / 2 - 0.5, 0.3, z + 6);
      }
      for (let z = WATER_Z + 15; z < this.pierEnd - 5; z += 24) {
        this.lamp(p.x - p.w / 2 + 1, z, -Math.PI / 2 * -1);
        this.lamp(p.x + p.w / 2 - 1, z + 12, Math.PI / 2 * -1);
      }
    }
    // bollards + edge posts along quay
    for (let x = -280; x <= 280; x += 14) { this.bins.add(x, 0.01, WATER_Z - 0.8); }
    // gantry cranes
    const crane = new THREE.Group();
    const red = M(0xb23a1e, 0.6, 0.3), gray = M(0x3a3d42, 0.6, 0.4);
    for (const [dx, dz] of [[-6, -4], [6, -4], [-6, 4], [6, 4]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 28, 0.8), red);
      leg.position.set(dx, 14, dz);
      crane.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(14, 2, 12), red); beam.position.y = 28; crane.add(beam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 50), red); boom.position.set(0, 29, 22); crane.add(boom);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), gray); cab.position.set(0, 26, 12); crane.add(cab);
    crane.traverse((o) => { o.castShadow = true; });
    for (const x of [-190, -60, 100, 235]) {
      const c = crane.clone();
      c.position.set(x, 0, 312);
      this.group.add(c);
      this.addBox(x - 7, x + 7, 308, 316, 28);
    }
    // moored boats
    const boatG = (len: number, col: number) => {
      const g = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(-len / 2, 0); s.lineTo(len / 2 - 2, 0); s.quadraticCurveTo(len / 2 + 1, 0.6, len / 2 + 2.5, 1.8); s.lineTo(-len / 2, 1.8); s.closePath();
      const hg = new THREE.ExtrudeGeometry(s, { depth: 3.2, bevelEnabled: false });
      hg.translate(0, -0.6, -1.6);
      hg.rotateY(Math.PI / 2);
      g.add(new THREE.Mesh(hg, M(col, 0.5, 0.2)));
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, len * 0.35), M(0xe8e4d8, 0.5));
      cabin.position.set(0, 2.4, -len * 0.1);
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.4, len * 0.3), M(0x10161c, 0.1, 0.5));
      win.position.set(0, 2.6, -len * 0.1);
      g.add(cabin, win);
      g.traverse((o) => { o.castShadow = true; });
      return g;
    };
    const boats: [number, number, number, number, number][] = [[-97, 352, 14, 0x2a4a6a, 0], [-62, 370, 11, 0x7a2a2a, 0], [57, 360, 16, 0x1f3a2a, 0], [-210, 365, 18, 0x4a4a52, 0], [205, 380, 13, 0x6a5a2a, 0]];
    for (const [x, z, l, c] of boats) {
      const b = boatG(l, c);
      b.position.set(x, -0.3, z);
      b.rotation.y = 0;
      this.group.add(b);
      this.boats.push(b);
    }
    // large freighter far out
    const ship = new THREE.Group();
    const hs = new THREE.Shape();
    hs.moveTo(-70, 0); hs.lineTo(60, 0); hs.quadraticCurveTo(85, 2, 92, 14); hs.lineTo(-70, 14); hs.closePath();
    const hg = new THREE.ExtrudeGeometry(hs, { depth: 24, bevelEnabled: false });
    hg.translate(0, -2, -12);
    hg.rotateY(Math.PI / 2);
    ship.add(new THREE.Mesh(hg, M(0x2d2f36, 0.6, 0.3)));
    const sup = new THREE.Mesh(new THREE.BoxGeometry(18, 22, 12), M(0xdedad0, 0.6)); sup.position.set(0, 24, -50); ship.add(sup);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3, 8, 10), M(0xa02a1e, 0.6)); funnel.position.set(0, 38, -52); ship.add(funnel);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, 6), M([0x9a3b2a, 0x2f5d7a, 0x3d6b3c, 0xb88a2a][(i + k) % 4], 0.6, 0.3));
      c.position.set((i - 1.5) * 3.2, 15.5 + ((k % 2) * 2.6), -26 + k * 8);
      ship.add(c);
    }
    for (let i = 0; i < 14; i++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }));
      l.position.set(((i % 2) - 0.5) * 17, 16 + Math.floor(i / 2) * 3, -43.8);
      ship.add(l);
    }
    ship.position.set(-120, -0.5, 640);
    ship.rotation.y = Math.PI / 2 * 0 + 0.15;
    this.group.add(ship);
    // lighthouse on west pier end
    const lh = new THREE.Mesh(new THREE.CylinderGeometry(2, 3, 26, 12), M(0xe8e4d8, 0.7));
    lh.position.set(-250, 13, 400);
    lh.castShadow = true;
    this.group.add(lh);
    const lhTop = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3, 12), new THREE.MeshStandardMaterial({ color: 0xffe9b0, emissive: 0xffd070, emissiveIntensity: 2 }));
    lhTop.position.set(-250, 27.5, 400);
    this.group.add(lhTop);
    this.glowMats.push(lhTop.material as THREE.MeshStandardMaterial);
    const lhBase = new THREE.Mesh(new THREE.BoxGeometry(18, 2, 18), M(0x4a4b4c, 0.9));
    lhBase.position.set(-250, -0.2, 400);
    this.group.add(lhBase);
    // boss pier set dressing — cover on pier 2
    const px = this.piers[1].x;
    for (const [dx, dz] of [[-8, 360], [8, 360], [-12, 378], [12, 380], [0, 372], [-6, 392], [7, 395]]) {
      this.crate(px + dx, dz, 1.6, 0.3);
      this.crate(px + dx + 1.7, dz + 0.4, 1.2, 0.3);
    }
    this.spots.bossPier = { x: px, z: 385 };
    this.spots.pier1 = { x: this.piers[0].x, z: 375 };
    this.spots.pier3 = { x: this.piers[2].x, z: 375 };
    for (const [dx, dz] of [[-6, 350], [8, 355], [-3, 400]]) this.explosiveSpots.push({ x: px + dx, z: dz });
    // yacht at boss pier
    const yacht = boatG(26, 0xe8e4d8);
    yacht.position.set(px + 28, -0.3, 400);
    yacht.rotation.y = 0;
    this.group.add(yacht);
    this.boats.push(yacht);
  }

  private buildBackdrop(scene: THREE.Scene) {
    // distant hills + far skyline silhouettes
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x1b2420, roughness: 1 });
    const r = mulberry32(77);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const rad = 800 + r() * 200;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad - 100;
      if (z > 300) continue;
      const g = new THREE.ConeGeometry(120 + r() * 140, 90 + r() * 140, 6);
      const m = new THREE.Mesh(g, hillMat);
      m.position.set(x, 30, z);
      this.group.add(m);
    }
    const bm = new THREE.MeshStandardMaterial({ color: 0x232a35, roughness: 0.9 });
    for (let i = 0; i < 60; i++) {
      const a = r() * Math.PI * 2;
      const rad = 420 + r() * 120;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (z > 280 || (Math.abs(x) < 330 && Math.abs(z) < 330)) continue;
      const w = 20 + r() * 40, d = 20 + r() * 40, hh = 40 + r() * 110;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), bm);
      m.position.set(x, hh / 2, z);
      this.group.add(m);
    }
    void scene;
  }

  /* ------------------------------------------------------------ finalize */
  private finalize() {
    const matFor = (name: string): THREE.Material | undefined => {
      if (name.startsWith('facade')) return this.facadeMats[parseInt(name.slice(6))];
      if (name.startsWith('shop')) return this.shopMats[parseInt(name.slice(4))];
      return this.mats.get(name);
    };
    for (const [name, b] of this.batches) {
      if (!b.pos.length) continue;
      const m = matFor(name);
      if (!m) continue;
      const mesh = b.build(m, !['marks', 'sidewalk', 'grass', 'concrete'].includes(name), true);
      this.group.add(mesh);
    }
    // vertex colored materials need white default; ok
    for (const i of this.insts) { i.done(); this.group.add(i.mesh); }
    for (const l of Object.values(this.lightHeads)) { l.done(); this.group.add(l.mesh); }
    this.updateSignals(true);
    // perimeter wall at the city edge on land
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.9 });
    const wall = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.6, d), wallMat);
      m.position.set(x, 0.8, z);
      this.group.add(m);
    };
    wall(0, -BOUND - 0.5, 2 * BOUND + 2, 1);
    wall(-BOUND - 0.5, (WATER_Z - BOUND) / 2, 1, WATER_Z + BOUND);
    wall(BOUND + 0.5, (WATER_Z - BOUND) / 2, 1, WATER_Z + BOUND);
    // sorted explosive list from lamps etc fine
  }

  /* --------------------------------------------------------------- update */
  update(dt: number, night: number, rain: number, time: number) {
    this.lightTime += dt;
    this.updateSignals();
    const k = night;
    for (const m of this.facadeMats) m.emissiveIntensity = 1.5 * k;
    for (const m of this.shopMats) m.emissiveIntensity = 1.4 * k;
    for (const m of this.signMats) m.emissiveIntensity = 0.35 + 1.4 * k;
    for (const m of this.glowMats) m.emissiveIntensity = 1.2 * k;
    this.lampHeadMat.emissiveIntensity = 3 * Math.max(k, rain * 0.6);
    // wet roads
    this.asphaltMat.roughness = 0.92 - rain * 0.62;
    this.asphaltMat.color.setScalar(1 - rain * 0.35);
    this.waterNormal.offset.set(time * 0.004, time * 0.0025);
    this.water.position.y = -1.0 + Math.sin(time * 0.7) * 0.03;
    for (let i = 0; i < this.boats.length; i++) {
      this.boats[i].position.y = -0.3 + Math.sin(time * 0.9 + i) * 0.08;
      this.boats[i].rotation.z = Math.sin(time * 0.7 + i * 2) * 0.012;
    }
  }

  /* -------------------------------------------------------------- minimap */
  drawMinimap() {
    const x0 = -310, z0 = -310, W = 620, Hh = 760;
    const c = document.createElement('canvas');
    c.width = W; c.height = Hh;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0d1a22';
    ctx.fillRect(0, 0, W, Hh);
    const X = (x: number) => x - x0, Z = (z: number) => z - z0;
    ctx.fillStyle = '#1b2118';
    ctx.fillRect(0, 0, W, Z(330));
    ctx.fillStyle = '#3d3f44';
    ctx.fillRect(X(-300), Z(-300), 600, 582 + 0);
    ctx.fillStyle = '#4a4a46';
    ctx.fillRect(X(-300), Z(282), 600, 48);
    // roads
    ctx.fillStyle = '#6a6c72';
    for (let i = 0; i <= GRID; i++) {
      ctx.fillRect(X(roadCoord(i) - ROAD_W / 2), Z(-282), ROAD_W, 564);
      ctx.fillRect(X(-282), Z(roadCoord(i) - ROAD_W / 2), 564, ROAD_W);
    }
    // blocks
    ctx.fillStyle = '#34353a';
    for (let bj = 0; bj < GRID; bj++) for (let bi = 0; bi < GRID; bi++) ctx.fillRect(X(blockCenter(bi) - BLOCK / 2), Z(blockCenter(bj) - BLOCK / 2), BLOCK, BLOCK);
    ctx.fillStyle = '#3c5a35';
    for (const p of this.parkRects) ctx.fillRect(X(p.x0), Z(p.z0), p.x1 - p.x0, p.z1 - p.z0);
    for (const b of this.boxes) {
      if (b.h < 3) continue;
      ctx.fillStyle = b.tag && ['restaurant', 'pawn', 'bar', 'police', 'garage', 'bank', 'hotel'].includes(b.tag) ? '#a58a4c' : '#8a8478';
      ctx.fillRect(X(b.minX), Z(b.minZ), b.maxX - b.minX, b.maxZ - b.minZ);
    }
    ctx.fillStyle = '#6a4a2a';
    for (const p of this.piers) ctx.fillRect(X(p.x - p.w / 2), Z(WATER_Z - 1), p.w, this.pierEnd - WATER_Z + 1);
    this.mapCanvas = c;
    this.mapOrigin = { x0, z0 };
  }
}
