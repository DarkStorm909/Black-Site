import * as THREE from 'three';
import { TextureSet } from './textures';
import { WeaponId } from './types';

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
function cylZ(r1: number, r2: number, len: number, seg = 20) {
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

function makeReticleTexture(kind: 'holo' | 'dot' | 'none'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = '#ff2a1a';
  ctx.fillStyle = '#ff2a1a';
  if (kind === 'holo') {
    ctx.shadowColor = '#ff3010';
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
    ctx.shadowColor = '#ff3010';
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

let holoTex: THREE.CanvasTexture | null = null;
let dotTex: THREE.CanvasTexture | null = null;
let watchTex: THREE.CanvasTexture | null = null;
let turretTex: THREE.CanvasTexture | null = null;

let stippleTex: THREE.CanvasTexture | null = null;
function getStipple() {
  if (stippleTex) return stippleTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 9000; i++) {
    const v = 90 + Math.random() * 80;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
  }
  for (let i = 0; i < 220; i++) {
    const v = 100 + Math.random() * 60;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 20 + Math.random() * 40, 1);
  }
  stippleTex = new THREE.CanvasTexture(c);
  stippleTex.wrapS = stippleTex.wrapT = THREE.RepeatWrapping;
  stippleTex.repeat.set(3, 3);
  return stippleTex;
}

const fdePolymer = new THREE.MeshStandardMaterial({ color: 0xffffff, map: null, roughness: 0.80, metalness: 0.06 });
const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.86 });
const gloveSuedeMat = new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.92 }); // tan/grey tactical palm & finger panels
const gloveKnuckle = new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.42, metalness: 0.35 });
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x584f3b, roughness: 0.94 });
const sleeveCamo = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90 });
const woodFurniture = new THREE.MeshStandardMaterial({ color: 0x7b4f2f, roughness: 0.62, metalness: 0.04 });
export function applyWeaponTextureRefs(tex: TextureSet, skinId: string) {
  // Wire HD textures to shared weapon materials & live weapon skin
  const { WEAPON_SKINS } = require('./config') as typeof import('./config');
  const skin = WEAPON_SKINS.find(x => x.id === skinId) || WEAPON_SKINS[0];
  tex.weaponMetal.map = tex.gunmetalHD.map;
  tex.weaponMetal.normalMap = tex.gunmetalHD.normalMap;
  tex.weaponMetal.roughnessMap = tex.gunmetalHD.roughnessMap;
  tex.weaponPolymer.map = tex.polymerHD.map;
  tex.weaponPolymer.normalMap = tex.polymerHD.normalMap;
  tex.weaponFde.map = tex.polymerHD.map;
  tex.weaponFde.normalMap = tex.polymerHD.normalMap;
  fdePolymer.map = tex.weaponFde.map;
  fdePolymer.normalMap = tex.weaponFde.normalMap;
  fdePolymer.color.set(skin.secondary);
  sleeveCamo.color.set(tex.sleeveMatColor || new THREE.Color(0xd8d2c5));
  woodFurniture.map = tex.wood.map;
  woodFurniture.normalMap = tex.wood.normalMap;
  [tex.weaponMetal, tex.weaponPolymer, tex.weaponFde, fdePolymer, sleeveCamo, woodFurniture].forEach(mm => { mm.needsUpdate = true; });
}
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

function buildArmRig(supportGrip: THREE.Vector3, rightGrip: THREE.Vector3, camoTexture: THREE.Texture | null) {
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

  return { supportArm, rightArm };
}

function selectorLever(parent: THREE.Object3D, x: number, y: number, z: number, mat: THREE.Material, dot: THREE.Material) {
  mesh(cylZ(0.004, 0.004, 0.006, 8), mat, x, y, z, parent).rotation.y = Math.PI / 2;
  mesh(bx(0.004, 0.005, 0.020), mat, x - 0.002, y + 0.004, z - 0.006, parent);
  mesh(bx(0.002, 0.003, 0.004), dot, x - 0.004, y + 0.011, z + 0.005, parent);
}

export function buildWeaponModel(id: WeaponId, tex: TextureSet): WeaponModel {
  const group = new THREE.Group();
  const bumpT = getStipple();
  const m = tex.weaponMetal;
  const p = tex.weaponPolymer;
  const dm = new THREE.MeshStandardMaterial({ color: 0x262a30, map: tex.gunmetalHD.map, normalMap: tex.gunmetalHD.normalMap, roughness: 0.38, metalness: 0.82, envMap: tex.envMap, envMapIntensity: 1.0 });

  if (!holoTex) { holoTex = makeReticleTexture('holo'); holoTex.colorSpace = THREE.SRGBColorSpace; }
  if (!dotTex) { dotTex = makeReticleTexture('dot'); dotTex.colorSpace = THREE.SRGBColorSpace; }
  if (!turretTex) turretTex = makeScopeTurretTex();

  const mag = new THREE.Group();
  const bolt = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const laserOrigin = new THREE.Object3D();
  let supportGrip = new THREE.Vector3(0, -0.05, -0.24);
  let sightPos = new THREE.Vector3(0, 0.075, -0.06);
  let hipPos = new THREE.Vector3(0.19, -0.185, -0.46);
  let adsTargetZ = -0.50;
  let reticleMat: THREE.MeshBasicMaterial | undefined;

  // EOTech EXPS3 Sculpted Holographic Sight
  const addEotechHolo = (zPos: number, yPos: number) => {
    const holder = new THREE.Group();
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

    reticleMat = new THREE.MeshBasicMaterial({ map: holoTex!, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    const reticlePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.035), reticleMat);
    reticlePlane.position.set(0, 0.032, 0);
    holder.add(reticlePlane);
    sightPos.set(0, yPos + 0.032, zPos);
  };

  // Aimpoint Micro T-2 Tubular Red Dot on Skeletonized Riser (for MP7)
  const addAimpointMicro = (zPos: number, yPos: number) => {
    const holder = new THREE.Group();
    holder.position.set(0, yPos, zPos);
    group.add(holder);

    // Skeletonized riser mount
    mesh(octaZ(0.032, 0.014, 0.048, 0.005, 0.003, 0.001), dm, 0, 0.007, 0, holder);
    // Hollow tubular optic body (outer barrel + thin inner aperture ring, open center!)
    const tubeOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.054, 24, 1, true), m);
    tubeOuter.rotation.x = Math.PI / 2;
    tubeOuter.position.set(0, 0.027, 0);
    holder.add(tubeOuter);
    const tubeInner = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.054, 24, 1, true), p);
    tubeInner.material.side = THREE.BackSide;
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

    reticleMat = new THREE.MeshBasicMaterial({ map: dotTex!, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    const reticlePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.024), reticleMat);
    reticlePlane.position.set(0, 0.027, 0);
    holder.add(reticlePlane);
    sightPos.set(0, yPos + 0.027, zPos);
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
  } else if (id === 'ax50') {
    // AX-50 .50 BMG Anti-Materiel Precision Rifle
    const chassisOlive = new THREE.MeshStandardMaterial({ color: 0x4b5338, roughness: 0.56, metalness: 0.28, bumpMap: bumpT, bumpScale: 0.001 });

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
  } else if (id === 'ak47') {
    // AK-47 WZ.96 Beryl — Stamped Steel Receiver, Wood Furniture, 90° Gas Block & Curved Banana Mag
    mesh(octaZ(0.046, 0.068, 0.28, 0.008, 0.010, 0.002), m, 0, 0.002, 0.02, group);
    // Top dust cover with stamped rib + rear sight tangent leaf
    mesh(octaZ(0.040, 0.028, 0.24, 0.006, 0.006, 0.0015), dm, 0, 0.042, 0.01, group);
    mesh(bx(0.026, 0.008, 0.095), m, 0, 0.058, 0.04, group);
    // Ejection port + silver bolt carrier
    bolt.add(mesh(bx(0.004, 0.020, 0.062), silverMetal, 0, 0, 0));
    bolt.position.set(0.023, 0.012, -0.01);
    group.add(bolt);
    selectorLever(group, -0.023, -0.016, 0.072, dm, redMarkMat);

    // Wood lower/upper handguards with cooling vents & gas tube
    mesh(octaZ(0.046, 0.048, 0.19, 0.010, 0.010, 0.002), woodFurniture, 0, -0.005, -0.22, group);
    mesh(cylZ(0.014, 0.014, 0.18, 14), woodFurniture, 0, 0.024, -0.22, group);
    for (const sx of [-1, 1]) for (let v = 0; v < 3; v++) mesh(bx(0.004, 0.010, 0.028), p, sx * 0.024, -0.004, -0.28 + v * 0.055, group);
    addSplitPicatinny(group, 0.10, -0.04, 0.056, m);

    // 90-degree gas block, front sight post tower, slanted muzzle brake & cleaning rod
    mesh(octaZ(0.024, 0.030, 0.045, 0.004, 0.004, 0.001), m, 0, 0.014, -0.34, group);
    mesh(cylZ(0.011, 0.010, 0.22, 14), m, 0, 0.012, -0.45, group);
    mesh(bx(0.010, 0.048, 0.020), m, 0, 0.037, -0.52, group); // front sight ears
    mesh(bx(0.003, 0.014, 0.003), p, 0, 0.056, -0.52, group);
    mesh(cylZ(0.014, 0.012, 0.055, 14), dm, 0, 0.012, -0.575, group); // slant brake
    mesh(cylZ(0.003, 0.003, 0.36, 8), silverMetal, 0, -0.022, -0.34, group); // cleaning rod
    muzzle.position.set(0, 0.012, -0.605);

    // Curved 30-round steel banana magazine with ribbed side stamps
    mag.position.set(0, -0.055, -0.02);
    mesh(makeCurvedMagGeo(0.026, 0.056, 0.175, -0.50, 6), dm, 0, 0, 0, mag);
    for (const sx of [-1, 1]) mesh(bx(0.003, 0.11, 0.032), m, sx * 0.013, -0.07, -0.014, mag).rotation.x = -0.15;
    group.add(mag);

    // Wood pistol grip & solid wood stock with steel buttplate
    const wGrip = mesh(octaZ(0.032, 0.098, 0.044, 0.006, 0.006, 0.002), woodFurniture, 0, -0.094, 0.078, group);
    wGrip.rotation.x = 0.30;
    mesh(octaZ(0.040, 0.088, 0.23, 0.008, 0.010, 0.002), woodFurniture, 0, -0.026, 0.225, group).rotation.x = 0.14;
    mesh(octaZ(0.043, 0.105, 0.016, 0.006, 0.008, 0.002), m, 0, -0.032, 0.345, group);
    supportGrip.set(0, -0.042, -0.215);
    addEotechHolo(-0.02, 0.060);
    hipPos = new THREE.Vector3(0.195, -0.19, -0.47);
    adsTargetZ = -0.50;
  } else if (id === 'p90') {
    // FN P90 TR Bullpup — Top Transparent 50rd Mag, Dual-Thumb CQC Reflex & Integrated Laser
    mesh(octaZ(0.058, 0.088, 0.36, 0.018, 0.020, 0.003), p, 0, -0.012, 0.02, group);
    mesh(octaZ(0.052, 0.048, 0.24, 0.010, 0.010, 0.002), dm, 0, 0.040, -0.14, group);
    // Thumbhole carry handle cutout illusion (dark recessed inset + raised arch)
    mesh(bx(0.054, 0.012, 0.18), p, 0, 0.080, 0.09, group);
    for (const sx of [-1, 1]) mesh(bx(0.010, 0.032, 0.18), p, sx * 0.024, 0.062, 0.09, group);
    mesh(bx(0.048, 0.030, 0.010), m, 0, 0.066, 0.175, group);
    // Ejection port downward + silver bolt
    bolt.add(mesh(bx(0.004, 0.014, 0.052), silverMetal, 0, 0, 0));
    bolt.position.set(0.027, -0.028, -0.04);
    group.add(bolt);
    addSplitPicatinny(group, -0.02, -0.25, 0.064, m);

    // Top-mounted translucent 50-round horizontal magazine with visible 5.7mm rounds!
    mag.position.set(0, 0.052, 0.04);
    const magTransMat = new THREE.MeshStandardMaterial({ color: 0x9fb9c8, transparent: true, opacity: 0.42, roughness: 0.18, metalness: 0.1 });
    mesh(bx(0.040, 0.030, 0.255), magTransMat, 0, 0, 0, mag);
    for (let i = 0; i < 10; i++) {
      const r = mesh(cylZ(0.0055, 0.0055, 0.016, 8), brassMat, 0, -0.004, -0.105 + i * 0.023, mag);
      r.rotation.y = Math.PI / 2;
    }
    mesh(bx(0.044, 0.012, 0.022), dm, 0, 0.005, 0.135, mag);
    group.add(mag);

    // Barrel + compact suppressor + tri-lug collar
    mesh(cylZ(0.009, 0.009, 0.13, 14), m, 0, -0.004, -0.26, group);
    mesh(cylZ(0.017, 0.017, 0.12, 18), dm, 0, -0.004, -0.37, group);
    mesh(cylZ(0.018, 0.018, 0.014, 18), m, 0, -0.004, -0.315, group);
    muzzle.position.set(0, -0.004, -0.435);

    // Integrated front laser module + side charging handle
    mesh(octaZ(0.030, 0.022, 0.055, 0.006, 0.005, 0.001), dm, 0, 0.022, -0.23, group);
    laserOrigin.position.set(0, 0.022, -0.262);
    for (const sx of [-1, 1]) mesh(bx(0.008, 0.014, 0.026), dm, sx * 0.031, 0.004, 0.055, group);
    // Rubberized bullpup buttpad & integrated vertical foregrip
    mesh(octaZ(0.052, 0.095, 0.026, 0.010, 0.012, 0.002), p, 0, -0.014, 0.215, group);
    const vfg = mesh(octaZ(0.026, 0.070, 0.030, 0.006, 0.006, 0.002), p, 0, -0.070, -0.17, group);
    vfg.rotation.x = 0.12;
    supportGrip.set(0, -0.068, -0.17);
    addAimpointMicro(-0.12, 0.068);
    hipPos = new THREE.Vector3(0.18, -0.165, -0.41);
    adsTargetZ = -0.46;
  } else if (id === 'mk14') {
    // MK14 EBR MOD 1 — Match Factory Stock, Adjustable Cheek Rest, 8x Scope & 20rd Mag
    mesh(octaZ(0.044, 0.062, 0.22, 0.008, 0.008, 0.002), m, 0, 0.002, 0.02, group);
    mesh(octaZ(0.044, 0.052, 0.25, 0.008, 0.008, 0.002), tex.gunPolymer, 0, 0.004, -0.21, group); // EBR chassis forend
    for (let v = 0; v < 4; v++) mesh(bx(0.046, 0.010, 0.032), p, 0, 0.004, -0.30 + v * 0.056, group);
    addSplitPicatinny(group, 0.10, -0.33, 0.033, m);
    bolt.add(mesh(cylZ(0.006, 0.006, 0.06, 10), silverMetal, 0, 0, 0));
    bolt.position.set(0.023, 0.010, 0.02);
    group.add(bolt);

    // Match-grade fluted 7.62 barrel + SureFire muzzle brake
    mesh(cylZ(0.0105, 0.010, 0.44, 18), m, 0, 0.012, -0.47, group);
    mesh(cylZ(0.015, 0.013, 0.052, 16), dm, 0, 0.012, -0.705, group);
    muzzle.position.set(0, 0.012, -0.735);

    // 20-round box mag
    mag.position.set(0, -0.086, -0.02);
    mesh(octaZ(0.028, 0.13, 0.080, 0.006, 0.005, 0.002), dm, 0, 0, 0, mag);
    mesh(octaZ(0.032, 0.014, 0.086, 0.004, 0.002, 0.001), p, 0, -0.066, 0, mag);
    group.add(mag);

    // Ugg boots / precision adjustable EBR stock with cheek riser & monopod
    mesh(octaZ(0.036, 0.098, 0.046, 0.007, 0.006, 0.002), p, 0, -0.095, 0.088, group).rotation.x = 0.28;
    mesh(octaZ(0.046, 0.050, 0.26, 0.010, 0.010, 0.002), p, 0, -0.014, 0.235, group);
    mesh(octaZ(0.050, 0.028, 0.16, 0.008, 0.008, 0.002), p, 0, 0.026, 0.215, group);
    mesh(octaZ(0.048, 0.118, 0.024, 0.008, 0.010, 0.002), gloveMat, 0, -0.024, 0.372, group);

    // 8x Variable Scope with knurled elevation/windage turrets & sunshade
    const sy = 0.095;
    const sc = new THREE.Group();
    sc.position.set(0, sy, -0.02); group.add(sc);
    mesh(cylZ(0.016, 0.016, 0.20, 20), dm, 0, 0, 0, sc);
    mesh(cylZ(0.030, 0.017, 0.075, 22), dm, 0, 0, -0.13, sc);
    mesh(cylZ(0.031, 0.031, 0.048, 22), m, 0, 0, -0.19, sc);
    mesh(cylZ(0.017, 0.023, 0.055, 20), dm, 0, 0, 0.12, sc);
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x0c2530, roughness: 0.05, metalness: 0.92, envMap: tex.envMap });
    mesh(new THREE.CircleGeometry(0.028, 22), lensMat, 0, 0, -0.215, sc);
    for (const zz of [-0.05, 0.05]) {
      mesh(bx(0.050, 0.022, 0.026), m, 0, -0.028, zz, sc);
      mesh(new THREE.TorusGeometry(0.017, 0.004, 8, 18), m, 0, 0, zz, sc);
    }
    const tMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, map: tex.knurlHD.map, normalMap: tex.knurlHD.normalMap, roughness: 0.4, metalness: 0.8 });
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.024, 16), tMat, 0, 0.026, -0.01, sc);
    mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 16), tMat, 0.024, 0, -0.01, sc).rotation.z = -Math.PI / 2;
    supportGrip.set(0, -0.048, -0.22);
    sightPos.set(0, sy, -0.02);
    hipPos = new THREE.Vector3(0.19, -0.185, -0.46);
    adsTargetZ = -0.34;
  } else if (id === 'rpg') {
    // RPG-7V2 — Green Fiberglass Launch Tube, PG-7VL Rocket, Wooden Pistol Grips & Optical Sight
    const oliveTube = new THREE.MeshStandardMaterial({ color: 0x4a5536, map: tex.polymerHD.map, normalMap: tex.polymerHD.normalMap, roughness: 0.62, metalness: 0.25 });
    mesh(cylZ(0.029, 0.029, 0.88, 22), oliveTube, 0, 0.014, -0.20, group); // main launch tube
    // Tapered warhead flare at front + venturi nozzle at rear
    mesh(cylZ(0.052, 0.030, 0.18, 22), oliveTube, 0, 0.014, -0.72, group);
    mesh(cylZ(0.058, 0.058, 0.012, 22), m, 0, 0.014, -0.81, group);
    mesh(cylZ(0.032, 0.044, 0.16, 20), dm, 0, 0.014, 0.31, group); // venturi cone
    // PG-7VL HEAT rocket protruding past muzzle with nose fuze & yellow hazard band
    mesh(cylZ(0.043, 0.043, 0.20, 20), tex.crateOlive, 0, 0.014, -0.86, group);
    mesh(new THREE.ConeGeometry(0.043, 0.16, 20), m, 0, 0.014, -1.04, group).rotation.x = -Math.PI / 2;
    mesh(cylZ(0.044, 0.044, 0.025, 20), tex.barrelRed, 0, 0.014, -0.94, group);
    muzzle.position.set(0, 0.014, -1.12);

    // Heat shield wrapping mid-tube + rear & front wooden pistol grips + trigger mechanism
    mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.24, 18, 1, true, 0, Math.PI), woodFurniture, 0, 0.014, -0.38, group).rotation.x = Math.PI / 2;
    const g1 = mesh(octaZ(0.034, 0.10, 0.040, 0.006, 0.006, 0.002), woodFurniture, 0, -0.070, 0.10, group);
    g1.rotation.x = 0.25;
    const g2 = mesh(octaZ(0.034, 0.095, 0.040, 0.006, 0.006, 0.002), woodFurniture, 0, -0.068, -0.42, group);
    g2.rotation.x = -0.18;
    mesh(bx(0.012, 0.012, 0.08), m, 0, -0.042, -0.18, group);

    // Side-mounted 2.5x optical sight + folding iron ladder sight
    mesh(cylZ(0.014, 0.014, 0.11, 14), dm, -0.052, 0.062, -0.12, group);
    mesh(bx(0.010, 0.036, 0.018), dm, -0.034, 0.038, -0.12, group);
    mesh(bx(0.006, 0.042, 0.020), m, 0.0, 0.055, -0.66, group);
    supportGrip.set(0, -0.06, -0.42);
    sightPos.set(0, 0.014, -0.12);
    hipPos = new THREE.Vector3(0.21, -0.16, -0.36);
    adsTargetZ = -0.36;
  }

  group.add(muzzle);
  group.add(laserOrigin);

  const camoTex = tex.camoDesert.map;
  const { supportArm, rightArm } = buildArmRig(supportGrip, new THREE.Vector3(0, -0.088, 0.072), camoTex);
  group.add(supportArm);
  group.add(rightArm);

  const adsPos = new THREE.Vector3(-sightPos.x, -sightPos.y, adsTargetZ - sightPos.z);
  if (id === 'ax50') {
    adsPos.set(0, -0.13, -0.32);
  } else if (id === 'mk14') {
    adsPos.set(0, -0.10, -0.30);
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
