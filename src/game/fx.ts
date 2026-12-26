import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './util';

/* ------------------------------------------------------------------ SKY */
export interface SkyState {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  day: number; // 0 night .. 1 day
  dusk: number; // warm tint factor
  night: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  envIntensity: number;
}

const c = (hex: number) => new THREE.Color(hex);
const PAL = {
  nightZ: c(0x03060f), nightH: c(0x0e1730),
  dayZ: c(0x3f78c8), dayH: c(0xb9d0e6),
  duskZ: c(0x2b3b6b), duskH: c(0xff8a4a),
};

export function computeSky(hours: number, rain: number, out: SkyState) {
  const ang = ((hours - 6) / 24) * Math.PI * 2; // sun rises at 6, peaks at 12
  const elev = Math.sin(ang);
  const az = Math.cos(ang);
  out.sunDir.set(az * 0.8, elev, 0.55).normalize();
  out.moonDir.set(-az * 0.8, -elev, -0.4).normalize();
  const day = smoothstep(-0.08, 0.3, elev);
  const night = 1 - smoothstep(-0.22, 0.02, elev);
  const dusk = Math.exp(-Math.pow(elev / 0.2, 2)) * (1 - rain * 0.6);
  out.day = day;
  out.night = night;
  out.dusk = dusk;
  const overcast = rain * 0.75;
  out.zenith.copy(PAL.nightZ).lerp(PAL.dayZ, day).lerp(PAL.duskZ, dusk * 0.7);
  out.horizon.copy(PAL.nightH).lerp(PAL.dayH, day).lerp(PAL.duskH, dusk * 0.85);
  const gray = new THREE.Color().setScalar((out.horizon.r + out.horizon.g + out.horizon.b) / 3 * 0.85);
  out.zenith.lerp(gray.clone().multiplyScalar(0.7), overcast);
  out.horizon.lerp(gray, overcast);
  out.fog.copy(out.horizon).multiplyScalar(0.85);
  // sun / moon light
  if (elev > -0.05) {
    out.sunColor.set(0xfff2dd).lerp(c(0xff9a55), dusk);
    out.sunIntensity = clamp(elev * 4, 0, 1) * 3.4 * (1 - overcast * 0.7);
  } else {
    out.sunColor.set(0x8fa8ff);
    out.sunIntensity = 1.1 * smoothstep(-0.05, -0.3, elev) + 0.3;
  }
  out.hemiSky.set(0x7aa2d8).lerp(c(0x3a5090), night).lerp(c(0xffb27a), dusk * 0.4);
  out.hemiGround.set(0x504436).lerp(c(0x10121a), night);
  out.hemiIntensity = (lerp(0.75, 1.0, day) + dusk * 0.25) * (1 - overcast * 0.15);
  out.envIntensity = lerp(0.5, 1.0, day) * (1 - overcast * 0.3) + dusk * 0.25;
  return out;
}
export function newSkyState(): SkyState {
  return {
    sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), day: 1, dusk: 0, night: 0,
    zenith: new THREE.Color(), horizon: new THREE.Color(), fog: new THREE.Color(),
    sunColor: new THREE.Color(), sunIntensity: 1, hemiSky: new THREE.Color(), hemiGround: new THREE.Color(),
    hemiIntensity: 0.5, envIntensity: 0.6,
  };
}

const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.9999; // always far
}`;
const skyFrag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uSunDir, uMoonDir, uSunColor;
uniform float uNight, uTime, uRain, uDusk;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float hash3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=.5; } return v; }
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  float t = pow(clamp(h, 0.0, 1.0), 0.45);
  vec3 col = mix(uHorizon, uZenith, t);
  // below horizon darken
  col = mix(col, uHorizon*0.5, smoothstep(0.0, -0.2, d.y));
  // sun glow
  float sd = max(dot(d, uSunDir), 0.0);
  vec3 glowCol = uSunColor;
  col += glowCol * (pow(sd, 6.0)*0.25 + pow(sd, 64.0)*0.5 + pow(sd, 1800.0)*30.0) * (1.0 - uNight) * (1.0 - uRain*0.8);
  col += glowCol * pow(sd, 3.0) * 0.18 * uDusk;
  // moon
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.75,0.82,1.0) * (smoothstep(0.9993, 0.9997, md)*1.6 + pow(md, 120.0)*0.18) * uNight * (1.0-uRain);
  // stars
  if (uNight > 0.05 && d.y > 0.0) {
    vec3 sp = d * 220.0;
    vec3 ip = floor(sp);
    float s = hash3(ip);
    float star = step(0.9965, s) * smoothstep(0.5, 0.0, length(fract(sp)-0.5));
    col += vec3(star) * uNight * (0.6 + 0.4*sin(uTime*2.0+s*50.0)) * (1.0-uRain) * 1.4;
  }
  // clouds
  if (d.y > 0.02) {
    vec2 cp = d.xz / (d.y + 0.25) * 1.6 + vec2(uTime*0.004, uTime*0.002);
    float cl = fbm(cp*1.4);
    float cover = mix(0.5, 0.2, uRain);
    cl = smoothstep(cover, cover+0.35, cl);
    vec3 cc = mix(vec3(1.0), uHorizon*1.2 + vec3(0.1), 0.35 + uDusk*0.5);
    cc = mix(cc, uHorizon*0.35, uNight*0.85);
    cc = mix(cc, vec3(0.35,0.38,0.42)*(1.0-uNight*0.8), uRain*0.8);
    cc *= 0.8 + 0.4*pow(sd, 3.0);
    col = mix(col, cc, cl * smoothstep(0.02, 0.2, d.y) * (0.65 + uRain*0.3));
  }
  gl_FragColor = vec4(toLin(max(col, 0.0)) , 1.0);
}`;
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() }, uMoonDir: { value: new THREE.Vector3() },
      uSunColor: { value: new THREE.Color() }, uNight: { value: 0 }, uTime: { value: 0 }, uRain: { value: 0 }, uDusk: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
export function applySkyUniforms(mesh: THREE.Mesh, s: SkyState, time: number, rain: number) {
  const u = (mesh.material as THREE.ShaderMaterial).uniforms;
  // shader works in display space: convert linear colours back approx
  u.uZenith.value.copy(s.zenith);
  u.uHorizon.value.copy(s.horizon);
  u.uSunDir.value.copy(s.sunDir);
  u.uMoonDir.value.copy(s.moonDir);
  u.uSunColor.value.copy(s.sunColor);
  u.uNight.value = s.night;
  u.uTime.value = time;
  u.uRain.value = rain;
  u.uDusk.value = s.dusk;
}

/* ------------------------------------------------------------ GRADING */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDamage: { value: 0 },
    uLow: { value: 0 },
    uGrain: { value: 0.05 },
    uVig: { value: 0.55 },
    uNight: { value: 0 },
    uSpeed: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
  precision highp float;
  uniform sampler2D tDiffuse; uniform float uTime,uDamage,uLow,uGrain,uVig,uNight,uSpeed; uniform vec2 uRes;
  varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))+uTime)*43758.5453); }
  void main(){
    vec2 uv = vUv;
    vec2 cc = uv - 0.5;
    float r2 = dot(cc,cc);
    // subtle chromatic aberration growing at edges / with speed
    float ab = (0.0012 + uSpeed*0.0025) * r2 * 4.0;
    vec3 col;
    col.r = texture2D(tDiffuse, uv + cc*ab).r;
    col.g = texture2D(tDiffuse, uv).g;
    col.b = texture2D(tDiffuse, uv - cc*ab).b;
    // radial speed blur (cheap)
    if (uSpeed > 0.05) {
      vec3 acc = col; float n=1.0;
      for (int i=1;i<5;i++){ float k = float(i)*0.012*uSpeed; acc += texture2D(tDiffuse, uv - cc*k).rgb; n+=1.0; }
      col = mix(col, acc/n, clamp(r2*3.0,0.0,1.0));
    }
    // film grade: warm highlights, teal shadows, mild contrast
    float l = dot(col, vec3(0.299,0.587,0.114));
    vec3 warm = vec3(1.06,1.0,0.9);
    vec3 cool = vec3(0.9,0.99,1.08);
    col *= mix(cool, warm, smoothstep(0.1,0.7,l));
    col = (col-0.5)*1.08+0.5;
    // desaturate a little (noir) + more when low health
    float sat = mix(0.88, 0.25, uLow);
    col = mix(vec3(l), col, sat);
    // vignette
    float vig = smoothstep(0.85, 0.2, length(cc*vec2(1.0,0.9)));
    col *= mix(1.0, vig, uVig + uLow*0.3);
    // damage flash
    col = mix(col, vec3(0.75,0.02,0.02), uDamage * smoothstep(0.1,0.7,length(cc)) * 0.75);
    col += vec3(0.35,0.0,0.0) * uDamage * 0.15;
    // grain
    float g = hash(uv*uRes) - 0.5;
    col += g * uGrain * (1.0 + uNight*0.5);
    gl_FragColor = vec4(col, 1.0);
  }`,
};

/* ------------------------------------------------------------ PARTICLES */
const pVert = /* glsl */ `
attribute float aSize; attribute vec4 aColor;
varying vec4 vColor;
uniform float uScale;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
}`;
const pFrag = /* glsl */ `
precision mediump float;
varying vec4 vColor;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  float a = smoothstep(0.5, 0.05, d) * vColor.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s0: number; s1: number; r: number; g: number; b: number; a: number; drag: number; grav: number; }

export class ParticleSystem {
  points: THREE.Points;
  geo = new THREE.BufferGeometry();
  pos: Float32Array; size: Float32Array; col: Float32Array;
  list: P[] = [];
  max: number;
  constructor(max: number, additive: boolean, scene: THREE.Scene) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: pVert, fragmentShader: pFrag, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 } },
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  setScale(h: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = h * 0.5; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, color: THREE.ColorRepresentation, alpha = 1, drag = 1, grav = 0) {
    if (this.list.length >= this.max) this.list.shift();
    const cc = new THREE.Color(color);
    this.list.push({ x, y, z, vx, vy, vz, life, max: life, s0, s1, r: cc.r, g: cc.g, b: cc.b, a: alpha, drag, grav });
  }
  update(dt: number) {
    const l = this.list;
    let n = 0;
    for (let i = 0; i < l.length; i++) {
      const p = l[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02 && p.grav > 0) { p.y = 0.02; p.vy *= -0.3; }
      const t = 1 - p.life / p.max;
      l[n++] = p;
      void t;
    }
    l.length = n;
    for (let i = 0; i < n; i++) {
      const p = l[i];
      const t = 1 - p.life / p.max;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.size[i] = lerp(p.s0, p.s1, t);
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.a * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
    }
    this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
  }
}

/* -------------------------------------------------------------- RAIN */
export class Rain {
  lines: THREE.LineSegments;
  pos: Float32Array;
  n = 1800;
  area = 40;
  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(this.n * 6);
    for (let i = 0; i < this.n; i++) this.reset(i, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab8cc, transparent: true, opacity: 0.35, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }
  reset(i: number, init = false) {
    const x = (Math.random() - 0.5) * this.area * 2, z = (Math.random() - 0.5) * this.area * 2;
    const y = init ? Math.random() * 30 : 25 + Math.random() * 5;
    const p = this.pos;
    p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z;
    p[i * 6 + 3] = x - 0.05; p[i * 6 + 4] = y + 0.9; p[i * 6 + 5] = z - 0.05;
  }
  update(dt: number, center: THREE.Vector3, amount: number) {
    this.lines.visible = amount > 0.02;
    if (!this.lines.visible) return;
    (this.lines.material as THREE.LineBasicMaterial).opacity = 0.35 * amount;
    this.lines.position.set(center.x, 0, center.z);
    const p = this.pos;
    const sp = 32 * dt;
    const active = Math.floor(this.n * amount);
    for (let i = 0; i < this.n; i++) {
      if (i >= active) { p[i * 6 + 1] = -100; p[i * 6 + 4] = -100; continue; }
      p[i * 6 + 1] -= sp; p[i * 6 + 4] -= sp;
      if (p[i * 6 + 1] < 0) this.reset(i);
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

/* ----------------------------------------------------------- TRACERS */
export class Tracers {
  meshes: { m: THREE.Mesh; life: number }[] = [];
  mat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  geo = new THREE.BoxGeometry(0.035, 0.035, 1);
  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.meshes.push({ m, life: 0 });
    }
  }
  add(a: THREE.Vector3, b: THREE.Vector3) {
    const t = this.meshes.find((x) => x.life <= 0) ?? this.meshes[0];
    const len = a.distanceTo(b);
    t.m.position.copy(a).lerp(b, 0.5);
    t.m.lookAt(b);
    t.m.scale.set(1, 1, Math.max(len, 0.1));
    t.m.visible = true;
    t.life = 0.07;
  }
  update(dt: number) {
    for (const t of this.meshes) {
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) t.m.visible = false;
      }
    }
  }
}
