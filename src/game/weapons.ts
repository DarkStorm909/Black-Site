import * as THREE from 'three';
import { TextureSet } from './textures';
import { WeaponId } from './types';
import { Customization, DEFAULT_CUSTOM, FINISHES, GLOVES, RETICLES } from './content';
import { AttachmentSpec } from './attachments';
import type { BodyArmorConfig } from './armor';
import { makeCamoTexture } from './textures';

export interface WeaponModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  mag: THREE.Object3D;
  bolt: THREE.Object3D;
  supportArm: THREE.Group;
  rightArm: THREE.Group;
  sightPos: THREE.Vector3;
  adsPos: THREE.Vector3;
  hipPos: THREE.Vector3;
  reticleMat?: THREE.MeshBasicMaterial;
  laserOrigin: THREE.Object3D;
}

const boxCache = new Map<string, THREE.BufferGeometry>();
function bx(w: number, h: number, d: number) {
  const k = `${w}_${h}_${d}`;
  if (!boxCache.has(k)) boxCache.set(k, new THREE.BoxGeometry(w, h, d));
  return boxCache.get(k)!;
}

const cylCache = new Map<string, THREE.BufferGeometry>();
function cylZ(r1: number, r2: number, len: number, seg = 28) {
  const k = `${r1}_${r2}_${len}_${seg}`;
  if (!cylCache.has(k)) {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg);
    g.rotateX(Math.PI / 2);
    cylCache.set(k, g);
  }
  return cylCache.get(k)!;
}

const octaCache = new Map<string, THREE.BufferGeometry>();
// CNC-machined octagonal / chamfered extrusion centered at (0,0,0) along Z
function octaZ(w: number, h: number, len: number, chX = 0.011, chY = 0.011, bevel = 0.002): THREE.BufferGeometry {
  const k = `${w}_${h}_${len}_${chX}_${chY}_${bevel}`;
  if (octaCache.has(k)) return octaCache.get(k)!;
  const hw = w / 2 - bevel;
  const hh = h / 2 - bevel;
  const cx = Math.min(chX, hw * 0.65);
  const cy = Math.min(chY, hh * 0.65);
  const s = new THREE.Shape();
  s.moveTo(-hw + cx, -hh);
  s.lineTo(hw - cx, -hh);
  s.lineTo(hw, -hh + cy);
  s.lineTo(hw, hh - cy);
  s.lineTo(hw - cx, hh);
  s.lineTo(-hw + cx, hh);
  s.lineTo(-hw, hh - cy);
  s.lineTo(-hw, -hh + cy);
  s.closePath();

  const innerLen = Math.max(0.004, len - bevel * 2);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: innerLen,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  g.translate(0, 0, -innerLen / 2);
  g.computeVertexNormals();
  octaCache.set(k, g);
  return g;
}

// Sculpted arched protective hood for EOTech holographic sight
function makeEotechHoodGeo(w: number, h: number, wall: number, len: number): THREE.BufferGeometry {
  const hw = w / 2;
  const s = new THREE.Shape();
  // Outer profile with angled/curved top shoulders
  s.moveTo(-hw, 0);
  s.lineTo(-hw, h * 0.68);
  s.quadraticCurveTo(-hw, h, -hw * 0.52, h);
  s.lineTo(hw * 0.52, h);
  s.quadraticCurveTo(hw, h, hw, h * 0.68);
  s.lineTo(hw, 0);
  s.lineTo(hw - wall, 0);
  s.lineTo(hw - wall, h * 0.64);
  s.quadraticCurveTo(hw - wall, h - wall, (hw - wall) * 0.5, h - wall);
  s.lineTo(-(hw - wall) * 0.5, h - wall);
  s.quadraticCurveTo(-(hw - wall), h - wall, -(hw - wall), h * 0.64);
  s.lineTo(-(hw - wall), 0);
  s.closePath();

  const g = new THREE.ExtrudeGeometry(s, {
    depth: len,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0015,
    bevelSegments: 2,
    curveSegments: 8,
  });
  g.translate(0, 0, -len / 2);
  g.computeVertexNormals();
  return g;
}

// True multi-segment curved box magazine (curves forward toward -Z or +Z)
function makeCurvedMagGeo(w: number, depth: number, totalLen: number, bendRad: number, segs = 6): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const hw = w / 2, hd = depth / 2, ch = Math.min(w, depth) * 0.16;
  s.moveTo(-hw + ch, -hd);
  s.lineTo(hw - ch, -hd);
  s.lineTo(hw, -hd + ch);
  s.lineTo(hw, hd - ch);
  s.lineTo(hw - ch, hd);
  s.lineTo(-hw + ch, hd);
  s.lineTo(-hw, hd - ch);
  s.lineTo(-hw, -hd + ch);
  s.closePath();

  // Extrude along a curved 3D CatmullRomCurve3 downward from y=0 to y=-totalLen
  const pts: THREE.Vector3[] = [];
  const straight = Math.abs(bendRad) < 1e-4;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    if (straight) {
      pts.push(new THREE.Vector3(0, -t * totalLen, 0));
    } else {
      const ang = t * bendRad;
      const y = (-Math.sin(ang) / bendRad) * totalLen;
      const z = (-(1 - Math.cos(ang)) / bendRad) * totalLen;
      pts.push(new THREE.Vector3(0, y, z));
    }
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.ExtrudeGeometry(s, {
    steps: segs * 2,
    extrudePath: curve,
    bevelEnabled: false,
  });
  g.computeVertexNormals();
  return g;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
}

const reticleCache = new Map<string, THREE.CanvasTexture>();
function getReticle(kind: 'holo' | 'dot', color: string): THREE.CanvasTexture {
  const k = kind + color;
  let t = reticleCache.get(k);
  if (!t) { t = makeReticleTexture(kind, color); t.colorSpace = THREE.SRGBColorSpace; reticleCache.set(k, t); }
  return t;
}

function makeReticleTexture(kind: 'holo' | 'dot' | 'none', color = '#ff2a1a'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  if (kind === 'holo') {
    ctx.shadowColor = color;
    ctx.shadowBlur = 5;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(64, 64, 41, 0, Math.PI * 2);
    ctx.stroke();
    for (const [x1, y1, x2, y2] of [[64, 13, 64, 27], [64, 101, 64, 115], [13, 64, 27, 64], [101, 64, 115, 64]]) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(64, 64, 4.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'dot') {
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(64, 64, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffddbb';
    ctx.beginPath();
    ctx.arc(64, 64, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function makeWatchDialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#071116';
  ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
  // Tick marks
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44);
    ctx.lineTo(64 + Math.cos(a) * 53, 64 + Math.sin(a) * 53);
    ctx.stroke();
  }
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('18:42', 64, 68);
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('N 015°', 64, 90);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeScopeTurretTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e2125';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#d4d8dd';
  for (let x = 4; x < 128; x += 8) {
    const h = x % 16 === 4 ? 18 : 10;
    ctx.fillRect(x, 42 - h, 2, h);
  }
  // Knurling band on top
  for (let x = 0; x < 128; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? '#111315' : '#2d3137';
    ctx.fillRect(x, 0, 3, 20);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

let watchTex: THREE.CanvasTexture | null = null;
let turretTex: THREE.CanvasTexture | null = null;

function heightToNormalTex(h: Float32Array, W: number, H: number, strength: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const at = (x: number, y: number) => h[((y + H) % H) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    let nx = -dx, ny = -dy, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * W + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

let steelNormalT: THREE.CanvasTexture | null = null;
let polyNormalT: THREE.CanvasTexture | null = null;
let scratchRoughT: THREE.CanvasTexture | null = null;
function getSteelNormal() {
  if (steelNormalT) return steelNormalT;
  const W = 256, H = 256, h = new Float32Array(W * H);
  const rows = new Float32Array(H);
  for (let y = 0; y < H; y++) rows[y] = Math.random();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) h[y * W + x] = 0.5 + (rows[y] - 0.5) * 0.4 + (Math.random() - 0.5) * 0.12;
  for (let i = 0; i < 160; i++) { const px = Math.floor(Math.random() * W), py = Math.floor(Math.random() * H), r = 1 + Math.floor(Math.random() * 2); for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) h[((py + dy + H) % H) * W + ((px + dx + W) % W)] -= 0.5 / (1 + dx * dx + dy * dy); }
  steelNormalT = heightToNormalTex(h, W, H, 1.6);
  return steelNormalT;
}
function getPolyNormal() {
  if (polyNormalT) return polyNormalT;
  const W = 256, H = 256, h = new Float32Array(W * H), sp = 8;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = (x % sp) - sp / 2 + ((Math.floor(y / sp) % 2) * sp) / 2, gy = (y % sp) - sp / 2;
    const d = Math.hypot(((gx + sp * 2) % sp) - sp / 2, gy);
    h[y * W + x] = Math.max(0, 1 - d / 2.6) * 0.9 + (Math.random() - 0.5) * 0.05;
  }
  polyNormalT = heightToNormalTex(h, W, H, 2.2);
  return polyNormalT;
}
function getScratchRough() {
  if (scratchRoughT) return scratchRoughT;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a0a0a0'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) { const v = 200 + Math.random() * 55; ctx.strokeStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.7)'; ctx.lineWidth = 0.6 + Math.random() * 1.2; ctx.beginPath(); const x = Math.random() * 256, y = Math.random() * 256; ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 14); ctx.stroke(); }
  for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(70,70,70,' + (0.12 + Math.random() * 0.2) + ')'; ctx.beginPath(); ctx.ellipse(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 24, 3 + Math.random() * 10, Math.random() * 3, 0, 7); ctx.fill(); }
  scratchRoughT = new THREE.CanvasTexture(c);
  scratchRoughT.wrapS = scratchRoughT.wrapT = THREE.RepeatWrapping;
  return scratchRoughT;
}

const extraCamo = new Map<string, THREE.Texture>();
function camoTextureFor(id: string, tex: TextureSet): THREE.Texture | null {
  if (id === 'desert') return tex.camoDesert.map;
  if (id === 'woodland') return tex.camoGhillie.map;
  if (id === 'urban') return tex.camoUrban.map;
  let t = extraCamo.get(id);
  if (!t) {
    t = id === 'arctic' ? makeCamoTexture(['#d9dee2', '#aab4bd', '#8d98a3', '#eef2f4'], 22) : makeCamoTexture(['#1d1f22', '#15171a', '#26292d', '#101113'], 20);
    extraCamo.set(id, t);
  }
  return t;
}

function makeFdeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6b593b';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 22000; i++) {
    const v = Math.random();
    ctx.fillStyle = v < 0.5 ? 'rgba(35,26,14,0.18)' : 'rgba(140,120,85,0.16)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  ctx.strokeStyle = 'rgba(38,32,24,0.35)';
  for (let i = 0; i < 90; i++) {
    ctx.lineWidth = 0.8 + Math.random();
    ctx.beginPath();
    const x = Math.random() * 256, y = Math.random() * 256;
    ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 10);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const fdePolymer = new THREE.MeshStandardMaterial({ color: 0x8f7c5e, map: null, roughness: 0.80, metalness: 0.06 });
const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.86 });
const gloveSuedeMat = new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.92 }); // tan/grey tactical palm & finger panels
const gloveKnuckle = new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.42, metalness: 0.35 });
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x584f3b, roughness: 0.94 });
const sleeveCamo = new THREE.MeshStandardMaterial({ color: 0xd8d2c5, roughness: 0.90 });
const silverMetal = new THREE.MeshStandardMaterial({ color: 0x9399a1, roughness: 0.24, metalness: 0.94 });
const bronzeHeatMat = new THREE.MeshStandardMaterial({ color: 0x6e553e, roughness: 0.36, metalness: 0.86 });
const brassMat = new THREE.MeshStandardMaterial({ color: 0xcfa24a, roughness: 0.26, metalness: 0.92 });
const redMarkMat = new THREE.MeshBasicMaterial({ color: 0xd9261c });

// Machined MIL-STD-1913 Picatinny rail with central sighting U-groove (looks authentic in ADS!)
function addSplitPicatinny(parent: THREE.Object3D, zStart: number, zEnd: number, yBase: number, mat: THREE.Material) {
  const len = Math.abs(zEnd - zStart);
  const zMid = (zStart + zEnd) / 2;
  // Scalloped rail riser base
  mesh(bx(0.021, 0.004, len), mat, 0, yBase + 0.002, zMid, parent);
  const step = 0.0115;
  const count = Math.max(2, Math.floor(len / step));
  // Left & right split lugs leaving a 0.006m center sighting channel
  const inst = new THREE.InstancedMesh(bx(0.0078, 0.0045, 0.0062), mat, count * 2);
  const dummy = new THREE.Object3D();
  const dir = zEnd > zStart ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const zz = zStart + dir * (i + 0.5) * step;
    dummy.position.set(-0.0072, yBase + 0.0055, zz);
    dummy.updateMatrix();
    inst.setMatrixAt(i * 2, dummy.matrix);
    dummy.position.set(0.0072, yBase + 0.0055, zz);
    dummy.updateMatrix();
    inst.setMatrixAt(i * 2 + 1, dummy.matrix);
  }
  parent.add(inst);
}

// Folded Magpul MBUS-style backup iron sight (front or rear)
function addFoldedFlipSight(parent: THREE.Object3D, z: number, y: number, isFront: boolean, mat: THREE.Material, accent: THREE.Material) {
  const g = new THREE.Group();
  g.position.set(0, y, z);
  parent.add(g);
  // Clamp base + cross-bolt
  mesh(octaZ(0.028, 0.010, 0.026, 0.004, 0.003, 0.001), mat, 0, 0.004, 0, g);
  mesh(cylZ(0.003, 0.003, 0.031, 8), accent, 0, 0.004, 0, g).rotation.y = Math.PI / 2;
  // Folded leaf lying flat backward (+Z for front, -Z for rear)
  const dir = isFront ? 1 : -1;
  mesh(bx(0.024, 0.007, 0.036), mat, 0, 0.010, dir * 0.014, g);
  mesh(bx(0.005, 0.008, 0.022), accent, -0.009, 0.011, dir * 0.022, g);
  mesh(bx(0.005, 0.008, 0.022), accent, 0.009, 0.011, dir * 0.022, g);
}

function buildArmRig(supportGrip: THREE.Vector3, rightGrip: THREE.Vector3, camoTexture: THREE.Texture | null, armor?: BodyArmorConfig) {
  // Visible body-armor visuals (first-person: forearm plates)
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x2e332c, roughness: 0.5, metalness: 0.35, envMap: undefined });
  const addForearmGuard = (arm: THREE.Group, start: THREE.Vector3, end: THREE.Vector3) => {
    const dir = end.clone().sub(start);
    const len = Math.max(0.04, dir.length() * 0.5);
    const mid = start.clone().addScaledVector(dir, 0.62);
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.055, len, 12), armorMat);
    guard.position.copy(mid);
    guard.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    guard.castShadow = true;
    arm.add(guard);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.049, 0.0035, 6, 18), fdePolymer);
    strap.position.copy(mid.clone().addScaledVector(dir, -len * 0.4));
    strap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
    arm.add(strap);
  };

  if (camoTexture && sleeveCamo.map !== camoTexture) {
    sleeveCamo.map = camoTexture;
    sleeveCamo.bumpMap = camoTexture;
    sleeveCamo.bumpScale = 0.004;
    sleeveCamo.needsUpdate = true;
  }
  if (!watchTex) watchTex = makeWatchDialTexture();

  const supportArm = new THREE.Group();
  supportArm.position.copy(supportGrip);
  const rightArm = new THREE.Group();
  rightArm.position.copy(rightGrip);

  const fingerSegGeo = new THREE.CapsuleGeometry(0.0068, 0.022, 4, 8);
  const knucklePodGeo = new THREE.SphereGeometry(0.0075, 8, 6);

  // ---------- Left / Support Gloved Hand + Tactical GPS Watch + Forearm ----------
  const lHand = new THREE.Group();
  lHand.position.set(-0.006, -0.008, 0.012);
  lHand.rotation.set(0.16, 0.42, 0.28);
  supportArm.add(lHand);

  // Contoured palm & backhand (rounded capsule/box blend)
  const lPalm = mesh(octaZ(0.052, 0.026, 0.078, 0.010, 0.008, 0.003), gloveMat, 0, -0.004, 0, lHand);
  void lPalm;
  mesh(bx(0.042, 0.008, 0.058), gloveSuedeMat, 0.006, 0.010, -0.004, lHand);
  // 4 molded carbon-fiber knuckle armor pods across back of hand
  for (let i = 0; i < 4; i++) {
    const pod = mesh(knucklePodGeo, gloveKnuckle, -0.018, 0.008, -0.026 + i * 0.017, lHand);
    pod.scale.set(0.85, 0.7, 1.15);
    // Proximal & distal curled finger phalanges wrapping around handguard/foregrip
    const f1 = mesh(fingerSegGeo, gloveMat, 0.016, 0.008, -0.026 + i * 0.0175, lHand);
    f1.rotation.z = -1.15;
    const f2 = mesh(fingerSegGeo, gloveSuedeMat, 0.028, 0.024, -0.026 + i * 0.0175, lHand);
    f2.rotation.z = -0.35;
  }
  // Opposable C-clamp thumb reaching up left side of handguard
  const lThumb1 = mesh(fingerSegGeo, gloveMat, -0.022, 0.016, -0.022, lHand);
  lThumb1.rotation.set(-0.6, 0.2, 0.35);
  const lThumb2 = mesh(fingerSegGeo, gloveSuedeMat, -0.020, 0.032, -0.038, lHand);
  lThumb2.rotation.set(-1.1, 0.1, 0.2);

  // Left Forearm + Rolled Cuff + Illuminated Tactical GPS Wristwatch
  const lStart = new THREE.Vector3(-0.016, -0.026, 0.042);
  const lEnd = new THREE.Vector3(-0.175, -0.275, 0.265);
  const lDir = lEnd.clone().sub(lStart);
  const lLen = lDir.length();
  const lDirN = lDir.clone().normalize();
  const armQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lDirN);

  const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.046, lLen, 16), sleeveCamo);
  lForearm.position.copy(lStart).addScaledVector(lDir, 0.52);
  lForearm.quaternion.copy(armQuat);
  supportArm.add(lForearm);

  // Bloused sleeve fold ring + velcro cuff strap
  const lCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.034, 16), sleeveMat);
  lCuff.position.copy(lStart).addScaledVector(lDirN, 0.038);
  lCuff.quaternion.copy(armQuat);
  supportArm.add(lCuff);

  // Garmin/Suunto Tactical Watch on inner-upper left wrist
  const watchGroup = new THREE.Group();
  watchGroup.position.copy(lStart).addScaledVector(lDirN, 0.014);
  watchGroup.quaternion.copy(armQuat);
  supportArm.add(watchGroup);
  // Nylon NATO watch strap
  mesh(new THREE.CylinderGeometry(0.0315, 0.032, 0.020, 16), gloveMat, 0, 0, 0, watchGroup);
  // Watch case bezel facing player's eye (+X / +Y wrist side)
  const bezel = new THREE.Group();
  bezel.position.set(0.024, 0, -0.016);
  bezel.rotation.set(0.35, 0.65, -1.15);
  watchGroup.add(bezel);
  mesh(new THREE.CylinderGeometry(0.017, 0.018, 0.008, 18), gloveKnuckle, 0, 0, 0, bezel);
  const dialMat = new THREE.MeshBasicMaterial({ map: watchTex });
  const dial = mesh(new THREE.CircleGeometry(0.0145, 18), dialMat, 0, 0.0043, 0, bezel);
  dial.rotation.x = -Math.PI / 2;

  // ---------- Right / Trigger Gloved Hand + Forearm ----------
  const rHand = new THREE.Group();
  rHand.position.set(0.005, 0.004, 0.012);
  rHand.rotation.x = -0.28;
  rightArm.add(rHand);

  mesh(octaZ(0.048, 0.068, 0.054, 0.010, 0.012, 0.003), gloveMat, 0.004, -0.004, 0.004, rHand);
  // Knuckle guard ridge on right hand
  for (let i = 0; i < 4; i++) {
    const kp = mesh(knucklePodGeo, gloveKnuckle, 0.024, 0.022 - i * 0.015, -0.015, rHand);
    kp.scale.set(0.7, 0.85, 1.1);
  }
  // 3 lower fingers wrapped around front of pistol grip
  for (let i = 0; i < 3; i++) {
    const rf = mesh(fingerSegGeo, gloveSuedeMat, 0.002, 0.004 - i * 0.016, -0.026, rHand);
    rf.rotation.z = Math.PI / 2;
  }
  // Extended trigger finger reaching forward onto trigger shoe
  const trigF1 = mesh(fingerSegGeo, gloveMat, 0.020, 0.026, -0.024, rHand);
  trigF1.rotation.x = Math.PI / 2 - 0.15;
  const trigF2 = mesh(fingerSegGeo, gloveSuedeMat, 0.008, 0.028, -0.044, rHand);
  trigF2.rotation.set(Math.PI / 2, -0.45, 0);
  // Right thumb wrapping left side toward selector switch
  const rThumb = mesh(fingerSegGeo, gloveMat, -0.024, 0.024, -0.006, rHand);
  rThumb.rotation.set(0.95, 0.25, -0.2);

  const rStart = new THREE.Vector3(0.012, -0.028, 0.040);
  const rEnd = new THREE.Vector3(0.135, -0.280, 0.270);
  const rDir = rEnd.clone().sub(rStart);
  const rLen = rDir.length();
  const rDirN = rDir.clone().normalize();
  const rQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), rDirN);

  const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.046, rLen, 16), sleeveCamo);
  rForearm.position.copy(rStart).addScaledVector(rDir, 0.52);
  rForearm.quaternion.copy(rQuat);
  rightArm.add(rForearm);
  const rCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.032, 16), sleeveMat);
  rCuff.position.copy(rStart).addScaledVector(rDirN, 0.032);
  rCuff.quaternion.copy(rQuat);
  rightArm.add(rCuff);

  // Arm-guard body armor visuals on both forearms
  if (armor?.arms === 'guards') {
    addForearmGuard(supportArm, lStart, lEnd);
    addForearmGuard(rightArm, rStart, rEnd);
  }

  return { supportArm, rightArm };
}

export function buildWeaponModel(id: WeaponId, tex: TextureSet, cust: Customization = DEFAULT_CUSTOM, attach?: AttachmentSpec): WeaponModel {
  const group = new THREE.Group();
  const fin = FINISHES.find((f) => f.id === cust.finish) || FINISHES[0];
  const glv = GLOVES.find((g) => g.id === cust.gloves) || GLOVES[0];
  const rc = (RETICLES.find((r) => r.id === cust.reticle) || RETICLES[0]).hex;
  const operatorCamo = camoTextureFor(cust.camo, tex);
  gloveMat.color.setHex(glv.color);
  gloveSuedeMat.color.setHex(glv.color).offsetHSL(0, -0.05, 0.05);
  gloveKnuckle.color.setHex(glv.color).offsetHSL(0, 0, 0.08);
  sleeveCamo.color.setHex(cust.camo === 'arctic' ? 0xf2f6f8 : 0xd8d2c5);
  const steelN = getSteelNormal(), polyN = getPolyNormal(), rough = getScratchRough();
  const m = new THREE.MeshStandardMaterial({ color: fin.metal, roughness: fin.roughness, metalness: fin.metalness, normalMap: steelN, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: rough, envMap: tex.envMap, envMapIntensity: 1.25 });
  const p = new THREE.MeshStandardMaterial({ color: fin.poly, roughness: 0.68, metalness: 0.1, normalMap: polyN, normalScale: new THREE.Vector2(1.0, 1.0), roughnessMap: rough });
  const dm = new THREE.MeshStandardMaterial({ color: fin.dark, roughness: fin.roughness + 0.08, metalness: Math.max(0.2, fin.metalness - 0.06), normalMap: steelN, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: rough, envMap: tex.envMap, envMapIntensity: 1.0 });
  fdePolymer.color.setHex(fin.fde);
  fdePolymer.map = fin.fdeMap ? (fdePolymer.userData.fdeTex || (fdePolymer.userData.fdeTex = makeFdeTexture())) : null;
  fdePolymer.normalMap = polyN;
  fdePolymer.normalScale.set(0.9, 0.9);
  fdePolymer.roughnessMap = rough;
  fdePolymer.needsUpdate = true;
  const holoT = getReticle('holo', rc), dotT = getReticle('dot', rc);
  if (!turretTex) turretTex = makeScopeTurretTex();

  const mag = new THREE.Group();
  const bolt = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const laserOrigin = new THREE.Object3D();
  const baseOptics: THREE.Object3D[] = [];
  let supportGrip = new THREE.Vector3(0, -0.05, -0.24);
  const rightGrip = new THREE.Vector3(0, -0.088, 0.072);
  let sightPos = new THREE.Vector3(0, 0.075, -0.06);
  let hipPos = new THREE.Vector3(0.19, -0.185, -0.46);
  let adsTargetZ = -0.50;
  let reticleMat: THREE.MeshBasicMaterial | undefined;

  // EOTech EXPS3 Sculpted Holographic Sight
  const addEotechHolo = (zPos: number, yPos: number) => {
    const holder = new THREE.Group();
    baseOptics.push(holder);
    holder.position.set(0, yPos, zPos);
    group.add(holder);

    // Quick-detach riser base + throw lever on left + windage/elevation screws on right
    mesh(octaZ(0.044, 0.015, 0.072, 0.006, 0.004, 0.0015), dm, 0, 0.0075, 0, holder);
    mesh(bx(0.006, 0.009, 0.036), fdePolymer, -0.023, 0.0075, 0.005, holder); // QD throw lever
    mesh(cylZ(0.0065, 0.0065, 0.032, 12), fdePolymer, 0.016, 0.013, -0.024, holder).rotation.y = Math.PI / 2; // transverse CR123 battery cap
    // Sculpted arched aluminum protective hood
    mesh(makeEotechHoodGeo(0.048, 0.044, 0.0042, 0.064), fdePolymer, 0, 0.012, 0, holder);
    // Inner dark bezel framing glass window
    mesh(bx(0.038, 0.0035, 0.052), p, 0, 0.015, 0, holder);
    mesh(bx(0.038, 0.0035, 0.052), p, 0, 0.048, 0, holder);
    // Rear NV / brightness buttons panel
    mesh(bx(0.026, 0.009, 0.004), p, 0, 0.012, 0.036, holder);

    const glassMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.04, depthWrite: false, side: THREE.DoubleSide });
    mesh(new THREE.PlaneGeometry(0.035, 0.028), glassMat, 0, 0.032, 0, holder);

    reticleMat = new THREE.MeshBasicMaterial({ map: holoT, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    const reticlePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.035), reticleMat);
    reticlePlane.position.set(0, 0.032, 0);
    holder.add(reticlePlane);
    sightPos.set(0, yPos + 0.032, zPos);
    return holder;
  };

  // Aimpoint Micro T-2 Tubular Red Dot on Skeletonized Riser (for MP7)
  const addAimpointMicro = (zPos: number, yPos: number) => {
    const holder = new THREE.Group();
    baseOptics.push(holder);
    holder.position.set(0, yPos, zPos);
    group.add(holder);

    // Skeletonized riser mount
    mesh(octaZ(0.032, 0.014, 0.048, 0.005, 0.003, 0.001), dm, 0, 0.007, 0, holder);
    // Hollow tubular optic body (outer barrel + thin inner aperture ring, open center!)
    const tubeOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.054, 24, 1, true), m);
    tubeOuter.rotation.x = Math.PI / 2;
    tubeOuter.position.set(0, 0.027, 0);
    holder.add(tubeOuter);
    const tubeInner = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.054, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.9, side: THREE.BackSide }));
    tubeInner.rotation.x = Math.PI / 2;
    tubeInner.position.set(0, 0.027, 0);
    holder.add(tubeInner);
    for (const zz of [-0.027, 0.027]) {
      mesh(new THREE.RingGeometry(0.0135, 0.0165, 24), dm, 0, 0.027, zz, holder).rotation.y = zz < 0 ? Math.PI : 0;
    }
    // Top elevation cap & right rotary brightness rheostat knob
    mesh(new THREE.CylinderGeometry(0.006, 0.0065, 0.007, 12), dm, 0, 0.045, 0, holder);
    const sideKnob = mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.008, 12), dm, 0.018, 0.032, 0.004, holder);
    sideKnob.rotation.z = Math.PI / 2;

    const glassMat = new THREE.MeshBasicMaterial({ color: 0xff6b3d, transparent: true, opacity: 0.04, depthWrite: false, side: THREE.DoubleSide });
    mesh(new THREE.CircleGeometry(0.013, 20), glassMat, 0, 0.027, 0, holder);

    reticleMat = new THREE.MeshBasicMaterial({ map: dotT, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    const reticlePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.024), reticleMat);
    reticlePlane.position.set(0, 0.027, 0);
    holder.add(reticlePlane);
    sightPos.set(0, yPos + 0.027, zPos);
    return holder;
  };

  // Magnified prism scope for marksman rifles (hollow tube so the reticle stays visible in ADS)
  const addPrismScope = (zPos: number, yPos: number) => {
    const holder = new THREE.Group();
    baseOptics.push(holder);
    holder.position.set(0, yPos, zPos);
    group.add(holder);
    const tubeY = 0.036;
    mesh(octaZ(0.036, 0.018, 0.1, 0.006, 0.004, 0.001), dm, 0, 0.009, 0, holder);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.15, 28, 1, true), m);
    outer.rotation.x = Math.PI / 2; outer.position.set(0, tubeY, 0); holder.add(outer);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.15, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.9, side: THREE.BackSide }));
    inner.rotation.x = Math.PI / 2; inner.position.set(0, tubeY, 0); holder.add(inner);
    // open-ended bells so the sight picture stays fully see-through in ADS
    const bellMat = dm.clone();
    bellMat.side = THREE.DoubleSide;
    const frontBell = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.0195, 0.045, 28, 1, true), bellMat);
    frontBell.rotation.x = Math.PI / 2; frontBell.position.set(0, tubeY, -0.095); holder.add(frontBell);
    const rearBell = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0255, 0.04, 28, 1, true), bellMat);
    rearBell.rotation.x = Math.PI / 2; rearBell.position.set(0, tubeY, 0.09); holder.add(rearBell);
    const lens = new THREE.MeshBasicMaterial({ color: 0x4aa8c8, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide });
    mesh(new THREE.CircleGeometry(0.0255, 22), lens, 0, tubeY, -0.1175, holder);
    mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 12), dm, 0, tubeY + 0.0235, -0.01, holder);
    mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 12), dm, 0.0235, tubeY, -0.01, holder).rotation.z = Math.PI / 2;
    reticleMat = new THREE.MeshBasicMaterial({ map: dotT, transparent: true, depthWrite: false });
    const rp = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.028), reticleMat);
    rp.position.set(0, tubeY, 0.012);
    holder.add(rp);
    sightPos.set(0, yPos + tubeY, zPos);
    return holder;
  };

  if (id === 'm4') {
    // 1. Chamfered Forged Upper & Lower Receivers (no blocky 90-deg corners!)
    mesh(octaZ(0.046, 0.048, 0.198, 0.011, 0.011, 0.002), m, 0, 0.005, 0.02, group);
    mesh(octaZ(0.042, 0.044, 0.165, 0.007, 0.007, 0.002), p, 0, -0.036, 0.028, group);
    // Flared beveled magazine well skirt
    mesh(octaZ(0.045, 0.022, 0.076, 0.006, 0.004, 0.002), p, 0, -0.052, -0.028, group);

    // Ejection port recess + reciprocating chrome/steel BCG bolt + open hinged dust cover
    bolt.add(mesh(bx(0.005, 0.018, 0.058), silverMetal, 0, 0, 0));
    bolt.position.set(0.022, 0.008, -0.008);
    group.add(bolt);
    const dustCover = mesh(bx(0.003, 0.018, 0.062), dm, 0.024, -0.006, -0.008, group);
    dustCover.rotation.z = 0.45;
    // Pyramidal brass deflector + angled teardrop forward assist plunger
    mesh(octaZ(0.014, 0.018, 0.022, 0.004, 0.004, 0.001), m, 0.025, 0.006, 0.042, group).rotation.y = 0.45;
    const fa = mesh(cylZ(0.0055, 0.0065, 0.028, 10), dm, 0.024, 0.002, 0.082, group);
    fa.rotation.y = -0.32;

    // Left-side controls (visible in viewmodel!): fire selector lever + red fire dot, bolt catch paddle
    mesh(cylZ(0.005, 0.005, 0.006, 10), dm, -0.022, -0.028, 0.072, group).rotation.y = Math.PI / 2;
    mesh(bx(0.004, 0.005, 0.018), dm, -0.024, -0.028, 0.065, group); // selector pointing to AUTO/SEMI
    mesh(bx(0.002, 0.003, 0.005), redMarkMat, -0.022, -0.018, 0.072, group);
    mesh(bx(0.005, 0.020, 0.010), dm, -0.023, -0.012, 0.002, group); // bolt catch paddle

    // Rounded receiver rear buffer-ring arch + Ambidextrous Raptor T-Charging Handle with serrated latches
    mesh(cylZ(0.0215, 0.0225, 0.028, 20), m, 0, 0.004, 0.112, group);
    mesh(bx(0.015, 0.008, 0.028), dm, 0, 0.024, 0.116, group);
    mesh(octaZ(0.048, 0.009, 0.013, 0.004, 0.002, 0.001), fdePolymer, 0, 0.024, 0.126, group);
    mesh(bx(0.012, 0.010, 0.008), p, -0.018, 0.024, 0.129, group);
    mesh(bx(0.012, 0.010, 0.008), p, 0.018, 0.024, 0.129, group);

    // 2. Octagonal M-LOK / RIS II Free-Float Handguard in FDE + Barrel & Gas System Inside
    mesh(octaZ(0.048, 0.050, 0.275, 0.012, 0.012, 0.002), fdePolymer, 0, 0.005, -0.222, group);
    // Dark ventilated slot recesses on upper-oblique & side flats + polymer M-LOK grip scales
    for (let v = 0; v < 5; v++) {
      const vz = -0.32 + v * 0.044;
      mesh(bx(0.050, 0.009, 0.028), p, 0, 0.012, vz, group);
      mesh(bx(0.012, 0.051, 0.028), p, 0, 0.005, vz, group);
    }
    mesh(bx(0.004, 0.016, 0.14), p, -0.025, 0.002, -0.24, group); // textured black rail scale left
    mesh(bx(0.004, 0.016, 0.14), p, 0.025, 0.002, -0.24, group);  // rail scale right

    // Continuous Split Picatinny Top Rail with central U-channel + Folded Front & Rear MBUS Sights
    addSplitPicatinny(group, 0.11, -0.355, 0.029, m);
    addFoldedFlipSight(group, 0.088, 0.035, false, p, dm);
    addFoldedFlipSight(group, -0.335, 0.035, true, fdePolymer, dm);

    // Stainless gas tube + barrel + low-profile gas block + SOCOM RC2 Suppressor
    mesh(cylZ(0.003, 0.003, 0.24, 8), silverMetal, 0, 0.018, -0.22, group);
    mesh(cylZ(0.010, 0.010, 0.28, 16), m, 0, 0.004, -0.39, group);
    mesh(octaZ(0.022, 0.028, 0.032, 0.005, 0.005, 0.001), dm, 0, 0.009, -0.35, group);
    // Suppressor with ratchet locking collar + subtle bronze heat ring + fluted endcap
    mesh(cylZ(0.0185, 0.0185, 0.022, 20), m, 0, 0.004, -0.405, group);
    mesh(cylZ(0.020, 0.020, 0.165, 24), fdePolymer, 0, 0.004, -0.495, group);
    mesh(cylZ(0.0203, 0.0203, 0.024, 24), bronzeHeatMat, 0, 0.004, -0.445, group);
    mesh(cylZ(0.0202, 0.0185, 0.014, 24), m, 0, 0.004, -0.580, group);
    muzzle.position.set(0, 0.004, -0.590);

    // 3. Curved 30-Round Windowed PMAG (with visible brass 5.56 cartridges inside window!)
    mag.position.set(0, -0.056, -0.028);
    mesh(makeCurvedMagGeo(0.025, 0.062, 0.148, 0.28, 6), p, 0, 0, 0, mag);
    // MagLevel side window + brass cartridges stack
    for (const side of [-1, 1]) {
      const win = mesh(bx(0.002, 0.058, 0.016), silverMetal, side * 0.0126, -0.058, -0.006, mag);
      win.rotation.x = -0.14;
      for (let c = 0; c < 5; c++) {
        const round = mesh(cylZ(0.0028, 0.0028, 0.014, 8), brassMat, side * 0.0132, -0.038 - c * 0.0095, -0.004 - c * 0.0015, mag);
        round.rotation.y = Math.PI / 2;
      }
    }
    const baseplate = mesh(octaZ(0.029, 0.012, 0.068, 0.004, 0.002, 0.001), fdePolymer, 0, -0.145, -0.021, mag);
    baseplate.rotation.x = -0.28;
    group.add(mag);

    // 4. Ergonomic Pistol Grip, Curved Trigger Guard + Trigger Shoe, B5 SOPMOD Stock
    const grip = mesh(octaZ(0.031, 0.102, 0.044, 0.007, 0.006, 0.002), fdePolymer, 0, -0.092, 0.076, group);
    grip.rotation.x = 0.29;
    // Trigger guard + curved metal trigger
    mesh(bx(0.010, 0.004, 0.048), p, 0, -0.066, 0.032, group);
    const trig = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0024, 6, 12, Math.PI * 0.85), silverMetal);
    trig.rotation.y = Math.PI / 2;
    trig.rotation.z = 0.6;
    trig.position.set(0, -0.046, 0.040);
    group.add(trig);

    // Castle nut + buffer tube + rounded SOPMOD cheekweld stock (chamfered so sleek in ADS!)
    mesh(cylZ(0.021, 0.021, 0.014, 16), m, 0, 0.004, 0.122, group);
    mesh(cylZ(0.0175, 0.0175, 0.165, 16), dm, 0, 0.004, 0.20, group);
    mesh(octaZ(0.046, 0.044, 0.135, 0.015, 0.014, 0.003), fdePolymer, 0, 0.006, 0.235, group);
    mesh(octaZ(0.038, 0.095, 0.095, 0.008, 0.010, 0.002), fdePolymer, 0, -0.028, 0.255, group);
    mesh(octaZ(0.042, 0.118, 0.018, 0.008, 0.010, 0.002), gloveMat, 0, -0.030, 0.308, group); // rubber buttpad

    // 5. AN/PEQ-15 Laser Module (left-offset so ADS sight picture stays wide open!) + SureFire Scout Light (right)
    const peq = new THREE.Group();
    peq.position.set(-0.034, 0.024, -0.265);
    peq.rotation.z = 0.65;
    group.add(peq);
    mesh(octaZ(0.034, 0.024, 0.078, 0.006, 0.005, 0.0015), fdePolymer, 0, 0, 0, peq);
    mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 10), p, 0, 0.014, 0.006, peq); // mode dial
    mesh(bx(0.006, 0.004, 0.009), new THREE.MeshBasicMaterial({ color: 0x2563eb }), 0.008, 0.013, -0.012, peq); // blue safety screw
    mesh(cylZ(0.005, 0.005, 0.008, 10), m, -0.008, 0.002, -0.041, peq);
    laserOrigin.position.set(-0.040, 0.026, -0.308);
    // Tape switch pad on top rail behind front sight
    mesh(bx(0.018, 0.005, 0.046), gloveMat, 0, 0.036, -0.255, group);

    // SureFire Scout Weapon Light on right 45-deg offset mount
    mesh(cylZ(0.0125, 0.0125, 0.095, 16), dm, 0.036, 0.018, -0.285, group);
    mesh(cylZ(0.0155, 0.0135, 0.024, 16), m, 0.036, 0.018, -0.342, group);

    // Angled Foregrip (AFG)
    const fg = mesh(octaZ(0.026, 0.038, 0.068, 0.006, 0.006, 0.002), fdePolymer, 0, -0.036, -0.245, group);
    fg.rotation.x = -0.32;
    supportGrip.set(0, -0.046, -0.245);

    addEotechHolo(-0.042, 0.035);
    hipPos = new THREE.Vector3(0.19, -0.185, -0.46);
    adsTargetZ = -0.50;
  } else if (id === 'mp7') {
    // Chamfered Polymer PDW Receiver + Vented Nose Cone
    mesh(octaZ(0.044, 0.066, 0.275, 0.009, 0.010, 0.002), p, 0, -0.006, -0.04, group);
    mesh(octaZ(0.040, 0.034, 0.225, 0.008, 0.008, 0.002), dm, 0, 0.028, -0.045, group);
    // Sloped nose cap + cooling vents
    for (let v = 0; v < 4; v++) {
      mesh(bx(0.046, 0.007, 0.018), m, 0, 0.016, -0.15 + v * 0.028, group);
    }
    addSplitPicatinny(group, 0.065, -0.17, 0.045, m);
    addFoldedFlipSight(group, 0.052, 0.051, false, p, dm);
    addFoldedFlipSight(group, -0.155, 0.051, true, p, dm);

    // Ejection port + silver bolt carrier
    bolt.add(mesh(bx(0.004, 0.015, 0.046), silverMetal, 0, 0, 0));
    bolt.position.set(0.021, 0.016, -0.03);
    group.add(bolt);

    // Side Picatinny rails + compact side laser module
    mesh(bx(0.008, 0.016, 0.12), m, -0.024, 0.004, -0.115, group);
    mesh(bx(0.008, 0.016, 0.12), m, 0.024, 0.004, -0.115, group);
    mesh(octaZ(0.022, 0.022, 0.058, 0.005, 0.005, 0.001), fdePolymer, -0.034, 0.004, -0.125, group);
    laserOrigin.position.set(-0.034, 0.004, -0.158);

    // Barrel + Rotex-II Knurled Suppressor
    mesh(cylZ(0.009, 0.009, 0.08, 14), m, 0, 0.005, -0.20, group);
    mesh(cylZ(0.0185, 0.0185, 0.135, 22), dm, 0, 0.005, -0.295, group);
    mesh(cylZ(0.0195, 0.0195, 0.022, 22), m, 0, 0.005, -0.235, group);
    muzzle.position.set(0, 0.005, -0.365);

    // Folding Vertical Foregrip with finger grooves
    const vg = mesh(octaZ(0.024, 0.084, 0.030, 0.006, 0.005, 0.002), p, 0, -0.066, -0.135, group);
    vg.rotation.x = 0.08;

    // Curved 40-Round Translucent/Steel Extended Magazine (centered in pistol grip like real MP7!)
    mag.position.set(0, -0.095, 0.055);
    mesh(makeCurvedMagGeo(0.022, 0.038, 0.145, -0.16, 5), dm, 0, 0, 0, mag);
    mesh(octaZ(0.026, 0.012, 0.044, 0.004, 0.002, 0.001), fdePolymer, 0, -0.142, 0.012, mag);
    group.add(mag);

    // Molded Pistol Grip + Trigger + Twin Steel Collapsible Stock Rails
    const grip = mesh(octaZ(0.032, 0.098, 0.044, 0.007, 0.005, 0.002), p, 0, -0.078, 0.055, group);
    grip.rotation.x = 0.14;
    const trig = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0022, 6, 10, Math.PI * 0.8), silverMetal);
    trig.rotation.y = Math.PI / 2;
    trig.rotation.z = 0.6;
    trig.position.set(0, -0.044, 0.022);
    group.add(trig);

    mesh(cylZ(0.0045, 0.0045, 0.14, 10), silverMetal, -0.021, 0.014, 0.145, group);
    mesh(cylZ(0.0045, 0.0045, 0.14, 10), silverMetal, 0.021, 0.014, 0.145, group);
    mesh(octaZ(0.042, 0.092, 0.022, 0.008, 0.010, 0.002), p, 0, -0.002, 0.215, group);

    supportGrip.set(0, -0.062, -0.132);
    addAimpointMicro(-0.028, 0.051);
    hipPos = new THREE.Vector3(0.175, -0.165, -0.40);
    adsTargetZ = -0.44;
  } else if (id === 'm870') {
    // 1. Rounded-Arch Forged Steel Shotgun Receiver (deep top chamfer so smooth rounded top!)
    mesh(octaZ(0.046, 0.066, 0.195, 0.013, 0.018, 0.0025), m, 0, -0.002, 0.02, group);
    bolt.add(mesh(bx(0.004, 0.020, 0.056), silverMetal, 0, 0, 0));
    bolt.position.set(0.022, 0.006, 0.012);
    group.add(bolt);

    // 2. 18.5" 12-Gauge Barrel + Perforated Steel Heat-Shield + Stand-Off Breacher Choke + Mag Tube
    mesh(cylZ(0.0135, 0.0135, 0.50, 22), m, 0, 0.018, -0.27, group);
    // Barrel heatshield with cooling slots
    const shieldGeo = new THREE.CylinderGeometry(0.0165, 0.0165, 0.28, 18, 1, true, -Math.PI * 0.65, Math.PI * 1.3);
    shieldGeo.rotateX(Math.PI / 2);
    shieldGeo.rotateZ(Math.PI);
    // Orient open side downward over top of barrel:
    const hShield = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.29, 18, 1, false), dm);
    hShield.rotation.x = Math.PI / 2;
    hShield.position.set(0, 0.019, -0.22);
    group.add(hShield);
    void shieldGeo;
    // Breacher stand-off muzzle choke with aggressive crown teeth
    mesh(cylZ(0.016, 0.015, 0.036, 20), dm, 0, 0.018, -0.528, group);
    for (let t = 0; t < 6; t++) {
      const a = (t / 6) * Math.PI * 2;
      mesh(bx(0.0035, 0.0035, 0.012), silverMetal, Math.cos(a) * 0.0135, 0.018 + Math.sin(a) * 0.0135, -0.548, group);
    }
    muzzle.position.set(0, 0.018, -0.555);

    // Extended tubular magazine + barrel/mag figure-8 clamp
    mesh(cylZ(0.012, 0.012, 0.45, 18), dm, 0, -0.016, -0.255, group);
    mesh(cylZ(0.013, 0.013, 0.018, 18), m, 0, -0.016, -0.482, group); // knurled mag cap
    mesh(octaZ(0.030, 0.062, 0.018, 0.006, 0.006, 0.001), dm, 0, 0.001, -0.42, group); // barrel clamp

    // 3.Mesa Tactical 6-Shell Side-Saddle on Left Receiver (crimson hulls + high-brass bases!)
    const shellRed = new THREE.MeshStandardMaterial({ color: 0xb9221a, roughness: 0.42 });
    mesh(bx(0.006, 0.036, 0.142), dm, -0.025, 0.004, 0.012, group);
    for (let i = 0; i < 6; i++) {
      const sz = -0.044 + i * 0.022;
      mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.046, 12), shellRed, -0.032, 0.006, sz, group);
      mesh(new THREE.CylinderGeometry(0.0090, 0.0090, 0.013, 12), brassMat, -0.032, 0.026, sz, group);
    }

    // 4. Sculpted Corncob Ribbed Pump Forend (`mag` animates on pump & reload!) + Twin Steel Action Bars
    mag.position.set(0, -0.018, -0.245);
    mesh(cylZ(0.024, 0.023, 0.165, 18), fdePolymer, 0, 0, 0, mag);
    for (let i = 0; i < 7; i++) {
      mesh(cylZ(0.0258, 0.0258, 0.010, 18), p, 0, 0, -0.066 + i * 0.022, mag);
    }
    mesh(bx(0.004, 0.006, 0.16), silverMetal, -0.016, 0.006, 0.12, mag); // left action bar
    mesh(bx(0.004, 0.006, 0.16), silverMetal, 0.016, 0.006, 0.12, mag);  // right action bar
    group.add(mag);

    // 5. Top Receiver Picatinny + Ghost-Ring Rear Sight + Glowing Green Fiber-Optic Front Sight
    addSplitPicatinny(group, 0.095, -0.055, 0.031, dm);
    // Ghost-ring protective wings + aperture torus aligned at y = 0.048
    mesh(bx(0.026, 0.010, 0.022), m, 0, 0.040, 0.075, group);
    mesh(bx(0.0035, 0.016, 0.016), m, -0.013, 0.048, 0.075, group);
    mesh(bx(0.0035, 0.016, 0.016), m, 0.013, 0.048, 0.075, group);
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0020, 8, 20), m);
    ringMesh.position.set(0, 0.048, 0.075);
    group.add(ringMesh);
    // Front sight ramp + glowing fiber-optic green rod at exact y = 0.048
    mesh(octaZ(0.010, 0.020, 0.028, 0.002, 0.003, 0.001), m, 0, 0.037, -0.495, group);
    const fiberMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    mesh(cylZ(0.0022, 0.0022, 0.016, 8), fiberMat, 0, 0.048, -0.495, group);

    // 6. Tactical Pistol-Grip Stock with Cheek Riser & Recoil Pad
    const sgrip = mesh(octaZ(0.032, 0.092, 0.044, 0.007, 0.006, 0.002), p, 0, -0.074, 0.102, group);
    sgrip.rotation.x = 0.36;
    const stock = mesh(octaZ(0.040, 0.082, 0.20, 0.010, 0.012, 0.002), p, 0, -0.036, 0.225, group);
    stock.rotation.x = 0.10;
    mesh(octaZ(0.042, 0.028, 0.11, 0.009, 0.008, 0.002), fdePolymer, 0, 0.008, 0.215, group).rotation.x = 0.10;
    mesh(octaZ(0.044, 0.108, 0.022, 0.008, 0.010, 0.002), gloveMat, 0, -0.048, 0.325, group);

    sightPos.set(0, 0.048, 0.075);
    reticleMat = undefined;
    supportGrip.set(0, -0.044, -0.245);
    hipPos = new THREE.Vector3(0.19, -0.19, -0.45);
    adsTargetZ = -0.48;
  } else if (id === 'ak12') {
    // ---------- AK-12: stamped receiver, ribbed dust cover, M-LOK polymer handguard, side-folding stock
    mesh(octaZ(0.044, 0.060, 0.235, 0.010, 0.012, 0.002), m, 0, 0.004, 0.012, group);
    mesh(octaZ(0.040, 0.016, 0.205, 0.006, 0.004, 0.001), dm, 0, 0.038, 0.014, group);
    for (let i = 0; i < 6; i++) mesh(bx(0.041, 0.0035, 0.008), m, 0, 0.0465, -0.085 + i * 0.036, group);
    addSplitPicatinny(group, 0.108, -0.155, 0.0465, m);
    // ejection port, selector lever and dust-cover hinge
    mesh(bx(0.004, 0.022, 0.07), silverMetal, 0.0225, 0.012, 0.0, group);
    mesh(bx(0.004, 0.034, 0.018), dm, 0.0235, -0.006, 0.07, group); // safety / selector lever
    mesh(bx(0.006, 0.008, 0.03), p, 0.025, 0.016, 0.102, group);   // charging handle
    // polymer handguard w/ vent slots + FDE inserts
    mesh(octaZ(0.046, 0.052, 0.238, 0.012, 0.012, 0.002), p, 0, 0.0, -0.215, group);
    for (let v = 0; v < 5; v++) { mesh(bx(0.048, 0.007, 0.022), m, 0, 0.014, -0.30 + v * 0.042, group); mesh(bx(0.007, 0.034, 0.022), m, 0, -0.002, -0.30 + v * 0.042, group); }
    mesh(bx(0.004, 0.02, 0.12), fdePolymer, -0.0245, -0.004, -0.2, group);
    mesh(bx(0.004, 0.02, 0.12), fdePolymer, 0.0245, -0.004, -0.2, group);
    // barrel, gas block, piston tube, front sight & muzzle device
    mesh(cylZ(0.0105, 0.0105, 0.32, 20), m, 0, 0.006, -0.40, group);
    mesh(octaZ(0.020, 0.026, 0.036, 0.005, 0.005, 0.001), dm, 0, 0.012, -0.345, group);
    mesh(cylZ(0.0075, 0.0075, 0.15, 12), silverMetal, 0, 0.030, -0.27, group);
    mesh(bx(0.010, 0.036, 0.016), m, 0, 0.034, -0.50, group);
    mesh(cylZ(0.0165, 0.0165, 0.058, 24), dm, 0, 0.006, -0.575, group);
    for (let i = 0; i < 3; i++) { mesh(bx(0.036, 0.009, 0.008), p, 0, 0.006, -0.592 + i * 0.016, group); }
    muzzle.position.set(0, 0.006, -0.612);
    // curved polymer magazine
    mag.position.set(0, -0.052, -0.035);
    mesh(makeCurvedMagGeo(0.028, 0.062, 0.17, 0.42, 6), p, 0, 0, 0, mag);
    for (let r = 0; r < 4; r++) mesh(bx(0.030, 0.003, 0.058), dm, 0, -0.026 - r * 0.026, -0.006 - r * 0.009, mag).rotation.x = 0.1 + r * 0.06;
    group.add(mag);
    // pistol grip + trigger
    const grip = mesh(octaZ(0.031, 0.102, 0.044, 0.007, 0.006, 0.002), p, 0, -0.088, 0.076, group);
    grip.rotation.x = 0.3;
    mesh(bx(0.010, 0.004, 0.05), p, 0, -0.064, 0.034, group);
    const trig = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0024, 6, 12, Math.PI * 0.85), silverMetal);
    trig.rotation.y = Math.PI / 2; trig.rotation.z = 0.6; trig.position.set(0, -0.044, 0.04); group.add(trig);
    // side-folding skeleton stock
    mesh(octaZ(0.034, 0.05, 0.03, 0.007, 0.007, 0.002), dm, 0, 0.0, 0.14, group);
    mesh(cylZ(0.0065, 0.0065, 0.2, 10), m, -0.014, 0.014, 0.25, group);
    mesh(cylZ(0.0065, 0.0065, 0.2, 10), m, 0.014, 0.014, 0.25, group);
    mesh(bx(0.036, 0.01, 0.2), m, 0, -0.03, 0.24, group);
    mesh(octaZ(0.042, 0.11, 0.022, 0.008, 0.010, 0.002), gloveMat, 0, -0.012, 0.356, group);
    bolt.add(mesh(bx(0.005, 0.014, 0.05), silverMetal, 0, 0, 0));
    bolt.position.set(0.0225, 0.014, 0.002);
    group.add(bolt);
    laserOrigin.position.set(-0.03, 0.01, -0.3);
    supportGrip.set(0, -0.045, -0.235);
    addAimpointMicro(-0.04, 0.0515);
    hipPos = new THREE.Vector3(0.19, -0.185, -0.46);
    adsTargetZ = -0.5;
  } else if (id === 'vector') {
    // ---------- KRISS Vector: Super-V angled receiver, vented shroud, grip-mounted magazine
    mesh(octaZ(0.046, 0.070, 0.2, 0.010, 0.012, 0.002), p, 0, 0.0, -0.01, group);
    mesh(octaZ(0.040, 0.030, 0.27, 0.008, 0.008, 0.002), dm, 0, 0.028, -0.04, group);
    addSplitPicatinny(group, 0.09, -0.19, 0.043, m);
    mesh(octaZ(0.040, 0.044, 0.125, 0.010, 0.010, 0.002), dm, 0, 0.014, -0.205, group);
    for (let v = 0; v < 5; v++) { mesh(bx(0.042, 0.008, 0.012), p, 0, 0.026, -0.165 - v * 0.022, group); mesh(bx(0.009, 0.032, 0.012), p, 0.0205, 0.014, -0.165 - v * 0.022, group); mesh(bx(0.009, 0.032, 0.012), p, -0.0205, 0.014, -0.165 - v * 0.022, group); }
    mesh(cylZ(0.0105, 0.0105, 0.1, 14), m, 0, 0.014, -0.29, group);
    mesh(cylZ(0.0185, 0.0185, 0.15, 24), dm, 0, 0.014, -0.33, group);
    mesh(cylZ(0.0195, 0.0195, 0.02, 24), m, 0, 0.014, -0.262, group);
    mesh(cylZ(0.0188, 0.0165, 0.012, 24), m, 0, 0.014, -0.41, group);
    muzzle.position.set(0, 0.014, -0.418);
    // extended grip housing the 33-round magazine, angled like the real Vector
    const vgrip = mesh(octaZ(0.036, 0.118, 0.056, 0.008, 0.006, 0.002), p, 0, -0.082, 0.04, group);
    vgrip.rotation.x = 0.2;
    mag.position.set(0, -0.12, 0.058);
    mesh(makeCurvedMagGeo(0.024, 0.040, 0.06, -0.05, 2), dm, 0, 0, 0, mag);
    mesh(octaZ(0.030, 0.012, 0.052, 0.005, 0.003, 0.001), fdePolymer, 0, -0.062, 0.0, mag);
    group.add(mag);
    const vtrig = new THREE.Mesh(new THREE.TorusGeometry(0.01, 0.0022, 6, 10, Math.PI * 0.8), silverMetal);
    vtrig.rotation.y = Math.PI / 2; vtrig.rotation.z = 0.6; vtrig.position.set(0, -0.042, -0.012); group.add(vtrig);
    // folding foregrip + hinged stock tube with cheek rest
    mesh(octaZ(0.024, 0.072, 0.030, 0.006, 0.005, 0.002), p, 0, -0.056, -0.15, group).rotation.x = 0.1;
    mesh(octaZ(0.028, 0.044, 0.05, 0.006, 0.006, 0.002), dm, 0, 0.012, 0.108, group);
    mesh(cylZ(0.0075, 0.0075, 0.17, 10), m, -0.014, 0.016, 0.2, group);
    mesh(cylZ(0.0075, 0.0075, 0.17, 10), m, 0.014, 0.016, 0.2, group);
    mesh(octaZ(0.04, 0.1, 0.022, 0.008, 0.01, 0.002), gloveMat, 0, 0.0, 0.29, group);
    bolt.add(mesh(bx(0.005, 0.014, 0.046), silverMetal, 0, 0, 0));
    bolt.position.set(0.0225, 0.022, -0.04);
    group.add(bolt);
    laserOrigin.position.set(-0.03, 0.016, -0.2);
    supportGrip.set(0, -0.058, -0.15);
    addAimpointMicro(-0.03, 0.0475);
    hipPos = new THREE.Vector3(0.175, -0.165, -0.4);
    adsTargetZ = -0.44;
  } else if (id === 'm249') {
    // ---------- M249 SAW: heavy receiver, hinged feed cover, belt-fed ammo box, shrouded barrel, folded bipod
    mesh(octaZ(0.058, 0.082, 0.30, 0.012, 0.014, 0.0025), dm, 0, -0.004, 0.0, group);
    mesh(octaZ(0.052, 0.024, 0.24, 0.010, 0.008, 0.0015), m, 0, 0.056, -0.005, group);
    mesh(bx(0.054, 0.006, 0.02), p, 0, 0.069, 0.1, group);
    addSplitPicatinny(group, 0.115, -0.135, 0.0685, m);
    mesh(octaZ(0.040, 0.036, 0.07, 0.008, 0.008, 0.002), dm, 0.0, 0.012, 0.185, group);
    // feed tray latch, charging handle (right side), ejection port
    mesh(bx(0.006, 0.016, 0.05), silverMetal, 0.031, 0.01, 0.01, group);
    mesh(bx(0.012, 0.012, 0.036), m, 0.034, 0.036, 0.09, group);
    // barrel w/ perforated heat shield + gas regulator + flash hider
    mesh(cylZ(0.0125, 0.0125, 0.58, 22), m, 0, 0.014, -0.45, group);
    mesh(octaZ(0.040, 0.040, 0.22, 0.010, 0.010, 0.002), dm, 0, 0.014, -0.28, group);
    for (let v = 0; v < 5; v++) { mesh(bx(0.042, 0.006, 0.024), p, 0, 0.026, -0.2 - v * 0.04, group); mesh(bx(0.006, 0.026, 0.024), p, 0.0205, 0.012, -0.2 - v * 0.04, group); }
    mesh(octaZ(0.026, 0.028, 0.05, 0.006, 0.006, 0.001), m, 0, 0.0, -0.41, group);
    mesh(cylZ(0.0165, 0.0145, 0.058, 22), dm, 0, 0.014, -0.76, group);
    for (let i = 0; i < 4; i++) mesh(bx(0.036, 0.007, 0.007), p, 0, 0.014, -0.77 + i * 0.012, group);
    muzzle.position.set(0, 0.014, -0.796);
    // folded bipod
    for (const s of [-1, 1]) mesh(cylZ(0.0055, 0.0055, 0.2, 8), m, s * 0.024, -0.036, -0.52, group);
    // ammo box + 200-round belt (this group is the animated 'magazine')
    mag.position.set(0, -0.115, -0.012);
    mesh(octaZ(0.082, 0.1, 0.14, 0.010, 0.012, 0.002), tex.crateOlive, 0, 0, 0, mag);
    mesh(bx(0.086, 0.012, 0.145), dm, 0, 0.055, 0, mag);
    for (let i = 0; i < 7; i++) {
      const b = mesh(cylZ(0.0038, 0.0038, 0.034, 8), brassMat, 0.032 - i * 0.0006, 0.06 + i * 0.011, -0.004, mag);
      b.rotation.y = Math.PI / 2;
      mesh(bx(0.036, 0.004, 0.006), silverMetal, 0.032 - i * 0.0006, 0.0645 + i * 0.011, -0.004, mag);
    }
    group.add(mag);
    // pistol grip, trigger guard, skeletonised stock
    const grip = mesh(octaZ(0.034, 0.1, 0.046, 0.007, 0.006, 0.002), p, 0, -0.096, 0.1, group);
    grip.rotation.x = 0.28;
    mesh(bx(0.01, 0.004, 0.05), p, 0, -0.066, 0.06, group);
    mesh(octaZ(0.040, 0.046, 0.18, 0.008, 0.008, 0.002), p, 0, 0.0, 0.26, group);
    mesh(cylZ(0.006, 0.006, 0.17, 8), m, 0, -0.034, 0.26, group);
    mesh(octaZ(0.046, 0.12, 0.024, 0.008, 0.01, 0.002), gloveMat, 0, -0.01, 0.365, group);
    bolt.add(mesh(cylZ(0.006, 0.006, 0.04, 8), silverMetal, 0, 0, 0));
    bolt.position.set(0.036, 0.036, 0.09);
    group.add(bolt);
    laserOrigin.position.set(-0.04, 0.01, -0.3);
    supportGrip.set(0, -0.05, -0.29);
    addEotechHolo(-0.02, 0.0735);
    hipPos = new THREE.Vector3(0.2, -0.2, -0.5);
    adsTargetZ = -0.56;
  } else if (id === 'mk14') {
    // ---------- MK14 EBR: full rail quad handguard, 20rd steel mag, adjustable chassis stock, prism scope
    mesh(octaZ(0.048, 0.062, 0.25, 0.011, 0.012, 0.002), m, 0, 0.004, 0.02, group);
    mesh(octaZ(0.052, 0.054, 0.34, 0.012, 0.012, 0.002), dm, 0, 0.004, -0.275, group);
    for (let v = 0; v < 6; v++) { mesh(bx(0.054, 0.008, 0.022), p, 0, 0.012, -0.15 - v * 0.05, group); mesh(bx(0.008, 0.036, 0.022), p, 0.0265, 0.004, -0.15 - v * 0.05, group); mesh(bx(0.008, 0.036, 0.022), p, -0.0265, 0.004, -0.15 - v * 0.05, group); }
    addSplitPicatinny(group, 0.14, -0.445, 0.0305, m);
    mesh(cylZ(0.0125, 0.0125, 0.5, 22), m, 0, 0.004, -0.55, group);
    mesh(cylZ(0.0165, 0.0165, 0.07, 22), dm, 0, 0.004, -0.78, group);
    for (let i = 0; i < 4; i++) mesh(bx(0.036, 0.008, 0.008), p, 0, 0.004, -0.76 - i * 0.014, group);
    muzzle.position.set(0, 0.004, -0.822);
    // magazine
    mag.position.set(0, -0.056, -0.012);
    mesh(makeCurvedMagGeo(0.026, 0.066, 0.14, 0.12, 4), dm, 0, 0, 0, mag);
    for (let r = 0; r < 3; r++) mesh(bx(0.028, 0.003, 0.064), m, 0, -0.03 - r * 0.034, -0.002, mag);
    group.add(mag);
    const grip = mesh(octaZ(0.032, 0.104, 0.046, 0.007, 0.006, 0.002), fdePolymer, 0, -0.092, 0.092, group);
    grip.rotation.x = 0.28;
    const trig = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0024, 6, 12, Math.PI * 0.85), silverMetal);
    trig.rotation.y = Math.PI / 2; trig.rotation.z = 0.6; trig.position.set(0, -0.046, 0.056); group.add(trig);
    // chassis stock: aluminium rails, adjustable cheek riser w/ thumbwheel, rubber buttpad
    mesh(octaZ(0.040, 0.056, 0.2, 0.009, 0.009, 0.002), dm, 0, -0.002, 0.25, group);
    mesh(octaZ(0.044, 0.026, 0.15, 0.008, 0.007, 0.002), fdePolymer, 0, 0.04, 0.26, group);
    mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 12), m, 0.026, 0.03, 0.2, group);
    mesh(octaZ(0.042, 0.115, 0.024, 0.008, 0.01, 0.002), gloveMat, 0, -0.012, 0.372, group);
    bolt.add(mesh(bx(0.005, 0.016, 0.054), silverMetal, 0, 0, 0));
    bolt.position.set(0.025, 0.012, 0.04);
    group.add(bolt);
    laserOrigin.position.set(-0.03, 0.01, -0.3);
    supportGrip.set(0, -0.048, -0.26);
    addPrismScope(-0.02, 0.0345);
    hipPos = new THREE.Vector3(0.19, -0.19, -0.47);
    adsTargetZ = -0.5;
  } else if (id === 'deagle') {
    // ---------- Desert Eagle: massive slide, triangular barrel, slab grip
    const slide = new THREE.Group();
    bolt.add(slide);
    mesh(octaZ(0.032, 0.046, 0.285, 0.008, 0.009, 0.0015), m, 0, 0.024, -0.04, slide);
    for (let i = 0; i < 7; i++) mesh(bx(0.033, 0.036, 0.0035), dm, 0, 0.024, 0.062 + i * 0.0075, slide); // rear serrations
    mesh(bx(0.0345, 0.016, 0.062), p, 0, 0.034, -0.045, slide); // ejection port
    mesh(octaZ(0.016, 0.01, 0.02, 0.003, 0.002, 0.0005), m, 0, 0.0505, 0.068, slide); // rear sight block
    mesh(bx(0.0035, 0.008, 0.006), p, -0.0055, 0.0545, 0.068, slide);
    mesh(bx(0.0035, 0.008, 0.006), p, 0.0055, 0.0545, 0.068, slide);
    mesh(bx(0.006, 0.01, 0.012), m, 0, 0.0525, -0.17, slide);
    mesh(new THREE.SphereGeometry(0.0022, 8, 6), new THREE.MeshBasicMaterial({ color: 0xf8f4ea }), 0, 0.0585, -0.17, slide);
    group.add(bolt);
    // frame, barrel w/ triangular shroud, muzzle crown
    mesh(octaZ(0.030, 0.034, 0.255, 0.007, 0.008, 0.0015), dm, 0, -0.012, -0.03, group);
    mesh(octaZ(0.022, 0.026, 0.1, 0.006, 0.007, 0.001), m, 0, 0.012, -0.2, group);
    mesh(cylZ(0.0145, 0.0135, 0.016, 20), m, 0, 0.012, -0.254, group);
    muzzle.position.set(0, 0.012, -0.268);
    addSplitPicatinny(group, -0.1, -0.24, 0.0475, m);
    // slab grip + trigger guard + hammer
    const grip = mesh(octaZ(0.036, 0.1, 0.054, 0.008, 0.007, 0.002), p, 0, -0.07, 0.07, group);
    grip.rotation.x = 0.16;
    for (let i = 0; i < 5; i++) mesh(bx(0.037, 0.003, 0.05), dm, 0, -0.048 - i * 0.017, 0.073 + i * 0.003, group);
    const tg = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0028, 6, 14, Math.PI * 1.1), m);
    tg.rotation.y = Math.PI / 2; tg.rotation.z = 0.9; tg.position.set(0, -0.034, 0.024); group.add(tg);
    mesh(bx(0.006, 0.014, 0.006), silverMetal, 0, 0.008, 0.108, group);
    mag.position.set(0, -0.116, 0.078);
    mesh(octaZ(0.03, 0.026, 0.044, 0.005, 0.004, 0.001), dm, 0, 0, 0, mag);
    group.add(mag);
    sightPos.set(0, 0.0545, 0.068);
    rightGrip.set(0, -0.058, 0.064);
    supportGrip.set(-0.01, -0.092, 0.03);
    hipPos = new THREE.Vector3(0.12, -0.115, -0.3);
    adsTargetZ = -0.32;
  } else if (id === 'glock') {
    // ---------- G18 machine pistol: serrated slide with comp cuts, extended 33rd mag, auto selector
    const slide = new THREE.Group();
    bolt.add(slide);
    mesh(octaZ(0.028, 0.036, 0.195, 0.007, 0.007, 0.0015), m, 0, 0.024, -0.03, slide);
    for (let i = 0; i < 6; i++) { mesh(bx(0.029, 0.03, 0.003), dm, 0, 0.024, 0.036 + i * 0.0065, slide); mesh(bx(0.029, 0.03, 0.003), dm, 0, 0.024, -0.085 + i * 0.0065, slide); }
    mesh(bx(0.012, 0.004, 0.032), p, 0, 0.0425, -0.115, slide); // compensator slots
    mesh(bx(0.006, 0.01, 0.014), m, 0, 0.046, 0.058, slide);
    mesh(bx(0.0035, 0.007, 0.007), p, -0.005, 0.0515, 0.058, slide);
    mesh(bx(0.0035, 0.007, 0.007), p, 0.005, 0.0515, 0.058, slide);
    mesh(bx(0.005, 0.009, 0.01), m, 0, 0.0475, -0.118, slide);
    mesh(new THREE.SphereGeometry(0.0019, 8, 6), new THREE.MeshBasicMaterial({ color: 0x4ade80 }), 0, 0.0525, -0.118, slide);
    mesh(bx(0.007, 0.012, 0.016), silverMetal, 0.0155, 0.01, 0.07, slide); // auto selector switch
    group.add(bolt);
    mesh(octaZ(0.030, 0.028, 0.17, 0.007, 0.007, 0.0015), p, 0, -0.0035, -0.02, group);
    mesh(bx(0.0105, 0.006, 0.05), dm, 0, -0.022, -0.075, group); // accessory rail
    mesh(cylZ(0.0075, 0.0075, 0.012, 14), m, 0, 0.024, -0.137, group);
    muzzle.position.set(0, 0.024, -0.145);
    const grip = mesh(octaZ(0.032, 0.092, 0.052, 0.008, 0.007, 0.002), p, 0, -0.058, 0.052, group);
    grip.rotation.x = 0.14;
    for (let i = 0; i < 6; i++) mesh(bx(0.033, 0.0025, 0.046), dm, 0, -0.04 - i * 0.012, 0.054 + i * 0.002, group);
    const tg = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0026, 6, 14, Math.PI * 1.1), p);
    tg.rotation.y = Math.PI / 2; tg.rotation.z = 0.9; tg.position.set(0, -0.026, 0.0); group.add(tg);
    mag.position.set(0, -0.12, 0.052);
    mesh(octaZ(0.026, 0.07, 0.036, 0.005, 0.005, 0.001), dm, 0, 0.0, 0, mag);
    mesh(octaZ(0.03, 0.01, 0.042, 0.005, 0.003, 0.001), p, 0, -0.036, 0, mag);
    group.add(mag);
    sightPos.set(0, 0.0515, 0.058);
    rightGrip.set(0, -0.052, 0.048);
    supportGrip.set(-0.01, -0.086, 0.018);
    laserOrigin.position.set(-0.02, -0.02, -0.1);
    hipPos = new THREE.Vector3(0.115, -0.11, -0.28);
    adsTargetZ = -0.3;
  } else if (id === 'ax50') {
    // AX-50 .50 BMG Anti-Materiel Precision Rifle
    const chassisOlive = new THREE.MeshStandardMaterial({ color: 0x4b5338, roughness: 0.56, metalness: 0.28, normalMap: polyN, roughnessMap: rough });

    // 1. Machined Octagonal Billet Receiver & Slotted KeySlot Forend Shroud
    mesh(octaZ(0.054, 0.068, 0.24, 0.012, 0.012, 0.002), chassisOlive, 0, -0.008, 0.01, group);
    mesh(octaZ(0.050, 0.052, 0.32, 0.014, 0.014, 0.002), chassisOlive, 0, 0.004, -0.26, group);
    for (let s = 0; s < 5; s++) {
      mesh(bx(0.052, 0.011, 0.036), p, 0, 0.006, -0.14 - s * 0.056, group);
    }
    addSplitPicatinny(group, 0.11, -0.41, 0.030, m);

    // 2. Heavy Fluted Free-Float .50 BMG Barrel + 3-Baffle Arrowhead Tank Muzzle Brake
    mesh(cylZ(0.0165, 0.0135, 0.56, 22), m, 0, 0.010, -0.50, group);
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2;
      mesh(cylZ(0.0025, 0.002, 0.34, 6), dm, Math.cos(a) * 0.0145, 0.010 + Math.sin(a) * 0.0145, -0.56, group);
    }
    // Iconic 3-chamber arrowhead muzzle brake with side ports
    const brake = new THREE.Group();
    brake.position.set(0, 0.010, -0.805);
    group.add(brake);
    mesh(octaZ(0.062, 0.038, 0.098, 0.010, 0.008, 0.002), dm, 0, 0, 0, brake);
    for (const bz of [-0.028, 0, 0.028]) {
      mesh(bx(0.066, 0.022, 0.014), p, 0, 0, bz, brake); // dark gas vent chambers
    }
    muzzle.position.set(0, 0.010, -0.86);

    // 3. Folding Notched Bipod with Coil Springs & Rubber Feet
    for (const side of [-1, 1]) {
      mesh(cylZ(0.0055, 0.0055, 0.22, 10), dm, side * 0.026, -0.034, -0.48, group);
      mesh(cylZ(0.0075, 0.0075, 0.04, 10), silverMetal, side * 0.020, -0.026, -0.39, group); // return spring
      mesh(cylZ(0.009, 0.008, 0.024, 10), gloveMat, side * 0.026, -0.034, -0.595, group);  // rubber foot
    }

    // 4. Stamped Steel .50 BMG Box Magazine (`mag`) + Oversized Tactical Bolt Handle (`bolt`)
    mag.position.set(0, -0.098, -0.055);
    mesh(octaZ(0.032, 0.125, 0.102, 0.005, 0.004, 0.0015), dm, 0, 0, 0, mag);
    for (const rz of [-0.028, 0, 0.028]) {
      mesh(bx(0.035, 0.095, 0.005), m, 0, 0, rz, mag);
    }
    mesh(octaZ(0.036, 0.014, 0.108, 0.005, 0.003, 0.001), p, 0, -0.065, 0, mag);
    group.add(mag);

    bolt.position.set(0.026, 0.012, 0.035);
    bolt.add(mesh(cylZ(0.008, 0.008, 0.09, 12), silverMetal, 0, 0, 0));
    const boltArm = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.038, 8), m, 0.018, -0.008, 0.028);
    boltArm.rotation.z = -1.15;
    bolt.add(boltArm);
    bolt.add(mesh(new THREE.SphereGeometry(0.010, 12, 10), p, 0.034, -0.016, 0.028));
    group.add(bolt);

    // 5. Skeletonized Precision Buttstock with Cheekpiece Thumbwheels & Rear Monopod
    const grip = mesh(octaZ(0.034, 0.106, 0.046, 0.007, 0.006, 0.002), p, 0, -0.095, 0.108, group);
    grip.rotation.x = 0.28;
    mesh(octaZ(0.044, 0.042, 0.24, 0.009, 0.009, 0.002), chassisOlive, 0, 0.002, 0.25, group);
    mesh(octaZ(0.038, 0.028, 0.18, 0.007, 0.007, 0.002), chassisOlive, 0, -0.056, 0.26, group); // lower strut
    mesh(octaZ(0.046, 0.030, 0.145, 0.010, 0.008, 0.002), p, 0, 0.036, 0.245, group); // adjustable cheek riser
    mesh(octaZ(0.048, 0.125, 0.026, 0.008, 0.010, 0.002), gloveMat, 0, -0.024, 0.382, group);

    // 6. Schmidt & Bender PM II 6-24x56 Telescopic Rifle Scope with Knurled Marked Turrets
    const scopeY = 0.096;
    const scope = new THREE.Group();
    scope.position.set(0, scopeY, -0.04);
    group.add(scope);
    baseOptics.push(scope);

    // 34mm main tube + tapered objective bell + sunshade + ocular eyepiece
    mesh(cylZ(0.0175, 0.0175, 0.22, 24), dm, 0, 0, 0, scope);
    mesh(cylZ(0.033, 0.018, 0.085, 28), dm, 0, 0, -0.145, scope);
    mesh(cylZ(0.034, 0.034, 0.065, 28), m, 0, 0, -0.215, scope); // sunshade
    mesh(cylZ(0.018, 0.025, 0.065, 24), dm, 0, 0, 0.135, scope);
    mesh(cylZ(0.0265, 0.0265, 0.020, 24), p, 0, 0, 0.172, scope); // rubberized eyepiece ring

    const lensMat = new THREE.MeshStandardMaterial({ color: 0x0b2530, roughness: 0.04, metalness: 0.92, envMap: tex.envMap });
    mesh(new THREE.CircleGeometry(0.031, 24), lensMat, 0, 0, -0.248, scope);
    const rearGlass = mesh(new THREE.CircleGeometry(0.022, 24), lensMat, 0, 0, 0.183, scope);
    rearGlass.rotation.y = Math.PI;

    // Dual-ring Spuhr cantilever mount with level bubble & hex bolts
    mesh(bx(0.042, 0.016, 0.145), chassisOlive, 0, -0.052, 0, scope);
    for (const zz of [-0.055, 0.055]) {
      mesh(octaZ(0.048, 0.046, 0.026, 0.010, 0.010, 0.001), m, 0, -0.016, zz, scope);
      mesh(new THREE.TorusGeometry(0.019, 0.0045, 8, 22), m, 0, 0, zz, scope);
    }

    // Knurled elevation, windage & left parallax turrets with white degree graduations
    const turretMat = new THREE.MeshStandardMaterial({ map: turretTex!, roughness: 0.42, metalness: 0.65 });
    mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.026, 20), turretMat, 0, 0.028, -0.008, scope);
    const windTurret = mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.024, 18), turretMat, 0.027, 0, -0.008, scope);
    windTurret.rotation.z = -Math.PI / 2;
    const paraTurret = mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 18), turretMat, -0.026, 0, -0.008, scope);
    paraTurret.rotation.z = Math.PI / 2;

    supportGrip.set(0, -0.046, -0.25);
    sightPos.set(0, scopeY, -0.04);
    hipPos = new THREE.Vector3(0.19, -0.19, -0.45);
    adsTargetZ = -0.26;
  }

  // ===================== ATTACHMENTS =====================
  // Additive visible attachment housing + attachment-driven physics anchors.
  if (attach) {
    const sightAnchor = sightPos.clone();

    // ---- Sight override (hide built-in optic, mount replacement) ----
    if (attach.sight && attach.sight !== 'default') {
      baseOptics.forEach((o) => { o.visible = false; });
      baseOptics.length = 0;
      reticleMat = undefined;
      const mount = (x: number, y: number, z: number) => { const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); return g; };
      const rearIron = (parent: THREE.Object3D) => { mesh(bx(0.006, 0.016, 0.008), dm, 0, 0.008, 0, parent); mesh(bx(0.002, 0.005, 0.008), fdePolymer, 0, 0.010, -0.005, parent); };
      if (attach.sight === 'iron') {
        const rear = mount(0, sightAnchor.y + 0.004, sightAnchor.z);
        rearIron(rear);
        const front = mount(0, sightAnchor.y + 0.004, muzzle.position.z + 0.055);
        mesh(bx(0.005, 0.017, 0.008), dm, 0, 0.006, 0, front);
        mesh(bx(0.002, 0.006, 0.007), new THREE.MeshBasicMaterial({ color: 0x3dff6a }), 0, 0.011, -0.004, front);
      } else if (attach.sight === 'reddot') {
        addAimpointMicro(sightAnchor.z, sightAnchor.y - 0.027);
      } else if (attach.sight === 'holo') {
        addEotechHolo(sightAnchor.z, sightAnchor.y - 0.032);
      } else if (attach.sight === 'acog') {
        const holder = mount(0, sightAnchor.y - 0.004, sightAnchor.z);
        // Flat 2.5x prism body with side windows + lens
        mesh(octaZ(0.040, 0.022, 0.082, 0.005, 0.004, 0.001), dm, 0, 0.011, 0, holder);
        mesh(bx(0.042, 0.008, 0.024), m, 0, 0.011, 0.022, holder);
        mesh(bx(0.042, 0.008, 0.024), m, 0, 0.011, -0.024, holder);
        const lens = mesh(new THREE.CircleGeometry(0.0075, 18), new THREE.MeshPhysicalMaterial({ color: 0x9fd4e8, roughness: 0.05, metalness: 0.55, transparent: true, opacity: 0.35, emissive: 0x1d4e5f, emissiveIntensity: 0.4 }), 0, 0.016, -0.0385, holder);
        lens.rotation.x = Math.PI / 2;
        reticleMat = new THREE.MeshBasicMaterial({ map: dotT, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
        const rp = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.022), reticleMat);
        rp.position.set(0, 0.011, 0);
        holder.add(rp);
      } else if (attach.sight === 'scope') {
        addPrismScope(sightAnchor.z, sightAnchor.y - 0.036);
      }
    }

    // ---- Muzzle add-on ----
    if (attach.muzzle && attach.muzzle !== 'default') {
      const mz = muzzle.position.clone();
      if (attach.muzzle === 'compensator') {
        mesh(bx(0.036, 0.020, 0.052), dm, 0, 0, mz.z - 0.028, group);
        for (const side of [-1, 1]) {
          mesh(bx(0.002, 0.013, 0.032), p, side * 0.020, 0, mz.z - 0.024, group);
        }
        mesh(bx(0.040, 0.006, 0.014), m, 0, 0.012, mz.z - 0.028, group);
        muzzle.position.z = mz.z - 0.052;
      } else if (attach.muzzle === 'flashhider') {
        mesh(cylZ(0.017, 0.0155, 0.05, 16), dm, 0, 0, mz.z - 0.025, group);
        for (let i = 0; i < 3; i++) mesh(cylZ(0.0195, 0.0195, 0.0045, 16), m, 0, 0, mz.z - 0.012 - i * 0.014, group);
        muzzle.position.z = mz.z - 0.05;
      } else if (attach.muzzle === 'silencer') {
        mesh(cylZ(0.020, 0.020, 0.17, 20), fdePolymer, 0, 0, mz.z - 0.085, group);
        for (let i = 0; i < 5; i++) mesh(cylZ(0.0206, 0.0206, 0.005, 20), m, 0, 0, mz.z - 0.02 - i * 0.032, group);
        mesh(cylZ(0.0205, 0.018, 0.016, 20), dm, 0, 0, mz.z - 0.172, group);
        muzzle.position.z = mz.z - 0.172;
      }
    }

    // ---- Underbarrel add-on ----
    const underY = supportGrip.y + 0.018;
    if (attach.underbarrel === 'foregrip') {
      const grip2 = mesh(octaZ(0.024, 0.062, 0.034, 0.006, 0.005, 0.0015), fdePolymer, 0, underY - 0.02, supportGrip.z, group);
      grip2.rotation.x = 0.22;
    } else if (attach.underbarrel === 'rail') {
      mesh(bx(0.018, 0.004, 0.096), dm, 0, underY, supportGrip.z, group);
      mesh(bx(0.0045, 0.007, 0.096), m, -0.009, underY + 0.005, supportGrip.z, group);
      mesh(bx(0.0045, 0.007, 0.096), m, 0.009, underY + 0.005, supportGrip.z, group);
      for (let i = 0; i < 5; i++) mesh(bx(0.016, 0.004, 0.008), p, 0, underY + 0.001, supportGrip.z - 0.044 + i * 0.022, group);
    } else if (attach.underbarrel === 'flashlight') {
      const sg = supportGrip;
      mesh(cylZ(0.012, 0.012, 0.078, 14), dm, 0, underY - 0.002, sg.z - 0.018, group);
      mesh(cylZ(0.0142, 0.0125, 0.024, 14), m, 0, underY - 0.002, sg.z - 0.062, group);
      mesh(new THREE.CircleGeometry(0.010, 12), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, underY - 0.002, sg.z - 0.077, group);
    }

    // ---- Barrel extension ----
    if (attach.barrel === 'extended') {
      const mz = muzzle.position.clone();
      mesh(cylZ(0.011, 0.011, 0.15, 14), m, 0, 0, mz.z - 0.075, group);
      mesh(cylZ(0.0125, 0.0125, 0.012, 14), dm, 0, 0, mz.z - 0.148, group);
      muzzle.position.z = mz.z - 0.15;
    }
  }

  group.add(muzzle);
  group.add(laserOrigin);

  const { supportArm, rightArm } = buildArmRig(supportGrip, rightGrip, operatorCamo, cust.armor);
  group.add(supportArm);
  group.add(rightArm);

  const adsPos = new THREE.Vector3(-sightPos.x, -sightPos.y, adsTargetZ - sightPos.z);
  if (id === 'ax50') {
    adsPos.set(0, -0.13, -0.32);
  }

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  return { group, muzzle, mag, bolt, supportArm, rightArm, sightPos, adsPos, hipPos, reticleMat, laserOrigin };
}

// Detailed world-space weapons held by enemy soldiers (point along +Z so soldier forward is +Z)
export function buildEnemyGun(kind: 'rifle' | 'smg' | 'lmg' | 'sniper', tex: TextureSet) {
  const g = new THREE.Group();
  const m = tex.gunMetal;
  const dm = tex.darkMetal;
  const poly = tex.gunPolymer;
  const wood = tex.wood;
  let muzzleZ = 0.58;

  if (kind === 'lmg') {
    // PKM / M249 Squad Automatic Weapon with ammo box & brass bullet belt!
    mesh(octaZ(0.076, 0.095, 0.40, 0.012, 0.012, 0.002), dm, 0, 0.005, 0.02, g);
    mesh(bx(0.068, 0.022, 0.26), m, 0, 0.058, 0.02, g); // top feed tray cover
    mesh(cylZ(0.016, 0.014, 0.50, 12), m, 0, 0.022, 0.44, g); // heavy barrel
    mesh(cylZ(0.012, 0.012, 0.36, 10), dm, 0, -0.012, 0.38, g); // gas cylinder
    mesh(cylZ(0.022, 0.018, 0.07, 10), dm, 0, 0.022, 0.70, g); // flash hider
    // Carry handle + folded bipod + skeleton stock
    mesh(bx(0.018, 0.055, 0.08), poly, 0.02, 0.08, 0.18, g);
    mesh(cylZ(0.006, 0.006, 0.26, 6), dm, -0.028, -0.04, 0.46, g);
    mesh(cylZ(0.006, 0.006, 0.26, 6), dm, 0.028, -0.04, 0.46, g);
    mesh(octaZ(0.045, 0.11, 0.24, 0.008, 0.010, 0.002), wood, 0, -0.02, -0.29, g);
    // 200-round olive box mag + brass cartridge belt strip!
    mesh(bx(0.11, 0.13, 0.13), tex.crateOlive, 0, -0.11, 0.08, g);
    const belt = mesh(bx(0.075, 0.09, 0.045), brassMat, 0.045, -0.02, 0.08, g);
    belt.rotation.z = 0.32;
    muzzleZ = 0.74;
  } else if (kind === 'sniper') {
    // SVD Dragunov Marksman Rifle with PSO-1 Scope & Thumbhole Wood Stock
    mesh(octaZ(0.046, 0.064, 0.32, 0.008, 0.008, 0.002), dm, 0, 0, 0.02, g);
    mesh(octaZ(0.044, 0.052, 0.26, 0.008, 0.008, 0.002), wood, 0, 0.004, 0.29, g); // vented wood handguard
    mesh(cylZ(0.010, 0.009, 0.56, 10), m, 0, 0.016, 0.54, g); // long barrel
    mesh(cylZ(0.014, 0.012, 0.08, 10), dm, 0, 0.016, 0.84, g); // slotted flash hider
    mesh(bx(0.026, 0.095, 0.075), dm, 0, -0.07, 0.08, g); // 10rd steel mag
    // PSO-1 scope
    mesh(cylZ(0.020, 0.018, 0.25, 12), dm, 0, 0.072, 0.02, g);
    mesh(cylZ(0.024, 0.020, 0.06, 12), m, 0, 0.072, 0.15, g);
    // Skeletonized wood stock
    mesh(bx(0.038, 0.036, 0.28), wood, 0, 0.008, -0.26, g);
    mesh(bx(0.036, 0.032, 0.26), wood, 0, -0.055, -0.25, g);
    mesh(bx(0.040, 0.115, 0.035), wood, 0, -0.022, -0.39, g);
    muzzleZ = 0.88;
  } else if (kind === 'smg') {
    // Compact MP5 / AKS-74U Spec-Ops SMG with Suppressor
    mesh(octaZ(0.046, 0.068, 0.28, 0.008, 0.008, 0.002), poly, 0, 0, 0.02, g);
    mesh(cylZ(0.020, 0.020, 0.18, 12), poly, 0, 0.012, 0.24, g); // handguard
    mesh(cylZ(0.018, 0.018, 0.18, 12), dm, 0, 0.016, 0.40, g);   // suppressor
    const smgMag = mesh(makeCurvedMagGeo(0.022, 0.036, 0.16, -0.32, 4), dm, 0, -0.03, 0.11, g);
    void smgMag;
    mesh(bx(0.032, 0.09, 0.042), poly, 0, -0.065, -0.04, g).rotation.x = -0.25;
    mesh(bx(0.038, 0.09, 0.03), poly, 0, -0.01, -0.24, g);
    mesh(cylZ(0.006, 0.006, 0.16, 6), dm, 0, 0.015, -0.16, g);
    muzzleZ = 0.50;
  } else {
    // Classic AKM / AK-47 Assault Rifle (curved banana mag, wood furniture, gas block & front sight triangle!)
    mesh(octaZ(0.046, 0.066, 0.28, 0.008, 0.010, 0.002), dm, 0, 0, 0.02, g);
    mesh(octaZ(0.046, 0.048, 0.19, 0.008, 0.008, 0.002), wood, 0, -0.004, 0.24, g); // wood lower handguard
    mesh(cylZ(0.015, 0.015, 0.16, 10), wood, 0, 0.026, 0.23, g); // wood gas tube cover
    mesh(cylZ(0.010, 0.009, 0.30, 10), m, 0, 0.008, 0.46, g);    // barrel
    mesh(cylZ(0.008, 0.008, 0.12, 8), dm, 0, 0.026, 0.36, g);    // gas tube + angled gas block
    mesh(bx(0.012, 0.042, 0.022), dm, 0, 0.028, 0.56, g);        // iconic AK front sight tower
    // Curved 30-round steel banana magazine curving forward (+Z)
    const akMag = mesh(makeCurvedMagGeo(0.026, 0.056, 0.185, -0.46, 5), dm, 0, -0.03, 0.09, g);
    void akMag;
    const akGrip = mesh(bx(0.030, 0.095, 0.042), wood, 0, -0.068, -0.04, g);
    akGrip.rotation.x = -0.28;
    const akStock = mesh(octaZ(0.042, 0.082, 0.23, 0.008, 0.010, 0.002), wood, 0, -0.022, -0.22, g);
    akStock.rotation.x = 0.14;
    muzzleZ = 0.62;
  }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, muzzleZ);
  g.add(muzzle);
  return { group: g, muzzle };
}
