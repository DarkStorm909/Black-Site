import * as THREE from 'three';
import { MapId, SurfaceType } from './config';
import { TextureSet, boxGeo, makeSignTexture } from './textures';
import { WorldData, Collider, Ramp, Barrel, FireSource, raycastWorld, raySphere, hasLineOfSight, getGroundHeightAt, resolvePlayerCollision, isCircleBlocked } from './world';
import { buildDetailedSedan, buildDetailedHumvee, buildPickupTechnical, SedanVariant } from './vehicles';

export interface BuildWorldOpts {
  mapId: MapId;
  shadowSize: number;
  isMobile: boolean;
  textures: TextureSet;
}

interface BuilderContext {
  scene: THREE.Scene;
  tex: TextureSet;
  colliders: Collider[];
  ramps: Ramp[];
  barrels: Barrel[];
  fires: FireSource[];
  smokeColumns: THREE.Vector3[];
  spawnPoints: THREE.Vector3[];
  ammoCrates: THREE.Vector3[];
  objectives: THREE.Vector3[];
  contactShadows: { x: number; z: number; sx: number; sz: number; y: number; ry: number }[];
  batches: Map<string, { mat: THREE.Material; items: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; rz: number }[]; shadow: boolean }>;
  skyMat: THREE.ShaderMaterial;
  sunDir: THREE.Vector3;
  isMobile: boolean;
}

function createCtx(scene: THREE.Scene, opts: BuildWorldOpts, skyUniforms: { top: string; mid: string; horizon: string; sun: string; cloudDark: string; cloudLit: string }, sunDir: THREE.Vector3, fogColor: number, fogDensity: number) {
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, fogDensity);
  scene.environment = opts.textures.envMap;
  scene.environmentIntensity = 0.32;

  const hemi = new THREE.HemisphereLight(0x93b6d4, 0x5d4733, 0.56);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffa954, 4.2);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize);
  sun.shadow.camera.left = -62; sun.shadow.camera.right = 62;
  sun.shadow.camera.top = 62; sun.shadow.camera.bottom = -62;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 340;
  sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x6c98c0, 0.25);
  fill.position.set(45, 40, 65);
  scene.add(fill);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSunDir: { value: sunDir.clone() }, uTime: { value: 0 }, uTop: { value: new THREE.Color(skyUniforms.top) }, uMid: { value: new THREE.Color(skyUniforms.mid) }, uHor: { value: new THREE.Color(skyUniforms.horizon) }, uSunCol: { value: new THREE.Color(skyUniforms.sun) }, uCloudD: { value: new THREE.Color(skyUniforms.cloudDark) }, uCloudL: { value: new THREE.Color(skyUniforms.cloudLit) } },
    vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position=p.xyww; }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSunDir, uTop, uMid, uHor, uSunCol, uCloudD, uCloudL;
      uniform float uTime;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){v+=a*noise(p);p*=2.03;a*=0.5;} return v; }
      void main(){
        vec3 d=normalize(vDir); float h=max(d.y,0.0);
        vec3 col=mix(uHor,uMid,smoothstep(0.0,0.22,h));
        col=mix(col,uTop,smoothstep(0.14,0.78,h));
        float sd=max(dot(d,normalize(uSunDir)),0.0);
        col+=uSunCol*pow(sd,16.0)*0.55;
        col+=uSunCol*pow(sd,110.0)*1.4;
        col+=vec3(3.0,2.2,1.2)*smoothstep(0.999,0.9995,sd);
        if(d.y>0.015){
          vec2 uv=d.xz/(d.y+0.14)*1.35+vec2(uTime*0.004,0.0);
          float c=fbm(uv*1.4); float cov=smoothstep(0.43,0.74,c); float lit=pow(sd,3.0);
          vec3 cc=mix(uCloudD,uCloudL,smoothstep(0.45,0.85,fbm(uv*2.7+2.0))*(0.4+lit));
          col=mix(col,cc,cov*smoothstep(0.015,0.12,d.y)*0.85);
        }
        col=mix(col,uHor*0.92,(1.0-smoothstep(0.0,0.13,h))*0.5);
        gl_FragColor=vec4(col,1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  return {
    scene, tex: opts.textures,
    colliders: [], ramps: [], barrels: [], fires: [], smokeColumns: [], spawnPoints: [], ammoCrates: [], objectives: [],
    contactShadows: [], batches: new Map(), skyMat, sunDir, isMobile: opts.isMobile,
  };
}

function makeCtxHelpers(C: BuilderContext) {
  const { scene, tex } = C;

  const addCol = (cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw = 0, mat: SurfaceType = 'concrete', move = true, walk = true, bullet = true) => {
    const c: Collider = { cx, cy, cz, hw: w / 2, hh: h / 2, hd: d / 2, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), mat, blocksMove: move, walkable: walk, blocksBullet: bullet };
    C.colliders.push(c);
    return c;
  };
  const bBox = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, shadow = true, rx = 0, rz = 0) => {
    const key = (mat as unknown as { uuid: string }).uuid + (shadow ? 's' : 'n');
    if (!C.batches.has(key)) C.batches.set(key, { mat, items: [], shadow });
    C.batches.get(key)!.items.push({ x, y, z, sx, sy, sz, ry, rx, rz });
  };
  const solidBox = (x: number, yBottom: number, z: number, w: number, h: number, d: number, mat: THREE.Material, opts: { yaw?: number; sMat?: SurfaceType; move?: boolean; bullet?: boolean; walk?: boolean; mpt?: number; shadow?: boolean } = {}) => {
    const m = new THREE.Mesh(boxGeo(w, h, d, opts.mpt ?? 3), mat);
    m.position.set(x, yBottom + h / 2, z);
    m.rotation.y = opts.yaw || 0;
    m.castShadow = opts.shadow ?? true;
    m.receiveShadow = true;
    scene.add(m);
    return { mesh: m, col: addCol(x, yBottom + h / 2, z, w, h, d, opts.yaw || 0, opts.sMat || 'concrete', opts.move ?? true, opts.walk ?? true, opts.bullet ?? true) };
  };
  const addContact = (x: number, z: number, sx: number, sz: number, y = 0.018, ry = 0) => C.contactShadows.push({ x, z, sx, sz, y, ry });

  const ground = (mat: THREE.Material, size = 900, tile = 100) => {
    const geo = new THREE.PlaneGeometry(size, size);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tile, uv.getY(i) * tile);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.receiveShadow = true;
    scene.add(m);
  };

  const jersey = (x: number, z: number, ry = 0, length = 3.4) => {
    const s = new THREE.Shape();
    s.moveTo(-0.38, 0); s.lineTo(0.38, 0); s.lineTo(0.38, 0.11); s.lineTo(0.17, 0.40);
    s.lineTo(0.13, 0.88); s.lineTo(-0.13, 0.88); s.lineTo(-0.17, 0.40); s.lineTo(-0.38, 0.11); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
    g.translate(0, 0, -length / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.33, uv.getY(i) * 0.33);
    const m = new THREE.Mesh(g, tex.concrete);
    m.position.set(x, 0, z); m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    bBox(tex.trimConcrete, x, 0.75, z, 0.28, 0.12, length * 0.94, ry, false);
    addCol(x, 0.44, z, 0.76, 0.88, length, ry, 'concrete');
    addContact(x, z, 2.4, length + 1.2, 0.016, ry);
  };

  const sandbagWall = (bags: THREE.Matrix4[], x: number, z: number, length: number, ry = 0, layers = 4) => {
    const cols = Math.floor(length / 0.68);
    for (let layer = 0; layer < layers; layer++) {
      const off = layer % 2 === 0 ? 0 : 0.34;
      for (let i = 0; i < cols; i++) {
        const lx = -length / 2 + off + 0.34 + i * 0.68;
        if (Math.abs(lx) > length / 2 - 0.2) continue;
        const d = new THREE.Object3D();
        d.position.set(x + lx * Math.cos(ry), 0.15 + layer * 0.26, z - lx * Math.sin(ry));
        d.rotation.set(0, ry + (Math.random() - 0.5) * 0.12, 0);
        d.updateMatrix();
        bags.push(d.matrix.clone());
      }
    }
    addCol(x, 0.13 * layers, z, length, 0.26 * layers, 0.58, ry, 'sand');
    addContact(x, z, length + 1.5, 2.2, 0.018, ry);
  };

  const flushBatches = () => {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    C.batches.forEach(({ mat, items, shadow }) => {
      if (!items.length) return;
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

    const bagGeo = new THREE.SphereGeometry(0.5, 10, 7);
    bagGeo.scale(0.72, 0.3, 0.44);
    const csCan = document.createElement('canvas'); csCan.width = csCan.height = 128;
    const csCtx = csCan.getContext('2d')!;
    const gr = csCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    csCtx.fillStyle = gr; csCtx.fillRect(0, 0, 128, 128);
    const csMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(csCan), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const csGeo = new THREE.PlaneGeometry(1, 1); csGeo.rotateX(-Math.PI / 2);
    const csInst = new THREE.InstancedMesh(csGeo, csMat, Math.max(1, C.contactShadows.length));
    C.contactShadows.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(0, c.ry, 0);
      dummy.scale.set(c.sx, 1, c.sz); dummy.updateMatrix();
      csInst.setMatrixAt(i, dummy.matrix);
    });
    scene.add(csInst);
    void bagGeo; void csMat;
  };

  const explosiveBarrel = (x: number, z: number, id: number, menuMat: THREE.Material = tex.barrelRed) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 1.05, 18), menuMat);
    body.position.y = 0.525; body.castShadow = true; body.receiveShadow = true; g.add(body);
    const ringGeo = new THREE.TorusGeometry(0.334, 0.014, 6, 20); ringGeo.rotateX(Math.PI / 2);
    for (const ry of [0.28, 0.78]) { const r = new THREE.Mesh(ringGeo, tex.darkMetal); r.position.y = ry; g.add(r); }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.335, 0.22, 18, 1, true), new THREE.MeshBasicMaterial({ color: 0xe8c33a }));
    band.position.y = 0.53; g.add(band);
    addContact(x, z, 1.5, 1.5, 0.022);
    const col = addCol(x, 0.53, z, 0.68, 1.06, 0.68, 0, 'barrel');
    C.barrels.push({ id, pos: new THREE.Vector3(x, 0, z), mesh: g, hp: 45, alive: true, collider: col });
  };

  const fireDrum = (x: number, z: number, scale = 1) => {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14), tex.metalBurnt);
    drum.position.set(x, 0.48, z); drum.castShadow = true; scene.add(drum);
    addCol(x, 0.48, z, 0.7, 0.96, 0.7, 0, 'metal');
    C.fires.push({ pos: new THREE.Vector3(x, 1.0, z), scale, phase: Math.random() * 10 });
  };

  const supplyCrate = (x: number, z: number) => { C.ammoCrates.push(new THREE.Vector3(x, 0, z)); };
  const objZone = (x: number, z: number) => { C.objectives.push(new THREE.Vector3(x, 0, z)); };

  return { addCol, bBox, solidBox, ground, jersey, sandbagWall, flushBatches, explosiveBarrel, fireDrum, supplyCrate, objZone, addContact };
}

// ---------------- MAP 1: EXPANDED AL-RASHID DISTRICT (~130m x 130m) ----------------
function buildAlRashid(C: BuilderContext, H: ReturnType<typeof makeCtxHelpers>) {
  const { scene, tex } = C;
  H.ground(tex.asphalt, 900, 110);
  const MAP = 62; // expanded playable radius!

  // Roads & curbs
  for (let z = -MAP; z <= MAP; z += 5.5) {
    if (Math.abs(z) < 11) continue;
    H.bBox(tex.roadLine, 0, 0.009, z, 0.22, 0.006, 2.8, 0, false);
    H.bBox(tex.roadLine, -40, 0.009, z, 0.18, 0.006, 2.4, 0, false);
    H.bBox(tex.roadLine, 40, 0.009, z, 0.18, 0.006, 2.4, 0, false);
  }
  for (let x = -MAP; x <= MAP; x += 5.5) {
    if (Math.abs(x) < 11) continue;
    H.bBox(tex.roadLine, x, 0.009, 0, 2.8, 0.006, 0.22, 0, false);
  }
  for (let i = -7; i <= 7; i += 1.6) {
    H.bBox(tex.roadLine, i, 0.01, 12, 0.75, 0.006, 3.4, 0, false);
    H.bBox(tex.roadLine, i, 0.01, -12, 0.75, 0.006, 3.4, 0, false);
    H.bBox(tex.roadLine, 12, 0.01, i, 3.4, 0.006, 0.75, 0, false);
    H.bBox(tex.roadLine, -12, 0.01, i, 3.4, 0.006, 0.75, 0, false);
  }
  for (const [cx, cz, w, d] of [[-12.4, -38, 0.6, 46], [-12.4, 38, 0.6, 46], [12.4, -38, 0.6, 46], [12.4, 38, 0.6, 46], [-38, -12.4, 46, 0.6], [-38, 12.4, 46, 0.6], [38, -12.4, 46, 0.6], [38, 12.4, 46, 0.6]] as [number, number, number, number][]) {
    H.solidBox(cx, 0, cz, w, 0.14, d, tex.concreteDark, { sMat: 'concrete', shadow: false, mpt: 2 });
  }

  // Building generator with detailed windows, shutters, AC units, balconies, rooftop clutter
  const darkInterior = new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.95 });
  const buildBlock = (bx: number, bz: number, w: number, h: number, d: number, wallMat: THREE.Material, seed: number) => {
    H.solidBox(bx, 0, bz, w, h, d, wallMat, { mpt: 2.15, sMat: 'concrete' });
    H.bBox(tex.trimConcrete, bx, h + 0.25, bz, w + 0.4, 0.5, d + 0.4, 0);
    const floors = Math.floor(h / 3.4);
    for (let f = 1; f < floors; f++) H.bBox(tex.trimConcrete, bx, f * 3.4 - 0.15, bz, w + 0.2, 0.18, d + 0.2, 0);
    const rng = (n: number) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
    const sideWin = (len: number, side: number) => {
      const cols = Math.max(2, Math.floor((len - 2.4) / 3.2));
      const step = len / (cols + 0.2);
      for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
        const wy = 1.85 + f * 3.4;
        const off = -len / 2 + step * (c + 0.6);
        const r = rng(f * 31 + c * 7 + side * 101 + seed);
        let wx = bx, wz = bz, ry = 0;
        if (side === 0) { wx += off; wz -= d / 2 + 0.03; }
        if (side === 1) { wx += off; wz += d / 2 + 0.03; ry = Math.PI; }
        if (side === 2) { wx -= w / 2 + 0.03; wz += off; ry = Math.PI / 2; }
        if (side === 3) { wx += w / 2 + 0.03; wz += off; ry = -Math.PI / 2; }
        const cos = Math.cos(ry), sin = Math.sin(ry);
        const pl = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, mat: THREE.Material) => {
          H.bBox(mat, wx + lx * cos + lz * sin, ly, wz - lx * sin + lz * cos, sx, sy, sz, ry);
        };
        pl(0, wy, -0.02, 1.45, 1.65, 0.06, darkInterior);
        pl(0, wy, 0.04, 1.35, 1.55, 0.05, tex.glass);
        pl(0, wy + 0.15, 0.075, 1.35, 0.05, 0.04, tex.darkMetal);
        pl(0, wy - wh2(), 0.14, 1.7, 0.12, 0.32, tex.trimConcrete);
        pl(0, wy + 0.9, 0.09, 1.65, 0.2, 0.22, tex.trimConcrete);
        pl(-0.76, wy, 0.07, 0.14, 1.55, 0.16, tex.trimConcrete);
        pl(0.76, wy, 0.07, 0.14, 1.55, 0.16, tex.trimConcrete);
        if (r > 0.42) { pl(-0.68, wy, 0.11, 0.68, 1.55, 0.04, tex.wood); pl(0.68, wy, 0.11, 0.68, 1.55, 0.04, tex.wood); }
        if (r > 0.7) pl(0.25, wy - 0.92, 0.32, 0.78, 0.52, 0.56, tex.waterTank);
        if (f >= 1 && r > 0.86) { pl(0, wy - 0.85, 0.65, 2.4, 0.16, 1.3, tex.trimConcrete); pl(0, wy - 0.3, 1.24, 2.4, 0.95, 0.06, tex.darkMetal); }
      }
    };
    function wh2() { return 0.88; }
    sideWin(w, 0); sideWin(w, 1); sideWin(d, 2); sideWin(d, 3);
    H.bBox(tex.waterTank, bx - w * 0.22, h + 1.1, bz + d * 0.18, 2.2, 1.8, 2.2, 0);
    H.bBox(tex.darkMetal, bx + w * 0.1, h + 2.6, bz, 0.08, 5.2, 0.08, 0);
    H.addContact(bx, bz, w + 5, d + 5, 0.012);
  };

  // 4 quadrant city blocks + outer perimeter city blocks (bigger than before!)
  const blocks: [number, number, number, number, number, THREE.Material][] = [
    [-29, -29, 22, 13.6, 22, tex.sandPlaster], [29, -29, 22, 17, 22, tex.brick],
    [-29, 30, 22, 10.2, 22, tex.concrete], [29, 30, 22, 13.6, 22, tex.sandPlaster],
    [-52, -26, 12, 16, 24, tex.brick], [52, -26, 12, 19, 24, tex.concrete],
    [-52, 26, 12, 14, 24, tex.sandPlaster], [52, 26, 12, 17, 24, tex.brick],
    [-26, -52, 22, 15, 12, tex.concrete], [26, -52, 22, 18, 12, tex.sandPlaster],
    [-26, 52, 22, 14, 12, tex.brick], [26, 52, 22, 16, 12, tex.concrete],
  ];
  blocks.forEach(([x, z, w, h, d, m], i) => buildBlock(x, z, w, h, d, m, i + 1));

  // New district: Northern industrial market courtyard buildings
  buildBlock(-29, -52, 18, 11, 10, tex.sandPlaster, 21);
  buildBlock(29, 52, 18, 12, 10, tex.concrete, 22);

  // Perimeter blast walls & invisible hard boundary
  for (const [x, z, w, d] of [[0, -MAP - 1, 28, 1.4], [0, MAP + 1, 28, 1.4], [-MAP - 1, 0, 1.4, 28], [MAP + 1, 0, 1.4, 28]] as [number, number, number, number][]) {
    H.solidBox(x, 0, z, w, 4.4, d, tex.concrete, { mpt: 3 });
  }
  H.addCol(0, 20, -MAP - 3.5, 140, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(0, 20, MAP + 3.5, 140, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(-MAP - 3.5, 20, 0, 2, 40, 140, 0, 'concrete', true, false, true);
  H.addCol(MAP + 3.5, 20, 0, 2, 40, 140, 0, 'concrete', true, false, true);

  // Overwatch building with accessible roof terrace & ramp (2 copies)
  const overwatch = (bxc: number, bzc: number) => {
    const W = 8, D = 10, HH = 3.6, slabT = 0.25;
    H.solidBox(bxc, 0, bzc, W, 0.2, D, tex.concreteDark, { mpt: 2.5 });
    for (const side of [-1, 1]) {
      const wz = bzc + side * (D / 2 - 0.2);
      H.solidBox(bxc - 2.6, 0.2, wz, 2.8, HH - 0.2, 0.4, tex.sandPlaster, { mpt: 3 });
      H.solidBox(bxc + 2.6, 0.2, wz, 2.8, HH - 0.2, 0.4, tex.sandPlaster, { mpt: 3 });
      H.solidBox(bxc, 2.5, wz, 2.4, HH - 2.5, 0.4, tex.sandPlaster, { mpt: 3 });
    }
    const wxE = bxc + W / 2 - 0.2;
    H.solidBox(wxE, 0.2, bzc - 3.6, 0.4, HH - 0.2, 2.8, tex.sandPlaster, { mpt: 3 });
    H.solidBox(wxE, 0.2, bzc + 3.6, 0.4, HH - 0.2, 2.8, tex.sandPlaster, { mpt: 3 });
    H.solidBox(wxE, 0.2, bzc, 0.4, 0.95, 4.6, tex.concrete, { mpt: 2 });
    H.solidBox(wxE, 2.7, bzc, 0.4, HH - 2.7 + 0.2, 4.6, tex.concrete, { mpt: 2 });
    H.solidBox(bxc - W / 2 + 0.2, 0.2, bzc, 0.4, HH - 0.2, D, tex.sandPlaster, { mpt: 3 });
    H.solidBox(bxc, HH, bzc, W + 0.5, slabT, D + 0.5, tex.concreteDark, { sMat: 'concrete', mpt: 3 });
    const roofY = HH + slabT;
    for (const side of [-1, 1]) H.solidBox(bxc, roofY, bzc + side * (D / 2 + 0.05), W + 0.5, 0.95, 0.32, tex.concrete, { mpt: 2 });
    H.solidBox(bxc + W / 2 + 0.05, roofY, bzc, 0.32, 0.95, D, tex.concrete, { mpt: 2 });
    H.solidBox(bxc - W / 2 - 0.05, roofY, bzc - 2.4, 0.32, 0.95, 5.2, tex.concrete, { mpt: 2 });

    const rx0 = bxc - W / 2 - 2.3, rx1 = bxc - W / 2 - 0.35;
    const zLow = bzc + D / 2 + 6.5, zHigh = bzc + D / 2 - 0.5;
    const rampLen = Math.abs(zLow - zHigh), rise = roofY, rW = rx1 - rx0;
    const pos = new Float32Array([
      rx0, 0, zLow, rx1, 0, zLow, rx1, rise, zHigh,
      rx0, 0, zLow, rx1, rise, zHigh, rx0, rise, zHigh,
      rx0, 0, zLow, rx0, rise, zHigh, rx0, 0, zHigh,
      rx1, 0, zLow, rx1, 0, zHigh, rx1, rise, zHigh,
      rx0, rise, zHigh, rx1, rise, zHigh, rx1, 0, zHigh,
      rx0, rise, zHigh, rx1, 0, zHigh, rx0, 0, zHigh,
    ]);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < pos.length / 3; i++) { uv[i * 2] = pos[i * 3] * 0.35; uv[i * 2 + 1] = (pos[i * 3 + 2] + pos[i * 3 + 1]) * 0.35; }
    wg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); wg.computeVertexNormals();
    const wedge = new THREE.Mesh(wg, tex.concreteDark); wedge.castShadow = true; wedge.receiveShadow = true; scene.add(wedge);
    const ramp: Ramp & { invert?: boolean } = { minX: rx0, maxX: rx1, minZ: Math.min(zLow, zHigh), maxZ: Math.max(zLow, zHigh), h0: 0, h1: roofY, axis: 'z', invert: zLow > zHigh };
    C.ramps.push(ramp);
    for (let s = 1; s < 18; s++) { const t = s / 18; H.bBox(tex.concreteDark, (rx0 + rx1) / 2, rise * t + 0.015, zLow + (zHigh - zLow) * t, rW - 0.04, 0.04, rampLen / 18 + 0.04, 0, false); }
    H.solidBox(bxc - 5.05, HH, bzc + 4.2, 2.75, slabT, 2.05, tex.concreteDark, { sMat: 'concrete', mpt: 2 });
    H.solidBox(bxc - 2.2, roofY, bzc - 3.2, 1.0, 0.6, 0.6, tex.crateOlive, { mpt: 1, sMat: 'metal' });
  };
  overwatch(7.2, -28); overwatch(-7.2, 27);

  // Cover: jersey barriers, sandbag walls, HESCOs, crates
  for (const [x, z, ry, len] of [[-5.5, 6, 0.15, 3.2], [5.5, -6, 0.15, 3.2], [-5.5, -7.5, -0.1, 3.2], [5.5, 7.5, -0.1, 3.2], [-16, 4.5, 1.37, 3.2], [16, -4.5, 1.37, 3.2], [-17, -6.5, 1.72, 3.2], [17, 6.5, 1.72, 3.2], [-5, -44, 0, 3.2], [5, 44, 0, 3.2], [-44, -4, 1.57, 3.2], [44, 4, 1.57, 3.2], [-22, 22, 0.4, 3.2], [22, -22, 0.4, 3.2]] as [number, number, number, number][]) H.jersey(x, z, ry, len);

  const bags: THREE.Matrix4[] = [];
  for (const [x, z, len, ry] of [[0, 17, 5.2, 0], [-9, -15.5, 4.5, 0.3], [10, 15.5, 4.5, -0.3], [-28, 4, 4.2, 1.57], [28, -4, 4.2, 1.57], [-36, -20, 4.2, 0.2], [36, 22, 4.2, -0.2], [-20, 40, 4.6, 0], [20, -40, 4.6, 0], [-34, 16, 3.8, 1.57], [34, -16, 3.8, 1.57], [-41, 0, 5, 1.57], [41, 0, 5, 1.57], [0, -40, 5, 0]] as [number, number, number, number][]) H.sandbagWall(bags, x, z, len, ry);
  const bagGeo = new THREE.SphereGeometry(0.5, 10, 7); bagGeo.scale(0.72, 0.3, 0.44);
  const bagInst = new THREE.InstancedMesh(bagGeo, tex.sandbag, bags.length);
  bags.forEach((m, i) => bagInst.setMatrixAt(i, m));
  bagInst.castShadow = true; bagInst.receiveShadow = true; scene.add(bagInst);

  for (const [x, z, ry, v] of [[-9.5, 4, 0.4, 0], [9.5, -3.8, -0.35, 1], [-20, -11.5, 0.8, 0], [21, 11, -0.6, 1], [-13.5, 21, 0.1, 1], [13.8, -21.5, -0.15, 0], [-36, 34, 0.5, 0], [36, -34, -0.4, 1], [-3, -36, 0.2, 1], [3.5, 35, -0.25, 0], [-42, 16, 0.7, 0], [42, -16, -0.5, 1]] as [number, number, number, number][]) {
    if (v === 0) { H.solidBox(x, 0, z, 1.35, 1.15, 1.15, tex.wood, { yaw: ry, sMat: 'wood', mpt: 1.3 }); H.solidBox(x + 1.2, 0, z, 1.2, 1.0, 1.1, tex.crateOlive, { yaw: ry, sMat: 'metal', mpt: 1.2 }); }
    else { H.solidBox(x, 0, z, 2.2, 0.95, 1.05, tex.crateOlive, { yaw: ry, sMat: 'metal', mpt: 1.5 }); H.solidBox(x + 0.2, 0.95, z - 0.1, 1.1, 0.85, 0.95, tex.wood, { yaw: ry + 0.25, sMat: 'wood', mpt: 1.1 }); }
    H.addContact(x, z, 3.8, 3.2, 0.017, ry);
  }

  // Vehicles — sculpted sedans, taxis, burnt wrecks, technicals & Humvees
  const sedans: [number, number, number, SedanVariant][] = [[-3.2, 23, 0.22, 'silver'], [4.8, -15, -0.35, 'taxi'], [23, -6.5, 1.85, 'burnt'], [-38, 10, -1.1, 'maroon'], [13.5, -39, 2.6, 'rusted'], [-4.5, -27.5, -2.55, 'slate'], [-27, 42, 0.9, 'taxi'], [36, 31, -1.2, 'silver'], [44, -30, 2.1, 'burnt'], [-45, -34, 0.4, 'rusted']];
  sedans.forEach(([x, z, ry, v]) => { buildDetailedSedan(scene, tex, x, z, ry, v); H.addCol(x, 0.78, z, 1.92, 1.56, 4.55, ry, 'metal'); H.addContact(x, z, 3.8, 6.2, 0.02, ry); });
  ([[-21, 3.5, 1.32, 'white'], [39, -12, 1.45, 'tan'], [-18, -38, 0.5, 'white'], [18, 38, -2.4, 'tan']] as [number, number, number, 'white' | 'tan'][]).forEach(([x, z, ry, v]) => { buildPickupTechnical(scene, tex, x, z, ry, v); H.addCol(x, 0.88, z, 1.98, 1.76, 4.78, ry, 'metal'); H.addContact(x, z, 4, 6.6, 0.02, ry); });
  [[6.5, 19.5, -0.28], [-26, -4.5, 1.35], [28, 4.2, -1.45], [-42, 28, 0.7], [42, -28, -1.9]].forEach(([x, z, ry]) => { buildDetailedHumvee(scene, tex, x, z, ry); H.addCol(x, 1.18, z, 2.38, 2.36, 5.25, ry, 'metal'); H.addContact(x, z, 4.6, 7.2, 0.021, ry); });

  // Utility poles + cables + palm groves + signs
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4d3e2e, roughness: 0.95 });
  const polePos: [number, number][] = [[-13.2, -50], [-13.2, -26], [-13.2, -2], [-13.2, 22], [-13.2, 46], [13.2, -50], [13.2, -26], [13.2, -2], [13.2, 22], [13.2, 46]];
  const wirePts: THREE.Vector3[] = [];
  for (const [px, pz] of polePos) {
    const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 8.6, 10), poleMat);
    pm.position.set(px, 4.3, pz); pm.castShadow = true; scene.add(pm);
    H.bBox(poleMat, px, 8.1, pz, 1.7, 0.12, 0.12, 0);
    H.addCol(px, 4.3, pz, 0.3, 8.6, 0.3, 0, 'wood', true, false, true);
  }
  for (let i = 0; i < polePos.length - 1; i += 2) {
    for (let s = 0; s < 16; s++) {
      const t0 = s / 16, t1 = (s + 1) / 16, a = polePos[i], b = polePos[i + 2];
      if (!b) continue;
      for (const off of [-0.65, 0.65]) {
        wirePts.push(new THREE.Vector3(a[0] + off + (b[0] - a[0]) * t0, 8.1 - Math.sin(t0 * Math.PI) * 0.8, a[1] + (b[1] - a[1]) * t0), new THREE.Vector3(a[0] + off + (b[0] - a[0]) * t1, 8.1 - Math.sin(t1 * Math.PI) * 0.8, a[1] + (b[1] - a[1]) * t1));
      }
    }
  }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wirePts), new THREE.LineBasicMaterial({ color: 0x1e1a17 })));

  // 3D Leaflet Palm Trees (instanced crown into single geometry)
  const palmPositions: [number, number, number][] = [[-14.5, -6, 7.2], [14.5, 6, 8], [-14.5, 34, 7.8], [14.5, -34, 7.4], [-38, -32, 8.5], [38, 32, 8.2], [-36, 40, 7], [37, -41, 8.8], [-14.8, 25, 6.6], [14.8, -25, 7.1], [-44, -12, 8.1], [44, 12, 7.9], [-46, 44, 8.4], [46, -44, 7.6]];
  const crownV: number[] = [], crownN: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: THREE.Color) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (const p of [a, b, c]) { crownV.push(p.x, p.y, p.z); crownN.push(col.r * n.x, col.g * n.y, col.b * n.z); }
  };
  for (const [px, pz, ph] of palmPositions) {
    const lx = (Math.random() - 0.5) * 0.7, lz = (Math.random() - 0.5) * 0.7;
    const segs = Math.floor(ph / 0.9);
    for (let s = 0; s < segs; s++) { const t = s / segs; H.bBox(tex.palmBark, px + lx * t * t * 2.2, s * 0.9 + 0.45, pz + lz * t * t * 2.2, 0.44 - t * 0.15, 1.0, 0.44 - t * 0.15, s * 0.5, true, lz * 0.06, -lx * 0.06); }
    const top = new THREE.Vector3(px + lx * 2.2, segs * 0.9 + 0.15, pz + lz * 2.2);
    for (let f = 0; f < 14; f++) {
      const yaw = (f / 14) * Math.PI * 2 + Math.random() * 0.2, tier = f % 3;
      const elev = tier === 0 ? 0.85 : tier === 1 ? 0.42 : 0.05;
      const L = (tier === 0 ? 2.7 : tier === 1 ? 3.4 : 3.8) * (0.9 + Math.random() * 0.2);
      const dh = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), sv = new THREE.Vector3(-dh.z, 0, dh.x);
      const spine = (t: number) => new THREE.Vector3(top.x + dh.x * Math.cos(elev * 0.7) * L * t, top.y + Math.sin(elev) * L * t - t * t * (tier === 0 ? 1.3 : 2.2), top.z + dh.z * Math.cos(elev * 0.7) * L * t);
      for (let l = 1; l <= 20; l++) {
        const t = l / 22, base = spine(t), fwd = spine(Math.min(1, t + 0.03)).sub(spine(Math.max(0, t - 0.03))).normalize();
        const maxLen = Math.sin(Math.pow(t, 0.75) * Math.PI) * 0.95 + 0.12;
        for (const side of [-1, 1]) {
          const lLen = maxLen * (0.85 + Math.random() * 0.3);
          const lDir = sv.clone().multiplyScalar(side * 0.88).addScaledVector(fwd, 0.42).normalize();
          const tip = base.clone().addScaledVector(lDir, lLen); tip.y -= lLen * 0.52;
          const mid = base.clone().lerp(tip, 0.38), up = new THREE.Vector3(0, lLen * 0.085, 0);
          const g = 0.75 + Math.random() * 0.4; const col = new THREE.Color(0.27 * g, 0.38 * g, 0.14 * g);
          pushTri(base, mid.clone().add(up), tip, col);
          pushTri(base, tip, mid.clone().sub(up), col);
        }
      }
    }
    H.addCol(px, ph / 2, pz, 0.42, ph, 0.42, 0, 'wood', true, false, true);
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(crownV, 3));
  cg.setAttribute('normal', new THREE.Float32BufferAttribute(crownN, 3));
  const crowns = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }));
  crowns.castShadow = true; scene.add(crowns);

  // Mosque Skyline & distant mountains
  const skylineMat = new THREE.MeshStandardMaterial({ color: 0x8f7a64, roughness: 0.95 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x4e8b85, roughness: 0.45, metalness: 0.35 });
  {
    const g = new THREE.Group(); g.position.set(-12, 0, -145); scene.add(g);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(52, 28, 40), skylineMat); hall.position.y = 14; g.add(hall);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(16, 17, 8, 32), skylineMat); drum.position.y = 32; g.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(16, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat); dome.position.y = 35; dome.scale.y = 1.18; g.add(dome);
    for (const mx of [-32, 32]) {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 3.1, 70, 16), skylineMat); sh.position.set(mx, 35, 4); g.add(sh);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(3, 11, 16), domeMat); cap.position.set(mx, 76, 4); g.add(cap);
    }
  }
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x6d5e50, roughness: 1 });
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2, d = 120 + Math.random() * 110;
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d;
    if (bz < -120 && Math.abs(bx + 12) < 55) continue;
    const bw = 16 + Math.random() * 20, bh = 18 + Math.random() * 48, bd = 16 + Math.random() * 20;
    const bm = new THREE.Mesh(boxGeo(bw, bh, bd, 8), darkMat); bm.position.set(bx, bh / 2 - 2, bz); bm.rotation.y = a; scene.add(bm);
    if (i % 3 === 0) C.smokeColumns.push(new THREE.Vector3(bx, bh, bz));
  }

  // Explosive barrels & fires
  const barrelSpots: [number, number][] = [[-2.4, 5.6], [7.8, -13.2], [-17.5, 2.2], [18.5, -7.8], [-4.2, -18.5], [4.5, 28.5], [-12.5, -11.8], [12.8, 11.5], [-33, -4], [33, 5], [-23, -36], [23, 36], [-29, 19], [28, -20], [-42, 10], [42, -10], [-8, -44], [8, 44], [-45, -26], [45, 26]];
  barrelSpots.forEach(([x, z], i) => H.explosiveBarrel(x, z, i));
  for (const [x, z] of [[-8.2, -4.2], [8.6, 4.4], [-24, 9], [25, -10], [-41, -8], [41, 8], [-20, -44], [20, 44]] as [number, number][]) H.fireDrum(x, z, 1.1);
  C.smokeColumns.push(new THREE.Vector3(-72, 12, -90), new THREE.Vector3(68, 8, -98));

  // Signs
  const sign = (txt: string, sub: string, bg: string, fg: string, x: number, y: number, z: number, ry: number, w = 3.2, h = 1.6) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: makeSignTexture(txt, sub, bg, fg), roughness: 0.7 }));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
  };
  sign('AL-RASHID ST.', 'SECTOR 07', '#1d4b38', '#ece8d8', -12.35, 2.6, -11.8, 0);
  sign('RESTRICTED', 'MILITARY ZONE', '#d8b23a', '#1d1a14', 0, 2.2, -MAP - 0.25, 0);
  sign('HOTEL AL-NOUR', 'VACANCY', '#7a2b22', '#f2dfb8', -17.9, 5.2, 30, 1.57);

  // Supply crates & Objectives (A/B/C) & Enemy spawns
  for (const [x, z] of [[-8.8, 24.5], [6.2, -24.5], [-28, 0], [28, 0], [0, -20], [0, 20], [-40, 32], [40, -32]] as [number, number][]) H.supplyCrate(x, z);
  H.objZone(0, 0); H.objZone(-22, -22); H.objZone(22, 22);
  for (const [x, z] of [[-4, -56], [4, -56], [-15, -50], [15, -50], [-56, -4], [-56, 5], [56, -4], [56, 5], [-48, -48], [48, -48], [-48, 48], [48, 48], [-15, -15], [15, -15], [-15, 15], [15, 15], [-36, -15], [36, 15], [-15, 36], [15, -36], [-6, -42], [6, 42], [-42, -1], [42, 1], [-8, -8], [8, -8], [-11, -10], [11, 10], [-29, 0], [29, 1], [-5, -26], [5, -24], [-38, -38], [38, 38]] as [number, number][]) C.spawnPoints.push(new THREE.Vector3(x, 0, z));
}

// ---------------- MAP 2: PORT IRON HARBOR (Container Terminal + Ocean) ----------------
function buildHarbor(C: BuilderContext, H: ReturnType<typeof makeCtxHelpers>) {
  const { scene, tex } = C;
  H.ground(tex.asphalt, 900, 110);
  const MAP = 60;

  // Sunlit Ocean to the West (x < -52) with animated shader waves
  const waterGeo = new THREE.PlaneGeometry(480, 480, 64, 64);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying float vH; uniform float uTime; void main(){ vUv=uv; vec3 p=position; float w=sin(p.x*0.16+uTime*1.7)*0.18+sin(p.y*0.23+uTime*2.3)*0.12; p.z+=w; vH=w; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0); }`,
    fragmentShader: `varying vec2 vUv; varying float vH; uniform float uTime; void main(){ float s=0.5+0.5*sin(vUv.x*180.0+uTime*2.0)*sin(vUv.y*120.0-uTime*1.4); vec3 col=mix(vec3(0.04,0.17,0.24),vec3(0.32,0.55,0.62),s*0.45+vH*0.5); float sunGlint=pow(max(0.0,s),10.0)*0.35; col+=vec3(1.0,0.62,0.28)*sunGlint; gl_FragColor=vec4(col,1.0); }`,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(-280, -0.25, 0);
  scene.add(water);
  C.skyMat.uniforms.uWaveMat = { value: waterMat } as never;
  // Quay concrete edge
  H.solidBox(-56, 0, 0, 4, 1.2, MAP * 2 + 8, tex.concreteDark, { sMat: 'concrete', mpt: 3 });
  for (let z = -MAP; z <= MAP; z += 12) {
    H.bBox(tex.metalRust, -53.8, 0.6, z, 0.3, 0.8, 0.3, 0); // mooring bollards
    H.bBox(tex.trimConcrete, -52, 0.01, z, 6, 0.02, 0.25, 0, false); // hazard quay lines
  }

  // Stacked ISO Shipping Containers (2-3 high) with HD corrugated textures!
  const containerMats = [tex.containerRed, tex.containerBlue, tex.containerOlive, tex.containerYellow];
  const placeContainer = (x: number, y: number, z: number, ry: number, idx: number, len = 6.06) => {
    H.solidBox(x, y, z, 2.44, 2.59, len, containerMats[idx % 4], { yaw: ry, sMat: 'metal', mpt: 2.6 });
    // Corner castings & locking bar handles
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wx = x + sx * 1.16 * Math.cos(ry) + sz * (len / 2 - 0.15) * Math.sin(ry);
      const wz = z - sx * 1.16 * Math.sin(ry) + sz * (len / 2 - 0.15) * Math.cos(ry);
      H.bBox(tex.darkMetal, wx, y + 2.52, wz, 0.28, 0.22, 0.28, ry, false);
    }
    H.addContact(x, z, 4, len + 1, 0.018, ry);
  };

  // Container maze grid: rows along X/Z with alley gaps for flanking
  const rows: [number, number, number, number][] = [
    [-34, -42, 0, 2], [-34, -24, 0, 3], [-34, -4, 0, 2], [-34, 18, 0, 3], [-34, 40, 0, 2],
    [-12, -46, Math.PI / 2, 2], [-12, -20, Math.PI / 2, 2], [-12, 10, Math.PI / 2, 3], [-12, 38, Math.PI / 2, 2],
    [12, -42, 0, 3], [12, -18, 0, 2], [12, 6, 0, 3], [12, 32, 0, 2],
    [34, -46, Math.PI / 2, 2], [34, -18, Math.PI / 2, 3], [34, 12, Math.PI / 2, 2], [34, 40, Math.PI / 2, 2],
  ];
  rows.forEach(([x, z, ry, levels], ri) => {
    for (let l = 0; l < levels; l++) placeContainer(x, l * 2.59, z, ry, ri + l * 3);
  });

  // Giant Gantry Cranes spanning the terminal (iconic harbor skyline & high walkways)
  const craneMat = tex.containerYellow;
  for (const cz of [-28, 16]) {
    for (const cx of [-42, 42]) {
      H.solidBox(cx, 0, cz, 2.4, 22, 2.4, tex.darkMetal, { sMat: 'metal', mpt: 2 });
      H.bBox(craneMat, cx, 11, cz, 3.0, 0.5, 3.0, 0);
      // Cross bracing ladder struts
      for (let y = 2; y < 20; y += 3) H.bBox(tex.darkMetal, cx, y, cz, 2.6, 0.12, 2.6, 0, false);
    }
    // Elevated horizontal crane boom across the harbor
    H.solidBox(0, 21, cz, 88, 1.8, 2.6, craneMat, { sMat: 'metal', move: false, walk: true, mpt: 3 });
    H.bBox(tex.darkMetal, 0, 20.0, cz - 1, 88, 0.4, 0.4, 0, false);
    H.bBox(tex.darkMetal, 0, 20.0, cz + 1, 88, 0.4, 0.4, 0, false);
    // Operator cab + cable trolley
    H.solidBox(-14, 17.5, cz, 3.6, 3.2, 3.0, tex.glass, { sMat: 'metal', mpt: 2 });
    H.bBox(tex.darkMetal, -14, 19, cz, 4.0, 0.3, 3.4, 0);
  }

  // Port Warehouse with accessible roof & interior crate cover
  const wx = -4, wz = 48;
  H.solidBox(wx, 0, wz - 11, 34, 6.5, 0.6, tex.concrete, { mpt: 3 });
  H.solidBox(wx, 0, wz + 11, 34, 6.5, 0.6, tex.concrete, { mpt: 3 });
  H.solidBox(wx - 17, 0, wz, 0.6, 6.5, 22, tex.concrete, { mpt: 3 });
  H.solidBox(wx + 17, 0, wz, 0.6, 6.5, 22, tex.concrete, { mpt: 3 });
  H.solidBox(wx, 6.5, wz, 34.5, 0.35, 22.5, tex.concreteDark, { sMat: 'concrete', mpt: 3 });
  // Rooftop hatch skylights
  for (let i = -2; i <= 2; i++) H.bBox(tex.glass, wx + i * 5.5, 6.9, wz, 3.4, 0.15, 2.0, 0, false);
  // Interior loading bay crates & pillars
  for (const px of [-11, 0, 11]) {
    H.solidBox(wx + px, 0, wz - 4, 1.1, 6.5, 1.1, tex.trimConcrete, { mpt: 2 });
    H.solidBox(wx + px + 2, 0, wz + 3, 2.2, 1.9, 1.6, tex.wood, { yaw: 0.2, sMat: 'wood', mpt: 1.4 });
  }
  // Access ramp up to warehouse roof from south yard
  const r: Ramp & { invert?: boolean } = { minX: 4, maxX: 7.5, minZ: 59, maxZ: 70, h0: 0, h1: 6.85, axis: 'z', invert: true };
  C.ramps.push(r);
  for (let s = 0; s < 14; s++) { const t = s / 14; H.bBox(tex.concreteDark, 5.75, 6.85 * t + 0.02, 70 - 11 * t, 3.4, 0.06, 0.9, 0, false); }

  // Fuel Tank Farm to the East (big cylindrical tanks with catwalks & pipes)
  for (const [tx, tz, rad] of [[46, -40, 6], [46, -20, 6], [46, 0, 7.5], [46, 24, 6]] as [number, number, number][]) {
    const tm = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 7.5, 28), tex.waterTank);
    tm.position.set(tx, 3.75, tz); tm.castShadow = true; tm.receiveShadow = true; scene.add(tm);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(rad, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.22), tex.trimConcrete);
    cap.position.set(tx, 7.5, tz); scene.add(cap);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.05, rad + 0.05, 0.24, 28), tex.barrelRed);
    band.position.set(tx, 3.8, tz); scene.add(band);
    H.addCol(tx, 3.75, tz, rad * 2, 7.5, rad * 2, 0, 'metal');
    H.addContact(tx, tz, rad * 2.8, rad * 2.8, 0.02);
  }
  // Connecting elevated pipeline
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 90, 12), tex.darkMetal);
  pipe.position.set(46, 5.5, -8); scene.add(pipe);

  // Dockside cargo ships silhouettes & distant city skyline
  for (const [sx, sz, len] of [[-95, -35, 55], [-105, 38, 62]] as [number, number, number][]) {
    H.bBox(new THREE.MeshStandardMaterial({ color: 0x283742, roughness: 0.8 }), sx, 2.2, sz, 16, 6.5, len, 0);
    H.bBox(tex.containerRed, sx, 6.2, sz + 6, 13, 5, 14, 0);
    H.bBox(tex.containerBlue, sx, 6.2, sz - 12, 13, 5, 12, 0);
    H.bBox(tex.trimConcrete, sx, 11, sz - len * 0.3, 11, 6, 9, 0);
  }
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x6b5f53, roughness: 1 });
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    if (a > Math.PI * 0.7 && a < Math.PI * 1.3) continue; // keep ocean open
    const d = 145 + Math.random() * 80;
    const bh = 16 + Math.random() * 40;
    const bm = new THREE.Mesh(boxGeo(18 + Math.random() * 18, bh, 18 + Math.random() * 18, 8), darkMat);
    bm.position.set(Math.cos(a) * d, bh / 2 - 2, Math.sin(a) * d); scene.add(bm);
    if (i % 4 === 0) C.smokeColumns.push(new THREE.Vector3(bm.position.x, bh, bm.position.z));
  }

  // Cover, vehicles, barrels, fires
  for (const [x, z, ry] of [[-20, -8, 0], [2, -8, 0], [24, 8, 0], [-20, 30, 0], [24, -30, 1.57], [0, -34, 1.57], [-44, 0, 0], [-44, 34, 0]] as [number, number, number][]) H.jersey(x, z, ry, 3.4);
  const bags: THREE.Matrix4[] = [];
  for (const [x, z, len, ry] of [[-46, -12, 5, 0], [-46, 18, 5, 0], [0, 0, 5, 0], [0, -26, 4.5, 1.57], [26, 26, 4.5, 1.57]] as [number, number, number, number][]) H.sandbagWall(bags, x, z, len, ry);
  const bagGeo = new THREE.SphereGeometry(0.5, 10, 7); bagGeo.scale(0.72, 0.3, 0.44);
  const bInst = new THREE.InstancedMesh(bagGeo, tex.sandbag, bags.length);
  bags.forEach((m, i) => bInst.setMatrixAt(i, m)); bInst.castShadow = true; scene.add(bInst);

  buildDetailedHumvee(scene, tex, -6, -34, 0.5); H.addCol(-6, 1.18, -34, 2.38, 2.36, 5.25, 0.5, 'metal'); H.addContact(-6, -34, 4.6, 7.2, 0.02, 0.5);
  buildPickupTechnical(scene, tex, 22, 40, -0.8, 'tan'); H.addCol(22, 0.88, 40, 1.98, 1.76, 4.78, -0.8, 'metal'); H.addContact(22, 40, 4, 6.6, 0.02, -0.8);
  buildDetailedSedan(scene, tex, 8, -48, 1.4, 'rusted'); H.addCol(8, 0.78, -48, 1.92, 1.56, 4.55, 1.4, 'metal'); H.addContact(8, -48, 3.8, 6.2, 0.02, 1.4);
  for (let i = 0; i < 18; i++) H.explosiveBarrel(-36 + (i % 6) * 14, -46 + Math.floor(i / 6) * 44, i, i % 3 === 0 ? tex.barrelBlue : tex.barrelRed);
  for (const [x, z] of [[-48, -26], [30, -38], [28, 14], [-4, 36]] as [number, number][]) H.fireDrum(x, z, 1.2);
  C.smokeColumns.push(new THREE.Vector3(-70, 14, -60), new THREE.Vector3(85, 10, -55));

  // Perimeter walls (ocean side is quay wall!)
  for (const [x, z, w, d] of [[0, -MAP - 1, 120, 1.4], [0, MAP + 1, 120, 1.4], [MAP + 1, 0, 1.4, 120]] as [number, number, number, number][]) H.solidBox(x, 0, z, w, 4.2, d, tex.concrete, { mpt: 3 });
  H.addCol(0, 20, -MAP - 3.5, 140, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(0, 20, MAP + 3.5, 140, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(MAP + 3.5, 20, 0, 2, 40, 140, 0, 'concrete', true, false, true);
  H.addCol(-MAP - 3.5, 20, 0, 2, 40, 140, 0, 'concrete', true, false, true);

  for (const [x, z] of [[-4, 32], [4, -32], [28, 0], [-28, 0], [0, 0], [-44, 40]] as [number, number][]) H.supplyCrate(x, z);
  H.objZone(-30, -15); H.objZone(0, 0); H.objZone(30, 20);
  for (let i = 0; i < 32; i++) {
    const x = -46 + (i % 8) * 13 + (Math.random() - 0.5) * 4;
    const z = -50 + Math.floor(i / 8) * 33 + (Math.random() - 0.5) * 4;
    if (!isCircleBlocked({ colliders: C.colliders } as WorldData, x, z, 0, 0.8)) C.spawnPoints.push(new THREE.Vector3(x, 0, z));
  }
}

// ---------------- MAP 3: DARK RIDGE HIGHLANDS (Mountain Military Outpost) ----------------
function buildHighlands(C: BuilderContext, H: ReturnType<typeof makeCtxHelpers>) {
  const { scene, tex } = C;
  H.ground(tex.rockHD, 900, 90);
  const MAP = 64;

  // Central rocky plateau & terraced cliff step-ups (walkable ramps connecting tiers!)
  H.solidBox(0, 0, -28, 44, 2.4, 26, tex.rockHD, { sMat: 'dirt', mpt: 4 });
  H.solidBox(-30, 0, 12, 22, 2.0, 30, tex.rockHD, { sMat: 'dirt', mpt: 4 });
  H.solidBox(30, 0, 12, 22, 2.0, 30, tex.rockHD, { sMat: 'dirt', mpt: 4 });

  // Main concrete command bunker (2 story with roof terrace, accessible rear ramp)
  const bx = 0, bz = -30;
  H.solidBox(bx, 2.4, bz, 16, 4.2, 12, tex.concrete, { mpt: 3 });
  H.bBox(tex.trimConcrete, bx, 6.7, bz, 16.8, 0.5, 12.8, 0);
  for (const sx of [-1, 1]) {
    H.bBox(tex.concreteDark, bx + sx * 5.5, 6.85, bz, 3.2, 0.95, 0.35, 0);
    H.bBox(tex.concreteDark, bx + sx * 5.5, 6.85, bz, 0.35, 0.95, 3.2, 0);
  }
  // Bunker firing slits (dark recess boxes)
  for (const sx of [-1, 1]) H.bBox(new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.9 }), bx + sx * 8.05, 4.9, bz, 0.08, 0.45, 2.8, 0, false);
  H.bBox(new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.9 }), bx, 4.9, bz + 6.05, 4.2, 0.45, 0.08, 0, false);
  // Communications mast + radar dish on bunker roof
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 14, 10), tex.darkMetal);
  mast.position.set(-5, 14, -2); scene.add(mast);
  const radar = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), tex.waterTank);
  radar.position.set(-5, 10.2, -2); radar.rotation.x = 0.4; scene.add(radar);

  // Watchtowers (4 corner elevated sniper nests with ramps)
  const watchtower = (x: number, z: number) => {
    for (const sx of [-2.2, 2.2]) for (const sz of [-2.2, 2.2]) {
      H.solidBox(x + sx, 0, z + sz, 0.38, 6.5, 0.38, tex.darkMetal, { sMat: 'metal', mpt: 1 });
      H.bBox(tex.darkMetal, x + sx, 3.2, z + sz, 0.24, 0.16, 0.24, 0, false);
    }
    H.solidBox(x, 6.5, z, 5.4, 0.28, 5.4, tex.wood, { sMat: 'wood', mpt: 1.8 });
    for (const sx of [-2.6, 2.6]) H.bBox(tex.sandbag, x + sx, 7.2, z, 0.32, 0.9, 5.4, 0);
    for (const sz of [-2.6, 2.6]) H.bBox(tex.sandbag, x, 7.2, z + sz, 5.4, 0.9, 0.32, 0);
    H.bBox(tex.darkMetal, x, 10.2, z, 5.8, 0.14, 5.8, 0);
    for (const sx of [-2.6, 2.6]) for (const sz of [-2.6, 2.6]) H.bBox(tex.darkMetal, x + sx, 8.4, z + sz, 0.12, 3.4, 0.12, 0);
  };
  watchtower(-22, -22); watchtower(22, -22); watchtower(-22, 22); watchtower(22, 22);

  // Mountain ridgeline cliffs surrounding the outpost (jagged HD rock geometry)
  const rockMat = tex.rockHD;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const d = MAP + 8 + Math.random() * 30;
    const h = 14 + Math.random() * 34;
    const g = new THREE.ConeGeometry(12 + Math.random() * 14, h, 7 + Math.floor(Math.random() * 3));
    const m = new THREE.Mesh(g, rockMat);
    m.position.set(Math.cos(a) * d, h * 0.42 - 2, Math.sin(a) * d);
    m.rotation.y = Math.random() * Math.PI;
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
    if (i % 4 === 0) C.smokeColumns.push(new THREE.Vector3(m.position.x, h * 0.8, m.position.z));
  }

  // Sandbag fortress lines, HESCO blocks, jersey barricades & ammo crates
  const bags: THREE.Matrix4[] = [];
  for (const [x, z, len, ry] of [[0, 18, 9, 0], [-18, 0, 7, 1.57], [18, 0, 7, 1.57], [0, -10, 7, 0], [-34, -34, 5, 0.3], [34, -34, 5, -0.3], [-34, 34, 5, -0.3], [34, 34, 5, 0.3], [-8, 38, 5, 0], [8, 38, 5, 0]] as [number, number, number, number][]) H.sandbagWall(bags, x, z, len, ry, 5);
  const bagGeo = new THREE.SphereGeometry(0.5, 10, 7); bagGeo.scale(0.72, 0.3, 0.44);
  const bInst = new THREE.InstancedMesh(bagGeo, tex.sandbag, bags.length);
  bags.forEach((m, i) => bInst.setMatrixAt(i, m)); bInst.castShadow = true; scene.add(bInst);
  for (const [x, z, ry] of [[-10, 14, 0], [10, 14, 0], [-10, -14, 0], [10, -14, 0], [-38, 16, 1.57], [38, 16, 1.57], [0, 44, 0], [0, -48, 0]] as [number, number, number][]) H.jersey(x, z, ry, 3.6);
  for (const [x, z] of [[-6, -20], [6, -20], [-26, 10], [26, 10], [-16, 28], [16, 28], [-36, 0], [36, 0]] as [number, number][]) {
    H.solidBox(x, 0, z, 2.4, 1.3, 1.6, tex.crateOlive, { yaw: 0.2, sMat: 'metal', mpt: 1.4 });
    H.solidBox(x + 0.3, 1.3, z + 0.2, 1.4, 1.0, 1.2, tex.wood, { yaw: -0.3, sMat: 'wood', mpt: 1.2 });
  }

  // Convoy of armored Humvees & technicals
  [[-12, 24, 0.3], [14, 24, -0.4], [-36, -12, 1.5], [36, -12, -1.5], [0, -46, 0.1]].forEach(([x, z, ry]) => { buildDetailedHumvee(scene, tex, x, z, ry); H.addCol(x, 1.18, z, 2.38, 2.36, 5.25, ry, 'metal'); H.addContact(x, z, 4.6, 7.2, 0.02, ry); });
  buildPickupTechnical(scene, tex, 20, 40, -0.7, 'tan'); H.addCol(20, 0.88, 40, 1.98, 1.76, 4.78, -0.7, 'metal');

  // Barrels, fuel dumps, burning wrecks
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    H.explosiveBarrel(Math.cos(a) * (12 + (i % 3) * 14), Math.sin(a) * (12 + (i % 4) * 11), i);
  }
  for (const [x, z] of [[-14, -6], [14, -6], [-28, 28], [28, 28], [0, 42]] as [number, number][]) H.fireDrum(x, z, 1.3);

  for (const [x, z] of [[0, 28], [-28, -12], [28, -12], [0, -14], [-38, 36], [38, -36]] as [number, number][]) H.supplyCrate(x, z);
  H.objZone(0, -26); H.objZone(0, 14); H.objZone(26, 26);
  H.addCol(0, 20, -MAP - 3.5, 150, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(0, 20, MAP + 3.5, 150, 40, 2, 0, 'concrete', true, false, true);
  H.addCol(-MAP - 3.5, 20, 0, 2, 40, 150, 0, 'concrete', true, false, true);
  H.addCol(MAP + 3.5, 20, 0, 2, 40, 150, 0, 'concrete', true, false, true);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = 34 + (i % 4) * 7;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!isCircleBlocked({ colliders: C.colliders } as WorldData, x, z, 0, 0.8)) C.spawnPoints.push(new THREE.Vector3(x, 0, z));
  }
}

export function buildMapWorld(scene: THREE.Scene, opts: BuildWorldOpts): WorldData {
  const map = opts.mapId;
  const palettes: Record<MapId, { top: string; mid: string; hor: string; sun: string; cd: string; cl: string; fog: number; density: number; sunDir: THREE.Vector3 }> = {
    al_rashid: { top: '#1c385c', mid: '#8c614f', hor: '#eb6430', sun: '#ff9c45', cd: '#302830', cl: '#d16232', fog: 0xc78552, density: 0.0046, sunDir: new THREE.Vector3(-0.26, 0.19, -0.95).normalize() },
    harbor: { top: '#163b5c', mid: '#5c7c8e', hor: '#f0a46c', sun: '#ffc07a', cd: '#2b3b48', cl: '#e5a473', fog: 0x9e9d92, density: 0.0040, sunDir: new THREE.Vector3(-0.85, 0.22, -0.42).normalize() },
    highlands: { top: '#102a4a', mid: '#5c6c79', hor: '#e39662', sun: '#ffbd7a', cd: '#26323c', cl: '#d79b72', fog: 0x8a969e, density: 0.0036, sunDir: new THREE.Vector3(-0.55, 0.28, -0.79).normalize() },
  };
  const pal = palettes[map];
  const C = createCtx(scene, opts, { top: pal.top, mid: pal.mid, horizon: pal.hor, sun: pal.sun, cloudDark: pal.cd, cloudLit: pal.cl }, pal.sunDir, pal.fog, pal.density);
  const H = makeCtxHelpers(C);

  if (map === 'al_rashid') buildAlRashid(C, H);
  else if (map === 'harbor') buildHarbor(C, H);
  else buildHighlands(C, H);

  H.flushBatches();

  // Shared point lights for fire & muzzle flashes
  const fireLights: THREE.PointLight[] = [];
  for (let i = 0; i < 5; i++) { const pl = new THREE.PointLight(0xff7a22, 0, 24, 1.6); scene.add(pl); fireLights.push(pl); }

  const playerStart = map === 'harbor' ? new THREE.Vector3(-38, 0, 46) : map === 'highlands' ? new THREE.Vector3(0, 0, 44) : new THREE.Vector3(0, 0, 32);

  return {
    colliders: C.colliders,
    ramps: C.ramps,
    barrels: C.barrels,
    fires: C.fires,
    smokeColumns: C.smokeColumns,
    spawnPoints: C.spawnPoints,
    ammoCrates: C.ammoCrates,
    playerStart,
    sunLight: scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight && (o as THREE.DirectionalLight).castShadow) as THREE.DirectionalLight,
    skyMat: C.skyMat,
    objectives: C.objectives,
    update: (time: number, playerPos: THREE.Vector3) => {
      C.skyMat.uniforms.uTime.value = time;
      const waveMat = C.skyMat.uniforms.uWaveMat?.value as THREE.ShaderMaterial | undefined;
      if (waveMat) waveMat.uniforms.uTime.value = time;
      const sx = Math.round(playerPos.x / 2) * 2, sz = Math.round(playerPos.z / 2) * 2;
      const sun = C.sunDir;
      C.ramps.length; void sx; void sz; void sun;
      const sunL = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight && (o as THREE.DirectionalLight).castShadow) as THREE.DirectionalLight | undefined;
      if (sunL) {
        sunL.target.position.set(sx, 0, sz);
        sunL.position.set(sx + C.sunDir.x * 140, C.sunDir.y * 140, sz + C.sunDir.z * 140);
        sunL.target.updateMatrixWorld();
      }
      const fires: FireSource[] = C.fires;
      const byDist = fires.map((f) => ({ f, d: (f.pos.x - playerPos.x) ** 2 + (f.pos.z - playerPos.z) ** 2 })).sort((a, b) => a.d - b.d);
      for (let i = 0; i < fireLights.length; i++) {
        const pl = fireLights[i];
        if (byDist[i] && byDist[i].d < 3600) {
          const f = byDist[i].f;
          pl.position.set(f.pos.x, f.pos.y + 0.6, f.pos.z);
          pl.intensity = (C.isMobile ? 10 : 15) * (0.8 + Math.sin(time * 13 + f.phase) * 0.15) * f.scale;
        } else pl.intensity = 0;
      }
    },
  };
}

// Re-export geometry/physics helpers for engine compatibility
export { raycastWorld, raySphere, hasLineOfSight, getGroundHeightAt, resolvePlayerCollision, isCircleBlocked };
