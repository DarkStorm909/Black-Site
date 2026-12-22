import * as THREE from 'three';
import { TextureSet, boxGeo } from './textures';
import { WorldData, raycastWorld, hasLineOfSight, getGroundHeightAt, resolvePlayerCollision } from './world';
import { Enemy } from './enemies';
import { sound } from './audio';
export type { GadgetId } from './config';
import type { GadgetId } from './config';

export interface ActiveGadget {
  id: number;
  kind: GadgetId;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  timer: number;
  mesh: THREE.Group;
  bounceCd: number;
  stuck: boolean;
  facing?: THREE.Vector3;
}

export interface SmokeCloud {
  pos: THREE.Vector3;
  life: number;
  maxLife: number;
  radius: number;
  mesh: THREE.Sprite[];
}

export interface ClaymoreMine {
  pos: THREE.Vector3;
  facing: THREE.Vector3;
  mesh: THREE.Group;
  armedAt: number;
}

export interface GadgetCallbacks {
  onExplosion: (pos: THREE.Vector3, radius: number, damage: number, fromPlayer: boolean) => void;
  onFlash: (radius: number) => void;
  onSmoke: (pos: THREE.Vector3) => void;
  onStim: () => void;
  onUav: () => void;
  onPickupText: (text: string) => void;
}

const smokeTexCache: { value: THREE.CanvasTexture | null } = { value: null };
function getSmokeSpriteTex(): THREE.CanvasTexture {
  if (smokeTexCache.value) return smokeTexCache.value;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 32;
    const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    const rad = 22 + Math.random() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(220,225,230,0.34)');
    g.addColorStop(0.55, 'rgba(185,195,205,0.18)');
    g.addColorStop(1, 'rgba(160,170,180,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  smokeTexCache.value = new THREE.CanvasTexture(c);
  return smokeTexCache.value;
}

export class GadgetManager {
  private scene: THREE.Scene;
  private tex: TextureSet;
  private cb: GadgetCallbacks;
  private nextId = 1;

  public thrown: ActiveGadget[] = [];
  public smokes: SmokeCloud[] = [];
  public claymores: ClaymoreMine[] = [];

  constructor(scene: THREE.Scene, tex: TextureSet, cb: GadgetCallbacks) {
    this.scene = scene;
    this.tex = tex;
    this.cb = cb;
  }

  private makeGadgetMesh(kind: GadgetId): THREE.Group {
    const g = new THREE.Group();
    if (kind === 'frag') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), this.tex.metalOlive);
      g.add(body);
      const lever = new THREE.Mesh(boxGeo(0.015, 0.018, 0.075, 1), this.tex.darkMetal);
      lever.position.set(0, 0.065, 0); g.add(lever);
      const pin = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 10), this.tex.chrome);
      pin.position.set(0.03, 0.06, 0); g.add(pin);
    } else if (kind === 'semtex') {
      const block = new THREE.Mesh(boxGeo(0.09, 0.055, 0.14, 1), new THREE.MeshStandardMaterial({ color: 0xb82820, roughness: 0.65 }));
      g.add(block);
      const stripe = new THREE.Mesh(boxGeo(0.092, 0.012, 0.14, 1), this.tex.trimConcrete);
      stripe.position.y = 0.015; g.add(stripe);
    } else if (kind === 'flashbang') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.11, 12), this.tex.carSilver);
      g.add(can);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.02, 12), this.tex.darkMetal);
      cap.position.y = 0.06; g.add(cap);
    } else if (kind === 'smoke') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.14, 12), this.tex.crateOlive);
      g.add(can);
      for (const y of [-0.03, 0.02]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.016, 12), this.tex.trimConcrete);
        band.position.y = y; g.add(band);
      }
    } else if (kind === 'claymore') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.055, 0.16), this.tex.metalOlive);
      g.add(body);
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.04, 0.02), this.tex.darkMetal);
      face.position.z = 0.085; g.add(face);
      for (const sx of [-0.07, 0.07]) {
        const legs = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.02), this.tex.darkMetal);
        legs.position.set(sx, -0.06, 0); g.add(legs);
      }
    }
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    return g;
  }

  public throwGadget(kind: GadgetId, origin: THREE.Vector3, dir: THREE.Vector3, playerVel: THREE.Vector3, playerYaw: number) {
    if (kind === 'stim') { this.cb.onStim(); return; }
    if (kind === 'uav') { this.cb.onUav(); return; }
    if (kind === 'claymore') {
      const pos = origin.clone().addScaledVector(dir, 1.4);
      const mesh = this.makeGadgetMesh(kind);
      mesh.position.set(pos.x, pos.y + 0.06, pos.z);
      mesh.rotation.y = playerYaw;
      this.scene.add(mesh);
      this.claymores.push({ pos: pos.clone(), facing: dir.clone().setY(0).normalize(), mesh, armedAt: performance.now() / 1000 + 0.8 });
      sound.pickup('armor');
      this.cb.onPickupText('CLAYMORE ARMED');
      return;
    }

    const mesh = this.makeGadgetMesh(kind);
    this.scene.add(mesh);
    const speed = kind === 'semtex' || kind === 'smoke' ? 14 : 17;
    const vel = dir.clone().multiplyScalar(speed);
    vel.y += kind === 'smoke' ? 3.2 : 4.4;
    vel.addScaledVector(playerVel, 0.45);
    const pos = origin.clone().addScaledVector(dir, 0.55);
    pos.y -= 0.12;
    mesh.position.copy(pos);
    this.thrown.push({
      id: this.nextId++,
      kind,
      pos,
      vel,
      timer: kind === 'semtex' ? 1.6 : kind === 'flashbang' ? 1.35 : kind === 'smoke' ? 1.1 : 2.05,
      mesh,
      bounceCd: 0,
      stuck: false,
    });
    sound.grenadeThrow();
  }

  public clear() {
    for (const g of this.thrown) this.scene.remove(g.mesh);
    for (const c of this.claymores) this.scene.remove(c.mesh);
    for (const s of this.smokes) s.mesh.forEach((m) => this.scene.remove(m));
    this.thrown = [];
    this.claymores = [];
    this.smokes = [];
  }

  public update(dt: number, world: WorldData, enemies: Enemy[], playerPos: THREE.Vector3, camPos: THREE.Vector3, isSmokeBlind: boolean) {
    // Thrown gadgets physics
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      g.timer -= dt;
      g.bounceCd -= dt;
      if (g.timer <= 0) {
        this.scene.remove(g.mesh);
        this.thrown.splice(i, 1);
        if (g.kind === 'frag') this.cb.onExplosion(g.pos.clone(), 8.5, 300, true);
        else if (g.kind === 'semtex') this.cb.onExplosion(g.pos.clone(), 10.0, 380, true);
        else if (g.kind === 'flashbang') {
          sound.explosion(0, 0);
          this.cb.onFlash(14);
          const d = g.pos.distanceTo(camPos);
          if (d < 16 && hasLineOfSight(world.colliders, g.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), camPos)) {
            // Brief whiteout handled by engine via onPickupText + flash
            this.cb.onPickupText('FLASHBANG DETONATED');
          }
        } else if (g.kind === 'smoke') {
          this.cb.onSmoke(g.pos.clone());
          sound.pickup('armor');
        }
        continue;
      }

      if (!g.stuck) {
        const prev = g.pos.clone();
        g.vel.y -= 16.5 * dt;
        const step = g.vel.clone().multiplyScalar(dt);
        const len = step.length();
        if (len > 1e-5) {
          const dir = step.clone().multiplyScalar(1 / len);
          const hit = raycastWorld(world.colliders, prev, dir, len + 0.08);
          if (hit) {
            g.pos.copy(hit.point).addScaledVector(hit.normal, 0.08);
            const vn = g.vel.dot(hit.normal);
            if (vn < 0) {
              g.vel.addScaledVector(hit.normal, -1.42 * vn);
              g.vel.multiplyScalar(0.65);
              if (g.kind === 'semtex') { g.stuck = true; g.vel.set(0, 0, 0); }
              if (Math.abs(vn) > 1.8 && g.bounceCd <= 0) {
                g.bounceCd = 0.12;
                sound.bounce(g.pos.distanceTo(playerPos), Math.atan2(g.pos.x - playerPos.x, g.pos.z - playerPos.z));
              }
            }
          } else {
            g.pos.add(step);
          }
        }
        const floor = g.pos.clone();
        floor.y = -5;
        // Ground clamp using world
        const gy = getGroundHeightAt(world, g.pos.x, g.pos.z, g.pos.y, 0.1, 0.5) + 0.07;
        if (g.pos.y < gy) {
          g.pos.y = gy;
          if (g.vel.y < -1.5) {
            g.vel.y = -g.vel.y * 0.4;
            g.vel.x *= 0.72; g.vel.z *= 0.72;
            if (g.bounceCd <= 0) { g.bounceCd = 0.12; sound.bounce(g.pos.distanceTo(playerPos), Math.atan2(g.pos.x - playerPos.x, g.pos.z - playerPos.z)); }
          } else { g.vel.y = 0; g.vel.x *= 0.88; g.vel.z *= 0.88; }
        }
        void floor;
        g.mesh.position.copy(g.pos);
        g.mesh.rotation.x += dt * g.vel.length() * 2;
      }
    }

    // Claymore proximity triggers
    const now = performance.now() / 1000;
    for (let i = this.claymores.length - 1; i >= 0; i--) {
      const m = this.claymores[i];
      if (now < m.armedAt) continue;
      let triggered = false;
      for (const e of enemies) {
        if (!e.alive) continue;
        const dx = e.pos.x - m.pos.x, dz = e.pos.z - m.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.6) {
          const dot = (dx / Math.max(0.01, d)) * m.facing.x + (dz / Math.max(0.01, d)) * m.facing.z;
          if (dot > 0.25) { triggered = true; break; }
        }
      }
      if (triggered) {
        this.scene.remove(m.mesh);
        this.claymores.splice(i, 1);
        const conePos = m.pos.clone().addScaledVector(m.facing, 3.2);
        this.cb.onExplosion(conePos, 8.5, 400, true);
        this.cb.onPickupText('CLAYMORE TRIGGERED');
      }
    }

    // Smoke volumes (also block enemy LOS!)
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.forEach((m) => this.scene.remove(m));
        this.smokes.splice(i, 1);
        continue;
      }
      const t = s.life / s.maxLife;
      s.mesh.forEach((m, idx) => {
        m.material.opacity = Math.min(0.72, t * 1.4) * (0.7 + Math.sin(performance.now() * 0.001 + idx) * 0.15);
        m.scale.setScalar(s.radius * (1.1 + (1 - t) * 0.35) * (0.85 + (idx % 3) * 0.12));
      });
    }
    void isSmokeBlind;
  }

  public spawnSmoke(pos: THREE.Vector3, radius = 5.5, duration = 12) {
    const tex = getSmokeSpriteTex();
    const sprites: THREE.Sprite[] = [];
    for (let i = 0; i < 7; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.6, depthWrite: false, color: 0xcfd6dc });
      const sp = new THREE.Sprite(mat);
      const a = (i / 7) * Math.PI * 2;
      sp.position.set(pos.x + Math.cos(a) * (i === 0 ? 0 : radius * 0.32), pos.y + 0.7 + (i % 3) * 0.65, pos.z + Math.sin(a) * (i === 0 ? 0 : radius * 0.32));
      sp.scale.setScalar(radius);
      this.scene.add(sp);
      sprites.push(sp);
    }
    this.smokes.push({ pos: pos.clone(), life: duration, maxLife: duration, radius, mesh: sprites });
  }

  public isPositionInSmoke(p: THREE.Vector3): boolean {
    return this.smokes.some((s) => s.pos.distanceTo(p) < s.radius * 0.85);
  }
}

// Friendly AI Operator for Team Deathmatch
export class FriendlyOperator {
  public root = new THREE.Group();
  public pos: THREE.Vector3;
  public yaw = 0;
  public alive = true;
  public respawnAt = 0;
  private legL: THREE.Group;
  private legR: THREE.Group;
  private weaponPivot: THREE.Group;
  private fireCd = 1.2;
  private walkPhase = 0;
  private moveTarget = new THREE.Vector3();
  private strafeDir = 1;
  private strafeTimer = 2;
  private muzzle: THREE.Object3D;
  public name: string;

  constructor(id: number, spawn: THREE.Vector3, tex: TextureSet, scene: THREE.Scene) {
    this.pos = spawn.clone();
    this.name = ['GHOST-2', 'VIPER-3', 'NOMAD-4'][id % 3];
    const G = (w: number, h: number, d: number) => boxGeo(w, h, d, 1);
    const camo = tex.camoUrban;
    const vest = tex.corduraOlive;
    // Torso & vest
    const torso = new THREE.Mesh(G(0.42, 0.54, 0.26), camo);
    torso.position.y = 1.23; torso.castShadow = true; this.root.add(torso);
    const vestM = new THREE.Mesh(G(0.45, 0.4, 0.31), vest);
    vestM.position.y = 1.24; this.root.add(vestM);
    // Legs
    this.legL = new THREE.Group(); this.legL.position.set(-0.11, 0.92, 0); this.root.add(this.legL);
    const l1 = new THREE.Mesh(G(0.15, 0.88, 0.16), camo); l1.position.y = -0.44; this.legL.add(l1);
    const lb1 = new THREE.Mesh(G(0.14, 0.13, 0.26), tex.leatherBoot); lb1.position.set(0, -0.87, 0.04); this.legL.add(lb1);
    this.legR = new THREE.Group(); this.legR.position.set(0.11, 0.92, 0); this.root.add(this.legR);
    const l2 = new THREE.Mesh(G(0.15, 0.88, 0.16), camo); l2.position.y = -0.44; this.legR.add(l2);
    const lb2 = new THREE.Mesh(G(0.14, 0.13, 0.26), tex.leatherBoot); lb2.position.set(0, -0.87, 0.04); this.legR.add(lb2);
    // Head + FAST helmet + blue ally band
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), tex.skin); head.position.y = 1.68; this.root.add(head);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.138, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), tex.kevlarHelmet); helm.position.y = 1.73; this.root.add(helm);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.02), new THREE.MeshBasicMaterial({ color: 0x38bdf8 })); band.position.set(0, 1.75, 0.13); this.root.add(band);
    // Arms + rifle (+Z forward)
    this.weaponPivot = new THREE.Group(); this.weaponPivot.position.set(0.11, 1.38, 0.2); this.root.add(this.weaponPivot);
    const rifle = new THREE.Mesh(G(0.06, 0.09, 0.78), tex.gunMetal); rifle.position.set(0, 0, 0.2); this.weaponPivot.add(rifle);
    const mag = new THREE.Mesh(G(0.04, 0.18, 0.07), tex.gunPolymer); mag.position.set(0, -0.11, 0.18); this.weaponPivot.add(mag);
    const optic = new THREE.Mesh(G(0.05, 0.05, 0.14), tex.darkMetal); optic.position.set(0, 0.07, 0.12); this.weaponPivot.add(optic);
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0, 0.62); this.weaponPivot.add(this.muzzle);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(G(0.11, 0.11, 0.42), camo); arm.position.set(sx * 0.19, 0.02, 0.09); arm.rotation.y = -sx * 0.35; this.weaponPivot.add(arm);
    }
    this.root.position.copy(this.pos);
    scene.add(this.root);
  }

  public dispose(scene: THREE.Scene) { scene.remove(this.root); }

  public update(dt: number, world: WorldData, enemies: Enemy[], playerPos: THREE.Vector3, onFire: (from: THREE.Vector3, to: THREE.Vector3) => void) {
    if (!this.alive) {
      this.root.rotation.x = Math.min(1.5, this.root.rotation.x + dt * 3.2);
      return;
    }
    this.root.rotation.x = 0;
    this.fireCd -= dt;
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) { this.strafeTimer = 1.8 + Math.random() * 2.2; this.strafeDir = Math.random() < 0.5 ? -1 : 1; }

    // Pick closest alive enemy with LOS
    let best: Enemy | null = null;
    let bestD = 60;
    const eye = new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z);
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(this.pos);
      if (d < bestD && hasLineOfSight(world.colliders, eye, e.getChestWorld(new THREE.Vector3()))) { bestD = d; best = e; }
    }

    let target = this.moveTarget;
    if (best) {
      const dx = best.pos.x - this.pos.x, dz = best.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      target = new THREE.Vector3(this.pos.x + (-dz / d) * this.strafeDir * 3 + (dx / d) * (d > 18 ? 3 : -2), 0, this.pos.z + (dx / d) * this.strafeDir * 3 + (dz / d) * (d > 18 ? 3 : -2));
      this.yaw = Math.atan2(dx, dz);
      if (this.fireCd <= 0) {
        this.fireCd = 0.55 + Math.random() * 0.75;
        const muzzleW = new THREE.Vector3();
        this.muzzle.getWorldPosition(muzzleW);
        const aim = best.getChestWorld(new THREE.Vector3()).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6));
        onFire(muzzleW, aim);
      }
    } else {
      // Follow player at a tactical offset
      const dx = playerPos.x - this.pos.x, dz = playerPos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      target = new THREE.Vector3(playerPos.x + (dx / d) * -5 + (dz / d) * this.strafeDir * 4, 0, playerPos.z + (dz / d) * -5 - (dx / d) * this.strafeDir * 4);
      this.yaw = Math.atan2(dx, dz);
    }

    const mdx = target.x - this.pos.x, mdz = target.z - this.pos.z;
    const md = Math.hypot(mdx, mdz);
    if (md > 1.6) {
      const step = Math.min(md, 3.2 * dt);
      this.pos.x += (mdx / md) * step;
      this.pos.z += (mdz / md) * step;
      resolvePlayerCollision(world, this.pos, 0.36, 1.7);
      this.walkPhase += dt * 7.5;
      this.legL.rotation.x = -Math.sin(this.walkPhase) * 0.5;
      this.legR.rotation.x = Math.sin(this.walkPhase) * 0.5;
    } else {
      this.legL.rotation.x *= 0.8;
      this.legR.rotation.x *= 0.8;
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
}
