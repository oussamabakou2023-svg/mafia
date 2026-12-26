// Shared constants + math helpers for Iron Harbor
export const PITCH = 90; // distance between road centre lines
export const ROAD_W = 24;
export const BLOCK = PITCH - ROAD_W; // 66
export const GRID = 6; // 6x6 blocks
export const HALF = GRID / 2;
export const LANE = 6;
export const SIDEWALK_H = 0.25;
export const WATER_Z = 330; // quay edge
export const BOUND = 283;

export const roadCoord = (i: number) => (i - HALF) * PITCH; // i in 0..GRID
export const blockCenter = (i: number) => (i + 0.5 - HALF) * PITCH; // i in 0..GRID-1

export type Vec2 = { x: number; z: number };
export type Vec3 = { x: number; y: number; z: number };

export function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));
export const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export function angleDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function dampAngle(a: number, b: number, lambda: number, dt: number) {
  return a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
}
export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
export const fmtMoney = (n: number) => '$' + Math.floor(n).toLocaleString('en-US');
