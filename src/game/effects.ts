import * as THREE from 'three';
import { SpriteTextures } from './textures';
import { SurfaceType } from './types';

interface Particle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size0: number; size1: number;
  alpha: number;
  r: number; g: number; b: number;
  grav: number; drag: number;
}

class ParticlePool {
  public points: THREE.Points;
  private list: Particle[];
  private posArr: Float32Array;
  private colArr: Float32Array;
  private sizeArr: Float32Array;
  private alphaArr: Float32Array;
  private cursor = 0;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, count: number, map: THREE.Texture, additive: boolean) {
    this.list = [];
    this.posArr = new Float32Array(count * 3);
    this.colArr = new Float32Array(count * 3);
    this.sizeArr = new Float32Array(count);
    this.alphaArr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.list.push({ active: false, x: 0, y: -1000, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size0: 1, size1: 1, alpha: 0, r: 1, g: 1, b: 1, grav: 0, drag: 0 });
      this.posArr[i * 3 + 1] = -1000;
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.colArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArr, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage));

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uMap: { value: map },
        uScale: { value: 540 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uScale;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (uScale / max(0.4, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.003) discard;
          float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 10;
    scene.add(this.points);
  }

  public spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size0: number, size1: number, alpha: number, r: number, g: number, b: number, grav = 0, drag = 0) {
    const p = this.list[this.cursor];
    this.cursor = (this.cursor + 1) % this.list.length;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life;
    p.size0 = size0; p.size1 = size1;
    p.alpha = alpha;
    p.r = r; p.g = g; p.b = b;
    p.grav = grav; p.drag = drag;
  }

  public update(dt: number) {
    const n = this.list.length;
    for (let i = 0; i < n; i++) {
      const p = this.list[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.posArr[i * 3 + 1] = -1000;
        this.alphaArr[i] = 0;
        this.sizeArr[i] = 0;
        continue;
      }
      const dragFactor = Math.max(0, 1 - p.drag * dt);
      p.vx *= dragFactor;
      p.vz *= dragFactor;
      p.vy = p.vy * dragFactor - p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03 && p.grav > 0) {
        p.y = 0.03;
        p.vy = Math.abs(p.vy) * 0.25;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      const t = 1 - p.life / p.maxLife;
      this.posArr[i * 3] = p.x;
      this.posArr[i * 3 + 1] = p.y;
      this.posArr[i * 3 + 2] = p.z;
      this.colArr[i * 3] = p.r;
      this.colArr[i * 3 + 1] = p.g;
      this.colArr[i * 3 + 2] = p.b;
      this.sizeArr[i] = p.size0 + (p.size1 - p.size0) * t;
      const fadeIn = Math.min(1, t * 8);
      this.alphaArr[i] = p.alpha * fadeIn * (1 - t) * (1 - t * 0.3);
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  public setScale(s: number) {
    this.mat.uniforms.uScale.value = s;
  }
}

interface Tracer {
  active: boolean;
  sx: number; sy: number; sz: number;
  ex: number; ey: number; ez: number;
  t: number; dur: number;
  len: number;
  r: number; g: number; b: number;
  width: number;
}

interface DecalItem {
  mesh: THREE.Mesh;
}

interface Casing {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  life: number;
  floorY: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxR: number;
}

export class EffectsManager {
  private smoke: ParticlePool;
  private glow: ParticlePool;
  private tracers: Tracer[] = [];
  private tracerGeo: THREE.BufferGeometry;
  private tPos: Float32Array;
  private tCol: Float32Array;
  private tracerCursor = 0;
  private decals: DecalItem[] = [];
  private decalCursor = 0;
  private bloodDecals: DecalItem[] = [];
  private bloodCursor = 0;
  private scorchDecals: DecalItem[] = [];
  private scorchCursor = 0;
  private casings: Casing[] = [];
  private casingMesh: THREE.InstancedMesh;
  private casingCursor = 0;
  private rings: ShockRing[] = [];
  private fireTimer = 0;
  private smokeColTimer = 0.5;
  private dustSeeds: { x: number; y: number; z: number }[] = [];
  private dustTimer = 0;
  private intensityScale = 1;
  private _v1 = new THREE.Vector3();
  private _dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, sprites: SpriteTextures, quality: 'low' | 'medium' | 'high' | 'ultra') {
    this.intensityScale = quality === 'low' ? 0.5 : quality === 'medium' ? 0.8 : 1;
    this.smoke = new ParticlePool(scene, quality === 'low' ? 900 : 1700, sprites.smoke, false);
    this.glow = new ParticlePool(scene, quality === 'low' ? 500 : 1100, sprites.spark, true);

    const maxT = 80;
    for (let i = 0; i < maxT; i++) {
      this.tracers.push({ active: false, sx: 0, sy: 0, sz: 0, ex: 0, ey: 0, ez: 0, t: 0, dur: 0.1, len: 2.5, r: 1, g: 0.8, b: 0.4, width: 0.035 });
    }
    this.tracerGeo = new THREE.BufferGeometry();
    this.tPos = new Float32Array(maxT * 4 * 3);
    this.tCol = new Float32Array(maxT * 4 * 3);
    const indices: number[] = [];
    for (let i = 0; i < maxT; i++) {
      const b = i * 4;
      indices.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setIndex(indices);
    const tMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const tracerMesh = new THREE.Mesh(this.tracerGeo, tMat);
    tracerMesh.frustumCulled = false;
    tracerMesh.renderOrder = 15;
    scene.add(tracerMesh);

    const holeGeo = new THREE.PlaneGeometry(0.16, 0.16);
    const holeMat = new THREE.MeshBasicMaterial({ map: sprites.hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (let i = 0; i < 110; i++) {
      const m = new THREE.Mesh(holeGeo, holeMat);
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.decals.push({ mesh: m });
    }

    const bMat = new THREE.MeshBasicMaterial({ map: sprites.scorch, color: 0x6e0b08, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const bGeo = new THREE.PlaneGeometry(0.85, 0.85);
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(bGeo, bMat);
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      this.bloodDecals.push({ mesh: m });
    }

    const sGeo = new THREE.PlaneGeometry(1, 1);
    sGeo.rotateX(-Math.PI / 2);
    const sMat = new THREE.MeshBasicMaterial({ map: sprites.scorch, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2 });
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(sGeo, sMat);
      m.visible = false;
      m.renderOrder = 1;
      scene.add(m);
      this.scorchDecals.push({ mesh: m });
    }

    const cGeo = new THREE.CylinderGeometry(0.0048, 0.0048, 0.034, 6);
    const cMat = new THREE.MeshStandardMaterial({ color: 0xd8ad55, metalness: 0.85, roughness: 0.28 });
    this.casingMesh = new THREE.InstancedMesh(cGeo, cMat, 56);
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.frustumCulled = false;
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 56; i++) {
      this.casingMesh.setMatrixAt(i, zeroM);
      this.casings.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), rotVel: new THREE.Vector3(), life: 0, floorY: 0 });
    }
    scene.add(this.casingMesh);

    const rGeo = new THREE.RingGeometry(0.8, 1, 36);
    rGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(rGeo, mat);
      m.visible = false;
      scene.add(m);
      this.rings.push({ mesh: m, mat, life: 0, maxLife: 0.5, maxR: 12 });
    }

    for (let i = 0; i < 90; i++) {
      this.dustSeeds.push({ x: (Math.random() - 0.5) * 40, y: Math.random() * 12, z: (Math.random() - 0.5) * 40 });
    }
  }

  public addTracer(start: THREE.Vector3, end: THREE.Vector3, enemy = false) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    t.active = true;
    t.sx = start.x; t.sy = start.y; t.sz = start.z;
    t.ex = end.x; t.ey = end.y; t.ez = end.z;
    t.t = 0;
    const dist = start.distanceTo(end);
    t.dur = Math.max(0.025, dist / (enemy ? 280 : 420));
    t.len = enemy ? 5.5 : 4.2;
    if (enemy) { t.r = 1.4; t.g = 0.5; t.b = 0.18; } else { t.r = 1.5; t.g = 1.15; t.b = 0.5; }
    t.width = enemy ? 0.04 : 0.035;
  }

  public addBulletHole(point: THREE.Vector3, normal: THREE.Vector3) {
    const d = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decals.length;
    d.mesh.position.copy(point).addScaledVector(normal, 0.016);
    d.mesh.lookAt(this._v1.copy(point).add(normal));
    d.mesh.rotateZ(Math.random() * Math.PI * 2);
    d.mesh.visible = true;
  }

  public addBloodDecal(point: THREE.Vector3, normal: THREE.Vector3) {
    const d = this.bloodDecals[this.bloodCursor];
    this.bloodCursor = (this.bloodCursor + 1) % this.bloodDecals.length;
    d.mesh.position.copy(point).addScaledVector(normal, 0.02);
    d.mesh.lookAt(this._v1.copy(point).add(normal));
    d.mesh.rotateZ(Math.random() * Math.PI * 2);
    d.mesh.visible = true;
  }

  public addGroundScorch(x: number, z: number, size = 8) {
    const d = this.scorchDecals[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % this.scorchDecals.length;
    d.mesh.position.set(x, 0.026, z);
    d.mesh.rotation.set(0, Math.random() * Math.PI * 2, 0);
    d.mesh.scale.set(size, 1, size);
    d.mesh.visible = true;
  }

  public impact(point: THREE.Vector3, normal: THREE.Vector3, surface: SurfaceType) {
    const k = this.intensityScale;
    if (surface === 'flesh') {
      for (let i = 0; i < Math.ceil(10 * k); i++) {
        const rx = normal.x * 1.5 + (Math.random() - 0.5) * 3;
        const ry = Math.random() * 2.2;
        const rz = normal.z * 1.5 + (Math.random() - 0.5) * 3;
        this.smoke.spawn(point.x, point.y, point.z, rx, ry, rz, 0.28 + Math.random() * 0.25, 0.12, 0.48, 0.85, 0.42, 0.04, 0.03, 5, 3);
      }
      return;
    }
    if (surface === 'barrel' || surface === 'metal') {
      for (let i = 0; i < Math.ceil(12 * k); i++) {
        const sp = 3 + Math.random() * 7;
        this.glow.spawn(
          point.x, point.y, point.z,
          normal.x * sp + (Math.random() - 0.5) * 6,
          Math.abs(normal.y * sp) + 1 + Math.random() * 3,
          normal.z * sp + (Math.random() - 0.5) * 6,
          0.18 + Math.random() * 0.25, 0.09, 0.02, 1.0, 1.6, 1.0, 0.35, 12, 1.2
        );
      }
    }
    let r = 0.68, g = 0.64, b = 0.57;
    if (surface === 'sand') { r = 0.76; g = 0.65; b = 0.47; }
    else if (surface === 'wood') { r = 0.48; g = 0.36; b = 0.22; }
    else if (surface === 'metal') { r = 0.4; g = 0.4; b = 0.4; }

    const nCount = Math.ceil(6 * k);
    for (let i = 0; i < nCount; i++) {
      const sp = 1.2 + Math.random() * 2.5;
      this.smoke.spawn(
        point.x + normal.x * 0.04, point.y + normal.y * 0.04, point.z + normal.z * 0.04,
        normal.x * sp + (Math.random() - 0.5) * 1.8,
        normal.y * sp + Math.random() * 1.5,
        normal.z * sp + (Math.random() - 0.5) * 1.8,
        0.55 + Math.random() * 0.65, 0.16, 0.85 + Math.random() * 0.4, 0.55, r, g, b, -0.4, 3.5
      );
    }
    this.addBulletHole(point, normal);
  }

  public muzzleSmoke(pos: THREE.Vector3, dir: THREE.Vector3) {
    if (Math.random() > 0.7) return;
    this.smoke.spawn(
      pos.x, pos.y, pos.z,
      dir.x * (1.8 + Math.random()) + (Math.random() - 0.5) * 0.4,
      0.5 + Math.random() * 0.5,
      dir.z * (1.8 + Math.random()) + (Math.random() - 0.5) * 0.4,
      0.45 + Math.random() * 0.4, 0.06, 0.5, 0.22, 0.78, 0.76, 0.72, -0.3, 2.5
    );
  }

  public muzzleFlashWorld(pos: THREE.Vector3, big = false) {
    const s = big ? 1.8 : 1.0;
    this.glow.spawn(pos.x, pos.y, pos.z, 0, 0, 0, 0.055, 0.7 * s, 0.35 * s, 1.0, 2.2, 1.5, 0.55, 0, 0);
  }

  public explosion(pos: THREE.Vector3, radius = 7) {
    const k = this.intensityScale;
    for (let i = 0; i < Math.ceil(22 * k); i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI;
      const sp = 2 + Math.random() * 9;
      this.glow.spawn(
        pos.x + (Math.random() - 0.5) * 1.2, pos.y + Math.random() * 1.2, pos.z + (Math.random() - 0.5) * 1.2,
        Math.cos(a) * Math.cos(e) * sp, Math.abs(Math.sin(e)) * sp + 3, Math.sin(a) * sp,
        0.28 + Math.random() * 0.4, 2.4 * (radius / 7), 0.6, 1.0, 2.6, 1.25, 0.35, -2, 2.8
      );
    }
    for (let i = 0; i < Math.ceil(34 * k); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 5.5;
      const shade = 0.12 + Math.random() * 0.14;
      this.smoke.spawn(
        pos.x + (Math.random() - 0.5) * 2, pos.y + Math.random() * 1.5, pos.z + (Math.random() - 0.5) * 2,
        Math.cos(a) * sp, 2.5 + Math.random() * 6, Math.sin(a) * sp,
        3.2 + Math.random() * 3.5, 1.8, 7.5 + Math.random() * 4, 0.8, shade, shade * 0.92, shade * 0.85, -0.9, 1.6
      );
    }
    for (let i = 0; i < Math.ceil(48 * k); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 8 + Math.random() * 18;
      this.glow.spawn(
        pos.x, pos.y + 0.5, pos.z,
        Math.cos(a) * sp, 4 + Math.random() * 12, Math.sin(a) * sp,
        0.9 + Math.random() * 1.2, 0.22, 0.04, 1.0, 2.4, 0.9, 0.25, 16, 0.8
      );
    }
    for (let i = 0; i < Math.ceil(16 * k); i++) {
      const a = (i / 16) * Math.PI * 2;
      this.smoke.spawn(
        pos.x + Math.cos(a) * 1.5, 0.3, pos.z + Math.sin(a) * 1.5,
        Math.cos(a) * 11, 0.8, Math.sin(a) * 11,
        1.3 + Math.random(), 1.2, 4.5, 0.55, 0.65, 0.57, 0.45, -0.2, 2.8
      );
    }
    this.addGroundScorch(pos.x, pos.z, radius * 1.4);
    const ring = this.rings.find((r) => r.life <= 0) || this.rings[0];
    ring.life = ring.maxLife = 0.55;
    ring.maxR = radius * 2.2;
    ring.mesh.position.set(pos.x, Math.max(0.15, pos.y - 0.4), pos.z);
    ring.mesh.visible = true;
  }

  public spawnCasing(pos: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3, floorY = 0) {
    const c = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;
    c.active = true;
    c.pos.copy(pos);
    c.vel.copy(rightDir).multiplyScalar(2.0 + Math.random() * 1.6);
    c.vel.addScaledVector(upDir, 2.0 + Math.random() * 1.4);
    c.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.rotVel.set((Math.random() - 0.5) * 35, (Math.random() - 0.5) * 35, (Math.random() - 0.5) * 35);
    c.life = 2.4;
    c.floorY = floorY;
  }

  public weather: 'none' | 'snow' = 'none';
  private snowTimer = 0;

  // Molotov / incendiary burning ground patch (call every frame while active)
  public fireZone(pos: THREE.Vector3, radius: number) {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
      const heat = 1.2 + Math.random() * 0.9;
      this.glow.spawn(pos.x + Math.cos(a) * r, pos.y + 0.1, pos.z + Math.sin(a) * r, 0, 1.8 + Math.random() * 1.8, 0, 0.45 + Math.random() * 0.35, 1.1, 0.3, 0.95, 2.1 * heat, 0.8 * heat, 0.18, -1.2, 1.2);
    }
    if (Math.random() < 0.35) this.smoke.spawn(pos.x + (Math.random() - 0.5) * radius, pos.y + 0.6, pos.z + (Math.random() - 0.5) * radius, 0.3, 2.2, 0.2, 2.6, 0.7, 3.2, 0.4, 0.14, 0.13, 0.12, -0.2, 0.3);
  }

  public flashBang(pos: THREE.Vector3) {
    this.glow.spawn(pos.x, pos.y + 0.3, pos.z, 0, 0, 0, 0.35, 5.5, 8, 1, 2.6, 2.6, 2.4, 0, 0);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, s = 5 + Math.random() * 9;
      this.glow.spawn(pos.x, pos.y + 0.3, pos.z, Math.cos(a) * s, 1 + Math.random() * 4, Math.sin(a) * s, 0.35 + Math.random() * 0.3, 0.3, 0.05, 1, 2.4, 2.4, 2.2, 6, 1.5);
    }
  }

  public update(dt: number, time: number, camPos: THREE.Vector3, fires: { pos: THREE.Vector3; scale: number; phase: number; lampOnly?: boolean }[], smokeColumns: THREE.Vector3[]) {
    if (this.weather === 'snow') {
      this.snowTimer -= dt;
      if (this.snowTimer <= 0) {
        this.snowTimer = 0.03;
        for (let i = 0; i < 2; i++) {
          const x = camPos.x + (Math.random() - 0.5) * 46, z = camPos.z + (Math.random() - 0.5) * 46;
          const y = camPos.y + 4 + Math.random() * 10;
          const vy = -(1.6 + Math.random() * 1.6);
          this.glow.spawn(x, y, z, (Math.random() - 0.3) * 1.2, vy, (Math.random() - 0.5) * 0.8, Math.min(7, (y + 0.4) / -vy), 0.085 + Math.random() * 0.06, 0.07, 0.7, 1.1, 1.2, 1.35, 0, 0);
        }
      }
    }
    this.smoke.update(dt);
    this.glow.update(dt);

    this.tPos.fill(0);
    this.tCol.fill(0);
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.t += dt;
      if (tr.t >= tr.dur) { tr.active = false; continue; }
      const u = tr.t / tr.dur;
      const distTotal = Math.sqrt((tr.ex - tr.sx) ** 2 + (tr.ey - tr.sy) ** 2 + (tr.ez - tr.sz) ** 2);
      const headD = u * distTotal;
      const tailD = Math.max(0, headD - tr.len);
      const inv = distTotal > 0.001 ? 1 / distTotal : 0;
      const dx = (tr.ex - tr.sx) * inv, dy = (tr.ey - tr.sy) * inv, dz = (tr.ez - tr.sz) * inv;
      const hx = tr.sx + dx * headD, hy = tr.sy + dy * headD, hz = tr.sz + dz * headD;
      const tx = tr.sx + dx * tailD, ty = tr.sy + dy * tailD, tz = tr.sz + dz * tailD;
      const mx = (hx + tx) * 0.5 - camPos.x, my = (hy + ty) * 0.5 - camPos.y, mz = (hz + tz) * 0.5 - camPos.z;
      let sx = dy * mz - dz * my, sy = dz * mx - dx * mz, sz = dx * my - dy * mx;
      const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
      const w = tr.width / sl;
      sx *= w; sy *= w; sz *= w;
      const b = i * 12;
      this.tPos[b] = tx - sx; this.tPos[b + 1] = ty - sy; this.tPos[b + 2] = tz - sz;
      this.tPos[b + 3] = tx + sx; this.tPos[b + 4] = ty + sy; this.tPos[b + 5] = tz + sz;
      this.tPos[b + 6] = hx - sx; this.tPos[b + 7] = hy - sy; this.tPos[b + 8] = hz - sz;
      this.tPos[b + 9] = hx + sx; this.tPos[b + 10] = hy + sy; this.tPos[b + 11] = hz + sz;
      this.tCol[b] = tr.r * 0.15; this.tCol[b + 1] = tr.g * 0.15; this.tCol[b + 2] = tr.b * 0.15;
      this.tCol[b + 3] = tr.r * 0.15; this.tCol[b + 4] = tr.g * 0.15; this.tCol[b + 5] = tr.b * 0.15;
      this.tCol[b + 6] = tr.r; this.tCol[b + 7] = tr.g; this.tCol[b + 8] = tr.b;
      this.tCol[b + 9] = tr.r; this.tCol[b + 10] = tr.g; this.tCol[b + 11] = tr.b;
    }
    (this.tracerGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.tracerGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    const dummy = this._dummy;
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        dummy.position.set(0, -100, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.001);
        dummy.updateMatrix();
        this.casingMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      c.vel.y -= 14 * dt;
      c.pos.addScaledVector(c.vel, dt);
      if (c.pos.y < c.floorY + 0.01) {
        c.pos.y = c.floorY + 0.01;
        if (Math.abs(c.vel.y) > 1.2) c.vel.y = -c.vel.y * 0.38;
        else c.vel.y = 0;
        c.vel.x *= 0.6; c.vel.z *= 0.6;
        c.rotVel.multiplyScalar(0.5);
      }
      c.rot.x += c.rotVel.x * dt;
      c.rot.y += c.rotVel.y * dt;
      c.rot.z += c.rotVel.z * dt;
      dummy.position.copy(c.pos);
      dummy.rotation.copy(c.rot);
      dummy.scale.setScalar(c.life < 0.3 ? c.life / 0.3 : 1);
      dummy.updateMatrix();
      this.casingMesh.setMatrixAt(i, dummy.matrix);
    }
    this.casingMesh.instanceMatrix.needsUpdate = true;

    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) { r.mesh.visible = false; continue; }
      const t = 1 - r.life / r.maxLife;
      const s = 1 + (r.maxR - 1) * (1 - Math.pow(1 - t, 3));
      r.mesh.scale.set(s, 1, s);
      r.mat.opacity = 0.55 * (1 - t) * (1 - t);
    }

    this.fireTimer -= dt;
    const emitFire = this.fireTimer <= 0;
    if (emitFire) this.fireTimer = 0.035;
    for (const f of fires) {
      if (f.lampOnly) continue;
      const d2 = (f.pos.x - camPos.x) ** 2 + (f.pos.z - camPos.z) ** 2;
      if (d2 > 6400) continue;
      if (emitFire) {
        for (let i = 0; i < 2; i++) {
          const ox = (Math.random() - 0.5) * 0.38, oz = (Math.random() - 0.5) * 0.38;
          const heat = 1.2 + Math.random() * 0.8;
          this.glow.spawn(f.pos.x + ox, f.pos.y - 0.25, f.pos.z + oz, ox * 1.2, (1.8 + Math.random() * 1.6) * f.scale, oz * 1.2, 0.4 + Math.random() * 0.3, 0.95 * f.scale, 0.25, 0.95, 2.0 * heat, 0.85 * heat, 0.2, -1.5, 1.5);
        }
        if (Math.random() < 0.55) {
          this.smoke.spawn(f.pos.x, f.pos.y + 0.9, f.pos.z, 0.6 + (Math.random() - 0.5) * 0.5, 2.1 + Math.random(), (Math.random() - 0.5) * 0.5, 4.5 + Math.random() * 2.5, 0.8, 4.2, 0.46, 0.16, 0.15, 0.14, -0.2, 0.3);
        }
        if (Math.random() < 0.4) {
          this.glow.spawn(f.pos.x, f.pos.y + 0.4, f.pos.z, (Math.random() - 0.5) * 2.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 2.5, 2.0 + Math.random() * 1.0, 0.09, 0.02, 0.9, 2.4, 1.0, 0.2, -0.5, 0.8);
        }
      }
    }

    this.smokeColTimer -= dt;
    if (this.smokeColTimer <= 0) {
      this.smokeColTimer = 0.32;
      for (let i = 0; i < smokeColumns.length; i++) {
        const col = smokeColumns[i];
        const shade = 0.12 + Math.random() * 0.05;
        this.smoke.spawn(
          col.x + (Math.random() - 0.5) * 14, col.y * 0.4 + Math.random() * 10, col.z + (Math.random() - 0.5) * 14,
          3.5 + Math.random() * 2, 5.5 + Math.random() * 4, 1.4,
          18 + Math.random() * 8, 16, 48, 0.66, shade, shade * 0.92, shade * 0.86, -0.3, 0.04
        );
      }
      void time;
    }

    this.dustTimer -= dt;
    if (this.dustTimer <= 0) {
      this.dustTimer = 0.09;
      const s = this.dustSeeds[Math.floor(Math.random() * this.dustSeeds.length)];
      s.x = camPos.x + (Math.random() - 0.5) * 36;
      s.y = 0.4 + Math.random() * 10;
      s.z = camPos.z + (Math.random() - 0.5) * 36;
      this.glow.spawn(s.x, s.y, s.z, 0.4 + Math.random() * 0.3, (Math.random() - 0.5) * 0.2, 0.2, 4.5, 0.035, 0.025, 0.32, 1.2, 0.95, 0.6, 0, 0);
    }
  }

  public clearTransient() {
    for (const d of this.decals) d.mesh.visible = false;
    for (const d of this.bloodDecals) d.mesh.visible = false;
    for (const d of this.scorchDecals) d.mesh.visible = false;
    for (const t of this.tracers) t.active = false;
  }

  public setPointScale(s: number) {
    this.smoke.setScale(s);
    this.glow.setScale(s);
  }
}
