import * as THREE from 'three';
import { SurfaceType } from './types';
import { TextureSet, boxGeo, makeSignTexture } from './textures';
import { buildDetailedHumvee, buildDetailedSedan, buildPickupTechnical, PickupVariant, SedanVariant } from './vehicles';

export interface Collider {
  cx: number; cy: number; cz: number;
  hw: number; hh: number; hd: number;
  yaw: number; cos: number; sin: number;
  mat: SurfaceType;
  blocksMove: boolean;
  blocksBullet: boolean;
  walkable: boolean;
}

export interface Ramp {
  minX: number; maxX: number; minZ: number; maxZ: number;
  h0: number; h1: number; // height at min coord -> max coord along axis
  axis: 'x' | 'z';
}

export interface Barrel {
  id: number;
  pos: THREE.Vector3;
  mesh: THREE.Group;
  hp: number;
  alive: boolean;
  collider: Collider;
}

export interface FireSource {
  pos: THREE.Vector3;
  scale: number;
  light?: THREE.PointLight;
  phase: number;
  lampOnly?: boolean;
  color?: number;
}

export interface RayHit {
  dist: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  mat: SurfaceType;
  collider: Collider;
}

export interface MapZone { name: string; x: number; z: number; r: number }

export interface WorldData {
  bounds: number;
  zones: MapZone[];
  menuCam: { pos: [number, number, number]; look: [number, number, number]; sway: number };
  weather: 'none' | 'snow';
  exposure: number;
  mapId: string;
  colliders: Collider[];
  ramps: Ramp[];
  barrels: Barrel[];
  fires: FireSource[];
  smokeColumns: THREE.Vector3[];
  spawnPoints: THREE.Vector3[];
  ammoCrates: THREE.Vector3[];
  playerStart: THREE.Vector3;
  sunLight: THREE.DirectionalLight;
  skyMat: THREE.ShaderMaterial;
  update: (time: number, playerPos: THREE.Vector3) => void;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export function buildWorld(scene: THREE.Scene, tex: TextureSet, shadowMapSize = 2048, isMobile = false): WorldData {
  const colliders: Collider[] = [];
  const ramps: Ramp[] = [];
  const barrels: Barrel[] = [];
  const fires: FireSource[] = [];
  const smokeColumns: THREE.Vector3[] = [];
  const spawnPoints: THREE.Vector3[] = [];
  const ammoCrates: THREE.Vector3[] = [];

  scene.background = new THREE.Color(0xc78552);
  scene.fog = new THREE.FogExp2(0xc78552, 0.0046);
  scene.environment = tex.envMap;
  scene.environmentIntensity = 0.3;

  // ---------- Lighting ----------
  const hemi = new THREE.HemisphereLight(0x8fb8d8, 0x6b5238, 0.58);
  scene.add(hemi);

  const sunDir = new THREE.Vector3(-0.26, 0.19, -0.95).normalize();
  const sunLight = new THREE.DirectionalLight(0xffa54d, 4.4);
  sunLight.position.copy(sunDir).multiplyScalar(110);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.left = -48;
  sunLight.shadow.camera.right = 48;
  sunLight.shadow.camera.top = 48;
  sunLight.shadow.camera.bottom = -48;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 280;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Soft bounce fill from opposite side so shadowed facades keep detail
  const fillLight = new THREE.DirectionalLight(0x6e9bc4, 0.22);
  fillLight.position.set(40, 35, 50);
  scene.add(fillLight);

  // ---------- Sky dome with procedural sunset clouds ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform float uTime;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 horizon = vec3(0.92, 0.4, 0.15);
        vec3 midSky = vec3(0.55, 0.38, 0.34);
        vec3 zenith = vec3(0.11, 0.22, 0.36);
        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.2, h));
        col = mix(col, zenith, smoothstep(0.14, 0.75, h));

        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.42, 0.12) * pow(sd, 16.0) * 0.55;
        col += vec3(1.2, 0.72, 0.3) * pow(sd, 110.0) * 1.3;
        col += vec3(3.0, 2.2, 1.2) * smoothstep(0.999, 0.9995, sd);

        // Clouds projected on sky plane
        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.14) * 1.35 + vec2(uTime * 0.004, 0.0);
          float c = fbm(uv * 1.4);
          float cov = smoothstep(0.43, 0.74, c);
          float lit = pow(sd, 3.0);
          vec3 cloudDark = vec3(0.19, 0.16, 0.2);
          vec3 cloudLit = mix(vec3(0.75, 0.38, 0.24), vec3(1.3, 0.6, 0.25), lit);
          vec3 cloudCol = mix(cloudDark, cloudLit, smoothstep(0.45, 0.85, fbm(uv * 2.7 + 2.0)) * (0.4 + lit));
          col = mix(col, cloudCol, cov * smoothstep(0.015, 0.12, d.y) * 0.85);
        }
        // Horizon dust haze band
        col = mix(col, vec3(0.8, 0.42, 0.19), (1.0 - smoothstep(0.0, 0.13, h)) * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(800, 40, 24), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  // ---------- Collision helpers ----------
  const addCol = (cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw = 0, mat: SurfaceType = 'concrete', blocksMove = true, walkable = true, blocksBullet = true) => {
    const c: Collider = {
      cx, cy, cz,
      hw: w / 2, hh: h / 2, hd: d / 2,
      yaw, cos: Math.cos(yaw), sin: Math.sin(yaw),
      mat, blocksMove, walkable, blocksBullet,
    };
    colliders.push(c);
    return c;
  };

  // Solid box mesh + collider in one call (pos is bottom center)
  const solidBox = (x: number, yBottom: number, z: number, w: number, h: number, d: number, mat: THREE.Material, opts: { yaw?: number; sMat?: SurfaceType; move?: boolean; bullet?: boolean; walk?: boolean; mpt?: number; shadow?: boolean } = {}) => {
    const mpt = opts.mpt ?? 3;
    const geo = boxGeo(w, h, d, mpt);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, yBottom + h / 2, z);
    m.rotation.y = opts.yaw || 0;
    m.castShadow = opts.shadow ?? true;
    m.receiveShadow = true;
    scene.add(m);
    const c = addCol(x, yBottom + h / 2, z, w, h, d, opts.yaw || 0, opts.sMat || 'concrete', opts.move ?? true, opts.walk ?? true, opts.bullet ?? true);
    return { mesh: m, col: c };
  };

  // ---------- Instanced detail batching (unit boxes -> InstancedMesh per material) ----------
  interface BatchItem { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx?: number; rz?: number }
  const batches = new Map<string, { mat: THREE.Material; items: BatchItem[]; shadow: boolean }>();
  const batchKey = (mat: THREE.Material) => (mat as unknown as { uuid: string }).uuid;
  const bBox = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, shadow = true, rx = 0, rz = 0) => {
    const k = batchKey(mat) + (shadow ? 's' : 'n');
    if (!batches.has(k)) batches.set(k, { mat, items: [], shadow });
    batches.get(k)!.items.push({ x, y, z, sx, sy, sz, ry, rx, rz });
  };
  const flushBatches = () => {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    batches.forEach(({ mat, items, shadow }) => {
      const inst = new THREE.InstancedMesh(unit, mat, items.length);
      items.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx || 0, it.ry, it.rz || 0);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.castShadow = shadow;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.instanceMatrix.needsUpdate = true;
      scene.add(inst);
    });
  };

  // Contact shadow blob texture for grounding props realistically
  const csCanvas = document.createElement('canvas');
  csCanvas.width = csCanvas.height = 128;
  const csCtx = csCanvas.getContext('2d')!;
  const csGrad = csCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.55)');
  csGrad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const csTex = new THREE.CanvasTexture(csCanvas);
  const csMat = new THREE.MeshBasicMaterial({ map: csTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const csGeo = new THREE.PlaneGeometry(1, 1);
  csGeo.rotateX(-Math.PI / 2);
  const contactShadows: { x: number; z: number; sx: number; sz: number; y?: number; ry?: number }[] = [];
  const addContact = (x: number, z: number, sx: number, sz: number, y = 0.015, ry = 0) => contactShadows.push({ x, z, sx, sz, y, ry });

  // ---------- Ground & Roads ----------
  const groundGeo = new THREE.PlaneGeometry(700, 700);
  const groundUv = groundGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < groundUv.count; i++) groundUv.setXY(i, groundUv.getX(i) * 90, groundUv.getY(i) * 90);
  const ground = new THREE.Mesh(groundGeo, tex.asphalt);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Faded boulevard center lines & crosswalks
  for (let z = -48; z <= 48; z += 5) {
    if (Math.abs(z) < 10) continue;
    bBox(tex.roadLine, 0, 0.008, z, 0.22, 0.006, 2.6, 0, false);
    bBox(tex.roadLine, -44, 0.008, z, 0.18, 0.006, 2.2, 0, false);
    bBox(tex.roadLine, 44, 0.008, z, 0.18, 0.006, 2.2, 0, false);
  }
  // Cross street markings
  for (let x = -48; x <= 48; x += 5) {
    if (Math.abs(x) < 10) continue;
    bBox(tex.roadLine, x, 0.008, 0, 2.6, 0.006, 0.2, 0, false);
  }
  // Crosswalk zebra stripes
  for (let i = -6; i <= 6; i += 1.6) {
    bBox(tex.roadLine, i, 0.009, 12, 0.75, 0.006, 3.4, 0, false);
    bBox(tex.roadLine, i, 0.009, -12, 0.75, 0.006, 3.4, 0, false);
    bBox(tex.roadLine, 12, 0.009, i, 3.4, 0.006, 0.75, 0, false);
    bBox(tex.roadLine, -12, 0.009, i, 3.4, 0.006, 0.75, 0, false);
  }
  // Sidewalk curbs (walkable 0.14m high — step-up handles smoothly)
  const curbSegs: [number, number, number, number][] = [
    [-12.2, -32, 0.6, 34], [-12.2, 32, 0.6, 34], [12.2, -32, 0.6, 34], [12.2, 32, 0.6, 34],
    [-32, -12.2, 34, 0.6], [32, -12.2, 34, 0.6], [-32, 12.2, 34, 0.6], [32, 12.2, 34, 0.6],
  ];
  for (const [cx, cz, w, d] of curbSegs) {
    solidBox(cx, 0, cz, w, 0.14, d, tex.concreteDark, { sMat: 'concrete', shadow: false, mpt: 2 });
  }

  // Craters & scorch marks on the street (decals + rubble rims)
  const scorchCanvasMat = new THREE.MeshStandardMaterial({ color: 0x2a231c, roughness: 1, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const craterSpots: [number, number, number][] = [[-4, 6, 4.5], [5, -18, 5.2], [-22, -2, 4], [24, 26, 5], [3, 38, 4], [-34, 28, 3.6], [35, -32, 4.2]];
  for (const [cx, cz, r] of craterSpots) {
    const cm = new THREE.Mesh(new THREE.CircleGeometry(r, 26), scorchCanvasMat);
    cm.rotation.x = -Math.PI / 2;
    cm.position.set(cx, 0.014, cz);
    cm.receiveShadow = true;
    scene.add(cm);
    // Crater rim chunks (visual rubble ring — low so players walk past easily)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const rr = r * (0.75 + Math.random() * 0.3);
      bBox(tex.concreteDark, cx + Math.cos(a) * rr, 0.06, cz + Math.sin(a) * rr, 0.3 + Math.random() * 0.45, 0.16 + Math.random() * 0.2, 0.3 + Math.random() * 0.4, Math.random() * 3, false, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6);
    }
  }

  // Rubble scatter (instanced irregular stones)
  const rubbleGeo = new THREE.DodecahedronGeometry(0.35, 0);
  const rubbleInst = new THREE.InstancedMesh(rubbleGeo, tex.concreteDark, 340);
  {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 340; i++) {
      // Cluster rubble near building walls
      const side = Math.floor(Math.random() * 4);
      const along = (Math.random() - 0.5) * 96;
      const wallOff = 14.5 + Math.random() * 4.5;
      const rx = side === 0 ? -wallOff : side === 1 ? wallOff : along;
      const rz = side === 2 ? -wallOff : side === 3 ? wallOff : along;
      dummy.position.set(rx, 0.06, rz);
      dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const s = 0.35 + Math.random() * 1.2;
      dummy.scale.set(s, s * 0.55, s * 0.85);
      dummy.updateMatrix();
      rubbleInst.setMatrixAt(i, dummy.matrix);
    }
    rubbleInst.receiveShadow = true;
    rubbleInst.castShadow = false;
    scene.add(rubbleInst);
  }

  // ---------- Buildings ----------
  const signMatStreet = new THREE.MeshStandardMaterial({ map: makeSignTexture('AL-RASHID ST.', 'الرشيد  •  SECTOR 07', '#1d4b38', '#ece8d8'), roughness: 0.7 });
  const signMatRestricted = new THREE.MeshStandardMaterial({ map: makeSignTexture('RESTRICTED', 'MILITARY ZONE — KEEP OUT', '#d8b23a', '#1d1a14'), roughness: 0.75 });
  const signMatHotel = new THREE.MeshStandardMaterial({ map: makeSignTexture('HOTEL AL-NOUR', 'VACANCY  •  ROOMS', '#7a2b22', '#f2dfb8'), roughness: 0.8 });

  const buildFacadeBlock = (cx: number, cz: number, w: number, h: number, d: number, wallMat: THREE.Material, seed: number) => {
    solidBox(cx, 0, cz, w, h, d, wallMat, { mpt: 2.1, sMat: 'concrete' });
    // Roof parapet lip & cornice bands (clean solid trim material)
    bBox(tex.trimConcrete, cx, h + 0.25, cz, w + 0.4, 0.5, d + 0.4, 0);
    const floors = Math.floor(h / 3.4);
    for (let f = 1; f < floors; f++) {
      const fy = f * 3.4;
      bBox(tex.trimConcrete, cx, fy - 0.15, cz, w + 0.2, 0.18, d + 0.2, 0);
    }
    // Windows on all 4 sides (frames, sills, lintels, glass panes, AC units, balconies)
    const rng = (n: number) => {
      const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const darkInterior = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.95 });
    const addWindowsOnSide = (len: number, side: number) => {
      // side: 0 = -Z face, 1 = +Z face, 2 = -X face, 3 = +X face
      const cols = Math.max(2, Math.floor((len - 2.4) / 3.2));
      const step = len / (cols + 0.2);
      for (let f = 0; f < floors; f++) {
        const wy = 1.85 + f * 3.4;
        for (let c = 0; c < cols; c++) {
          const off = -len / 2 + step * (c + 0.6);
          const isDoor = f === 0 && c === Math.floor(cols / 2) && (side === 1 || side === 3);
          const ww = isDoor ? 1.5 : 1.35;
          const wh = isDoor ? 2.4 : 1.55;
          const y = isDoor ? 1.2 : wy;
          let wx = cx, wz = cz, ry = 0;
          if (side === 0) { wx += off; wz -= d / 2 + 0.03; ry = 0; }
          if (side === 1) { wx += off; wz += d / 2 + 0.03; ry = 0; }
          if (side === 2) { wx -= w / 2 + 0.03; wz += off; ry = Math.PI / 2; }
          if (side === 3) { wx += w / 2 + 0.03; wz += off; ry = Math.PI / 2; }

          const cos = Math.cos(ry), sin = Math.sin(ry);
          // Place local frame offsets rotated around building face
          const place = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, mat: THREE.Material) => {
            const wxp = wx + lx * cos + lz * sin;
            const wzp = wz - lx * sin + lz * cos;
            bBox(mat, wxp, ly, wzp, sx, sy, sz, ry);
          };
          // Recess illusion: dark shadow box slightly behind glass, jambs & sill protruding
          place(0, y, -0.02, ww + 0.1, wh + 0.1, 0.06, darkInterior);
          if (!isDoor) {
            place(0, y, 0.04, ww, wh, 0.05, tex.glass);
            // Mullion cross bars
            place(0, y, 0.075, 0.05, wh, 0.04, tex.darkMetal);
            place(0, y + 0.15, 0.075, ww, 0.05, 0.04, tex.darkMetal);
          } else {
            place(0, y - 0.15, 0.03, ww, wh - 0.3, 0.06, tex.metalRust);
          }
          // Sill & lintel
          place(0, y - wh / 2 - 0.06, 0.14, ww + 0.32, 0.12, 0.32, tex.trimConcrete);
          place(0, y + wh / 2 + 0.12, 0.09, ww + 0.28, 0.2, 0.22, tex.trimConcrete);
          // Side jambs
          place(-ww / 2 - 0.08, y, 0.07, 0.14, wh, 0.16, tex.trimConcrete);
          place(ww / 2 + 0.08, y, 0.07, 0.14, wh, 0.16, tex.trimConcrete);
          // Random wooden shutters (some closed, some angled open)
          const r = rng(f * 31 + c * 7 + side * 101);
          if (r > 0.42 && !isDoor) {
            const sw = ww * 0.5;
            place(-ww / 2 - sw / 2 - 0.12, y, 0.11, sw, wh, 0.04, tex.wood);
            place(ww / 2 + sw / 2 + 0.12, y, 0.11, sw, wh, 0.04, tex.wood);
          }
          // AC unit below some windows
          if (r > 0.68 && !isDoor) {
            place(ww * 0.2, y - wh / 2 - 0.36, 0.32, 0.78, 0.52, 0.56, tex.waterTank);
          }
          // Balcony on a few 2nd/3rd floor windows
          if (f >= 1 && r > 0.86) {
            place(0, y - wh / 2 - 0.15, 0.65, ww + 1.1, 0.16, 1.3, tex.concreteDark);
            place(0, y - wh / 2 + 0.4, 1.24, ww + 1.1, 0.95, 0.06, tex.darkMetal);
            place(-(ww / 2 + 0.5), y - wh / 2 + 0.4, 0.65, 0.06, 0.95, 1.2, tex.darkMetal);
            place(ww / 2 + 0.5, y - wh / 2 + 0.4, 0.65, 0.06, 0.95, 1.2, tex.darkMetal);
          }
        }
      }
    };
    addWindowsOnSide(w, 0);
    addWindowsOnSide(w, 1);
    addWindowsOnSide(d, 2);
    addWindowsOnSide(d, 3);

    // Rooftop clutter: water tanks, AC boxes, antennas, dish
    bBox(tex.waterTank, cx - w * 0.22, h + 1.1, cz + d * 0.18, 2.2, 1.8, 2.2, 0);
    bBox(tex.darkMetal, cx - w * 0.22, h + 0.2, cz + d * 0.18, 2.5, 0.4, 2.5, 0);
    bBox(tex.concreteDark, cx + w * 0.25, h + 0.65, cz - d * 0.2, 1.6, 1.3, 1.4, 0.3);
    bBox(tex.darkMetal, cx + w * 0.1, h + 2.6, cz, 0.08, 5.2, 0.08, 0);
    bBox(tex.darkMetal, cx + w * 0.1, h + 4.6, cz, 1.4, 0.05, 0.05, 0.4);
    addContact(cx, cz, w + 5, d + 5, 0.012);
  };

  // Perimeter city blocks (leaving wide boulevards at X=0, X=±36? Layout grid)
  // Main boulevard runs North-South along X ∈ [-11, 11]; East-West street along Z ∈ [-11, 11].
  // Secondary alleys at X ∈ [-36, -26] etc. Let's place buildings on 4 quadrant blocks with inner courtyards.
  buildFacadeBlock(-26, -27, 18, 13.6, 20, tex.sandPlaster, 1);
  buildFacadeBlock(26, -27, 18, 17, 20, tex.brick, 2);
  buildFacadeBlock(-26, 28, 18, 10.2, 20, tex.concrete, 3);
  buildFacadeBlock(26, 28, 18, 13.6, 20, tex.sandPlaster, 4);

  // Outer ring buildings (backdrop & boundary)
  buildFacadeBlock(-46, -24, 10, 16, 22, tex.brick, 5);
  buildFacadeBlock(46, -24, 10, 19, 22, tex.concrete, 6);
  buildFacadeBlock(-46, 24, 10, 14, 22, tex.sandPlaster, 7);
  buildFacadeBlock(46, 24, 10, 17, 22, tex.brick, 8);
  buildFacadeBlock(-24, -46, 20, 15, 10, tex.concrete, 9);
  buildFacadeBlock(24, -46, 20, 18, 10, tex.sandPlaster, 10);
  buildFacadeBlock(-24, 46, 20, 14, 10, tex.brick, 11);
  buildFacadeBlock(24, 46, 20, 16, 10, tex.concrete, 12);

  // Perimeter blast walls closing the 4 cardinal street exits at ±50m
  solidBox(0, 0, -51, 24, 4.2, 1.4, tex.concrete, { mpt: 3 });
  solidBox(0, 0, 51, 24, 4.2, 1.4, tex.concrete, { mpt: 3 });
  solidBox(-51, 0, 0, 1.4, 4.2, 24, tex.concrete, { mpt: 3 });
  solidBox(51, 0, 0, 1.4, 4.2, 24, tex.concrete, { mpt: 3 });
  // Razor wire coils along top of perimeter blast walls
  for (let i = -10; i <= 10; i += 0.85) {
    for (const [x, z, ry] of [[i, -51, Math.PI / 2], [i, 51, Math.PI / 2], [-51, i, 0], [51, i, 0]]) {
      bBox(tex.darkMetal, x, 4.45, z, 0.55, 0.55, 0.08, ry, false, 0.5, 0);
    }
  }

  // Outer invisible safety boundary (bullet-permeable? No — block bullets too so nothing escapes)
  addCol(0, 20, -53.5, 110, 40, 2, 0, 'concrete', true, false, true);
  addCol(0, 20, 53.5, 110, 40, 2, 0, 'concrete', true, false, true);
  addCol(-53.5, 20, 0, 2, 40, 110, 0, 'concrete', true, false, true);
  addCol(53.5, 20, 0, 2, 40, 110, 0, 'concrete', true, false, true);

  // ---------- Enterable North HQ Outpost with Overwatch Terrace & Ramp ----------
  // Located at X ∈ [-10, 10], Z ∈ [-36, -24] (occupying the north avenue mouth? Let's shift slightly off-center to keep north vista open: X ∈ [15, 33]? Better: West block inner side!)
  // Let's put a dedicated 2-story guardhouse / HQ with accessible roof at X ∈ [-11, 5]? Keep main boulevard (x -10..10) clear!
  // Place enterable outpost in South-West mid courtyard & East alley.
  // Outpost 1: West side near central intersection at (-17, -20) is inside block (-26,-27) footprint? Block (-26,-27) spans x[-35,-17], z[-37,-17].
  // So enterable structures go in open courtyards / corners between blocks and in the four open pocket corners!
  // Open spaces: quadrants around (±18..±22, ±18..±22) are building corners; main streets along x∈[-12,12] and z∈[-12,12].
  // Let's build an enterable 2-story command post along South boulevard side: at (-18, 18)? Block (-26,28) spans x[-35,-17], z[18,38] -> overlaps (-18,18)!
  // Instead carve a compact 2-story sandbagged command post in the SE plaza edge: center (-18, -19.5)? Also overlaps.
  // Solution: build our 2-story accessible terrace building flush against North-West perimeter gap at (x = -20, z = -8)? East-west street runs z∈[-11,11]! Keep that clear too!
  // Open plaza areas are the 4 quadrants' inner triangles and intersections of side alleys.
  // Let's add side streets at Z = ±38? Blocks occupy up to ±37..38, perimeter walls at ±51 -> ring road around outer buildings at z ∈ [-45,-40] etc.
  // Cleanest: build the accessible 2-story building into an open pocket at (x = 21, z = -20)? Overlaps block (26,-27).
  // Instead, add standalone low structures on wide avenues where they add cover & height without blocking main sightlines:
  // -> South end command bunker at (-7.5, 28) (9m wide x 10m long x 3.6m tall terrace on top + ramp along west side x=-13..-12). Fits inside sidewalk/boulevard edge x[-12, -3] leaving x[-3, 12] wide road!
  // Let's place a 2-story building in the NE & SW open side-alley pockets? Simpler & cleaner: adjust NW block slightly and put our custom 2-story building at (-21, -20) — shift NW block to (-29, -30) size 16x16! Let's instead build the custom enterable 2-story building at (0, -26)? That blocks north sunset view!
  // Decision: Put TWO accessible 1st-floor-roof + terrace buildings on the flanks of the main boulevard at (x = -17.5, z = 0)?? East-west street is there!
  // Best clean spot: 4 open corner plazas at (±19, ±14)? Block corners start at |x|>=17 and |z|>=17 (since block x center ±26 width 18 -> x∈[17,35], z∈[18,38]).
  // So area |x| < 17 and |z| < 17 (except curbs at ±12.2) is 100% OPEN central crossroads (34m x 34m)! And outer avenues along X=±40, Z=±40 are open too!
  // So put our custom enterable 2-story overwatch structure in the outer avenue at (-40, 0) facing East (toward center)! X = -40 is between block x=-35 and block x=-41... block (-46,-24) spans x[-51,-41], so x = -40 is 1m clear — tight.
  // Let's simply place the custom 2-story enterable building on the wide boulevard shoulder at (x = -7.2, z = -30)? Overlaps NW block? NW block x∈[-35,-17], so x=-7.2 width 8 -> x∈[-11.2, -3.2] is COMPLETELY OPEN (boulevard is x∈[-12,12]!)! Great!
  // Building at x = -7 (x∈[-11, -3]), z = -28 (z∈[-33, -23]) — sits on west shoulder of north boulevard, frames left side of sunset vista (sun at x≈-0.26*z -> around x=-9 at z=-35... slightly overlapping sunset glare; move to right shoulder x = +7.2 so sunset down left-center stays open!).
  // Let's put the enterable 2-story building on EAST shoulder of north boulevard at x = 7.2 (x∈[3.2, 11.2]), z = -28 (z∈[-33.5, -22.5]), height 3.8m roof terrace (low 3.8m so sunset above roof stays visible!).

  const buildOverwatchPost = (bxc: number, bzc: number) => {
    const W = 8, D = 10, H = 3.6, slabT = 0.25;
    // Floor slab (slightly raised)
    solidBox(bxc, 0, bzc, W, 0.2, D, tex.concreteDark, { sMat: 'concrete', mpt: 2.5 });
    // Ground floor walls with doorways & shooting windows (interior height H)
    // North & South walls (with central doorway 2m wide)
    for (const s of [-1, 1]) {
      const wz = bzc + s * (D / 2 - 0.2);
      solidBox(bxc - 2.6, 0.2, wz, 2.8, H - 0.2, 0.4, tex.sandPlaster, { mpt: 3 });
      solidBox(bxc + 2.6, 0.2, wz, 2.8, H - 0.2, 0.4, tex.sandPlaster, { mpt: 3 });
      solidBox(bxc, 2.5, wz, 2.4, H - 2.5, 0.4, tex.sandPlaster, { mpt: 3 }); // lintel above doorway
    }
    // East wall (toward center of map) with 3 big windows (sill height 1.05m, open above!) — great interior cover!
    const wxEast = bxc + W / 2 - 0.2;
    solidBox(wxEast, 0.2, bzc - 3.6, 0.4, H - 0.2, 2.8, tex.sandPlaster, { mpt: 3 });
    solidBox(wxEast, 0.2, bzc + 3.6, 0.4, H - 0.2, 2.8, tex.sandPlaster, { mpt: 3 });
    // Window sill wall along middle with gaps? Solid sill 1.05m then open window 1.6m tall then header
    solidBox(wxEast, 0.2, bzc, 0.4, 0.95, 4.6, tex.concrete, { mpt: 2 });
    solidBox(wxEast, 2.7, bzc, 0.4, H - 2.7 + 0.2, 4.6, tex.concrete, { mpt: 2 });
    // West wall solid (facing boulevard outer side)
    solidBox(bxc - W / 2 + 0.2, 0.2, bzc, 0.4, H - 0.2, D, tex.sandPlaster, { mpt: 3 });

    // Roof terrace slab (walkable!)
    solidBox(bxc, H, bzc, W + 0.5, slabT, D + 0.5, tex.concreteDark, { sMat: 'concrete', mpt: 3 });
    const roofY = H + slabT; // 3.85m
    // Parapet walls on N, S, E (waist height 0.95m — shoot over them, take cover behind!) with firing notches
    for (const s of [-1, 1]) {
      solidBox(bxc, roofY, bzc + s * (D / 2 + 0.05), W + 0.5, 0.95, 0.32, tex.concrete, { mpt: 2 });
    }
    solidBox(bxc + W / 2 + 0.05, roofY, bzc, 0.32, 0.95, D, tex.concrete, { mpt: 2 });
    // Partial west parapet leaving top of ramp opening (z from bzc+2 to bzc+5)
    solidBox(bxc - W / 2 - 0.05, roofY, bzc - 2.4, 0.32, 0.95, 5.2, tex.concrete, { mpt: 2 });

    // Sandbags on roof corners for extra cover aesthetic (visual on top of parapet corners)
    for (let i = 0; i < 4; i++) {
      bBox(tex.sandbag, bxc + W / 2 - 0.1, roofY + 0.95 + 0.16 * (i % 2), bzc - 3.5 + i * 0.65, 0.48, 0.32, 0.75, 0.1 * (i % 3));
    }

    // Exterior concrete staircase ramp along WEST side of building (clear of roof slab edge at bxc - 4.25)
    const rampX0 = bxc - W / 2 - 2.3, rampX1 = bxc - W / 2 - 0.35; // width 1.95m
    const rzStart = bzc + D / 2 + 6.5; // ground end (south)
    const rzEnd = bzc + D / 2 - 0.5;   // top end meeting roof edge (need landing walkway connecting ramp to roof!)
    const rampW = rampX1 - rampX0;
    const rampLen = Math.abs(rzStart - rzEnd);
    const rise = roofY;
    const angle = Math.atan2(rise, rampLen);
    const rampGeo = new THREE.BoxGeometry(rampW, 0.25, Math.sqrt(rampLen * rampLen + rise * rise));
    const rampMesh = new THREE.Mesh(rampGeo, tex.concrete);
    // Position center midway
    rampMesh.position.set((rampX0 + rampX1) / 2, rise / 2 - 0.08, (rzStart + rzEnd) / 2);
    rampMesh.rotation.x = angle; // as z increases from top(rzEnd, smaller z) to bottom(rzStart, larger z), height drops
    // Verify slope: rotation.x positive rotates -Z downward? Let's compute exact wedge instead for zero ambiguity!
    scene.remove(rampMesh);
    rampMesh.geometry.dispose();

    // Custom wedge ramp geometry (exact heights at both z ends!)
    const rx0 = rampX0, rx1 = rampX1;
    const zLow = rzStart, zHigh = rzEnd; // zLow has h=0, zHigh has h=roofY (since zLow > zHigh)
    const positions = new Float32Array([
      // Top sloped quad
      rx0, 0, zLow,   rx1, 0, zLow,   rx1, rise, zHigh,
      rx0, 0, zLow,   rx1, rise, zHigh, rx0, rise, zHigh,
      // West side triangle
      rx0, 0, zLow,   rx0, rise, zHigh, rx0, 0, zHigh,
      // East side triangle
      rx1, 0, zLow,   rx1, 0, zHigh,   rx1, rise, zHigh,
      // Back (high end) vertical face
      rx0, rise, zHigh, rx1, rise, zHigh, rx1, 0, zHigh,
      rx0, rise, zHigh, rx1, 0, zHigh, rx0, 0, zHigh,
    ]);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const uvArr = new Float32Array((positions.length / 3) * 2);
    for (let i = 0; i < positions.length / 3; i++) {
      uvArr[i * 2] = positions[i * 3] * 0.35;
      uvArr[i * 2 + 1] = (positions[i * 3 + 2] + positions[i * 3 + 1]) * 0.35;
    }
    wg.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    wg.computeVertexNormals();
    const wedgeMesh = new THREE.Mesh(wg, tex.concreteDark);
    wedgeMesh.castShadow = true;
    wedgeMesh.receiveShadow = true;
    scene.add(wedgeMesh);

    ramps.push({
      minX: rx0, maxX: rx1,
      minZ: Math.min(zLow, zHigh), maxZ: Math.max(zLow, zHigh),
      h0: 0, h1: roofY, // at minZ (zHigh) height is roofY? Handle explicitly below!
      axis: 'z',
    });
    // Overwrite ramp mapping via custom orientation flag on object:
    const rObj = ramps[ramps.length - 1] as Ramp & { invert?: boolean };
    rObj.invert = zLow > zHigh; // if minZ corresponds to h1 instead of h0
    // Stairs visual steps texture illusion: draw step strips on sloped ramp (visual bBox steps slightly recessed look via thin strips along slope)
    const steps = 18;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const zz = zLow + (zHigh - zLow) * t;
      const hh = rise * t;
      bBox(tex.concreteDark, (rx0 + rx1) / 2, hh + 0.015, zz, rampW - 0.04, 0.04, rampLen / steps + 0.04, 0, false);
    }
    // Solid landing bridge at roof height connecting ramp top to open west parapet entrance
    solidBox(bxc - 5.05, H, bzc + 4.2, 2.75, slabT, 2.05, tex.concreteDark, { sMat: 'concrete', mpt: 2 });
    // Outer side rail wall (visual + blocks bullets so you can't accidentally fall off side easily) — make it low so doesn't block movement weirdly: skip rail collider, keep visual posts!
    for (let p = 0; p <= 8; p++) {
      const t = p / 8;
      const zz = zLow + (zHigh - zLow) * t;
      const hh = rise * t;
      bBox(tex.darkMetal, rx0 + 0.05, hh + 0.5, zz, 0.06, 1.0, 0.06, 0);
    }
    // Handrail bar along ramp
    const railLen = Math.sqrt(rampLen * rampLen + rise * rise);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, railLen), tex.darkMetal);
    rail.position.set(rx0 + 0.05, rise / 2 + 0.95, (zLow + zHigh) / 2);
    rail.rotation.x = angle;
    scene.add(rail);

    // Small wooden ammo crate prop inside ground floor & on roof
    solidBox(bxc - 2.2, 0.2, bzc - 2.5, 1.1, 0.65, 0.65, tex.wood, { mpt: 1, sMat: 'wood' });
    solidBox(bxc - 2.2, roofY, bzc - 3.2, 1.0, 0.6, 0.6, tex.crateOlive, { mpt: 1, sMat: 'metal' });
  };

  // Build TWO accessible overwatch posts on the boulevard shoulders so flanks have height play:
  // Post A on East shoulder of North boulevard (x = 7.2, z = -28) — ramp on its west side (x≈2) leading down southward into boulevard
  buildOverwatchPost(7.2, -28);
  // Mirror second post on West shoulder of South boulevard? Our builder ramps to +Z and doors N/S — place second at (-7.2, 28) works with ramp going to z=39 (still within ±50 map)! Mirror x offsets via negative? Simpler: build one hero post on North boulevard East shoulder and another smaller bunker in South.
  buildOverwatchPost(-7.2, 27);
  // Note for second post ramp (west side x≈-12.8) still inside x=-12..-14 sidewalk/edge — plenty of space between curb and block x=-17 (5m gap!).

  // ---------- Concrete Jersey Barriers (cover!) ----------
  const jerseyBarrier = (x: number, z: number, ry = 0, length = 3.2) => {
    // Trapezoidal jersey profile via extruded shape
    const s = new THREE.Shape();
    s.moveTo(-0.36, 0); s.lineTo(0.36, 0); s.lineTo(0.36, 0.1);
    s.lineTo(0.16, 0.38); s.lineTo(0.12, 0.85); s.lineTo(-0.12, 0.85);
    s.lineTo(-0.16, 0.38); s.lineTo(-0.36, 0.1); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
    g.translate(0, 0, -length / 2);
    // UVs simple planar-ish -> use concrete texture (scale down repeat via material? ExtrudeGeometry UVs in meters, good with repeat! Our concrete map has MirroredRepeatWrapping so UV in meters works — 1 UV = 1 repeat. Scale UV down 0.3!)
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.33, uv.getY(i) * 0.33);
    const m = new THREE.Mesh(g, tex.concrete);
    m.position.set(x, 0, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    // Yellow/black hazard stripe bar on upper concrete
    bBox(tex.roadLine, x, 0.72, z, 0.27, 0.12, length * 0.94, ry, false);
    addCol(x, 0.44, z, 0.74, 0.88, length, ry, 'concrete', true, true, true);
    addContact(x, z, 2.2, length + 1.2, 0.016, ry);
  };

  // Central plaza tactical cover (leaves lanes to move & shoot through)
  jerseyBarrier(-5.5, 6, 0.15);
  jerseyBarrier(5.5, -6, 0.15);
  jerseyBarrier(-5.5, -7.5, -0.1);
  jerseyBarrier(5.5, 7.5, -0.1);
  jerseyBarrier(-15, 4.5, Math.PI / 2 - 0.2);
  jerseyBarrier(15, -4.5, Math.PI / 2 - 0.2);
  jerseyBarrier(-16, -6.5, Math.PI / 2 + 0.15);
  jerseyBarrier(16, 6.5, Math.PI / 2 + 0.15);
  // Street checkpoints
  jerseyBarrier(-5, -42, 0);
  jerseyBarrier(-1.6, -43.5, 0.3);
  jerseyBarrier(5, 43, 0);
  jerseyBarrier(1.6, 44.5, -0.3);
  jerseyBarrier(-42, -4, Math.PI / 2);
  jerseyBarrier(42, 4, Math.PI / 2);

  // ---------- Sandbag Emplacements ----------
  const sandbagBagGeo = new THREE.BoxGeometry(0.68, 0.28, 0.42);
  // Round bag edges slightly by scaling — box with burlap texture reads well; use capsule-ish? Let's build rounded sandbag geometry once:
  const roundedBag = new THREE.SphereGeometry(0.5, 10, 7);
  roundedBag.scale(0.72, 0.3, 0.44);
  void sandbagBagGeo;
  const bagMatrices: THREE.Matrix4[] = [];
  const sandbagWall = (x: number, z: number, length: number, ry = 0) => {
    const cols = Math.floor(length / 0.68);
    for (let layer = 0; layer < 4; layer++) {
      const off = layer % 2 === 0 ? 0 : 0.34;
      for (let i = 0; i < cols; i++) {
        const lx = -length / 2 + off + 0.34 + i * 0.68;
        if (Math.abs(lx) > length / 2 - 0.2) continue;
        const d = new THREE.Object3D();
        const wx = x + lx * Math.cos(ry);
        const wz = z - lx * Math.sin(ry);
        d.position.set(wx, 0.15 + layer * 0.26, wz);
        d.rotation.set(0, ry + (Math.random() - 0.5) * 0.12, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        bagMatrices.push(d.matrix.clone());
      }
    }
    addCol(x, 0.54, z, length, 1.08, 0.55, ry, 'sand', true, true, true);
    addContact(x, z, length + 1.5, 2.2, 0.018, ry);
  };

  sandbagWall(0, 17, 5.2, 0);
  sandbagWall(-9, -15.5, 4.5, 0.3);
  sandbagWall(10, 15.5, 4.5, -0.3);
  sandbagWall(-28, 4, 4.2, Math.PI / 2);
  sandbagWall(28, -4, 4.2, Math.PI / 2);
  sandbagWall(-36, -20, 4.2, 0.2);
  sandbagWall(36, 22, 4.2, -0.2);
  sandbagWall(-20, 40, 4.6, 0);
  sandbagWall(20, -40, 4.6, 0);
  sandbagWall(-34, 16, 3.8, Math.PI / 2);
  sandbagWall(34, -16, 3.8, Math.PI / 2);

  const bagInst = new THREE.InstancedMesh(roundedBag, tex.sandbag, bagMatrices.length);
  bagMatrices.forEach((m, i) => bagInst.setMatrixAt(i, m));
  bagInst.castShadow = true;
  bagInst.receiveShadow = true;
  scene.add(bagInst);

  // ---------- HESCO Bastion Barriers (tall square wire/sand barriers near perimeters) ----------
  const hesco = (x: number, z: number, ry = 0, count = 3) => {
    for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) / 2) * 1.35;
      const wx = x + off * Math.cos(ry);
      const wz = z - off * Math.sin(ry);
      solidBox(wx, 0, wz, 1.3, 1.85, 1.3, tex.sandbag, { yaw: ry, sMat: 'sand', mpt: 1.4 });
      // Wire mesh frame top edge
      bBox(tex.darkMetal, wx, 1.86, wz, 1.34, 0.04, 1.34, ry, false);
    }
  };
  hesco(-14.8, -38, 0, 3);
  hesco(14.8, 38, 0, 3);
  hesco(-38, -14, Math.PI / 2, 3);
  hesco(38, 14, Math.PI / 2, 3);

  // ---------- Wooden & Olive Military Crates (climbable & shootable wood/metal) ----------
  const crateStack = (x: number, z: number, ry = 0, variant = 0) => {
    if (variant === 0) {
      solidBox(x, 0, z, 1.35, 1.15, 1.15, tex.wood, { yaw: ry, sMat: 'wood', mpt: 1.3 });
      const ox = Math.cos(ry) * 1.35, oz = -Math.sin(ry) * 1.35;
      solidBox(x + ox, 0, z + oz, 1.2, 1.0, 1.1, tex.crateOlive, { yaw: ry + 0.12, sMat: 'metal', mpt: 1.2 });
      solidBox(x + ox * 0.4, 1.15, z + oz * 0.4, 1.15, 0.95, 1.0, tex.wood, { yaw: ry - 0.2, sMat: 'wood', mpt: 1.2 });
    } else {
      solidBox(x, 0, z, 2.2, 0.95, 1.05, tex.crateOlive, { yaw: ry, sMat: 'metal', mpt: 1.5 });
      solidBox(x + 0.2, 0.95, z - 0.1, 1.1, 0.85, 0.95, tex.wood, { yaw: ry + 0.25, sMat: 'wood', mpt: 1.1 });
    }
    addContact(x, z, 3.8, 3.2, 0.017, ry);
  };
  crateStack(-9.5, 4, 0.4, 0);
  crateStack(9.5, -3.8, -0.35, 1);
  crateStack(-20, -11.5, 0.8, 0);
  crateStack(21, 11, -0.6, 1);
  crateStack(-13.5, 21, 0.1, 1);
  crateStack(13.8, -21.5, -0.15, 0);
  crateStack(-36, 34, 0.5, 0);
  crateStack(36, -34, -0.4, 1);
  crateStack(-3, -36, 0.2, 1);
  crateStack(3.5, 35, -0.25, 0);

  // ---------- Vehicles: Sculpted Sedans, Taxis, Wrecks, 4x4 Technicals & Up-Armored Humvees ----------
  const placeSedan = (x: number, z: number, ry: number, variant: SedanVariant) => {
    buildDetailedSedan(scene, tex, x, z, ry, variant);
    addCol(x, 0.78, z, 1.92, 1.56, 4.55, ry, 'metal', true, true, true);
    addContact(x, z, 3.8, 6.2, 0.02, ry);
  };
  const placePickup = (x: number, z: number, ry: number, variant: PickupVariant) => {
    buildPickupTechnical(scene, tex, x, z, ry, variant);
    addCol(x, 0.88, z, 1.98, 1.76, 4.78, ry, 'metal', true, true, true);
    addContact(x, z, 4.0, 6.6, 0.02, ry);
  };
  const placeHumvee = (x: number, z: number, ry: number) => {
    buildDetailedHumvee(scene, tex, x, z, ry);
    addCol(x, 1.18, z, 2.38, 2.36, 5.25, ry, 'metal', true, true, true);
    addContact(x, z, 4.6, 7.2, 0.021, ry);
  };

  // Mix of dusty civilian sedans, city taxi, 4x4 technicals, and charred war wrecks
  placeSedan(-3.2, 23, 0.22, 'silver');
  placeSedan(4.8, -15, -0.35, 'taxi');
  placePickup(-21, 3.5, 1.32, 'white');
  placeSedan(23, -6.5, 1.85, 'burnt');
  placeSedan(-38, 10, -1.1, 'maroon');
  placePickup(39, -12, 1.45, 'tan');
  placeSedan(13.5, -39, 2.6, 'rusted');
  placeSedan(-4.5, -27.5, -2.55, 'slate');

  placeHumvee(6.5, 19.5, -0.28);
  placeHumvee(-26, -4.5, 1.35);
  placeHumvee(28, 4.2, -1.45);

  // ---------- Wooden Utility Poles & Sagging Power Lines ----------
  const polePositions: [number, number][] = [[-13.2, -36], [-13.2, -12], [-13.2, 14], [-13.2, 38], [13.2, -36], [13.2, -12], [13.2, 14], [13.2, 38]];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4d3e2e, roughness: 0.95 });
  for (const [px, pz] of polePositions) {
    const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 8.6, 10), poleMat);
    pm.position.set(px, 4.3, pz);
    pm.castShadow = true;
    scene.add(pm);
    bBox(poleMat, px, 8.1, pz, 1.7, 0.12, 0.12, 0);
    bBox(poleMat, px, 7.5, pz, 1.3, 0.1, 0.1, 0);
    addCol(px, 4.3, pz, 0.3, 8.6, 0.3, 0, 'wood', true, false, true);
  }
  // Catenary cables between consecutive poles on same side
  const wirePts: THREE.Vector3[] = [];
  const addWireRun = (a: [number, number], b: [number, number], offset: number, yH: number) => {
    const segs = 16;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const sag0 = Math.sin(t0 * Math.PI) * 0.85;
      const sag1 = Math.sin(t1 * Math.PI) * 0.85;
      wirePts.push(
        new THREE.Vector3(a[0] + (b[0] - a[0]) * t0 + offset, yH - sag0, a[1] + (b[1] - a[1]) * t0),
        new THREE.Vector3(a[0] + (b[0] - a[0]) * t1 + offset, yH - sag1, a[1] + (b[1] - a[1]) * t1)
      );
    }
  };
  for (let i = 0; i < 3; i++) {
    addWireRun(polePositions[i], polePositions[i + 1], -0.65, 8.12);
    addWireRun(polePositions[i], polePositions[i + 1], 0.65, 8.12);
    addWireRun(polePositions[i + 4], polePositions[i + 5], -0.65, 8.12);
    addWireRun(polePositions[i + 4], polePositions[i + 5], 0.65, 8.12);
  }
  const wireGeo = new THREE.BufferGeometry().setFromPoints(wirePts);
  scene.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x1e1a17 })));

  // ---------- Street Signs, Billboards & Awnings ----------
  const signBoard = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    scene.add(m);
    // Back frame
    bBox(tex.darkMetal, x - Math.sin(ry) * 0.03, y, z - Math.cos(ry) * 0.03, w + 0.06, h + 0.06, 0.04, ry);
  };
  signBoard(signMatStreet, -12.35, 2.6, -11.8, 1.6, 0.8, 0);
  signBoard(signMatStreet, 12.35, 2.6, 11.8, 1.6, 0.8, Math.PI);
  signBoard(signMatRestricted, 0, 2.2, -50.25, 2.6, 1.3, 0);
  signBoard(signMatRestricted, 0, 2.2, 50.25, 2.6, 1.3, Math.PI);
  signBoard(signMatHotel, -16.9, 5.2, 28, 4.2, 2.1, Math.PI / 2);
  signBoard(signMatHotel, 16.9, 5.2, -27, 4.2, 2.1, -Math.PI / 2);

  // Market cloth awnings jutting from shopfronts along East-West street (warm striped canvas look)
  const awningColors = [0x8c3d2e, 0x3e6457, 0xa38247, 0x6e3b32];
  const awningPositions: [number, number, number][] = [[-20, -15.8, 0], [21, 15.8, Math.PI], [-24, 15.8, Math.PI], [20, -15.8, 0]];
  awningPositions.forEach(([ax, az, ary], i) => {
    const am = new THREE.MeshStandardMaterial({ color: awningColors[i % awningColors.length], roughness: 0.95, side: THREE.DoubleSide });
    const aw = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.06, 2.6), am);
    aw.position.set(ax, 2.9, az + (ary === 0 ? 1.2 : -1.2));
    aw.rotation.order = 'YXZ';
    aw.rotation.y = ary;
    aw.rotation.x = 0.24;
    aw.castShadow = true;
    aw.receiveShadow = true;
    scene.add(aw);
    // Support poles
    for (const off of [-2.4, 2.4]) {
      const px = ax + Math.cos(ary) * off + Math.sin(ary) * 2.3;
      const pz = az - Math.sin(ary) * off + Math.cos(ary) * 2.3;
      bBox(tex.darkMetal, px, 1.35, pz, 0.06, 2.7, 0.06, 0);
    }
  });

  // ---------- Palm Trees (curved trunks + arching alpha-cut fronds) ----------
  const palmPositions: [number, number, number][] = [
    [-14.5, -6, 7.2], [14.5, 6, 8.0], [-14.5, 34, 7.8], [14.5, -34, 7.4],
    [-38, -32, 8.5], [38, 32, 8.2], [-36, 40, 7.0], [37, -41, 8.8],
    [-14.8, 25, 6.6], [14.8, -25, 7.1],
  ];
  // Real 3D leaflet palm crowns merged into ONE BufferGeometry (no alpha maps, crisp from any distance!)
  const crownVerts: number[] = [];
  const crownCols: number[] = [];
  const crownNorms: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: THREE.Color) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (const p of [a, b, c]) {
      crownVerts.push(p.x, p.y, p.z);
      crownNorms.push(n.x, n.y, n.z);
      crownCols.push(col.r, col.g, col.b);
    }
  };

  for (const [px, pz, ph] of palmPositions) {
    const leanX = (Math.random() - 0.5) * 0.7;
    const leanZ = (Math.random() - 0.5) * 0.7;
    const segs = Math.floor(ph / 0.9);
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const tx = px + leanX * t * t * 2.2;
      const tz = pz + leanZ * t * t * 2.2;
      bBox(tex.palmBark, tx, s * 0.9 + 0.45, tz, 0.44 - t * 0.15, 1.0, 0.44 - t * 0.15, s * 0.5, true, leanZ * 0.06, -leanX * 0.06);
    }
    const top = new THREE.Vector3(px + leanX * 2.2, segs * 0.9 + 0.15, pz + leanZ * 2.2);
    const frondCount = 14;
    for (let f = 0; f < frondCount; f++) {
      const yaw = (f / frondCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const tier = f % 3; // 0 top upright, 1 mid, 2 lower drooping
      const elev = tier === 0 ? 0.85 + Math.random() * 0.3 : tier === 1 ? 0.42 + Math.random() * 0.25 : 0.05 + Math.random() * 0.2;
      const L = (tier === 0 ? 2.7 : tier === 1 ? 3.4 : 3.8) * (0.9 + Math.random() * 0.2);
      const dirH = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const sideV = new THREE.Vector3(-dirH.z, 0, dirH.x);

      // Point along rachis curve at parameter t (0..1)
      const spinePt = (t: number) => {
        const reach = L * t;
        const yOff = Math.sin(elev) * reach - Math.pow(t, 2) * (tier === 0 ? 1.3 : 2.2);
        return new THREE.Vector3(top.x + dirH.x * Math.cos(elev * 0.7) * reach, top.y + yOff, top.z + dirH.z * Math.cos(elev * 0.7) * reach);
      };
      // Central stem ribbon (thin dark green)
      const stemCol = new THREE.Color(0x4a5b28);
      for (let s = 0; s < 8; s++) {
        const t0 = s / 8, t1 = (s + 1) / 8;
        const p0 = spinePt(t0), p1 = spinePt(t1);
        const w0 = 0.035 * (1 - t0 * 0.7), w1 = 0.035 * (1 - t1 * 0.7);
        pushTri(p0.clone().addScaledVector(sideV, -w0), p0.clone().addScaledVector(sideV, w0), p1.clone().addScaledVector(sideV, -w1), stemCol);
        pushTri(p0.clone().addScaledVector(sideV, w0), p1.clone().addScaledVector(sideV, w1), p1.clone().addScaledVector(sideV, -w1), stemCol);
      }
      // Paired leaflets along spine
      const leafPairs = 20;
      for (let l = 1; l <= leafPairs; l++) {
        const t = l / (leafPairs + 2);
        const base = spinePt(t);
        const fwd = spinePt(Math.min(1, t + 0.03)).sub(spinePt(Math.max(0, t - 0.03))).normalize();
        const maxLen = Math.sin(Math.pow(t, 0.75) * Math.PI) * 0.95 + 0.12;
        for (const side of [-1, 1]) {
          const lLen = maxLen * (0.85 + Math.random() * 0.3);
          const lDir = sideV.clone().multiplyScalar(side * 0.88).addScaledVector(fwd, 0.42).normalize();
          // Leaflet droops down toward its tip
          const tip = base.clone().addScaledVector(lDir, lLen);
          tip.y -= lLen * 0.52;
          const mid1 = base.clone().lerp(tip, 0.38);
          const mid2 = base.clone().lerp(tip, 0.78);
          const wMid = lLen * 0.085;
          const up = new THREE.Vector3(0, wMid, 0);
          const g = 0.78 + Math.random() * 0.4;
          const col = new THREE.Color(0.27 * g, 0.38 * g, 0.14 * g);
          // Two thin triangles per leaflet quad -> real 3D blade!
          const m1a = mid1.clone().addScaledVector(up, 1);
          const m1b = mid1.clone().addScaledVector(up, -1);
          pushTri(base, m1a, tip, col);
          pushTri(base, tip, m1b, col);
          void mid2;
        }
      }
    }
    addCol(px, ph / 2, pz, 0.42, ph, 0.42, 0, 'wood', true, false, true);
  }
  {
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(crownVerts, 3));
    cg.setAttribute('normal', new THREE.Float32BufferAttribute(crownNorms, 3));
    cg.setAttribute('color', new THREE.Float32BufferAttribute(crownCols, 3));
    const cm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide });
    const crowns = new THREE.Mesh(cg, cm);
    crowns.castShadow = true;
    crowns.receiveShadow = true;
    scene.add(crowns);
  }

  // ---------- Skyline Landmarks Outside Perimeter (Mosque Dome & Minarets, Ruined Skyline, Mountains) ----------
  const skylineMat = new THREE.MeshStandardMaterial({ color: 0x8f7a64, roughness: 0.95 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x4e8b85, roughness: 0.45, metalness: 0.35 });
  const darkSilhouetteMat = new THREE.MeshStandardMaterial({ color: 0x6d5e50, roughness: 1 });

  // Grand Mosque silhouette to the north (directly in the sunset vista!)
  {
    const g = new THREE.Group();
    g.position.set(-12, 0, -125);
    scene.add(g);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(48, 26, 38), skylineMat);
    hall.position.y = 13;
    g.add(hall);
    // Drum + Main dome
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(15, 16, 8, 32), skylineMat);
    drum.position.y = 30;
    g.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(15, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat);
    dome.position.y = 33.5;
    dome.scale.y = 1.18;
    g.add(dome);
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.6, 6, 8), tex.darkMetal);
    finial.position.y = 53;
    g.add(finial);
    // Two slender minarets flanking
    for (const mx of [-30, 30]) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 64, 16), skylineMat);
      shaft.position.set(mx, 32, 4);
      g.add(shaft);
      const balcony = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 1.8, 16), skylineMat);
      balcony.position.set(mx, 48, 4);
      g.add(balcony);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.8, 10, 16), domeMat);
      cap.position.set(mx, 70, 4);
      g.add(cap);
    }
  }

  // Distant ruined city blocks & mountains ring
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const dist = 95 + Math.random() * 95;
    const bx = Math.cos(a) * dist, bz = Math.sin(a) * dist;
    if (bz < -100 && Math.abs(bx + 12) < 48) continue; // keep mosque clear
    const bw = 14 + Math.random() * 18, bh = 18 + Math.random() * 46, bd = 14 + Math.random() * 18;
    const bm = new THREE.Mesh(boxGeo(bw, bh, bd, 8), darkSilhouetteMat);
    bm.position.set(bx, bh / 2 - 2, bz);
    bm.rotation.y = a;
    scene.add(bm);
    if (i % 3 === 0) smokeColumns.push(new THREE.Vector3(bx, bh, bz));
    // Mountain ridge far beyond
    const mDist = 330 + Math.random() * 120;
    const mh = 60 + Math.random() * 90;
    const mtn = new THREE.Mesh(new THREE.ConeGeometry(70 + Math.random() * 50, mh, 7), darkSilhouetteMat);
    mtn.position.set(Math.cos(a + 0.04) * mDist, mh * 0.32, Math.sin(a + 0.04) * mDist);
    mtn.scale.y = 0.7;
    scene.add(mtn);
  }

  // ---------- Burning Fires (flickering point lights) ----------
  // Fixed pool of 4 point lights reused for all fire sources + assigned to nearest fires dynamically!
  const firePools: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const pl = new THREE.PointLight(0xff7a22, 0, 22, 1.6);
    scene.add(pl);
    firePools.push(pl);
  }
  const fireSpots: [number, number, number][] = [[-8.2, -4.2, 1.1], [8.6, 4.4, 1.1], [-24, 9, 1.3], [25, -10, 1.3], [-41, -8, 1.2], [41, 8, 1.2]];
  for (const [fx, fz, fs] of fireSpots) {
    // Oil drum or debris fire base
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14), tex.metalBurnt);
    drum.position.set(fx, 0.48, fz);
    drum.castShadow = true;
    scene.add(drum);
    addCol(fx, 0.48, fz, 0.7, 0.96, 0.7, 0, 'metal', true, true, true);
    fires.push({ pos: new THREE.Vector3(fx, 1.0, fz), scale: fs, phase: Math.random() * 10 });
  }
  smokeColumns.push(new THREE.Vector3(-62, 12, -70));
  smokeColumns.push(new THREE.Vector3(58, 8, -85));

  // ---------- Red Explosive Barrels (shootable! chain reactions!) ----------
  const barrelBodyGeo = new THREE.CylinderGeometry(0.33, 0.33, 1.05, 18);
  const barrelRingGeo = new THREE.TorusGeometry(0.334, 0.014, 6, 20);
  barrelRingGeo.rotateX(Math.PI / 2);
  const hazardMat = new THREE.MeshBasicMaterial({ color: 0xe8c33a });
  const barrelSpots: [number, number][] = [
    [-2.4, 5.6], [7.8, -13.2], [-17.5, 2.2], [18.5, -7.8],
    [-4.2, -18.5], [4.5, 28.5], [-12.5, -11.8], [12.8, 11.5],
    [-33, -4], [33, 5], [-23, -36], [23, 36], [-29, 19], [28, -20],
  ];
  barrelSpots.forEach(([bxp, bzp], idx) => {
    const g = new THREE.Group();
    g.position.set(bxp, 0, bzp);
    scene.add(g);
    const body = new THREE.Mesh(barrelBodyGeo, tex.barrelRed);
    body.position.y = 0.525;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (const ry of [0.28, 0.78]) {
      const ring = new THREE.Mesh(barrelRingGeo, tex.darkMetal);
      ring.position.y = ry;
      g.add(ring);
    }
    // Yellow hazard diamond band
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.334, 0.334, 0.22, 18, 1, true), hazardMat);
    band.position.y = 0.53;
    g.add(band);
    addContact(bxp, bzp, 1.5, 1.5, 0.022);
    const col = addCol(bxp, 0.53, bzp, 0.68, 1.06, 0.68, 0, 'barrel', true, true, true);
    barrels.push({ id: idx, pos: new THREE.Vector3(bxp, 0, bzp), mesh: g, hp: 45, alive: true, collider: col });
  });

  // Also scatter non-explosive blue/olive barrels for visual variety & cover
  const blueBarrelSpots: [number, number][] = [[-6.8, 5.2], [9.6, -6.8], [-19, 4.2], [26, -3.5], [-8.5, 40], [9, -41], [-39, 18], [40, -18], [-15.5, 33], [15.5, -33]];
  const blueGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.98, 14);
  blueBarrelSpots.forEach(([x, z], i) => {
    const bm = new THREE.Mesh(blueGeo, i % 2 === 0 ? tex.barrelBlue : tex.metalOlive);
    bm.position.set(x, 0.49, z);
    bm.rotation.y = i;
    bm.castShadow = true;
    bm.receiveShadow = true;
    scene.add(bm);
    addCol(x, 0.49, z, 0.64, 0.98, 0.64, 0, 'metal', true, true, true);
  });

  // ---------- Supply Crates (ammo resupply points that regenerate each level) ----------
  const supplyPoints: THREE.Vector3[] = [
    new THREE.Vector3(0, 0, 24),          // spawn area
    new THREE.Vector3(-7.2, 3.85, -28),   // overwatch roof A? Use ground floor interiors & courtyard so all players find easily
  ];
  void supplyPoints;
  const supplyLocs: [number, number][] = [[-8.8, 24.5], [-8.6, -26.5], [6.2, -24.5], [-28, 0], [28, 0], [0, -20], [0, 20]];
  supplyLocs.forEach(([sx, sz]) => {
    ammoCrates.push(new THREE.Vector3(sx, 0, sz));
  });

  // Enemy spawn positions around map perimeter & alleys (out of immediate LOS of player start at (0,0,28))
  const rawSpawns: [number, number][] = [
    [-4, -45], [4, -45], [-15, -41], [15, -41],
    [-44, -4], [-44, 5], [44, -4], [44, 5],
    [-40, -38], [40, -38], [-40, 38], [40, 38],
    [-15, -15], [15, -15], [-15, 15], [15, 15],
    [-36, -15], [36, 15], [-15, 36], [15, -36],
    [-6, -40], [6, 40], [-40, -1], [40, 1],
    [-6, -6], [7, -5], [-11, -8], [11, 8], [-24, 0], [25, 1], [-5, -22], [5, -20],
  ];
  rawSpawns.forEach(([sx, sz]) => spawnPoints.push(new THREE.Vector3(sx, 0, sz)));

  // Flush instanced batches & contact shadows
  flushBatches();
  {
    const csInst = new THREE.InstancedMesh(csGeo, csMat, contactShadows.length);
    const dummy = new THREE.Object3D();
    contactShadows.forEach((c, i) => {
      dummy.position.set(c.x, c.y || 0.015, c.z);
      dummy.rotation.set(0, c.ry || 0, 0);
      dummy.scale.set(c.sx, 1, c.sz);
      dummy.updateMatrix();
      csInst.setMatrixAt(i, dummy.matrix);
    });
    csInst.receiveShadow = false;
    scene.add(csInst);
  }

  // Update loop for sun shadow following player & flickering fire lights
  const sortedFires = [...fires];
  void sortedFires;
  return {
    colliders,
    ramps,
    barrels,
    fires,
    smokeColumns,
    spawnPoints,
    ammoCrates,
    playerStart: new THREE.Vector3(0, 0, 26),
    bounds: 49.5,
    mapId: 'alrashid',
    weather: 'none',
    exposure: 1.02,
    menuCam: { pos: [4.2, 2.3, 15], look: [-3, 3.4, -28], sway: 1 },
    zones: [
      { name: 'OVERWATCH POST ALPHA', x: 7.2, z: -28, r: 8 },
      { name: 'OVERWATCH POST BRAVO', x: -7.2, z: 27, r: 8 },
      { name: 'CENTRAL CROSSROADS', x: 0, z: 0, r: 17 },
      { name: 'SOUTH PLAZA — INSERTION POINT', x: 0, z: 30, r: 15 },
      { name: 'NORTH BOULEVARD — MOSQUE VIEW', x: 0, z: -32, r: 15 },
      { name: 'WEST MARKET QUARTER', x: -30, z: 0, r: 17 },
      { name: 'EAST FUEL ALLEY', x: 30, z: 0, r: 17 },
      { name: 'NORTH-WEST TENEMENTS', x: -30, z: -30, r: 19 },
      { name: 'HOTEL AL-NOUR BLOCK', x: 30, z: -30, r: 19 },
      { name: 'SOUTH-WEST BAZAAR', x: -30, z: 30, r: 19 },
      { name: 'SOUTH-EAST APARTMENTS', x: 30, z: 30, r: 19 },
    ],
    sunLight,
    skyMat,
    update: (time: number, playerPos: THREE.Vector3) => {
      skyMat.uniforms.uTime.value = time;
      // Move sun shadow box with player (snapped to reduce shimmer)
      const sx = Math.round(playerPos.x / 2) * 2, sz = Math.round(playerPos.z / 2) * 2;
      sunLight.target.position.set(sx, 0, sz);
      sunLight.position.set(sx + sunDir.x * 110, sunDir.y * 110, sz + sunDir.z * 110);
      sunLight.target.updateMatrixWorld();

      // Sort fires by distance to player, light closest 4
      const byDist = fires
        .map((f) => ({ f, d: (f.pos.x - playerPos.x) ** 2 + (f.pos.z - playerPos.z) ** 2 }))
        .sort((a, b) => a.d - b.d);
      for (let i = 0; i < firePools.length; i++) {
        const pl = firePools[i];
        if (byDist[i] && byDist[i].d < 3600) {
          const f = byDist[i].f;
          pl.position.set(f.pos.x, f.pos.y + 0.6, f.pos.z);
          const flick = 0.78 + Math.sin(time * 13 + f.phase) * 0.14 + Math.sin(time * 29 + f.phase * 3) * 0.1;
          pl.intensity = (isMobile ? 10 : 14) * flick * f.scale;
        } else {
          pl.intensity = 0;
        }
      }
    },
  };
}

// ---------- Analytic Raycast against static world OBBs (pure yaw rotation, exact distances) ----------
export function raycastWorld(colliders: Collider[], origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
  let bestT = maxDist;
  let bestC: Collider | null = null;
  let bnx = 0, bny = 0, bnz = 0;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.blocksBullet) continue;
    const dx = origin.x - c.cx, dy = origin.y - c.cy, dz = origin.z - c.cz;
    const cos = c.cos, sin = c.sin;
    // World -> local (rotate by -yaw)
    const ox = dx * cos - dz * sin;
    const oz = dx * sin + dz * cos;
    const oy = dy;
    const ddx = dir.x * cos - dir.z * sin;
    const ddz = dir.x * sin + dir.z * cos;
    const ddy = dir.y;

    let tmin = 0;
    let tmax = bestT;
    let axis = -1;
    let sign = 1;

    // X slab
    if (Math.abs(ddx) < 1e-8) {
      if (Math.abs(ox) > c.hw) continue;
    } else {
      const inv = 1 / ddx;
      let t1 = (-c.hw - ox) * inv;
      let t2 = (c.hw - ox) * inv;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 0; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    // Y slab
    if (Math.abs(ddy) < 1e-8) {
      if (Math.abs(oy) > c.hh) continue;
    } else {
      const inv = 1 / ddy;
      let t1 = (-c.hh - oy) * inv;
      let t2 = (c.hh - oy) * inv;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 1; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    // Z slab
    if (Math.abs(ddz) < 1e-8) {
      if (Math.abs(oz) > c.hd) continue;
    } else {
      const inv = 1 / ddz;
      let t1 = (-c.hd - oz) * inv;
      let t2 = (c.hd - oz) * inv;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 2; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (tmin < bestT && tmin >= 0) {
      bestT = tmin;
      bestC = c;
      bnx = axis === 0 ? sign : 0;
      bny = axis === 1 ? sign : 0;
      bnz = axis === 2 ? sign : 0;
    }
  }

  if (!bestC) return null;
  // Rotate local normal back to world (rotation.y = yaw -> local to world uses (nx*cos + nz*sin, ny, -nx*sin + nz*cos))
  const wnx = bnx * bestC.cos + bnz * bestC.sin;
  const wnz = -bnx * bestC.sin + bnz * bestC.cos;
  const point = new THREE.Vector3(
    origin.x + dir.x * bestT,
    origin.y + dir.y * bestT,
    origin.z + dir.z * bestT
  );
  const normal = new THREE.Vector3(wnx, bny, wnz).normalize();
  return { dist: bestT, point, normal, mat: bestC.mat, collider: bestC };
}

// Ray vs sphere — returns t or -1
export function raySphere(origin: THREE.Vector3, dir: THREE.Vector3, center: THREE.Vector3, radius: number): number {
  const ox = origin.x - center.x, oy = origin.y - center.y, oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t1 = -b - s;
  if (t1 >= 0) return t1;
  const t2 = -b + s;
  return t2 >= 0 ? 0 : -1;
}

// Quick LOS test between two world points (true if unobstructed by bullets-blocking colliders)
const _losDir = new THREE.Vector3();
export function hasLineOfSight(colliders: Collider[], a: THREE.Vector3, b: THREE.Vector3): boolean {
  _losDir.subVectors(b, a);
  const dist = _losDir.length();
  if (dist < 0.05) return true;
  _losDir.multiplyScalar(1 / dist);
  const hit = raycastWorld(colliders, a, _losDir, dist - 0.15);
  return hit === null;
}

// Player cylinder collision against OBBs in XZ + walkable surfaces & ramps
export function getGroundHeightAt(world: WorldData, x: number, z: number, currentY: number, radius: number, stepUp = 0.45): number {
  let best = 0;
  for (const r of world.ramps) {
    if (x >= r.minX - 0.05 && x <= r.maxX + 0.05 && z >= r.minZ && z <= r.maxZ) {
      const t = (z - r.minZ) / Math.max(0.001, r.maxZ - r.minZ);
      const inv = (r as Ramp & { invert?: boolean }).invert;
      const h = inv ? r.h1 * (1 - t) : r.h0 + (r.h1 - r.h0) * t;
      if (h <= currentY + stepUp + 0.25 && h > best) best = h;
    }
  }
  for (const c of world.colliders) {
    if (!c.walkable || !c.blocksMove) continue;
    const dx = x - c.cx, dz = z - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    if (Math.abs(lx) <= c.hw + radius * 0.35 && Math.abs(lz) <= c.hd + radius * 0.35) {
      const top = c.cy + c.hh;
      if (top <= currentY + stepUp && top > best) best = top;
    }
  }
  return best;
}

export function resolvePlayerCollision(world: WorldData, pos: THREE.Vector3, radius: number, height: number) {
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < world.colliders.length; i++) {
      const c = world.colliders[i];
      if (!c.blocksMove) continue;
      const top = c.cy + c.hh;
      const bottom = c.cy - c.hh;
      if (pos.y >= top - 0.38) continue; // above step height or standing on it
      if (pos.y + height <= bottom + 0.05) continue; // below it (underneath overhang)

      const dx = pos.x - c.cx, dz = pos.z - c.cz;
      const lx = dx * c.cos - dz * c.sin;
      const lz = dx * c.sin + dz * c.cos;
      const qx = Math.max(-c.hw, Math.min(c.hw, lx));
      const qz = Math.max(-c.hd, Math.min(c.hd, lz));
      let nx = lx - qx, nz = lz - qz;
      const d2 = nx * nx + nz * nz;
      if (d2 >= radius * radius) continue;

      let pushX = 0, pushZ = 0;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = radius - d;
        nx /= d; nz /= d;
        pushX = nx * push;
        pushZ = nz * push;
      } else {
        // Inside box: push out along smallest penetration axis
        const penX = c.hw - Math.abs(lx) + radius;
        const penZ = c.hd - Math.abs(lz) + radius;
        if (penX < penZ) pushX = (lx >= 0 ? 1 : -1) * penX;
        else pushZ = (lz >= 0 ? 1 : -1) * penZ;
      }
      // Local push -> world (rotation.y = yaw)
      const wx = pushX * c.cos + pushZ * c.sin;
      const wz = -pushX * c.sin + pushZ * c.cos;
      pos.x += wx;
      pos.z += wz;
    }
  }
  // Hard outer safety clamp
  const bd = world.bounds - 0.1;
  pos.x = Math.max(-bd, Math.min(bd, pos.x));
  pos.z = Math.max(-bd, Math.min(bd, pos.z));
}

// AI helper: check if circle at (x,z) at feet height y is blocked
export function isCircleBlocked(world: WorldData, x: number, z: number, y: number, radius: number): boolean {
  for (let i = 0; i < world.colliders.length; i++) {
    const c = world.colliders[i];
    if (!c.blocksMove) continue;
    const top = c.cy + c.hh;
    const bottom = c.cy - c.hh;
    if (y >= top - 0.32) continue;
    if (y + 1.6 <= bottom + 0.05) continue;
    const dx = x - c.cx, dz = z - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    const qx = Math.max(-c.hw, Math.min(c.hw, lx));
    const qz = Math.max(-c.hd, Math.min(c.hd, lz));
    const nx = lx - qx, nz = lz - qz;
    if (nx * nx + nz * nz < radius * radius) return true;
  }
  if (Math.abs(x) > world.bounds - 0.5 || Math.abs(z) > world.bounds - 0.5) return true;
  return false;
}

export const UP_Y_AXIS = Y_AXIS;
