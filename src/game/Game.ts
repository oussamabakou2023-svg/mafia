import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { World } from './world';
import { setAniso } from './textures';
import { computeSky, newSkyState, createSky, applySkyUniforms, GradeShader, ParticleSystem, Rain, Tracers, type SkyState } from './fx';
import { createCharacter, createCar, animate, setWeaponModel, muzzleOf, SKIN_TONES, type CarKind, type CarModel, type CharOpts } from './models';
import { Actor, Vehicle, WEAPONS, WEAPON_ORDER, type WeaponId, type Pickup, type Prop } from './entities';
import { audio } from './audio';
import { getHud, setHud, notify, saveSetting } from './store';
import { t, tl, type L10n } from './i18n';
import { clamp, lerp, damp, dampAngle, angleDiff, rand, randInt, pick, PITCH, GRID, type Vec2 } from './util';
import { MISSIONS } from './missions';

export class Abort extends Error {}
export class MissionFail extends Error {
  reason: L10n | string;
  constructor(reason: L10n | string) { super('mission failed'); this.reason = reason; }
}
export interface MissionDef {
  id: string; title: L10n; chapter: number; startAt: (g: Game) => Vec2; time: number; rain?: number; arms: WeaponId[]; money?: number;
  run: (g: Game) => Promise<void>;
}
interface Waiter { check: () => boolean; fail?: () => L10n | string | null; resolve: () => void; reject: (e: unknown) => void }
interface Interact { id: string; x: number; z: number; r: number; text: L10n | string; hold: number; held: number; cb: () => void; enabled?: () => boolean }
interface Dialog { lines: { who: L10n | string; text: L10n | string }[]; idx: number; focus: () => { x: number; y: number; z: number }; resolve: () => void; reject: (e: unknown) => void; ang: number }

const FOV_BASE = 65;
function rayCyl(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cz: number, r: number, y0: number, y1: number, maxT: number) {
  const fx = ox - cx, fz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return -1;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  let t0 = (-b - sq) / (2 * a);
  const t1 = (-b + sq) / (2 * a);
  if (t1 < 0) return -1;
  if (t0 < 0) t0 = 0;
  if (t0 > maxT) return -1;
  const y = oy + dy * t0;
  if (y < y0 || y > y1) return -1;
  return t0;
}

export class Game {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer!: EffectComposer;
  bloom!: UnrealBloomPass;
  grade!: ShaderPass;
  world!: World;
  sky!: THREE.Mesh;
  skyState: SkyState = newSkyState();
  hemi!: THREE.HemisphereLight;
  sun!: THREE.DirectionalLight;
  lampLights: THREE.PointLight[] = [];
  flashLight!: THREE.PointLight;
  expLight!: THREE.PointLight;
  carSpots: THREE.SpotLight[] = [];
  pmrem!: THREE.PMREMGenerator;
  envScene = new THREE.Scene();
  envRT: THREE.WebGLRenderTarget | null = null;
  envT = 99;
  smoke!: ParticleSystem;
  fire!: ParticleSystem;
  rainFx!: Rain;
  tracers!: Tracers;
  ready = false;
  running = false;
  mode: 'menu' | 'story' | 'free' = 'menu';
  last = 0;
  time = 0;
  hours = 17.5;
  timeScale = 0.4;
  rain = 0; rainTarget = 0; weatherT = 120;
  // entities
  player!: Actor;
  actors: Actor[] = [];
  vehicles: Vehicle[] = [];
  pickups: Pickup[] = [];
  props: Prop[] = [];
  carPool: Record<string, { model: CarModel; used: boolean }[]> = {};
  // state
  money = 0;
  heat = 0; wanted = 0; unseenT = 0; copTimer = 0;
  owned = new Set<WeaponId>(['fists']);
  playerDead = false; deadTimer = 0;
  playerVehicle: Vehicle | null = null;
  slow = 1;
  // camera
  yaw = 0; pitch = 0.15; camDist = 4.5; camShoulder = 0.35; lookT = 0; shake = 0; camToPivot = 4;
  camPos = new THREE.Vector3();
  fov = FOV_BASE;
  menuAng = 0;
  // input
  keys = new Set<string>();
  pressed = new Set<string>();
  mouseL = false; mouseR = false; mdx = 0; mdy = 0; wheel = 0;
  locked = false;
  // ui
  minimap: HTMLCanvasElement | null = null;
  bigmap: HTMLCanvasElement | null = null;
  hudT = 0; mapT = 0; fpsAcc = 0; fpsN = 0;
  damageFlash = 0; hitMarker = 0;
  // mission
  waiters: Waiter[] = [];
  missionIdx = 0;
  currentMission: MissionDef | null = null;
  objective: L10n | string = '';
  marker: { x: number; z: number; color: string } | null = null;
  markerMesh!: THREE.Group;
  missionTimer = -1;
  interacts: Interact[] = [];
  dlg: Dialog | null = null;
  cinematic = false;
  bossRef: Actor | null = null;
  missionActors: Actor[] = [];
  missionActive = false;
  runToken = 0;
  radioOn = true;
  copAlert = 0;
  holdKey = 0;
  stepAcc = 0;
  crowdT = 0;
  muzzleT = 0;
  freeObjectiveShown = false;
  trafficOn = true;
  lastWasInCar = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    setAniso(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.camera = new THREE.PerspectiveCamera(FOV_BASE, 1, 0.15, 1600);
    this.scene.fog = new THREE.FogExp2(0x9aa8b8, 0.0035);
    this.setupLights();
    this.sky = createSky();
    this.scene.add(this.sky);
    const envSky = new THREE.Mesh(this.sky.geometry, this.sky.material);
    envSky.frustumCulled = false;
    this.envScene.add(envSky);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.smoke = new ParticleSystem(700, false, this.scene);
    this.fire = new ParticleSystem(500, true, this.scene);
    this.rainFx = new Rain(this.scene);
    this.tracers = new Tracers(this.scene);
    this.markerMesh = this.makeMarker();
    this.scene.add(this.markerMesh);
    this.markerMesh.visible = false;
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /* ----------------------------------------------------------- setup */
  setupLights() {
    this.hemi = new THREE.HemisphereLight(0x88aadd, 0x443322, 0.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0dd, 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.camera.left = -60;
    this.sun.shadow.camera.right = 60;
    this.sun.shadow.camera.top = 60;
    this.sun.shadow.camera.bottom = -60;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.sun, this.sun.target);
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xffc880, 0, 36, 1.6);
      this.scene.add(l);
      this.lampLights.push(l);
    }
    this.flashLight = new THREE.PointLight(0xffc070, 0, 16, 2);
    this.expLight = new THREE.PointLight(0xff8030, 0, 70, 2);
    this.scene.add(this.flashLight, this.expLight);
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xfff0d0, 0, 70, 0.5, 0.6, 1.2);
      this.scene.add(s, s.target);
      this.carSpots.push(s);
    }
  }
  makeMarker() {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 90, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })
    );
    beam.position.y = 45;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 36), new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.3;
    g.add(beam, ring);
    g.userData = { beam, ring };
    return g;
  }
  applyQuality() {
    const q = getHud().quality;
    const dpr = window.devicePixelRatio || 1;
    const pr = q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 1.75);
    this.renderer.setPixelRatio(pr);
    const sm = q === 'low' ? 1024 : q === 'medium' ? 2048 : 3072;
    this.sun.shadow.mapSize.set(sm, sm);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); (this.sun.shadow as any).map = null; }
    this.sun.castShadow = true;
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const q = getHud().quality;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.composer) {
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q === 'low' ? 0 : 4 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.7, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader as any);
      this.composer.addPass(this.grade);
    }
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.bloom.enabled = q !== 'low';
    this.grade.uniforms.uRes.value.set(size.x, size.y);
    for (const p of [this.smoke, this.fire]) if (p) p.setScale(size.y);
  }

  async init() {
    setHud({ screen: 'loading', loadingPct: 0 });
    this.applyQuality();
    this.world = new World(getHud().quality);
    await this.world.build(this.scene, (p, txt) => setHud({ loadingPct: p, loadingText: txt }));
    this.createPlayer();
    this.player.group.visible = false;
    this.placePlayer(this.world.spots.garageDoor.x, this.world.spots.garageDoor.z, Math.PI);
    this.mode = 'menu';
    this.setTime(17.4);
    this.updateSky(0.01, true);
    this.ready = true;
    this.crowd(true);
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((n) => this.loop(n));
    setHud({ screen: 'menu', hasSave: !!localStorage.getItem('ih_save') });
  }

  createPlayer() {
    const rig = createCharacter({ suit: 0x262a33, pinstripe: true, vest: true, tie: 0x7a1f1f, hat: 'fedora', hatColor: 0x17171a, skin: SKIN_TONES[0], hair: 0x1b130e });
    rig.root.traverse((o) => { o.castShadow = true; });
    const a = new Actor(rig);
    a.isPlayer = true;
    a.faction = 'player';
    a.name = 'Dario';
    a.hp = a.maxHp = 100;
    a.weapon = 'fists';
    this.player = a;
    this.scene.add(rig.root);
  }

  /* ----------------------------------------------------------- input */
  bindInput() {
    const c = this.canvas;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (e.code === 'Escape' && getHud().screen === 'playing' && !this.locked) this.pause();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseL = this.mouseR = false; });
    c.addEventListener('mousedown', (e) => {
      if (getHud().screen !== 'playing') return;
      audio.init();
      if (!this.locked && !this.dlg) { void c.requestPointerLock?.(); }
      if (e.button === 0) { this.mouseL = true; this.pressed.add('MouseL'); }
      if (e.button === 2) this.mouseR = true;
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseL = false; if (e.button === 2) this.mouseR = false; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked) { this.mdx += e.movementX; this.mdy += e.movementY; }
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === c;
      if (!this.locked && getHud().screen === 'playing' && !this.dlg && !this.playerDead && !getHud().mapOpen) this.pause();
    });
  }
  pause() {
    if (getHud().screen !== 'playing') return;
    setHud({ screen: 'paused' });
    this.keys.clear();
    this.mouseL = this.mouseR = false;
    audio.setEngine(false, 0, 0, 30);
    audio.setHorn(false);
    audio.setSiren(0);
    if (document.pointerLockElement) document.exitPointerLock();
  }
  resume() {
    if (getHud().screen !== 'paused') return;
    setHud({ screen: 'playing' });
    audio.init();
    void this.canvas.requestPointerLock?.();
    this.last = performance.now();
  }
  key(code: string) { return this.pressed.has(code); }

  /* ----------------------------------------------------------- loop */
  loop(now: number) {
    requestAnimationFrame((n) => this.loop(n));
    if (!this.running) return;
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = Math.min(dt, 0.05);
    const screen = getHud().screen;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { if (getHud().showFps) setHud({ fps: Math.round(this.fpsN / this.fpsAcc) }); this.fpsAcc = 0; this.fpsN = 0; }
    try {
      if (screen === 'paused') {
        this.render(0);
        this.pressed.clear();
        return;
      }
      if (screen === 'loading') return;
      const sdt = dt * (this.playerDead ? 0.4 : this.slow);
      this.time += sdt;
      if (this.mode === 'menu' || screen === 'menu' || screen === 'settings' || screen === 'controls' || screen === 'credits') this.updateMenu(sdt);
      else this.update(sdt, dt);
      this.render(sdt);
    } catch (err) {
      console.error(err);
    }
    this.pressed.clear();
    this.mdx = this.mdy = 0;
    this.wheel = 0;
  }
  render(dt: number) {
    this.grade.uniforms.uTime.value = this.time % 100;
    this.grade.uniforms.uNight.value = this.skyState.night;
    this.composer.render(dt);
  }

  /* ----------------------------------------------------------- menu */
  updateMenu(dt: number) {
    this.menuAng += dt * 0.035;
    const cx = 0, cz = 40, r = 190;
    this.camera.position.set(cx + Math.cos(this.menuAng) * r, 62 + Math.sin(this.menuAng * 1.3) * 6, cz + Math.sin(this.menuAng) * r);
    this.camera.lookAt(cx, 6, cz);
    this.camera.fov = 55;
    this.camera.updateProjectionMatrix();
    this.yaw = this.menuAng;
    this.updateWorldCommon(dt, { x: cx, z: cz });
    audio.update();
  }

  focus(): Vec2 {
    if (this.mode === 'menu') return { x: 0, z: 40 };
    return { x: this.player.x, z: this.player.z };
  }

  updateWorldCommon(dt: number, f: Vec2) {
    this.updateSky(dt);
    this.world.update(dt, this.skyState.night, this.rain, this.time);
    this.crowdT -= dt;
    if (this.crowdT <= 0) { this.crowdT = 0.45; this.crowd(false); }
    this.updateVehicles(dt);
    this.updateActors(dt);
    this.updateProps(dt);
    this.smoke.update(dt);
    this.fire.update(dt);
    this.tracers.update(dt);
    this.rainFx.update(dt, new THREE.Vector3(this.camera.position.x, 0, this.camera.position.z), this.rain);
    // sun follows focus
    this.sun.target.position.set(f.x, 0, f.z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.skyState.night > 0.5 ? this.skyState.moonDir : this.skyState.sunDir, 160);
    this.sun.target.updateMatrixWorld();
    // lamps
    this.updateLampLights(f);
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 1500);
    this.expLight.intensity = Math.max(0, this.expLight.intensity - dt * 900);
    this.sky.position.copy(this.camera.position);
  }

  updateLampLights(f: Vec2) {
    this.lampT = (this.lampT ?? 0) - 1;
    const n = this.skyState.night;
    if (this.lampT <= 0) {
      this.lampT = 20;
      const sorted = this.world.lamps.map((l) => ({ l, d: (l.x - f.x) ** 2 + (l.z - f.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, this.lampLights.length);
      sorted.forEach((s, i) => this.lampLights[i].position.set(s.l.x, 5.6, s.l.z));
    }
    const on = getHud().quality === 'low' ? 0 : Math.max(n, this.rain * 0.5);
    for (const l of this.lampLights) l.intensity = on * 70;
  }
  lampT = 0;

  /* ----------------------------------------------------------- sky/time */
  setTime(h: number) { this.hours = h; this.envT = 99; }
  updateSky(dt: number, force = false) {
    this.hours = (this.hours + (dt * this.timeScale) / 60) % 24;
    this.rain = damp(this.rain, this.rainTarget, 0.3, dt);
    const s = computeSky(this.hours, this.rain, this.skyState);
    applySkyUniforms(this.sky, s, this.time, this.rain);
    const useMoon = s.night > 0.5;
    this.sun.color.copy(s.sunColor);
    this.sun.intensity = s.sunIntensity;
    void useMoon;
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiIntensity;
    this.scene.environmentIntensity = s.envIntensity;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(s.fog);
    fog.density = lerp(0.0032, 0.011, this.rain) * (1 + s.night * 0.25);
    this.renderer.toneMappingExposure = lerp(1.7, 1.15, s.day) * (1 - this.rain * 0.1);
    this.bloom.strength = 0.35 + s.night * 0.4;
    this.envT += dt;
    if (force || this.envT > 6) {
      this.envT = 0;
      const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 2000);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
    if (getHud().screen === 'playing' || force) {
      const hh = Math.floor(this.hours), mm = Math.floor((this.hours - hh) * 60);
      const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      if (clock !== getHud().clock) setHud({ clock });
    }
  }
  setRain(v: number) { this.rainTarget = v; }

  /* ----------------------------------------------------------- spawners */
  actorLook(kind: string): CharOpts {
    const skin = pick(SKIN_TONES);
    if (kind === 'civ') {
      if (Math.random() < 0.4) {
        return { female: true, dress: pick([0x7a2e3a, 0x2e5a4a, 0x5a3a6a, 0x8a6a2a, 0x3a4a7a, 0x9a8a7a, 0x23262e]), skin, hair: pick([0x1a120c, 0x4a2f1c, 0x8a6a3a, 0x20201f, 0xa65a2a]), hat: Math.random() < 0.55 ? 'cloche' : 'none', hatColor: pick([0x3a2a2a, 0x2a3a4a, 0x6a5a4a, 0x7a2a2a]), shoes: 0x1a1210 };
      }
      return { suit: pick([0x3b3b3b, 0x4a3b2c, 0x2c3a4a, 0x5a5a52, 0x2a2a2a, 0x4a4036, 0x33403a]), shirt: pick([0xe9e6dc, 0xd8d2c0, 0xb8c4d0]), tie: pick([0x7a1f1f, 0x1f3a5a, 0x3a3a3a, 0x5a4a1f]), skin, hair: pick([0x1a120c, 0x4a2f1c, 0x6a6a6a, 0x20201f]), hat: pick(['fedora', 'fedora', 'cap', 'bowler', 'none'] as const), hatColor: pick([0x1a1a1a, 0x3a3228, 0x4a4a46, 0x2a3040]), pinstripe: Math.random() < 0.15 };
    }
    if (kind === 'gang') return { suit: 0x49523f, pants: 0x23272b, shirt: 0xc8c0a8, tie: 0x2a2a2a, skin, hat: Math.random() < 0.7 ? 'cap' : 'fedora', hatColor: 0x2a2a28, hair: 0x20180f };
    if (kind === 'thug') return { suit: 0x3b2a22, pants: 0x1e1c1a, shirt: 0xb8b0a0, skin, hat: 'cap', hatColor: 0x4a3a2a, scale: 1.1, vest: true };
    if (kind === 'cop') return { suit: 0x1d2a45, pants: 0x151c2e, shirt: 0xe8e8e8, tie: 0x0a0a0a, skin, hat: 'police', hatColor: 0x12192e };
    if (kind === 'boss') return { suit: 0xe8e0cc, shirt: 0xf4f0e4, tie: 0xa01818, skin: SKIN_TONES[3], hat: 'fedora', hatColor: 0xf0ead8, hair: 0xb0a090, scale: 1.08, vest: true };
    if (kind === 'don') return { suit: 0x121214, shirt: 0xf4f0e4, tie: 0x1a1a1a, skin: SKIN_TONES[1], hat: 'none', hair: 0xaaaaaa, scale: 1.02, vest: true };
    if (kind === 'gino') return { suit: 0x5a4a3a, shirt: 0xd8d0b8, tie: 0x2a4a2a, skin: SKIN_TONES[2], hat: 'cap', hatColor: 0x3a3028, hair: 0x2a1d14 };
    if (kind === 'ravello') return { suit: 0x1a1a22, pinstripe: true, shirt: 0xf4f0e4, tie: 0x5a1a1a, skin, hat: 'fedora', hatColor: 0x141414, vest: true };
    return {};
  }
  makeActor(kind: 'civ' | 'gang' | 'thug' | 'cop' | 'boss' | 'don' | 'gino' | 'ravello', x: number, z: number, heading = 0): Actor {
    const rig = createCharacter(this.actorLook(kind));
    rig.root.traverse((o) => { o.castShadow = true; });
    const a = new Actor(rig);
    a.x = x; a.z = z; a.heading = heading;
    a.y = this.world.groundY(x, z);
    a.faction = kind === 'civ' ? 'civ' : kind === 'cop' ? 'cop' : kind === 'don' || kind === 'gino' || kind === 'ravello' ? 'ally' : 'gang';
    a.hp = a.maxHp = kind === 'boss' ? 320 : kind === 'thug' ? 90 : kind === 'cop' ? 70 : 60;
    a.name = kind;
    if (kind === 'civ') a.speedBase = rand(1.1, 1.6);
    rig.root.position.set(x, a.y, z);
    rig.root.rotation.y = heading;
    this.scene.add(rig.root);
    this.actors.push(a);
    return a;
  }
  giveNpcWeapon(a: Actor, w: WeaponId) {
    a.weapon = w;
    setWeaponModel(a.rig, w);
    a.anim.armed = w !== 'fists';
    a.anim.twoHanded = WEAPONS[w].two;
    a.mag[w] = WEAPONS[w].mag;
  }
  spawnEnemy(kind: 'gang' | 'thug' | 'cop' | 'boss', x: number, z: number, o: { weapon?: WeaponId; hp?: number; skill?: number; tag?: string; alert?: boolean; name?: L10n | string; boss?: boolean; mission?: boolean } = {}) {
    const a = this.makeActor(kind, x, z, rand(0, 6.28));
    const w: WeaponId = o.weapon ?? (kind === 'thug' ? 'bat' : kind === 'boss' ? 'shotgun' : kind === 'cop' ? 'revolver' : pick(['revolver', 'revolver', 'smg', 'shotgun'] as WeaponId[]));
    this.giveNpcWeapon(a, w);
    if (o.hp) a.hp = a.maxHp = o.hp;
    a.skill = o.skill ?? (kind === 'boss' ? 0.9 : 0.5);
    a.tag = o.tag ?? '';
    a.alert = !!o.alert;
    a.boss = !!o.boss || kind === 'boss';
    if (o.name) a.name = o.name;
    a.state = 'idle';
    a.speedBase = 3.4;
    if (o.mission !== false) this.missionActors.push(a);
    return a;
  }
  disposeActor(a: Actor) {
    a.group.parent?.remove(a.group);
    a.group.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
    const i = this.actors.indexOf(a);
    if (i >= 0) this.actors.splice(i, 1);
    const k = this.missionActors.indexOf(a);
    if (k >= 0) this.missionActors.splice(k, 1);
  }

  acquireCar(kind: CarKind, color: number): CarModel {
    const pool = (this.carPool[kind] ??= []);
    let e = pool.find((p) => !p.used);
    if (!e) {
      const model = createCar(kind, color);
      model.group.traverse((o) => { o.castShadow = true; });
      e = { model, used: false };
      pool.push(e);
    }
    e.used = true;
    e.model.paint.color.setHex(color);
    e.model.paint.emissive.setHex(0x000000);
    this.scene.add(e.model.group);
    e.model.group.visible = true;
    return e.model;
  }
  releaseCar(model: CarModel) {
    const e = this.carPool[model.kind]?.find((p) => p.model === model);
    if (e) e.used = false;
    this.scene.remove(model.group);
  }
  spawnVehicle(kind: CarKind, x: number, z: number, heading: number, o: { color?: number; ai?: Vehicle['ai']; faction?: Vehicle['faction']; tag?: string; driver?: 'civ' | 'cop' | 'gang' | null; gunner?: boolean } = {}) {
    const palette = [0x1c1c1e, 0x3a2418, 0x23364d, 0x4a1f1f, 0x2f4a3a, 0x6a5a3a, 0x8a8a84, 0x151515, 0x5a2a3a, 0x30303a, 0x7a2a1a];
    const color = o.color ?? (kind === 'taxi' ? 0xe0b020 : kind === 'police' ? 0x15171c : pick(palette));
    const model = this.acquireCar(kind, color);
    const v = new Vehicle(model, kind);
    v.x = x; v.z = z; v.heading = heading; v.y = this.world.groundY(x, z);
    v.ai = o.ai ?? 'parked';
    v.faction = o.faction ?? (kind === 'police' ? 'cop' : 'civ');
    v.tag = o.tag ?? '';
    v.gunner = !!o.gunner;
    const stats: Record<string, [number, number, number]> = { sedan: [34, 14, 300], coupe: [38, 16, 280], taxi: [33, 14, 300], police: [40, 17, 340], truck: [24, 9, 480], limo: [32, 12, 340], roadster: [41, 18, 260] };
    const s = stats[kind];
    v.maxSpeed = s[0]; v.accel = s[1]; v.hp = v.maxHp = s[2];
    model.headMat.emissiveIntensity = 0.15;
    model.group.position.set(x, v.y, z);
    model.group.rotation.y = heading;
    this.vehicles.push(v);
    if (o.driver) {
      const d = this.makeActor(o.driver === 'cop' ? 'cop' : o.driver === 'gang' ? 'gang' : 'civ', x, z);
      if (o.driver !== 'civ') this.giveNpcWeapon(d, o.driver === 'cop' ? 'revolver' : 'smg');
      this.seat(d, v, 0);
    }
    return v;
  }
  removeVehicle(v: Vehicle) {
    if (v.driver && !v.driver.isPlayer) this.disposeActor(v.driver);
    for (const p of v.passengers) if (!p.isPlayer) this.disposeActor(p);
    this.releaseCar(v.model);
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
  }
  seat(a: Actor, v: Vehicle, idx: number) {
    a.vehicle = v;
    if (idx === 0) v.driver = a; else v.passengers.push(a);
    const pos = idx === 0 ? v.model.seat : idx === 1 ? v.model.seat2 : new THREE.Vector3(-0.4, 0.62, -1.0);
    v.model.group.add(a.group);
    a.group.position.set(pos.x, pos.y - 0.05, pos.z);
    a.group.rotation.set(0, 0, 0);
    a.anim.pose = 'drive';
    a.rig.weapons && (a.rig.mount.visible = false);
  }
  /** pull an actor out of its vehicle, returns exit position */
  unseat(a: Actor, side = 1) {
    const v = a.vehicle;
    if (!v) return;
    if (v.driver === a) v.driver = null;
    v.passengers = v.passengers.filter((p) => p !== a);
    a.vehicle = null;
    this.scene.add(a.group);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const lx = Math.cos(v.heading) * side, lz = -Math.sin(v.heading) * side;
    const tries = [[lx * 2.0, lz * 2.0], [-lx * 2.0, -lz * 2.0], [fx * 3.6, fz * 3.6], [-fx * 3.6, -fz * 3.6]];
    let px = v.x + tries[0][0], pz = v.z + tries[0][1];
    for (const tr of tries) {
      const p = { x: v.x + tr[0], z: v.z + tr[1] };
      const c = { x: p.x, z: p.z };
      if (!this.world.resolveCircle(c, 0.5)) { px = p.x; pz = p.z; break; }
    }
    a.x = px; a.z = pz; a.y = this.world.groundY(px, pz);
    a.heading = v.heading;
    a.group.position.set(a.x, a.y, a.z);
    a.group.rotation.set(0, a.heading, 0);
    a.anim.pose = 'idle';
    a.rig.mount.visible = true;
    a.rig.root.rotation.x = 0;
  }

  placePlayer(x: number, z: number, heading: number) {
    const p = this.player;
    if (p.vehicle) this.unseat(p);
    p.x = x; p.z = z; p.heading = heading; p.y = this.world.groundY(x, z);
    p.vx = p.vz = 0;
    p.group.position.set(x, p.y, z);
    p.group.rotation.set(0, heading, 0);
    this.yaw = heading;
  }

  makePed(x?: number) {
    const f = this.focus();
    let bi: number, bj: number, u: number;
    for (let tries = 0; tries < 8; tries++) {
      const [ci, cj] = [clamp(Math.floor(f.x / PITCH + GRID / 2) + randInt(-2, 2), 0, GRID - 1), clamp(Math.floor(f.z / PITCH + GRID / 2) + randInt(-2, 2), 0, GRID - 1)];
      bi = ci; bj = cj; u = rand(0, 4 * 58.6);
      const p = this.world.ringPoint(bi, bj, u);
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (x === undefined && (d < 35 || d > 130)) continue;
      if (d < 90 && this.inView(p.x, p.z)) continue;
      const a = this.makeActor('civ', p.x, p.z, 0);
      a.ringBi = bi; a.ringBj = bj; a.ringU = u; a.ringDir = Math.random() < 0.5 ? 1 : -1;
      a.state = 'walk';
      return a;
    }
    return null;
  }
  inView(x: number, z: number) {
    const v = new THREE.Vector3(x, 1.5, z).project(this.camera);
    return v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
  }

  crowd(initial: boolean) {
    const f = this.focus();
    const q = getHud().quality;
    const pedTarget = q === 'low' ? 18 : q === 'medium' ? 30 : 42;
    const trafTarget = q === 'low' ? 10 : q === 'medium' ? 16 : 24;
    const parkTarget = q === 'low' ? 8 : q === 'medium' ? 12 : 18;
    // cull
    for (const a of [...this.actors]) {
      if (a.faction === 'civ' && !a.vehicle && !a.tag && Math.hypot(a.x - f.x, a.z - f.z) > 170 && !this.missionActors.includes(a)) this.disposeActor(a);
    }
    for (const v of [...this.vehicles]) {
      if (v.removeOnFar && !v.tag && v !== this.playerVehicle && Math.hypot(v.x - f.x, v.z - f.z) > 260) this.removeVehicle(v);
    }
    const civs = this.actors.filter((a) => a.faction === 'civ' && !a.vehicle && !a.dead && !a.tag).length;
    const nPed = initial ? pedTarget : 2;
    for (let i = 0; i < nPed && civs + i < pedTarget; i++) this.makePed();
    const traffic = this.vehicles.filter((v) => v.ai === 'traffic').length;
    const nT = initial ? trafTarget : 1;
    for (let i = 0; i < nT && traffic + i < trafTarget && this.trafficOn; i++) this.spawnTraffic(initial);
    const parked = this.vehicles.filter((v) => v.ai === 'parked' && !v.tag && !v.exploded).length;
    const nP = initial ? parkTarget : 1;
    for (let i = 0; i < nP && parked + i < parkTarget; i++) this.spawnParked(initial);
  }
  spawnTraffic(initial: boolean) {
    const f = this.focus();
    for (let tries = 0; tries < 10; tries++) {
      const ni = clamp(Math.round(f.x / PITCH + GRID / 2) + randInt(-3, 3), 0, GRID);
      const nj = clamp(Math.round(f.z / PITCH + GRID / 2) + randInt(-3, 3), 0, GRID);
      const nb = this.world.neighbors(ni, nj);
      const [bi, bj] = pick(nb);
      const a = this.world.nodePos(ni, nj), b = this.world.nodePos(bi, bj);
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
      const s = rand(24, L - 24);
      const lane = pick([3.4, 7.0]);
      const x = a.x + dx * s + -dz * lane, z = a.z + dz * s + dx * lane;
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < (initial ? 30 : 100) || d > 220) continue;
      if (!initial && this.inView(x, z)) continue;
      if (this.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 9)) continue;
      const kind = pick(['sedan', 'sedan', 'sedan', 'coupe', 'taxi', 'truck', 'limo'] as CarKind[]);
      const v = this.spawnVehicle(kind, x, z, Math.atan2(dx, dz), { ai: 'traffic', driver: 'civ' });
      v.from = [ni, nj]; v.to = [bi, bj]; v.laneOff = lane;
      v.next = this.chooseNext(v.to, v.from);
      v.vx = dx * 8; v.vz = dz * 8;
      return v;
    }
    return null;
  }
  spawnParked(initial: boolean) {
    const f = this.focus();
    for (let tries = 0; tries < 10; tries++) {
      const ni = clamp(Math.round(f.x / PITCH + GRID / 2) + randInt(-2, 2), 0, GRID);
      const nj = clamp(Math.round(f.z / PITCH + GRID / 2) + randInt(-2, 2), 0, GRID);
      const nb = this.world.neighbors(ni, nj);
      const [bi, bj] = pick(nb);
      const a = this.world.nodePos(ni, nj), b = this.world.nodePos(bi, bj);
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
      const s = rand(24, L - 24);
      const lane = 10.4;
      const x = a.x + dx * s + -dz * lane, z = a.z + dz * s + dx * lane;
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < (initial ? 12 : 60) || d > 190) continue;
      if (!initial && this.inView(x, z)) continue;
      if (this.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 7)) continue;
      const kind = pick(['sedan', 'sedan', 'coupe', 'truck', 'taxi', 'roadster'] as CarKind[]);
      return this.spawnVehicle(kind, x, z, Math.atan2(dx, dz), { ai: 'parked' });
    }
    return null;
  }
  chooseNext(to: [number, number], from: [number, number]): [number, number] {
    const nb = this.world.neighbors(to[0], to[1]).filter((n) => !(n[0] === from[0] && n[1] === from[1]));
    if (!nb.length) return from;
    const dx = to[0] - from[0], dz = to[1] - from[1];
    const straight = nb.find((n) => n[0] - to[0] === dx && n[1] - to[1] === dz);
    if (straight && Math.random() < 0.55) return straight;
    return pick(nb);
  }

  /* ------------------------------------------------------------- update */
  update(dt: number, rawDt: number) {
    const hud = getHud();
    const p = this.player;
    // pausing / menu keys
    if (this.dlg) this.updateDialog(dt);
    else if (!this.playerDead) this.handleInput(dt);
    if (this.key('KeyM') && !this.dlg) { const m = !hud.mapOpen; setHud({ mapOpen: m }); if (m && document.pointerLockElement) document.exitPointerLock(); else if (!m) void this.canvas.requestPointerLock?.(); }
    if (this.key('KeyT') && this.mode === 'free') { this.hours = (this.hours + 3) % 24; this.envT = 99; notify(t('timeSkip')); }
    // weather
    if (this.mode === 'free') {
      this.weatherT -= dt;
      if (this.weatherT <= 0) {
        this.weatherT = rand(100, 260);
        const r = Math.random() < 0.3 ? rand(0.5, 1) : 0;
        if (r > 0 && this.rainTarget === 0) notify(t('rain'));
        if (r === 0 && this.rainTarget > 0) notify(t('clear'));
        this.rainTarget = r;
      }
    }
    // player
    if (!this.playerDead) { if (p.vehicle) this.updatePlayerDriving(dt); else this.updatePlayerFoot(dt); }
    else this.updatePlayerDead(dt);
    this.updateCamera(dt, rawDt);
    this.updateWorldCommon(dt, { x: p.x, z: p.z });
    this.updateCombatFx(dt);
    this.updatePolice(dt);
    this.updatePickups(dt);
    this.updateInteracts(dt);
    this.updateWaiters(dt);
    this.updateMarker(dt);
    this.updateAudio(dt);
    // timers
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 4);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    if (this.missionTimer >= 0) this.missionTimer = Math.max(0, this.missionTimer - dt);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.syncHud(); }
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.06; this.drawMaps(); }
    this.grade.uniforms.uDamage.value = this.damageFlash;
    this.grade.uniforms.uLow.value = p.hp < 30 ? (30 - p.hp) / 30 : 0;
    const spd = p.vehicle ? Math.abs(p.vehicle.speed) / 40 : 0;
    this.grade.uniforms.uSpeed.value = damp(this.grade.uniforms.uSpeed.value, Math.max(0, spd - 0.45) * 0.9, 4, dt);
  }

  /* -------------------------------------------------------- input / foot */
  handleInput(dt: number) {
    const p = this.player;
    // look
    const sens = 0.0024 * getHud().sens;
    if (!this.cinematic) {
      this.yaw -= this.mdx * sens;
      this.pitch = clamp(this.pitch - this.mdy * sens, -1.1, 1.25);
      if (this.mdx || this.mdy) this.lookT = 0;
    }
    this.lookT += dt;
    if (this.cinematic) return;
    // weapon switching
    for (let i = 0; i < WEAPON_ORDER.length; i++) if (this.key('Digit' + (i + 1)) && this.owned.has(WEAPON_ORDER[i]) && !p.vehicle) this.equip(WEAPON_ORDER[i]);
    if (this.wheel && !p.vehicle) {
      const owned = WEAPON_ORDER.filter((w) => this.owned.has(w));
      const i = owned.indexOf(p.weapon);
      this.equip(owned[(i + this.wheel + owned.length * 4) % owned.length]);
    }
    if (this.key('KeyF')) this.useVehicle();
    if (this.key('KeyL') && p.vehicle) p.vehicle.lightsOn = !p.vehicle.lightsOn;
    if (this.key('KeyR') && p.vehicle) { this.radioOn = !this.radioOn; setHud({ radio: this.radioOn }); notify(t(this.radioOn ? 'radioOn' : 'radioOff')); }
    audio.setHorn(this.keys.has('KeyH') && !!p.vehicle);
    if (p.vehicle && this.keys.has('KeyH')) this.alertNear(p.x, p.z, 25, 0);
  }

  equip(w: WeaponId) {
    const p = this.player;
    if (p.weapon === w) return;
    p.weapon = w;
    setWeaponModel(p.rig, w);
    p.anim.armed = w !== 'fists';
    p.anim.twoHanded = WEAPONS[w].two;
    p.reloadT = 0;
    p.fireCd = 0.25;
    audio.click();
  }
  giveWeapon(w: WeaponId, ammo = 0, silent = false) {
    const had = this.owned.has(w);
    this.owned.add(w);
    const d = WEAPONS[w];
    if (d.mag) {
      if (this.player.mag[w] === undefined) this.player.mag[w] = d.mag;
      this.player.reserve[w] = (this.player.reserve[w] ?? 0) + (ammo || (had ? d.mag * 2 : d.reserve));
    }
    if (!had && !silent) { notify(`${t('newWeapon')} ${t(w)}`, 'good'); audio.pickup(); }
    if (!had) this.equip(w);
  }
  resetArms(list: WeaponId[]) {
    this.owned = new Set<WeaponId>(['fists', ...list]);
    for (const w of list) {
      const d = WEAPONS[w];
      if (d.mag) { this.player.mag[w] = d.mag; this.player.reserve[w] = Math.max(this.player.reserve[w] ?? 0, d.reserve); }
    }
    const best = [...list].reverse().find((w) => WEAPONS[w].mag) ?? list[list.length - 1] ?? 'fists';
    this.player.weapon = 'fists';
    this.equip(best);
  }

  updatePlayerFoot(dt: number) {
    const p = this.player;
    const w = WEAPONS[p.weapon];
    p.group.visible = true;
    let ix = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    let iz = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    if (this.cinematic) { ix = iz = 0; }
    const aiming = (this.mouseR || p.aimT < 1.2) && !w.melee && !this.cinematic;
    p.aiming = aiming;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    let dx = fx * iz + rx * ix, dz = fz * iz + rz * ix;
    const mag = Math.hypot(dx, dz);
    const run = this.keys.has('ShiftLeft') && !this.mouseR;
    let speed = run ? 5.6 : 2.6;
    if (this.mouseR) speed = 2.0;
    if (p.meleeT > 0) speed *= 0.5;
    if (mag > 0.01) { dx /= mag; dz /= mag; } else speed = 0;
    p.vx = damp(p.vx, dx * speed, 12, dt);
    p.vz = damp(p.vz, dz * speed, 12, dt);
    this.moveActor(p, p.vx * dt, p.vz * dt, 0.4);
    const spd = Math.hypot(p.vx, p.vz);
    const facing = aiming || this.mouseL || p.meleeT > 0 ? this.yaw : spd > 0.3 ? Math.atan2(p.vx, p.vz) : p.heading;
    p.heading = dampAngle(p.heading, facing, aiming ? 18 : 12, dt);
    // fire
    p.fireCd -= dt;
    p.aimT += dt;
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) this.finishReload();
    }
    const wantFire = w.auto ? this.mouseL : this.key('MouseL');
    if (wantFire && p.fireCd <= 0 && !this.cinematic) this.firePlayer();
    if (this.key('KeyR') && !w.melee && p.reloadT <= 0) this.startReload();
    // melee processing
    if (p.meleeT > 0) {
      p.meleeT += dt / (w.rate * 0.9);
      if (!p.meleeHit && p.meleeT > 0.35) { p.meleeHit = true; this.meleeHit(p, w); }
      if (p.meleeT >= 1) p.meleeT = 0;
    }
    // animation
    const a = p.anim;
    a.speed = spd;
    a.pose = p.meleeT > 0 ? 'melee' : aiming ? 'aim' : spd > 0.3 ? 'walk' : 'idle';
    a.melee = p.meleeT;
    a.aimPitch = this.pitch;
    if (p.meleeT <= 0 && a.pose === 'aim' && !w.melee) a.pose = 'aim';
    animate(p.rig, a, dt);
    // footsteps
    if (spd > 0.5) {
      this.stepAcc += dt * spd;
      if (this.stepAcc > 2.2) { this.stepAcc = 0; audio.footstep(0.12 + (run ? 0.06 : 0)); }
    }
    p.y = damp(p.y, this.world.groundY(p.x, p.z), 14, dt);
    p.group.position.set(p.x, p.y, p.z);
    p.group.rotation.y = p.heading;
  }

  moveActor(a: Actor, dx: number, dz: number, r: number) {
    if (!isFinite(dx + dz)) return;
    a.x += dx; a.z += dz;
    const pt = { x: a.x, z: a.z };
    this.world.resolveCircle(pt, r);
    this.world.constrain(pt, r);
    // props
    for (const pr of this.props) {
      if (pr.dead) continue;
      const ex = pt.x - pr.x, ez = pt.z - pr.z, d = Math.hypot(ex, ez), rr = r + pr.r;
      if (d < rr && d > 0.001) { pt.x = pr.x + (ex / d) * rr; pt.z = pr.z + (ez / d) * rr; }
    }
    // vehicles
    for (const v of this.vehicles) {
      if (v.exploded) continue;
      if (Math.abs(v.x - pt.x) > 5 || Math.abs(v.z - pt.z) > 5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const rx = pt.x - v.x, rz = pt.z - v.z;
      const u = rx * fx + rz * fz, w = rx * -fz * -1 + rz * fx * 0 + (rx * -fz + rz * fx) * 0;
      void w;
      const lat = -rx * fz * -1 * 0 + (rx * Math.cos(v.heading) * -1 + rz * Math.sin(v.heading));
      const hl = v.model.len / 2 + r, hw = v.model.wid / 2 + r;
      if (Math.abs(u) < hl && Math.abs(lat) < hw && !(a.vehicle === v)) {
        // push out along smallest axis
        const pu = hl - Math.abs(u), pw = hw - Math.abs(lat);
        if (pu < pw) { const s = Math.sign(u) || 1; pt.x += fx * s * pu; pt.z += fz * s * pu; }
        else { const s = Math.sign(lat) || 1; const lx = -Math.cos(v.heading), lz = Math.sin(v.heading); pt.x += lx * s * pw; pt.z += lz * s * pw; }
      }
    }
    a.x = pt.x; a.z = pt.z;
  }

  startReload() {
    const p = this.player, w = WEAPONS[p.weapon];
    if (!w.mag || p.reloadT > 0) return;
    if ((p.mag[w.id] ?? 0) >= w.mag || (p.reserve[w.id] ?? 0) <= 0) return;
    p.reloadT = w.reload;
    audio.reload();
    p.aimT = 99;
  }
  finishReload() {
    const p = this.player, w = WEAPONS[p.weapon];
    const need = w.mag - (p.mag[w.id] ?? 0);
    const take = Math.min(need, p.reserve[w.id] ?? 0);
    p.mag[w.id] = (p.mag[w.id] ?? 0) + take;
    p.reserve[w.id] = (p.reserve[w.id] ?? 0) - take;
  }

  firePlayer() {
    const p = this.player, w = WEAPONS[p.weapon];
    if (p.reloadT > 0 || this.playerDead) return;
    if (w.melee) {
      p.fireCd = w.rate;
      p.meleeT = 0.001; p.meleeHit = false;
      audio.swing();
      return;
    }
    if ((p.mag[w.id] ?? 0) <= 0) {
      p.fireCd = 0.3;
      if ((p.reserve[w.id] ?? 0) > 0) this.startReload();
      else { audio.empty(); notify(t('roundsOut'), 'bad'); }
      return;
    }
    p.mag[w.id]--;
    p.fireCd = w.rate;
    p.aimT = 0;
    p.anim.recoil = w.recoil;
    this.camera.updateMatrixWorld();
    const cd = new THREE.Vector3();
    this.camera.getWorldDirection(cd);
    const origin = this.camera.position.clone().addScaledVector(cd, this.camToPivot);
    let endPt = origin.clone();
    for (let i = 0; i < w.pellets; i++) {
      const d = cd.clone();
      const sp = w.spread * (this.mouseR ? 0.6 : 1.2) * (Math.hypot(p.vx, p.vz) > 1 ? 1.5 : 1);
      d.x += (Math.random() - 0.5) * sp * 2; d.y += (Math.random() - 0.5) * sp * 2; d.z += (Math.random() - 0.5) * sp * 2;
      d.normalize();
      endPt = this.castBullet(origin, d, w.dmg, w.range, p, true);
    }
    // muzzle
    const mz = muzzleOf(p.rig.weapons[p.weapon]);
    const mp = new THREE.Vector3();
    if (mz) mz.getWorldPosition(mp); else mp.set(p.x, p.y + 1.4, p.z);
    p.group.updateMatrixWorld(true);
    if (mz) mz.getWorldPosition(mp);
    if (mp.distanceTo(endPt) > 1.5) this.tracers.add(mp, w.pellets > 1 ? mp.clone().lerp(endPt, 0.6) : endPt);
    this.muzzleFlash(mp);
    audio.gun(w.sound, 1);
    this.shake = Math.min(0.5, this.shake + 0.05 * w.recoil);
    this.pitch += 0.008 * w.recoil + Math.random() * 0.004;
    this.alertNear(p.x, p.z, 40, 0.12);
  }
  muzzleFlash(pos: THREE.Vector3) {
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 140;
    for (let i = 0; i < 4; i++) this.fire.emit(pos.x, pos.y, pos.z, rand(-1, 1), rand(-1, 1), rand(-1, 1), 0.07, 0.5, 0.2, 0xffc060, 1, 2);
    this.smoke.emit(pos.x, pos.y, pos.z, rand(-0.3, 0.3), rand(0.2, 0.6), rand(-0.3, 0.3), 0.7, 0.2, 0.9, 0xbbbbbb, 0.25, 1);
  }
  meleeHit(p: Actor, w: typeof WEAPONS.fists) {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    let hit = false;
    for (const a of this.actors) {
      if (a.dead || a.vehicle) continue;
      const dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz);
      if (d > w.range + 0.3 || (dx * fx + dz * fz) / (d || 1) < 0.3) continue;
      this.damageActor(a, w.dmg * (a.boss ? 0.6 : 1), p, false, 'melee');
      a.vx += fx * 3; a.vz += fz * 3;
      hit = true;
    }
    for (const pr of this.props) {
      if (pr.dead) continue;
      const dx = pr.x - p.x, dz = pr.z - p.z, d = Math.hypot(dx, dz);
      if (d < w.range + 0.6 && (dx * fx + dz * fz) / (d || 1) > 0.3) { this.damageProp(pr, w.dmg * 0.6); hit = true; }
    }
    if (hit) { audio.punch(); this.hitMarker = 1; this.shake += 0.1; }
  }

  /* ------------------------------------------------------------ bullets */
  /** Cast a player/enemy hitscan bullet against everything; returns end point */
  castBullet(o: THREE.Vector3, d: THREE.Vector3, dmg: number, range: number, src: Actor | null, fromPlayer: boolean): THREE.Vector3 {
    let tBest = range;
    let kind: 'world' | 'actor' | 'veh' | 'prop' | null = null;
    let tgtA: Actor | null = null, tgtV: Vehicle | null = null, tgtP: Prop | null = null;
    let head = false;
    let nrm: THREE.Vector3 | null = null;
    const wh = this.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, range);
    if (wh) { tBest = wh.t; kind = 'world'; nrm = new THREE.Vector3(wh.nx, wh.ny, wh.nz); }
    for (const a of this.actors) {
      if (a.dead || a === src || a.vehicle) continue;
      if (fromPlayer && a.passive) continue;
      const t = rayCyl(o.x, o.y, o.z, d.x, d.y, d.z, a.x, a.z, 0.42, a.y, a.y + 1.9 * (a.rig.height / 1.85), tBest);
      if (t >= 0 && t < tBest) { tBest = t; kind = 'actor'; tgtA = a; head = o.y + d.y * t > a.y + 1.55; }
    }
    for (const v of this.vehicles) {
      if (v.exploded || (src && src.vehicle === v)) continue;
      if (Math.abs(v.x - o.x) > range + 6 || Math.abs(v.z - o.z) > range + 6) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz * -1 * 0 + Math.cos(v.heading), rz = -Math.sin(v.heading);
      const ox = o.x - v.x, oz = o.z - v.z;
      const ou = ox * fx + oz * fz, ow = ox * rx + oz * rz;
      const du = d.x * fx + d.z * fz, dw = d.x * rx + d.z * rz;
      let t0 = 0, t1 = tBest;
      const slab = (oo: number, dd: number, lo: number, hi: number) => {
        if (Math.abs(dd) < 1e-8) return oo >= lo && oo <= hi;
        let a = (lo - oo) / dd, b = (hi - oo) / dd;
        if (a > b) { const tt = a; a = b; b = tt; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        return t0 <= t1;
      };
      if (slab(ou, du, -v.model.len / 2, v.model.len / 2) && slab(ow, dw, -v.model.wid / 2, v.model.wid / 2) && slab(o.y - v.y, d.y, 0.3, 1.9) && t0 < tBest) { tBest = t0; kind = 'veh'; tgtV = v; }
    }
    for (const pr of this.props) {
      if (pr.dead) continue;
      const t = rayCyl(o.x, o.y, o.z, d.x, d.y, d.z, pr.x, pr.z, pr.r + 0.1, 0, pr.h, tBest);
      if (t >= 0 && t < tBest) { tBest = t; kind = 'prop'; tgtP = pr; }
    }
    const end = o.clone().addScaledVector(d, tBest);
    if (kind === 'actor' && tgtA) {
      this.damageActor(tgtA, dmg * (head ? 2.6 : 1), src, head, 'bullet');
      for (let i = 0; i < 5; i++) this.fire.emit(end.x, end.y, end.z, rand(-2, 2), rand(0, 2.5), rand(-2, 2), 0.35, 0.25, 0.1, 0xaa1010, 0.9, 3, 9);
      if (fromPlayer) this.hitMarker = head ? 1.5 : 1;
    } else if (kind === 'veh' && tgtV) {
      this.damageVehicle(tgtV, dmg * 1.1, src);
      for (let i = 0; i < 6; i++) this.fire.emit(end.x, end.y, end.z, rand(-3, 3), rand(0, 3), rand(-3, 3), 0.3, 0.25, 0.05, 0xffd080, 1, 2, 12);
      audio.ricochet(0.5);
    } else if (kind === 'prop' && tgtP) {
      this.damageProp(tgtP, dmg);
      for (let i = 0; i < 4; i++) this.fire.emit(end.x, end.y, end.z, rand(-3, 3), rand(0, 3), rand(-3, 3), 0.3, 0.25, 0.05, 0xffd080, 1, 2, 12);
    } else if (kind === 'world') {
      const n = nrm!;
      for (let i = 0; i < 5; i++) this.fire.emit(end.x, end.y, end.z, n.x * 2 + rand(-2, 2), n.y * 2 + rand(0, 2), n.z * 2 + rand(-2, 2), 0.25, 0.2, 0.04, 0xffe0a0, 1, 2, 10);
      this.smoke.emit(end.x + n.x * 0.1, end.y + n.y * 0.1, end.z + n.z * 0.1, n.x * 0.5, 0.4, n.z * 0.5, 0.7, 0.25, 0.7, 0x9a9488, 0.35, 1.5);
      if (fromPlayer && Math.random() < 0.3) audio.ricochet(0.4);
    }
    return end;
  }

  alertNear(x: number, z: number, r: number, heat: number) {
    for (const a of this.actors) {
      if (a.dead || a.faction !== 'civ' || a.vehicle) continue;
      if (Math.hypot(a.x - x, a.z - z) < r && a.flee <= 0) { a.flee = rand(6, 11); }
    }
    if (heat > 0) this.crime(heat, x, z);
  }
  crime(amount: number, x: number, z: number) {
    if (this.mode !== 'story' && this.mode !== 'free') return;
    let witnessed = false;
    for (const a of this.actors) {
      if (a.dead || a.vehicle && a.faction !== 'cop') continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if ((a.faction === 'cop' && d < 90) || (a.faction === 'civ' && d < 28)) { witnessed = true; break; }
    }
    if (!witnessed) return;
    this.heat = clamp(this.heat + amount, 0, 5);
    this.unseenT = 0;
  }
  setWanted(n: number) { this.heat = n; this.wanted = Math.ceil(n); this.unseenT = 0; }

  /* ------------------------------------------------------------- damage */
  damageActor(a: Actor, dmg: number, src: Actor | null, head: boolean, why: string) {
    if (a.isPlayer) { this.damagePlayer(dmg, src, why === 'car' ? 'crash' : why === 'blast' ? 'boom' : why === 'melee' ? 'melee' : 'bullet'); return; }
    if (a.dead) return;
    a.hp -= dmg;
    a.lastHitBy = src;
    if (a.faction === 'civ') { a.flee = rand(8, 14); }
    else { a.alert = true; a.react = Math.min(a.react, 0.1); }
    if (a.isPlayer) return;
    if (src?.isPlayer) {
      if (a.faction === 'civ') this.crime(0.5, a.x, a.z);
      if (a.faction === 'cop') { this.crime(0.9, a.x, a.z); this.heat = Math.max(this.heat, 2); this.copAlert = 5; }
    }
    if (a.hp <= 0) this.killActor(a, src, head, why);
  }
  killActor(a: Actor, src: Actor | null, head: boolean, why: string) {
    if (a.dead) return;
    a.dead = true; a.deadT = 0; a.hp = 0;
    a.anim.pose = 'dead';
    audio.thud(0.5);
    if (a.vehicle) {
      const v = a.vehicle;
      if (v.driver === a) v.driver = null;
      v.passengers = v.passengers.filter((p) => p !== a);
      a.vehicle = null;
      this.scene.add(a.group);
      a.x = v.x + Math.cos(v.heading) * 1.8; a.z = v.z - Math.sin(v.heading) * 1.8;
      a.group.position.set(a.x, a.y, a.z);
    }
    a.group.rotation.set(0, a.heading, 0);
    if (src?.isPlayer) {
      if (a.faction === 'civ') { this.crime(1.2, a.x, a.z); notify(t('crimeKill'), 'bad'); }
      if (a.faction === 'cop') { this.heat = clamp(this.heat + 1.2, 0, 5); }
    }
    if (a.dropsLoot && a.faction !== 'civ' && a.faction !== 'ally') {
      const r = Math.random();
      if (r < 0.28) this.dropPickup('health', a.x, a.z, 25);
      else if (r < 0.62) this.dropPickup('ammo', a.x, a.z, 1);
      else if (r < 0.85) this.dropPickup('cash', a.x, a.z, randInt(8, 45));
    }
    void why; void head;
  }
  damagePlayer(dmg: number, src: Actor | null, reason: string) {
    const p = this.player;
    if (this.playerDead || this.cinematic) return;
    p.hp -= dmg;
    this.damageFlash = Math.min(1, this.damageFlash + dmg / 30 + 0.2);
    this.shake = Math.min(0.8, this.shake + dmg / 40);
    if (p.hp <= 0) this.killPlayer(reason, src);
  }
  killPlayer(reason: string, src: Actor | null) {
    void src;
    if (this.playerDead) return;
    this.playerDead = true;
    this.deadTimer = 0;
    const p = this.player;
    p.hp = 0;
    if (p.vehicle) { const v = p.vehicle; this.unseat(p); void v; }
    p.anim.pose = 'dead';
    p.anim.deadT = 0;
    p.dead = true;
    setHud({ deathReason: reason });
    audio.stinger(false);
  }
  updatePlayerDead(dt: number) {
    const p = this.player;
    this.deadTimer += dt / 0.4;
    p.anim.deadT += dt / 0.4;
    p.anim.pose = 'dead';
    p.anim.speed = 0;
    animate(p.rig, p.anim, dt);
    p.group.position.set(p.x, p.y, p.z);
    this.mouseL = false;
    if (this.deadTimer > 2.4 && getHud().screen === 'playing') {
      setHud({ screen: 'dead' });
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }
  damageVehicle(v: Vehicle, dmg: number, src: Actor | null) {
    if (v.exploded) return;
    v.hp -= dmg;
    if (src?.isPlayer && v.faction === 'civ' && v.driver) this.crime(0.2, v.x, v.z);
    if (v.hp <= 0 && v.burning <= 0) {
      v.burning = 1;
      v.burnT = rand(3.2, 5);
      if (v.driver && !v.driver.isPlayer) {
        const d = v.driver;
        this.unseat(d);
        d.flee = 12; d.state = 'walk';
      }
      if (v === this.playerVehicle) notify(t('carBurn'), 'bad');
    }
  }
  explode(x: number, y: number, z: number, radius: number, dmg: number, src: Actor | null) {
    const f = this.focus();
    const dist = Math.hypot(x - f.x, z - f.z);
    for (let i = 0; i < 18; i++) this.fire.emit(x + rand(-1, 1), y + rand(0, 1.5), z + rand(-1, 1), rand(-4, 4), rand(1, 7), rand(-4, 4), rand(0.5, 1.1), 1.6, 5.5, pick([0xffa040, 0xff7020, 0xffd070]), 0.95, 1.5);
    for (let i = 0; i < 14; i++) this.smoke.emit(x + rand(-1.5, 1.5), y + rand(0.5, 2), z + rand(-1.5, 1.5), rand(-2, 2), rand(2, 6), rand(-2, 2), rand(1.5, 3.2), 2, 8, 0x2a2826, 0.7, 0.8);
    for (let i = 0; i < 26; i++) this.fire.emit(x, y + 0.5, z, rand(-10, 10), rand(2, 12), rand(-10, 10), rand(0.5, 1.2), 0.3, 0.05, 0xffe0a0, 1, 0.5, 14);
    this.expLight.position.set(x, y + 2, z);
    this.expLight.intensity = 3500;
    audio.explosion(clamp(1.3 - dist / 150, 0.1, 1));
    this.shake = Math.min(1.2, this.shake + clamp(1.2 - dist / 60, 0, 1));
    const hit = (ex: number, ez: number) => { const d = Math.hypot(ex - x, ez - z); return d < radius ? 1 - d / radius : 0; };
    const p = this.player;
    if (!this.playerDead) { const k = hit(p.x, p.z); if (k > 0) this.damagePlayer(dmg * k, src, 'boom'); }
    for (const a of [...this.actors]) {
      if (a.dead || a.passive) continue;
      const k = hit(a.x, a.z);
      if (k > 0) { this.damageActor(a, dmg * k * 1.2, src, false, 'blast'); a.vx += ((a.x - x) / radius) * 6; a.vz += ((a.z - z) / radius) * 6; }
    }
    for (const v of [...this.vehicles]) {
      const k = hit(v.x, v.z);
      if (k > 0) {
        this.damageVehicle(v, dmg * k * 2.2, src);
        const l = Math.hypot(v.x - x, v.z - z) || 1;
        v.vx += ((v.x - x) / l) * 8 * k; v.vz += ((v.z - z) / l) * 8 * k;
      }
    }
    for (const pr of this.props) {
      if (pr.dead) continue;
      const k = hit(pr.x, pr.z);
      if (k > 0) this.damageProp(pr, dmg * k, 0.15);
    }
    if (src?.isPlayer) this.crime(0.8, x, z);
  }
  addProp(kind: 'barrel' | 'crate', x: number, z: number, tag?: string) {
    const g = new THREE.Group();
    if (kind === 'barrel') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 12), new THREE.MeshStandardMaterial({ color: 0xa8281c, roughness: 0.5, metalness: 0.5 }));
      m.position.y = 0.52;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.435, 0.435, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0xf0c020, roughness: 0.6 }));
      band.position.y = 0.55;
      g.add(m, band);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5), new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.85 }));
      m.position.y = 0.6;
      const bands = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.12, 1.54), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.9 }));
      bands.position.y = 0.6;
      const lbl = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.02), new THREE.MeshStandardMaterial({ color: 0xe8d8a0, roughness: 0.7 }));
      lbl.position.set(0, 0.7, 0.76);
      g.add(m, bands, lbl);
    }
    g.traverse((o) => { o.castShadow = true; });
    const y = this.world.groundY(x, z);
    g.position.set(x, y, z);
    this.scene.add(g);
    const pr: Prop = { kind, mesh: g, x, z, hp: kind === 'barrel' ? 20 : 70, r: kind === 'barrel' ? 0.45 : 0.85, h: kind === 'barrel' ? 1.1 : 1.2, dead: false, tag };
    this.props.push(pr);
    return pr;
  }
  damageProp(pr: Prop, dmg: number, delay = 0) {
    if (pr.dead) return;
    pr.hp -= dmg;
    if (pr.hp <= 0) {
      pr.dead = true;
      const finish = () => {
        this.scene.remove(pr.mesh);
        if (pr.kind === 'barrel') this.explode(pr.x, 0.8, pr.z, 8.5, 110, this.player);
        else { this.explode(pr.x, 0.6, pr.z, 4.5, 28, this.player); for (let i = 0; i < 10; i++) this.fire.emit(pr.x, 0.5, pr.z, rand(-2, 2), rand(1, 5), rand(-2, 2), rand(1.5, 3), 0.8, 2.4, 0xff8a30, 0.9, 1, 3); }
      };
      if (delay) setTimeout(finish, delay * 1000 + 80); else finish();
    }
  }
  updateProps(dt: number) {
    void dt;
    this.props = this.props.filter((p) => !p.dead || false);
  }

  dropPickup(kind: Pickup['kind'], x: number, z: number, amount: number, weapon?: WeaponId) {
    const g = new THREE.Group();
    const col = kind === 'health' ? 0xe03030 : kind === 'ammo' ? 0xd0a030 : kind === 'cash' ? 0x40c060 : 0x60a0ff;
    const m = new THREE.Mesh(kind === 'cash' ? new THREE.BoxGeometry(0.4, 0.06, 0.22) : new THREE.BoxGeometry(0.32, 0.22, 0.22), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.6, roughness: 0.5 }));
    g.add(m);
    if (kind === 'health') {
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.06), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      c1.position.y = c2.position.y = 0.12;
      g.add(c1, c2);
    }
    g.position.set(x, this.world.groundY(x, z) + 0.6, z);
    this.scene.add(g);
    this.pickups.push({ mesh: g, kind, x, z, amount, weapon, t: 0 });
  }
  updatePickups(dt: number) {
    const p = this.player;
    for (const k of [...this.pickups]) {
      k.t += dt;
      k.mesh.rotation.y += dt * 2;
      k.mesh.position.y = this.world.groundY(k.x, k.z) + 0.6 + Math.sin(k.t * 3) * 0.08;
      if (this.playerDead || p.vehicle && Math.hypot(p.x - k.x, p.z - k.z) > 2.2) continue;
      if (Math.hypot(p.x - k.x, p.z - k.z) < 1.6) {
        if (k.kind === 'health') { if (p.hp >= p.maxHp) continue; p.hp = Math.min(p.maxHp, p.hp + k.amount); notify(`${t('pickup')} ${t('medkit')}`, 'good'); }
        else if (k.kind === 'ammo') {
          const ws = WEAPON_ORDER.filter((w) => this.owned.has(w) && WEAPONS[w].mag);
          if (!ws.length) continue;
          for (const w of ws) p.reserve[w] = (p.reserve[w] ?? 0) + Math.ceil(WEAPONS[w].mag * (w === 'smg' ? 1 : 1.5));
          notify(`${t('pickup')} ${t('ammoBox')}`, 'good');
        } else if (k.kind === 'cash') { this.money += k.amount; notify(`+$${k.amount}`, 'money'); audio.cash(); }
        else if (k.kind === 'weapon' && k.weapon) this.giveWeapon(k.weapon);
        audio.pickup();
        this.scene.remove(k.mesh);
        this.pickups.splice(this.pickups.indexOf(k), 1);
      }
    }
  }

  /* --------------------------------------------------------- vehicles */
  useVehicle() {
    const p = this.player;
    if (p.vehicle) {
      const v = p.vehicle;
      if (Math.abs(v.speed) > 14) return;
      this.exitPlayer();
      return;
    }
    let best: Vehicle | null = null, bd = 4.6;
    for (const v of this.vehicles) {
      if (v.exploded || v.burning > 0.01 && v.burnT < 1) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z) - v.model.len * 0.25;
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return;
    if (best.driver && !best.driver.isPlayer) {
      const d = best.driver;
      this.unseat(d);
      d.flee = 12; d.state = 'walk';
      if (best.faction === 'civ') this.crime(0.5, p.x, p.z);
    }
    this.enterPlayer(best);
  }
  enterPlayer(v: Vehicle) {
    const p = this.player;
    this.seat(p, v, 0);
    v.ai = 'none';
    v.faction = 'player';
    v.removeOnFar = false;
    v.lightsOn = this.skyState.night > 0.3;
    this.playerVehicle = v;
    p.rig.mount.visible = false;
    p.group.visible = true;
    audio.door();
    this.camDist = 8.5;
  }
  exitPlayer() {
    const p = this.player, v = p.vehicle;
    if (!v) return;
    this.unseat(p, 1);
    v.throttle = 0; v.steer = 0;
    v.removeOnFar = true;
    v.ai = 'parked';
    v.faction = 'civ';
    v.lightsOn = false;
    this.playerVehicle = null;
    p.rig.mount.visible = true;
    p.vx = p.vz = 0;
    audio.door();
    audio.setEngine(false, 0, 0, 30);
    audio.setHorn(false);
    this.camDist = 4.5;
  }

  updatePlayerDriving(dt: number) {
    const p = this.player, v = p.vehicle!;
    let steer = (this.keys.has('KeyA') ? 1 : 0) - (this.keys.has('KeyD') ? 1 : 0);
    let thr = this.keys.has('KeyW') ? 1 : 0;
    let brk = this.keys.has('KeyS') ? 1 : 0;
    if (this.cinematic) { steer = 0; thr = 0; brk = 1; }
    v.throttle = thr; v.brake = brk; v.handbrake = this.keys.has('Space') ? 1 : 0;
    v.steer = damp(v.steer, steer, 8, dt);
    if (v.exploded) return;
    // character pose
    p.anim.pose = 'drive';
    animate(p.rig, p.anim, dt);
    p.x = v.x; p.z = v.z; p.y = v.y;
    this.heatCheckSpeed(v);
    // lights
    const spot = this.carSpots;
    void spot;
  }
  heatCheckSpeed(v: Vehicle) { void v; }

  stepVehicle(v: Vehicle, dt: number) {
    const sinH = Math.sin(v.heading), cosH = Math.cos(v.heading);
    let vf = v.vx * sinH + v.vz * cosH;
    let vl = v.vx * -cosH + v.vz * sinH; // right component
    const wb = v.model.axleF - v.model.axleR;
    const burning = v.burning > 0;
    const thr = burning || v.exploded ? 0 : v.throttle;
    // engine
    if (thr > 0) vf += v.accel * thr * (1 - clamp(vf / v.maxSpeed, 0, 1)) * dt;
    if (v.brake > 0) {
      if (vf > 0.6) vf -= 30 * v.brake * dt;
      else vf = Math.max(vf - 9 * v.brake * dt * (1 - clamp(-vf / 10, 0, 1)), -9);
    }
    vf -= vf * 0.12 * dt + Math.sign(vf) * Math.min(Math.abs(vf), 1.2 * dt);
    if (v.handbrake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
    const grip = v.handbrake ? 1.4 : 7.5 / (1 + Math.abs(vl) * 0.06);
    vl *= Math.exp(-grip * dt);
    const maxSteer = 0.62 / (1 + Math.abs(vf) * 0.055);
    const yawRate = (vf / wb) * Math.tan(v.steer * maxSteer) * (v.handbrake ? 1.5 : 1);
    v.heading += yawRate * dt;
    const s2 = Math.sin(v.heading), c2 = Math.cos(v.heading);
    v.vx = vf * s2 + vl * -c2;
    v.vz = vf * c2 + vl * s2;
    const accel = (vf - v.lastSpeed) / Math.max(dt, 0.001);
    v.lastSpeed = vf;
    v.pitch = damp(v.pitch, -clamp(accel, -20, 14) * 0.006, 6, dt);
    v.roll = damp(v.roll, v.steer * vf * 0.0035, 6, dt);
    // move + collide
    v.x += v.vx * dt; v.z += v.vz * dt;
    const len = v.model.len, rad = v.model.wid * 0.5;
    const offs = [-len * 0.3, 0, len * 0.3];
    const n = { x: 0, z: 0 };
    let crash = 0;
    for (const off of offs) {
      const pt = { x: v.x + s2 * off, z: v.z + c2 * off };
      const ox = pt.x, oz = pt.z;
      const hit = this.world.resolveCircle(pt, rad, n);
      const cons = this.world.constrain(pt, rad);
      let hitDyn = false;
      for (const pr of this.props) {
        if (pr.dead) continue;
        const ex = pt.x - pr.x, ez = pt.z - pr.z, d = Math.hypot(ex, ez), rr = rad + pr.r;
        if (d < rr && d > 0.001) { pt.x = pr.x + (ex / d) * rr; pt.z = pr.z + (ez / d) * rr; n.x = ex / d; n.z = ez / d; hitDyn = true; if (Math.hypot(v.vx, v.vz) > 6) this.damageProp(pr, 60); }
      }
      if (hit || cons || hitDyn) {
        if (cons && !hit) { const ex = pt.x - ox, ez = pt.z - oz, l = Math.hypot(ex, ez) || 1; n.x = ex / l; n.z = ez / l; }
        v.x += pt.x - ox; v.z += pt.z - oz;
        const vn = v.vx * n.x + v.vz * n.z;
        if (vn < 0) {
          v.vx -= 1.25 * vn * n.x; v.vz -= 1.25 * vn * n.z;
          v.vx *= 0.9; v.vz *= 0.9;
          crash = Math.max(crash, -vn);
          // spin a bit by hit offset
          v.heading += (off / len) * -vn * 0.01 * (n.x * c2 - n.z * s2);
        }
      }
    }
    if (crash > 2.5) {
      v.hitCd -= dt;
      if (v.hitCd <= 0) {
        v.hitCd = 0.25;
        const dmg = (crash - 2.5) * 9;
        this.damageVehicle(v, dmg, v.driver);
        const f = this.focus();
        audio.crash(clamp(crash / 14, 0.2, 1) * clamp(1.2 - Math.hypot(v.x - f.x, v.z - f.z) / 90, 0, 1));
        if (v === this.playerVehicle) {
          this.shake = Math.min(1, this.shake + crash / 25);
          if (crash > 9) this.damagePlayer(crash * 0.9 - 6, null, 'crash');
        }
        for (let i = 0; i < 6; i++) this.fire.emit(v.x + s2 * len * 0.4, 0.8, v.z + c2 * len * 0.4, rand(-4, 4), rand(0, 4), rand(-4, 4), 0.3, 0.2, 0.04, 0xffe0a0, 1, 2, 12);
      }
    }
    v.hitCd = Math.max(0, v.hitCd - dt);
    v.y = damp(v.y, this.world.groundY(v.x, v.z), 12, dt);
    v.wheelSpin += (vf * dt) / v.model.wheelR;
  }

  updateVehicles(dt: number) {
    const f = this.focus();
    // vehicle vs vehicle + vs actors
    for (const v of [...this.vehicles]) {
      const d = Math.hypot(v.x - f.x, v.z - f.z);
      const active = d < 240;
      v.group.visible = d < 330;
      if (!active) continue;
      // inputs
      if (v.ai === 'traffic') this.trafficAI(v, dt);
      else if (v.ai === 'chase') this.chaseAI(v, dt);
      else if (v.ai === 'flee') this.chaseAI(v, dt, true);
      else if (v.ai === 'parked') { v.throttle = 0; v.brake = 1; v.handbrake = 1; v.steer = 0; }
      else if (v.ai === 'none' && !v.driver?.isPlayer) { v.throttle = 0; v.brake = 0.2; v.handbrake = 0; v.steer *= 0.9; }
      if (v.ai === 'parked' && Math.hypot(v.vx, v.vz) < 0.05 && v.burning <= 0 && !v.exploded) { v.vx = v.vz = 0; }
      else this.stepVehicle(v, dt);
      this.vehicleVisual(v, dt);
      this.vehicleBurn(v, dt);
      // gunner
      if (v.gunner && !v.exploded && !this.playerDead && !this.cinematic) this.vehicleGunner(v, dt);
      // collisions with actors
      if (Math.hypot(v.vx, v.vz) > 1.2) this.vehicleVsActors(v);
    }
    // vehicle vs vehicle
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      if (Math.abs(a.x - f.x) > 250) continue;
      for (let j = i + 1; j < vs.length; j++) {
        const b = vs[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
        const ra = a.model.wid * 0.52, rb = b.model.wid * 0.52;
        for (const oa of [-a.model.len * 0.3, 0, a.model.len * 0.3]) {
          const ax = a.x + Math.sin(a.heading) * oa, az = a.z + Math.cos(a.heading) * oa;
          for (const ob of [-b.model.len * 0.3, 0, b.model.len * 0.3]) {
            const bx = b.x + Math.sin(b.heading) * ob, bz = b.z + Math.cos(b.heading) * ob;
            const ex = bx - ax, ez = bz - az, d = Math.hypot(ex, ez), rr = ra + rb;
            if (d < rr && d > 0.001) {
              const nx = ex / d, nz = ez / d, pen = rr - d;
              const ap = a.ai === 'parked' && Math.hypot(a.vx, a.vz) < 0.5, bp = b.ai === 'parked' && Math.hypot(b.vx, b.vz) < 0.5;
              const wa = ap ? 0.15 : 0.5, wb = bp ? 0.15 : 0.5;
              const sum = wa + wb;
              a.x -= nx * pen * (wa / sum); a.z -= nz * pen * (wa / sum);
              b.x += nx * pen * (wb / sum); b.z += nz * pen * (wb / sum);
              const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
              if (rv < 0) {
                const j2 = -(1.3) * rv * 0.5;
                a.vx -= nx * j2; a.vz -= nz * j2; b.vx += nx * j2; b.vz += nz * j2;
                if (-rv > 2) {
                  a.hitCd = b.hitCd = 0.1;
                  const dmg = (-rv - 2) * 7;
                  const pa = a === this.playerVehicle, pb = b === this.playerVehicle;
                  this.damageVehicle(a, dmg, pb ? this.player : b.driver);
                  this.damageVehicle(b, dmg, pa ? this.player : a.driver);
                  audio.crash(clamp(-rv / 14, 0.2, 1) * clamp(1.2 - Math.hypot(a.x - f.x, a.z - f.z) / 90, 0, 1));
                  if (pa || pb) { this.shake = Math.min(1, this.shake + -rv / 25); if (-rv > 8) this.damagePlayer(-rv * 0.7 - 4, null, 'crash'); }
                  if ((pa && b.faction === 'civ') || (pb && a.faction === 'civ')) { this.crime(0.1, a.x, a.z); const o = pa ? b : a; if (o.ai === 'traffic') { o.honkT = 2; } }
                }
              }
            }
          }
        }
      }
    }
  }
  vehicleVsActors(v: Vehicle) {
    const sp = Math.hypot(v.vx, v.vz);
    const s = Math.sin(v.heading), c = Math.cos(v.heading);
    const check = (a: Actor) => {
      if (a.dead || a.vehicle) return;
      for (const off of [-v.model.len * 0.3, 0, v.model.len * 0.3]) {
        const cx = v.x + s * off, cz = v.z + c * off;
        const d = Math.hypot(a.x - cx, a.z - cz);
        if (d < v.model.wid * 0.5 + 0.45) {
          if (sp > 3.5) {
            const dmg = sp * 6;
            const driverIsPlayer = v.driver?.isPlayer;
            this.damageActor(a, dmg, driverIsPlayer ? this.player : v.driver, false, 'car');
            a.vx = v.vx * 0.8; a.vz = v.vz * 0.8;
            audio.thud(clamp(sp / 12, 0.3, 1));
            if (driverIsPlayer && a.faction === 'civ') this.crime(0.35, a.x, a.z);
            if (a.hp > 0 || a.dead) { a.group.position.y += 0.1; }
            v.vx *= 0.97; v.vz *= 0.97;
            for (let i = 0; i < 4; i++) this.fire.emit(a.x, 1, a.z, rand(-2, 2), rand(0, 2), rand(-2, 2), 0.3, 0.25, 0.1, 0xaa1010, 0.8, 3, 9);
          }
          return;
        }
      }
    };
    if (!this.playerDead && !this.player.vehicle) check(this.player);
    for (const a of this.actors) if (Math.abs(a.x - v.x) < 6 && Math.abs(a.z - v.z) < 6) check(a);
    if (!this.playerDead && !this.player.vehicle && sp > 3.5) {
      // damage player via check() path
    }
  }
  vehicleVisual(v: Vehicle, dt: number) {
    const m = v.model;
    m.group.position.set(v.x, v.y, v.z);
    m.group.rotation.set(0, v.heading, 0);
    m.body.rotation.set(v.pitch, 0, v.roll);
    for (const w of m.wheels) w.rotation.x = v.wheelSpin;
    for (const s of m.steer) s.rotation.y = v.steer * 0.5;
    const night = this.skyState.night;
    const on = (v.lightsOn || (v.ai === 'traffic' && night > 0.3)) && !v.exploded;
    m.headMat.emissiveIntensity = on ? 2.2 : 0.12;
    m.tailMat.emissiveIntensity = v.exploded ? 0 : v.brake > 0.1 || v.handbrake ? 3 : on ? 0.9 : 0.15;
    if (m.sirenRed && m.sirenBlue) {
      const act = (v.ai === 'chase' || v.ai === 'flee') && !v.exploded;
      if (act) {
        v.sirenT += dt;
        const ph = Math.floor(v.sirenT * 6) % 2;
        m.sirenRed.emissiveIntensity = ph ? 4 : 0.2;
        m.sirenBlue.emissiveIntensity = ph ? 0.2 : 4;
      } else { m.sirenRed.emissiveIntensity = m.sirenBlue.emissiveIntensity = 0.2; }
    }
    // headlight spots for the player's car
    if (v === this.playerVehicle && !this.playerDead) {
      const s = Math.sin(v.heading), c = Math.cos(v.heading);
      this.carSpots.forEach((sp, i) => {
        const side = i === 0 ? 0.6 : -0.6;
        sp.position.set(v.x + s * 2.2 + c * side, v.y + 1.0, v.z + c * 2.2 - s * side);
        sp.target.position.set(v.x + s * 30, 0.2, v.z + c * 30);
        sp.intensity = on ? 900 * Math.max(night, this.rain * 0.5) : 0;
      });
    } else if (v === this.playerVehicle) this.carSpots.forEach((sp) => (sp.intensity = 0));
  }
  vehicleBurn(v: Vehicle, dt: number) {
    const m = v.model;
    if (v.exploded) {
      if (Math.random() < dt * 8) this.smoke.emit(v.x + rand(-1, 1), 1.2, v.z + rand(-1, 1), rand(-0.3, 0.3), rand(1, 2.5), rand(-0.3, 0.3), rand(2, 3.5), 0.8, 3.5, 0x1a1816, 0.6, 0.5);
      if (Math.random() < dt * 4) this.fire.emit(v.x + rand(-1, 1), 1, v.z + rand(-1, 1), rand(-0.3, 0.3), rand(0.8, 2), rand(-0.3, 0.3), 0.6, 0.8, 0.2, 0xff7a20, 0.8, 0.5);
      return;
    }
    const hpk = v.hp / v.maxHp;
    const pos = new THREE.Vector3();
    m.fireAnchor.getWorldPosition(pos);
    if (hpk < 0.4 && Math.random() < dt * (8 * (0.45 - hpk) * 3)) this.smoke.emit(pos.x, pos.y, pos.z, rand(-0.3, 0.3), rand(1, 2), rand(-0.3, 0.3), rand(1, 2), 0.4, 1.6, hpk < 0.2 ? 0x201e1c : 0x9a9a9a, 0.5, 0.6);
    if (v.burning > 0) {
      v.burnT -= dt;
      if (Math.random() < dt * 30) this.fire.emit(pos.x + rand(-0.6, 0.6), pos.y, pos.z + rand(-0.6, 0.6), rand(-0.3, 0.3), rand(1.5, 3), rand(-0.3, 0.3), rand(0.4, 0.8), 0.9, 0.2, pick([0xff7a20, 0xffb040]), 0.9, 0.5);
      if (Math.random() < dt * 15) this.smoke.emit(pos.x, pos.y + 0.5, pos.z, rand(-0.3, 0.3), rand(2, 3), rand(-0.3, 0.3), rand(1.5, 2.5), 0.6, 2.6, 0x1e1c1a, 0.6, 0.5);
      if (v.burnT <= 0) {
        v.exploded = true;
        v.burning = 0;
        this.explode(v.x, 1.2, v.z, 9, 100, v.faction === 'player' ? null : this.player);
        m.paint.color.setHex(0x0d0c0b);
        m.paint.emissive.setHex(0x1a0a02);
        m.headMat.emissiveIntensity = 0;
        v.ai = 'none'; v.throttle = 0; v.brake = 1;
        v.vx *= 0.3; v.vz *= 0.3;
        if (v.driver) { if (v.driver.isPlayer) { this.killPlayer('boom', null); } else this.killActor(v.driver, null, false, 'blast'); }
        for (const p of [...v.passengers]) { if (p.isPlayer) this.killPlayer('boom', null); else this.killActor(p, null, false, 'blast'); }
        v.removeOnFar = true;
      }
    }
  }
  vehicleGunner(v: Vehicle, dt: number) {
    v.gunCd -= dt;
    const p = this.player;
    const d = Math.hypot(p.x - v.x, p.z - v.z);
    if (d < 38 && v.gunCd <= 0 && this.world.los(v.x, v.z, p.x, p.z, 1.4)) {
      v.gunCd = rand(0.35, 0.7);
      const o = new THREE.Vector3(v.x, v.y + 1.4, v.z);
      const tgt = new THREE.Vector3(p.x + rand(-1.5, 1.5), p.y + 1, p.z + rand(-1.5, 1.5));
      const hit = Math.random() < 0.3;
      this.tracers.add(o, tgt);
      audio.gun('smg', clamp(1.1 - d / 60, 0.2, 1));
      if (hit) {
        if (p.vehicle) { this.damageVehicle(p.vehicle, 12, v.driver); this.damagePlayer(2.5, v.driver, 'bullet'); } else this.damagePlayer(6, v.driver, 'bullet');
      }
    }
  }

  /* ----------------------------------------------------------- AI cars */
  navDir(v: Vehicle) {
    const a = this.world.nodePos(v.from[0], v.from[1]), b = this.world.nodePos(v.to[0], v.to[1]);
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { a, b, L, dx: (b.x - a.x) / L, dz: (b.z - a.z) / L };
  }
  trafficAI(v: Vehicle, dt: number) {
    if (v.exploded || v.burning > 0) { v.throttle = 0; v.brake = 1; return; }
    const { a, b, L, dx, dz } = this.navDir(v);
    const rx = v.x - a.x, rz = v.z - a.z;
    const tpos = rx * dx + rz * dz;
    const spd = v.speed;
    const look = clamp(spd * 0.7, 7, 16);
    const s = tpos + look;
    let tx: number, tz: number;
    const rvx = -dz, rvz = dx;
    const nb = this.world.nodePos(v.next[0], v.next[1]);
    let d2x = nb.x - b.x, d2z = nb.z - b.z;
    const L2 = Math.hypot(d2x, d2z) || 1;
    d2x /= L2; d2z /= L2;
    if (s <= L) { tx = a.x + dx * s + rvx * v.laneOff; tz = a.z + dz * s + rvz * v.laneOff; }
    else { const o = s - L; tx = b.x + d2x * o + -d2z * v.laneOff; tz = b.z + d2z * o + d2x * v.laneOff; }
    if (tpos > L + 1) { v.from = v.to; v.to = v.next; v.next = this.chooseNext(v.to, v.from); }
    const des = Math.atan2(tx - v.x, tz - v.z);
    const err = angleDiff(v.heading, des);
    v.steer = damp(v.steer, clamp(err * 1.7, -1, 1), 7, dt);
    let vt = v.kind === 'truck' ? 11 : 14.5;
    const turning = Math.abs(d2x * dz - d2z * dx) > 0.5;
    const toNode = L - tpos;
    if (turning && toNode < 26 && toNode > -8) vt = Math.min(vt, 7);
    // signals
    const stopDist = toNode - 14;
    const deg = this.world.neighbors(v.to[0], v.to[1]).length;
    if (deg >= 3 && stopDist > -1.5 && stopDist < 6 + spd * 1.8) {
      const axis: 'x' | 'z' = Math.abs(dx) > 0.5 ? 'x' : 'z';
      const st = this.world.lightFor(v.to[0], v.to[1], axis);
      if (st === 2 || (st === 1 && stopDist > spd * 0.7)) vt = Math.min(vt, Math.max(0, stopDist - 0.5) * 1.1);
    }
    // obstacles ahead
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    for (const o of this.vehicles) {
      if (o === v || o.exploded && false) continue;
      const ex = o.x - v.x, ez = o.z - v.z;
      if (Math.abs(ex) > 24 || Math.abs(ez) > 24) continue;
      const fw = ex * fx + ez * fz, lat = Math.abs(ex * fz - ez * fx);
      if (fw > 0 && fw < 16 + spd && lat < (o.ai === 'parked' ? 1.9 : 2.6)) {
        const gap = fw - (v.model.len + o.model.len) / 2;
        vt = Math.min(vt, Math.max(0, gap - 2.5) * 0.9);
        if (gap < 9 && v.honkT <= 0 && o === this.playerVehicle && Math.random() < dt * 0.3) v.honkT = 1;
      }
    }
    const checkA = (a2: Actor) => {
      if (a2.dead || a2.vehicle) return;
      const ex = a2.x - v.x, ez = a2.z - v.z;
      if (Math.abs(ex) > 16 || Math.abs(ez) > 16) return;
      const fw = ex * fx + ez * fz, lat = Math.abs(ex * fz - ez * fx);
      if (fw > 0 && fw < 12 + spd && lat < 2.3) vt = Math.min(vt, Math.max(0, fw - 4) * 0.8);
    };
    checkA(this.player);
    for (const a2 of this.actors) checkA(a2);
    // unstick
    if (v.reverseT > 0) {
      v.reverseT -= dt;
      v.throttle = 0; v.brake = 1; v.steer = -v.steer;
      if (spd < 0.5) { v.throttle = 0; v.brake = 1; }
      return;
    }
    if (Math.abs(spd) < 0.4 && vt > 3) { v.stuckT += dt; } else v.stuckT = Math.max(0, v.stuckT - dt);
    if (v.stuckT > 4) { v.stuckT = 0; v.reverseT = 1.4; }
    v.honkT = Math.max(0, v.honkT - dt);
    const diff = vt - spd;
    v.throttle = diff > 0.3 ? clamp(diff * 0.5, 0, 1) : 0;
    v.brake = diff < -0.8 ? clamp(-diff * 0.25, 0, 1) : 0;
    v.handbrake = 0;
    v.lightsOn = this.skyState.night > 0.3 || this.rain > 0.4;
  }
  chaseAI(v: Vehicle, dt: number, flee = false) {
    if (v.exploded || v.burning > 0) { v.throttle = 0; v.brake = 1; return; }
    const p = this.player;
    const tx0 = p.vehicle ? p.vehicle.x : p.x, tz0 = p.vehicle ? p.vehicle.z : p.z;
    const d = Math.hypot(tx0 - v.x, tz0 - v.z);
    const direct = d < 55 && this.world.los(v.x, v.z, tx0, tz0, 1.2);
    let tx = tx0, tz = tz0;
    if (flee) {
      const ang = Math.atan2(v.x - tx0, v.z - tz0);
      tx = v.x + Math.sin(ang) * 40; tz = v.z + Math.cos(ang) * 40;
    } else if (!direct) {
      v.pathT -= dt;
      if (v.pathT <= 0 || !v.path.length) {
        v.pathT = 1.2;
        const from = this.world.nearestNode(v.x, v.z), to = this.world.nearestNode(tx0, tz0);
        v.path = this.world.path(from, to);
      }
      while (v.path.length) {
        const np = this.world.nodePos(v.path[0][0], v.path[0][1]);
        const dn = Math.hypot(np.x - v.x, np.z - v.z);
        const ahead = (np.x - v.x) * Math.sin(v.heading) + (np.z - v.z) * Math.cos(v.heading);
        if (dn < 14 || (ahead < 0 && dn < 40)) v.path.shift(); else break;
      }
      if (v.path.length) { const np = this.world.nodePos(v.path[0][0], v.path[0][1]); tx = np.x; tz = np.z; }
    }
    // lane-keep off-road avoidance: feelers
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const feel = (ang: number) => {
      const dx = Math.sin(v.heading + ang), dz = Math.cos(v.heading + ang);
      const h = this.world.raycast(v.x, 1, v.z, dx, 0, dz, 9);
      return h ? h.t : 9;
    };
    let des = Math.atan2(tx - v.x, tz - v.z);
    const l = feel(0.5), r = feel(-0.5), c = feel(0);
    let avoid = 0;
    if (c < 8 || l < 6 || r < 6) avoid = (l - r) * 0.12;
    let err = angleDiff(v.heading, des) + avoid;
    if (v.reverseT > 0) {
      v.reverseT -= dt;
      v.throttle = 0; v.brake = 1; v.steer = damp(v.steer, -clamp(err, -1, 1), 6, dt);
      return;
    }
    v.steer = damp(v.steer, clamp(err * 1.8, -1, 1), 8, dt);
    const spd = v.speed;
    const maxS = (v.faction === 'cop' ? 27 + this.wanted * 1.6 : 25) * (flee ? 0.9 : 1);
    let vt = maxS * (1 - Math.min(0.65, Math.abs(err) * 0.55));
    if (direct && d < 20 && !flee) vt = Math.max(vt, (p.vehicle ? Math.abs(p.vehicle.speed) : 4) + 6);
    if (direct && d < 7 && !p.vehicle) vt = 3;
    if (c < 5) vt = Math.min(vt, 8);
    if (Math.abs(spd) < 0.6 && vt > 3) v.stuckT += dt; else v.stuckT = Math.max(0, v.stuckT - dt);
    if (v.stuckT > 1.6) { v.stuckT = 0; v.reverseT = 1.1; }
    const diff = vt - spd;
    v.throttle = diff > 0.3 ? clamp(diff * 0.5, 0, 1) : 0;
    v.brake = diff < -1 ? clamp(-diff * 0.25, 0, 1) : 0;
    v.handbrake = 0;
    v.lightsOn = true;
    void fx; void fz;
    // police on-foot dismount
    if (((v.faction === 'cop' && this.wanted > 0) || (v.faction === 'gang' && v.gunner === false)) && v.driver && !flee && !p.vehicle && d < 30 && Math.abs(spd) < 10 && !this.playerDead) {
      const dr = v.driver;
      this.unseat(dr);
      dr.state = 'combat'; dr.alert = true;
      const pass = [...v.passengers];
      for (const q of pass) { this.unseat(q); q.state = 'combat'; q.alert = true; }
      v.ai = 'parked';
    }
    // gang cars: stop when near on-foot player to let passengers out
  }

  /* ------------------------------------------------------------ actors */
  updateActors(dt: number) {
    const f = this.focus();
    const p = this.player;
    for (const a of [...this.actors]) {
      const dist = Math.hypot(a.x - f.x, a.z - f.z);
      a.group.visible = dist < 190;
      if (a.dead) {
        a.deadT += dt;
        a.anim.pose = 'dead';
        a.anim.deadT = a.deadT;
        animate(a.rig, a.anim, dt);
        if (!a.vehicle) {
          // slide from impact
          a.x += a.vx * dt; a.z += a.vz * dt;
          a.vx *= Math.exp(-5 * dt); a.vz *= Math.exp(-5 * dt);
          a.group.position.set(a.x, a.y, a.z);
        }
        if (a.deadT > 40 && !a.tag && !this.missionActors.includes(a)) {
          if (!this.inView(a.x, a.z) || a.deadT > 60) { this.disposeActor(a); }
        }
        continue;
      }
      if (a.vehicle) {
        // seated
        a.anim.pose = 'drive';
        animate(a.rig, a.anim, dt);
        a.x = a.vehicle.x; a.z = a.vehicle.z; a.y = a.vehicle.y;
        continue;
      }
      if (dist > 150 && a.faction === 'civ') continue;
      a.vx *= Math.exp(-3 * dt) > 0.5 ? 1 : 1;
      if (a.faction === 'civ') this.updatePed(a, dt);
      else if (a.faction === 'gang' || a.faction === 'cop') this.updateEnemy(a, dt, p);
      else this.updateAllyIdle(a, dt);
      a.group.position.set(a.x, a.y, a.z);
      a.group.rotation.y = a.heading;
    }
  }
  updateAllyIdle(a: Actor, dt: number) {
    a.anim.pose = 'idle';
    a.anim.speed = 0;
    animate(a.rig, a.anim, dt);
    a.y = damp(a.y, this.world.groundY(a.x, a.z), 10, dt);
  }
  updatePed(a: Actor, dt: number) {
    const w = this.world;
    if (a.static) { a.anim.pose = 'idle'; a.anim.speed = 0; animate(a.rig, a.anim, dt); return; }
    if (a.flee > 0) {
      a.flee -= dt;
      // run away from player / threats along the ring
      const away = (a.x - this.player.x) * Math.cos(0) + 0;
      void away;
      const pu0 = w.ringPoint(a.ringBi, a.ringBj, a.ringU), pu1 = w.ringPoint(a.ringBi, a.ringBj, a.ringU + 3);
      const dirNow = ((pu1.x - pu0.x) * (a.x - this.player.x) + (pu1.z - pu0.z) * (a.z - this.player.z)) >= 0 ? 1 : -1;
      a.ringDir = dirNow;
      const sp = 5.4;
      a.ringU += a.ringDir * sp * dt;
      const np = w.ringPoint(a.ringBi, a.ringBj, a.ringU);
      a.heading = dampAngle(a.heading, Math.atan2(np.x - a.x, np.z - a.z), 12, dt);
      a.x = np.x; a.z = np.z;
      a.anim.pose = 'panic'; a.anim.speed = sp;
    } else if (a.pause > 0) {
      a.pause -= dt;
      a.anim.pose = 'idle'; a.anim.speed = 0;
    } else {
      // might walk off-ring after being pushed: snap back
      const sp = a.speedBase;
      a.ringU += a.ringDir * sp * dt;
      const np = w.ringPoint(a.ringBi, a.ringBj, a.ringU);
      const mx = np.x - a.x, mz = np.z - a.z;
      const d = Math.hypot(mx, mz);
      if (d > 0.001) {
        const step = Math.min(d, sp * 1.3 * dt);
        a.x += (mx / d) * step; a.z += (mz / d) * step;
        a.heading = dampAngle(a.heading, Math.atan2(mx, mz), 8, dt);
      }
      a.anim.pose = 'walk'; a.anim.speed = sp;
      if (Math.random() < dt * 0.04) a.pause = rand(2, 6);
    }
    a.y = damp(a.y, w.groundY(a.x, a.z), 10, dt);
    animate(a.rig, a.anim, dt);
    a.stepT += dt;
  }

  updateEnemy(a: Actor, dt: number, p: Actor) {
    const w = WEAPONS[a.weapon];
    a.fireCd -= dt;
    a.aimT += dt;
    const hostile = a.faction === 'gang' || (a.faction === 'cop' && (this.wanted > 0 || a.alert));
    const live = !this.playerDead && hostile && !a.passive && !this.dlg;
    const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
    const dx = px - a.x, dz = pz - a.z, d = Math.hypot(dx, dz) || 0.001;
    a.losT -= dt;
    if (a.losT <= 0) { a.losT = 0.25 + Math.random() * 0.1; a.los = d < 70 && this.world.los(a.x, a.z, px, pz, 1.4); }
    if (a.meleeT > 0) {
      a.meleeT += dt / 0.7;
      if (!a.meleeHit && a.meleeT > 0.4) {
        a.meleeHit = true;
        if (d < w.range + 0.6 && !this.playerDead) { this.damagePlayer(w.dmg * 0.45, a, 'melee'); audio.punch(); }
      }
      if (a.meleeT >= 1) a.meleeT = 0;
    }
    let moving = 0;
    if (a.static || !live) {
      a.anim.pose = a.meleeT > 0 ? 'melee' : 'idle';
    } else if (a.state === 'idle') {
      if ((a.alert || (a.los && d < 34)) ) { a.state = 'combat'; a.react = rand(0.25, 0.8); }
      a.anim.pose = 'idle';
      if (a.alert && !a.los) a.state = 'combat';
    }
    if (live && a.state === 'combat') {
      a.react -= dt;
      const melee = w.melee;
      const want = melee ? 1.4 : a.weapon === 'shotgun' ? 8 : a.weapon === 'smg' ? 12 : 15;
      const face = Math.atan2(dx, dz);
      a.heading = dampAngle(a.heading, face, 10, dt);
      let mvx = 0, mvz = 0, sp = 0;
      if (!a.los || d > want + 5 || melee) {
        if (d > want) { mvx = dx / d; mvz = dz / d; sp = a.speedBase + 0.5; }
      } else if (d < want - 5) { mvx = -dx / d; mvz = -dz / d; sp = 1.8; }
      else {
        a.strafeT -= dt;
        if (a.strafeT <= 0) { a.strafeT = rand(1, 2.5); a.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        mvx = (dz / d) * a.strafeDir; mvz = (-dx / d) * a.strafeDir; sp = 1.7;
      }
      if (a.react > 0) sp = 0;
      if (sp > 0 && a.meleeT <= 0) {
        this.moveActor(a, mvx * sp * dt, mvz * sp * dt, 0.4);
        moving = sp;
      }
      // attack
      if (a.react <= 0 && a.fireCd <= 0 && a.los) {
        if (melee) {
          if (d < w.range + 0.5 && a.meleeT <= 0) { a.meleeT = 0.001; a.meleeHit = false; a.fireCd = w.rate + 0.5; audio.swing(); }
        } else if (d < w.range) {
          this.enemyShoot(a, w, px, pz, d);
        }
      }
      a.anim.pose = a.meleeT > 0 ? 'melee' : !melee && a.los && a.aimT < 1.5 ? 'aim' : moving > 0.3 ? 'walk' : 'idle';
      if (!melee && a.los && a.react <= 0 && d < w.range) a.anim.pose = moving > 3 ? 'walk' : 'aim';
      a.anim.aimPitch = Math.atan2(1.0 - 1.4, d) * -1 * 0.5;
    }
    a.anim.speed = moving;
    a.anim.melee = a.meleeT;
    if (a.weapon === 'bat' || a.weapon === 'fists') a.anim.armed = a.weapon === 'bat';
    a.y = damp(a.y, this.world.groundY(a.x, a.z), 10, dt);
    animate(a.rig, a.anim, dt);
  }
  enemyShoot(a: Actor, w: typeof WEAPONS.fists, px: number, pz: number, d: number) {
    a.aimT = 0;
    a.anim.recoil = w.recoil;
    const burstSize = a.weapon === 'smg' ? randInt(3, 6) : 1;
    a.burst += 1;
    if (a.burst >= burstSize) { a.burst = 0; a.fireCd = w.rate * (a.weapon === 'smg' ? 1 : 1) + rand(0.5, 1.6) * (1.2 - a.skill); }
    else a.fireCd = w.rate + 0.03;
    const mz = muzzleOf(a.rig.weapons[a.weapon]);
    const o = new THREE.Vector3();
    a.group.updateMatrixWorld(true);
    if (mz) mz.getWorldPosition(o); else o.set(a.x, a.y + 1.4, a.z);
    const p = this.player;
    const moving = Math.hypot(p.vx, p.vz) > 1.2 || (p.vehicle && Math.abs(p.vehicle.speed) > 5);
    const chance = clamp(0.62 - d * 0.014 + a.skill * 0.25 - (moving ? 0.15 : 0), 0.08, 0.85);
    const tgt = new THREE.Vector3(px, (p.vehicle ? p.vehicle.y + 1.2 : p.y + 1.1), pz);
    const hit = Math.random() < chance && this.world.los(o.x, o.z, px, pz, 1.2);
    if (!hit) { tgt.x += rand(-1.6, 1.6); tgt.y += rand(-0.6, 0.8); tgt.z += rand(-1.6, 1.6); }
    // world blocking
    const dir = tgt.clone().sub(o).normalize();
    const wh = this.world.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, o.distanceTo(tgt));
    const end = wh ? o.clone().addScaledVector(dir, wh.t) : tgt.clone().addScaledVector(dir, hit ? 0 : 6);
    this.tracers.add(o, end);
    this.muzzleFlash(o);
    const f = this.focus();
    audio.gun(w.sound === 'revolver' ? 'pistol' : w.sound, clamp(1.1 - Math.hypot(a.x - f.x, a.z - f.z) / 70, 0.1, 1));
    if (hit && !wh) {
      let dmg = (a.weapon === 'shotgun' ? 22 - d * 0.9 : a.weapon === 'smg' ? 5 : a.boss ? 12 : 9) * a.dmgScale;
      dmg = Math.max(dmg, 3);
      if (p.vehicle) { this.damageVehicle(p.vehicle, dmg * 1.2, a); dmg *= 0.5; }
      this.damagePlayer(dmg, a, 'bullet');
    }
    this.alertNear(a.x, a.z, 40, 0);
    if (wh && wh.t < o.distanceTo(tgt) - 0.5) {
      const n = wh;
      for (let i = 0; i < 4; i++) this.fire.emit(end.x, end.y, end.z, n.nx * 2 + rand(-2, 2), n.ny * 2 + rand(0, 2), n.nz * 2 + rand(-2, 2), 0.25, 0.2, 0.04, 0xffe0a0, 1, 2, 10);
    }
  }

  /* ------------------------------------------------------------- police */
  updatePolice(dt: number) {
    this.wanted = Math.ceil(this.heat - 0.001);
    const p = this.player;
    if (this.mode === 'menu') return;
    const f = { x: p.x, z: p.z };
    // seen?
    let seen = false;
    for (const a of this.actors) {
      if (a.faction !== 'cop' || a.dead) continue;
      if (Math.hypot(a.x - f.x, a.z - f.z) < 55 && this.world.los(a.x, a.z, f.x, f.z, 1.5)) { seen = true; break; }
    }
    for (const v of this.vehicles) {
      if (v.faction !== 'cop' || v.exploded) continue;
      if (Math.hypot(v.x - f.x, v.z - f.z) < 50 && this.world.los(v.x, v.z, f.x, f.z, 1.2)) { seen = true; break; }
    }
    if (this.wanted > 0) {
      if (seen) this.unseenT = 0; else this.unseenT += dt;
      if (this.unseenT > 9) this.heat = Math.max(0, this.heat - dt * 0.16);
      if (this.copAlert > 0) this.copAlert -= dt;
    } else this.unseenT = 0;
    // spawn
    this.copTimer -= dt;
    const target = this.wanted === 0 ? 0 : Math.min(1 + this.wanted, 5);
    const copCars = this.vehicles.filter((v) => v.faction === 'cop' && !v.exploded && v.tag !== 'ambient').length;
    if (this.copTimer <= 0 && copCars < target && this.wanted > 0 && !this.dlg) {
      this.copTimer = rand(2.5, 4.5);
      this.spawnCopCar();
    }
    // stand down
    if (this.wanted === 0) {
      for (const v of this.vehicles) {
        if (v.faction === 'cop' && (v.ai === 'chase' || v.ai === 'flee')) {
          v.ai = 'traffic';
          const [i, j] = this.world.nearestNode(v.x, v.z);
          const nb = this.world.neighbors(i, j);
          const [ni, nj] = nb[0];
          v.from = [i, j]; v.to = [ni, nj]; v.next = this.chooseNext(v.to, v.from);
          v.laneOff = 3.4;
        }
      }
      for (const a of [...this.actors]) {
        if (a.faction === 'cop' && !a.vehicle && !a.dead && a.state === 'combat' && !a.tag) { a.state = 'idle'; a.alert = false; }
        if (a.faction === 'cop' && !a.dead && !a.tag && !a.vehicle && Math.hypot(a.x - f.x, a.z - f.z) > 60 && !this.inView(a.x, a.z)) this.disposeActor(a);
      }
    } else {
      for (const v of this.vehicles) {
        if (v.faction === 'cop' && v.ai === 'traffic' && v.driver) { v.ai = 'chase'; v.path = []; }
      }
    }
    // siren sound
    let near = 999;
    for (const v of this.vehicles) if (v.faction === 'cop' && (v.ai === 'chase') && !v.exploded) near = Math.min(near, Math.hypot(v.x - f.x, v.z - f.z));
    audio.setSiren(near < 160 ? clamp(1 - near / 160, 0, 1) : 0);
  }
  spawnCopCar() {
    const f = this.focus();
    for (let tries = 0; tries < 12; tries++) {
      const ni = clamp(Math.round(f.x / PITCH + GRID / 2) + randInt(-3, 3), 0, GRID);
      const nj = clamp(Math.round(f.z / PITCH + GRID / 2) + randInt(-3, 3), 0, GRID);
      const np = this.world.nodePos(ni, nj);
      const d = Math.hypot(np.x - f.x, np.z - f.z);
      if (d < 90 || d > 200 || this.inView(np.x, np.z)) continue;
      const nb = pick(this.world.neighbors(ni, nj));
      const nq = this.world.nodePos(nb[0], nb[1]);
      const ang = Math.atan2(nq.x - np.x, nq.z - np.z);
      const v = this.spawnVehicle('police', np.x, np.z, ang, { ai: 'chase', faction: 'cop', driver: 'cop' });
      v.vx = Math.sin(ang) * 8; v.vz = Math.cos(ang) * 8;
      v.lightsOn = true;
      if (this.wanted >= 3 && v.driver) {
        const c2 = this.makeActor('cop', np.x, np.z);
        this.giveNpcWeapon(c2, this.wanted >= 4 ? 'smg' : 'revolver');
        this.seat(c2, v, 1);
      }
      return v;
    }
    return null;
  }

  /* -------------------------------------------------------------- camera */
  updateCamera(dt: number, rawDt: number) {
    const p = this.player;
    const cam = this.camera;
    const v = p.vehicle;
    void rawDt;
    if (this.dlg) {
      const fc = this.dlg.focus();
      this.dlg.ang += dt * 0.08;
      const r = 5.2;
      const tx = fc.x + Math.cos(this.dlg.ang) * r, tz = fc.z + Math.sin(this.dlg.ang) * r;
      cam.position.set(damp(cam.position.x, tx, 2, dt), fc.y + 1.5 + Math.sin(this.dlg.ang * 2) * 0.15, damp(cam.position.z, tz, 2, dt));
      cam.lookAt(fc.x, fc.y + 1.5, fc.z);
      this.fov = damp(this.fov, 42, 3, dt);
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
      this.camToPivot = 5;
      return;
    }
    let dist = this.camDist, shoulder = 0, pivotY = 1.55;
    const aiming = p.aiming && !v;
    if (v) {
      const sp = Math.abs(v.speed);
      dist = 7.8 + sp * 0.07 + (this.keys.has('KeyC') ? 0 : 0);
      pivotY = 1.9;
      // auto-follow behind car
      if (this.lookT > 1.4 && sp > 2.5) {
        const target = v.speed >= 0 ? v.heading : v.heading + Math.PI;
        this.yaw = dampAngle(this.yaw, target, 1.8 + sp * 0.04, dt);
        this.pitch = damp(this.pitch, 0.14, 2, dt);
      }
      if (this.keys.has('KeyC')) this.yaw = dampAngle(this.yaw, v.heading + Math.PI, 8, dt);
    } else if (aiming) { dist = 2.3; shoulder = 0.7; pivotY = 1.6; }
    else { dist = 4.4; shoulder = 0.3; }
    this.camDist = damp(this.camDist, dist, 7, dt);
    this.camShoulder = damp(this.camShoulder, shoulder, 8, dt);
    const px = v ? v.x : p.x, pz = v ? v.z : p.z, py = (v ? v.y : p.y) + pivotY;
    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    const dx = Math.sin(this.yaw) * cp, dy = sp2, dz = Math.cos(this.yaw) * cp;
    const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
    const pivot = new THREE.Vector3(px + rx * this.camShoulder, py, pz + rz * this.camShoulder);
    let d = this.camDist;
    const hit = this.world.raycast(pivot.x, pivot.y, pivot.z, -dx, -dy, -dz, d + 0.3);
    if (hit) d = Math.max(0.6, hit.t - 0.3);
    // ground clamp
    let cy = pivot.y - dy * d;
    if (cy < 0.35) { d = Math.max(0.6, (pivot.y - 0.35) / Math.max(-dy, 0.001) * (dy < 0 ? 0 : 1) || d); cy = Math.max(cy, 0.35); }
    this.camToPivot = d;
    const sh = this.shake;
    const target = new THREE.Vector3(pivot.x - dx * d, Math.max(0.4, pivot.y - dy * d), pivot.z - dz * d);
    cam.position.copy(target);
    cam.position.x += (Math.random() - 0.5) * sh * 0.25;
    cam.position.y += (Math.random() - 0.5) * sh * 0.25;
    cam.lookAt(cam.position.x + dx * 10 + (Math.random() - 0.5) * sh * 0.3, cam.position.y + dy * 10, cam.position.z + dz * 10);
    const baseFov = getHud().fov;
    const tf = baseFov + (v ? Math.min(16, Math.abs(v.speed) * 0.35) : 0) - (aiming ? 12 : 0);
    this.fov = damp(this.fov, tf, 6, dt);
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
    // hide player model when camera is very close
    if (!v) p.group.visible = d > 0.9;
  }

  /* ---------------------------------------------------------- interacts */
  addInteract(i: Omit<Interact, 'held'>) {
    this.interacts = this.interacts.filter((x) => x.id !== i.id);
    this.interacts.push({ ...i, held: 0 });
  }
  removeInteract(id: string) { this.interacts = this.interacts.filter((x) => x.id !== id); }
  updateInteracts(dt: number) {
    const p = this.player;
    let prompt = '';
    let hold = 0;
    if (this.playerDead || this.cinematic) { setHud({ prompt: '', holdProgress: 0 }); return; }
    // permanent: shop + garage
    const sh = this.world.spots.shop;
    const near = (x: number, z: number, r: number) => Math.hypot(p.x - x, p.z - z) < r;
    let active: Interact | null = null;
    for (const it of this.interacts) {
      if (it.enabled && !it.enabled()) continue;
      if (near(it.x, it.z, it.r)) { active = it; break; }
    }
    if (!active && sh && !p.vehicle && near(sh.x, sh.z, 3.5) && this.mode !== 'menu') {
      prompt = `[E] ${t('shop')}`;
      if (this.key('KeyE')) {
        if (this.money >= 60) { this.money -= 60; p.hp = p.maxHp; for (const w of this.owned) { const d = WEAPONS[w]; if (d.mag) p.reserve[w] = Math.max(p.reserve[w] ?? 0, d.reserve); } notify(t('shopDone'), 'good'); audio.cash(); }
        else notify(t('shopNoMoney'), 'bad');
      }
    }
    const gd = this.world.spots.garageDoor;
    if (!active && !prompt && gd && p.vehicle && near(gd.x, gd.z, 9) && this.wanted > 0 && Math.abs(p.vehicle.speed) < 4) {
      prompt = `[E] ${t('garagePrompt')}`;
      if (this.key('KeyE')) { this.setWanted(0); notify(t('garageDone'), 'good'); }
    }
    if (active) {
      prompt = `[E] ${tl(active.text)}`;
      if (active.hold > 0) {
        if (this.keys.has('KeyE')) { active.held += dt; if (active.held >= active.hold) { const cb = active.cb; this.removeInteract(active.id); cb(); } }
        else active.held = Math.max(0, active.held - dt * 2);
        hold = active.held / active.hold;
      } else if (this.key('KeyE')) { const cb = active.cb; this.removeInteract(active.id); cb(); }
    }
    if (!prompt && !p.vehicle) {
      for (const v of this.vehicles) {
        if (v.exploded) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) < 4.2) { prompt = `[F] ${v.driver && !v.driver.isPlayer ? t('carjack') : t('enterCar')}`; break; }
      }
    } else if (!prompt && p.vehicle && Math.abs(p.vehicle.speed) < 14) prompt = `[F] ${t('exitCar')}`;
    setHud({ prompt, holdProgress: hold });
  }

  /* ---------------------------------------------------------- hud/maps */
  syncHud() {
    const p = this.player;
    const w = WEAPONS[p.weapon];
    const v = p.vehicle;
    setHud({
      health: Math.max(0, Math.round(p.hp)), maxHealth: p.maxHp,
      ammo: w.mag ? p.mag[w.id] ?? 0 : -1, reserve: w.mag ? p.reserve[w.id] ?? 0 : 0,
      weapon: p.weapon, weaponName: t(p.weapon), owned: [...this.owned].join(','), reloading: p.reloadT > 0,
      money: this.money, wanted: this.wanted, searching: this.wanted > 0 && this.unseenT > 2,
      inVehicle: !!v, speed: v ? Math.round(Math.abs(v.speed) * 3.6) : 0, carHp: v ? clamp(v.hp / v.maxHp, 0, 1) : 1,
      radio: this.radioOn,
      objective: this.mode === 'free' ? t('freeRoamObj') : tl(this.objective),
      missionTitle: this.currentMission && this.mode === 'story' ? tl(this.currentMission.title) : '',
      freeRide: this.mode === 'free',
      timer: this.missionTimer, hitMarker: this.hitMarker, damageFlash: this.damageFlash, aiming: p.aiming && !v,
      raining: this.rain > 0.3, cinematic: this.cinematic || !!this.dlg,
      bossHp: this.bossRef && !this.bossRef.dead ? this.bossRef.hp / this.bossRef.maxHp : -1,
      bossName: this.bossRef ? tl(this.bossRef.name as L10n) : '',
    });
  }
  drawMaps() {
    const ctx = this.minimap?.getContext('2d');
    if (ctx && this.minimap) this.drawMap(ctx, this.minimap.width, this.minimap.height, 1.5, true);
    if (getHud().mapOpen && this.bigmap) {
      const c2 = this.bigmap.getContext('2d');
      if (c2) this.drawMap(c2, this.bigmap.width, this.bigmap.height, Math.min(this.bigmap.width / 640, this.bigmap.height / 790) * 0.98, false);
    }
  }
  drawMap(ctx: CanvasRenderingContext2D, W: number, H: number, scale: number, rotate: boolean) {
    const mc = this.world.mapCanvas;
    if (!mc) return;
    const p = this.player;
    const org = this.world.mapOrigin;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b1319';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    const cx = rotate ? p.x : 0, cz = rotate ? p.z : 40 + 20;
    if (rotate) ctx.rotate(this.yaw + Math.PI);
    ctx.scale(scale, scale);
    ctx.translate(-(cx - org.x0), -(cz - org.z0));
    ctx.drawImage(mc, 0, 0);
    const X = (x: number) => x - org.x0, Z = (z: number) => z - org.z0;
    const r = 1 / scale;
    // landmarks
    if (!rotate) {
      ctx.font = `${12 * r}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8cf84';
      const names: Record<string, L10n> = { restaurant: { ar: 'مطعم فينتشنزو', en: "Vincenzo's" }, pawn: { ar: 'متجر طوني', en: "Tony's Pawn" }, bar: { ar: 'بار النرد', en: 'Lucky Dice' }, police: { ar: 'الشرطة', en: 'Police' }, garage: { ar: 'ورشة جينو', en: "Gino's Garage" }, bank: { ar: 'البنك', en: 'Bank' }, hotel: { ar: 'فندق كرين', en: 'Crane Hotel' } };
      for (const k in names) { const lm = this.world.landmarks[k]; if (lm) ctx.fillText(tl(names[k]), X(lm.x), Z(lm.z) + (k === 'bank' || k === 'garage' || k === 'hotel' ? 10 : -10) * r); }
    }
    // traffic dots in minimap? cop cars and mission things
    for (const v of this.vehicles) {
      if (v.exploded) continue;
      if (rotate && Math.hypot(v.x - p.x, v.z - p.z) > 90) continue;
      if (v === this.playerVehicle) continue;
      if (v.faction === 'cop') ctx.fillStyle = '#4a7bff'; else if (v.tag) ctx.fillStyle = '#ffd060'; else continue;
      ctx.fillRect(X(v.x) - 2 * r, Z(v.z) - 2 * r, 4 * r, 4 * r);
    }
    for (const a of this.actors) {
      if (a.dead || a.vehicle) continue;
      if (a.faction === 'gang' || a.faction === 'cop') {
        if (Math.hypot(a.x - p.x, a.z - p.z) > (rotate ? 80 : 999)) continue;
        ctx.fillStyle = a.faction === 'cop' ? '#4a7bff' : a.boss ? '#ff2020' : '#e04040';
        ctx.beginPath(); ctx.arc(X(a.x), Z(a.z), (a.boss ? 4 : 2.6) * r, 0, 6.3); ctx.fill();
      }
    }
    // marker
    if (this.marker) {
      let mx = this.marker.x, mz = this.marker.z;
      if (rotate) {
        const dx = mx - p.x, dz = mz - p.z, d = Math.hypot(dx, dz);
        const lim = (Math.min(W, H) / 2 - 12) / scale;
        if (d > lim) { mx = p.x + (dx / d) * lim; mz = p.z + (dz / d) * lim; }
      }
      ctx.fillStyle = this.marker.color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5 * r;
      ctx.save();
      ctx.translate(X(mx), Z(mz));
      if (rotate) ctx.rotate(-(this.yaw + Math.PI));
      ctx.beginPath();
      ctx.moveTo(0, -8 * r); ctx.lineTo(6 * r, 0); ctx.lineTo(0, 8 * r); ctx.lineTo(-6 * r, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // player arrow
    ctx.save();
    ctx.translate(X(p.x), Z(p.z));
    ctx.rotate(rotate ? -(this.yaw + Math.PI) + (this.yaw + Math.PI) * 0 : 0);
    const h = p.vehicle ? p.vehicle.heading : p.heading;
    ctx.rotate(rotate ? (h - this.yaw) * -1 + Math.PI * 0 : -h + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.4 * r;
    ctx.beginPath();
    ctx.moveTo(0, -8 * r); ctx.lineTo(5.5 * r, 6 * r); ctx.lineTo(0, 3 * r); ctx.lineTo(-5.5 * r, 6 * r); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }
  updateMarker(dt: number) {
    const m = this.marker;
    this.markerMesh.visible = !!m && this.mode !== 'menu' && !this.cinematic;
    if (!m) return;
    this.markerMesh.position.set(m.x, this.world.groundY(m.x, m.z), m.z);
    const ring = this.markerMesh.userData.ring as THREE.Mesh, beam = this.markerMesh.userData.beam as THREE.Mesh;
    (ring.material as THREE.MeshBasicMaterial).color.set(m.color);
    (beam.material as THREE.MeshBasicMaterial).color.set(m.color);
    ring.scale.setScalar(1 + Math.sin(this.time * 4) * 0.08);
    void dt;
  }

  updateCombatFx(dt: number) { void dt; }

  /* ----------------------------------------------------------- audio */
  updateAudio(dt: number) {
    void dt;
    const p = this.player;
    const v = p.vehicle;
    audio.setVolumes(getHud().volume, getHud().music);
    if (v && !this.playerDead) audio.setEngine(true, v.speed, v.throttle, v.maxSpeed);
    else audio.setEngine(false, 0, 0, 30);
    const combat = this.actors.some((a) => a.faction === 'gang' && !a.dead && a.state === 'combat' && Math.hypot(a.x - p.x, a.z - p.z) < 45);
    const mode = this.wanted > 0 || combat ? 'tension' : v && !this.radioOn ? 'off' : 'jazz';
    audio.setMode(this.dlg ? 'jazz' : mode);
    audio.setMuffled(!v);
    audio.update();
    const city = clamp(1 - Math.hypot(p.x, p.z) / 380, 0.2, 1);
    audio.setAmbience(this.rain, city * (v ? 0.4 : 1));
    this.lastWasInCar = !!v;
  }

  /* ------------------------------------------------------------ dialog */
  say(lines: { who: L10n | string; text: L10n | string }[], focus: () => { x: number; y: number; z: number }) {
    return new Promise<void>((resolve, reject) => {
      this.dlg = { lines, idx: 0, focus, resolve, reject, ang: Math.atan2(this.camera.position.z - focus().z, this.camera.position.x - focus().x) };
      this.cinematic = true;
      this.pushDialog();
    });
  }
  pushDialog() {
    const d = this.dlg;
    if (!d) { setHud({ dialog: null, cinematic: false }); return; }
    const l = d.lines[d.idx];
    setHud({ dialog: { speaker: tl(l.who as L10n), text: tl(l.text as L10n), idx: d.idx, total: d.lines.length }, cinematic: true });
  }
  updateDialog(dt: number) {
    void dt;
    this.mdx = this.mdy = 0;
    if (this.key('Space') || this.key('Enter') || this.key('MouseL') || this.key('KeyE')) this.advanceDialog();
    if (this.key('KeyX')) this.skipDialog();
  }
  advanceDialog() {
    const d = this.dlg;
    if (!d) return;
    audio.click();
    d.idx++;
    if (d.idx >= d.lines.length) this.endDialog();
    else this.pushDialog();
  }
  skipDialog() { if (this.dlg) this.endDialog(); }
  endDialog() {
    const d = this.dlg;
    this.dlg = null;
    this.cinematic = false;
    setHud({ dialog: null, cinematic: false });
    d?.resolve();
  }

  /* ----------------------------------------------------------- mission */
  waitFor(check: () => boolean, fail?: () => L10n | string | null) {
    return new Promise<void>((resolve, reject) => { this.waiters.push({ check, fail, resolve, reject }); });
  }
  updateWaiters(dt: number) {
    void dt;
    for (const w of [...this.waiters]) {
      const f = w.fail?.();
      if (f) { this.waiters = this.waiters.filter((x) => x !== w); w.reject(new MissionFail(f)); continue; }
      if (w.check()) { this.waiters = this.waiters.filter((x) => x !== w); w.resolve(); }
    }
    if (this.mode === 'story' && this.missionActive && this.playerDead && getHud().screen === 'dead') {
      // handled by UI retry
    }
  }
  setObjective(o: L10n | string, marker?: { x: number; z: number; color?: string } | null) {
    this.objective = o;
    this.marker = marker ? { x: marker.x, z: marker.z, color: marker.color ?? '#ffd060' } : null;
    setHud({ objective: tl(o) });
  }
  banner(title: string, sub: string, kind: 'pass' | 'fail' | 'chapter', ms = 3800) {
    setHud({ banner: { title, sub, kind } });
    setTimeout(() => { if (getHud().banner?.title === title) setHud({ banner: null }); }, ms);
  }

  async goTo(obj: L10n | string, pos: Vec2, o: { r?: number; vehicle?: Vehicle | 'any' | 'foot'; fail?: () => L10n | string | null; color?: string } = {}) {
    this.setObjective(obj, { x: pos.x, z: pos.z, color: o.color });
    const r = o.r ?? 4;
    await this.waitFor(() => {
      const p = this.player;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) > r) return false;
      if (o.vehicle === 'foot') return !p.vehicle;
      if (o.vehicle === 'any') return !!p.vehicle && Math.abs(p.vehicle.speed) < 12;
      if (o.vehicle) return p.vehicle === o.vehicle;
      return true;
    }, o.fail);
    this.marker = null;
  }
  async enterVehicle(obj: L10n | string, v: Vehicle, fail?: () => L10n | string | null) {
    this.setObjective(obj, null);
    this.marker = { x: v.x, z: v.z, color: '#ffd060' };
    const upd = () => { if (this.marker) { this.marker.x = v.x; this.marker.z = v.z; } };
    await this.waitFor(() => { upd(); return this.player.vehicle === v; }, fail);
    this.marker = null;
  }
  async killAll(obj: L10n | string, list: () => Actor[], fail?: () => L10n | string | null) {
    this.setObjective(obj, null);
    await this.waitFor(() => {
      const alive = list().filter((a) => !a.dead);
      if (alive.length) {
        let best = alive[0], bd = 1e9;
        for (const a of alive) { const d = Math.hypot(a.x - this.player.x, a.z - this.player.z); if (d < bd) { bd = d; best = a; } }
        this.marker = { x: best.x, z: best.z, color: '#ff4a3a' };
        return false;
      }
      return true;
    }, fail);
    this.marker = null;
  }
  async escapeWanted(obj: L10n | string, fail?: () => L10n | string | null) {
    this.setObjective(obj, null);
    await this.waitFor(() => this.wanted === 0, fail);
  }
  async hold(obj: L10n | string, text: L10n | string, pos: Vec2, seconds: number, fail?: () => L10n | string | null) {
    this.setObjective(obj, pos);
    let done = false;
    this.addInteract({ id: 'hold', x: pos.x, z: pos.z, r: 3.5, text, hold: seconds, cb: () => { done = true; }, enabled: () => !this.player.vehicle });
    await this.waitFor(() => done, fail);
    this.marker = null;
  }
  sleep(sec: number) {
    let t0 = 0;
    return this.waitFor(() => { t0 += 1 / 60; return t0 >= sec; });
  }
  clearMissionStuff() {
    for (const w of this.waiters) w.reject(new Abort());
    this.waiters = [];
    this.runToken++;
    if (this.dlg) { const d = this.dlg; this.dlg = null; d.reject(new Abort()); }
    this.cinematic = false;
    this.bossRef = null;
    for (const a of [...this.missionActors]) this.disposeActor(a);
    this.missionActors = [];
    for (const v of [...this.vehicles]) if (v.tag && v.tag !== 'ambient') this.removeVehicle(v);
    for (const pr of this.props) { this.scene.remove(pr.mesh); }
    this.props = [];
    for (const k of this.pickups) this.scene.remove(k.mesh);
    this.pickups = [];
    this.interacts = [];
    this.marker = null;
    this.missionTimer = -1;
    setHud({ dialog: null, cinematic: false, banner: null });
  }
  teleport(x: number, z: number, heading?: number) {
    this.placePlayer(x, z, heading ?? Math.atan2(-x, -z));
    this.camera.position.set(x, 3, z);
  }

  startStory(idx: number, teleport: boolean) {
    this.beginPlay('story');
    this.missionIdx = idx;
    void this.runMission(idx, teleport);
  }
  startFree() {
    this.beginPlay('free');
    this.clearMissionStuff();
    this.currentMission = null;
    this.timeScale = 0.6;
    this.setTime(17.5);
    this.setRain(0);
    this.heat = 0;
    this.resetArms(['bat', 'revolver', 'shotgun', 'smg']);
    for (const w of ['revolver', 'shotgun', 'smg'] as WeaponId[]) this.player.reserve[w] = WEAPONS[w].reserve;
    this.money = 500;
    const gd = this.world.spots.garageDoor;
    this.teleport(gd.x, gd.z);
    this.respawnHealth();
    const gc = this.world.spots.garageCar;
    this.spawnVehicle('roadster', gc.x, gc.z, Math.PI, { ai: 'parked', color: 0x7a1f1f, tag: '' });
    this.spawnVehicle('sedan', gd.x + 7, gd.z - 3, Math.PI, { ai: 'parked', color: 0x1c1c1e });
    this.setObjective(t('freeRoamObj'), null);
    notify(t('progressSaved') === '' ? '' : tl({ ar: 'الأزرار T: تقديم الوقت — M: الخريطة', en: 'T: skip time — M: map' }));
  }
  beginPlay(mode: 'story' | 'free') {
    audio.init();
    this.mode = mode;
    this.player.group.visible = true;
    setHud({ screen: 'playing', mapOpen: false, banner: null });
    this.clearMissionStuff();
    this.respawnHealth();
    this.playerDead = false;
    this.player.dead = false;
    this.slow = 1;
    for (const v of [...this.vehicles]) if (v.faction === 'cop') this.removeVehicle(v);
    this.heat = 0;
    void this.canvas.requestPointerLock?.();
    this.last = performance.now();
    this.crowd(true);
  }
  respawnHealth() {
    const p = this.player;
    p.hp = p.maxHp = 100;
    p.dead = false;
    this.playerDead = false;
    p.anim.pose = 'idle';
    p.anim.deadT = 0;
    p.group.rotation.set(0, p.heading, 0);
    p.rig.root.rotation.x = 0;
    p.rig.root.position.y = 0;
    p.rig.mount.visible = true;
    this.damageFlash = 0;
  }

  async runMission(idx: number, teleport: boolean) {
    const def = MISSIONS[idx];
    if (!def) { this.finishStory(); return; }
    this.clearMissionStuff();
    this.currentMission = def;
    this.missionActive = true;
    this.timeScale = 0.25;
    this.playerDead = false;
    this.respawnHealth();
    if (teleport) {
      this.resetArms(def.arms);
      this.heat = 0;
      for (const v of [...this.vehicles]) if (v.faction === 'cop') this.removeVehicle(v);
      { const sa = def.startAt(this); this.teleport(sa.x, sa.z); }
      this.setTime(def.time);
      this.money = Math.max(this.money, def.money ?? 0);
    }
    for (const w of def.arms) if (!this.owned.has(w)) this.giveWeapon(w, 0, true);
    this.setRain(def.rain ?? 0);
    this.banner(`${t('chapter')} ${def.chapter}`, tl(def.title), 'chapter', 4200);
    saveSetting('ih_save', JSON.stringify({ m: idx, money: this.money }));
    const token = this.runToken;
    try {
      await def.run(this);
      if (token !== this.runToken) return;
      // passed
      this.missionActive = false;
      this.banner(t('missionPassed'), tl(def.title), 'pass', 4500);
      audio.stinger(true);
      this.setObjective('', null);
      saveSetting('ih_save', JSON.stringify({ m: idx + 1, money: this.money }));
      this.interacts = [];
      await new Promise((r) => setTimeout(r, 4600));
      if (token !== this.runToken || getHud().screen === 'menu') return;
      this.missionIdx = idx + 1;
      if (idx + 1 >= MISSIONS.length) this.finishStory();
      else void this.runMission(idx + 1, false);
    } catch (e) {
      if (e instanceof Abort || token !== this.runToken) return;
      if (e instanceof MissionFail) {
        this.missionActive = false;
        this.banner(t('missionFailed'), tl(e.reason), 'fail', 5000);
        setHud({ deathReason: tl(e.reason) });
        audio.stinger(false);
        setTimeout(() => {
          if (token === this.runToken) { setHud({ screen: 'dead' }); if (document.pointerLockElement) document.exitPointerLock(); }
        }, 1800);
        return;
      }
      console.error(e);
    }
  }
  retry() {
    if (this.mode === 'story') {
      setHud({ screen: 'playing' });
      this.playerDead = false;
      void this.runMission(this.missionIdx, true);
      void this.canvas.requestPointerLock?.();
    } else {
      // free ride respawn
      setHud({ screen: 'playing' });
      this.playerDead = false;
      this.respawnHealth();
      this.money = Math.floor(this.money * 0.9);
      this.heat = 0;
      const gd = this.world.spots.garageDoor;
      this.teleport(gd.x, gd.z, 0);
      void this.canvas.requestPointerLock?.();
    }
    this.last = performance.now();
  }
  finishStory() {
    this.currentMission = null;
    this.missionActive = false;
    setHud({ screen: 'end' });
    saveSetting('ih_save', JSON.stringify({ m: MISSIONS.length, money: this.money }));
    if (document.pointerLockElement) document.exitPointerLock();
  }
  continueAfterEnd() {
    setHud({ screen: 'playing' });
    this.mode = 'free';
    this.clearMissionStuff();
    this.currentMission = null;
    this.timeScale = 0.6;
    this.setObjective(t('freeRoamObj'), null);
    void this.canvas.requestPointerLock?.();
  }
  toMenu() {
    this.clearMissionStuff();
    this.currentMission = null;
    this.mode = 'menu';
    this.player.group.visible = false;
    for (const v of [...this.vehicles]) if (v.faction === 'cop') this.removeVehicle(v);
    this.heat = 0;
    this.playerDead = false;
    this.respawnHealth();
    if (this.player.vehicle) this.exitPlayer();
    this.setRain(0);
    this.timeScale = 0.4;
    this.setTime(17.4);
    audio.setEngine(false, 0, 0, 30);
    audio.setSiren(0);
    if (document.pointerLockElement) document.exitPointerLock();
    setHud({ screen: 'menu', hasSave: !!localStorage.getItem('ih_save'), dialog: null, cinematic: false, banner: null, mapOpen: false });
  }

  /** helpers for missions */
  spawnGang(n: number, center: Vec2, spread: number, o: { weapons?: WeaponId[]; kind?: 'gang' | 'thug'; alert?: boolean; tag?: string } = {}) {
    const out: Actor[] = [];
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 12; tries++) {
        const x = center.x + rand(-spread, spread), z = center.z + rand(-spread, spread);
        const pt = { x, z };
        if (this.world.resolveCircle(pt, 0.8)) continue;
        if (this.props.some((p) => Math.hypot(p.x - x, p.z - z) < 1.5)) continue;
        const a = this.spawnEnemy(o.kind ?? 'gang', x, z, { weapon: o.weapons ? pick(o.weapons) : undefined, alert: o.alert, tag: o.tag ?? 'm' });
        out.push(a);
        break;
      }
    }
    return out;
  }
  notice(l: L10n | string, kind: 'info' | 'good' | 'bad' | 'money' = 'info') { notify(tl(l), kind); }
  /** pick a road node away from `from` (defaults to the player) and return a spawn point heading toward it */
  roadSpawn(min: number, max: number, from?: Vec2) {
    const f = from ?? { x: this.player.x, z: this.player.z };
    const cands: { x: number; z: number; d: number }[] = [];
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
      const n = this.world.nodePos(i, j);
      const d = Math.hypot(n.x - f.x, n.z - f.z);
      if (d >= min && d <= max) cands.push({ x: n.x, z: n.z, d });
    }
    const c = cands.length ? pick(cands) : { x: this.world.nodePos(3, 3).x, z: this.world.nodePos(3, 3).z, d: 0 };
    return { x: c.x, z: c.z, heading: Math.atan2(f.x - c.x, f.z - c.z) };
  }
  playerNear(pos: Vec2, r: number) { return Math.hypot(this.player.x - pos.x, this.player.z - pos.z) < r; }
}
