import * as THREE from 'three';
import { type Rig, type AnimState, type CarModel, type CarKind, newAnim } from './models';
import type { L10n } from './i18n';

export type WeaponId = 'fists' | 'bat' | 'revolver' | 'shotgun' | 'smg';
export interface WeaponDef {
  id: WeaponId; name: string; dmg: number; rate: number; mag: number; reload: number; spread: number;
  pellets: number; range: number; auto: boolean; melee: boolean; sound: string; recoil: number; two: boolean; reserve: number;
}
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: 'fists', name: 'fists', dmg: 14, rate: 0.42, mag: 0, reload: 0, spread: 0, pellets: 1, range: 1.9, auto: false, melee: true, sound: '', recoil: 0, two: false, reserve: 0 },
  bat: { id: 'bat', name: 'bat', dmg: 36, rate: 0.7, mag: 0, reload: 0, spread: 0, pellets: 1, range: 2.7, auto: false, melee: true, sound: '', recoil: 0, two: false, reserve: 0 },
  revolver: { id: 'revolver', name: 'revolver', dmg: 40, rate: 0.4, mag: 6, reload: 2.0, spread: 0.008, pellets: 1, range: 120, auto: false, melee: false, sound: 'revolver', recoil: 1, two: false, reserve: 48 },
  shotgun: { id: 'shotgun', name: 'shotgun', dmg: 14, rate: 0.85, mag: 6, reload: 2.6, spread: 0.07, pellets: 8, range: 45, auto: false, melee: false, sound: 'shotgun', recoil: 1.6, two: true, reserve: 30 },
  smg: { id: 'smg', name: 'smg', dmg: 18, rate: 0.085, mag: 40, reload: 2.6, spread: 0.028, pellets: 1, range: 90, auto: true, melee: false, sound: 'smg', recoil: 0.6, two: true, reserve: 160 },
};
export const WEAPON_ORDER: WeaponId[] = ['fists', 'bat', 'revolver', 'shotgun', 'smg'];

export type Faction = 'player' | 'civ' | 'gang' | 'cop' | 'ally';

export class Actor {
  rig: Rig;
  anim: AnimState = newAnim();
  x = 0; y = 0; z = 0; heading = 0; vx = 0; vz = 0;
  hp = 100; maxHp = 100; dead = false; deadT = 0;
  faction: Faction = 'civ';
  name: L10n | string = '';
  boss = false;
  tag = '';
  weapon: WeaponId = 'fists';
  mag: Record<string, number> = {};
  reserve: Record<string, number> = {};
  reloadT = 0; fireCd = 0; meleeT = 0; meleeHit = false; aimT = 99;
  aiming = false;
  vehicle: Vehicle | null = null;
  // ai
  state = 'idle'; stateT = 0; alert = false; react = 0;
  strafeDir = 1; strafeT = 0; burst = 0; burstT = 0; skill = 0.5; dmgScale = 1;
  ringBi = 0; ringBj = 0; ringU = 0; ringDir = 1; pause = 0; flee = 0;
  speedBase = 1.4;
  losT = 0; los = false;
  isPlayer = false;
  radius = 0.4;
  lastHitBy: Actor | null = null;
  removeT = 0;
  stepT = 0;
  passive = false; // ignores player (cutscene actors)
  static = false; // never moves
  dropsLoot = true;
  stuckT = 0;
  constructor(rig: Rig) {
    this.rig = rig;
  }
  get group() { return this.rig.root; }
}

export class Vehicle {
  model: CarModel;
  kind: CarKind;
  x = 0; y = 0; z = 0; heading = 0; vx = 0; vz = 0;
  steer = 0; throttle = 0; brake = 0; handbrake = 0;
  hp = 300; maxHp = 300;
  driver: Actor | null = null;
  passengers: Actor[] = [];
  ai: 'none' | 'traffic' | 'chase' | 'parked' | 'flee' = 'parked';
  faction: 'civ' | 'cop' | 'gang' | 'player' = 'civ';
  burning = 0; exploded = false;
  pitch = 0; roll = 0;
  lightsOn = false;
  tag = '';
  maxSpeed = 34;
  accel = 14;
  wheelSpin = 0;
  // ai nav
  from: [number, number] = [0, 0];
  to: [number, number] = [0, 0];
  next: [number, number] = [0, 0];
  laneOff = 3.4;
  stuckT = 0; reverseT = 0;
  path: [number, number][] = [];
  pathT = 0;
  gunner = false; gunCd = 0;
  lastSpeed = 0;
  removeOnFar = true;
  honkT = 0;
  hitCd = 0;
  sirenT = 0;
  playerOwned = false;
  burnT = 0;
  constructor(model: CarModel, kind: CarKind) {
    this.model = model;
    this.kind = kind;
  }
  get speed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }
  get group() { return this.model.group; }
}

export interface Pickup {
  mesh: THREE.Object3D; kind: 'health' | 'ammo' | 'cash' | 'weapon';
  x: number; z: number; amount: number; weapon?: WeaponId; t: number;
}
export interface Prop {
  kind: 'barrel' | 'crate';
  mesh: THREE.Object3D; x: number; z: number; hp: number; r: number; h: number; dead: boolean; tag?: string;
}
