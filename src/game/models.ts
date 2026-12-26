import * as THREE from 'three';
import { makeStripes, makePinstripe } from './textures';

/* ------------------------------------------------------------ materials */
const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function M(color: number | string, rough = 0.75, metal = 0, emissive?: number, ei = 0) {
  const key = `${color}|${rough}|${metal}|${emissive}|${ei}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    if (emissive !== undefined) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = ei;
    }
    matCache.set(key, m);
  }
  return m;
}
function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = shadow;
  return o;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/* ------------------------------------------------------------ characters */
export interface CharOpts {
  suit?: number;
  pants?: number;
  shirt?: number;
  tie?: number;
  skin?: number;
  hat?: 'fedora' | 'cap' | 'cloche' | 'none' | 'bowler' | 'police';
  hatColor?: number;
  hair?: number;
  female?: boolean;
  dress?: number;
  shoes?: number;
  scale?: number;
  pinstripe?: boolean;
  vest?: boolean;
}
export interface Rig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  mount: THREE.Group;
  weapons: Record<string, THREE.Group>;
  current: string;
  height: number;
}

const SKINS = [0xe8b895, 0xd9a47c, 0xc68e66, 0xf1c9a8, 0x9c6a48, 0x7a4e34];
export const SKIN_TONES = SKINS;
const pinCache = new Map<string, THREE.MeshStandardMaterial>();

export function createCharacter(o: CharOpts = {}): Rig {
  const skin = M(o.skin ?? SKINS[0], 0.6);
  let suitM = M(o.suit ?? 0x22252b, 0.8);
  if (o.pinstripe) {
    const key = String(o.suit);
    let pm = pinCache.get(key);
    if (!pm) {
      const t = makePinstripe('#' + (o.suit ?? 0x22252b).toString(16).padStart(6, '0'), '#b9b9b9');
      t.repeat.set(2, 3);
      pm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
      pinCache.set(key, pm);
    }
    suitM = pm;
  }
  const pantsM = o.female ? M(o.skin ?? SKINS[0], 0.6) : o.pinstripe ? suitM : M(o.pants ?? o.suit ?? 0x1c1e22, 0.85);
  const shirtM = M(o.shirt ?? 0xe9e6dc, 0.7);
  const shoeM = M(o.shoes ?? 0x15110e, 0.4, 0.1);
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  hips.add(mesh(box(0.34, 0.16, 0.2), pantsM, 0, 0.02, 0));

  const makeLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.1, -0.02, 0);
    leg.add(mesh(new THREE.CapsuleGeometry(0.082, 0.3, 4, 10), pantsM, 0, -0.23, 0));
    const shin = new THREE.Group();
    shin.position.y = -0.46;
    shin.add(mesh(new THREE.CapsuleGeometry(0.068, 0.28, 4, 10), o.female ? skin : pantsM, 0, -0.21, 0));
    shin.add(mesh(box(0.11, 0.07, 0.26), shoeM, 0, -0.42, 0.06));
    leg.add(shin);
    hips.add(leg);
    return { leg, shin };
  };
  const L = makeLeg(1), R = makeLeg(-1);

  const spine = new THREE.Group();
  spine.position.y = 0.95;
  root.add(spine);
  const torsoMat = o.female ? M(o.dress ?? 0x7a2e3a, 0.8) : suitM;
  const torso = mesh(new THREE.CapsuleGeometry(0.2, 0.3, 6, 14), torsoMat, 0, 0.3, 0);
  torso.scale.set(1.18, 1, 0.72);
  spine.add(torso);
  if (!o.female) {
    spine.add(mesh(box(0.13, 0.3, 0.012), shirtM, 0, 0.43, 0.148, false));
    spine.add(mesh(box(0.045, 0.3, 0.014), M(o.tie ?? 0x7a1f1f, 0.6), 0, 0.41, 0.153, false));
    const lapL = mesh(box(0.05, 0.34, 0.012), suitM, 0.085, 0.42, 0.152, false);
    lapL.rotation.z = -0.22;
    const lapR = mesh(box(0.05, 0.34, 0.012), suitM, -0.085, 0.42, 0.152, false);
    lapR.rotation.z = 0.22;
    spine.add(lapL, lapR);
    if (o.vest) spine.add(mesh(box(0.2, 0.22, 0.012), M(0x2b2a27, 0.8), 0, 0.2, 0.15, false));
    spine.add(mesh(box(0.36, 0.045, 0.2), M(0x1a1410, 0.5), 0, 0.01, 0, false));
  } else {
    const skirt = mesh(new THREE.CylinderGeometry(0.17, 0.3, 0.55, 14, 1, true), torsoMat, 0, -0.2, 0);
    (skirt.material as THREE.Material).side = THREE.DoubleSide;
    hips.add(skirt);
    skirt.position.y = -0.22;
  }
  // head
  const head = new THREE.Group();
  head.position.y = 0.76;
  spine.add(head);
  head.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 8), skin, 0, -0.05, 0, false));
  const skull = mesh(new THREE.SphereGeometry(0.115, 16, 14), skin, 0, 0.1, 0);
  skull.scale.set(0.9, 1.12, 1);
  head.add(skull);
  head.add(mesh(box(0.03, 0.05, 0.04), skin, 0, 0.08, 0.115, false));
  const eyeM = M(0x111111, 0.3);
  head.add(mesh(new THREE.SphereGeometry(0.014, 6, 6), eyeM, 0.04, 0.13, 0.1, false), mesh(new THREE.SphereGeometry(0.014, 6, 6), eyeM, -0.04, 0.13, 0.1, false));
  head.add(mesh(box(0.05, 0.012, 0.012), M(0x7a3b30, 0.6), 0, 0.03, 0.105, false));
  head.add(mesh(new THREE.SphereGeometry(0.025, 6, 6), skin, 0.105, 0.09, 0, false), mesh(new THREE.SphereGeometry(0.025, 6, 6), skin, -0.105, 0.09, 0, false));
  const hairM = M(o.hair ?? 0x2a1d14, 0.9);
  const hair = mesh(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, 0, 0.1, -0.012, false);
  hair.scale.set(0.93, 1.14, 1.04);
  head.add(hair);
  if (o.female) {
    const bob = mesh(new THREE.SphereGeometry(0.125, 12, 10), hairM, 0, 0.06, -0.03, false);
    bob.scale.set(0.95, 1.0, 1.0);
    head.add(bob);
  }
  const hat = o.hat ?? 'none';
  const hatM = M(o.hatColor ?? 0x1a1a1a, 0.7);
  if (hat === 'fedora' || hat === 'bowler') {
    const crown = mesh(new THREE.CylinderGeometry(hat === 'bowler' ? 0.09 : 0.098, 0.123, 0.115, 16), hatM, 0, 0.245, 0);
    head.add(crown);
    head.add(mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.012, 22), hatM, 0, 0.19, 0));
    head.add(mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.028, 16), M(0x40342a, 0.5), 0, 0.2, 0, false));
  } else if (hat === 'cap') {
    const cap = mesh(new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hatM, 0, 0.17, 0);
    cap.scale.set(1, 0.8, 1.1);
    head.add(cap, mesh(box(0.15, 0.01, 0.09), hatM, 0, 0.17, 0.13));
  } else if (hat === 'cloche') {
    const h = mesh(new THREE.SphereGeometry(0.135, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.68), hatM, 0, 0.12, 0);
    h.scale.set(1, 1.1, 1.05);
    head.add(h);
  } else if (hat === 'police') {
    head.add(mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.1, 16), hatM, 0, 0.23, 0), mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.01, 16), M(0x0a0a0a, 0.3, 0.2), 0, 0.185, 0.03));
    head.add(mesh(box(0.04, 0.03, 0.01), M(0xd4b24a, 0.3, 0.8), 0, 0.23, 0.12, false));
  }

  // arms
  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.265, 0.56, 0);
    const up = mesh(new THREE.CapsuleGeometry(0.058, 0.2, 4, 10), o.female ? skin : suitM, 0, -0.16, 0);
    arm.add(up);
    arm.add(mesh(new THREE.SphereGeometry(0.066, 8, 8), o.female ? skin : suitM, 0, 0.0, 0, false));
    const fore = new THREE.Group();
    fore.position.y = -0.33;
    fore.add(mesh(new THREE.CapsuleGeometry(0.05, 0.18, 4, 10), o.female ? skin : suitM, 0, -0.13, 0));
    fore.add(mesh(box(0.06, 0.02, 0.06), shirtM, 0, -0.245, 0, false));
    fore.add(mesh(new THREE.SphereGeometry(0.05, 8, 8), skin, 0, -0.29, 0, false));
    arm.add(fore);
    spine.add(arm);
    return { arm, fore };
  };
  const aL = makeArm(1), aR = makeArm(-1);
  const mount = new THREE.Group();
  mount.position.set(0, -0.3, 0.01);
  mount.rotation.x = Math.PI / 2;
  aR.fore.add(mount);

  const weapons: Record<string, THREE.Group> = {};
  for (const id of ['bat', 'revolver', 'shotgun', 'smg']) {
    const w = buildWeapon(id);
    w.visible = false;
    mount.add(w);
    weapons[id] = w;
  }
  const scale = o.scale ?? 1;
  root.scale.setScalar(scale);
  return { root, hips, spine, head, armL: aL.arm, armR: aR.arm, foreL: aL.fore, foreR: aR.fore, legL: L.leg, legR: R.leg, shinL: L.shin, shinR: R.shin, mount, weapons, current: 'fists', height: 1.85 * scale };
}

export function buildWeapon(id: string) {
  const g = new THREE.Group();
  const steel = M(0x2a2c30, 0.35, 0.8);
  const wood = M(0x5a3a22, 0.6);
  const blue = M(0x16181c, 0.4, 0.6);
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  if (id === 'revolver') {
    g.add(mesh(box(0.034, 0.11, 0.045), wood, 0, -0.04, -0.03).rotateX(-0.25) as THREE.Object3D);
    g.add(mesh(box(0.04, 0.06, 0.14), blue, 0, 0.02, 0.04));
    const drum = mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.06, 10), steel, 0, 0.02, 0.07);
    drum.rotation.x = Math.PI / 2;
    g.add(drum);
    const bar = mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.2, 8), blue, 0, 0.035, 0.18);
    bar.rotation.x = Math.PI / 2;
    g.add(bar);
    muzzle.position.set(0, 0.035, 0.29);
  } else if (id === 'shotgun') {
    g.add(mesh(box(0.045, 0.08, 0.3), wood, 0, -0.03, -0.2).rotateX(0.08) as THREE.Object3D);
    g.add(mesh(box(0.05, 0.07, 0.2), blue, 0, 0.01, 0.0));
    const b = mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.62, 8), blue, 0, 0.03, 0.4);
    b.rotation.x = Math.PI / 2;
    g.add(b);
    const pump = mesh(box(0.05, 0.05, 0.16), wood, 0, -0.01, 0.3);
    g.add(pump);
    muzzle.position.set(0, 0.03, 0.72);
  } else if (id === 'smg') {
    g.add(mesh(box(0.05, 0.09, 0.4), blue, 0, 0.01, 0.1));
    const sh = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 10), steel, 0, 0.03, 0.4);
    sh.rotation.x = Math.PI / 2;
    g.add(sh);
    const drum = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14), steel, 0, -0.1, 0.12);
    drum.rotation.z = Math.PI / 2;
    g.add(drum);
    g.add(mesh(box(0.035, 0.1, 0.04), wood, 0, -0.07, 0.34));
    g.add(mesh(box(0.045, 0.08, 0.24), wood, 0, -0.025, -0.25));
    g.add(mesh(box(0.036, 0.1, 0.04), wood, 0, -0.06, -0.02));
    muzzle.position.set(0, 0.03, 0.56);
  } else if (id === 'bat') {
    const bat = mesh(new THREE.CylinderGeometry(0.04, 0.016, 0.85, 10), M(0xb8864b, 0.55), 0, 0, 0.4);
    bat.rotation.x = Math.PI / 2;
    g.add(bat);
    g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), M(0x20160f, 0.9), 0, 0, 0.02).rotateX(Math.PI / 2) as THREE.Object3D);
    muzzle.position.set(0, 0, 0.8);
  }
  g.add(muzzle);
  return g;
}

export function muzzleOf(w: THREE.Group): THREE.Object3D | undefined {
  return w.getObjectByName('muzzle') ?? undefined;
}

export type Pose = 'idle' | 'walk' | 'aim' | 'melee' | 'dead' | 'drive' | 'panic' | 'hands';
export interface AnimState {
  phase: number;
  speed: number; // m/s
  pose: Pose;
  aimPitch: number;
  melee: number; // 0..1 progress of swing (0 = none)
  deadT: number;
  twoHanded: boolean;
  armed: boolean;
  recoil: number;
  t: number;
}
export const newAnim = (): AnimState => ({ phase: Math.random() * 6, speed: 0, pose: 'idle', aimPitch: 0, melee: 0, deadT: 0, twoHanded: false, armed: false, recoil: 0, t: 0 });

export function animate(rig: Rig, a: AnimState, dt: number) {
  a.t += dt;
  const sp = Math.min(a.speed, 7);
  a.phase += dt * (3 + sp * 1.55);
  const sw = Math.sin(a.phase);
  const amp = Math.min(sp / 3, 1) * (0.55 + Math.min(sp, 7) * 0.05);
  const walkLegs = a.pose !== 'drive' && a.pose !== 'dead';
  // legs
  if (walkLegs) {
    rig.legL.rotation.x = sw * amp;
    rig.legR.rotation.x = -sw * amp;
    rig.shinL.rotation.x = Math.max(0, -sw) * amp * 1.3;
    rig.shinR.rotation.x = Math.max(0, sw) * amp * 1.3;
    rig.hips.position.y = 0.92 - Math.abs(Math.cos(a.phase)) * 0.025 * amp * 2;
    rig.hips.rotation.x = 0;
    rig.root.rotation.x = 0;
  }
  const breathe = Math.sin(a.t * 1.8) * 0.01;
  rig.spine.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.armL.rotation.set(0, 0, 0);
  rig.armR.rotation.set(0, 0, 0);
  rig.foreL.rotation.set(0, 0, 0);
  rig.foreR.rotation.set(0, 0, 0);
  rig.root.position.y = 0;
  const aimArms = (pitch: number) => {
    rig.spine.rotation.x = -pitch * 0.6;
    rig.armR.rotation.set(-Math.PI / 2 + 0.05 - pitch * 0.4 + a.recoil * 0.15, 0.1, 0.03);
    rig.foreR.rotation.x = -0.1;
    if (a.twoHanded) {
      rig.armL.rotation.set(-Math.PI / 2 + 0.15 - pitch * 0.4, -0.5, -0.05);
      rig.foreL.rotation.x = -0.5;
    } else {
      rig.armL.rotation.x = -sw * amp * 0.5;
    }
    rig.head.rotation.x = pitch * 0.3;
  };
  switch (a.pose) {
    case 'idle':
    case 'walk': {
      if (a.armed && a.pose !== 'walk' ) {
        rig.armR.rotation.x = -0.55;
        rig.foreR.rotation.x = -0.75;
        if (a.twoHanded) { rig.armL.rotation.set(-0.7, -0.4, 0); rig.foreL.rotation.x = -0.9; }
      } else if (a.armed) {
        rig.armR.rotation.x = -0.5 - sw * amp * 0.15;
        rig.foreR.rotation.x = -0.7;
        rig.armL.rotation.x = a.twoHanded ? -0.7 : -sw * amp * 0.9;
        if (a.twoHanded) { rig.armL.rotation.y = -0.4; rig.foreL.rotation.x = -0.9; }
      } else {
        rig.armL.rotation.x = -sw * amp * 0.9;
        rig.armR.rotation.x = sw * amp * 0.9;
        rig.foreL.rotation.x = -0.15 - Math.max(0, sw) * amp * 0.5;
        rig.foreR.rotation.x = -0.15 - Math.max(0, -sw) * amp * 0.5;
      }
      rig.spine.rotation.x += breathe + (sp > 4 ? 0.12 : 0);
      rig.spine.rotation.y = sw * amp * 0.08;
      break;
    }
    case 'aim': {
      aimArms(a.aimPitch);
      break;
    }
    case 'melee': {
      const p = a.melee;
      const swing = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
      if (a.armed) {
        rig.armR.rotation.x = -0.9 - swing * 1.5 + (p > 0.35 ? (p - 0.35) * 2.6 : 0);
        rig.armR.rotation.z = 0.2;
        rig.foreR.rotation.x = -0.6;
        rig.spine.rotation.y = (p < 0.35 ? swing * 0.7 : -(1 - swing) * 0.5 + 0.2);
      } else {
        const punch = Math.sin(Math.min(p, 1) * Math.PI);
        const right = Math.floor(a.t * 3) % 2 === 0;
        const arm = right ? rig.armR : rig.armL;
        const fore = right ? rig.foreR : rig.foreL;
        arm.rotation.x = -0.9 - punch * 0.9;
        fore.rotation.x = -1.3 + punch * 1.2;
        (right ? rig.armL : rig.armR).rotation.x = -0.9;
        (right ? rig.foreL : rig.foreR).rotation.x = -1.4;
        rig.spine.rotation.y = (right ? 1 : -1) * punch * 0.5;
      }
      break;
    }
    case 'drive': {
      rig.legL.rotation.x = -1.35;
      rig.legR.rotation.x = -1.35;
      rig.shinL.rotation.x = 1.4;
      rig.shinR.rotation.x = 1.4;
      rig.hips.position.y = 0.92;
      rig.armL.rotation.x = -1.0;
      rig.armR.rotation.x = -1.0;
      rig.foreL.rotation.x = -0.7;
      rig.foreR.rotation.x = -0.7;
      rig.armL.rotation.y = -0.15;
      rig.armR.rotation.y = 0.15;
      break;
    }
    case 'hands': {
      rig.armL.rotation.set(-2.7, 0, -0.3);
      rig.armR.rotation.set(-2.7, 0, 0.3);
      rig.foreL.rotation.x = -0.3;
      rig.foreR.rotation.x = -0.3;
      rig.spine.rotation.x = -0.05;
      break;
    }
    case 'panic': {
      rig.armL.rotation.set(-2.2 + Math.sin(a.phase * 2) * 0.5, 0, -0.4);
      rig.armR.rotation.set(-2.2 - Math.sin(a.phase * 2) * 0.5, 0, 0.4);
      rig.foreL.rotation.x = -0.5;
      rig.foreR.rotation.x = -0.5;
      rig.spine.rotation.x = 0.2;
      break;
    }
    case 'dead': {
      const k = Math.min(a.deadT / 0.55, 1);
      const e = 1 - Math.pow(1 - k, 3);
      rig.root.rotation.x = -e * (Math.PI / 2 - 0.06);
      rig.root.position.y = e * 0.14;
      rig.legL.rotation.x = 0.2 * e;
      rig.legR.rotation.x = -0.15 * e;
      rig.shinL.rotation.x = 0.3 * e;
      rig.shinR.rotation.x = 0.5 * e;
      rig.armL.rotation.set(-0.2 * e, 0, -0.6 * e);
      rig.armR.rotation.set(0.3 * e, 0, 0.7 * e);
      rig.head.rotation.x = 0.3 * e;
      break;
    }
  }
  if (a.recoil > 0) a.recoil = Math.max(0, a.recoil - dt * 8);
}

export function setWeaponModel(rig: Rig, id: string) {
  rig.current = id;
  for (const k in rig.weapons) rig.weapons[k].visible = k === id;
}

/* ------------------------------------------------------------------ cars */
export type CarKind = 'sedan' | 'coupe' | 'taxi' | 'police' | 'truck' | 'limo' | 'roadster';
export interface CarModel {
  group: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Group[];
  steer: THREE.Group[];
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  sirenRed?: THREE.MeshStandardMaterial;
  sirenBlue?: THREE.MeshStandardMaterial;
  paint: THREE.MeshPhysicalMaterial;
  len: number;
  wid: number;
  axleF: number;
  axleR: number;
  wheelR: number;
  seat: THREE.Vector3;
  seat2: THREE.Vector3;
  kind: CarKind;
  fireAnchor: THREE.Object3D;
}

function quadGeo(a: number[], b: number[], c: number[], d: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return g;
}
function extrudeProfile(pts: [number, number][], width: number, bevel = 0.05) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
const chrome = () => M(0xd9dde3, 0.12, 1);
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0b121b, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.82, side: THREE.DoubleSide, envMapIntensity: 1.5 });
let checkerTex: THREE.Texture | null = null;

export function createCar(kind: CarKind, color: number): CarModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff2cf, emissive: 0xffe2a0, emissiveIntensity: 0.15, roughness: 0.1, metalness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x701010, emissive: 0xff1a10, emissiveIntensity: 0.2, roughness: 0.3 });
  const black = M(0x0e0e10, 0.6);
  const wheels: THREE.Group[] = [];
  const steer: THREE.Group[] = [];
  let len = 5.0, wid = 1.9, axleF = 1.6, axleR = -1.5;
  const wheelR = 0.36;
  let sirenRed: THREE.MeshStandardMaterial | undefined, sirenBlue: THREE.MeshStandardMaterial | undefined;
  const seat = new THREE.Vector3(0.4, 0.62, -0.1);
  const seat2 = new THREE.Vector3(-0.4, 0.62, -0.1);

  if (kind === 'truck') {
    len = 6.6; axleF = 2.3; axleR = -1.9;
    const frame = mesh(box(1.7, 0.3, 6.2), black, 0, 0.62, -0.2);
    body.add(frame);
    const cab = mesh(box(1.95, 1.35, 1.5), paint, 0, 1.4, 1.65);
    const hood = mesh(box(1.7, 0.85, 1.3), paint, 0, 1.0, 2.9);
    body.add(cab, hood);
    const cabRoof = mesh(box(1.9, 0.08, 1.5), paint, 0, 2.1, 1.65);
    body.add(cabRoof);
    body.add(mesh(box(1.96, 0.6, 0.02), glassMat, 0, 1.65, 2.41), mesh(box(0.02, 0.6, 1.1), glassMat, 0.98, 1.65, 1.65), mesh(box(0.02, 0.6, 1.1), glassMat, -0.98, 1.65, 1.65));
    const cargo = mesh(box(2.15, 2.2, 3.9), M(0xc9c2ae, 0.7), 0, 1.95, -1.4);
    body.add(cargo);
    body.add(mesh(box(2.2, 0.12, 3.95), M(0x3b2f26, 0.8), 0, 0.85, -1.4));
    body.add(mesh(box(2.0, 0.2, 0.2), chrome(), 0, 0.6, 3.6));
    body.add(mesh(box(1.1, 0.7, 0.08), chrome(), 0, 1.0, 3.58));
    for (const s of [-1, 1]) body.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), headMat, s * 0.65, 1.15, 3.5));
    for (const s of [-1, 1]) body.add(mesh(box(0.16, 0.12, 0.05), tailMat, s * 0.85, 1.0, -3.36));
    seat.set(0.5, 1.0, 1.5); seat2.set(-0.5, 1.0, 1.5);
    wid = 2.2;
  } else {
    const long = kind === 'limo' ? 1.18 : 1;
    const coupe = kind === 'coupe' || kind === 'roadster';
    len = 5.0 * long;
    axleF = 1.6 * long; axleR = -1.5 * long;
    const L2 = 2.5 * long;
    const lower = extrudeProfile(
      [[-L2 + 0.05, 0.42], [-L2, 0.75], [-L2 + 0.02, 1.0], [-L2 + 0.25, 1.06], [-1.5 * long, 1.12], [0.55 * long, 1.12], [1.1 * long, 1.14], [L2 - 0.3, 1.0], [L2 - 0.02, 0.92], [L2, 0.7], [L2 - 0.05, 0.42]],
      1.7, 0.06
    );
    body.add(mesh(lower, paint));
    // cabin
    const cz0 = coupe ? -1.2 * long : -1.45 * long, cz1 = coupe ? 0.55 : 0.85 * long;
    const roofY = coupe ? 1.72 : 1.82;
    if (kind !== 'roadster') {
      const cabin = extrudeProfile(
        [[cz0, 1.1], [cz0 + 0.3, roofY - 0.1], [cz0 + 0.42, roofY], [cz1 - 0.55, roofY], [cz1 - 0.4, roofY - 0.1], [cz1, 1.1]],
        1.56, 0.05
      );
      body.add(mesh(cabin, paint));
      // windows
      const win = new THREE.Shape();
      win.moveTo(cz0 + 0.18, 1.2);
      win.lineTo(cz0 + 0.42, roofY - 0.14);
      win.lineTo(cz1 - 0.62, roofY - 0.1);
      win.lineTo(cz1 - 0.2, 1.2);
      win.closePath();
      const wg = new THREE.ShapeGeometry(win);
      wg.rotateY(-Math.PI / 2);
      const wl = new THREE.Mesh(wg, glassMat);
      wl.position.x = -0.795;
      const wr = new THREE.Mesh(wg, glassMat);
      wr.position.x = 0.795;
      wr.scale.x = -1;
      body.add(wl, wr);
      const pz = (cz0 + cz1) / 2 - 0.1;
      body.add(mesh(box(1.6, 0.6, 0.05), paint, 0, 1.45, pz, false));
      body.children[body.children.length - 1].scale.set(1.0, 1, 1);
      const pillar = mesh(box(1.62, roofY - 1.1, 0.07), paint, 0, (roofY + 1.1) / 2, pz);
      pillar.scale.set(1, 1, 1);
      // pillar as thin side posts so windows remain visible
      for (const s of [-1, 1]) body.add(mesh(box(0.05, roofY - 1.14, 0.08), paint, s * 0.8, (roofY + 1.12) / 2, pz));
      // windshield & rear glass
      body.add(new THREE.Mesh(quadGeo([-0.72, roofY - 0.12, cz1 - 0.56], [-0.72, 1.14, cz1 - 0.04], [0.72, 1.14, cz1 - 0.04], [0.72, roofY - 0.12, cz1 - 0.56]), glassMat));
      body.add(new THREE.Mesh(quadGeo([0.72, roofY - 0.12, cz0 + 0.42], [0.72, 1.14, cz0 + 0.1], [-0.72, 1.14, cz0 + 0.1], [-0.72, roofY - 0.12, cz0 + 0.42]), glassMat));
    } else {
      // open roadster windshield frame
      body.add(new THREE.Mesh(quadGeo([-0.7, 1.55, 0.5], [-0.7, 1.14, 0.7], [0.7, 1.14, 0.7], [0.7, 1.55, 0.5]), glassMat));
      body.add(mesh(box(1.5, 0.08, 1.6), M(0x1a1714, 0.9), 0, 1.15, -0.6));
    }
    // interior
    body.add(mesh(box(1.45, 0.28, 0.5), M(0x3b2a20, 0.85), 0, 0.98, -0.45, false));
    body.add(mesh(box(1.45, 0.5, 0.14), M(0x3b2a20, 0.85), 0, 1.2, -0.75, false));
    const sw = mesh(new THREE.TorusGeometry(0.17, 0.018, 6, 16), black, 0.4, 1.3, 0.35, false);
    sw.rotation.x = Math.PI / 2 - 0.5;
    body.add(sw);
    // fenders + running boards
    for (const zc of [axleF, axleR])
      for (const s of [-1, 1]) {
        const fg = new THREE.CylinderGeometry(0.53, 0.53, 0.34, 20, 1, true, 0, Math.PI);
        fg.rotateZ(Math.PI / 2);
        const f = mesh(fg, paint, s * 0.86, wheelR, zc);
        (f.material as THREE.Material).side = THREE.DoubleSide;
        f.scale.set(1, 1, zc > 0 ? 1.45 : 1.3);
        body.add(f);
      }
    for (const s of [-1, 1]) body.add(mesh(box(0.22, 0.05, 2.4 * long), black, s * 0.96, 0.5, -0.05));
    // grille + headlights + bumpers
    body.add(mesh(box(0.66, 0.68, 0.08), chrome(), 0, 0.72, L2 + 0.0));
    body.add(mesh(box(0.56, 0.56, 0.09), black, 0, 0.72, L2 + 0.02));
    for (let i = -3; i <= 3; i++) body.add(mesh(box(0.018, 0.56, 0.03), chrome(), i * 0.075, 0.72, L2 + 0.08, false));
    for (const s of [-1, 1]) {
      const hl = mesh(new THREE.SphereGeometry(0.17, 12, 10), headMat, s * 0.66, 1.02, L2 - 0.4, false);
      hl.scale.set(1, 1, 0.85);
      body.add(hl, mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 6), chrome(), s * 0.66, 0.85, L2 - 0.55, false));
      body.add(mesh(box(0.16, 0.11, 0.05), tailMat, s * 0.7, 0.88, -L2 - 0.0, false));
      body.add(mesh(box(0.08, 0.2, 0.2), chrome(), s * 0.5, 0.48, L2 + 0.08));
      body.add(mesh(box(0.08, 0.2, 0.2), chrome(), s * 0.5, 0.48, -L2 - 0.08));
    }
    body.add(mesh(box(1.95, 0.1, 0.1), chrome(), 0, 0.5, L2 + 0.1));
    body.add(mesh(box(1.95, 0.1, 0.1), chrome(), 0, 0.5, -L2 - 0.1));
    body.add(mesh(new THREE.ConeGeometry(0.04, 0.16, 6), chrome(), 0, 1.22, L2 - 0.7).rotateX(Math.PI / 2) as THREE.Object3D);
    const plate = mesh(box(0.3, 0.14, 0.01), M(0xe8e4d0, 0.5), 0, 0.62, -L2 - 0.03, false);
    body.add(plate);
    if (kind === 'taxi') {
      if (!checkerTex) {
        checkerTex = makeStripes('#111', '#eee');
        checkerTex.repeat.set(10, 1);
      }
      for (const s of [-1, 1]) body.add(mesh(box(0.01, 0.1, 4.2), new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.5 }), s * 0.865, 0.88, 0, false));
      body.add(mesh(box(0.5, 0.17, 0.22), M(0xfff4cf, 0.5, 0, 0xffd27a, 0.6), 0, roofY + 0.1, -0.2));
    }
    if (kind === 'police') {
      const white = M(0xeeeeea, 0.45);
      for (const s of [-1, 1]) body.add(mesh(box(0.012, 0.5, 2.0), white, s * 0.865, 0.78, -0.1, false));
      sirenRed = new THREE.MeshStandardMaterial({ color: 0x500000, emissive: 0xff1010, emissiveIntensity: 0.3 });
      sirenBlue = new THREE.MeshStandardMaterial({ color: 0x000850, emissive: 0x1030ff, emissiveIntensity: 0.3 });
      body.add(mesh(box(0.9, 0.06, 0.28), black, 0, roofY + 0.03, -0.25));
      body.add(mesh(box(0.38, 0.12, 0.24), sirenRed, 0.24, roofY + 0.12, -0.25, false), mesh(box(0.38, 0.12, 0.24), sirenBlue, -0.24, roofY + 0.12, -0.25, false));
    }
    if (kind === 'limo') {
      body.add(mesh(box(1.4, 0.04, 1.0), M(0x050505, 0.4), 0, 1.84, -0.4, false));
    }
    wid = 1.95;
  }
  // wheels
  const tire = M(0x0d0d0e, 0.9);
  const white = M(0xe9e2cc, 0.6);
  const rimM = chrome();
  for (const zc of [axleF, axleR])
    for (const s of [-1, 1]) {
      const st = new THREE.Group();
      st.position.set(s * 0.86 * (kind === 'truck' ? 1.05 : 1), wheelR, zc);
      const spin = new THREE.Group();
      const tg = new THREE.CylinderGeometry(wheelR, wheelR, 0.26, 20);
      tg.rotateZ(Math.PI / 2);
      spin.add(mesh(tg, tire));
      const wg = new THREE.CylinderGeometry(wheelR * 0.76, wheelR * 0.76, 0.265, 20);
      wg.rotateZ(Math.PI / 2);
      spin.add(mesh(wg, white, 0, 0, 0, false));
      const hg = new THREE.CylinderGeometry(0.13, 0.13, 0.28, 10);
      hg.rotateZ(Math.PI / 2);
      spin.add(mesh(hg, rimM, 0, 0, 0, false));
      spin.add(mesh(box(0.28, 0.03, 0.2), black, 0, wheelR * 0.5, 0, false)); // visible rotation cue
      st.add(spin);
      group.add(st);
      wheels.push(spin);
      if (zc === axleF) steer.push(st);
    }
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(0, 1.1, kind === 'truck' ? 2.8 : len * 0.3);
  group.add(fireAnchor);
  return { group, body, wheels, steer, headMat, tailMat, sirenRed, sirenBlue, paint, len, wid, axleF, axleR, wheelR, seat, seat2, kind, fireAnchor };
}
