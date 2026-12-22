import * as THREE from 'three';
import asphaltUrl from '../assets/tex-asphalt.jpg';
import concreteUrl from '../assets/tex-concrete.jpg';
import brickUrl from '../assets/tex-brick.jpg';
import rustUrl from '../assets/tex-rust.jpg';
import { makeCarbonFiberHD, makeContainerHD, makeCamoHD, makeGunmetalHD, makeKnurlHD, makePolymerHD, makeRockHD, hdStandard, normalFromTexture, roughFromTexture } from './textures-hd';
import { OPERATOR_SKINS, WeaponSkin } from './config';

// Apply live operator camo & weapon cerakote skins to the shared materials
export function applyOperatorSkin(tex: TextureSet, skinId: string) {
  const skin = OPERATOR_SKINS.find((s) => s.id === skinId) || OPERATOR_SKINS[0];
  if (tex.camoDesert.map) tex.camoDesert.map.dispose();
  tex.camoDesert.map = makeCamoHD(skin.camoColors, skin.id === 'urban');
  tex.camoDesert.needsUpdate = true;
  tex.sleeveMatColor?.set(skin.sleeveTint);
}

export function applyWeaponSkin(tex: TextureSet, skinId: string) {
  const skin: WeaponSkin = ([
    { id: 'factory', name: '', primary: '#1d2025', secondary: '#8f7c5e', accent: '#38bdf8', metallic: 0.85 },
    { id: 'fde', name: '', primary: '#6b5c43', secondary: '#b29a72', accent: '#fbbf24', metallic: 0.35 },
    { id: 'carbon', name: '', primary: '#141619', secondary: '#272b31', accent: '#22d3ee', metallic: 0.65 },
    { id: 'crimson', name: '', primary: '#5c1518', secondary: '#8b262a', accent: '#ef4444', metallic: 0.6 },
    { id: 'digital', name: '', primary: '#2d455e', secondary: '#53728f', accent: '#60a5fa', metallic: 0.45 },
    { id: 'gold', name: '', primary: '#8a6a24', secondary: '#d6ac4b', accent: '#fde047', metallic: 0.92 },
  ] as WeaponSkin[]).find((s) => s.id === skinId) || null as unknown as WeaponSkin;
  if (!skin) return;
  tex.weaponMetal.color.set(skin.primary);
  tex.weaponMetal.metalness = skin.metallic;
  tex.weaponPolymer.color.set(skin.primary).multiplyScalar(1.12);
  tex.weaponFde.color.set(skin.secondary);
  tex.weaponAccent.color.set(skin.accent);
  if (skin.id === 'carbon') {
    tex.weaponMetal.map = tex.carbonHD.map;
    tex.weaponMetal.normalMap = tex.carbonHD.normalMap;
  } else {
    tex.weaponMetal.map = tex.gunmetalHD.map;
    tex.weaponMetal.normalMap = tex.gunmetalHD.normalMap;
  }
  tex.weaponMetal.needsUpdate = true;
  tex.weaponPolymer.needsUpdate = true;
  tex.weaponFde.needsUpdate = true;
  tex.weaponAccent.needsUpdate = true;
}

export function applyFpsScale(tex: TextureSet, scale: number) {
  const s = Math.max(1, Math.min(2, scale));
  for (const t of [tex.gunmetalHD.map, tex.polymerHD.map, tex.carbonHD.map, tex.knurlHD.map, tex.rockHD.map]) {
    if (t) t.repeat.set(s, s);
  }
}

export interface TextureSet {
  asphalt: THREE.MeshStandardMaterial;
  trimConcrete: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  shemaghTan: THREE.MeshStandardMaterial;
  shemaghRed: THREE.MeshStandardMaterial;
  corduraCoyote: THREE.MeshStandardMaterial;
  corduraOlive: THREE.MeshStandardMaterial;
  corduraBlack: THREE.MeshStandardMaterial;
  kevlarHelmet: THREE.MeshStandardMaterial;
  leatherBoot: THREE.MeshStandardMaterial;
  carSilver: THREE.MeshStandardMaterial;
  carTaxi: THREE.MeshStandardMaterial;
  carMaroon: THREE.MeshStandardMaterial;
  carSlate: THREE.MeshStandardMaterial;
  carWhite: THREE.MeshStandardMaterial;
  ballisticGlass: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  amberLightMat: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  sandPlaster: THREE.MeshStandardMaterial;
  metalRust: THREE.MeshStandardMaterial;
  metalOlive: THREE.MeshStandardMaterial;
  metalBurnt: THREE.MeshStandardMaterial;
  barrelRed: THREE.MeshStandardMaterial;
  barrelBlue: THREE.MeshStandardMaterial;
  sandbag: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  crateOlive: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  gunMetal: THREE.MeshStandardMaterial;
  gunPolymer: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  camoDesert: THREE.MeshStandardMaterial;
  camoUrban: THREE.MeshStandardMaterial;
  camoGhillie: THREE.MeshStandardMaterial;
  uniformDark: THREE.MeshStandardMaterial;
  vestTactical: THREE.MeshStandardMaterial;
  vestHeavy: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  balaclava: THREE.MeshStandardMaterial;
  palmBark: THREE.MeshStandardMaterial;
  palmFrond: THREE.MeshStandardMaterial;
  dirtGround: THREE.MeshStandardMaterial;
  roadLine: THREE.MeshStandardMaterial;
  waterTank: THREE.MeshStandardMaterial;
  gunmetalHD: THREE.MeshStandardMaterial;
  polymerHD: THREE.MeshStandardMaterial;
  carbonHD: THREE.MeshStandardMaterial;
  knurlHD: THREE.MeshStandardMaterial;
  containerRed: THREE.MeshStandardMaterial;
  containerBlue: THREE.MeshStandardMaterial;
  containerOlive: THREE.MeshStandardMaterial;
  containerYellow: THREE.MeshStandardMaterial;
  rockHD: THREE.MeshStandardMaterial;
  camoArctic: THREE.MeshStandardMaterial;
  camoWoodland: THREE.MeshStandardMaterial;
  sleeveMatColor?: THREE.Color;
  weaponMetal: THREE.MeshStandardMaterial;
  weaponPolymer: THREE.MeshStandardMaterial;
  weaponFde: THREE.MeshStandardMaterial;
  weaponAccent: THREE.MeshStandardMaterial;
  envMap: THREE.Texture | null;
}

export interface SpriteTextures {
  muzzle: THREE.CanvasTexture;
  smoke: THREE.CanvasTexture;
  spark: THREE.CanvasTexture;
  hole: THREE.CanvasTexture;
  scorch: THREE.CanvasTexture;
  blood: THREE.CanvasTexture;
}

function createCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return { c, ctx };
}

// Sobel filter on diffuse image to synthesize a tangent-space normal map
function buildNormalMap(img: HTMLImageElement, strength: number): THREE.CanvasTexture {
  const S = 256;
  const { c, ctx } = createCanvas(S, S);
  ctx.drawImage(img, 0, 0, S, S);
  const src = ctx.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    lum[i] = (src[i * 4] * 0.299 + src[i * 4 + 1] * 0.587 + src[i * 4 + 2] * 0.114) / 255;
  }
  const out = ctx.createImageData(S, S);
  const d = out.data;
  for (let y = 0; y < S; y++) {
    const ym = (y - 1 + S) % S;
    const yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S;
      const xp = (x + 1) % S;
      const tl = lum[ym * S + xm], t = lum[ym * S + x], tr = lum[ym * S + xp];
      const l = lum[y * S + xm], r = lum[y * S + xp];
      const bl = lum[yp * S + xm], b = lum[yp * S + x], br = lum[yp * S + xp];
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= len; ny /= len; nz /= len;
      const idx = (y * S + x) * 4;
      d[idx] = (nx * 0.5 + 0.5) * 255;
      d[idx + 1] = (ny * 0.5 + 0.5) * 255;
      d[idx + 2] = (nz * 0.5 + 0.5) * 255;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function buildRoughnessMap(img: HTMLImageElement, baseRough: number): THREE.CanvasTexture {
  const S = 256;
  const { c, ctx } = createCanvas(S, S);
  ctx.drawImage(img, 0, 0, S, S);
  const data = ctx.getImageData(0, 0, S, S);
  const d = data.data;
  for (let i = 0; i < S * S; i++) {
    const l = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
    const r = Math.min(1, Math.max(0.15, baseRough + (0.5 - l) * 0.35));
    const v = Math.floor(r * 255);
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  return tex;
}

function makeCamoTexture(colors: string[], scale = 22): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 256);
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, 256, 256);
  for (let p = 1; p < colors.length; p++) {
    ctx.fillStyle = colors[p];
    for (let i = 0; i < 42; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const rx = 9 + Math.random() * scale;
      const ry = 4 + Math.random() * scale * 0.45;
      const rot = (Math.random() - 0.5) * 0.9;
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          ctx.beginPath();
          ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  // Micro MultiCam speckles
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 5, 1.5 + Math.random() * 3);
  }
  // Ripstop cotton/nylon crosshatch weave
  ctx.strokeStyle = 'rgba(0,0,0,0.09)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 256; i += 6) {
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
  }
  const id = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < id.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 16;
    id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n;
  }
  ctx.putImageData(id, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeShemaghTexture(baseCol: string, patternCol: string): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 256);
  ctx.fillStyle = baseCol;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = patternCol;
  ctx.fillStyle = patternCol;
  // Traditional diagonal woven keffiyeh lattice & houndstooth motifs
  ctx.lineWidth = 2;
  for (let i = -256; i < 512; i += 18) {
    ctx.globalAlpha = 0.72;
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + 256, 0); ctx.lineTo(i, 256); ctx.stroke();
  }
  ctx.globalAlpha = 0.85;
  for (let y = 0; y < 256; y += 18) {
    for (let x = 0; x < 256; x += 18) {
      if (((x + y) / 18) % 2 === 0) {
        ctx.fillRect(x + 6, y + 6, 6, 6);
        ctx.fillRect(x + 3, y + 8, 12, 2);
      }
    }
  }
  // Border stripes
  ctx.globalAlpha = 0.5;
  ctx.fillRect(0, 22, 256, 5);
  ctx.fillRect(0, 228, 256, 5);
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

function makeCorduraTexture(baseHex: string, webbingHex: string): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  // 1000D nylon weave grain
  for (let i = 0; i < 12000; i++) {
    const a = Math.random() * 0.14;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.6})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 1.5);
  }
  // Horizontal MOLLE PALS webbing rows + bar-tack stitching
  for (let y = 16; y < 256; y += 36) {
    ctx.fillStyle = webbingHex;
    ctx.fillRect(0, y, 256, 18);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, y + 18, 256, 2.5);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, y, 256, 1.5);
    for (let x = 8; x < 256; x += 32) {
      ctx.fillStyle = 'rgba(15,12,8,0.55)';
      ctx.fillRect(x, y + 2, 3, 14);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeCarPaintTexture(topHex: string, midHex: string, dustHex = '#8d7a5e'): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, topHex);
  g.addColorStop(0.62, midHex);
  g.addColorStop(1, dustHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // Desert dust & road grime speckles concentrated toward lower body
  for (let i = 0; i < 6500; i++) {
    const y = Math.random() * 256;
    const prob = (y / 256) * 0.85 + 0.12;
    if (Math.random() < prob) {
      ctx.fillStyle = `rgba(148,129,99,${0.05 + (y / 256) * 0.22})`;
      ctx.fillRect(Math.random() * 256, y, 2 + Math.random() * 5, 1 + Math.random() * 3);
    }
  }
  // Micro paint scratches & chips
  ctx.strokeStyle = 'rgba(40,36,32,0.28)';
  for (let i = 0; i < 55; i++) {
    ctx.lineWidth = 0.8 + Math.random();
    const x = Math.random() * 256, y = Math.random() * 256;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 28, y + (Math.random() - 0.5) * 8); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeTireTreadTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 256);
  ctx.fillStyle = '#1f2022';
  ctx.fillRect(0, 0, 128, 256);
  // Circumferential grooves
  ctx.fillStyle = '#101113';
  for (const x of [24, 52, 76, 104]) ctx.fillRect(x - 3, 0, 6, 256);
  // Angled off-road lug blocks
  ctx.fillStyle = '#2c2e31';
  for (let y = 0; y < 256; y += 16) {
    ctx.fillRect(4, y + 2, 18, 10);
    ctx.fillRect(30, y + 5, 18, 10);
    ctx.fillRect(58, y + 2, 15, 10);
    ctx.fillRect(82, y + 6, 18, 10);
    ctx.fillRect(108, y + 2, 16, 10);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 3);
  return t;
}

function makeSandbagTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 256);
  ctx.fillStyle = '#a49472';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    const v = 120 + Math.random() * 80;
    ctx.fillStyle = `rgba(${v + 20},${v + 8},${v - 22},0.45)`;
    ctx.fillRect(x, y, 2, 1);
  }
  // Woven cross lines
  ctx.strokeStyle = 'rgba(70,58,38,0.22)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 4) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  for (let x = 0; x < 256; x += 4) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  // Seam shadow
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0.35)');
  g.addColorStop(0.2, 'rgba(0,0,0,0)');
  g.addColorStop(0.8, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeWoodTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(512, 512);
  ctx.fillStyle = '#6e5436';
  ctx.fillRect(0, 0, 512, 512);
  const planks = 6;
  const ph = 512 / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    const shade = -14 + Math.random() * 28;
    ctx.fillStyle = `rgb(${112 + shade},${85 + shade * 0.8},${55 + shade * 0.6})`;
    ctx.fillRect(0, y0, 512, ph);
    for (let i = 0; i < 90; i++) {
      const yy = y0 + Math.random() * ph;
      ctx.strokeStyle = `rgba(40,26,12,${0.06 + Math.random() * 0.18})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(170, yy + (Math.random() - 0.5) * 8, 340, yy + (Math.random() - 0.5) * 8, 512, yy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(25,16,8,0.75)';
    ctx.fillRect(0, y0, 512, 3);
  }
  // Frame planks + stencil
  ctx.fillStyle = '#5a432a';
  ctx.fillRect(0, 0, 34, 512); ctx.fillRect(478, 0, 34, 512);
  ctx.fillStyle = 'rgba(20,14,8,0.6)';
  ctx.fillRect(34, 0, 3, 512); ctx.fillRect(475, 0, 3, 512);
  ctx.save();
  ctx.translate(256, 256);
  ctx.fillStyle = 'rgba(25,22,18,0.72)';
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AMMO 5.56MM', 0, -12);
  ctx.font = 'bold 26px monospace';
  ctx.fillText('LOT 07-AL', 0, 28);
  ctx.strokeStyle = 'rgba(25,22,18,0.6)';
  ctx.lineWidth = 4;
  ctx.strokeRect(-150, -58, 300, 110);
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePalmBarkTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 256);
  ctx.fillStyle = '#6d5d49';
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 12) {
    ctx.fillStyle = `rgb(${85 + Math.random() * 25},${70 + Math.random() * 20},${50 + Math.random() * 16})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 128; x += 16) ctx.lineTo(x, y + (x % 32 === 0 ? 0 : 5));
    ctx.lineTo(128, y + 10);
    ctx.lineTo(0, y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(20,14,8,0.35)';
    ctx.fillRect(0, y + 9, 128, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makePalmFrondTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);
  // Central rib
  ctx.strokeStyle = '#4c5a2c';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 512);
  ctx.quadraticCurveTo(130, 250, 128, 8);
  ctx.stroke();
  // Leaflets
  for (let y = 495; y > 18; y -= 8) {
    const t = (512 - y) / 512;
    const len = Math.sin(Math.pow(t, 0.75) * Math.PI) * 118 + 10;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(128, y, 128 + side * len, y - 38);
      const g1 = 75 + Math.random() * 40;
      grad.addColorStop(0, `rgb(${g1 * 0.75},${g1 + 25},${g1 * 0.45})`);
      grad.addColorStop(1, `rgb(${g1 * 0.6},${g1 * 0.95},${g1 * 0.35})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(128, y + 3);
      ctx.quadraticCurveTo(128 + side * len * 0.5, y - 18, 128 + side * len, y - 42);
      ctx.quadraticCurveTo(128 + side * len * 0.45, y - 8, 128, y - 3);
      ctx.closePath();
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMuzzleTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 128);
  ctx.translate(64, 64);
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 60);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.25, 'rgba(255,220,110,0.95)');
  g.addColorStop(0.55, 'rgba(255,130,30,0.5)');
  g.addColorStop(1, 'rgba(255,70,10,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 58 + Math.random() * 8 : 22 + Math.random() * 12;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

function makeSmokeTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 128);
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 30;
    const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    const rad = 20 + Math.random() * 24;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.11)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function makeSparkTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,230,170,0.9)');
  g.addColorStop(0.6, 'rgba(255,140,40,0.3)');
  g.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function makeHoleTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 128);
  ctx.translate(64, 64);
  // Dust halo
  const halo = ctx.createRadialGradient(0, 0, 8, 0, 0, 60);
  halo.addColorStop(0, 'rgba(35,30,26,0.9)');
  halo.addColorStop(0.35, 'rgba(90,82,70,0.6)');
  halo.addColorStop(0.7, 'rgba(150,140,125,0.25)');
  halo.addColorStop(1, 'rgba(150,140,125,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = 40 + Math.random() * 20;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  // Cracks
  ctx.strokeStyle = 'rgba(25,22,20,0.7)';
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2;
    ctx.lineWidth = 1 + Math.random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
    ctx.lineTo(Math.cos(a + 0.15) * 24, Math.sin(a + 0.15) * 24);
    ctx.lineTo(Math.cos(a - 0.05) * (36 + Math.random() * 12), Math.sin(a - 0.05) * (36 + Math.random() * 12));
    ctx.stroke();
  }
  // Core hole
  ctx.fillStyle = 'rgba(10,9,8,0.98)';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 10 + Math.random() * 6;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

function makeScorchTexture(): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(8,7,6,0.92)');
  g.addColorStop(0.4, 'rgba(18,15,12,0.7)');
  g.addColorStop(0.75, 'rgba(35,28,20,0.3)');
  g.addColorStop(1, 'rgba(35,28,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = 44 + Math.random() * 18;
    ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

export function makeSignTexture(title: string, sub: string, bg: string, fg: string, border = true): THREE.CanvasTexture {
  const { c, ctx } = createCanvas(512, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);
  if (border) {
    ctx.strokeStyle = fg;
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, 484, 228);
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.font = 'bold 56px sans-serif';
  ctx.fillText(title, 256, sub ? 118 : 146, 470);
  if (sub) {
    ctx.font = 'bold 30px monospace';
    ctx.fillText(sub, 256, 186, 470);
  }
  // Weathering grime
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = `rgba(30,24,18,${Math.random() * 0.18})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 256, 3 + Math.random() * 6, 2 + Math.random() * 4);
  }
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0.1)');
  g.addColorStop(1, 'rgba(40,25,10,0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Box geometry with world-scaled UVs so textures never stretch across differently sized boxes
const geoCache = new Map<string, THREE.BufferGeometry>();
export function boxGeo(w: number, h: number, d: number, metersPerTile = 3): THREE.BufferGeometry {
  const key = `${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}_${metersPerTile.toFixed(2)}`;
  const cached = geoCache.get(key);
  if (cached) return cached;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 vertices each)
  const dims = [
    [d, h], [d, h],
    [w, d], [w, d],
    [w, h], [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    const [fw, fh] = dims[face];
    for (let i = 0; i < 4; i++) {
      const idx = face * 4 + i;
      uv.setXY(idx, uv.getX(idx) * (fw / metersPerTile), uv.getY(idx) * (fh / metersPerTile));
    }
  }
  uv.needsUpdate = true;
  geoCache.set(key, g);
  return g;
}

export function createEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vWorld = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorld;
      void main() {
        float h = vWorld.y;
        vec3 sky = mix(vec3(1.25, 0.78, 0.42), vec3(0.32, 0.46, 0.58), smoothstep(0.0, 0.65, h));
        vec3 ground = mix(vec3(0.22, 0.18, 0.14), vec3(0.55, 0.4, 0.25), smoothstep(-0.4, 0.05, h));
        vec3 col = h > 0.0 ? sky : ground;
        vec3 sunDir = normalize(vec3(0.2, 0.22, -1.0));
        float sun = pow(max(dot(normalize(vWorld), sunDir), 0.0), 80.0);
        col += vec3(4.0, 2.8, 1.5) * sun;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(geo, mat));
  const target = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return target.texture;
}

export async function loadTextureSet(renderer: THREE.WebGLRenderer, onProgress?: (p: number) => void): Promise<TextureSet> {
  const loader = new THREE.TextureLoader();
  const urls = [asphaltUrl, concreteUrl, brickUrl, rustUrl];
  let done = 0;
  const textures = await Promise.all(urls.map((u) => new Promise<THREE.Texture | null>((resolve) => {
    loader.load(
      u,
      (t) => {
        done++;
        onProgress?.((done / urls.length) * 0.7);
        resolve(t);
      },
      undefined,
      () => {
        done++;
        onProgress?.((done / urls.length) * 0.7);
        resolve(null);
      }
    );
  })));
  const loadedImgs = textures.map((t) => (t?.image as HTMLImageElement | undefined));

  const makeMatFromImage = (img: HTMLImageElement | undefined, repeat: number, roughBase: number, normalStrength: number, tint = 0xffffff, normalScaleMult = 1) => {
    let map: THREE.Texture;
    let normalMap: THREE.Texture;
    let roughnessMap: THREE.Texture;
    if (img) {
      map = new THREE.Texture(img);
      map.needsUpdate = true;
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
      try { map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); } catch { map.anisotropy = 1; }
      normalMap = buildNormalMap(img, normalStrength);
      roughnessMap = buildRoughnessMap(img, roughBase);
    } else {
      map = normalMap = roughnessMap = makeSandbagTexture();
    }
    const m = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(normalScaleMult, normalScaleMult),
      roughnessMap,
      roughness: 1,
      metalness: 0.02,
      color: tint,
    });
    void repeat;
    return m;
  };

  const asphalt = makeMatFromImage(loadedImgs[0], 1, 0.92, 2.4, 0x9d978d, 0.9);
  const concrete = makeMatFromImage(loadedImgs[1], 1, 0.88, 2.2, 0xe6ded0, 0.75);
  const brick = makeMatFromImage(loadedImgs[2], 1, 0.88, 2.6, 0xe8dccb, 0.7);
  const sandPlaster = makeMatFromImage(loadedImgs[1], 1, 0.92, 1.9, 0xcdb691, 0.65);
  const concreteDark = makeMatFromImage(loadedImgs[1], 1, 0.92, 2.0, 0x99958e, 0.8);
  const metalRust = makeMatFromImage(loadedImgs[3], 1, 0.72, 2.5, 0xb99f86, 1.1);

  const metalOlive = makeMatFromImage(loadedImgs[3], 1, 0.58, 2.0, 0x67734d, 0.8);
  metalOlive.metalness = 0.35;
  const metalBurnt = makeMatFromImage(loadedImgs[3], 1, 0.86, 3.0, 0x4a3e36, 1.4);
  metalBurnt.metalness = 0.45;
  const barrelRed = makeMatFromImage(loadedImgs[3], 1, 0.55, 2.0, 0xc2382a, 0.9);
  barrelRed.metalness = 0.4;
  const barrelBlue = makeMatFromImage(loadedImgs[3], 1, 0.58, 2.0, 0x3b6884, 0.9);
  barrelBlue.metalness = 0.4;

  const sandbagTex = makeSandbagTexture();
  const sandbag = new THREE.MeshStandardMaterial({ map: sandbagTex, color: 0xbdae92, roughness: 0.96, metalness: 0, bumpMap: sandbagTex, bumpScale: 0.015 });

  const woodTex = makeWoodTexture();
  const wood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.88, metalness: 0.02 });

  const crateOlive = makeMatFromImage(loadedImgs[3], 1, 0.65, 2.0, 0x596344, 0.7);
  crateOlive.metalness = 0.25;

  onProgress?.(0.85);
  const envMap = createEnvironmentMap(renderer);

  const camoDesertTex = makeCamoTexture(['#a49371', '#7b6b4c', '#584c35', '#bba986', '#4a432f'], 22);
  const camoUrbanTex = makeCamoTexture(['#3b4046', '#262a2e', '#525860', '#1c1f22', '#646b72'], 18);
  const camoGhillieTex = makeCamoTexture(['#595e39', '#3d4527', '#78774b', '#2c311e', '#6d623c'], 24);
  const camoDesert = new THREE.MeshStandardMaterial({ map: camoDesertTex, bumpMap: camoDesertTex, bumpScale: 0.004, roughness: 0.9 });
  const camoUrban = new THREE.MeshStandardMaterial({ map: camoUrbanTex, bumpMap: camoUrbanTex, bumpScale: 0.004, roughness: 0.88 });
  const camoGhillie = new THREE.MeshStandardMaterial({ map: camoGhillieTex, bumpMap: camoGhillieTex, bumpScale: 0.008, roughness: 0.98 });

  const corduraCoyoteTex = makeCorduraTexture('#7e6c4b', '#6d5c3e');
  const corduraOliveTex = makeCorduraTexture('#495239', '#3d452f');
  const corduraBlackTex = makeCorduraTexture('#24272b', '#1b1d20');
  const tireTex = makeTireTreadTexture();

  const gunmetalTex = makeGunmetalHD();
  const polymerTex = makePolymerHD();
  const carbonTex = makeCarbonFiberHD();
  const knurlTex = makeKnurlHD();
  const rockTex = makeRockHD();

  const gunmetalHD = hdStandard(gunmetalTex, { metalness: 0.88, baseRough: 0.36, bumpScale: 0.65, envMap });
  const polymerHD = hdStandard(polymerTex, { metalness: 0.08, baseRough: 0.72, bumpScale: 0.95, envMap });
  const carbonHD = hdStandard(carbonTex, { metalness: 0.55, baseRough: 0.34, bumpScale: 0.8, envMap });
  const knurlHD = hdStandard(knurlTex, { metalness: 0.82, baseRough: 0.46, bumpScale: 1.15, envMap });

  const makeContainerMat = (base: string, rust: string, label: string) => hdStandard(makeContainerHD(base, rust, label), { metalness: 0.45, baseRough: 0.62, bumpScale: 0.9, envMap });
  const containerRed = makeContainerMat('#8c352a', '#5e2c1b', 'MAERSK • 482910');
  const containerBlue = makeContainerMat('#264f6b', '#61351e', 'MSC  •  774102');
  const containerOlive = makeContainerMat('#4d563b', '#5e3c22', 'US MIL • 07-A');
  const containerYellow = makeContainerMat('#b88922', '#6c3f1c', 'CMA  •  119304');
  const rockHD = hdStandard(rockTex, { metalness: 0.02, baseRough: 0.9, bumpScale: 1.3, envMap });

  const set: TextureSet = {
    asphalt,
    trimConcrete: new THREE.MeshStandardMaterial({ color: 0xb2a996, roughness: 0.9, metalness: 0.02 }),
    concrete,
    brick,
    concreteDark,
    sandPlaster,
    metalRust,
    metalOlive,
    metalBurnt,
    barrelRed,
    barrelBlue,
    sandbag,
    wood,
    crateOlive,
    shemaghTan: new THREE.MeshStandardMaterial({ map: makeShemaghTexture('#c8b693', '#27231e'), roughness: 0.94, side: THREE.DoubleSide }),
    shemaghRed: new THREE.MeshStandardMaterial({ map: makeShemaghTexture('#d8d0c2', '#8f221b'), roughness: 0.94, side: THREE.DoubleSide }),
    corduraCoyote: new THREE.MeshStandardMaterial({ map: corduraCoyoteTex, bumpMap: corduraCoyoteTex, bumpScale: 0.006, roughness: 0.88 }),
    corduraOlive: new THREE.MeshStandardMaterial({ map: corduraOliveTex, bumpMap: corduraOliveTex, bumpScale: 0.006, roughness: 0.86 }),
    corduraBlack: new THREE.MeshStandardMaterial({ map: corduraBlackTex, bumpMap: corduraBlackTex, bumpScale: 0.005, roughness: 0.84 }),
    kevlarHelmet: new THREE.MeshStandardMaterial({ color: 0x565946, roughness: 0.72, metalness: 0.12 }),
    leatherBoot: new THREE.MeshStandardMaterial({ color: 0x3b2f24, roughness: 0.68, metalness: 0.08 }),
    carSilver: new THREE.MeshStandardMaterial({ map: makeCarPaintTexture('#9ca3a8', '#83898d'), roughness: 0.36, metalness: 0.62, envMapIntensity: 1.05 }),
    carTaxi: new THREE.MeshStandardMaterial({ map: makeCarPaintTexture('#dfb03c', '#c9992c'), roughness: 0.42, metalness: 0.32, envMapIntensity: 0.85 }),
    carMaroon: new THREE.MeshStandardMaterial({ map: makeCarPaintTexture('#6e2624', '#581e1c'), roughness: 0.38, metalness: 0.48, envMapIntensity: 0.95 }),
    carSlate: new THREE.MeshStandardMaterial({ map: makeCarPaintTexture('#384958', '#2c3a46'), roughness: 0.38, metalness: 0.54, envMapIntensity: 0.95 }),
    carWhite: new THREE.MeshStandardMaterial({ map: makeCarPaintTexture('#d8d4c8', '#beb7a6'), roughness: 0.46, metalness: 0.25, envMapIntensity: 0.8 }),
    ballisticGlass: new THREE.MeshStandardMaterial({ color: 0x1b3a32, roughness: 0.08, metalness: 0.85, envMapIntensity: 1.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.24, metalness: 0.92, envMapIntensity: 1.25 }),
    tireRubber: new THREE.MeshStandardMaterial({ color: 0x222325, bumpMap: tireTex, bumpScale: 0.015, roughness: 0.92 }),
    headlightMat: new THREE.MeshStandardMaterial({ color: 0xdde6ee, emissive: 0x443828, emissiveIntensity: 0.25, roughness: 0.15, metalness: 0.6 }),
    taillightMat: new THREE.MeshStandardMaterial({ color: 0x8f1612, emissive: 0x300504, emissiveIntensity: 0.25, roughness: 0.22, metalness: 0.4 }),
    amberLightMat: new THREE.MeshStandardMaterial({ color: 0xd97a18, emissive: 0x3b1c04, emissiveIntensity: 0.25, roughness: 0.25, metalness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x18232b, roughness: 0.1, metalness: 0.88, envMapIntensity: 1.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 }),
    gunMetal: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.34, metalness: 0.86, envMapIntensity: 1.2 }),
    gunPolymer: new THREE.MeshStandardMaterial({ color: 0x1d1f21, roughness: 0.68, metalness: 0.15 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x33373b, roughness: 0.42, metalness: 0.75 }),
    camoDesert,
    camoUrban,
    camoGhillie,
    uniformDark: new THREE.MeshStandardMaterial({ color: 0x2b2d2f, roughness: 0.92 }),
    vestTactical: new THREE.MeshStandardMaterial({ map: corduraCoyoteTex, bumpMap: corduraCoyoteTex, bumpScale: 0.006, roughness: 0.86 }),
    vestHeavy: new THREE.MeshStandardMaterial({ color: 0x393f34, roughness: 0.5, metalness: 0.32 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xa47c5d, roughness: 0.72 }),
    balaclava: new THREE.MeshStandardMaterial({ color: 0x222423, roughness: 0.94 }),
    palmBark: new THREE.MeshStandardMaterial({ map: makePalmBarkTexture(), roughness: 0.95 }),
    palmFrond: new THREE.MeshStandardMaterial({ map: makePalmFrondTexture(), color: 0xd8e8b8, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.72 }),
    dirtGround: new THREE.MeshStandardMaterial({ color: 0x8c7658, roughness: 1.0 }),
    roadLine: new THREE.MeshStandardMaterial({ color: 0xcfc6a8, roughness: 0.9, transparent: true, opacity: 0.55 }),
    waterTank: new THREE.MeshStandardMaterial({ color: 0xc9c4b8, roughness: 0.7 }),
    gunmetalHD,
    polymerHD,
    carbonHD,
    knurlHD,
    containerRed,
    containerBlue,
    containerOlive,
    containerYellow,
    rockHD,
    camoArctic: new THREE.MeshStandardMaterial({ map: makeCamoHD(['#d8dfe4', '#aab7c2', '#798a98', '#edf2f5'], false), roughness: 0.9 }),
    camoWoodland: new THREE.MeshStandardMaterial({ map: makeCamoHD(['#4d5e3b', '#2e3c25', '#7b7450', '#232d1c'], false), roughness: 0.92 }),
    sleeveMatColor: new THREE.Color(0x584f3b),
    weaponMetal: new THREE.MeshStandardMaterial({ color: 0x1d2025, map: gunmetalTex, normalMap: normalFromTexture(gunmetalTex, 2.4), roughnessMap: roughFromTexture(gunmetalTex, 0.36), roughness: 1, metalness: 0.85, envMap, envMapIntensity: 1.2 }),
    weaponPolymer: new THREE.MeshStandardMaterial({ color: 0x1d2025, map: polymerTex, normalMap: normalFromTexture(polymerTex, 3.2), roughness: 1, metalness: 0.12, bumpScale: 0.002 }),
    weaponFde: new THREE.MeshStandardMaterial({ color: 0x8f7c5e, map: polymerTex, normalMap: normalFromTexture(polymerTex, 2.4), roughness: 1, metalness: 0.08, envMap, envMapIntensity: 0.55 }),
    weaponAccent: new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0b4866, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.65 }),
    envMap,
  };

  // Apply subtle environment reflections everywhere for realistic sheen
  for (const val of Object.values(set)) {
    if (val instanceof THREE.MeshStandardMaterial) {
      val.envMap = envMap;
      if (val.envMapIntensity === 1) val.envMapIntensity = 0.45;
      val.needsUpdate = true;
    }
  }

  onProgress?.(1);
  return set;
}

export function createSpriteTextures(): SpriteTextures {
  return {
    muzzle: makeMuzzleTexture(),
    smoke: makeSmokeTexture(),
    spark: makeSparkTexture(),
    hole: makeHoleTexture(),
    scorch: makeScorchTexture(),
    blood: makeSmokeTexture(),
  };
}
