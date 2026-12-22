import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SurfaceType } from './types';
import { TextureSet, boxGeo } from './textures';
import { Barrel, Collider, FireSource, MapZone, WorldData, buildWorld, isCircleBlocked } from './world';
import { MapId } from './content';
import { buildDetailedHumvee, buildDetailedSedan, buildPickupTechnical } from './vehicles';

export function buildMapWorld(scene: THREE.Scene, tex: TextureSet, mapId: MapId, shadowSize: number, isMobile: boolean): WorldData {
  if (mapId === 'alrashid') return buildWorld(scene, tex, shadowSize, isMobile);
  return buildProcedural(scene, tex, mapId, shadowSize, isMobile);
}

// ------------------------------------------------------------------ utilities
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas2d(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function heightToNormal(h: Float32Array, W: number, H: number, strength: number): THREE.CanvasTexture {
  const { c, ctx } = canvas2d(W, H);
  const img = ctx.createImageData(W, H);
  const at = (x: number, y: number) => h[Math.max(0, Math.min(H - 1, y)) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * W + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ container textures
let ribNormal: THREE.CanvasTexture | null = null;
function getRibNormal() {
  if (ribNormal) return ribNormal;
  const W = 1024, H = 256;
  const h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const rail = y < 16 || y > H - 18;
      const rib = 0.5 + 0.5 * Math.cos((x / W) * Math.PI * 2 * 54);
      h[y * W + x] = rail ? 1.0 : rib * 0.85 + Math.random() * 0.03;
    }
  }
  ribNormal = heightToNormal(h, W, H, 2.6);
  return ribNormal;
}

function containerMaterials(hex: string, tex: TextureSet): THREE.MeshStandardMaterial[] {
  const side = canvas2d(1024, 256);
  {
    const ctx = side.ctx;
    ctx.fillStyle = hex; ctx.fillRect(0, 0, 1024, 256);
    for (let x = 0; x < 1024; x++) {
      const rib = Math.cos((x / 1024) * Math.PI * 2 * 54);
      ctx.fillStyle = rib > 0 ? `rgba(255,255,255,${0.07 * rib})` : `rgba(0,0,0,${-0.14 * rib})`;
      ctx.fillRect(x, 16, 1, 222);
    }
    // top & bottom steel rails
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, 0, 1024, 16); ctx.fillRect(0, 238, 1024, 18);
    // rust streaks & dust toward the bottom
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 1024, w = 4 + Math.random() * 26;
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, 'rgba(120,60,24,0)');
      g.addColorStop(1, `rgba(120,64,28,${0.1 + Math.random() * 0.22})`);
      ctx.fillStyle = g; ctx.fillRect(x, 0, w, 256);
    }
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(110,58,26,${0.1 + Math.random() * 0.28})`;
      ctx.beginPath(); ctx.ellipse(Math.random() * 1024, 200 + Math.random() * 56, 8 + Math.random() * 40, 4 + Math.random() * 12, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = 'bold 40px monospace';
    ctx.fillText('MSCU ' + (400000 + Math.floor(Math.random() * 499999)) + ' 7', 60, 80);
    ctx.font = 'bold 26px monospace';
    ctx.fillText('45G1   MAX GROSS 30480 KG', 60, 114);
    ctx.fillRect(760, 44, 190, 10);
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('KHARZAN LINES', 560, 190);
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
      ctx.fillRect(Math.random() * 1024, Math.random() * 256, 2 + Math.random() * 3, 1);
    }
  }
  const end = canvas2d(256, 256);
  {
    const ctx = end.ctx;
    ctx.fillStyle = hex; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, 256, 14); ctx.fillRect(0, 242, 256, 14);
    ctx.fillRect(0, 0, 14, 256); ctx.fillRect(242, 0, 14, 256); ctx.fillRect(126, 14, 4, 228);
    for (const x of [44, 84, 172, 212]) {
      ctx.fillStyle = 'rgba(190,190,195,0.78)'; ctx.fillRect(x - 3, 20, 6, 216);
      ctx.fillStyle = 'rgba(40,40,44,0.9)'; ctx.fillRect(x - 9, 118, 18, 14);
    }
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = `rgba(116,60,26,${0.1 + Math.random() * 0.22})`;
      ctx.fillRect(Math.random() * 256, 140 + Math.random() * 100, 10 + Math.random() * 40, 3 + Math.random() * 8);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = 'bold 15px monospace'; ctx.fillText('45G1', 24, 244);
  }
  const roof = canvas2d(512, 128);
  {
    const ctx = roof.ctx;
    ctx.fillStyle = hex; ctx.fillRect(0, 0, 512, 128);
    for (let x = 0; x < 512; x++) {
      const rib = Math.cos((x / 512) * Math.PI * 2 * 27);
      ctx.fillStyle = rib > 0 ? `rgba(255,255,255,${0.06 * rib})` : `rgba(0,0,0,${-0.12 * rib})`;
      ctx.fillRect(x, 0, 1, 128);
    }
    for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(150,120,90,${Math.random() * 0.2})`; ctx.fillRect(Math.random() * 512, Math.random() * 128, 3, 2); }
  }
  const mk = (cv: HTMLCanvasElement, norm: THREE.Texture | null) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: t, normalMap: norm || undefined, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.58, metalness: 0.42, envMap: tex.envMap, envMapIntensity: 0.6 });
  };
  const sideM = mk(side.c, getRibNormal());
  const endM = mk(end.c, null);
  const roofM = mk(roof.c, null);
  return [endM, endM, roofM, roofM, sideM, sideM];
}

function snowMaterial(tex: TextureSet): THREE.MeshStandardMaterial {
  const { c, ctx } = canvas2d(512, 512);
  ctx.fillStyle = '#e8eff6'; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 40 + Math.random() * 70);
    g.addColorStop(0, `rgba(150,178,214,${0.12 + Math.random() * 0.14})`);
    g.addColorStop(1, 'rgba(150,178,214,0)');
    ctx.save(); ctx.translate(Math.random() * 512, Math.random() * 512); ctx.fillStyle = g; ctx.fillRect(-120, -120, 240, 240); ctx.restore();
  }
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.7)' : 'rgba(120,150,190,0.22)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 0.9, roughness: 0.82, metalness: 0, envMap: tex.envMap, envMapIntensity: 0.35 });
}

// ------------------------------------------------------------------ sky
interface SkyParams {
  horizon: number[]; mid: number[]; zenith: number[]; sunCol: number[]; cloudDark: number[]; cloudLit: number[];
  sunDir: THREE.Vector3; cover: number; aurora: number; stars: number;
}

function makeSky(p: SkyParams) {
  const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSunDir: { value: p.sunDir.clone() }, uTime: { value: 0 }, uHorizon: { value: v(p.horizon) }, uMid: { value: v(p.mid) }, uZenith: { value: v(p.zenith) },
      uSunCol: { value: v(p.sunCol) }, uCloudDark: { value: v(p.cloudDark) }, uCloudLit: { value: v(p.cloudLit) }, uCover: { value: p.cover }, uAurora: { value: p.aurora }, uStars: { value: p.stars },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uSunDir; uniform float uTime; uniform vec3 uHorizon, uMid, uZenith, uSunCol, uCloudDark, uCloudLit; uniform float uCover, uAurora, uStars;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
        col = mix(col, uZenith, smoothstep(0.14, 0.75, h));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * (pow(sd, 14.0) * 0.5 + pow(sd, 120.0) * 1.2 + smoothstep(0.9992, 0.9997, sd) * 3.0);
        if (d.y > 0.02) {
          if (uStars > 0.0) {
            vec2 sp = d.xz / (d.y + 0.25) * 70.0; float s = hash(floor(sp));
            col += vec3(step(0.987, s) * uStars * smoothstep(0.12, 0.4, h)) * (0.55 + 0.45 * sin(uTime * 2.0 + s * 40.0));
          }
          if (uAurora > 0.0) {
            float band = fbm(vec2(d.x * 3.2 + uTime * 0.03, d.z * 3.2 - uTime * 0.02));
            float a = smoothstep(0.38, 0.72, band) * smoothstep(0.1, 0.35, h) * smoothstep(0.95, 0.45, h);
            vec3 ac = mix(vec3(0.1, 1.0, 0.5), vec3(0.45, 0.3, 1.0), smoothstep(0.2, 0.75, h));
            col += ac * a * uAurora * (0.55 + 0.45 * sin(d.x * 18.0 + uTime * 0.5));
          }
          vec2 uv = d.xz / (d.y + 0.14) * 1.35 + vec2(uTime * 0.004, 0.0);
          float c = fbm(uv * 1.4);
          float cov = smoothstep(1.0 - uCover, 1.0 - uCover + 0.3, c);
          float lit = pow(sd, 3.0);
          vec3 cc = mix(uCloudDark, uCloudLit, smoothstep(0.45, 0.85, fbm(uv * 2.7 + 2.0)) * (0.4 + lit));
          col = mix(col, cc, cov * smoothstep(0.015, 0.12, d.y) * 0.85);
        }
        col = mix(col, uHorizon * 0.95, (1.0 - smoothstep(0.0, 0.12, h)) * 0.5);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(800, 40, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, mat };
}

// ------------------------------------------------------------------ geometry kit
const plainBoxCache = new Map<string, THREE.BufferGeometry>();
function plainBox(w: number, h: number, d: number) {
  const k = `${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}`;
  let g = plainBoxCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); plainBoxCache.set(k, g); }
  return g;
}

interface SolidOpts { yaw?: number; s?: SurfaceType; move?: boolean; bullet?: boolean; walk?: boolean; mpt?: number; shadow?: boolean }

function createKit(scene: THREE.Scene, tex: TextureSet) {
  const colliders: Collider[] = [];
  const barrels: Barrel[] = [];
  const fires: FireSource[] = [];
  const smoke: THREE.Vector3[] = [];

  const addCol = (cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw = 0, mat: SurfaceType = 'concrete', move = true, walk = true, bullet = true) => {
    const c: Collider = { cx, cy, cz, hw: w / 2, hh: h / 2, hd: d / 2, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), mat, blocksMove: move, walkable: walk, blocksBullet: bullet };
    colliders.push(c);
    return c;
  };

  const solid = (x: number, yb: number, z: number, w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], o: SolidOpts = {}) => {
    const geo = Array.isArray(mat) ? plainBox(w, h, d) : boxGeo(w, h, d, o.mpt ?? 3);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, yb + h / 2, z);
    m.rotation.y = o.yaw || 0;
    m.castShadow = o.shadow ?? true;
    m.receiveShadow = true;
    scene.add(m);
    const c = addCol(x, yb + h / 2, z, w, h, d, o.yaw || 0, o.s || 'concrete', o.move ?? true, o.walk ?? true, o.bullet ?? true);
    return { mesh: m, col: c };
  };

  // octagonal collision for round structures (two boxes rotated 45deg)
  const roundCol = (x: number, z: number, r: number, h: number, mat: SurfaceType = 'metal') => {
    const s = r * 1.848;
    addCol(x, h / 2, z, s, h, s, 0, mat);
    addCol(x, h / 2, z, s, h, s, Math.PI / 4, mat);
  };

  interface Item { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; rz: number }
  const batches = new Map<string, { mat: THREE.Material; items: Item[]; shadow: boolean }>();
  const batch = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, shadow = true, rx = 0, rz = 0) => {
    const k = mat.uuid + (shadow ? 's' : 'n');
    if (!batches.has(k)) batches.set(k, { mat, items: [], shadow });
    batches.get(k)!.items.push({ x, y, z, sx, sy, sz, ry, rx, rz });
  };
  const flush = () => {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    batches.forEach(({ mat, items, shadow }) => {
      const inst = new THREE.InstancedMesh(unit, mat, items.length);
      items.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.castShadow = shadow;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      scene.add(inst);
    });
  };

  const barrelGeo = new THREE.CylinderGeometry(0.33, 0.33, 1.05, 18);
  const ringGeo = new THREE.TorusGeometry(0.334, 0.014, 6, 20);
  ringGeo.rotateX(Math.PI / 2);
  const hazard = new THREE.MeshBasicMaterial({ color: 0xe8c33a });
  const bandGeo = new THREE.CylinderGeometry(0.334, 0.334, 0.22, 18, 1, true);
  const barrel = (x: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    const body = new THREE.Mesh(barrelGeo, tex.barrelRed);
    body.position.y = 0.525; body.castShadow = true; body.receiveShadow = true;
    g.add(body);
    for (const ry of [0.28, 0.78]) { const r = new THREE.Mesh(ringGeo, tex.darkMetal); r.position.y = ry; g.add(r); }
    const band = new THREE.Mesh(bandGeo, hazard); band.position.y = 0.53; g.add(band);
    const col = addCol(x, 0.53, z, 0.68, 1.06, 0.68, 0, 'barrel');
    barrels.push({ id: barrels.length, pos: new THREE.Vector3(x, 0, z), mesh: g, hp: 45, alive: true, collider: col });
  };

  const drumGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14);
  const drum = (x: number, z: number, fire = false, mat: THREE.Material = tex.metalBurnt) => {
    const m = new THREE.Mesh(drumGeo, mat);
    m.position.set(x, 0.48, z); m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    addCol(x, 0.48, z, 0.7, 0.96, 0.7, 0, 'metal');
    if (fire) fires.push({ pos: new THREE.Vector3(x, 1.0, z), scale: 1.2, phase: Math.random() * 10 });
  };

  const hollow = (cx: number, cz: number, w: number, d: number, h: number, wall: THREE.Material, roof: THREE.Material, doors: string[], o: { doorW?: number; mpt?: number } = {}) => {
    const t = 0.45, dw = o.doorW ?? 4.2, dh = 3.4, mpt = o.mpt ?? 3;
    const seg = (x: number, z: number, len: number, alongX: boolean, door: boolean) => {
      if (!door) { if (alongX) solid(x, 0, z, len, h, t, wall, { mpt }); else solid(x, 0, z, t, h, len, wall, { mpt }); return; }
      const sl = (len - dw) / 2, off = (len + dw) / 4;
      if (alongX) {
        solid(x - off, 0, z, sl, h, t, wall, { mpt }); solid(x + off, 0, z, sl, h, t, wall, { mpt }); solid(x, dh, z, dw, h - dh, t, wall, { mpt });
      } else {
        solid(x, 0, z - off, t, h, sl, wall, { mpt }); solid(x, 0, z + off, t, h, sl, wall, { mpt }); solid(x, dh, z, t, h - dh, dw, wall, { mpt });
      }
    };
    seg(cx, cz - d / 2 + t / 2, w, true, doors.includes('n'));
    seg(cx, cz + d / 2 - t / 2, w, true, doors.includes('s'));
    seg(cx - w / 2 + t / 2, cz, d, false, doors.includes('w'));
    seg(cx + w / 2 - t / 2, cz, d, false, doors.includes('e'));
    solid(cx, h, cz, w + 0.6, 0.45, d + 0.6, roof, { mpt: 3 });
  };

  return { colliders, barrels, fires, smoke, addCol, solid, roundCol, batch, flush, barrel, drum, hollow };
}

type Kit = ReturnType<typeof createKit>;

// ------------------------------------------------------------------ main builder
interface Built {
  playerStart: THREE.Vector3;
  zones: MapZone[];
  ammo: [number, number][];
  menuCam: WorldData['menuCam'];
}

function buildProcedural(scene: THREE.Scene, tex: TextureSet, mapId: MapId, shadowSize: number, isMobile: boolean): WorldData {
  const frost = mapId === 'frost';
  const B = frost ? 95 : 85;
  const rnd = mulberry(frost ? 77 : 33);
  const kit = createKit(scene, tex);

  // ---------- atmosphere
  const sunDir = (frost ? new THREE.Vector3(-0.4, 0.3, -0.8) : new THREE.Vector3(0.3, 0.17, -1)).normalize();
  const sky = frost
    ? makeSky({ horizon: [0.34, 0.5, 0.78], mid: [0.14, 0.24, 0.5], zenith: [0.025, 0.055, 0.17], sunCol: [0.5, 0.65, 1.0], cloudDark: [0.05, 0.08, 0.18], cloudLit: [0.2, 0.32, 0.55], sunDir, cover: 0.38, aurora: 1.05, stars: 1.2 })
    : makeSky({ horizon: [0.78, 0.62, 0.5], mid: [0.5, 0.56, 0.62], zenith: [0.2, 0.29, 0.4], sunCol: [1.0, 0.62, 0.34], cloudDark: [0.3, 0.33, 0.38], cloudLit: [0.85, 0.66, 0.5], sunDir, cover: 0.62, aurora: 0, stars: 0 });
  scene.add(sky.mesh);
  scene.background = new THREE.Color(frost ? 0x2a3f6c : 0x8f9ba3);
  scene.fog = new THREE.FogExp2(frost ? 0x2c4170 : 0x8b98a1, frost ? 0.0072 : 0.0058);

  scene.add(new THREE.HemisphereLight(frost ? 0x7596d8 : 0x9db4c8, frost ? 0x2a3556 : 0x4e5560, frost ? 0.85 : 0.7));
  const sun = new THREE.DirectionalLight(frost ? 0x86a8ff : 0xffc08a, frost ? 1.7 : 3.0);
  sun.position.copy(sunDir).multiplyScalar(110);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 10, far: 300 });
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(frost ? 0x4466aa : 0x7f9bb8, 0.3);
  fill.position.set(40, 35, 50);
  scene.add(fill);

  // ---------- ground & water
  const gMat = frost ? snowMaterial(tex) : (() => {
    const m = tex.concrete.clone();
    m.color.setHex(0x6e7d8a);
    m.roughness = 0.82;
    return m;
  })();
  const gg = new THREE.PlaneGeometry(B * 5, B * 5);
  const guv = gg.attributes.uv as THREE.BufferAttribute;
  const rep = frost ? 90 : 70;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * rep, guv.getY(i) * rep);
  const ground = new THREE.Mesh(gg, gMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  if (!frost) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(900, 330), new THREE.MeshStandardMaterial({ color: 0x1c3944, roughness: 0.1, metalness: 0.85, envMap: tex.envMap, envMapIntensity: 1.1 }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -1.1, -B - 165);
    scene.add(water);
    ground.position.y = 0;
  }

  const built: Built = frost ? buildFrost(kit, scene, tex, B, rnd) : buildHarbor(kit, scene, tex, B, rnd);
  kit.flush();

  // invisible world boundary
  kit.addCol(0, 20, -(B + 1.5), B * 2 + 8, 40, 3, 0, 'concrete', true, false, true);
  kit.addCol(0, 20, B + 1.5, B * 2 + 8, 40, 3, 0, 'concrete', true, false, true);
  kit.addCol(-(B + 1.5), 20, 0, 3, 40, B * 2 + 8, 0, 'concrete', true, false, true);
  kit.addCol(B + 1.5, 20, 0, 3, 40, B * 2 + 8, 0, 'concrete', true, false, true);

  // ---------- spawn points & supply crates
  const stub = { colliders: kit.colliders, bounds: B } as unknown as WorldData;
  const spawns: THREE.Vector3[] = [];
  for (let t = 0; t < 6000 && spawns.length < 34; t++) {
    const x = (rnd() * 2 - 1) * (B - 6), z = (rnd() * 2 - 1) * (B - 6);
    if (Math.hypot(x - built.playerStart.x, z - built.playerStart.z) < 30) continue;
    if (isCircleBlocked(stub, x, z, 0, 1.4)) continue;
    if (spawns.some((p) => Math.hypot(p.x - x, p.z - z) < 11)) continue;
    spawns.push(new THREE.Vector3(x, 0, z));
  }
  const ammo: THREE.Vector3[] = [];
  for (const [ax, az] of built.ammo) {
    let x = ax, z = az;
    for (let k = 0; k < 40 && isCircleBlocked(stub, x, z, 0, 1.2); k++) { x = ax + (rnd() - 0.5) * 2 * (2 + k * 0.4); z = az + (rnd() - 0.5) * 2 * (2 + k * 0.4); }
    ammo.push(new THREE.Vector3(x, 0, z));
  }

  // ---------- fire / lamp lights
  const pool: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) { const pl = new THREE.PointLight(0xff7a22, 0, 24, 1.6); scene.add(pl); pool.push(pl); }
  const fires = kit.fires;
  const update = (time: number, playerPos: THREE.Vector3) => {
    sky.mat.uniforms.uTime.value = time;
    const sx = Math.round(playerPos.x / 2) * 2, sz = Math.round(playerPos.z / 2) * 2;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + sunDir.x * 110, sunDir.y * 110, sz + sunDir.z * 110);
    sun.target.updateMatrixWorld();
    const by = fires.map((f) => ({ f, d: (f.pos.x - playerPos.x) ** 2 + (f.pos.z - playerPos.z) ** 2 })).sort((a, b) => a.d - b.d);
    for (let i = 0; i < pool.length; i++) {
      const pl = pool[i];
      if (by[i] && by[i].d < 4900) {
        const f = by[i].f;
        pl.position.set(f.pos.x, f.pos.y + (f.lampOnly ? -0.4 : 0.6), f.pos.z);
        pl.color.setHex(f.color ?? 0xff7a22);
        if (f.lampOnly) pl.intensity = (isMobile ? 16 : 22) * f.scale;
        else pl.intensity = (isMobile ? 10 : 14) * (0.78 + Math.sin(time * 13 + f.phase) * 0.14 + Math.sin(time * 29 + f.phase * 3) * 0.1) * f.scale;
      } else pl.intensity = 0;
    }
  };

  return {
    colliders: kit.colliders, ramps: [], barrels: kit.barrels, fires, smokeColumns: kit.smoke, spawnPoints: spawns, ammoCrates: ammo,
    playerStart: built.playerStart, sunLight: sun, skyMat: sky.mat, update, bounds: B, zones: built.zones, menuCam: built.menuCam,
    weather: frost ? 'snow' : 'none', exposure: frost ? 1.18 : 1.0, mapId,
  };
}

// ------------------------------------------------------------------ shared prop helpers
function placeVehicles(kit: Kit, scene: THREE.Scene, tex: TextureSet, list: { t: 'sedan' | 'pickup' | 'humvee'; x: number; z: number; ry: number; v?: string }[]) {
  for (const it of list) {
    if (it.t === 'sedan') {
      buildDetailedSedan(scene, tex, it.x, it.z, it.ry, (it.v || 'silver') as Parameters<typeof buildDetailedSedan>[5]);
      kit.addCol(it.x, 0.78, it.z, 1.92, 1.56, 4.55, it.ry, 'metal');
    } else if (it.t === 'pickup') {
      buildPickupTechnical(scene, tex, it.x, it.z, it.ry, (it.v || 'white') as 'white' | 'tan');
      kit.addCol(it.x, 0.88, it.z, 1.98, 1.76, 4.78, it.ry, 'metal');
    } else {
      buildDetailedHumvee(scene, tex, it.x, it.z, it.ry);
      kit.addCol(it.x, 1.18, it.z, 2.38, 2.36, 5.25, it.ry, 'metal');
    }
  }
}

function jersey(kit: Kit, tex: TextureSet, x: number, z: number, ry: number, len = 3.2) {
  kit.solid(x, 0, z, 0.74, 0.88, len, tex.concrete, { yaw: ry, mpt: 2 });
  kit.batch(tex.roadLine, x, 0.74, z, 0.28, 0.12, len * 0.94, ry, false);
}

function crates(kit: Kit, tex: TextureSet, x: number, z: number, ry: number, big = false) {
  kit.solid(x, 0, z, big ? 2.2 : 1.35, big ? 0.95 : 1.15, big ? 1.05 : 1.15, big ? tex.crateOlive : tex.wood, { yaw: ry, s: big ? 'metal' : 'wood', mpt: 1.3 });
  kit.solid(x + 0.25, big ? 0.95 : 1.15, z - 0.1, 1.1, 0.85, 0.95, tex.wood, { yaw: ry + 0.25, s: 'wood', mpt: 1.1 });
}

// ------------------------------------------------------------------ PORT KHARZAN
function buildHarbor(kit: Kit, scene: THREE.Scene, tex: TextureSet, B: number, rnd: () => number): Built {
  const addG = (o: THREE.Object3D) => { scene.add(o); return o; };

  // ---- instanced shipping containers
  const palette = ['#b23a2e', '#2f5d8c', '#2e7d4f', '#c7882b', '#7d8790', '#d3c6a0', '#6b2f2f', '#3d6e74'];
  const mats = palette.map((c) => containerMaterials(c, tex));
  const placements: { x: number; y: number; z: number; ry: number }[][] = palette.map(() => []);
  const CL = 12.2, CH = 2.6, CW = 2.44;
  const stack = (x: number, z: number, ry: number, n: number) => {
    const quarter = Math.abs(Math.sin(ry)) > 0.5;
    kit.addCol(x, (n * CH) / 2, z, quarter ? CW : CL, n * CH, quarter ? CL : CW, 0, 'metal');
    const ci = Math.floor(rnd() * palette.length);
    for (let l = 0; l < n; l++) {
      const idx = rnd() < 0.7 ? ci : Math.floor(rnd() * palette.length);
      placements[idx].push({ x: x + (rnd() - 0.5) * 0.14, y: l * CH + CH / 2, z: z + (rnd() - 0.5) * 0.1, ry: ry + (rnd() - 0.5) * 0.012 });
    }
  };

  const colsX = [-51, -17, 17, 51];
  const rowsZ = [-56, -42.5, -29, -15.5, -2];
  for (const cx of colsX) {
    for (const rz of rowsZ) {
      for (const sx of [-6.3, 6.3]) {
        for (const sz of [-1.35, 1.35]) {
          if (rnd() < 0.16) continue;
          const n = rnd() < 0.18 ? 1 : rnd() < 0.55 ? 2 : 3;
          stack(cx + sx, rz + sz, 0, n);
        }
      }
    }
  }
  // perimeter container walls (3-4 high) on east, west and south sides
  for (let z = -76; z <= 80; z += 12.4) { stack(-B + 2, z, Math.PI / 2, 3 + (rnd() < 0.4 ? 1 : 0)); stack(B - 2, z, Math.PI / 2, 3 + (rnd() < 0.4 ? 1 : 0)); }
  for (let x = -B + 14; x <= B - 14; x += 12.4) { if (Math.abs(x) < 9) continue; stack(x, B - 2, 0, 3 + (rnd() < 0.4 ? 1 : 0)); }
  // scattered loose stacks on the main apron for cover
  for (const [x, z, ry, n] of [[-30, 30, 0.2, 1], [30, 22, -0.3, 2], [-10, 18, 1.57, 1], [12, 42, 1.4, 1], [38, 60, 0.1, 2], [-36, 66, -0.2, 1]] as [number, number, number, number][]) stack(x, z, ry, n);

  const cGeo = new THREE.BoxGeometry(CL, CH, CW);
  const dummy = new THREE.Object3D();
  placements.forEach((list, i) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(cGeo, mats[i], list.length);
    list.forEach((p, k) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.ry, 0); dummy.updateMatrix(); inst.setMatrixAt(k, dummy.matrix); });
    inst.castShadow = true; inst.receiveShadow = true; inst.frustumCulled = false;
    scene.add(inst);
  });

  // ---- warehouses (enterable)
  const wallMat = tex.metalOlive;
  const roofMat = tex.metalRust;
  kit.hollow(-55, 48, 28, 18, 8, wallMat, roofMat, ['s', 'e'], { doorW: 5.4 });
  kit.hollow(54, 46, 26, 16, 7.5, tex.concrete, roofMat, ['w', 's'], { doorW: 5.4 });
  kit.hollow(-62, -73, 14, 10, 5.5, tex.sandPlaster, roofMat, ['s']);
  for (const [x, z] of [[-60, 46], [-50, 52], [56, 44], [50, 49]] as [number, number][]) crates(kit, tex, x, z, rnd() * 3, rnd() > 0.5);
  for (const [x, z] of [[-60, 41], [-58, 54], [60, 44]] as [number, number][]) kit.barrel(x, z);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe9b8, emissive: 0xffd48a, emissiveIntensity: 1.8 });
  for (const [x, z, w] of [[-55, 48, 20], [54, 46, 18]] as [number, number, number][]) { const l = new THREE.Mesh(new THREE.BoxGeometry(w, 0.15, 0.5), lampMat); l.position.set(x, 6.4, z); addG(l); }
  // office terminal props
  kit.solid(-62, 0, -76, 6, 1, 1.2, tex.darkMetal, { s: 'metal' });

  // ---- fuel farm: 4 storage tanks
  const tankMat = tex.waterTank;
  for (const [x, z] of [[-66, 70], [-48, 72], [-30, 74], [-66, 56]] as [number, number][]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 11, 28), tankMat);
    tank.position.set(x, 5.5, z); tank.castShadow = true; tank.receiveShadow = true; addG(tank);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 0.5, 28), tex.darkMetal); lip.position.set(x, 11.2, z); addG(lip);
    const rust = new THREE.Mesh(new THREE.CylinderGeometry(7.04, 7.04, 1.4, 28, 1, true), tex.metalRust); rust.position.set(x, 0.7, z); addG(rust);
    for (let h = 2; h < 11; h += 2.4) { const band = new THREE.Mesh(new THREE.TorusGeometry(7.05, 0.07, 6, 36), tex.darkMetal); band.rotation.x = Math.PI / 2; band.position.set(x, h, z); addG(band); }
    kit.batch(tex.darkMetal, x + 5.2, 5.5, z + 4.5, 0.9, 11, 0.12, 0.7); // ladder rail
    kit.roundCol(x, z, 7, 11);
  }
  for (let x = -66; x < -26; x += 1) kit.batch(tex.metalRust, x, 0.5, 63.5 + Math.sin(x) * 0.0, 1.1, 0.35, 0.35, 0, false); // pipe run
  for (const [x, z] of [[-36, 62], [-24, 64], [-40, 80], [-58, 80]] as [number, number][]) kit.barrel(x, z);

  // ---- gantry cranes
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xd09a1c, roughness: 0.5, metalness: 0.45, envMap: tex.envMap, envMapIntensity: 0.8 });
  for (const cx of [-28, 30]) {
    const cz = -72;
    for (const [lx, lz] of [[-9, -8], [9, -8], [-9, 8], [9, 8]] as [number, number][]) {
      kit.solid(cx + lx, 0, cz + lz, 1.3, 22, 1.3, craneMat, { s: 'metal', walk: false, mpt: 4 });
    }
    kit.batch(craneMat, cx, 22.4, cz - 8, 20, 1.4, 1.4); kit.batch(craneMat, cx, 22.4, cz + 8, 20, 1.4, 1.4);
    kit.batch(craneMat, cx - 9, 22.4, cz, 1.4, 1.4, 17.4); kit.batch(craneMat, cx + 9, 22.4, cz, 1.4, 1.4, 17.4);
    kit.batch(craneMat, cx, 23.6, cz - 16, 2.2, 2.2, 42); // boom over the water
    kit.batch(tex.darkMetal, cx, 21.2, cz - 24, 3.4, 2.2, 4); // trolley
    kit.batch(craneMat, cx, 25.4, cz + 4, 5, 3.2, 5); // cab
    kit.batch(tex.darkMetal, cx, 14, cz - 24, 0.12, 14, 0.12); // hoist cable
  }

  // ---- quayside: bollards, ship, light poles
  for (let x = -B + 8; x <= B - 8; x += 10) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.7, 10), tex.darkMetal);
    b.position.set(x, 0.35, -B + 1.2); b.castShadow = true; addG(b);
  }
  kit.batch(tex.darkMetal, 0, 0.5, -B + 0.2, B * 2, 1.0, 0.3, 0, false);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x5b2420, roughness: 0.7, metalness: 0.3, envMap: tex.envMap });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(170, 17, 26), hullMat); hull.position.set(8, 5, -102); addG(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(168, 1, 24), tex.darkMetal); deck.position.set(8, 13.8, -102); addG(deck);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(171, 2.5, 26.4), new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.8 })); boot.position.set(8, 0.6, -102); addG(boot);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 20), tex.waterTank); bridge.position.set(-62, 26, -102); bridge.castShadow = true; addG(bridge);
  const winds = new THREE.Mesh(new THREE.BoxGeometry(24.4, 3, 20.4), new THREE.MeshStandardMaterial({ color: 0x2a3a44, emissive: 0xffd9a0, emissiveIntensity: 0.7 })); winds.position.set(-62, 32, -102); addG(winds);
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4, 9, 16), new THREE.MeshStandardMaterial({ color: 0xb23a2e, roughness: 0.6 })); funnel.position.set(-62, 42.5, -102); addG(funnel);
  const shipBoxes = [0x2f5d8c, 0xc7882b, 0xb23a2e, 0x2e7d4f];
  for (let i = 0; i < 9; i++) for (let l = 0; l < 3; l++) {
    if (rnd() < 0.2) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(12, 2.6, 2.44 * 4), new THREE.MeshStandardMaterial({ color: shipBoxes[(i + l) % 4], roughness: 0.7, metalness: 0.2 }));
    m.position.set(-34 + i * 12.6, 15.5 + l * 2.65, -102); addG(m);
  }

  // ---- light poles over yard
  const poleList: [number, number][] = [[-34, -62], [0, -62], [34, -62], [-34, 6], [0, 6], [34, 6], [-70, 30], [70, 26], [14, 58]];
  for (const [x, z] of poleList) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 14, 8), tex.darkMetal); pole.position.set(x, 7, z); pole.castShadow = true; addG(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.8), new THREE.MeshStandardMaterial({ color: 0xfff1d2, emissive: 0xffc680, emissiveIntensity: 2.2 })); arm.position.set(x, 14.1, z); addG(arm);
    kit.addCol(x, 7, z, 0.4, 14, 0.4, 0, 'metal', true, false, true);
    kit.fires.push({ pos: new THREE.Vector3(x, 13.5, z), scale: 1.1, phase: 0, lampOnly: true, color: 0xffc27a });
  }

  // ---- open apron cover & vehicles
  for (const [x, z, ry] of [[-8, 44, 0.1], [8, 44, -0.1], [-20, 8, Math.PI / 2], [20, 10, Math.PI / 2], [0, 12, 0], [-14, 30, 0.3], [16, 32, -0.3], [-44, 20, Math.PI / 2], [44, 18, Math.PI / 2], [0, 66, 0], [-6, 62, 0.4], [6, 62, -0.4]] as [number, number, number][]) jersey(kit, tex, x, z, ry);
  for (const [x, z, r] of [[-24, 40, 0.3], [24, 38, -0.4], [-4, 24, 0], [48, 30, 1.2], [-46, 34, 0.8]] as [number, number, number][]) crates(kit, tex, x, z, r, rnd() > 0.4);
  for (const [x, z] of [[-12, 36], [14, 20], [-26, 12], [30, 36], [4, -66], [-4, 10], [64, 10]] as [number, number][]) kit.barrel(x, z);
  for (const [x, z] of [[-42, 12], [42, 8], [-20, -66], [10, 50]] as [number, number][]) kit.drum(x, z, true);
  placeVehicles(kit, scene, tex, [
    { t: 'humvee', x: 8, z: 54, ry: 0.35 }, { t: 'humvee', x: -40, z: 28, ry: 1.2 }, { t: 'pickup', x: 36, z: 12, ry: -0.9, v: 'tan' },
    { t: 'sedan', x: -22, z: 52, ry: 0.5, v: 'taxi' }, { t: 'sedan', x: 20, z: 56, ry: -2.2, v: 'burnt' }, { t: 'pickup', x: -4, z: -68, ry: 1.57, v: 'white' },
    { t: 'sedan', x: 62, z: 24, ry: 1.6, v: 'rusted' }, { t: 'sedan', x: -70, z: -20, ry: 1.4, v: 'slate' },
  ]);
  kit.smoke.push(new THREE.Vector3(34, 14, -104), new THREE.Vector3(-30, 12, -112), new THREE.Vector3(-120, 10, 20), new THREE.Vector3(130, 10, -40));

  // ---- skyline silhouettes: tank farms, chimneys and cranes beyond the fence
  const sil = new THREE.MeshStandardMaterial({ color: 0x59636b, roughness: 1 });
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2;
    const dist = B + 70 + rnd() * 120;
    const x = Math.cos(a) * dist, z = Math.sin(a) * dist * 0.9;
    if (z < -B - 20) continue;
    const m = new THREE.Mesh(rnd() > 0.5 ? new THREE.CylinderGeometry(9 + rnd() * 8, 9 + rnd() * 8, 14 + rnd() * 20, 14) : new THREE.BoxGeometry(18 + rnd() * 26, 12 + rnd() * 42, 18 + rnd() * 26), sil);
    m.position.set(x, 8, z); addG(m);
  }
  for (const [x, z] of [[-110, 40], [100, -30], [130, 60]] as [number, number][]) { const ch = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.4, 64, 12), sil); ch.position.set(x, 30, z); addG(ch); }

  return {
    playerStart: new THREE.Vector3(0, 0, 74),
    ammo: [[0, 70], [-52, 36], [52, 32], [0, -8], [-34, -36], [34, -36], [-2, -62], [0, 30]],
    menuCam: { pos: [14, 5.5, 66], look: [-4, 7, -46], sway: 1.2 },
    zones: [
      { name: 'TERMINAL CONTROL OFFICE', x: -62, z: -73, r: 11 },
      { name: 'CRANE ROW — QUAYSIDE', x: 0, z: -74, r: 24 },
      { name: 'FUEL FARM', x: -52, z: 68, r: 22 },
      { name: 'WEST WAREHOUSE', x: -55, z: 48, r: 17 },
      { name: 'EAST WAREHOUSE', x: 54, z: 46, r: 16 },
      { name: 'SOUTH GATE — INSERTION', x: 0, z: 68, r: 18 },
      { name: 'CONTAINER CANYONS — NORTH', x: 0, z: -48, r: 22 },
      { name: 'CONTAINER CANYONS — CENTRAL', x: 0, z: -22, r: 24 },
      { name: 'WEST STACK WALL', x: -76, z: 0, r: 14 },
      { name: 'EAST STACK WALL', x: 76, z: 0, r: 14 },
      { name: 'MAIN APRON', x: 0, z: 34, r: 30 },
    ],
  };
}

// ------------------------------------------------------------------ FROSTLINE STATION
function buildFrost(kit: Kit, scene: THREE.Scene, tex: TextureSet, B: number, rnd: () => number): Built {
  const addG = (o: THREE.Object3D) => { scene.add(o); return o; };
  const hutMat = tex.metalOlive.clone(); hutMat.color.setHex(0x86917e); hutMat.side = THREE.DoubleSide;
  const snowCap = new THREE.MeshStandardMaterial({ color: 0xeaf1f8, roughness: 0.85 });
  const white = new THREE.MeshStandardMaterial({ color: 0xdfe6ec, roughness: 0.5, metalness: 0.15, envMap: tex.envMap, envMapIntensity: 0.5 });
  const wallMat = tex.concrete.clone(); wallMat.color.setHex(0xb7c0c8);
  const roofMat = tex.metalRust.clone(); roofMat.color.setHex(0x6e7f86);

  // ---- radome complex (north)
  kit.hollow(0, -60, 30, 20, 6.5, wallMat, roofMat, ['s', 'w', 'e'], { doorW: 5 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(5, 6.4, 9, 20), white); tower.position.set(0, 11, -60); tower.castShadow = true; addG(tower);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10.5, 36, 24), new THREE.MeshStandardMaterial({ color: 0xf1f5f8, roughness: 0.34, metalness: 0.1, envMap: tex.envMap, envMapIntensity: 0.7 }));
  dome.position.set(0, 22, -60); dome.castShadow = true; addG(dome);
  for (let i = 0; i < 9; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(10.55, 0.07, 6, 48), new THREE.MeshStandardMaterial({ color: 0xb4bec6, roughness: 0.6 })); rib.position.set(0, 22, -60); rib.rotation.y = (i / 9) * Math.PI; addG(rib); }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff1a0a, emissiveIntensity: 3 })); beacon.position.set(0, 33.2, -60); addG(beacon);
  // interior consoles with glowing screens
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x0b2a33, emissive: 0x22d3ee, emissiveIntensity: 1.6 });
  for (let i = -2; i <= 2; i++) { kit.solid(i * 4.6, 0, -66, 3, 1.1, 1.1, tex.darkMetal, { s: 'metal' }); kit.batch(screenMat, i * 4.6, 1.5, -66.2, 2.6, 0.8, 0.08, 0, false); }
  kit.solid(-10, 0, -56, 2, 1.8, 6, tex.darkMetal, { s: 'metal' }); kit.solid(10, 0, -56, 2, 1.8, 6, tex.darkMetal, { s: 'metal' });

  // ---- hangar (west) & fuel depot (east)
  kit.hollow(-60, -58, 30, 24, 10, wallMat, roofMat, ['e', 's'], { doorW: 8 });
  placeVehicles(kit, scene, tex, [{ t: 'humvee', x: -62, z: -58, ry: 1.2 }, { t: 'pickup', x: -54, z: -64, ry: 0.4, v: 'white' }]);
  crates(kit, tex, -70, -52, 0.3, true); crates(kit, tex, -52, -50, 1.2);
  const tankM = white;
  for (const [x, z] of [[62, -62], [78, -58], [62, -44], [78, -42]] as [number, number][]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 8, 24), tankM); t.position.set(x, 4, z); t.castShadow = true; t.receiveShadow = true; addG(t);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 5.3, 0.7, 24), snowCap); cap.position.set(x, 8.2, z); addG(cap);
    kit.roundCol(x, z, 5.2, 8);
  }
  for (let x = 62; x < 79; x += 1) kit.batch(tex.metalRust, x, 0.5, -52, 1.1, 0.35, 0.35, 0, false);
  for (const [x, z] of [[68, -52], [72, -52], [56, -50], [84, -50]] as [number, number][]) kit.barrel(x, z);

  // ---- comms lattice tower
  for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as [number, number][]) kit.batch(tex.darkMetal, 30 + lx * 0.7, 17, -24 + lz * 0.7, 0.26, 34, 0.26, 0, true, lz * 0.01, -lx * 0.01);
  for (let y = 3; y < 33; y += 3.5) { const s = 1.2 - y * 0.012; kit.batch(tex.darkMetal, 30, y, -24 - 1.1 * s, 2.3 * s, 0.12, 0.12, 0); kit.batch(tex.darkMetal, 30, y, -24 + 1.1 * s, 2.3 * s, 0.12, 0.12, 0); kit.batch(tex.darkMetal, 30 + 1.1 * s, y, -24, 0.12, 0.12, 2.3 * s, 0); kit.batch(tex.darkMetal, 30 - 1.1 * s, y, -24, 0.12, 0.12, 2.3 * s, 0); }
  const tb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff1a0a, emissiveIntensity: 3 })); tb.position.set(30, 34.4, -24); addG(tb);
  kit.addCol(30, 17, -24, 3.4, 34, 3.4, 0, 'metal', true, false, true);
  kit.solid(30, 0, -18, 5, 3.4, 4, wallMat, { mpt: 2 });

  // ---- Quonset barracks rows
  const hutDoorMat = new THREE.MeshStandardMaterial({ color: 0x3a2f27, roughness: 0.8 });
  const hutLen = 15;
  const hutGeoMain = new THREE.CylinderGeometry(4.3, 4.3, hutLen, 22, 1, false, 0, Math.PI);
  hutGeoMain.rotateX(Math.PI / 2); hutGeoMain.rotateZ(Math.PI / 2);
  const hutRows: [number, number][] = [];
  for (const side of [-1, 1]) for (const z of [-14, 8, 30, 52]) hutRows.push([side * 50, z]);
  hutRows.push([-22, 66], [22, 66]);
  for (const [x, z] of hutRows) {
    const hut = new THREE.Mesh(hutGeoMain, hutMat);
    hut.position.set(x, 0, z); hut.castShadow = true; hut.receiveShadow = true; addG(hut);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.34, 4.34, hutLen - 0.6, 22, 1, true, 0.5, Math.PI - 1.0), snowCap);
    cap.geometry.rotateX(Math.PI / 2); cap.geometry.rotateZ(Math.PI / 2); cap.scale.setScalar(1.025); cap.position.set(x, 0.06, z); addG(cap);
    for (const ez of [-1, 1]) {
      const wallEnd = new THREE.Mesh(new THREE.CircleGeometry(4.3, 20, 0, Math.PI), tex.darkMetal);
      wallEnd.position.set(x, 0, z + ez * (hutLen / 2)); wallEnd.rotation.y = ez < 0 ? Math.PI : 0; addG(wallEnd);
      kit.batch(hutDoorMat, x, 1.15, z + ez * (hutLen / 2 + 0.05), 1.5, 2.3, 0.1, 0, false);
    }
    // collision: low walls + roof block so the hut is solid cover
    kit.addCol(x, 2.1, z, 8.4, 4.2, hutLen, 0, 'metal');
    for (const dx of [-1, 1]) kit.batch(snowCap, x + dx * 4.5, 0.25, z, 1.4, 0.5, hutLen - 1, 0, false);
  }

  // ---- guard checkpoint at the south gate
  kit.hollow(14, 70, 6, 5, 3.4, wallMat, roofMat, ['w'], { doorW: 1.6 });
  for (const x of [-14, -10, 10]) jersey(kit, tex, x, 72, 0, 3.2);
  kit.solid(-3.2, 0, 70, 0.5, 1.0, 0.5, tex.darkMetal, { s: 'metal' }); kit.solid(3.2, 0, 70, 0.5, 1.0, 0.5, tex.darkMetal, { s: 'metal' });
  kit.batch(new THREE.MeshStandardMaterial({ color: 0xd8c43a, roughness: 0.6 }), 0, 1.15, 70, 6.2, 0.14, 0.14, 0, false); // barrier arm
  for (let x = -B + 4; x <= B - 4; x += 2) { if (Math.abs(x) < 8) continue; kit.batch(tex.darkMetal, x, 1.0, 78, 0.07, 2.0, 0.07, 0, false); }
  kit.batch(tex.darkMetal, 0, 1.55, 78, B * 2 - 8, 0.05, 0.05, 0, false);

  // ---- central yard: cover, wrecks, heaters & floodlights
  for (const [x, z, ry] of [[-10, 22, 0.2], [10, 24, -0.2], [0, 10, 1.57], [-24, 0, 0.3], [24, 2, -0.3], [-12, -18, 0], [12, -20, 0], [0, -34, 1.57], [-30, 40, 1.4], [32, 38, 1.7]] as [number, number, number][]) jersey(kit, tex, x, z, ry);
  for (const [x, z, r, big] of [[-18, 34, 0.4, true], [18, 30, -0.5, false], [-6, -6, 0.2, true], [8, -8, -0.6, false], [-36, 20, 1.0, false], [38, -4, 0.2, true]] as [number, number, number, boolean][]) crates(kit, tex, x, z, r, big);
  placeVehicles(kit, scene, tex, [
    { t: 'humvee', x: -8, z: 48, ry: 0.4 }, { t: 'pickup', x: 14, z: 14, ry: -0.7, v: 'white' }, { t: 'humvee', x: 28, z: -30, ry: 2.4 },
    { t: 'sedan', x: -26, z: -26, ry: 0.9, v: 'burnt' }, { t: 'pickup', x: 40, z: 52, ry: 0.5, v: 'tan' }, { t: 'sedan', x: -38, z: 62, ry: 1.9, v: 'slate' },
  ]);
  for (const [x, z] of [[-14, 12], [16, -6], [-30, -34], [44, 20], [-44, -8], [26, 50], [-20, 56], [0, -44]] as [number, number][]) kit.barrel(x, z);
  for (const [x, z] of [[-6, 30], [6, 0], [-18, -4], [20, -22], [-50, 60], [50, 62]] as [number, number][]) kit.drum(x, z, true, tex.metalOlive);
  const floodPanel = new THREE.MeshStandardMaterial({ color: 0xfff3d8, emissive: 0xffd9a0, emissiveIntensity: 2.4 });
  for (const [x, z] of [[-26, 18], [26, 20], [-26, -22], [26, -26], [0, 60], [-36, -42], [38, 40]] as [number, number][]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 12, 8), tex.darkMetal); pole.position.set(x, 6, z); pole.castShadow = true; addG(pole);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.3), floodPanel); panel.position.set(x, 12.3, z); panel.rotation.x = 0.35; addG(panel);
    kit.addCol(x, 6, z, 0.42, 12, 0.42, 0, 'metal', true, false, true);
    kit.fires.push({ pos: new THREE.Vector3(x, 11.4, z), scale: 1.25, phase: 0, lampOnly: true, color: 0xffcf94 });
  }

  // ---- pine forest: merged tree geometry instanced across belts & groves
  const parts: THREE.BufferGeometry[] = [];
  const addPart = (g: THREE.BufferGeometry, y: number, c0: THREE.Color, c1: THREE.Color) => {
    g.translate(0, y, 0);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) - (y - 1.5)) / 3));
      const c = c0.clone().lerp(c1, t);
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };
  const dg = new THREE.Color(0x1d3a2a), sg = new THREE.Color(0xdbe8ef), br = new THREE.Color(0x3a2a1e);
  addPart(new THREE.CylinderGeometry(0.22, 0.36, 3.2, 7), 1.6, br, br);
  addPart(new THREE.ConeGeometry(2.5, 3.4, 9), 3.4, dg, sg);
  addPart(new THREE.ConeGeometry(1.95, 3.0, 9), 5.2, dg, sg);
  addPart(new THREE.ConeGeometry(1.35, 2.6, 9), 6.8, dg, sg);
  const treeGeo = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const stub = { colliders: kit.colliders, bounds: B } as unknown as WorldData;
  const treePos: { x: number; z: number; s: number; solid: boolean }[] = [];
  let solidTrees = 0;
  for (let t = 0; t < 4200 && treePos.length < 420; t++) {
    const outer = rnd() < 0.62;
    let x: number, z: number;
    if (outer) { // belt around the perimeter, partly outside the fence for depth
      const edge = Math.floor(rnd() * 4), d = B - 14 + rnd() * 70, along = (rnd() * 2 - 1) * (B + 50);
      x = edge === 0 ? -d : edge === 1 ? d : along; z = edge === 2 ? -d : edge === 3 ? d : along;
    } else { x = (rnd() * 2 - 1) * (B - 10); z = (rnd() * 2 - 1) * (B - 10); if (Math.abs(x) < 38 && Math.abs(z + 5) < 62) continue; }
    if (Math.abs(x) < B - 3 && Math.abs(z) < B - 3 && isCircleBlocked(stub, x, z, 0, 3.4)) continue;
    const inside = Math.abs(x) < B - 4 && Math.abs(z) < B - 4;
    const solid = inside && solidTrees < 90;
    if (solid) { solidTrees++; kit.addCol(x, 4, z, 0.9, 8, 0.9, 0, 'wood', true, false, true); }
    treePos.push({ x, z, s: 0.8 + rnd() * 0.75, solid });
  }
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, treePos.length);
  const d2 = new THREE.Object3D();
  treePos.forEach((t, i) => { d2.position.set(t.x, 0, t.z); d2.rotation.set(0, rnd() * 6, 0); d2.scale.set(t.s, t.s * (0.9 + rnd() * 0.3), t.s); d2.updateMatrix(); trees.setMatrixAt(i, d2.matrix); });
  trees.castShadow = true; trees.receiveShadow = true; trees.frustumCulled = false;
  addG(trees);

  // ---- snow drifts
  const driftGeo = new THREE.SphereGeometry(1, 12, 8);
  const drifts = new THREE.InstancedMesh(driftGeo, snowCap, 90);
  for (let i = 0; i < 90; i++) {
    const x = (rnd() * 2 - 1) * (B - 4), z = (rnd() * 2 - 1) * (B - 4);
    d2.position.set(x, -0.25, z); d2.rotation.set(0, rnd() * 3, 0); const s = 1.6 + rnd() * 3.4; d2.scale.set(s * 1.6, s * 0.38, s); d2.updateMatrix(); drifts.setMatrixAt(i, d2.matrix);
  }
  drifts.receiveShadow = true; drifts.frustumCulled = false;
  addG(drifts);

  // ---- distant mountains
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0xaebbd0, roughness: 1 });
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, dist = 330 + rnd() * 90, h = 90 + rnd() * 110;
    const m = new THREE.Mesh(new THREE.ConeGeometry(80 + rnd() * 60, h, 7), mtnMat);
    m.position.set(Math.cos(a) * dist, h * 0.3, Math.sin(a) * dist); addG(m);
  }
  kit.smoke.push(new THREE.Vector3(-30, 6, -150));

  return {
    playerStart: new THREE.Vector3(0, 0, 82),
    ammo: [[0, 76], [-30, 30], [30, 26], [0, -20], [-48, -34], [48, -34], [0, -46], [-16, 54]],
    menuCam: { pos: [16, 4.5, 70], look: [0, 14, -60], sway: 1.2 },
    zones: [
      { name: 'RADOME COMPLEX — CONTROL BUILDING', x: 0, z: -60, r: 20 },
      { name: 'AIRCRAFT HANGAR', x: -60, z: -58, r: 20 },
      { name: 'FUEL DEPOT', x: 70, z: -52, r: 20 },
      { name: 'COMMS TOWER', x: 30, z: -24, r: 11 },
      { name: 'SOUTH GATE — CHECKPOINT', x: 0, z: 74, r: 16 },
      { name: 'BARRACKS ROW — WEST', x: -50, z: 20, r: 36 },
      { name: 'BARRACKS ROW — EAST', x: 50, z: 20, r: 36 },
      { name: 'PINE FOREST — WEST', x: -84, z: 0, r: 18 },
      { name: 'PINE FOREST — EAST', x: 84, z: 0, r: 18 },
      { name: 'CENTRAL YARD', x: 0, z: 10, r: 40 },
    ],
  };
}
