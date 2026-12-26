import { useSyncExternalStore } from 'react';

export type Lang = 'ar' | 'en';
export type Quality = 'low' | 'medium' | 'high';

export interface Notice {
  id: number;
  text: string;
  kind: 'info' | 'good' | 'bad' | 'money';
}

export interface HudState {
  screen: 'menu' | 'loading' | 'playing' | 'paused' | 'dead' | 'end' | 'settings' | 'controls' | 'credits';
  loadingPct: number;
  loadingText: string;
  hasSave: boolean;
  health: number;
  maxHealth: number;
  ammo: number;
  reserve: number;
  weapon: string;
  weaponName: string;
  owned: string;
  reloading: boolean;
  money: number;
  wanted: number;
  searching: boolean;
  inVehicle: boolean;
  speed: number; // km/h
  carHp: number; // 0..1
  radio: boolean;
  objective: string;
  missionTitle: string;
  freeRide: boolean;
  prompt: string;
  holdProgress: number;
  timer: number; // seconds, -1 none
  hitMarker: number;
  damageFlash: number;
  aiming: boolean;
  clock: string;
  raining: boolean;
  bossHp: number; // 0..1, -1 none
  bossName: string;
  cinematic: boolean;
  dialog: { speaker: string; text: string; idx: number; total: number } | null;
  banner: { title: string; sub: string; kind: 'pass' | 'fail' | 'chapter' } | null;
  notices: Notice[];
  deathReason: string;
  mapOpen: boolean;
  lang: Lang;
  quality: Quality;
  volume: number;
  music: number;
  sens: number;
  fov: number;
  showFps: boolean;
  fps: number;
}

const ls = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};

const defaults: HudState = {
  screen: 'menu',
  loadingPct: 0,
  loadingText: '',
  hasSave: false,
  health: 100,
  maxHealth: 100,
  ammo: 0,
  reserve: 0,
  weapon: 'fists',
  weaponName: '',
  owned: 'fists',
  reloading: false,
  money: 0,
  wanted: 0,
  searching: false,
  inVehicle: false,
  speed: 0,
  carHp: 1,
  radio: true,
  objective: '',
  missionTitle: '',
  freeRide: false,
  prompt: '',
  holdProgress: 0,
  timer: -1,
  hitMarker: 0,
  damageFlash: 0,
  aiming: false,
  clock: '17:30',
  raining: false,
  bossHp: -1,
  bossName: '',
  cinematic: false,
  dialog: null,
  banner: null,
  notices: [],
  deathReason: '',
  mapOpen: false,
  lang: (ls('ih_lang', 'ar') as Lang),
  quality: (ls('ih_quality', 'medium') as Quality),
  volume: Number(ls('ih_vol', '0.8')),
  music: Number(ls('ih_music', '0.6')),
  sens: Number(ls('ih_sens', '1')),
  fov: Number(ls('ih_fov', '65')),
  showFps: ls('ih_fps', '0') === '1',
  fps: 0,
};

let state: HudState = { ...defaults };
const listeners = new Set<() => void>();

export const getHud = () => state;
export function setHud(patch: Partial<HudState>) {
  let changed = false;
  for (const k in patch) {
    const key = k as keyof HudState;
    if (state[key] !== patch[key]) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export function useHud(): HudState {
  return useSyncExternalStore(subscribe, getHud, getHud);
}
export function saveSetting(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

let noticeId = 1;
export function notify(text: string, kind: Notice['kind'] = 'info') {
  const n: Notice = { id: noticeId++, text, kind };
  setHud({ notices: [...state.notices.slice(-3), n] });
  setTimeout(() => {
    setHud({ notices: state.notices.filter((x) => x.id !== n.id) });
  }, 4200);
}
