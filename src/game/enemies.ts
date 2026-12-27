import * as THREE from 'three';
import { TextureSet } from './textures';
import { buildEnemyGun } from './weapons';
import { WorldData, hasLineOfSight, isCircleBlocked, getGroundHeightAt, resolvePlayerCollision } from './world';

export type EnemyKind = 'rifleman' | 'rusher' | 'juggernaut' | 'marksman';

export const ENEMY_META: Record<EnemyKind, { label: string; hp: number; speed: number; score: number; gun: 'rifle' | 'smg' | 'lmg' | 'sniper'; scale: number }> = {
  rifleman: { label: 'INSURGENT', hp: 100, speed: 2.75, score: 100, gun: 'rifle', scale: 1.0 },
  rusher: { label: 'SHOCK TROOPER', hp: 88, speed: 4.35, score: 125, gun: 'smg', scale: 0.98 },
  juggernaut: { label: 'JUGGERNAUT', hp: 420, speed: 1.65, score: 400, gun: 'lmg', scale: 1.22 },
  marksman: { label: 'MARKSMAN', hp: 95, speed: 2.5, score: 175, gun: 'sniper', scale: 1.0 },
};

export interface EnemyContext {
  world: WorldData;
  playerPos: THREE.Vector3; // feet position
  playerSpeed: number;
  time: number;
  dt: number;
  enemyDamageMult: number;
  accuracyMult: number;
  levelScale: number;
  enemies: Enemy[];
  onFire: (e: Enemy, muzzleWorld: THREE.Vector3, targetWorld: THREE.Vector3, damageMult: number, isLmg?: boolean) => void;
  onMelee: (damage: number) => void;
  onLaserState?: () => void;
}

// Helper: beveled extruded rounded rectangle along Z, centered at origin
function bevelPlateGeo(w: number, h: number, d: number, ch = 0.03, bev = 0.012): THREE.BufferGeometry {
  const hw = w / 2 - bev, hh = h / 2 - bev;
  const c = Math.min(ch, hw * 0.6, hh * 0.6);
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh);
  s.lineTo(hw - c, -hh);
  s.lineTo(hw, -hh + c);
  s.lineTo(hw, hh - c);
  s.lineTo(hw - c, hh);
  s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c);
  s.lineTo(-hw, -hh + c);
  s.closePath();
  const inner = Math.max(0.008, d - bev * 2);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: inner,
    bevelEnabled: true,
    bevelThickness: bev,
    bevelSize: bev,
    bevelSegments: 2,
  });
  g.translate(0, 0, -inner / 2);
  g.computeVertexNormals();
  return g;
}

// Anatomical sculpted V-tapered torso via LatheGeometry scaled elliptically (y: 0..0.54)
function buildTorsoGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.125, 0.02),
    new THREE.Vector2(0.132, 0.12),
    new THREE.Vector2(0.146, 0.26),
    new THREE.Vector2(0.158, 0.40),
    new THREE.Vector2(0.142, 0.49),
    new THREE.Vector2(0.068, 0.53), // base of neck
    new THREE.Vector2(0.01, 0.54),
  ];
  const g = new THREE.LatheGeometry(pts, 18);
  g.scale(1.38, 1.0, 0.90);
  g.computeVertexNormals();
  return g;
}

// Anatomical sculpted head with jaw/chin taper & cranial dome (center around y=0.12)
function buildHeadGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.005, 0.00), // chin bottom
    new THREE.Vector2(0.062, 0.022), // jawline
    new THREE.Vector2(0.088, 0.065), // cheeks
    new THREE.Vector2(0.098, 0.115), // temples / brow
    new THREE.Vector2(0.102, 0.165), // cranium
    new THREE.Vector2(0.086, 0.210),
    new THREE.Vector2(0.045, 0.235),
    new THREE.Vector2(0.005, 0.242),
  ];
  const g = new THREE.LatheGeometry(pts, 18);
  g.scale(0.96, 1.0, 1.08);
  g.computeVertexNormals();
  return g;
}

// Merged 3D Ghillie foliage strips draped over hood, shoulders & flowing cape (single draw call!)
function buildGhillieMantleGeo(): THREE.BufferGeometry {
  const verts: number[] = [];
  const norms: number[] = [];
  const uvs: number[] = [];

  const addStrip = (origin: THREE.Vector3, dir: THREE.Vector3, width: number, len: number, droop: number) => {
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const mid = origin.clone().addScaledVector(dir, len * 0.52);
    mid.y -= droop * 0.38;
    const tip = origin.clone().addScaledVector(dir, len);
    tip.y -= droop;

    const p0L = origin.clone().addScaledVector(side, -width * 0.5);
    const p0R = origin.clone().addScaledVector(side, width * 0.5);
    const p1L = mid.clone().addScaledVector(side, -width * 0.42);
    const p1R = mid.clone().addScaledVector(side, width * 0.42);

    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      for (const [pt, u, v] of [[a, 0, 0], [b, 1, 0.5], [c, 0.5, 1]] as [THREE.Vector3, number, number][]) {
        verts.push(pt.x, pt.y, pt.z);
        norms.push(n.x, n.y, n.z);
        uvs.push(u, v);
      }
    };
    pushTri(p0L, p0R, p1R);
    pushTri(p0L, p1R, p1L);
    pushTri(p1L, p1R, tip);
  };

  // Gravity-draped shoulder & back cape foliage strips (relative to torso origin y=0.98)
  for (let i = 0; i < 48; i++) {
    const t = i / 47;
    const ang = Math.PI + (t - 0.5) * Math.PI * 1.50 + Math.sin(i * 7.3) * 0.10;
    const row = i % 4;
    const rx = 0.21 + (row === 0 ? 0.02 : 0.01);
    const rz = 0.15 + row * 0.015;
    const oy = 0.46 - row * 0.105;
    const orig = new THREE.Vector3(Math.sin(ang) * rx, oy, Math.cos(ang) * rz);
    const outDir = new THREE.Vector3(Math.sin(ang) * 0.18, -0.92, Math.cos(ang) * 0.18).normalize();
    addStrip(orig, outDir, 0.068, 0.22 + (i % 3) * 0.05, 0.08);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

function buildGhillieHoodStripsGeo(): THREE.BufferGeometry {
  const verts: number[] = [];
  const norms: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < 24; i++) {
    const ang = Math.PI + ((i / 23) - 0.5) * Math.PI * 1.62;
    const orig = new THREE.Vector3(Math.sin(ang) * 0.128, 0.17 + (i % 2) * 0.035, Math.cos(ang) * 0.132);
    const tip = new THREE.Vector3(Math.sin(ang) * 0.162, 0.01 - (i % 3) * 0.025, Math.cos(ang) * 0.165);
    const side = new THREE.Vector3(-Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(0.034);
    const a = orig.clone().sub(side), b = orig.clone().add(side);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(tip, a)).normalize();
    verts.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z);
    norms.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    uvs.push(0, 0, 1, 0, 0.5, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

let sharedGeos: Record<string, THREE.BufferGeometry> | null = null;
let sharedMats: {
  goggleLens: THREE.MeshStandardMaterial;
  amberGoggle: THREE.MeshStandardMaterial;
  nvgGlow: THREE.MeshStandardMaterial;
  visorGlow: THREE.MeshStandardMaterial;
  fastHelmet: THREE.MeshStandardMaterial;
  juggHelmet: THREE.MeshStandardMaterial;
  shellRed: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  agalBlack: THREE.MeshStandardMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
} | null = null;

function getSharedAssets() {
  if (!sharedGeos) {
    const thigh = new THREE.CylinderGeometry(0.092, 0.072, 0.44, 14);
    thigh.scale(0.94, 1, 1.08);
    const shin = new THREE.CylinderGeometry(0.070, 0.052, 0.41, 14);
    shin.scale(0.94, 1, 1.06);
    const bootToe = new THREE.CapsuleGeometry(0.055, 0.12, 6, 12);
    bootToe.rotateX(Math.PI / 2);
    bootToe.scale(1.06, 0.82, 1.0);

    const goggleCurve = new THREE.CylinderGeometry(0.118, 0.118, 0.052, 16, 1, false, -0.78, 1.56);
    const juggVisor = new THREE.CylinderGeometry(0.168, 0.165, 0.105, 18, 1, false, -0.95, 1.90);
    const gorget = new THREE.CylinderGeometry(0.20, 0.25, 0.13, 18, 1, true);

    sharedGeos = {
      torso: buildTorsoGeo(),
      pelvis: new THREE.SphereGeometry(0.175, 14, 10),
      belt: new THREE.CylinderGeometry(0.188, 0.192, 0.055, 16),
      vestCore: bevelPlateGeo(0.41, 0.38, 0.27, 0.05, 0.016),
      sapiPlate: bevelPlateGeo(0.28, 0.31, 0.035, 0.05, 0.008),
      strap: bevelPlateGeo(0.075, 0.16, 0.22, 0.015, 0.006),
      pouch: bevelPlateGeo(0.085, 0.135, 0.055, 0.012, 0.006),
      magTop: new THREE.BoxGeometry(0.062, 0.045, 0.026),
      frag: new THREE.SphereGeometry(0.030, 10, 8),
      pack: bevelPlateGeo(0.32, 0.36, 0.16, 0.045, 0.018),
      packPocket: bevelPlateGeo(0.25, 0.18, 0.06, 0.03, 0.010),
      bedroll: new THREE.CylinderGeometry(0.062, 0.062, 0.34, 12),
      holster: bevelPlateGeo(0.065, 0.16, 0.095, 0.012, 0.006),
      canteen: new THREE.CylinderGeometry(0.045, 0.042, 0.14, 10),
      head: buildHeadGeo(),
      neck: new THREE.CylinderGeometry(0.058, 0.068, 0.10, 12),
      nose: new THREE.ConeGeometry(0.018, 0.042, 6),
      ear: new THREE.SphereGeometry(0.022, 8, 6),
      shemaghNeck: new THREE.CylinderGeometry(0.088, 0.115, 0.078, 14),
      helmetMich: new THREE.SphereGeometry(0.132, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      helmetRim: new THREE.TorusGeometry(0.128, 0.009, 6, 20),
      chinStrap: new THREE.BoxGeometry(0.010, 0.105, 0.012),
      nvgMount: new THREE.BoxGeometry(0.040, 0.040, 0.022),
      nvgTube: new THREE.CylinderGeometry(0.017, 0.019, 0.068, 12),
      nvgLens: new THREE.CircleGeometry(0.015, 12),
      earCup: new THREE.CylinderGeometry(0.042, 0.042, 0.030, 12),
      respirator: bevelPlateGeo(0.12, 0.09, 0.08, 0.025, 0.010),
      filterPod: new THREE.CylinderGeometry(0.026, 0.028, 0.032, 10),
      goggles: goggleCurve,
      juggHelmet: new THREE.SphereGeometry(0.152, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
      juggVisor,
      gorget,
      pauldron: bevelPlateGeo(0.10, 0.20, 0.21, 0.03, 0.012),
      groinApron: bevelPlateGeo(0.25, 0.21, 0.035, 0.04, 0.008),
      thighArmor: bevelPlateGeo(0.128, 0.21, 0.038, 0.025, 0.007),
      deltoid: new THREE.SphereGeometry(0.078, 12, 10),
      limbSeg: new THREE.CylinderGeometry(0.048, 0.058, 1.0, 12),
      elbowPad: new THREE.SphereGeometry(0.052, 10, 8),
      hand: bevelPlateGeo(0.075, 0.082, 0.088, 0.018, 0.008),
      hipJoint: new THREE.SphereGeometry(0.086, 10, 8),
      thigh,
      cargoPocket: bevelPlateGeo(0.045, 0.15, 0.12, 0.012, 0.006),
      kneePad: bevelPlateGeo(0.115, 0.125, 0.045, 0.03, 0.010),
      kneeStrap: new THREE.CylinderGeometry(0.074, 0.074, 0.028, 12),
      shin,
      bootShaft: new THREE.CylinderGeometry(0.058, 0.064, 0.13, 12),
      bootToe,
      bootSole: bevelPlateGeo(0.118, 0.036, 0.265, 0.035, 0.005),
      shell: new THREE.CylinderGeometry(0.009, 0.009, 0.048, 8),
      ghillieMantle: buildGhillieMantleGeo(),
      ghillieHood: buildGhillieHoodStripsGeo(),
    };
  }
  if (!sharedMats) {
    sharedMats = {
      goggleLens: new THREE.MeshStandardMaterial({ color: 0x0f1820, roughness: 0.08, metalness: 0.92 }),
      amberGoggle: new THREE.MeshStandardMaterial({ color: 0xd9731e, roughness: 0.14, metalness: 0.78, emissive: 0x2c1002 }),
      nvgGlow: new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 1.9, roughness: 0.15 }),
      visorGlow: new THREE.MeshStandardMaterial({ color: 0xff5518, emissive: 0xff3b08, emissiveIntensity: 2.0, roughness: 0.25 }),
      fastHelmet: new THREE.MeshStandardMaterial({ color: 0x282b2e, roughness: 0.68, metalness: 0.18 }),
      juggHelmet: new THREE.MeshStandardMaterial({ color: 0x353b31, roughness: 0.42, metalness: 0.52 }),
      shellRed: new THREE.MeshStandardMaterial({ color: 0xb9221a, roughness: 0.45 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xcfa24a, roughness: 0.28, metalness: 0.88 }),
      agalBlack: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 }),
      hazardYellow: new THREE.MeshStandardMaterial({ color: 0xd8a622, roughness: 0.6 }),
    };
  }
  return { G: sharedGeos, M: sharedMats };
}

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
// Connects two 3D points cleanly with a tapered cylindrical limb segment
function addLimbSegment(geo: THREE.BufferGeometry, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, radiusScale: number, parent: THREE.Object3D) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.scale.set(radiusScale, len, radiusScale);
  m.quaternion.setFromUnitVectors(_upAxis, dir.normalize());
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}

export class Enemy {
  public id: number;
  public kind: EnemyKind;
  public label: string;
  public root: THREE.Group;
  public model: THREE.Group; // rotates on death fall
  public torso: THREE.Group;
  public headGroup: THREE.Group;
  public legL: THREE.Group;
  public legR: THREE.Group;
  public shinL: THREE.Group;
  public shinR: THREE.Group;
  public weaponPivot: THREE.Group;
  private muzzleObj: THREE.Object3D;

  public pos: THREE.Vector3; // feet
  public yaw: number = 0;
  public hp: number;
  public maxHp: number;
  public alive = true;
  public scoreValue: number;
  public baseSpeed: number;
  public scaleFactor: number;

  private walkPhase = Math.random() * 10;
  private flinchTimer = 0;
  private deathTime = 0;
  private deathFallDir = -1;
  private hitFlash = 0;
  public lastDamagedByExplosion = false;
  public stunTimer = 0;

  // AI state
  private hasLOS = false;
  private losTimer = 0;
  private losOffset: number;
  private losLostTime = 0;
  private lastKnown = new THREE.Vector3();
  private flankTarget = new THREE.Vector3();
  private hasFlank = false;
  private strafeDir = 1;
  private strafeTimer = 1.5;
  private attackCooldown = 1.0;
  private aimDelay = 0.5;
  private burstLeft = 0;
  private shotTimer = 0;
  private meleeCooldown = 0;
  private rangePref: [number, number];

  // Marksman laser telegraph
  private laserMesh: THREE.Mesh;
  private laserMat: THREE.MeshBasicMaterial;
  private sniperAiming = false;
  private sniperAimT = 0;
  private sniperAimTarget = new THREE.Vector3();

  public constructor(id: number, kind: EnemyKind, spawn: THREE.Vector3, levelScale: number, healthMult: number, tex: TextureSet, scene: THREE.Scene) {
    this.id = id;
    this.kind = kind;
    const meta = ENEMY_META[kind];
    this.label = meta.label;
    this.maxHp = Math.round(meta.hp * healthMult * levelScale);
    this.hp = this.maxHp;
    this.baseSpeed = meta.speed * (1 + Math.min(0.45, (levelScale - 1) * 0.18));
    this.scoreValue = meta.score;
    this.scaleFactor = meta.scale;
    this.pos = spawn.clone();
    this.yaw = Math.atan2(-spawn.x, -spawn.z);
    this.lastKnown.copy(spawn);
    this.losOffset = (id % 10) * 0.014;
    this.losTimer = Math.random() * 0.12;
    this.attackCooldown = 0.9 + Math.random() * 1.4;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;

    this.rangePref = kind === 'rusher' ? [3.5, 9] : kind === 'juggernaut' ? [9, 20] : kind === 'marksman' ? [30, 56] : [13, 27];

    const { G, M } = getSharedAssets();
    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    this.root.scale.setScalar(meta.scale);
    this.model = new THREE.Group();
    this.root.add(this.model);

    const uniformMat = kind === 'rusher' ? tex.camoUrban : kind === 'marksman' ? tex.camoGhillie : tex.camoDesert;
    const gearWebMat = kind === 'juggernaut' ? tex.vestHeavy : kind === 'rusher' ? tex.corduraBlack : kind === 'marksman' ? tex.corduraOlive : tex.corduraCoyote;
    const bootMat = kind === 'rusher' || kind === 'juggernaut' ? tex.rubber : tex.leatherBoot;
    const padMat = kind === 'rifleman' ? tex.corduraCoyote : tex.gunPolymer;

    // ---------- 1. Sculpted Pelvis & Tactical Duty Belt ----------
    const pelv = part(G.pelvis, uniformMat, 0, 0.91, 0, this.model);
    pelv.scale.set(1.08, 0.72, 0.84);
    part(G.belt, gearWebMat, 0, 0.97, 0, this.model, false);
    // Belt canteen & rear dump pouch
    part(G.canteen, tex.crateOlive, -0.17, 0.93, -0.11, this.model, false);
    part(G.pouch, gearWebMat, 0.02, 0.93, -0.17, this.model, false);

    // ---------- 2. Anatomical Legs, Cargo Pockets, Contoured Knee Pads & Laced Combat Boots ----------
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.115, 0.90, 0);
      this.model.add(hip);

      part(G.hipJoint, uniformMat, 0, 0, 0, hip, false);
      part(G.thigh, uniformMat, 0, -0.22, 0, hip);
      // Outer thigh cargo pocket
      part(G.cargoPocket, uniformMat, side * 0.076, -0.20, 0.01, hip, false);
      // Drop-leg tactical holster / mag rig on right leg (both legs on rusher)
      if (side === 1 || kind === 'rusher') {
        part(G.holster, gearWebMat, side * 0.088, -0.18, 0.02, hip, false);
      }
      if (kind === 'juggernaut') {
        part(G.thighArmor, tex.vestHeavy, side * 0.02, -0.21, 0.075, hip, false);
      }

      const shinG = new THREE.Group();
      shinG.position.set(0, -0.44, 0);
      hip.add(shinG);

      // Contoured knee pad + elastic strap at knee joint
      part(G.kneePad, padMat, 0, -0.02, 0.068, shinG, false);
      part(G.kneeStrap, tex.rubber, 0, -0.02, 0, shinG, false);
      part(G.shin, uniformMat, 0, -0.21, 0, shinG);
      if (kind === 'juggernaut') {
        part(G.thighArmor, tex.vestHeavy, 0, -0.20, 0.062, shinG, false);
      }

      // Sculpted Laced Combat Boot (ankle shaft + rounded toe vamp + lugged rubber sole)
      part(G.bootShaft, bootMat, 0, -0.37, 0.005, shinG, false);
      part(G.bootToe, bootMat, 0, -0.42, 0.042, shinG);
      part(G.bootSole, tex.rubber, 0, -0.442, 0.040, shinG, false);

      return { hip, shinG };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);
    this.legL = leftLeg.hip;
    this.shinL = leftLeg.shinG;
    this.legR = rightLeg.hip;
    this.shinR = rightLeg.shinG;

    // ---------- 3. Sculpted V-Tapered Torso, Plate Carrier, Pouches, Grenades & Backpack ----------
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.98, 0);
    this.model.add(this.torso);

    part(G.torso, uniformMat, 0, 0, 0, this.torso);
    // Rounded deltoid shoulder caps
    part(G.deltoid, uniformMat, -0.225, 0.43, 0, this.torso);
    part(G.deltoid, uniformMat, 0.225, 0.43, 0, this.torso);

    // Beveled Plate Carrier + Front & Back Ballistic SAPI Plates + Shoulder Straps
    part(G.vestCore, gearWebMat, 0, 0.25, 0.01, this.torso);
    part(G.sapiPlate, kind === 'juggernaut' ? M.juggHelmet : gearWebMat, 0, 0.27, 0.145, this.torso, false);
    part(G.strap, gearWebMat, -0.125, 0.43, 0.02, this.torso, false);
    part(G.strap, gearWebMat, 0.125, 0.43, 0.02, this.torso, false);

    // 3 Front MOLLE Magazine Pouches with rifle mags protruding + 2 Chest Frag Grenades
    for (let i = -1; i <= 1; i++) {
      part(G.pouch, gearWebMat, i * 0.105, 0.17, 0.175, this.torso, false);
      part(G.magTop, tex.darkMetal, i * 0.105, 0.25, 0.175, this.torso, false);
    }
    for (const gx of [-0.13, 0.13]) {
      part(G.frag, tex.crateOlive, gx, 0.34, 0.165, this.torso, false);
    }

    // Assault Backpack + Zippered Admin Pocket + Strapped Bedroll + Radio Whip Antenna
    if (kind === 'juggernaut') {
      // Heavy Steel Ammo Pack + Segmented Flexible Feed Chute curving toward LMG!
      part(bevelPlateGeo(0.42, 0.44, 0.24, 0.04, 0.015), tex.crateOlive, 0, 0.28, -0.25, this.torso);
      for (let s = 0; s < 7; s++) {
        const t = s / 6;
        const ch = part(new THREE.BoxGeometry(0.065, 0.04, 0.075), M.brass, 0.18 + Math.sin(t * Math.PI) * 0.10, 0.14 + t * 0.04, -0.20 + t * 0.42, this.torso, false);
        ch.rotation.y = 0.3;
      }
      // Heavy EOD Gorget Collar + Angled Contoured Ballistic Pauldrons + Hazard Stripe + Groin Blast Apron
      part(G.gorget, tex.vestHeavy, 0, 0.48, 0.01, this.torso);
      for (const side of [-1, 1]) {
        const p1 = part(G.pauldron, tex.vestHeavy, side * 0.255, 0.42, 0.01, this.torso);
        p1.rotation.z = side * 0.32;
        const p2 = part(G.pauldron, M.juggHelmet, side * 0.272, 0.33, 0.01, this.torso);
        p2.scale.set(0.92, 0.78, 0.88);
        p2.rotation.z = side * 0.18;
      }
      part(new THREE.BoxGeometry(0.22, 0.032, 0.01), M.hazardYellow, 0, 0.36, 0.168, this.torso, false);
      const apron = part(G.groinApron, tex.vestHeavy, 0, -0.07, 0.152, this.torso, false);
      apron.rotation.x = -0.08;
    } else {
      const packMat = kind === 'rusher' ? tex.corduraBlack : kind === 'marksman' ? tex.corduraOlive : tex.corduraCoyote;
      part(G.pack, packMat, 0, 0.27, -0.21, this.torso);
      part(G.packPocket, packMat, 0, 0.21, -0.30, this.torso, false);
      const roll = part(G.bedroll, kind === 'marksman' ? tex.camoGhillie : tex.shemaghTan, 0, 0.47, -0.20, this.torso, false);
      roll.rotation.z = Math.PI / 2;
    }

    // Radio whip antenna on rear left shoulder
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.54, 5), tex.darkMetal);
    ant.position.set(-0.16, 0.68, -0.15);
    this.torso.add(ant);

    // Shock Trooper diagonal crimson 12-gauge shell bandolier across chest
    if (kind === 'rusher') {
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const sh = part(G.shell, M.shellRed, -0.13 + t * 0.25, 0.41 - t * 0.16, 0.168, this.torso, false);
        sh.rotation.z = 0.85;
      }
    }

    // Marksman 3D Ghillie Foliage Mantle & Flowing Cape
    if (kind === 'marksman') {
      part(G.ghillieMantle, tex.camoGhillie, 0, 0, 0, this.torso);
    }

    // ---------- 4. Sculpted Head, Facial Features & Class-Distinctive Headgear ----------
    // Head group at y = 0.98 + 0.53 = 1.51 -> head center at 1.63m (exact match with headshot sphere!)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.53, 0.01);
    this.torso.add(this.headGroup);

    part(G.neck, tex.skin, 0, -0.01, -0.005, this.headGroup, false);

    if (kind === 'juggernaut') {
      // Heavy Titanium Altyn / EOD Bomb-Suit Helmet + Curved Ballistic Face-Shield + Glowing Optics Slit
      const jh = part(G.juggHelmet, M.juggHelmet, 0, 0.125, -0.005, this.headGroup);
      jh.scale.set(1.08, 1.12, 1.12);
      // Lower steel chin-bar & curved face shield
      part(G.juggVisor, M.juggHelmet, 0, 0.115, 0.015, this.headGroup, false);
      const glassShield = part(G.goggles, tex.ballisticGlass, 0, 0.125, 0.062, this.headGroup, false);
      glassShield.scale.set(1.38, 1.1, 1.38);
      part(new THREE.BoxGeometry(0.165, 0.018, 0.025), M.visorGlow, 0, 0.128, 0.184, this.headGroup, false);
    } else if (kind === 'marksman') {
      // Ghillie Sniper: Scrim-veiled head + Viper Ghillie Hood + 3D Foliage Strips + Dual-Lens Optics
      part(G.head, tex.balaclava, 0, 0.01, 0, this.headGroup);
      part(G.shemaghNeck, tex.camoGhillie, 0, 0.02, 0, this.headGroup, false);
      const hood = part(G.helmetMich, tex.camoGhillie, 0, 0.135, -0.01, this.headGroup);
      hood.scale.set(1.16, 1.18, 1.22);
      hood.rotation.x = 0.12;
      part(G.ghillieHood, tex.camoGhillie, 0, 0.01, 0, this.headGroup, false);
      // Dual sniper optics / goggles
      for (const lx of [-0.042, 0.042]) {
        const tube = part(G.nvgTube, tex.darkMetal, lx, 0.128, 0.115, this.headGroup, false);
        tube.rotation.x = Math.PI / 2;
        tube.scale.set(1, 0.55, 1);
        part(G.nvgLens, M.amberGoggle, lx, 0.128, 0.136, this.headGroup, false);
      }
    } else if (kind === 'rusher') {
      // Spec-Ops Shock Trooper: Balaclava + FAST High-Cut Helmet + ComTac Headset + Quad-Tube GPNVG-18 NVGs + Respirator!
      part(G.head, tex.balaclava, 0, 0.01, 0, this.headGroup);
      part(G.shemaghNeck, tex.corduraBlack, 0, 0.015, 0, this.headGroup, false);
      const fast = part(G.helmetMich, M.fastHelmet, 0, 0.142, -0.008, this.headGroup);
      fast.scale.set(1.02, 0.96, 1.06);
      // Side ARC rails + velcro patch
      part(new THREE.BoxGeometry(0.275, 0.022, 0.12), tex.corduraCoyote, 0, 0.155, -0.01, this.headGroup, false);
      // Peltor ComTac Headset ear-cups
      for (const ex of [-0.118, 0.118]) {
        const cup = part(G.earCup, tex.corduraCoyote, ex, 0.115, -0.005, this.headGroup, false);
        cup.rotation.z = Math.PI / 2;
      }
      // Half-face respirator mask + twin side filter canisters
      part(G.respirator, tex.gunPolymer, 0, 0.068, 0.088, this.headGroup, false);
      for (const fx of [-0.058, 0.058]) {
        const fp = part(G.filterPod, tex.darkMetal, fx, 0.062, 0.118, this.headGroup, false);
        fp.rotation.x = Math.PI / 2;
        fp.rotation.z = fx < 0 ? 0.4 : -0.4;
      }
      // Panoramic 4-Tube GPNVG-18 Night Vision Goggles with glowing green objective lenses!
      part(G.nvgMount, tex.corduraCoyote, 0, 0.175, 0.132, this.headGroup, false);
      for (const tx of [-0.072, -0.026, 0.026, 0.072]) {
        const yawOff = tx * -1.8;
        const tube = part(G.nvgTube, tex.corduraCoyote, tx, 0.136, 0.142 - Math.abs(tx) * 0.15, this.headGroup, false);
        tube.rotation.set(Math.PI / 2, 0, yawOff);
        const lens = part(G.nvgLens, M.nvgGlow, tx + Math.sin(-yawOff) * 0.037, 0.136, 0.179 - Math.abs(tx) * 0.15, this.headGroup, false);
        lens.rotation.y = -yawOff;
      }
    } else {
      // Insurgent Rifleman: 3 Authentic Sub-Variants (MICH Helmet + Tan Shemagh, Red/White Keffiyeh + Beard + Agal, or Tan Keffiyeh + Amber Goggles)
      const variant = id % 3;
      const shemaghMat = variant === 1 ? tex.shemaghRed : tex.shemaghTan;

      part(G.head, tex.skin, 0, 0.01, 0, this.headGroup);
      const nose = part(G.nose, tex.skin, 0, 0.115, 0.112, this.headGroup, false);
      nose.rotation.x = Math.PI / 2 - 0.2;
      part(G.ear, tex.skin, -0.096, 0.115, -0.005, this.headGroup, false);
      part(G.ear, tex.skin, 0.096, 0.115, -0.005, this.headGroup, false);

      // Snug Keffiyeh neck scarf + draped chest triangle
      part(G.shemaghNeck, shemaghMat, 0, -0.008, 0.006, this.headGroup, false);
      if (variant !== 1) {
        const faceMask = part(G.goggles, shemaghMat, 0, 0.058, -0.008, this.headGroup, false);
        faceMask.scale.set(0.84, 1.05, 0.90);
      } else {
        // Dark full beard & mustache on Variant 1
        const beard = part(G.goggles, M.agalBlack, 0, 0.048, -0.010, this.headGroup, false);
        beard.scale.set(0.82, 0.95, 0.88);
      }

      if (variant === 0) {
        part(G.helmetMich, tex.kevlarHelmet, 0, 0.138, -0.004, this.headGroup);
        const rim = part(G.helmetRim, tex.gunPolymer, 0, 0.142, -0.004, this.headGroup, false);
        rim.rotation.x = Math.PI / 2 + 0.08;
        part(G.chinStrap, tex.corduraCoyote, -0.094, 0.095, 0.025, this.headGroup, false).rotation.z = 0.22;
        part(G.chinStrap, tex.corduraCoyote, 0.094, 0.095, 0.025, this.headGroup, false).rotation.z = -0.22;
        part(G.nvgMount, tex.darkMetal, 0, 0.192, 0.124, this.headGroup, false);
        part(G.goggles, M.goggleLens, 0, 0.130, 0.006, this.headGroup, false);
      } else if (variant === 1) {
        const cowl = part(G.helmetMich, tex.shemaghRed, 0, 0.136, -0.008, this.headGroup);
        cowl.scale.set(1.04, 1.06, 1.08);
        const agal = part(G.helmetRim, M.agalBlack, 0, 0.192, -0.008, this.headGroup, false);
        agal.scale.setScalar(0.86);
        agal.rotation.x = Math.PI / 2 - 0.06;
        const shades = part(G.goggles, M.goggleLens, 0, 0.128, 0.004, this.headGroup, false);
        shades.scale.set(0.88, 0.56, 0.92);
      } else {
        const cowl = part(G.helmetMich, tex.shemaghTan, 0, 0.136, -0.006, this.headGroup);
        cowl.scale.set(1.03, 1.05, 1.06);
        part(G.goggles, M.amberGoggle, 0, 0.130, 0.006, this.headGroup, false);
      }
    }

    // ---------- 5. Weapon Pivot, Cross-Chest Ready Stance & Connected Two-Bone Arms ----------
    this.weaponPivot = new THREE.Group();
    this.weaponPivot.position.set(0, 0.40, 0.10);
    this.torso.add(this.weaponPivot);

    const gunInfo = buildEnemyGun(meta.gun, tex);
    gunInfo.group.position.set(0.095, -0.035, 0.22);
    gunInfo.group.rotation.y = -0.18; // natural tactical cross-chest ready angle!
    this.weaponPivot.add(gunInfo.group);
    this.muzzleObj = gunInfo.muzzle;
    gunInfo.muzzle.position.set(0, 0.02, gunInfo.muzzle.position.z);

    const armRadius = kind === 'juggernaut' ? 1.18 : 1.0;
    const rShoulder = new THREE.Vector3(0.225, 0.03, -0.09);
    const rElbow = new THREE.Vector3(0.23, -0.10, 0.06);
    const rWrist = new THREE.Vector3(0.11, -0.08, 0.20);
    addLimbSegment(G.limbSeg, uniformMat, rShoulder, rElbow, armRadius, this.weaponPivot);
    part(G.elbowPad, padMat, rElbow.x, rElbow.y, rElbow.z + 0.01, this.weaponPivot, false);
    addLimbSegment(G.limbSeg, uniformMat, rElbow, rWrist, armRadius * 0.86, this.weaponPivot);
    part(G.hand, tex.rubber, 0.105, -0.075, 0.21, this.weaponPivot, false);

    const lShoulder = new THREE.Vector3(-0.225, 0.03, -0.09);
    const lElbow = new THREE.Vector3(-0.16, -0.10, 0.16);
    const lWrist = new THREE.Vector3(0.05, -0.052, 0.44);
    addLimbSegment(G.limbSeg, uniformMat, lShoulder, lElbow, armRadius, this.weaponPivot);
    part(G.elbowPad, padMat, lElbow.x, lElbow.y, lElbow.z, this.weaponPivot, false);
    addLimbSegment(G.limbSeg, uniformMat, lElbow, lWrist, armRadius * 0.86, this.weaponPivot);
    part(G.hand, tex.rubber, 0.055, -0.048, 0.45, this.weaponPivot, false);

    scene.add(this.root);

    // Laser sight mesh (for marksmen)
    const lGeo = new THREE.BoxGeometry(0.018, 0.018, 1);
    lGeo.translate(0, 0, 0.5);
    this.laserMat = new THREE.MeshBasicMaterial({ color: 0xff1e14, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });
    this.laserMesh = new THREE.Mesh(lGeo, this.laserMat);
    this.laserMesh.visible = false;
    this.laserMesh.frustumCulled = false;
    scene.add(this.laserMesh);
  }

  public getMuzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    this.muzzleObj.getWorldPosition(out);
    return out;
  }

  public getHeadWorld(out: THREE.Vector3): THREE.Vector3 {
    out.set(this.pos.x + Math.sin(this.yaw) * 0.04, this.pos.y + 1.63 * this.scaleFactor, this.pos.z + Math.cos(this.yaw) * 0.04);
    return out;
  }

  public getChestWorld(out: THREE.Vector3): THREE.Vector3 {
    out.set(this.pos.x, this.pos.y + 1.2 * this.scaleFactor, this.pos.z);
    return out;
  }

  public takeDamage(amount: number, isHead: boolean, fromExplosion = false): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlash = 1;
    this.lastDamagedByExplosion = fromExplosion;
    if (!isHead || this.kind === 'juggernaut') {
      this.flinchTimer = fromExplosion ? 0.45 : this.kind === 'juggernaut' ? 0.06 : 0.16;
    } else {
      this.flinchTimer = 0.22;
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
      return true;
    }
    return false;
  }

  private die() {
    this.alive = false;
    this.deathTime = 0;
    this.laserMesh.visible = false;
    this.sniperAiming = false;
    this.deathFallDir = Math.random() < 0.82 ? -1 : 1;
    this.shinL.rotation.x = 0.22;
    this.shinR.rotation.x = 0.36;
    this.weaponPivot.rotation.x = 0.32;
  }

  public shouldRemove(): boolean {
    return !this.alive && this.deathTime > 10.5;
  }

  public dispose(scene: THREE.Scene) {
    scene.remove(this.root);
    scene.remove(this.laserMesh);
  }

  // Analytical ray vs local head sphere & body boxes (root yaw only)
  public hitTest(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): { dist: number; part: 'head' | 'body'; point: THREE.Vector3 } | null {
    if (!this.alive) return null;
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    const dx = origin.x - this.pos.x, dy = origin.y - this.pos.y, dz = origin.z - this.pos.z;
    const ox = dx * cos - dz * sin, oz = dx * sin + dz * cos, oy = dy;
    const ddx = dir.x * cos - dir.z * sin, ddz = dir.x * sin + dir.z * cos, ddy = dir.y;

    let bestT = maxDist;
    let bestPart: 'head' | 'body' | null = null;

    const s = this.scaleFactor;
    const hcx = 0, hcy = 1.63 * s, hcz = 0.04;
    const r = this.kind === 'juggernaut' ? 0.23 : 0.2;
    const hx = ox - hcx, hy = oy - hcy, hz = oz - hcz;
    const b = hx * ddx + hy * ddy + hz * ddz;
    const c = hx * hx + hy * hy + hz * hz - r * r;
    const disc = b * b - c;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t >= 0 && t < bestT) {
        bestT = t;
        bestPart = 'head';
      }
    }

    const testBox = (minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number) => {
      let tmin = 0, tmax = bestT;
      const slabs: [number, number, number, number][] = [
        [ox, ddx, minX, maxX],
        [oy, ddy, minY, maxY],
        [oz, ddz, minZ, maxZ],
      ];
      for (const [o, d, mn, mx] of slabs) {
        if (Math.abs(d) < 1e-8) {
          if (o < mn || o > mx) return -1;
        } else {
          let t1 = (mn - o) / d, t2 = (mx - o) / d;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) return -1;
        }
      }
      return tmin;
    };

    const bt = testBox(-0.26 * s, 0.26 * s, 0.96 * s, 1.5 * s, -0.2 * s, 0.24 * s);
    if (bt >= 0 && bt < bestT) {
      bestT = bt;
      bestPart = 'body';
    }
    const lt = testBox(-0.22 * s, 0.22 * s, 0, 0.96 * s, -0.17 * s, 0.17 * s);
    if (lt >= 0 && lt < bestT) {
      bestT = lt;
      bestPart = 'body';
    }

    if (!bestPart) return null;
    return {
      dist: bestT,
      part: bestPart,
      point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT),
    };
  }

  public update(ctx: EnemyContext) {
    const { dt, world, playerPos } = ctx;
    if (!this.alive) {
      this.deathTime += dt;
      const t = Math.min(1, this.deathTime / 0.55);
      const ease = 1 - Math.pow(1 - t, 3);
      this.model.rotation.x = ease * (this.deathFallDir * Math.PI * 0.49);
      this.model.position.y = Math.sin(Math.min(1, this.deathTime / 0.5) * Math.PI) * 0.12 + ease * 0.14;
      if (this.deathTime > 8.5) {
        this.model.position.y -= dt * 0.8;
      }
      return;
    }

    // Stunned (flashbang): wobble in place, no firing / movement
    if (this.stunTimer > 0) {
      this.stunTimer -= dt;
      this.burstLeft = 0;
      this.sniperAiming = false;
      this.laserMesh.visible = false;
      this.headGroup.rotation.z = Math.sin(ctx.time * 15 + this.id) * 0.28;
      this.headGroup.rotation.x = 0.25;
      this.torso.rotation.x += (0.18 - this.torso.rotation.x) * Math.min(1, dt * 8);
      this.legL.rotation.x *= 0.85; this.legR.rotation.x *= 0.85;
      this.shinL.rotation.x *= 0.85; this.shinR.rotation.x *= 0.85;
      this.attackCooldown = Math.max(this.attackCooldown, 0.8);
      return;
    }
    this.headGroup.rotation.z = 0;

    // LOS check (staggered every ~0.12s)
    this.losTimer -= dt;
    const eyeY = this.pos.y + 1.58 * this.scaleFactor;
    const eye = new THREE.Vector3(this.pos.x, eyeY, this.pos.z);
    const playerAimY = playerPos.y + 1.3;
    const pChest = new THREE.Vector3(playerPos.x, playerAimY, playerPos.z);
    if (this.losTimer <= 0) {
      this.losTimer = 0.12 + this.losOffset * 0.2;
      this.hasLOS = hasLineOfSight(world.colliders, eye, pChest);
      if (this.hasLOS) {
        this.losLostTime = 0;
        this.lastKnown.copy(playerPos);
      }
    }
    if (!this.hasLOS) {
      this.losLostTime += dt;
      if (playerPos.distanceTo(this.pos) < 20 && Math.random() < dt * 0.8) {
        this.lastKnown.copy(playerPos);
      }
    }

    this.flinchTimer = Math.max(0, this.flinchTimer - dt);
    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    this.attackCooldown -= dt;
    this.aimDelay = Math.max(0, this.aimDelay - dt);
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.6 + Math.random() * 2.4;
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    const toPlayerX = playerPos.x - this.pos.x;
    const toPlayerZ = playerPos.z - this.pos.z;
    const distToPlayer = Math.sqrt(toPlayerX * toPlayerX + toPlayerZ * toPlayerZ) || 0.01;
    const dirPX = toPlayerX / distToPlayer, dirPZ = toPlayerZ / distToPlayer;

    let moveTargetX = this.lastKnown.x, moveTargetZ = this.lastKnown.z;
    let speedMult = 1;

    if (this.hasLOS) {
      this.hasFlank = false;
      const [prefMin, prefMax] = this.rangePref;
      if (this.kind === 'rusher') {
        if (distToPlayer > 4.2) {
          moveTargetX = playerPos.x; moveTargetZ = playerPos.z;
        } else {
          moveTargetX = this.pos.x + (-dirPZ * this.strafeDir) * 3 + dirPX * 0.5;
          moveTargetZ = this.pos.z + (dirPX * this.strafeDir) * 3 + dirPZ * 0.5;
        }
      } else if (this.kind === 'marksman') {
        if (distToPlayer < this.rangePref[0] - 6) {
          moveTargetX = this.pos.x - dirPX * 10 + (-dirPZ) * this.strafeDir * 6;
          moveTargetZ = this.pos.z - dirPZ * 10 + (dirPX) * this.strafeDir * 6;
        } else if (distToPlayer > prefMax) {
          moveTargetX = playerPos.x; moveTargetZ = playerPos.z;
        } else {
          moveTargetX = this.pos.x + (-dirPZ) * this.strafeDir * 3;
          moveTargetZ = this.pos.z + (dirPX) * this.strafeDir * 3;
          speedMult = 0.45;
        }
      } else {
        if (distToPlayer > prefMax) {
          moveTargetX = playerPos.x; moveTargetZ = playerPos.z;
        } else if (distToPlayer < prefMin - 3 && this.kind === 'rifleman') {
          moveTargetX = this.pos.x - dirPX * 4 + (-dirPZ) * this.strafeDir * 3;
          moveTargetZ = this.pos.z - dirPZ * 4 + (dirPX) * this.strafeDir * 3;
          speedMult = 0.7;
        } else {
          moveTargetX = this.pos.x + (-dirPZ) * this.strafeDir * 5 + dirPX * (this.kind === 'juggernaut' ? 1.5 : 0);
          moveTargetZ = this.pos.z + (dirPX) * this.strafeDir * 5 + dirPZ * (this.kind === 'juggernaut' ? 1.5 : 0);
          speedMult = this.kind === 'juggernaut' ? 0.5 : 0.55;
        }
      }
    } else {
      if (!this.hasFlank || (Math.abs(this.flankTarget.x - playerPos.x) > 6 || Math.abs(this.flankTarget.z - playerPos.z) > 6)) {
        const sideAngle = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.1);
        const baseAng = Math.atan2(-toPlayerX, -toPlayerZ) + sideAngle;
        const radius = this.kind === 'rusher' ? 5 : 11;
        this.flankTarget.set(
          Math.max(-(world.bounds - 3), Math.min(world.bounds - 3, playerPos.x + Math.sin(baseAng) * radius)),
          0,
          Math.max(-(world.bounds - 3), Math.min(world.bounds - 3, playerPos.z + Math.cos(baseAng) * radius))
        );
        this.hasFlank = true;
      }
      moveTargetX = this.losLostTime < 1.2 ? this.lastKnown.x : this.flankTarget.x;
      moveTargetZ = this.losLostTime < 1.2 ? this.lastKnown.z : this.flankTarget.z;
      speedMult = 1.05;
    }

    if (this.sniperAiming) speedMult *= 0.1;
    if (this.flinchTimer > 0) speedMult *= 0.3;

    let mdx = moveTargetX - this.pos.x, mdz = moveTargetZ - this.pos.z;
    const mdLen = Math.sqrt(mdx * mdx + mdz * mdz);
    let moving = false;
    if (mdLen > 1.4 && speedMult > 0.05) {
      mdx /= mdLen; mdz /= mdLen;
      const baseAngle = Math.atan2(mdx, mdz);
      const speed = this.baseSpeed * speedMult;
      const stepDist = speed * dt;

      const offsets = [0, 0.5, -0.5, 0.95, -0.95, 1.5, -1.5, 2.3, -2.3];
      let chosenAngle: number | null = null;
      for (const off of offsets) {
        const a = baseAngle + off;
        const sx = Math.sin(a), sz = Math.cos(a);
        const look = 0.95 + speed * dt * 2;
        if (!isCircleBlocked(world, this.pos.x + sx * look, this.pos.z + sz * look, this.pos.y, 0.38)) {
          chosenAngle = a;
          break;
        }
      }

      if (chosenAngle !== null) {
        const nx = this.pos.x + Math.sin(chosenAngle) * stepDist;
        const nz = this.pos.z + Math.cos(chosenAngle) * stepDist;
        if (!isCircleBlocked(world, nx, nz, this.pos.y, 0.34)) {
          this.pos.x = nx;
          this.pos.z = nz;
          moving = true;
        }
      }

      for (const other of ctx.enemies) {
        if (other === this || !other.alive) continue;
        const ox = this.pos.x - other.pos.x, oz = this.pos.z - other.pos.z;
        const d2 = ox * ox + oz * oz;
        const minSep = 1.15 * Math.max(this.scaleFactor, other.scaleFactor);
        if (d2 < minSep * minSep && d2 > 1e-5) {
          const d = Math.sqrt(d2);
          const push = (minSep - d) * 2.5 * dt;
          this.pos.x += (ox / d) * push;
          this.pos.z += (oz / d) * push;
        }
      }

      const tmp = this.pos.clone();
      resolvePlayerCollision(world, tmp, 0.36, 1.7);
      this.pos.x = tmp.x;
      this.pos.z = tmp.z;
      this.pos.y = getGroundHeightAt(world, this.pos.x, this.pos.z, this.pos.y, 0.35, 0.6);
    }

    const targetYaw = this.hasLOS || distToPlayer < 30
      ? Math.atan2(toPlayerX, toPlayerZ)
      : (moving ? Math.atan2(mdx, mdz) : this.yaw);
    this.yaw = lerpAngle(this.yaw, targetYaw, dt * (this.kind === 'juggernaut' ? 4 : 8));

    if (distToPlayer < 1.55 && this.meleeCooldown <= 0 && this.hasLOS) {
      this.meleeCooldown = 1.7;
      ctx.onMelee(20);
    }

    if (this.kind === 'marksman') {
      this.updateMarksman(ctx, eye, pChest, distToPlayer, dirPX, dirPZ);
    } else {
      this.updateGunfire(ctx, eye, pChest, distToPlayer);
    }

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.root.scale.setScalar(this.scaleFactor);

    if (moving) {
      this.walkPhase += dt * this.baseSpeed * 2.6;
      const amp = 0.62 * speedMult;
      this.legL.rotation.x = -Math.sin(this.walkPhase) * amp;
      this.legR.rotation.x = Math.sin(this.walkPhase) * amp;
      this.shinL.rotation.x = Math.max(0, Math.sin(this.walkPhase)) * 0.78 * speedMult;
      this.shinR.rotation.x = Math.max(0, -Math.sin(this.walkPhase)) * 0.78 * speedMult;
      this.model.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.035;
      this.torso.rotation.y = Math.sin(this.walkPhase) * 0.075 * speedMult;
    } else {
      this.legL.rotation.x *= 0.8;
      this.legR.rotation.x *= 0.8;
      this.shinL.rotation.x *= 0.8;
      this.shinR.rotation.x *= 0.8;
      this.model.position.y = Math.sin(ctx.time * 2.1 + this.id) * 0.008;
      this.torso.rotation.y *= 0.85;
    }

    const targetTiltX = (this.flinchTimer > 0 ? -0.2 : 0.06);
    this.torso.rotation.x += (targetTiltX - this.torso.rotation.x) * Math.min(1, dt * 12);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
    this.headGroup.rotation.x = -this.hitFlash * 0.45;

    const dyAim = (playerPos.y + 1.3) - (this.pos.y + 1.38);
    const aimPitch = this.hasLOS ? -Math.atan2(dyAim, Math.max(1, distToPlayer)) : 0;
    this.weaponPivot.rotation.x += (aimPitch - this.weaponPivot.rotation.x) * Math.min(1, dt * 8);
    if (this.meleeCooldown > 1.45) {
      this.weaponPivot.rotation.x = -0.8;
    }
  }

  private updateGunfire(ctx: EnemyContext, eye: THREE.Vector3, pChest: THREE.Vector3, dist: number) {
    this.laserMesh.visible = false;
    const maxRange = this.kind === 'rusher' ? 34 : this.kind === 'juggernaut' ? 68 : 58;
    if (!this.hasLOS || dist > maxRange || this.aimDelay > 0) return;

    if (this.burstLeft > 0) {
      this.shotTimer -= ctx.dt;
      if (this.shotTimer <= 0) {
        this.shotTimer = this.kind === 'rusher' ? 0.085 : this.kind === 'juggernaut' ? 0.12 : 0.13;
        this.fireOne(ctx, eye, pChest, dist);
        this.burstLeft--;
        if (this.burstLeft <= 0) {
          const baseCd = this.kind === 'rusher' ? 1.0 : this.kind === 'juggernaut' ? 1.35 : 1.55;
          this.attackCooldown = (baseCd + Math.random() * 0.9) * (1 / ctx.accuracyMult);
        }
      }
    } else if (this.attackCooldown <= 0) {
      const bMin = this.kind === 'juggernaut' ? 9 : this.kind === 'rusher' ? 5 : 3;
      const bMax = this.kind === 'juggernaut' ? 16 : this.kind === 'rusher' ? 8 : 6;
      this.burstLeft = bMin + Math.floor(Math.random() * (bMax - bMin + 1));
      this.shotTimer = 0.05;
    }
  }

  private fireOne(ctx: EnemyContext, eye: THREE.Vector3, pChest: THREE.Vector3, dist: number) {
    const muzzleWorld = new THREE.Vector3();
    this.getMuzzleWorld(muzzleWorld);
    if (muzzleWorld.lengthSq() === 0) muzzleWorld.copy(eye);

    const moveFactor = ctx.playerSpeed > 4.5 ? 1.55 : ctx.playerSpeed > 2 ? 1.15 : 1.0;
    const baseSpread = (this.kind === 'juggernaut' ? 0.055 : this.kind === 'rusher' ? 0.06 : 0.042) * moveFactor / ctx.accuracyMult;
    const tx = pChest.x + (Math.random() - 0.5) * 2 * baseSpread * Math.max(4, dist);
    const ty = pChest.y + (Math.random() - 0.5) * 1.6 * baseSpread * Math.max(4, dist);
    const tz = pChest.z + (Math.random() - 0.5) * 2 * baseSpread * Math.max(4, dist);
    const target = new THREE.Vector3(tx, ty, tz);

    void eye;
    ctx.onFire(this, muzzleWorld, target, ctx.enemyDamageMult, this.kind === 'juggernaut');
  }

  private updateMarksman(ctx: EnemyContext, eye: THREE.Vector3, pChest: THREE.Vector3, dist: number, dirPX: number, dirPZ: number) {
    void dirPX; void dirPZ; void eye;
    if (!this.hasLOS || dist > 125 || this.attackCooldown > 0) {
      this.sniperAiming = false;
      this.sniperAimT = 0;
      this.laserMesh.visible = false;
      return;
    }
    if (!this.sniperAiming) {
      this.sniperAiming = true;
      this.sniperAimT = 0;
      this.sniperAimTarget.copy(pChest);
    }
    this.sniperAimT += ctx.dt;
    this.sniperAimTarget.lerp(pChest, Math.min(1, ctx.dt * 3.2));
    const aimDur = 1.35 / Math.max(0.85, ctx.accuracyMult * 0.85);

    const muzzle = new THREE.Vector3();
    this.getMuzzleWorld(muzzle);
    const dir = this.sniperAimTarget.clone().sub(muzzle);
    const len = dir.length();
    if (len > 0.2) {
      dir.multiplyScalar(1 / len);
      this.laserMesh.position.copy(muzzle);
      this.laserMesh.scale.set(1 + Math.sin(ctx.time * 40) * 0.15, 1, len);
      this.laserMesh.lookAt(this.sniperAimTarget);
      this.laserMesh.visible = true;
      const pulse = 0.45 + (this.sniperAimT / aimDur) * 0.5;
      this.laserMat.opacity = pulse * (0.8 + Math.sin(ctx.time * 30) * 0.2);
    }

    if (this.sniperAimT >= aimDur) {
      this.sniperAiming = false;
      this.sniperAimT = 0;
      this.laserMesh.visible = false;
      this.attackCooldown = (2.9 + Math.random() * 1.2) / ctx.accuracyMult;
      const muzzle2 = new THREE.Vector3();
      this.getMuzzleWorld(muzzle2);
      const jitter = 0.25 / ctx.accuracyMult;
      const target = this.sniperAimTarget.clone().add(new THREE.Vector3((Math.random() - 0.5) * jitter, (Math.random() - 0.5) * jitter, (Math.random() - 0.5) * jitter));
      ctx.onFire(this, muzzle2, target, ctx.enemyDamageMult * 2.6, false);
    }
  }

  public stun(seconds: number) {
    if (!this.alive) return;
    this.stunTimer = Math.max(this.stunTimer, this.kind === 'juggernaut' ? seconds * 0.5 : seconds);
  }

  public alertTo(pos: THREE.Vector3) {
    this.lastKnown.copy(pos);
    this.hasFlank = false;
    this.losLostTime = 0.3;
  }

  public resetReactionDelay(sec: number) {
    this.aimDelay = sec;
  }
}
