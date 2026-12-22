import * as THREE from 'three';
import { TextureSet, boxGeo } from './textures';

export type SedanVariant = 'silver' | 'taxi' | 'maroon' | 'slate' | 'burnt' | 'rusted';
export type PickupVariant = 'white' | 'tan';

let plateTexFront: THREE.CanvasTexture | null = null;
let taxiSignTex: THREE.CanvasTexture | null = null;
let checkerTex: THREE.CanvasTexture | null = null;

function getLicensePlateTex(): THREE.CanvasTexture {
  if (plateTexFront) return plateTexFront;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5e2d7';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#1d4f91';
  ctx.fillRect(0, 0, 38, 64);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IRQ', 19, 40);
  ctx.fillStyle = '#181818';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('48219 • A', 146, 44);
  plateTexFront = new THREE.CanvasTexture(c);
  plateTexFront.colorSpace = THREE.SRGBColorSpace;
  return plateTexFront;
}

function getTaxiSignTex(): THREE.CanvasTexture {
  if (taxiSignTex) return taxiSignTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2c12e';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#1a1814';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#141310';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TAXI  أجرة', 128, 64);
  taxiSignTex = new THREE.CanvasTexture(c);
  taxiSignTex.colorSpace = THREE.SRGBColorSpace;
  return taxiSignTex;
}

function getTaxiCheckerTex(): THREE.CanvasTexture {
  if (checkerTex) return checkerTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#151515' : '#f5f0e1';
    ctx.fillRect(i * 16, 0, 16, 16);
    ctx.fillStyle = i % 2 === 1 ? '#151515' : '#f5f0e1';
    ctx.fillRect(i * 16, 16, 16, 16);
  }
  checkerTex = new THREE.CanvasTexture(c);
  checkerTex.colorSpace = THREE.SRGBColorSpace;
  checkerTex.wrapS = THREE.RepeatWrapping;
  checkerTex.repeat.set(3, 1);
  return checkerTex;
}

// Extrudes a 2D side silhouette (u = +Z forward, v = +Y up) across X width, centered at X=0, with height-mapped UVs for car dust gradient
function extrudeSideProfile(shape: THREE.Shape, width: number, bevel = 0.045, yMin = 0.2, ySpan = 1.35): THREE.BufferGeometry {
  const innerDepth = Math.max(0.05, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 3,
    curveSegments: 12,
  });
  g.translate(0, 0, -innerDepth / 2);
  g.rotateY(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const x = pos.getX(i);
    const vNorm = Math.max(0.02, Math.min(0.98, (y - yMin) / ySpan));
    uv.setXY(i, (z + x * 0.5) * 0.28, vNorm);
  }
  uv.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

// Shared detailed wheel builder: tire + sidewall torus + alloy spokes or steel holes + brake disc + lug hub
function buildWheelUnit(radius: number, width: number, style: 'alloy' | 'steel' | 'beadlock', tex: TextureSet): THREE.Group {
  const w = new THREE.Group();

  // Main tire tread cylinder (axis along X)
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width * 0.84, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tex.tireRubber);
  tire.castShadow = true;
  tire.receiveShadow = true;
  w.add(tire);

  // Rounded tire shoulders (left & right sidewalls)
  const shoulderR = radius * 0.83;
  const tubeR = radius * 0.17;
  const torusGeo = new THREE.TorusGeometry(shoulderR, tubeR, 10, 24);
  torusGeo.rotateY(Math.PI / 2);
  for (const sx of [-width * 0.34, width * 0.34]) {
    const sw = new THREE.Mesh(torusGeo, tex.rubber);
    sw.position.x = sx;
    sw.scale.set(0.55, 1, 1);
    w.add(sw);
  }

  // Dark inner wheel drum
  const wellGeo = new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, width * 0.86, 18);
  wellGeo.rotateZ(Math.PI / 2);
  w.add(new THREE.Mesh(wellGeo, tex.gunPolymer));

  // Brake disc rotor + caliper inside alloy wheels
  if (style === 'alloy') {
    const discGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.03, 16);
    discGeo.rotateZ(Math.PI / 2);
    w.add(new THREE.Mesh(discGeo, tex.darkMetal));

    // Rim lip ring
    const rimRing = new THREE.TorusGeometry(radius * 0.66, radius * 0.045, 8, 22);
    rimRing.rotateY(Math.PI / 2);
    for (const side of [-1, 1]) {
      const rMesh = new THREE.Mesh(rimRing, tex.chrome);
      rMesh.position.x = side * width * 0.41;
      w.add(rMesh);

      // 5 twin-style alloy spokes on outer faces
      for (let s = 0; s < 5; s++) {
        const ang = (s / 5) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.024, radius * 0.6, 0.048), tex.chrome);
        spoke.position.set(side * width * 0.4, Math.cos(ang) * radius * 0.32, Math.sin(ang) * radius * 0.32);
        spoke.rotation.x = -ang;
        w.add(spoke);
      }
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.17, radius * 0.19, 0.035, 12), tex.chrome);
      cap.rotation.z = Math.PI / 2;
      cap.position.x = side * width * 0.42;
      w.add(cap);
    }
  } else if (style === 'steel') {
    // Rusted/charred stamped steel rim for war wrecks
    const dishGeo = new THREE.CylinderGeometry(radius * 0.64, radius * 0.58, 0.05, 18);
    dishGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      const d = new THREE.Mesh(dishGeo, tex.metalRust);
      d.position.x = side * width * 0.39;
      w.add(d);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.22, radius * 0.24, 0.06, 12), tex.darkMetal);
      hub.rotation.z = Math.PI / 2;
      hub.position.x = side * width * 0.41;
      w.add(hub);
    }
  } else {
    // Military 12-bolt beadlock + CTIS geared portal hub (Humvee)
    const rimDish = new THREE.CylinderGeometry(radius * 0.62, radius * 0.58, 0.06, 20);
    rimDish.rotateZ(Math.PI / 2);
    const beadRing = new THREE.TorusGeometry(radius * 0.61, 0.028, 8, 20);
    beadRing.rotateY(Math.PI / 2);
    const boltGeo = new THREE.BoxGeometry(0.025, 0.024, 0.024);
    for (const side of [-1, 1]) {
      const dish = new THREE.Mesh(rimDish, tex.metalOlive);
      dish.position.x = side * width * 0.38;
      w.add(dish);
      const br = new THREE.Mesh(beadRing, tex.darkMetal);
      br.position.x = side * width * 0.42;
      w.add(br);
      for (let b = 0; b < 10; b++) {
        const a = (b / 10) * Math.PI * 2;
        const bm = new THREE.Mesh(boltGeo, tex.gunMetal);
        bm.position.set(side * width * 0.435, Math.cos(a) * radius * 0.61, Math.sin(a) * radius * 0.61);
        w.add(bm);
      }
      // Portal hub & CTIS guard bar
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.27, 0.08, 14), tex.darkMetal);
      hub.rotation.z = Math.PI / 2;
      hub.position.x = side * width * 0.42;
      w.add(hub);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.03, radius * 0.54, 0.07), tex.darkMetal);
      guard.position.x = side * width * 0.455;
      w.add(guard);
    }
  }

  return w;
}

let cachedSedanTubGeo: THREE.BufferGeometry | null = null;
let cachedSedanGlassGeo: THREE.BufferGeometry | null = null;
let cachedPickupBodyGeo: THREE.BufferGeometry | null = null;
let cachedPickupGlassGeo: THREE.BufferGeometry | null = null;

function getSedanGlassGeo(): THREE.BufferGeometry {
  if (cachedSedanGlassGeo) return cachedSedanGlassGeo;
  const s = new THREE.Shape();
  s.moveTo(-1.24, 0.93);
  s.lineTo(-0.85, 1.45);
  s.lineTo(0.49, 1.45);
  s.lineTo(0.87, 0.92);
  s.closePath();
  cachedSedanGlassGeo = extrudeSideProfile(s, 1.52, 0.02, 0.92, 0.55);
  return cachedSedanGlassGeo;
}

function getPickupGlassGeo(): THREE.BufferGeometry {
  if (cachedPickupGlassGeo) return cachedPickupGlassGeo;
  const s = new THREE.Shape();
  s.moveTo(-0.35, 1.05);
  s.lineTo(-0.31, 1.66);
  s.lineTo(0.56, 1.66);
  s.lineTo(0.94, 1.04);
  s.closePath();
  cachedPickupGlassGeo = extrudeSideProfile(s, 1.62, 0.02, 1.04, 0.65);
  return cachedPickupGlassGeo;
}

function getSedanTubGeo(): THREE.BufferGeometry {
  if (cachedSedanTubGeo) return cachedSedanTubGeo;
  const s = new THREE.Shape();
  const rArch = 0.405;
  const zRearW = -1.36;
  const zFrontW = 1.38;
  const archY = 0.34;

  // Trace counter-clockwise starting behind rear wheel arch
  s.moveTo(-2.22, 0.34);
  s.lineTo(-2.28, 0.44);
  s.lineTo(-2.26, 0.64);
  s.lineTo(-2.18, 0.84); // rear taillight top
  s.lineTo(-1.26, 0.96); // trunk decklid -> base of C-pillar
  s.lineTo(0.86, 0.93);  // cabin beltline -> base of windshield
  s.lineTo(1.98, 0.80);  // sloped aerodynamic hood
  s.lineTo(2.19, 0.68);  // nose header
  s.lineTo(2.27, 0.48);  // front bumper face
  s.lineTo(2.20, 0.27);  // front air dam chin
  s.lineTo(zFrontW + rArch, 0.25);

  // Front wheel arch cutout (arc over wheel from front to back)
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI; // 0 (+Z) to PI (-Z)
    s.lineTo(zFrontW + Math.cos(a) * rArch, archY + Math.sin(a) * rArch);
  }
  // Rocker sill between wheels
  s.lineTo(zRearW + rArch, 0.24);
  // Rear wheel arch cutout
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    s.lineTo(zRearW + Math.cos(a) * rArch, archY + Math.sin(a) * rArch);
  }
  s.lineTo(-2.12, 0.28);
  s.closePath();

  cachedSedanTubGeo = extrudeSideProfile(s, 1.84, 0.055, 0.22, 1.3);
  return cachedSedanTubGeo;
}

export function buildDetailedSedan(
  scene: THREE.Scene,
  tex: TextureSet,
  x: number,
  z: number,
  ry: number,
  variant: SedanVariant
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);

  const isWreck = variant === 'burnt' || variant === 'rusted';
  const bodyMat =
    variant === 'silver' ? tex.carSilver :
    variant === 'taxi' ? tex.carTaxi :
    variant === 'maroon' ? tex.carMaroon :
    variant === 'slate' ? tex.carSlate :
    variant === 'rusted' ? tex.metalRust :
    tex.metalBurnt;

  const trimMat = isWreck ? tex.metalRust : tex.gunPolymer;
  const brightTrim = isWreck ? tex.darkMetal : tex.chrome;

  // Slight suspension sag / flat-tire tilt on burnt wrecks
  const bodyRoot = new THREE.Group();
  if (variant === 'burnt') {
    bodyRoot.rotation.z = 0.035;
    bodyRoot.rotation.x = 0.02;
    bodyRoot.position.y = -0.03;
  }
  g.add(bodyRoot);

  const addM = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, rx = 0, ryL = 0, rz = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    if (rx || ryL || rz) m.rotation.set(rx, ryL, rz);
    m.castShadow = shadow;
    m.receiveShadow = true;
    bodyRoot.add(m);
    return m;
  };

  // 1. Sculpted lower body shell with wheel arches & bevels
  addM(getSedanTubGeo(), bodyMat, 0, 0, 0);

  // Dark inner wheel-well liners + undercarriage chassis pan so arches are closed inside
  addM(new THREE.BoxGeometry(1.56, 0.24, 4.15), tex.rubber, 0, 0.38, 0, 0, 0, 0, false);
  for (const wz of [1.38, -1.36]) {
    const archCap = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 1.72, 14, 1, false, 0, Math.PI), tex.rubber);
    archCap.rotation.z = Math.PI / 2;
    // Cylinder half-arc orient upward
    archCap.rotation.order = 'ZYX';
    archCap.rotation.z = Math.PI / 2;
    archCap.rotation.x = -Math.PI / 2;
    archCap.position.set(0, 0.34, wz);
    bodyRoot.add(archCap);
  }

  // Sculpted hood panel crease / power bulge (popped open on burnt wreck!)
  if (variant === 'burnt') {
    // Engine bay cavity + engine block visible under popped hood
    addM(new THREE.BoxGeometry(1.42, 0.28, 1.02), tex.rubber, 0, 0.74, 1.48, 0, 0, 0, false);
    addM(new THREE.BoxGeometry(0.52, 0.32, 0.62), tex.darkMetal, 0, 0.82, 1.42, 0, 0, 0, false); // engine block
    addM(new THREE.BoxGeometry(0.44, 0.08, 0.54), tex.metalRust, 0, 0.99, 1.42, 0, 0, 0, false); // valve cover
    addM(new THREE.BoxGeometry(1.15, 0.32, 0.08), tex.darkMetal, 0, 0.78, 2.02, 0, 0, 0, false); // radiator
    const poppedHood = addM(boxGeo(1.66, 0.05, 1.18, 2), bodyMat, 0, 0.98, 1.42, -0.22, 0.03, 0);
    void poppedHood;
  } else {
    // Subtle raised center hood contour
    addM(boxGeo(1.16, 0.035, 1.12, 2), bodyMat, 0, 0.875, 1.44, 0.115, 0, 0, false);
  }

  // 2. Tapered Greenhouse: Flush Roof Crown + Exact A, B, C Pillars
  const roofMat = bodyMat;
  addM(boxGeo(1.50, 0.055, 1.38, 2), roofMat, 0, 1.468, -0.18);
  addM(boxGeo(1.38, 0.025, 1.26, 2), roofMat, 0, 1.502, -0.18, 0, 0, 0, false);
  addM(new THREE.BoxGeometry(0.028, 0.018, 1.34), trimMat, -0.73, 1.49, -0.18, 0, 0, 0, false);
  addM(new THREE.BoxGeometry(0.028, 0.018, 1.34), trimMat, 0.73, 1.49, -0.18, 0, 0, 0, false);
  addM(new THREE.BoxGeometry(0.036, 0.07, 0.13), trimMat, 0, 1.535, -0.72, -0.25, 0, 0, false);

  for (const side of [-1, 1]) {
    const xP = side * 0.755;
    // A-pillar from (0.87, 0.92) to (0.49, 1.46): dx=0.38, dy=0.54 -> len=0.66, angle=-0.612
    addM(new THREE.BoxGeometry(0.065, 0.65, 0.085), bodyMat, xP, 1.19, 0.68, -0.615, 0, 0);
    // B-pillar divider
    addM(new THREE.BoxGeometry(0.048, 0.53, 0.10), trimMat, xP, 1.195, -0.14, 0, 0, 0);
    // C-pillar from (-1.24, 0.93) to (-0.85, 1.46): dz=0.39, dy=0.53 -> len=0.66, angle=+0.635
    addM(new THREE.BoxGeometry(0.085, 0.65, 0.17), bodyMat, xP, 1.195, -1.045, 0.635, 0, 0);
  }

  // 3. Detailed Cabin Interior (visible on open wrecks & subtly framed inside intact cars)
  addM(new THREE.BoxGeometry(1.44, 0.28, 0.40), tex.gunPolymer, 0, 0.98, 0.60, 0, 0, 0, false);
  addM(new THREE.BoxGeometry(0.40, 0.11, 0.20), tex.rubber, -0.36, 1.14, 0.56, -0.15, 0, 0, false);
  addM(new THREE.CylinderGeometry(0.028, 0.032, 0.26, 8), tex.darkMetal, -0.36, 1.08, 0.40, 1.15, 0, 0, false);
  const sWheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 8, 16), tex.rubber);
  sWheel.position.set(-0.36, 1.13, 0.29);
  sWheel.rotation.x = -0.42;
  bodyRoot.add(sWheel);
  addM(new THREE.BoxGeometry(0.20, 0.20, 0.72), tex.rubber, 0, 0.84, 0.12, 0, 0, 0, false);
  for (const sx of [-0.38, 0.38]) {
    const seatMat = isWreck ? tex.metalBurnt : tex.uniformDark;
    addM(new THREE.BoxGeometry(0.44, 0.14, 0.46), seatMat, sx, 0.78, 0.02, 0, 0, 0, false);
    addM(new THREE.BoxGeometry(0.42, 0.50, 0.10), seatMat, sx, 1.05, -0.18, -0.16, 0, 0, false);
    addM(new THREE.BoxGeometry(0.22, 0.16, 0.08), seatMat, sx, 1.36, -0.22, -0.1, 0, 0, false);
  }
  addM(new THREE.BoxGeometry(1.36, 0.44, 0.13), isWreck ? tex.metalBurnt : tex.uniformDark, 0, 1.03, -0.84, -0.14, 0, 0, false);

  // 4. Flush Trapezoidal Glass Greenhouse (zero protruding corners!) + Wipers
  if (!isWreck) {
    addM(getSedanGlassGeo(), tex.glass, 0, 0, 0, 0, 0, 0, false);
    addM(new THREE.BoxGeometry(0.50, 0.018, 0.02), trimMat, -0.26, 0.94, 0.88, 0, 0.12, -0.05, false);
    addM(new THREE.BoxGeometry(0.50, 0.018, 0.02), trimMat, 0.28, 0.94, 0.88, 0, 0.12, -0.05, false);
  } else if (variant === 'rusted') {
    addM(new THREE.BoxGeometry(1.34, 0.24, 0.025), tex.glass, 0, 1.05, -1.14, 0.62, 0, 0, false);
  }

  // 5. Front & Rear Bumpers, Grille, Headlights, Taillights, Mirrors, Handles, Plates
  // Sculpted front & rear bumper moldings
  addM(new THREE.BoxGeometry(1.92, 0.24, 0.18), isWreck ? tex.darkMetal : bodyMat, 0, 0.42, 2.24);
  addM(new THREE.BoxGeometry(1.94, 0.06, 0.20), trimMat, 0, 0.52, 2.25, 0, 0, 0, false); // black bumper rub strip
  addM(new THREE.BoxGeometry(1.16, 0.11, 0.06), tex.rubber, 0, 0.33, 2.31, 0, 0, 0, false); // lower intake mesh

  addM(new THREE.BoxGeometry(1.92, 0.26, 0.20), isWreck ? tex.darkMetal : bodyMat, 0, 0.45, -2.23);
  addM(new THREE.BoxGeometry(1.94, 0.06, 0.22), trimMat, 0, 0.56, -2.24, 0, 0, 0, false);

  // Radiator grille + horizontal chrome bars + badge
  addM(new THREE.BoxGeometry(0.88, 0.20, 0.05), brightTrim, 0, 0.68, 2.24, -0.08, 0, 0, false);
  addM(new THREE.BoxGeometry(0.82, 0.16, 0.055), tex.rubber, 0, 0.68, 2.245, -0.08, 0, 0, false);
  for (const gy of [0.64, 0.68, 0.72]) {
    addM(new THREE.BoxGeometry(0.80, 0.016, 0.06), brightTrim, 0, gy, 2.25, -0.08, 0, 0, false);
  }
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 12), brightTrim);
  badge.rotation.x = Math.PI / 2;
  badge.position.set(0, 0.68, 2.275);
  bodyRoot.add(badge);

  // Headlight assemblies + amber corner indicators
  for (const side of [-1, 1]) {
    addM(new THREE.BoxGeometry(0.38, 0.15, 0.08), isWreck ? tex.rubber : tex.headlightMat, side * 0.67, 0.69, 2.21, -0.08, side * 0.12, 0, false);
    if (!isWreck) {
      // Inner projector bulb rings
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.03, 10), tex.chrome);
      bulb.rotation.x = Math.PI / 2;
      bulb.position.set(side * 0.63, 0.69, 2.24);
      bodyRoot.add(bulb);
    }
    // Corner amber blinker
    addM(new THREE.BoxGeometry(0.09, 0.14, 0.10), isWreck ? tex.darkMetal : tex.amberLightMat, side * 0.89, 0.69, 2.15, 0, side * 0.35, 0, false);

    // Rear wrap-around taillight cluster (red brake + amber turn + white reverse)
    addM(new THREE.BoxGeometry(0.42, 0.16, 0.09), isWreck ? tex.darkMetal : tex.taillightMat, side * 0.69, 0.74, -2.20, 0.06, -side * 0.1, 0, false);
    if (!isWreck) {
      addM(new THREE.BoxGeometry(0.36, 0.04, 0.095), tex.amberLightMat, side * 0.69, 0.79, -2.205, 0.06, -side * 0.1, 0, false);
      addM(new THREE.BoxGeometry(0.16, 0.035, 0.096), tex.headlightMat, side * 0.58, 0.74, -2.21, 0.06, 0, 0, false);
    }

    // Side body rub molding, door seam lines, 2 door handles, side wing mirror
    addM(new THREE.BoxGeometry(0.025, 0.045, 1.84), trimMat, side * 0.955, 0.56, -0.02, 0, 0, 0, false);
    // Door handles (front & rear)
    for (const hz of [0.02, -0.74]) {
      addM(new THREE.BoxGeometry(0.032, 0.032, 0.14), brightTrim, side * 0.96, 0.84, hz, 0, 0, 0, false);
    }
    // Side mirror on stalk (one missing on burnt wreck for realism!)
    if (!(variant === 'burnt' && side === 1)) {
      addM(new THREE.BoxGeometry(0.09, 0.03, 0.05), trimMat, side * 0.92, 0.97, 0.56, 0, 0, 0, false);
      addM(new THREE.BoxGeometry(0.14, 0.095, 0.08), isWreck ? trimMat : bodyMat, side * 0.99, 0.99, 0.54, 0, -side * 0.18, 0, false);
      if (!isWreck) {
        addM(new THREE.BoxGeometry(0.11, 0.075, 0.01), tex.chrome, side * 0.99, 0.99, 0.498, 0, -side * 0.18, 0, false);
      }
    }
  }

  // Trunk garnish bar + front & rear license plates + twin exhaust tailpipes
  addM(new THREE.BoxGeometry(0.68, 0.04, 0.04), brightTrim, 0, 0.78, -2.22, 0, 0, 0, false);
  if (!isWreck) {
    const plateMat = new THREE.MeshStandardMaterial({ map: getLicensePlateTex(), roughness: 0.5 });
    addM(new THREE.BoxGeometry(0.42, 0.105, 0.02), plateMat, 0, 0.45, 2.335, 0, 0, 0, false);
    addM(new THREE.BoxGeometry(0.42, 0.105, 0.02), plateMat, 0, 0.68, -2.23, 0, Math.PI, 0, false);
  }
  const pipeGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.28, 10);
  pipeGeo.rotateX(Math.PI / 2);
  addM(pipeGeo, tex.darkMetal, -0.54, 0.27, -2.24, 0, 0, 0, false);
  addM(pipeGeo, tex.darkMetal, -0.45, 0.27, -2.24, 0, 0, 0, false);

  // Taxi livery extras (roof sign + checkered side stripe)
  if (variant === 'taxi') {
    const signMat = new THREE.MeshStandardMaterial({ map: getTaxiSignTex(), roughness: 0.35, emissive: 0x3a2a05, emissiveIntensity: 0.35 });
    addM(new THREE.BoxGeometry(0.56, 0.17, 0.18), signMat, 0, 1.59, -0.05);
    const chkMat = new THREE.MeshStandardMaterial({ map: getTaxiCheckerTex(), roughness: 0.6 });
    addM(new THREE.BoxGeometry(0.015, 0.07, 1.85), chkMat, -0.96, 0.76, -0.02, 0, 0, 0, false);
    addM(new THREE.BoxGeometry(0.015, 0.07, 1.85), chkMat, 0.96, 0.76, -0.02, 0, 0, 0, false);
  }

  // 6. Four Sculpted Wheels
  const wheelStyle = isWreck ? 'steel' : 'alloy';
  for (const [wx, wz, steer] of [
    [-0.86, 1.38, 0.08],
    [0.86, 1.38, 0.08],
    [-0.86, -1.36, 0],
    [0.86, -1.36, 0],
  ] as [number, number, number][]) {
    const wh = buildWheelUnit(0.34, 0.23, wheelStyle, tex);
    wh.position.set(wx, variant === 'burnt' && wx > 0 && wz > 0 ? 0.29 : 0.34, wz);
    if (steer && !isWreck) wh.rotation.y = steer;
    g.add(wh);
  }

  return g;
}

function getPickupCabGeo(): THREE.BufferGeometry {
  if (cachedPickupBodyGeo) return cachedPickupBodyGeo;
  const s = new THREE.Shape();
  const rArch = 0.45;
  const zFrontW = 1.48;
  const archY = 0.42;

  // Front cab + hood section from z = -0.35 (back of double cab) to z = +2.32 (nose)
  s.moveTo(-0.35, 0.44);
  s.lineTo(-0.35, 1.06); // cab beltline
  s.lineTo(0.92, 1.04);  // base of windshield
  s.lineTo(2.08, 0.94);  // high truck hood
  s.lineTo(2.28, 0.80);  // grille top
  s.lineTo(2.32, 0.48);  // front bumper
  s.lineTo(zFrontW + rArch, 0.40);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    s.lineTo(zFrontW + Math.cos(a) * rArch, archY + Math.sin(a) * rArch);
  }
  s.lineTo(-0.35, 0.40);
  s.closePath();

  cachedPickupBodyGeo = extrudeSideProfile(s, 1.88, 0.05, 0.35, 1.35);
  return cachedPickupBodyGeo;
}

export function buildPickupTechnical(
  scene: THREE.Scene,
  tex: TextureSet,
  x: number,
  z: number,
  ry: number,
  variant: PickupVariant = 'white'
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);

  const bodyMat = variant === 'white' ? tex.carWhite : tex.sandPlaster;
  const stripeMat = variant === 'white' ? tex.carMaroon : tex.metalOlive;

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, rx = 0, ryL = 0, rz = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    if (rx || ryL || rz) m.rotation.set(rx, ryL, rz);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Chassis frame rails + solid axles + differentials
  add(new THREE.BoxGeometry(1.12, 0.16, 4.45), tex.darkMetal, 0, 0.44, 0, 0, 0, 0, false);
  for (const az of [1.48, -1.42]) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.78, 8), tex.darkMetal);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.40, az);
    g.add(axle);
    add(new THREE.SphereGeometry(0.13, 10, 8), tex.darkMetal, 0.12, 0.40, az, 0, 0, 0, false);
  }

  // Front sculpted cab & hood
  add(getPickupCabGeo(), bodyMat, 0, 0, 0);
  // Flush trapezoidal cab glass + cab roof + exact A/B/C pillars
  add(getPickupGlassGeo(), tex.glass, 0, 0, 0, 0, 0, 0, false);
  add(boxGeo(1.66, 0.065, 0.94, 2), bodyMat, 0, 1.675, 0.12);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.075, 0.73, 0.095), bodyMat, side * 0.805, 1.35, 0.75, -0.55, 0, 0);
    add(new THREE.BoxGeometry(0.06, 0.62, 0.11), tex.gunPolymer, side * 0.805, 1.35, 0.18, 0, 0, 0);
    add(new THREE.BoxGeometry(0.095, 0.63, 0.13), bodyMat, side * 0.805, 1.35, -0.31, 0.06, 0, 0);
    // Side running board step
    add(new THREE.BoxGeometry(0.18, 0.05, 1.55), tex.darkMetal, side * 0.98, 0.38, 0.35);
    // Side tactical stripe
    add(new THREE.BoxGeometry(0.015, 0.11, 4.2), stripeMat, side * 0.955, 0.86, -0.05, 0, 0, 0, false);
    // Wing mirror
    add(new THREE.BoxGeometry(0.16, 0.14, 0.07), tex.gunPolymer, side * 1.04, 1.14, 0.68, 0, -side * 0.15, 0, false);
  }
  // Interior cab seats & dash
  add(new THREE.BoxGeometry(1.62, 0.32, 0.38), tex.gunPolymer, 0, 1.10, 0.72, 0, 0, 0, false);
  add(new THREE.BoxGeometry(1.48, 0.52, 0.45), tex.uniformDark, 0, 1.02, 0.15, 0, 0, 0, false);

  // Open Rear Cargo Bed (side walls, front bulkhead, floor, tailgate)
  add(boxGeo(1.84, 0.09, 1.98, 2), tex.darkMetal, 0, 0.68, -1.36); // ribbed floor
  for (const side of [-1, 1]) {
    add(boxGeo(0.11, 0.50, 1.98, 2), bodyMat, side * 0.89, 0.93, -1.36);
    // Flared rear fender arch
    add(boxGeo(0.09, 0.14, 0.92, 1), tex.gunPolymer, side * 0.96, 0.82, -1.42);
    add(boxGeo(0.09, 0.14, 0.92, 1), tex.gunPolymer, side * 0.96, 0.82, 1.48);
  }
  add(boxGeo(1.88, 0.48, 0.09, 2), bodyMat, 0, 0.93, -2.32); // tailgate
  add(new THREE.BoxGeometry(1.92, 0.18, 0.16), tex.darkMetal, 0, 0.52, -2.38); // rear steel step bumper

  // Black Tubular Roll-Bar / Sport Bar in bed with 3 roof spotlights
  const barR = 0.038;
  add(new THREE.CylinderGeometry(barR, barR, 1.62, 10), tex.gunPolymer, 0, 1.76, -0.52, 0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(barR, barR, 0.64, 10), tex.gunPolymer, side * 0.78, 1.46, -0.52);
    add(new THREE.CylinderGeometry(barR * 0.85, barR * 0.85, 0.86, 10), tex.gunPolymer, side * 0.78, 1.44, -0.90, 0.76, 0, 0);
  }
  for (const lx of [-0.42, 0, 0.42]) {
    const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.08, 12), tex.gunPolymer);
    spot.rotation.x = Math.PI / 2;
    spot.position.set(lx, 1.85, -0.50);
    g.add(spot);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.065, 12), tex.headlightMat);
    lens.position.set(lx, 1.85, -0.458);
    g.add(lens);
  }

  // Bed Cargo: Military olive crate + 2 red/olive jerrycans + angled spare wheel
  add(boxGeo(0.78, 0.42, 0.54, 1), tex.crateOlive, -0.36, 0.93, -0.88, 0, 0.08, 0);
  add(boxGeo(0.34, 0.46, 0.18, 1), tex.barrelRed, 0.52, 0.95, -0.82, 0, -0.15, 0);
  add(boxGeo(0.34, 0.46, 0.18, 1), tex.metalOlive, 0.52, 0.95, -1.08, 0, 0.05, 0);
  const spare = buildWheelUnit(0.38, 0.25, 'alloy', tex);
  spare.rotation.z = 1.22;
  spare.position.set(0.05, 0.92, -1.72);
  g.add(spare);

  // Front Grille, Headlights, Heavy Tubular Bull-Bar Bumper & Taillights
  add(new THREE.BoxGeometry(1.94, 0.24, 0.20), tex.darkMetal, 0, 0.54, 2.34);
  // Bull-bar push tubes
  add(new THREE.BoxGeometry(1.12, 0.055, 0.055), tex.darkMetal, 0, 0.94, 2.45);
  add(new THREE.BoxGeometry(1.52, 0.05, 0.05), tex.darkMetal, 0, 0.72, 2.45);
  for (const bx of [-0.52, 0.52]) {
    add(new THREE.BoxGeometry(0.06, 0.48, 0.08), tex.darkMetal, bx, 0.72, 2.43);
  }
  add(new THREE.BoxGeometry(1.02, 0.26, 0.06), tex.rubber, 0, 0.80, 2.31, 0, 0, 0, false);
  for (const gy of [0.74, 0.80, 0.86]) {
    add(new THREE.BoxGeometry(0.98, 0.025, 0.07), tex.chrome, 0, gy, 2.32, 0, 0, 0, false);
  }
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.36, 0.19, 0.08), tex.headlightMat, side * 0.72, 0.82, 2.28, 0, side * 0.1, 0, false);
    add(new THREE.BoxGeometry(0.11, 0.32, 0.09), tex.taillightMat, side * 0.88, 0.94, -2.33, 0, 0, 0, false);
  }

  // 4 Raised Off-Road Wheels
  for (const [wx, wz] of [[-0.92, 1.48], [0.92, 1.48], [-0.92, -1.42], [0.92, -1.42]]) {
    const wh = buildWheelUnit(0.40, 0.26, 'alloy', tex);
    wh.position.set(wx, 0.40, wz);
    g.add(wh);
  }

  return g;
}

let cachedHumveeHullGeo: THREE.BufferGeometry | null = null;

function getHumveeHullGeo(): THREE.BufferGeometry {
  if (cachedHumveeHullGeo) return cachedHumveeHullGeo;
  const s = new THREE.Shape();
  const rArch = 0.53;
  const zFrontW = 1.62;
  const zRearW = -1.62;
  const archY = 0.49;

  s.moveTo(-2.52, 0.62);
  s.lineTo(-2.55, 1.24);
  s.lineTo(-1.72, 2.16); // sloped fastback rear hatch
  s.lineTo(0.68, 2.18);  // armored cabin roof line
  s.lineTo(1.06, 1.44);  // raked ballistic windshield
  s.lineTo(2.32, 1.28);  // wide gently sloped HMMWV hood
  s.lineTo(2.50, 0.92);  // slanted 7-slot nose
  s.lineTo(2.44, 0.66);  // high approach angle front underbody
  s.lineTo(zFrontW + rArch, 0.56);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    s.lineTo(zFrontW + Math.cos(a) * rArch, archY + Math.sin(a) * rArch);
  }
  s.lineTo(zRearW + rArch, 0.54);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    s.lineTo(zRearW + Math.cos(a) * rArch, archY + Math.sin(a) * rArch);
  }
  s.lineTo(-2.42, 0.58);
  s.closePath();

  cachedHumveeHullGeo = extrudeSideProfile(s, 2.24, 0.05, 0.48, 1.75);
  return cachedHumveeHullGeo;
}

export function buildDetailedHumvee(
  scene: THREE.Scene,
  tex: TextureSet,
  x: number,
  z: number,
  ry: number
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);

  const hullMat = tex.metalOlive;
  const armorTan = tex.corduraCoyote;

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, rx = 0, ryL = 0, rz = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    if (rx || ryL || rz) m.rotation.set(rx, ryL, rz);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // 1. Main Sculpted Armored Hull + Undercarriage Skid Plate & Differentials
  add(getHumveeHullGeo(), hullMat, 0, 0, 0);
  add(new THREE.BoxGeometry(1.76, 0.24, 4.35), tex.darkMetal, 0, 0.58, 0, 0, 0, 0, false);

  // Hood cooling louver grid + rubber hold-down latches
  add(new THREE.BoxGeometry(1.18, 0.045, 0.72), tex.gunPolymer, 0, 1.38, 1.66, 0.12, 0, 0, false);
  for (let lz = 1.38; lz <= 1.94; lz += 0.08) {
    add(new THREE.BoxGeometry(1.10, 0.055, 0.025), tex.darkMetal, 0, 1.38 + (1.66 - lz) * 0.12, lz, 0.12, 0, 0, false);
  }

  // 2. Iconic 7-Slot Slanted Humvee Grille + Recessed Round Headlights + Heavy Winch Bumper
  add(new THREE.BoxGeometry(1.26, 0.36, 0.08), tex.darkMetal, 0, 1.09, 2.44, -0.34, 0, 0, false);
  for (let s = -3; s <= 3; s++) {
    add(new THREE.BoxGeometry(0.11, 0.28, 0.09), tex.rubber, s * 0.165, 1.09, 2.445, -0.34, 0, 0, false);
  }
  for (const side of [-1, 1]) {
    // Round recessed headlight + amber turn signal
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.06, 16), tex.headlightMat);
    hl.rotation.x = Math.PI / 2 - 0.34;
    hl.position.set(side * 0.79, 1.10, 2.43);
    g.add(hl);
    const bl = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.06, 12), tex.amberLightMat);
    bl.rotation.x = Math.PI / 2 - 0.34;
    bl.position.set(side * 0.99, 1.13, 2.41);
    g.add(bl);
  }

  // Front Steel Winch Bumper, Winch Drum & Tubular Brush Guard
  add(new THREE.BoxGeometry(2.42, 0.26, 0.28), tex.darkMetal, 0, 0.76, 2.58);
  const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.44, 12), tex.gunMetal);
  winch.rotation.z = Math.PI / 2;
  winch.position.set(0, 0.80, 2.66);
  g.add(winch);
  // Brush guard bars & D-ring recovery shackles
  add(new THREE.BoxGeometry(2.18, 0.06, 0.06), tex.darkMetal, 0, 1.38, 2.62);
  add(new THREE.BoxGeometry(2.18, 0.055, 0.055), tex.darkMetal, 0, 1.06, 2.66);
  for (const bx of [-1.02, -0.58, 0.58, 1.02]) {
    add(new THREE.BoxGeometry(0.055, 0.62, 0.06), tex.darkMetal, bx, 1.08, 2.63);
  }
  for (const sx of [-0.66, 0.66]) {
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.018, 6, 12), tex.darkMetal);
    shackle.rotation.y = Math.PI / 2;
    shackle.position.set(sx, 0.72, 2.74);
    g.add(shackle);
  }

  // 3. Split Ballistic Windshield + Up-Armored X-Braced Doors + Snorkel + Side Mirrors
  // Two-pane ballistic windshield with center steel divider & thick frames
  add(new THREE.BoxGeometry(2.04, 0.66, 0.08), tex.darkMetal, 0, 1.81, 0.88, -0.47, 0, 0, false);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.88, 0.52, 0.09), tex.ballisticGlass, side * 0.48, 1.81, 0.885, -0.47, 0, 0, false);
    add(new THREE.BoxGeometry(0.42, 0.022, 0.03), tex.rubber, side * 0.48, 1.60, 1.02, 0, 0, -0.1, false); // wipers

    // Front & Rear Up-Armored Doors (raised plate + X-stamped ribs + hinges + bolted ballistic window)
    for (const dz of [0.30, -0.66]) {
      const doorX = side * 1.155;
      add(boxGeo(0.05, 0.86, 0.84, 1.5), hullMat, doorX, 1.24, dz);
      // X-stamping reinforcement bars on lower door
      add(new THREE.BoxGeometry(0.065, 0.045, 0.76), hullMat, doorX, 1.16, dz, 0.48, 0, 0, false);
      add(new THREE.BoxGeometry(0.065, 0.045, 0.76), hullMat, doorX, 1.16, dz, -0.48, 0, 0, false);
      // Armored window frame + emerald ballistic glass
      add(new THREE.BoxGeometry(0.07, 0.46, 0.68), tex.darkMetal, side * 1.14, 1.86, dz, 0, 0, 0, false);
      add(new THREE.BoxGeometry(0.08, 0.34, 0.56), tex.ballisticGlass, side * 1.14, 1.86, dz, 0, 0, 0, false);
      // Heavy exterior bullet hinges + combat latch
      add(new THREE.BoxGeometry(0.08, 0.09, 0.05), tex.darkMetal, doorX, 1.48, dz + 0.38, 0, 0, 0, false);
      add(new THREE.BoxGeometry(0.08, 0.09, 0.05), tex.darkMetal, doorX, 0.96, dz + 0.38, 0, 0, 0, false);
      add(new THREE.BoxGeometry(0.085, 0.05, 0.12), tex.gunMetal, doorX, 1.42, dz - 0.30, 0, 0, 0, false);
    }

    // Twin-arm military West-Coast side mirror
    add(new THREE.BoxGeometry(0.22, 0.025, 0.025), tex.darkMetal, side * 1.24, 1.98, 0.68, 0, 0, 0, false);
    add(new THREE.BoxGeometry(0.22, 0.025, 0.025), tex.darkMetal, side * 1.24, 1.66, 0.68, 0, 0, 0, false);
    add(new THREE.BoxGeometry(0.06, 0.34, 0.15), tex.gunPolymer, side * 1.34, 1.82, 0.68, 0, -side * 0.2, 0, false);
  }

  // Right-side Air Cleaner Drum + Fording Snorkel Stack
  const cleaner = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 14), tex.gunPolymer);
  cleaner.position.set(-1.22, 1.44, 1.06);
  g.add(cleaner);
  const snorkel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.88, 10), tex.gunPolymer);
  snorkel.position.set(-1.22, 1.92, 0.90);
  snorkel.rotation.x = 0.32;
  g.add(snorkel);

  // Rear Cargo Rack: Spare Beadlock Wheel + 2 NATO Jerrycans + Whip Comms Antenna + Taillights
  add(new THREE.BoxGeometry(2.38, 0.22, 0.24), tex.darkMetal, 0, 0.78, -2.60);
  const rearSpare = buildWheelUnit(0.45, 0.32, 'beadlock', tex);
  rearSpare.rotation.y = Math.PI / 2;
  rearSpare.position.set(-0.46, 1.38, -2.68);
  g.add(rearSpare);
  add(boxGeo(0.35, 0.48, 0.18, 1), tex.crateOlive, 0.44, 1.28, -2.62);
  add(boxGeo(0.35, 0.48, 0.18, 1), armorTan, 0.84, 1.28, -2.62);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.22, 0.12, 0.08), tex.taillightMat, side * 0.94, 1.12, -2.56, 0, 0, 0, false);
  }
  // Tall flexible whip antenna on rear left corner
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.022, 1.95, 6), tex.darkMetal);
  ant.position.set(1.06, 2.95, -2.15);
  ant.rotation.x = -0.14;
  g.add(ant);

  // 4. OGPK 360° Armored Roof Gunner Turret + M2HB .50 Cal Browning HMG
  const turret = new THREE.Group();
  turret.position.set(0, 2.20, -0.18);
  turret.rotation.y = 0.22; // slightly angled for dynamic combat posture
  g.add(turret);

  const ringBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.14, 16), tex.darkMetal);
  ringBase.position.y = 0.07;
  turret.add(ringBase);

  // 7-sided octagonal armor shield plates around gunner with ballistic vision windows
  const shieldSides = 7;
  for (let i = 0; i < shieldSides; i++) {
    // Leave rear hatch gap slightly lower
    const a = ((i - 3) / 8) * Math.PI * 2; // covers front & flanks (~315 deg)
    const r = 0.58;
    const plate = new THREE.Mesh(boxGeo(0.46, 0.52, 0.05, 1), hullMat);
    plate.position.set(Math.sin(a) * r, 0.38, Math.cos(a) * r);
    plate.rotation.y = a;
    plate.rotation.x = -0.12;
    plate.castShadow = true;
    turret.add(plate);
    if (i >= 1 && i <= 5) {
      const vBlock = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 0.065), tex.ballisticGlass);
      vBlock.position.set(Math.sin(a) * r, 0.50, Math.cos(a) * r);
      vBlock.rotation.y = a;
      vBlock.rotation.x = -0.12;
      turret.add(vBlock);
    }
  }

  // Pintle Mount + Detailed M2HB .50 Cal Heavy Machine Gun
  const pintle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 10), tex.darkMetal);
  pintle.position.set(0, 0.44, 0.48);
  turret.add(pintle);
  const m2 = new THREE.Group();
  m2.position.set(0, 0.66, 0.44);
  turret.add(m2);
  // Heavy receiver box + top feed cover
  m2.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.17, 0.58), tex.gunMetal));
  const topCover = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.46), tex.darkMetal);
  topCover.position.set(0, 0.10, -0.02);
  m2.add(topCover);
  // Perforated barrel cooling shroud + long heavy .50 BMG barrel + flash suppressor
  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.38, 12), tex.darkMetal);
  shroud.rotation.x = Math.PI / 2;
  shroud.position.set(0, 0.02, 0.46);
  m2.add(shroud);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.72, 12), tex.gunMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, 0.82);
  m2.add(barrel);
  const hider = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.11, 10), tex.darkMetal);
  hider.rotation.x = Math.PI / 2;
  hider.position.set(0, 0.02, 1.20);
  m2.add(hider);
  // Rear spade grips + olive .50 cal ammo can + brass cartridge belt
  for (const gx of [-0.08, 0.08]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), tex.gunPolymer);
    grip.position.set(gx, 0.01, -0.34);
    m2.add(grip);
  }
  const ammoBox = new THREE.Mesh(boxGeo(0.18, 0.24, 0.30, 1), tex.crateOlive);
  ammoBox.position.set(0.18, -0.04, 0.06);
  m2.add(ammoBox);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.14), new THREE.MeshStandardMaterial({ color: 0xc99c42, metalness: 0.88, roughness: 0.28 }));
  belt.position.set(0.11, 0.07, 0.06);
  belt.rotation.z = -0.35;
  m2.add(belt);

  // 5. Four Chunky Military Beadlock Wheels
  for (const [wx, wz, steer] of [
    [-1.14, 1.62, -0.10],
    [1.14, 1.62, -0.10],
    [-1.14, -1.62, 0],
    [1.14, -1.62, 0],
  ] as [number, number, number][]) {
    const wh = buildWheelUnit(0.47, 0.35, 'beadlock', tex);
    wh.position.set(wx, 0.47, wz);
    if (steer) wh.rotation.y = steer;
    g.add(wh);
  }

  return g;
}
