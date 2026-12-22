import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  DEFAULT_SETTINGS, DIFFICULTIES, DifficultyId, GameModeId, GamePhase, GameSettings,
  GADGETS, GadgetId, getLevelInfo, HudSnapshot, KillFeedItem, MapId, MedalItem,
  ObjectiveInfo, UPGRADES, UpgradeId, WEAPONS, WeaponId,
} from './config';
import { TextureSet, createSpriteTextures, boxGeo, applyOperatorSkin, applyWeaponSkin } from './textures';
import { buildWeaponModel, WeaponModel, applyWeaponTextureRefs } from './weapons';
import { buildMapWorld, raycastWorld, resolvePlayerCollision, getGroundHeightAt, hasLineOfSight, isCircleBlocked } from './maps';
import { WorldData } from './world';
import { EffectsManager } from './effects';
import { Enemy, EnemyContext, EnemyKind } from './enemies';
import { GadgetManager, FriendlyOperator } from './gadgets';
import { sound } from './audio';

export interface EngineCallbacks {
  onHud: (h: HudSnapshot) => void;
  onPhase: (p: GamePhase) => void;
}

interface FlashLightSlot { light: THREE.PointLight; time: number; maxTime: number }
interface Pickup { kind: 'ammo' | 'armor' | 'health'; pos: THREE.Vector3; mesh: THREE.Group; life: number; phase: number }
interface SupplyPoint { pos: THREE.Vector3; mesh: THREE.Group; glowMat: THREE.MeshStandardMaterial; cooldown: number }
interface PendingBomb { pos: THREE.Vector3; impactTime: number; whistled: boolean; ring: THREE.Mesh | null }

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 },
    uFlash: { value: 0 }, uVignette: { value: 0.3 }, uColorGrade: { value: 1.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uHurt, uFlash, uVignette, uColorGrade;
    varying vec2 vUv;
    float rand(vec2 co){ return fract(sin(dot(co.xy,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv=vUv; vec2 center=uv-0.5; float r2=dot(center,center);
      float ca=(0.0012+uHurt*0.006)*r2*4.0;
      vec3 col;
      col.r=texture2D(tDiffuse,uv+center*ca).r;
      col.g=texture2D(tDiffuse,uv).g;
      col.b=texture2D(tDiffuse,uv-center*ca).b;
      float lum=dot(col,vec3(0.2126,0.7152,0.0722));
      col=mix(vec3(lum),col,0.9);
      col*=mix(vec3(1.0),vec3(1.03,1.0,0.96),uColorGrade);
      float vig=smoothstep(0.85,0.18,r2*2.2);
      col*=mix(1.0-uVignette,1.0,vig);
      float hurtEdge=smoothstep(0.35,1.1,sqrt(r2)*2.0);
      col=mix(col,vec3(0.62,0.03,0.02),hurtEdge*uHurt*0.85);
      col=mix(col,col*vec3(1.15,0.82,0.8),uHurt*0.4);
      col=mix(col,vec3(1.0,0.95,0.85),clamp(uFlash,0.0,1.0));
      col+=(rand(uv*900.0+uTime*13.7)-0.5)*0.022;
      gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
    }
  `,
};

const SETTINGS_KEY = 'blacksite_settings_v2';
const HIGHSCORE_KEY = 'blacksite_highscore_v1';
const BESTLEVEL_KEY = 'blacksite_bestlevel_v1';

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('blacksite_settings_v1');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(s: GameSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export function getSavedSettings(): GameSettings { return loadSavedSettings(); }
function autoTouch(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  return !!(coarse || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) < 900));
}

export class GameEngine {
  private container: HTMLElement;
  private cb: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private wScene: THREE.Scene;
  private wCamera: THREE.PerspectiveCamera;
  private composer!: EffectComposer;
  private worldPass!: RenderPass;
  private weaponPass!: RenderPass;
  private bloomPass!: UnrealBloomPass;
  private gradePass!: ShaderPass;
  private world!: WorldData;
  private effects!: EffectsManager;
  private gadgets!: GadgetManager;
  private texRef!: TextureSet;
  private viewRoot!: THREE.Group;
  private viewSprite!: THREE.Sprite;
  private viewFlashLight!: THREE.PointLight;

  public settings: GameSettings;
  public phase: GamePhase = 'loading';
  public difficulty: DifficultyId = 'regular';
  public isTouch = false;

  // Dynamic world objects
  private weaponModels: WeaponModel[] = [];
  private flashLights: FlashLightSlot[] = [];
  private flashCursor = 0;
  private laserLine!: THREE.Mesh;
  private laserDot!: THREE.Mesh;
  private pickups: Pickup[] = [];
  private supplyPoints: SupplyPoint[] = [];
  private pendingBombs: PendingBomb[] = [];
  private bombRingsPool: THREE.Mesh[] = [];
  private objectiveRings: THREE.Mesh[] = [];
  private friendlies: FriendlyOperator[] = [];

  // Player physics
  private pos = new THREE.Vector3(0, 0, 26);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private onGround = true;
  private crouchToggled = false;
  private isCrouching = false;
  private isSprinting = false;
  private eyeHeight = 1.62;
  private bobPhase = 0;
  private stepAcc = 0;
  private landDip = 0;
  private shakeTrauma = 0;
  private maxHealth = 100;
  private health = 100;
  private maxArmor = 50;
  private armor = 50;
  private lastHurtAt = -100;
  private hurtFlash = 0;
  private flashScreen = 0;
  private heartbeatTimer = 0;
  private playerMoveSpeed = 0;
  private sprintVisual = 0;
  private flashbangBlind = 0;

  // Weapons
  private weaponIndex = 0;
  private lastWeaponIndex = 0;
  private mag = WEAPONS.map((w) => w.magSize);
  private reserve = WEAPONS.map((w) => w.maxReserve);
  private reloading = false;
  private reloadTimer = 0;
  private reloadDuration = 2;
  private reloadStage = 0;
  private fireCooldown = 0;
  private dryFireCd = 0;
  private switchTimer = 0;
  private meleeTimer = 0;
  private meleeHitDone = true;
  private throwAnim = 0;
  private adsAmount = 0;
  private adsTarget = false;
  private fireHeld = false;
  private touchFireHeld = false;
  private semiTriggerReady = true;
  private kickZ = 0;
  private kickPitch = 0;
  private recoilPool = 0;
  private lastShotAt = -10;
  private swayX = 0;
  private swayY = 0;
  private gunPos = new THREE.Vector3();
  private viewFlashTime = 0;
  private laserOn = true;
  private gadgetCounts: Record<string, number> = {};

  // Progression & stats
  private score = 0;
  private credits = 0;
  private highScore = 0;
  private bestLevel = 0;
  private newRecord = false;
  private kills = 0;
  private headshots = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private level = 1;
  private levelKills = 0;
  private spawnedCount = 0;
  private spawnTimer = 0;
  private levelIntroTimer = 0;
  private streakCount = 0;
  private airstrikeCharge = 0;
  private airstrikeActive = false;
  private airstrikeTimer = 0;
  private uavTimer = 0;
  private stimTimer = 0;
  private multiKillCount = 0;
  private multiKillTimer = 0;
  private timeElapsed = 0;
  private levelStartScore = 0;
  private levelStartKills = 0;
  private levelStartHeads = 0;
  private matchWon = false;
  private friendlyKills = 0;
  private enemyTeamScore = 0;
  private dominationScore = 0;
  private zoneOwners: ('neutral' | 'friendly' | 'enemy')[] = ['neutral', 'neutral', 'neutral'];
  private zoneContested = [false, false, false];

  // Upgrades / Perks
  private upgradeRanks: Record<UpgradeId, number> = { damage: 0, mags: 0, reload: 0, armor: 0, speed: 0, grenades: 0, recon: 0, vitality: 0 };

  // Enemies & HUD
  private enemies: Enemy[] = [];
  private nextEnemyId = 1;
  private medals: MedalItem[] = [];
  private killFeed: KillFeedItem[] = [];
  private pickupsFeed: { id: number; text: string }[] = [];
  private nextFeedId = 1;
  private banner: { id: number; title: string; sub: string } | null = null;
  private bannerId = 1;
  private hitmarkerId = 0;
  private hitmarkerType: 'body' | 'head' | 'kill' | 'armor' = 'body';
  private hitmarkerTime = -10;
  private hurtDirs: { id: number; angle: number; t: number }[] = [];
  private radarCanvas: HTMLCanvasElement | null = null;
  private compassCanvas: HTMLCanvasElement | null = null;
  private radarBuildings: { x: number; z: number; w: number; d: number }[] = [];

  // Controls / loop
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hasMousePos = false;
  private rafId = 0;
  private lastTime = 0;
  private clockTime = 0;
  private hudTimer = 0;
  private fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private disposed = false;
  private suppressPointerPause = false;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.cb = callbacks;
    this.settings = loadSavedSettings();
    this.isTouch = this.settings.touchMode === 'on' || (this.settings.touchMode === 'auto' && autoTouch());
    try { this.highScore = parseInt(localStorage.getItem(HIGHSCORE_KEY) || '0', 10) || 0; } catch { /* ignore */ }
    try { this.bestLevel = parseInt(localStorage.getItem(BESTLEVEL_KEY) || '0', 10) || 0; } catch { /* ignore */ }

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.getPixelRatio());
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, this.aspect(), 0.08, 1200);
    this.camera.rotation.order = 'YXZ';
    this.wScene = new THREE.Scene();
    this.wCamera = new THREE.PerspectiveCamera(60, this.aspect(), 0.015, 20);
  }

  public async init(onProgress?: (p: number) => void) {
    const texModule = await import('./textures');
    const tex: TextureSet = await texModule.loadTextureSet(this.renderer, (p) => onProgress?.(p * 0.65));
    if (this.disposed) return;
    this.texRef = tex;
    applyOperatorSkin(tex, this.settings.operatorSkin);
    applyWeaponSkin(tex, this.settings.weaponSkin);
    applyWeaponTextureRefs(tex, this.settings.weaponSkin);

    onProgress?.(0.7);
    this.loadMap(this.settings.selectedMap);
    onProgress?.(0.85);

    // Viewmodel lighting & weapon models
    const wHemi = new THREE.HemisphereLight(0xbcd0e8, 0x4a3a28, 0.5);
    this.wScene.add(wHemi);
    const wKey = new THREE.DirectionalLight(0xffc98f, 1.9);
    wKey.position.set(2.2, 2.2, -0.8); this.wScene.add(wKey);
    const wRim = new THREE.DirectionalLight(0x8fc4ff, 1.3);
    wRim.position.set(-2.0, 1.2, 1.5); this.wScene.add(wRim);
    this.wScene.environment = tex.envMap;
    this.wScene.environmentIntensity = 0.42;

    this.viewRoot = new THREE.Group();
    this.wScene.add(this.viewRoot);
    for (const spec of WEAPONS) {
      const m = buildWeaponModel(spec.id, tex);
      m.group.visible = false;
      this.viewRoot.add(m.group);
      this.weaponModels.push(m);
    }
    this.weaponModels[0].group.visible = true;
    this.gunPos.copy(this.weaponModels[0].hipPos);

    this.viewSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: createSpriteTextures().muzzle, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.viewSprite.visible = false;
    this.wScene.add(this.viewSprite);
    this.viewFlashLight = new THREE.PointLight(0xffb85c, 0, 5, 2);
    this.wScene.add(this.viewFlashLight);

    for (let i = 0; i < 5; i++) {
      const pl = new THREE.PointLight(0xffb45c, 0, 24, 1.8);
      this.scene.add(pl);
      this.flashLights.push({ light: pl, time: 0, maxTime: 0.1 });
    }

    const beamGeo = new THREE.CylinderGeometry(0.004, 0.004, 1, 6);
    beamGeo.rotateX(Math.PI / 2); beamGeo.translate(0, 0, 0.5);
    this.laserLine = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xff2218, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.laserLine.visible = false; this.scene.add(this.laserLine);
    this.laserDot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3322 }));
    this.laserDot.visible = false; this.scene.add(this.laserDot);

    // Gadgets
    this.gadgets = new GadgetManager(this.scene, tex, {
      onExplosion: (p, r, dmg, fromPlayer) => this.explodeAt(p, r, dmg, fromPlayer),
      onFlash: (radius) => this.onFlashbang(radius),
      onSmoke: (p) => this.gadgets.spawnSmoke(p, 5.8, 12),
      onStim: () => this.onStim(),
      onUav: () => this.onUav(),
      onPickupText: (txt) => this.addPickupText(txt),
    });
    this.resetGadgetCounts();

    // Airstrike warning rings & objective rings
    const brGeo = new THREE.RingGeometry(2.6, 3.0, 40); brGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const rm = new THREE.Mesh(brGeo, new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
      rm.visible = false; this.scene.add(rm); this.bombRingsPool.push(rm);
    }
    const objGeo = new THREE.RingGeometry(3.8, 4.2, 48); objGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const rm = new THREE.Mesh(objGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
      rm.visible = false; this.scene.add(rm); this.objectiveRings.push(rm);
    }

    const pr = this.getPixelRatio();
    const w = Math.max(2, Math.floor((this.container.clientWidth || window.innerWidth) * pr));
    const h = Math.max(2, Math.floor((this.container.clientHeight || window.innerHeight) * pr));
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.settings.quality === 'ultra' ? 4 : this.settings.quality === 'high' ? 2 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);
    this.worldPass = new RenderPass(this.scene, this.camera); this.composer.addPass(this.worldPass);
    this.weaponPass = new RenderPass(this.wScene, this.wCamera);
    this.weaponPass.clear = false; this.weaponPass.clearDepth = true; this.composer.addPass(this.weaponPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), this.settings.quality === 'ultra' ? 0.42 : 0.30, 0.55, 0.86);
    this.bloomPass.enabled = this.settings.quality !== 'low'; this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GradeShader); this.composer.addPass(this.gradePass);

    if (this.disposed) return;
    this.bindEvents();
    this.setPositionToMenuCam();
    onProgress?.(1);
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private getPixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    if (this.settings.quality === 'ultra') return Math.min(dpr, 2);
    if (this.settings.quality === 'high') return Math.min(dpr, 1.6);
    if (this.settings.quality === 'medium') return Math.min(dpr, 1.2);
    return 1;
  }
  private aspect() {
    const w = this.container.clientWidth || window.innerWidth || 16;
    const h = this.container.clientHeight || window.innerHeight || 9;
    return w / h;
  }
  public getWorld() { return this.world; }
  public setRadarCanvas(c: HTMLCanvasElement | null) { this.radarCanvas = c; }
  public setCompassCanvas(c: HTMLCanvasElement | null) { this.compassCanvas = c; }

  // ---------------- Map Switching ----------------
  private loadMap(mapId: MapId) {
    this.clearEnemies();
    this.friendlies.forEach((f) => f.dispose(this.scene));
    this.friendlies = [];
    this.pickups.forEach((p) => this.scene.remove(p.mesh));
    this.pickups = [];
    this.supplyPoints.forEach((s) => this.scene.remove(s.mesh));
    this.supplyPoints = [];
    if (this.gadgets) this.gadgets.clear();

    // Remove previous world (keep persistent lights / viewmodel? World is rebuilt in fresh scene objects)
    // Return old scene objects cleanly by removing all children except persistent engine objects
    const persistent = new Set<THREE.Object3D>();
    if (this.laserLine) persistent.add(this.laserLine);
    if (this.laserDot) persistent.add(this.laserDot);
    this.bombRingsPool.forEach((r) => persistent.add(r));
    this.objectiveRings.forEach((r) => persistent.add(r));
    this.flashLights.forEach((f) => persistent.add(f.light));
    if (this.viewSprite) persistent.add(this.viewSprite);
    if (this.viewFlashLight) persistent.add(this.viewFlashLight);
    for (let i = this.scene.children.length - 1; i >= 0; i--) {
      const ch = this.scene.children[i];
      if (!persistent.has(ch)) this.scene.remove(ch);
    }
    this.radarBuildings = [];

    const q = this.settings.quality;
    this.world = buildMapWorld(this.scene, {
      mapId,
      shadowSize: q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024,
      isMobile: autoTouch(),
      textures: this.texRef,
    });
    this.world.sunLight.castShadow = q !== 'low';
    this.effects = new EffectsManager(this.scene, createSpriteTextures(), q === 'ultra' ? 'high' : q);
    for (const c of this.world.colliders) {
      if (c.hw > 2.5 && c.hd > 2.5 && c.hh >= 1.5) this.radarBuildings.push({ x: c.cx, z: c.cz, w: c.hw * 2, d: c.hd * 2 });
    }
    this.setupSupplyCrates();
    if (this.world.objectives) {
      this.world.objectives.forEach((o, i) => {
        if (this.objectiveRings[i]) {
          this.objectiveRings[i].position.set(o.x, 0.05, o.z);
          this.objectiveRings[i].visible = this.settings.selectedMode !== 'survival';
        }
      });
    }
  }

  public setMap(mapId: MapId) {
    if (this.settings.selectedMap === mapId || this.phase === 'playing') return;
    this.settings.selectedMap = mapId;
    this.updateSettings({ selectedMap: mapId });
    this.loadMap(mapId);
    this.setPositionToMenuCam();
  }

  private setupSupplyCrates() {
    for (const loc of this.world.ammoCrates) {
      const g = new THREE.Group();
      g.position.copy(loc);
      const base = new THREE.Mesh(boxGeo(1.05, 0.56, 0.65, 1), new THREE.MeshStandardMaterial({ color: 0x3c4935, roughness: 0.65, metalness: 0.3 }));
      base.position.y = 0.28; base.castShadow = true; base.receiveShadow = true; g.add(base);
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x18c8f0, emissiveIntensity: 2.2, roughness: 0.3 });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.06, 0.68), glowMat);
      stripe.position.y = 0.48; g.add(stripe);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.62), new THREE.MeshStandardMaterial({ color: 0x2d3829, roughness: 0.7 }));
      lid.position.y = 0.58; g.add(lid);
      this.scene.add(g);
      this.supplyPoints.push({ pos: loc.clone(), mesh: g, glowMat, cooldown: 0 });
    }
  }

  // ---------------- Game Flow ----------------
  public startGame(difficulty: DifficultyId, startWeaponId: WeaponId = 'm4', mapId?: MapId, modeId?: GameModeId) {
    sound.init(); sound.resume();
    this.difficulty = difficulty;
    if (mapId && mapId !== this.settings.selectedMap) { this.settings.selectedMap = mapId; this.loadMap(mapId); }
    if (modeId) this.settings.selectedMode = modeId;
    this.clearEnemies();
    this.clearTransientEntities();

    this.score = 0; this.credits = 0; this.newRecord = false;
    this.kills = 0; this.headshots = 0; this.shotsFired = 0; this.shotsHit = 0;
    this.timeElapsed = 0; this.matchWon = false; this.friendlyKills = 0; this.enemyTeamScore = 0;
    this.dominationScore = 0; this.zoneOwners = ['neutral', 'neutral', 'neutral'];
    this.upgradeRanks = { damage: 0, mags: 0, reload: 0, armor: 0, speed: 0, grenades: 0, recon: 0, vitality: 0 };
    this.maxHealth = 100 + 20 * this.upgradeRanks.vitality;
    this.maxArmor = 50;
    this.health = this.maxHealth; this.armor = this.maxArmor;
    this.airstrikeCharge = 0; this.airstrikeActive = false; this.uavTimer = 0; this.stimTimer = 0;
    this.pendingBombs.forEach((b) => { if (b.ring) b.ring.visible = false; });
    this.pendingBombs = [];
    this.streakCount = 0;
    this.resetGadgetCounts();

    for (let i = 0; i < WEAPONS.length; i++) {
      this.mag[i] = WEAPONS[i].magSize;
      this.reserve[i] = WEAPONS[i].maxReserve;
    }
    const startIdx = Math.max(0, WEAPONS.findIndex((w) => w.id === startWeaponId));
    this.weaponIndex = startIdx;
    this.lastWeaponIndex = (startIdx + 1) % WEAPONS.length;
    this.weaponModels.forEach((m, i) => { m.group.visible = i === startIdx; });
    this.reloading = false; this.adsTarget = false; this.adsAmount = 0;

    this.pos.copy(this.world.playerStart);
    this.vel.set(0, 0, 0);
    this.yaw = 0; this.pitch = 0;
    this.crouchToggled = false; this.isCrouching = false;
    this.hurtFlash = 0; this.flashScreen = 0; this.flashbangBlind = 0;
    this.medals = []; this.killFeed = []; this.pickupsFeed = []; this.hurtDirs = [];

    // Friendly operators in Team Deathmatch
    if (this.settings.selectedMode === 'team_deathmatch') {
      for (let i = 0; i < 2; i++) {
        const p = this.world.playerStart.clone().add(new THREE.Vector3(i === 0 ? -3.5 : 3.5, 0, 2));
        this.friendlies.push(new FriendlyOperator(i, p, this.texRef, this.scene));
      }
    }

    this.objectiveRings.forEach((r, i) => {
      const o = this.world.objectives?.[i];
      r.visible = !!o && this.settings.selectedMode !== 'survival';
    });

    this.beginLevel(1);
    this.setPhase('playing');
    this.requestLockIfNeeded();
  }

  private resetGadgetCounts() {
    const engineer = this.settings.equippedPerk === 'engineer';
    this.gadgetCounts = {};
    for (const g of GADGETS) {
      this.gadgetCounts[g.id] = g.id === 'airstrike'
        ? 1
        : g.max + this.upgradeRanks.grenades + (engineer ? 1 : 0);
    }
  }

  private beginLevel(level: number) {
    this.level = level;
    const info = getLevelInfo(level);
    this.levelKills = 0; this.spawnedCount = 0; this.spawnTimer = 0.4;
    this.levelIntroTimer = 1.0;
    this.levelStartScore = this.score;
    this.levelStartKills = this.kills;
    this.levelStartHeads = this.headshots;
    const modeTag = this.settings.selectedMode === 'survival' ? `LEVEL ${String(level).padStart(2, '0')} — ${info.name}` : GADGETS.length && this.settings.selectedMode === 'domination' ? 'DOMINATION — SECURE A / B / C' : this.settings.selectedMode === 'team_deathmatch' ? 'TEAM DEATHMATCH — FIRST TO 50' : 'HIGH-VALUE EXTRACTION — HOLD THE LZ';
    this.banner = { id: this.bannerId++, title: modeTag, sub: info.subtitle };
    sound.radioBeep(2);

    this.health = this.maxHealth; this.armor = this.maxArmor;
    this.resetGadgetCounts();
    for (let i = 0; i < WEAPONS.length; i++) {
      this.mag[i] = this.getMagSize(i);
      this.reserve[i] = WEAPONS[i].maxReserve;
    }
    this.reloading = false; this.adsTarget = false;
    this.resetBarrels();
    for (const s of this.supplyPoints) s.cooldown = 0;
    this.spawnTimer = 0.8;
  }

  public startNextLevel() {
    if (this.phase !== 'intermission') return;
    sound.uiClick();
    this.beginLevel(this.level + 1);
    this.setPhase('playing');
    this.requestLockIfNeeded();
  }

  public buyUpgrade(id: UpgradeId): boolean {
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return false;
    const rank = this.upgradeRanks[id];
    if (rank >= def.maxRank) return false;
    const cost = this.getUpgradeCost(id);
    if (this.credits < cost) return false;
    this.credits -= cost;
    this.upgradeRanks[id] = rank + 1;
    if (id === 'armor') { this.maxArmor = 50 + 25 * this.upgradeRanks.armor; this.armor = this.maxArmor; }
    if (id === 'vitality') { this.maxHealth = 100 + 20 * this.upgradeRanks.vitality; this.health = this.maxHealth; }
    if (id === 'mags') for (let i = 0; i < WEAPONS.length; i++) this.mag[i] = this.getMagSize(i);
    if (id === 'grenades') this.resetGadgetCounts();
    sound.pickup('ammo');
    this.emitHud();
    return true;
  }
  public getUpgradeRanks(): Record<UpgradeId, number> { return this.upgradeRanks; }
  public getUpgradeCost(id: UpgradeId): number {
    const def = UPGRADES.find((u) => u.id === id)!;
    return Math.round((def.baseCost * (1 + this.upgradeRanks[id] * 0.5)) / 10) * 10;
  }

  public pause() {
    if (this.phase !== 'playing') return;
    this.fireHeld = false; this.touchFireHeld = false;
    this.keys.clear(); this.touchMoveX = 0; this.touchMoveY = 0;
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 100);
    this.setPhase('paused');
  }
  public resume() {
    if (this.phase !== 'paused') return;
    sound.resume();
    this.setPhase('playing');
    this.requestLockIfNeeded();
  }
  public quitToMenu() {
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 100);
    this.clearEnemies();
    this.gadgets?.clear();
    this.friendlies.forEach((f) => f.dispose(this.scene));
    this.friendlies = [];
    this.clearTransientEntities();
    this.setPhase('menu');
    this.setPositionToMenuCam();
  }
  public restartCurrentMission() { this.startGame(this.difficulty, WEAPONS[this.weaponIndex].id); }

  private setPhase(p: GamePhase) {
    this.phase = p;
    this.cb.onPhase(p);
    this.emitHud();
  }

  public updateSettings(patch: Partial<GameSettings>) {
    const prevQ = this.settings.quality;
    const prevMap = this.settings.selectedMap;
    const prevSkin = this.settings.operatorSkin;
    const prevWSkin = this.settings.weaponSkin;
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    sound.setVolume(this.settings.volume);

    if (patch.touchMode !== undefined) this.isTouch = patch.touchMode === 'on' || (patch.touchMode === 'auto' && autoTouch());
    if (prevSkin !== this.settings.operatorSkin) applyOperatorSkin(this.texRef, this.settings.operatorSkin);
    if (prevWSkin !== this.settings.weaponSkin) { applyWeaponSkin(this.texRef, this.settings.weaponSkin); applyWeaponTextureRefs(this.texRef, this.settings.weaponSkin); }
    if (prevMap !== this.settings.selectedMap && this.world && this.phase !== 'playing') this.loadMap(this.settings.selectedMap);
    if (prevQ !== this.settings.quality && this.world) {
      const q = this.settings.quality;
      this.renderer.setPixelRatio(this.getPixelRatio());
      this.renderer.shadowMap.enabled = q !== 'low';
      this.world.sunLight.castShadow = q !== 'low';
      const sm = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
      if (this.world.sunLight.shadow.mapSize.x !== sm) {
        this.world.sunLight.shadow.mapSize.set(sm, sm);
        if (this.world.sunLight.shadow.map) { this.world.sunLight.shadow.map.dispose(); this.world.sunLight.shadow.map = null; }
      }
      this.bloomPass.enabled = q !== 'low';
      this.bloomPass.strength = q === 'ultra' ? 0.42 : 0.30;
      this.onResize();
    }
  }

  // ---------------- Input API ----------------
  public setTouchMove(x: number, y: number, sprint = false) { this.touchMoveX = x; this.touchMoveY = y; this.touchSprint = sprint; }
  public addLook(dx: number, dy: number, isTouch: boolean) {
    if (this.phase !== 'playing') return;
    const sens = isTouch ? 0.0042 * this.settings.touchSensitivity : 0.0021 * this.settings.sensitivity;
    const zoomScale = this.camera.fov / this.settings.fov;
    this.yaw -= dx * sens * zoomScale;
    this.pitch -= dy * sens * zoomScale * (this.settings.invertY ? -1 : 1);
    this.pitch = Math.max(-1.48, Math.min(1.48, this.pitch));
    this.swayX = Math.max(-1, Math.min(1, this.swayX + dx * 0.004));
    this.swayY = Math.max(-1, Math.min(1, this.swayY + dy * 0.004));
  }
  public setFireHeld(held: boolean, fromTouch = false) {
    sound.init();
    if (fromTouch) { this.touchFireHeld = held; if (held) this.semiTriggerReady = true; }
    else { if (held && !this.fireHeld) this.semiTriggerReady = true; this.fireHeld = held; }
  }
  public touchFirePress() {
    sound.init();
    this.touchFireHeld = true;
    this.semiTriggerReady = true;
    this.tryFire(true);
  }
  public setAdsTarget(t: boolean) { this.adsTarget = t; }
  public toggleAds() { if (this.reloading) this.adsTarget = false; else this.adsTarget = !this.adsTarget; }
  public triggerJump() {
    if (this.phase !== 'playing') return;
    if (this.onGround) { this.vel.y = 7.6; this.onGround = false; this.crouchToggled = false; }
  }
  public toggleCrouch() { if (this.phase === 'playing') this.crouchToggled = !this.crouchToggled; }
  public switchWeapon(index: number) {
    if (this.phase !== 'playing' || index < 0 || index >= WEAPONS.length || index === this.weaponIndex) return;
    const speed = this.settings.equippedPerk === 'quickdraw' ? 0.2 : 0.38;
    this.lastWeaponIndex = this.weaponIndex;
    this.weaponIndex = index;
    this.reloading = false; this.switchTimer = speed; this.adsTarget = false; this.meleeTimer = 0;
    sound.reload('in');
    this.weaponModels.forEach((m, i) => { m.group.visible = i === index; });
    this.gunPos.copy(this.weaponModels[index].hipPos).add(new THREE.Vector3(0, -0.22, 0.12));
    this.emitHud();
  }
  public cycleWeapon(dir = 1) { this.switchWeapon((this.weaponIndex + dir + WEAPONS.length) % WEAPONS.length); }
  public quickSwitch() { this.switchWeapon(this.lastWeaponIndex); }
  public startReload() {
    if (this.phase !== 'playing') return;
    const i = this.weaponIndex;
    if (this.reloading || this.mag[i] >= this.getMagSize(i) || this.reserve[i] <= 0 || this.switchTimer > 0) return;
    this.reloading = true; this.reloadTimer = 0; this.reloadStage = 0;
    let mult = Math.pow(0.86, this.upgradeRanks.reload);
    if (this.settings.equippedPerk === 'sleight') mult *= 0.65;
    this.reloadDuration = WEAPONS[i].reloadTime * mult;
    this.adsTarget = false;
    sound.reload('start');
    this.emitHud();
  }
  public useGadget(kind: GadgetId) {
    if (this.phase !== 'playing' || !this.gadgets) return;
    if (kind === 'airstrike') { this.triggerAirstrike(); return; }
    if ((this.gadgetCounts[kind] || 0) <= 0) { sound.dryFire(); this.addPickupText('NO GADGETS REMAINING'); return; }
    this.gadgetCounts[kind]--;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.gadgets.throwGadget(kind, this.camera.position.clone(), fwd, this.vel, this.yaw);
    if (kind !== 'stim' && kind !== 'uav' && kind !== 'claymore') this.throwAnim = 0.42;
    this.emitHud();
  }
  public triggerGrenade() { this.useGadget('frag'); }
  public triggerMelee() {
    if (this.phase !== 'playing' || this.meleeTimer > 0 || this.switchTimer > 0) return;
    this.meleeTimer = 0.42; this.meleeHitDone = false; this.reloading = false; this.adsTarget = false;
  }
  public triggerAirstrike() {
    if (this.phase !== 'playing' || this.airstrikeCharge < 5 || this.airstrikeActive) return;
    this.airstrikeCharge = 0; this.airstrikeActive = true; this.airstrikeTimer = 3.8;
    sound.jetFlyby(); sound.radioBeep(2);
    this.banner = { id: this.bannerId++, title: 'PRECISION AIRSTRIKE INBOUND', sub: 'Take cover behind concrete!' };
    const alive = this.enemies.filter((e) => e.alive).sort(() => Math.random() - 0.5);
    const sites: THREE.Vector3[] = [];
    for (const e of alive) {
      if (sites.length >= 7) break;
      const p = e.pos.clone();
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 15) continue;
      if (sites.some((s) => s.distanceTo(p) < 6)) continue;
      sites.push(p);
    }
    while (sites.length < 7) {
      const ang = Math.random() * Math.PI * 2, r = 20 + Math.random() * 22;
      sites.push(new THREE.Vector3(Math.max(-52, Math.min(52, this.pos.x + Math.cos(ang) * r)), 0, Math.max(-52, Math.min(52, this.pos.z + Math.sin(ang) * r))));
    }
    sites.forEach((p, i) => {
      const impactTime = 2.15 + i * 0.17;
      const ring = this.bombRingsPool[i] || null;
      if (ring) { ring.position.set(p.x, 0.06, p.z); ring.visible = true; }
      this.pendingBombs.push({ pos: p, impactTime, whistled: false, ring });
    });
    this.emitHud();
  }
  public toggleLaser() { this.laserOn = !this.laserOn; sound.uiClick(); }
  public requestLockIfNeeded() {
    if (this.isTouch) return;
    try { const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined; if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* fallback */ }
  }

  // ---------------- Private helpers ----------------
  private getMagSize(i: number) { return Math.round(WEAPONS[i].magSize * (1 + 0.25 * this.upgradeRanks.mags)); }
  private clearEnemies() { for (const e of this.enemies) e.dispose(this.scene); this.enemies = []; }
  private clearTransientEntities() {
    this.effects?.clearTransient();
    this.gadgets?.clear();
    this.pickups.forEach((p) => this.scene.remove(p.mesh));
    this.pickups = [];
  }
  private resetBarrels() {
    for (const b of this.world.barrels) { b.alive = true; b.hp = 45; b.mesh.visible = true; b.collider.blocksMove = true; b.collider.blocksBullet = true; }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('touchstart', this.onFirstTouch, { passive: true });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(this.container);
  }
  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('touchstart', this.onFirstTouch);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver?.disconnect();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) this.container.removeChild(this.renderer.domElement);
  }
  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w === 0 || h === 0 || !this.composer) return;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.wCamera.aspect = w / h; this.wCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.getPixelRatio());
    this.composer.setSize(w, h);
    const scale = (h * this.getPixelRatio()) / (2 * Math.tan((60 * Math.PI / 180) / 2));
    this.effects?.setPointScale(scale);
  };
  private onVisibility = () => { if (document.hidden && this.phase === 'playing') this.pause(); };
  private onFirstTouch = () => {
    if (this.settings.touchMode === 'auto' && !this.isTouch) { this.isTouch = true; this.emitHud(); }
  };
  private onPointerLockChange = () => {
    if (document.pointerLockElement === this.renderer.domElement) {
      if (this.settings.touchMode === 'auto' && this.isTouch && !autoTouch()) this.isTouch = false;
      this.emitHud();
    } else {
      this.fireHeld = false;
      if (this.phase === 'playing' && !this.suppressPointerPause && !this.isTouch) this.pause();
      else this.emitHud();
    }
  };
  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === 'playing') { e.preventDefault(); this.pause(); }
      return;
    }
    if (this.phase !== 'playing') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'KeyR') this.startReload();
      else if (e.code === 'KeyG') this.useGadget('frag');
      else if (e.code === 'KeyH') this.useGadget('semtex');
      else if (e.code === 'KeyJ') this.useGadget('flashbang');
      else if (e.code === 'KeyK') this.useGadget('smoke');
      else if (e.code === 'KeyL') this.useGadget('claymore');
      else if (e.code === 'KeyB') this.useGadget('stim');
      else if (e.code === 'KeyU') this.useGadget('uav');
      else if (e.code === 'KeyF' || e.code === 'KeyV') this.triggerMelee();
      else if (e.code === 'Digit1') this.switchWeapon(0);
      else if (e.code === 'Digit2') this.switchWeapon(1);
      else if (e.code === 'Digit3') this.switchWeapon(2);
      else if (e.code === 'Digit4') this.switchWeapon(3);
      else if (e.code === 'Digit5') this.switchWeapon(4);
      else if (e.code === 'Digit6') this.switchWeapon(5);
      else if (e.code === 'Digit7') this.switchWeapon(6);
      else if (e.code === 'Digit8') this.switchWeapon(7);
      else if (e.code === 'KeyQ') this.quickSwitch();
      else if (e.code === 'KeyX') this.triggerAirstrike();
      else if (e.code === 'KeyT') this.toggleLaser();
      else if (e.code === 'Space') this.triggerJump();
      else if (e.code === 'KeyC') this.crouchToggled = !this.crouchToggled;
      else if (e.code === 'KeyM') sound.setMuted(!sound.isMuted());
    }
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.isTouch) { this.lastMouseX = e.clientX; this.lastMouseY = e.clientY; return; }
    if (document.pointerLockElement === this.renderer.domElement) this.addLook(e.movementX, e.movementY, false);
    else if (this.fireHeld || e.buttons !== 0) {
      if (this.hasMousePos) this.addLook(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY, false);
    }
    this.lastMouseX = e.clientX; this.lastMouseY = e.clientY; this.hasMousePos = true;
  };
  private onMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('[data-ui-btn]')) return;
    sound.init(); sound.resume();
    if (document.pointerLockElement !== this.renderer.domElement && !this.isTouch) this.requestLockIfNeeded();
    if (e.button === 0) { this.setFireHeld(true, false); this.tryFire(false); }
    else if (e.button === 2) { this.adsTarget = true; }
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) { this.fireHeld = false; this.semiTriggerReady = true; }
    else if (e.button === 2) this.adsTarget = false;
  };
  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    if (document.pointerLockElement === this.renderer.domElement || this.isTouch) { e.preventDefault(); this.cycleWeapon(e.deltaY > 0 ? 1 : -1); }
  };

  // ---------------- Main Loop ----------------
  private loop = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.0005, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.clockTime += dt;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }

    if (this.phase === 'menu') this.updateMenuScene(dt);
    else if (this.phase === 'playing') {
      this.timeElapsed += dt;
      this.updatePlayer(dt);
      this.updateWeapons(dt);
      this.updateSpawning(dt);
      this.updateEnemies(dt);
      this.updateFriendlies(dt);
      this.updateModeObjectives(dt);
      this.updateGadgets(dt);
      this.updateExplosionsAndBombs(dt);
      this.updatePickups(dt);
      this.updateWorldAmbient(dt);
    } else if (this.phase === 'gameover') this.updateDeathCam(dt);

    this.weaponPass.enabled = (this.phase !== 'menu') && !this.isScopeOverlay();
    this.gradePass.uniforms.uTime.value = this.clockTime;
    const lowHp = this.health < 40 && this.phase === 'playing' ? (0.25 + Math.sin(this.clockTime * 6) * 0.12) * (1 - this.health / 40) : 0;
    this.gradePass.uniforms.uHurt.value = Math.min(1, this.hurtFlash + lowHp);
    this.gradePass.uniforms.uFlash.value = Math.min(1, this.flashScreen + this.flashbangBlind);
    this.gradePass.uniforms.uVignette.value = 0.3 + this.adsAmount * 0.14;
    this.gradePass.uniforms.uColorGrade.value = this.settings.selectedMap === 'harbor' ? 0.35 : this.settings.selectedMap === 'highlands' ? 0.6 : 1.0;

    this.composer.render(dt);
    this.hudTimer += dt;
    if (this.hudTimer >= 0.033) { this.hudTimer = 0; this.emitHud(); }
    this.drawCompass(); this.drawRadar();
  };

  private isScopeOverlay(): boolean {
    return (WEAPONS[this.weaponIndex].scopeOverlay || this.weaponIndex === 5) && this.adsAmount > 0.74 && this.phase === 'playing';
  }
  private setPositionToMenuCam() {
    const p = this.world.playerStart;
    this.camera.position.set(p.x + 4, 3.4, p.z - 10);
    this.camera.lookAt(0, 5, -38);
    this.camera.fov = 62; this.camera.updateProjectionMatrix();
    this.world.update(this.clockTime, this.camera.position);
  }
  private updateMenuScene(dt: number) {
    const t = this.clockTime * 0.12;
    const p = this.world.playerStart;
    this.camera.position.set(p.x + Math.sin(t) * 4.5, 3.0 + Math.sin(t * 1.3) * 0.4, p.z - 18 + Math.cos(t * 0.8) * 3);
    this.camera.lookAt(Math.sin(t * 0.5) * 6 - 3, 4.0, p.z - 62);
    this.camera.fov = 58; this.camera.updateProjectionMatrix();
    this.updateWorldAmbient(dt, this.camera.position);
    sound.setListenerYaw(0);
    sound.update(dt, false);
  }
  private updateDeathCam(dt: number) {
    this.camera.position.y += (this.pos.y + 0.35 - this.camera.position.y) * Math.min(1, dt * 3);
    this.camera.rotation.z += (0.32 - this.camera.rotation.z) * Math.min(1, dt * 2);
  }
  private updateWorldAmbient(dt: number, camPos = this.camera.position) {
    this.world.update(this.clockTime, camPos);
    this.effects.update(dt, this.clockTime, camPos, this.world.fires, this.world.smokeColumns);
    this.supplyPoints.forEach((s) => {
      const ready = s.cooldown <= 0;
      s.glowMat.emissiveIntensity = ready ? 1.8 + Math.sin(this.clockTime * 4) * 0.7 : 0.12;
      s.glowMat.color.setHex(ready ? 0x22d3ee : 0x3a4a52);
      s.glowMat.emissive.setHex(ready ? 0x18c8f0 : 0x000000);
    });
    for (const s of this.flashLights) {
      if (s.time > 0) {
        s.time -= dt;
        s.light.intensity = Math.max(0, s.light.intensity * Math.max(0, s.time / s.maxTime));
        if (s.time <= 0) s.light.intensity = 0;
      }
    }
  }
  private flashWorldLight(pos: THREE.Vector3, intensity: number, color: number, duration: number) {
    const slot = this.flashLights[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashLights.length;
    slot.light.position.copy(pos);
    slot.light.color.setHex(color);
    slot.light.intensity = intensity;
    slot.time = duration; slot.maxTime = duration;
  }

  // ---------------- Player Physics ----------------
  private updatePlayer(dt: number) {
    const lookSpeed = 2.3 * dt * (this.camera.fov / this.settings.fov);
    if (this.keys.has('ArrowLeft')) this.yaw += lookSpeed;
    if (this.keys.has('ArrowRight')) this.yaw -= lookSpeed;
    if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.48, this.pitch + lookSpeed * 0.7);
    if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.48, this.pitch - lookSpeed * 0.7);
    if (this.settings.aimAssist && (this.isTouch || this.touchFireHeld) && (this.fireHeld || this.touchFireHeld || this.adsAmount > 0.6)) this.applyAimAssist(dt);

    const ctrlHeld = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    this.isCrouching = this.crouchToggled || ctrlHeld;
    let inF = 0, inR = 0;
    if (this.keys.has('KeyW') || this.keys.has('KeyZ')) inF += 1;
    if (this.keys.has('KeyS')) inF -= 1;
    if (this.keys.has('KeyD')) inR += 1;
    if (this.keys.has('KeyA')) inR -= 1;
    inF += -this.touchMoveY; inR += this.touchMoveX;
    const inLen = Math.hypot(inF, inR);
    if (inLen > 1) { inF /= inLen; inR /= inLen; }

    const sprintHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
    this.isSprinting = sprintHeld && inF > 0.3 && !this.isCrouching && !this.adsTarget && !this.reloading && this.throwAnim <= 0;
    if (this.isSprinting) this.adsTarget = false;

    const spec = WEAPONS[this.weaponIndex];
    let perkSpeed = 1 + 0.08 * this.upgradeRanks.speed;
    if (this.settings.equippedPerk === 'ninja') perkSpeed *= 1.15;
    if (this.stimTimer > 0) perkSpeed *= 1.25;
    let speed = 4.9 * spec.mobility * perkSpeed;
    if (this.isSprinting) speed = 7.4 * spec.mobility * perkSpeed;
    if (this.isCrouching) speed = 2.5 * perkSpeed;
    if (this.adsAmount > 0.3) speed *= spec.id === 'ax50' ? 0.42 : 0.6;

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const tvx = (fx * inF + rx * inR) * speed, tvz = (fz * inF + rz * inR) * speed;
    const accel = this.onGround ? 14 : 3.5;
    this.vel.x += (tvx - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (tvz - this.vel.z) * Math.min(1, accel * dt);
    this.vel.y -= 22 * dt;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y += this.vel.y * dt;
    resolvePlayerCollision(this.world, this.pos, 0.36, this.isCrouching ? 1.25 : 1.78);

    const groundY = getGroundHeightAt(this.world, this.pos.x, this.pos.z, this.pos.y, 0.36, 0.48);
    if (this.pos.y <= groundY) {
      if (!this.onGround && this.vel.y < -7) this.landDip = Math.min(0.22, Math.abs(this.vel.y) * 0.016);
      this.pos.y = groundY; this.vel.y = 0; this.onGround = true;
    } else if (this.pos.y > groundY + 0.08) {
      if (this.onGround && this.pos.y - groundY < 0.28 && this.vel.y <= 0) { this.pos.y = groundY; this.vel.y = 0; }
      else this.onGround = false;
    }

    const regenDelay = this.settings.equippedPerk === 'toughness' ? 3.4 : 4.2;
    const regenRate = 30 + 8 * this.upgradeRanks.vitality;
    if (this.health < this.maxHealth && this.clockTime - this.lastHurtAt > regenDelay) this.health = Math.min(this.maxHealth, this.health + regenRate * dt);
    if (this.health < 35) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) { this.heartbeatTimer = 1.05; sound.heartbeat(); }
    }

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.playerMoveSpeed = horizSpeed;
    if (this.onGround && horizSpeed > 0.6) {
      const freq = this.isSprinting ? 11.5 : this.isCrouching ? 6.5 : 8.8;
      this.bobPhase += dt * freq * Math.min(1.2, horizSpeed / 4.5);
      this.stepAcc += dt * freq;
      if (this.stepAcc >= Math.PI) {
        this.stepAcc -= Math.PI;
        if (this.settings.equippedPerk !== 'ninja') sound.footstep(this.isSprinting, this.isCrouching);
      }
    } else this.bobPhase += dt * 1.4;
    this.landDip = Math.max(0, this.landDip - dt * 0.7);
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.6);
    this.flashScreen = Math.max(0, this.flashScreen - dt * 2.4);
    this.flashbangBlind = Math.max(0, this.flashbangBlind - dt * 0.85);
    this.uavTimer = Math.max(0, this.uavTimer - dt);
    this.stimTimer = Math.max(0, this.stimTimer - dt);

    const targetEye = this.isCrouching ? 1.06 : 1.62;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 11);
    const bobScale = Math.min(1, horizSpeed / 5);
    const bobY = Math.sin(this.bobPhase * 2) * 0.028 * bobScale;
    const shakeAmt = this.shakeTrauma * this.shakeTrauma;
    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight + bobY - this.landDip, this.pos.z);
    this.camera.rotation.set(this.pitch + (Math.random() - 0.5) * shakeAmt * 0.5, this.yaw + (Math.random() - 0.5) * shakeAmt * 0.5, -inR * 0.016 + (Math.random() - 0.5) * shakeAmt * 0.12, 'YXZ');
    sound.setListenerYaw(this.yaw);

    this.sprintVisual += ((this.isSprinting ? 1 : 0) - this.sprintVisual) * Math.min(1, dt * 8);
    const targetFov = this.adsAmount > 0.01 ? THREE.MathUtils.lerp(this.settings.fov + this.sprintVisual * 5, spec.adsFov, this.adsAmount) : this.settings.fov + this.sprintVisual * 5;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * spec.adsSpeed);
      this.camera.updateProjectionMatrix();
    }
    this.updateWorldAmbient(dt, this.camera.position);
    sound.update(dt, this.enemies.some((e) => e.alive));
  }

  private applyAimAssist(dt: number) {
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let bestAngle = 0.095;
    let tYaw: number | null = null, tPitch: number | null = null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const c = e.getChestWorld(new THREE.Vector3());
      const dir = c.clone().sub(this.camera.position).normalize();
      const ang = Math.acos(Math.max(-1, Math.min(1, dir.dot(camDir))));
      if (ang < bestAngle) {
        bestAngle = ang;
        const dx = c.x - this.pos.x, dz = c.z - this.pos.z;
        tYaw = Math.atan2(-dx, -dz);
        tPitch = Math.atan2(c.y - (this.pos.y + this.eyeHeight), Math.hypot(dx, dz));
      }
    }
    if (tYaw !== null && tPitch !== null) {
      let dyaw = tYaw - this.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      this.yaw += dyaw * Math.min(1, dt * 5.5);
      this.pitch += (tPitch - this.pitch) * Math.min(1, dt * 4.2);
    }
  }

  // ---------------- Weapons & Viewmodel ----------------
  private updateWeapons(dt: number) {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dryFireCd = Math.max(0, this.dryFireCd - dt);
    this.switchTimer = Math.max(0, this.switchTimer - dt);
    this.meleeTimer = Math.max(0, this.meleeTimer - dt);
    this.throwAnim = Math.max(0, this.throwAnim - dt);
    if (this.reloading) {
      this.reloadTimer += dt;
      const p = this.reloadTimer / this.reloadDuration;
      if (this.reloadStage === 0 && p > 0.1) { this.reloadStage = 1; sound.reload('out'); }
      if (this.reloadStage === 1 && p > 0.56) { this.reloadStage = 2; sound.reload('in'); }
      if (this.reloadStage === 2 && p > 0.84 && WEAPONS[this.weaponIndex].id !== 'm870') { this.reloadStage = 3; sound.reload('bolt'); }
      if (this.reloadTimer >= this.reloadDuration) {
        const need = this.getMagSize(this.weaponIndex) - this.mag[this.weaponIndex];
        const take = Math.min(need, this.reserve[this.weaponIndex]);
        this.mag[this.weaponIndex] += take;
        this.reserve[this.weaponIndex] -= take;
        this.reloading = false;
      }
    }
    if (this.recoilPool > 0 && this.clockTime - this.lastShotAt > 0.16) {
      const r = Math.min(this.recoilPool, this.recoilPool * 9 * dt, 0.32 * dt);
      this.pitch -= r; this.recoilPool -= r;
    }
    const wantAds = this.adsTarget && !this.reloading && this.switchTimer <= 0 && this.meleeTimer <= 0 && !this.isSprinting && this.throwAnim <= 0;
    let adsSpeed = WEAPONS[this.weaponIndex].adsSpeed;
    if (this.settings.equippedPerk === 'quickdraw') adsSpeed *= 1.6;
    this.adsAmount += ((wantAds ? 1 : 0) - this.adsAmount) * Math.min(1, dt * adsSpeed);

    const activeFire = this.fireHeld || this.touchFireHeld;
    const spec = WEAPONS[this.weaponIndex];
    if (activeFire) {
      if (spec.fireMode === 'AUTO' || this.touchFireHeld) this.tryFire(this.touchFireHeld);
      else if (this.semiTriggerReady) { this.tryFire(false); this.semiTriggerReady = false; }
    }
    if (!this.meleeHitDone && this.meleeTimer < 0.31) { this.meleeHitDone = true; this.performMeleeHit(); }
    this.updateViewmodel(dt);
    this.updateLaserBeam();
  }

  private updateViewmodel(dt: number) {
    const model = this.weaponModels[this.weaponIndex];
    const spec = WEAPONS[this.weaponIndex];
    this.kickZ *= Math.exp(-dt * 16);
    this.kickPitch *= Math.exp(-dt * 14);
    this.swayX *= Math.exp(-dt * 10);
    this.swayY *= Math.exp(-dt * 10);
    const ads = this.adsAmount;
    const basePos = new THREE.Vector3().lerpVectors(model.hipPos, model.adsPos, ads);
    const moveFactor = Math.min(1, this.playerMoveSpeed / 4.5) * (this.onGround ? 1 : 0.2);
    const bobAmp = (1 - ads * 0.86) * 0.012 * (0.4 + moveFactor);
    const bobX = Math.sin(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * bobAmp * 1.4;
    const breathY = Math.sin(this.clockTime * 1.7) * 0.0018 * (1 - ads * 0.7);
    const sprintTilt = this.sprintVisual * (1 - ads) * 0.65;

    let reloadDip = 0, reloadRoll = 0, reloadPitch = 0, magOffset = 0;
    if (this.reloading) {
      const p = Math.min(1, this.reloadTimer / this.reloadDuration);
      const bell = Math.sin(p * Math.PI);
      reloadDip = -0.06 * bell; reloadRoll = -0.42 * bell; reloadPitch = 0.26 * bell;
      if (p < 0.38) magOffset = -Math.pow(p / 0.38, 2) * 0.34;
      else if (p < 0.62) magOffset = -0.34;
      else if (p < 0.82) { const q = (p - 0.62) / 0.2; magOffset = -0.34 * (1 - q * q); }
      else magOffset = Math.sin((p - 0.82) * 40) * 0.01;
    }
    if (model.mag.userData.baseY === undefined) { model.mag.userData.baseY = model.mag.position.y; model.mag.userData.baseZ = model.mag.position.z; }
    const magBaseY = model.mag.userData.baseY as number, magBaseZ = model.mag.userData.baseZ as number;
    if (this.reloading) {
      if (this.weaponIndex === 2) {
        const rp = Math.min(1, this.reloadTimer / this.reloadDuration);
        model.mag.position.y = magBaseY;
        model.mag.position.z = magBaseZ + (rp > 0.78 ? Math.sin(((rp - 0.78) / 0.22) * Math.PI) * 0.075 : 0);
      } else { model.mag.position.y = magBaseY + magOffset; model.mag.position.z = magBaseZ; }
    } else {
      model.mag.position.y = magBaseY;
      model.mag.position.z = (this.weaponIndex === 2 && this.fireCooldown > 0.12 && this.fireCooldown < 0.38)
        ? magBaseZ + Math.sin(((this.fireCooldown - 0.12) / 0.26) * Math.PI) * 0.075 : magBaseZ;
    }
    if (model.supportArm.userData.baseY === undefined) { model.supportArm.userData.baseY = model.supportArm.position.y; model.supportArm.userData.baseZ = model.supportArm.position.z; }
    const sBaseY = model.supportArm.userData.baseY as number, sBaseZ = model.supportArm.userData.baseZ as number;
    model.supportArm.position.y = sBaseY + (this.reloading ? magOffset * 0.85 - 0.04 * Math.sin((this.reloadTimer / this.reloadDuration) * Math.PI) : 0);
    model.supportArm.position.z = sBaseZ + (this.weaponIndex === 2 ? model.mag.position.z - magBaseZ : 0);
    if (model.bolt.userData.baseZ === undefined) { model.bolt.userData.baseZ = model.bolt.position.z; model.bolt.userData.baseX = model.bolt.position.x; }
    model.bolt.position.z = (model.bolt.userData.baseZ as number) + this.kickZ * 0.85;
    model.bolt.position.x = model.bolt.userData.baseX as number;

    let meleeZ = 0, meleeRotX = 0, meleeRotY = 0;
    if (this.meleeTimer > 0) {
      const curve = Math.sin((1 - this.meleeTimer / 0.42) * Math.PI);
      meleeZ = -0.28 * curve; meleeRotX = -0.45 * curve; meleeRotY = -0.4 * curve;
    }
    model.group.visible = !this.isScopeOverlay();
    const tx = basePos.x + bobX + this.swayX * 0.018 * (1 - ads * 0.8);
    const ty = basePos.y - bobY + breathY + reloadDip + (this.throwAnim > 0 ? -0.16 * Math.sin((this.throwAnim / 0.48) * Math.PI) : 0) + (this.switchTimer > 0 ? -0.26 * (this.switchTimer / 0.38) : 0) + this.swayY * 0.012 * (1 - ads * 0.8);
    const tz = basePos.z + this.kickZ + meleeZ;
    this.gunPos.x += (tx - this.gunPos.x) * Math.min(1, dt * 28);
    this.gunPos.y += (ty - this.gunPos.y) * Math.min(1, dt * 28);
    this.gunPos.z += (tz - this.gunPos.z) * Math.min(1, dt * 36);
    model.group.position.copy(this.gunPos);
    model.group.rotation.x += (reloadPitch + this.kickPitch * (1 - ads * 0.5) + meleeRotX - this.swayY * 0.05 * (1 - ads) - model.group.rotation.x) * Math.min(1, dt * 24);
    model.group.rotation.y += (sprintTilt * -0.45 + meleeRotY + this.swayX * 0.05 * (1 - ads) - model.group.rotation.y) * Math.min(1, dt * 24);
    model.group.rotation.z += (reloadRoll + sprintTilt * 0.55 - this.swayX * 0.03 * (1 - ads) - model.group.rotation.z) * Math.min(1, dt * 24);
    const p = new THREE.Vector3();
    model.muzzle.getWorldPosition(p);
    this.viewSprite.position.copy(p);
    void spec;
  }

  private updateLaserBeam() {
    const spec = WEAPONS[this.weaponIndex];
    const show = this.laserOn && spec.id !== 'm870' && spec.id !== 'rpg' && this.adsAmount < 0.85 && this.phase === 'playing';
    this.laserLine.visible = show; this.laserDot.visible = show;
    if (!show) return;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(this.camera.quaternion);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const start = this.camera.position.clone().addScaledVector(right, 0.17).addScaledVector(down, 0.13);
    let endDist = 110;
    const hit = raycastWorld(this.world.colliders, this.camera.position, dir, endDist);
    if (hit) endDist = hit.dist;
    for (const e of this.enemies) { const h = e.hitTest(this.camera.position, dir, endDist); if (h) endDist = h.dist; }
    const endPoint = this.camera.position.clone().addScaledVector(dir, endDist);
    this.laserLine.position.copy(start);
    this.laserLine.lookAt(endPoint);
    this.laserLine.scale.set(1, 1, Math.max(0.2, endPoint.distanceTo(start)));
    this.laserDot.position.copy(endPoint).addScaledVector(dir, -0.03);
  }

  private tryFire(fromTouch: boolean) {
    if (this.phase !== 'playing') return;
    if (this.fireCooldown > 0 || this.reloading || this.switchTimer > 0 || this.meleeTimer > 0 || this.throwAnim > 0) return;
    const i = this.weaponIndex;
    const spec = WEAPONS[i];
    if (this.mag[i] <= 0) {
      if (this.dryFireCd <= 0) { this.dryFireCd = 0.28; sound.dryFire(); if (this.reserve[i] > 0) this.startReload(); else this.emitHud(); }
      return;
    }

    this.mag[i]--; this.fireCooldown = 60 / spec.fireRate; this.shotsFired++; this.semiTriggerReady = false;
    let anyHit = false, anyKill = false, anyHead = false;
    const spreadBase = THREE.MathUtils.lerp(spec.spreadHip, spec.spreadAds, this.adsAmount)
      * (this.isSprinting ? 1.6 : this.playerMoveSpeed > 3 ? 1.25 : 1.0)
      * (this.isCrouching ? 0.72 : 1.0) * (this.stimTimer > 0 ? 0.65 : 1);
    const camOrigin = this.camera.position.clone();
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const muzzleWorld = camOrigin.clone().addScaledVector(camRight, 0.2 * (1 - this.adsAmount)).addScaledVector(camUp, -0.18 * (1 - this.adsAmount)).addScaledVector(camFwd, 0.65);

    // RPG fires a physical explosive projectile along aim ray (hits first wall/enemy/distance)
    if (spec.explosive) {
      const dir = camFwd.clone().addScaledVector(camRight, (Math.random() - 0.5) * spreadBase * 2).addScaledVector(camUp, (Math.random() - 0.5) * spreadBase * 2).normalize();
      const wallHit = raycastWorld(this.world.colliders, camOrigin, dir, spec.range);
      let bestT = wallHit ? wallHit.dist : spec.range;
      let hitEnemy: Enemy | null = null;
      for (const e of this.enemies) { const h = e.hitTest(camOrigin, dir, bestT); if (h) { bestT = h.dist; hitEnemy = e; } }
      const impactPos = camOrigin.clone().addScaledVector(dir, bestT);
      this.effects.addTracer(muzzleWorld, impactPos, false);
      this.explodeAt(impactPos, spec.explosive * (1 + 0.25 * this.upgradeRanks.recon ? 1.15 : 1), 480 * (1 + 0.12 * this.upgradeRanks.damage) * (this.settings.equippedPerk === 'overkill' ? 1.18 : 1), true);
      if (hitEnemy) { anyHit = true; anyKill = true; sound.hit(true, true); }
      this.finishShotFeedback(spec, camOrigin, camRight, camUp, muzzleWorld, anyHit, anyHead, anyKill, fromTouch, false);
      return;
    }

    const pierce = spec.id === 'ax50' ? 3 : 1;
    for (let p = 0; p < spec.pellets; p++) {
      const rx = (Math.random() + Math.random() - 1) * spreadBase;
      const ry = (Math.random() + Math.random() - 1) * spreadBase;
      const dir = camFwd.clone().addScaledVector(camRight, rx).addScaledVector(camUp, ry).normalize();
      const wallHit = raycastWorld(this.world.colliders, camOrigin, dir, spec.range);
      const maxTravel = wallHit ? wallHit.dist : spec.range;
      let tracerEnd = wallHit ? wallHit.point.clone() : camOrigin.clone().addScaledVector(dir, spec.range);
      const hits: { e: Enemy; dist: number; part: 'head' | 'body'; point: THREE.Vector3 }[] = [];
      for (const e of this.enemies) { if (!e.alive) continue; const h = e.hitTest(camOrigin, dir, maxTravel); if (h) hits.push({ e, ...h }); }
      hits.sort((a, b) => a.dist - b.dist);
      let count = 0;
      for (const h of hits) {
        if (count >= pierce) break;
        count++; anyHit = true;
        const isHead = h.part === 'head'; anyHead = anyHead || isHead;
        const tFall = THREE.MathUtils.clamp((h.dist - spec.falloffStart) / Math.max(1, spec.falloffEnd - spec.falloffStart), 0, 1);
        const falloff = THREE.MathUtils.lerp(1, spec.falloffMin, tFall);
        let dmg = spec.damage * falloff * (1 + 0.12 * this.upgradeRanks.damage) * (this.settings.equippedPerk === 'overkill' ? 1.18 : 1) * (isHead ? spec.headshotMult : 1);
        if (count > 1) dmg *= 0.75;
        const killed = h.e.takeDamage(dmg, isHead, false);
        if (killed) { anyKill = true; this.onEnemyKilled(h.e, isHead, spec.shortName, 'gun'); }
        tracerEnd = h.point.clone();
        this.effects.impact(h.point, dir.clone().negate(), 'flesh');
        if (spec.id !== 'ax50') break;
      }
      if (count === 0 && wallHit) {
        this.effects.impact(wallHit.point, wallHit.normal, wallHit.mat);
        if (wallHit.mat === 'barrel') {
          const b = this.world.barrels.find((bb) => bb.collider === wallHit.collider && bb.alive);
          if (b) this.damageBarrel(b, spec.damage * spec.pellets * 0.5 * (1 + 0.12 * this.upgradeRanks.damage));
        }
      }
      if (spec.pellets === 1 || p % 3 === 0) this.effects.addTracer(muzzleWorld, tracerEnd, false);
    }
    this.finishShotFeedback(spec, camOrigin, camRight, camUp, muzzleWorld, anyHit, anyHead, anyKill, fromTouch, false);
  }

  private finishShotFeedback(spec: typeof WEAPONS[number], camOrigin: THREE.Vector3, camRight: THREE.Vector3, camUp: THREE.Vector3, muzzleWorld: THREE.Vector3, anyHit: boolean, anyHead: boolean, anyKill: boolean, fromTouch: boolean, _unused: boolean) {
    if (anyHit) {
      this.shotsHit++;
      sound.hit(anyHead, anyKill);
      this.hitmarkerType = anyKill ? 'kill' : anyHead ? 'head' : 'body';
      this.hitmarkerId++; this.hitmarkerTime = this.clockTime;
    }
    sound.shot(spec.sound);
    sound.shellDrop();
    this.viewFlashTime = 0.042;
    const adsRecoil = 1 - this.adsAmount * 0.35;
    const stimRecoil = this.stimTimer > 0 ? 0.65 : 1;
    const kickP = spec.recoilPitch * adsRecoil * stimRecoil * (0.85 + Math.random() * 0.3);
    this.pitch = Math.min(1.48, this.pitch + kickP);
    this.yaw += (Math.random() - 0.5) * spec.recoilYaw * 2 * adsRecoil * stimRecoil;
    this.recoilPool += kickP; this.lastShotAt = this.clockTime;
    this.kickZ = Math.min(0.2, this.kickZ + spec.kick);
    this.kickPitch = Math.min(0.35, this.kickPitch + spec.recoilPitch * 3.2);
    this.flashWorldLight(muzzleWorld, 6, 0xffb55c, 0.06);
    this.effects.muzzleSmoke(muzzleWorld, new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion));
    this.effects.spawnCasing(camOrigin.clone().addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion), 0.45).addScaledVector(camRight, 0.15).addScaledVector(camUp, -0.12), camRight, camUp, this.pos.y);
    const ghost = this.settings.equippedPerk === 'ghost';
    for (const e of this.enemies) if (e.alive && e.pos.distanceTo(this.pos) < (ghost ? 28 : 48)) e.alertTo(this.pos);
    if (this.mag[this.weaponIndex] === 0 && this.reserve[this.weaponIndex] > 0 && fromTouch) this.startReload();
  }

  private performMeleeHit() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); fwd.y = 0; fwd.normalize();
    let hit = false, killed = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.7) continue;
      const dot = (dx / (d || 1)) * fwd.x + (dz / (d || 1)) * fwd.z;
      if (dot < 0.5 || !hasLineOfSight(this.world.colliders, this.camera.position, e.getChestWorld(new THREE.Vector3()))) continue;
      hit = true;
      if (e.takeDamage(e.kind === 'juggernaut' ? 200 : 260, e.kind !== 'juggernaut', false)) { killed = true; this.onEnemyKilled(e, false, 'MELEE', 'melee'); }
      this.effects.impact(e.getChestWorld(new THREE.Vector3()), fwd.clone().negate(), 'flesh');
    }
    sound.melee(hit);
    if (hit) { this.hitmarkerType = killed ? 'kill' : 'body'; this.hitmarkerId++; this.hitmarkerTime = this.clockTime; this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35); }
  }

  // ---------------- Spawning, Enemies, Friendlies ----------------
  private maxConcurrentEnemies(): number {
    const base = Math.min(15, 5 + Math.ceil(this.level * 1.15));
    return this.isTouch || this.settings.quality === 'low' ? Math.min(10, base - 1) : base;
  }
  private updateSpawning(dt: number) {
    if (this.levelIntroTimer > 0) { this.levelIntroTimer -= dt; return; }
    const mode = this.settings.selectedMode;
    if (mode === 'team_deathmatch' || this.enemyTeamScore >= 50) return;
    const alive = this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
    const cap = mode === 'survival' ? getLevelInfo(this.level).target : 24;
    this.spawnTimer -= dt * DIFFICULTIES[this.difficulty].spawnRate;
    if (this.spawnTimer <= 0 && (mode === 'survival' ? this.spawnedCount < cap : this.spawnedCount < 999) && alive < this.maxConcurrentEnemies()) {
      this.spawnOneEnemy();
      this.spawnTimer = mode === 'survival'
        ? (this.levelKills === 0 && this.spawnedCount < 4 ? 0.55 : Math.max(0.8, 2.8 - this.level * 0.18) * (0.75 + Math.random() * 0.5))
        : Math.max(0.9, 2.4 - this.level * 0.08) * (0.7 + Math.random() * 0.6);
    }
  }
  private spawnOneEnemy() {
    const pts = this.world.spawnPoints;
    const scored = pts.map((p) => {
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const dot = d > 0.1 ? (dx / d) * fx + (dz / d) * fz : 0;
      let score = Math.random() * 10;
      if (d < 20) score -= 80;
      score -= Math.abs(d - 30) * 1.4;
      if (dot > 0.78) score -= 8;
      return { p, score };
    }).sort((a, b) => b.score - a.score);
    const chosen = scored[Math.floor(Math.random() * Math.min(6, scored.length))].p;
    const spawn = chosen.clone();
    for (let i = 0; i < 8; i++) {
      const tx = spawn.x + (Math.random() - 0.5) * 4, tz = spawn.z + (Math.random() - 0.5) * 4;
      if (!isCircleBlocked(this.world, tx, tz, 0, 0.5)) { spawn.x = tx; spawn.z = tz; break; }
    }

    let kind: EnemyKind = 'rifleman';
    const roll = Math.random();
    const lvl = Math.max(this.level, this.settings.selectedMode === 'survival' ? 1 : 2 + Math.floor(this.timeElapsed / 45));
    if (lvl === 1) kind = roll < 0.88 ? 'rifleman' : 'rusher';
    else if (lvl === 2) kind = roll < 0.7 ? 'rifleman' : 'rusher';
    else {
      const jugP = Math.min(0.22, 0.13 + (lvl - 3) * 0.01);
      const markP = lvl >= 4 ? Math.min(0.2, 0.11 + (lvl - 4) * 0.01) : 0;
      if (roll < jugP) kind = 'juggernaut';
      else if (roll < jugP + markP) kind = 'marksman';
      else if (roll < jugP + markP + 0.26) kind = 'rusher';
      else kind = 'rifleman';
    }
    const jugAlive = this.enemies.filter((e) => e.alive && e.kind === 'juggernaut').length;
    const markAlive = this.enemies.filter((e) => e.alive && e.kind === 'marksman').length;
    if (kind === 'juggernaut' && jugAlive >= Math.min(5, 1 + Math.floor(lvl / 2))) kind = 'rifleman';
    if (kind === 'marksman' && markAlive >= Math.min(4, 1 + Math.floor(lvl / 3))) kind = 'rifleman';

    const diff = DIFFICULTIES[this.difficulty];
    const enemy = new Enemy(this.nextEnemyId++, kind, spawn, 1 + (lvl - 1) * 0.09, diff.enemyHealth, this.texRef, this.scene);
    enemy.resetReactionDelay(this.settings.equippedPerk === 'ghost' ? 1.25 : Math.max(0.22, 0.6 - lvl * 0.03));
    this.enemies.push(enemy);
    this.spawnedCount++;
  }

  private updateEnemies(dt: number) {
    const diff = DIFFICULTIES[this.difficulty];
    const lvl = Math.max(this.level, this.settings.selectedMode === 'survival' ? 1 : 2 + Math.floor(this.timeElapsed / 45));
    const ctx: EnemyContext = {
      world: this.world, playerPos: this.pos, playerSpeed: this.playerMoveSpeed,
      time: this.clockTime, dt,
      enemyDamageMult: diff.enemyDamage * (1 + (lvl - 1) * 0.05),
      accuracyMult: diff.enemyAccuracy * (1 + Math.min(0.7, (lvl - 1) * 0.04)),
      levelScale: 1, enemies: this.enemies,
      onFire: (e, muzzle, target, dmgMult, isLmg) => this.onEnemyFire(e, muzzle, target, dmgMult, isLmg),
      onMelee: (damage) => this.damagePlayer(damage * diff.enemyDamage, this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)))),
    };
    for (const e of this.enemies) {
      if (e.alive && this.settings.equippedPerk === 'ghost' && !this.gadgets.isPositionInSmoke(e.pos)) {
        e.resetReactionDelay(0.4);
      }
      e.update(ctx);
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].shouldRemove()) { this.enemies[i].dispose(this.scene); this.enemies.splice(i, 1); }
    }
    if (this.settings.selectedMode === 'survival' && (this.levelKills >= getLevelInfo(this.level).target || (this.spawnedCount >= getLevelInfo(this.level).target && !this.enemies.some((e) => e.alive)))) this.completeLevel();
  }

  private updateFriendlies(dt: number) {
    const allies = this.friendlies;
    if (!allies.length) return;
    for (const a of allies) {
      if (!a.alive && this.clockTime > a.respawnAt) {
        a.alive = true;
        a.root.rotation.x = 0;
        a.pos.copy(this.world.playerStart).add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, 2));
        a.root.position.copy(a.pos);
      }
      if (!a.alive) { a.update(dt, this.world, this.enemies, this.pos, () => {}); continue; }
      a.update(dt, this.world, this.enemies, this.pos, (from, to) => {
        this.effects.addTracer(from, to, false);
        this.flashWorldLight(from, 2.5, 0xffb45c, 0.05);
        const dir = to.clone().sub(from);
        const d = dir.length(); if (d < 0.1) return;
        dir.multiplyScalar(1 / d);
        const wall = raycastWorld(this.world.colliders, from, dir, d + 2);
        if (wall) {
          this.effects.impact(wall.point, wall.normal, wall.mat);
          if (wall.mat === 'barrel') { const b = this.world.barrels.find((bb) => bb.collider === wall.collider && bb.alive); if (b) this.damageBarrel(b, 50); }
        }
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const h = e.hitTest(from, dir, wall ? wall.dist : d + 2);
          if (h) {
            const dmg = 18 + Math.random() * 12;
            if (e.takeDamage(dmg, false, false)) {
              this.friendlyKills++; this.enemyTeamScore++;
              this.killFeed.unshift({ id: this.nextFeedId++, killer: a.name, weapon: 'M4A1', victim: e.label, headshot: false, playerInvolved: false });
              if (this.killFeed.length > 5) this.killFeed.pop();
              this.spawnLoot(e.pos, e.kind);
            }
            break;
          }
        }
      });
      // Enemy melee / fire can down friendlies too
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.pos.distanceTo(a.pos) < 10 && Math.random() < dt * 0.08) {
          a.alive = false; a.respawnAt = this.clockTime + 6;
          this.killFeed.unshift({ id: this.nextFeedId++, killer: e.label, weapon: 'AK-47', victim: a.name, headshot: false, playerInvolved: false });
          if (this.killFeed.length > 5) this.killFeed.pop();
          break;
        }
      }
    }
  }

  private updateModeObjectives(dt: number) {
    const mode = this.settings.selectedMode;
    const obj = this.world.objectives || [];
    if (mode === 'domination') {
      for (let i = 0; i < obj.length; i++) {
        const o = obj[i];
        const dp = Math.hypot(this.pos.x - o.x, this.pos.z - o.z);
        const inZone = dp < 4.2 && Math.abs(this.pos.y - o.y) < 3;
        const nearbyEnemies = this.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - o.x, e.pos.z - o.z) < 4.2).length;
        this.zoneContested[i] = inZone && nearbyEnemies > 0;
        if (inZone && !this.zoneContested[i] && this.zoneOwners[i] !== 'friendly') {
          this.zoneOwners[i] = 'friendly';
          this.addPickupText(`OBJECTIVE ${String.fromCharCode(65 + i)} SECURED`);
          sound.radioBeep(1);
          this.credits += 75;
        } else if (!inZone && nearbyEnemies > 0 && this.zoneOwners[i] !== 'enemy') {
          this.zoneOwners[i] = 'enemy';
        }
        const ring = this.objectiveRings[i];
        if (ring) {
          (ring.material as THREE.MeshBasicMaterial).color.setHex(this.zoneOwners[i] === 'friendly' ? 0x38bdf8 : this.zoneOwners[i] === 'enemy' ? 0xef4444 : 0xf59e0b);
          (ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(this.clockTime * 4 + i) * 0.15;
        }
      }
      const held = this.zoneOwners.filter((z) => z === 'friendly').length;
      if (held > 0) {
        this.dominationScore += held * 6 * dt;
        this.score += held * 5 * dt;
        this.credits += held * 2 * dt;
      }
      if (this.dominationScore >= 300) this.completeLevel();
    } else if (mode === 'extraction') {
      const lz = obj[1] || obj[0];
      if (lz) {
        const ring = this.objectiveRings[1] || this.objectiveRings[0];
        if (ring) (ring.material as THREE.MeshBasicMaterial).color.setHex(0x22c55e);
        const inLz = Math.hypot(this.pos.x - lz.x, this.pos.z - lz.z) < 5.5;
        if (inLz) {
          this.dominationScore += 12 * dt;
          this.score += 10 * dt;
          this.credits += 4 * dt;
        }
      }
      if (this.dominationScore >= 250) this.completeLevel();
    } else if (mode === 'team_deathmatch') {
      if (this.kills >= 50) this.completeLevel();
    }
    void dt;
  }

  // ---------------- Combat Resolution ----------------
  private onEnemyFire(e: Enemy, muzzle: THREE.Vector3, target: THREE.Vector3, dmgMult: number, isLmg?: boolean) {
    const dir = target.clone().sub(muzzle);
    const dist = dir.length(); if (dist < 0.1) return;
    dir.multiplyScalar(1 / dist);
    // Smoke blocks enemy sight & bullet accuracy
    if (this.gadgets.isPositionInSmoke(muzzle) || this.gadgets.isPositionInSmoke(this.pos)) {
      if (Math.random() < 0.78) return;
    }
    if (this.gadgets.isPositionInSmoke(this.camera.position) && !this.gadgets.isPositionInSmoke(muzzle)) {
      dir.x += (Math.random() - 0.5) * 0.35; dir.y += (Math.random() - 0.5) * 0.25; dir.z += (Math.random() - 0.5) * 0.35; dir.normalize();
    }
    this.effects.muzzleFlashWorld(muzzle, !!isLmg);
    if (dist < 38) this.flashWorldLight(muzzle, 3.5, 0xffa64d, 0.06);
    sound.shot(isLmg ? 'lmg' : 'enemy', muzzle.distanceTo(this.pos), Math.atan2(muzzle.x - this.pos.x, muzzle.z - this.pos.z));
    const wallHit = raycastWorld(this.world.colliders, muzzle, dir, dist + 4);
    let hitsPlayer = false, playerT = dist;
    const sphereHit = (c: THREE.Vector3, r: number) => {
      const ox = muzzle.x - c.x, oy = muzzle.y - c.y, oz = muzzle.z - c.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const cc = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - cc;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc); return t >= 0 ? t : -1;
    };
    const headC = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    const chestC = new THREE.Vector3(this.pos.x, this.pos.y + (this.isCrouching ? 0.8 : 1.15), this.pos.z);
    const legC = new THREE.Vector3(this.pos.x, this.pos.y + 0.45, this.pos.z);
    for (const [c, r] of [[headC, 0.22], [chestC, 0.36], [legC, 0.3]] as [THREE.Vector3, number][]) {
      const t = sphereHit(c, r);
      if (t >= 0 && t < playerT && (!wallHit || wallHit.dist > t - 0.05)) { playerT = t; hitsPlayer = true; }
    }
    const tracerEnd = hitsPlayer ? muzzle.clone().addScaledVector(dir, playerT) : wallHit ? wallHit.point : muzzle.clone().addScaledVector(dir, dist + 3);
    this.effects.addTracer(muzzle, tracerEnd, true);
    if (hitsPlayer) {
      const baseDmg = e.kind === 'marksman' ? 22 : isLmg ? 9.5 : e.kind === 'rusher' ? 6.5 : 8.5;
      let dmg = baseDmg * dmgMult;
      if (this.settings.equippedPerk === 'toughness') dmg *= 0.75;
      this.damagePlayer(dmg, muzzle);
    } else if (wallHit && wallHit.point.distanceTo(this.pos) < 35) this.effects.impact(wallHit.point, wallHit.normal, wallHit.mat);
  }

  private onEnemyKilled(e: Enemy, headshot: boolean, weaponLabel: string, method: 'gun' | 'explosion' | 'melee') {
    this.kills++; this.levelKills++; if (headshot) this.headshots++;
    this.streakCount++;
    this.airstrikeCharge = Math.min(5, this.airstrikeCharge + 1 + (this.settings.equippedPerk === 'engineer' ? 1 : 0));
    if (this.settings.equippedPerk === 'scavenger') {
      for (let w = 0; w < WEAPONS.length; w++) this.reserve[w] = Math.min(WEAPONS[w].maxReserve, this.reserve[w] + Math.round(this.getMagSize(w) * 0.25));
      this.armor = Math.min(this.maxArmor, this.armor + 10);
    }
    const diffMult = DIFFICULTIES[this.difficulty].scoreMult;
    let pts = Math.round(e.scoreValue * diffMult);
    if (headshot) pts = Math.round(pts * 1.5);
    if (method === 'explosion') pts += 50;
    this.multiKillTimer = 3.4; this.multiKillCount++;
    let title = 'ELIMINATED', kind: MedalItem['kind'] = 'kill';
    if (method === 'melee') { title = 'KNIFE TAKEDOWN'; kind = 'melee'; }
    else if (method === 'explosion') { title = e.kind === 'juggernaut' ? 'JUGGERNAUT DOWN' : 'BLAST KILL'; kind = 'blast'; }
    else if (headshot) { title = 'HEADSHOT'; kind = 'headshot'; }
    if (this.multiKillCount === 2) { title = 'DOUBLE KILL'; pts += 80; kind = 'multi'; }
    else if (this.multiKillCount === 3) { title = 'TRIPLE KILL'; pts += 160; kind = 'multi'; }
    else if (this.multiKillCount >= 4) { title = 'CARNAGE'; pts += 250; kind = 'multi'; }
    if (this.streakCount > 0 && this.streakCount % 5 === 0) { const bonus = this.streakCount * 20; pts += bonus; this.addMedal(`${this.streakCount} KILL STREAK`, bonus, 'streak'); }
    this.score += pts; this.credits += pts;
    if (!this.newRecord && this.score > this.highScore) { this.newRecord = true; this.highScore = this.score; try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ } }
    this.addMedal(title, pts, kind);
    this.killFeed.unshift({ id: this.nextFeedId++, killer: 'YOU', weapon: weaponLabel, victim: e.label, headshot, playerInvolved: true });
    if (this.killFeed.length > 5) this.killFeed.pop();
    this.spawnLoot(e.pos, e.kind);
  }

  private addMedal(title: string, points: number, kind: MedalItem['kind']) {
    const id = this.nextFeedId++;
    this.medals.push({ id, title, points, kind });
    if (this.medals.length > 4) this.medals.shift();
    setTimeout(() => { this.medals = this.medals.filter((m) => m.id !== id); }, 1900);
  }

  private spawnLoot(pos: THREE.Vector3, kind: EnemyKind) {
    const spawnItem = (type: Pickup['kind'], ox: number, oz: number) => {
      if (this.pickups.length > 32) return;
      const g = new THREE.Group();
      if (type === 'ammo') {
        const b = new THREE.Mesh(boxGeo(0.32, 0.2, 0.22, 1), new THREE.MeshStandardMaterial({ color: 0x4b5636, roughness: 0.7 }));
        b.position.y = 0.1; g.add(b);
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.24), new THREE.MeshBasicMaterial({ color: 0xf5b942 }));
        s.position.y = 0.19; g.add(s);
      } else if (type === 'armor') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.05), new THREE.MeshStandardMaterial({ color: 0x3b8dd6, emissive: 0x134a80, emissiveIntensity: 0.7, roughness: 0.4 }));
        b.position.y = 0.18; b.rotation.x = 0.3; g.add(b);
      } else {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.26), new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.5 }));
        b.position.y = 0.1; g.add(b);
        const cm = new THREE.MeshBasicMaterial({ color: 0xd92323 });
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.05), cm); c1.position.y = 0.195;
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.16), cm); c2.position.y = 0.195;
        g.add(c1, c2);
      }
      const p = new THREE.Vector3(pos.x + ox, getGroundHeightAt(this.world, pos.x + ox, pos.z + oz, pos.y, 0.2), pos.z + oz);
      g.position.copy(p); this.scene.add(g);
      this.pickups.push({ kind: type, pos: p, mesh: g, life: 32, phase: Math.random() * 6 });
    };
    spawnItem('ammo', (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6);
    const r = Math.random();
    if (kind === 'juggernaut') { spawnItem('armor', 0.6, 0.2); spawnItem('armor', -0.6, -0.2); spawnItem('ammo', 0, 0.7); }
    else if (r < 0.34) spawnItem('armor', 0.5, -0.3);
    else if (r < 0.52) spawnItem('health', -0.5, 0.3);
  }

  private updatePickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt; p.phase += dt * 3;
      p.mesh.rotation.y = p.phase * 0.5;
      if (p.life <= 0) { this.scene.remove(p.mesh); this.pickups.splice(i, 1); continue; }
      if (Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < 1.45 && Math.abs(p.pos.y - this.pos.y) < 1.4) {
        if (p.kind === 'ammo') {
          for (let w = 0; w < WEAPONS.length; w++) this.reserve[w] = Math.min(WEAPONS[w].maxReserve, this.reserve[w] + Math.round(this.getMagSize(w) * (w === this.weaponIndex ? 1 : 0.35)));
          sound.pickup('ammo'); this.addPickupText('AMMO RESUPPLIED');
        } else if (p.kind === 'armor') {
          if (this.armor >= this.maxArmor) continue;
          const gain = Math.min(25, this.maxArmor - this.armor);
          this.armor += gain; sound.pickup('armor'); this.addPickupText(`ARMOR PLATE +${Math.round(gain)}`);
        } else {
          if (this.health >= this.maxHealth) continue;
          const gain = Math.min(40, this.maxHealth - this.health);
          this.health += gain; sound.pickup('health'); this.addPickupText(`STIM SHOT +${Math.round(gain)} HP`);
        }
        this.scene.remove(p.mesh); this.pickups.splice(i, 1);
      }
    }
    for (const s of this.supplyPoints) {
      if (s.cooldown > 0) continue;
      if (Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z) < 2.4 && Math.abs(s.pos.y - this.pos.y) < 2.5) {
        let needed = this.armor < this.maxArmor;
        for (let w = 0; w < WEAPONS.length; w++) if (this.reserve[w] < WEAPONS[w].maxReserve || this.mag[w] < this.getMagSize(w)) needed = true;
        if (!needed) continue;
        for (let w = 0; w < WEAPONS.length; w++) { this.reserve[w] = WEAPONS[w].maxReserve; this.mag[w] = this.getMagSize(w); }
        this.armor = this.maxArmor; s.cooldown = 40;
        sound.pickup('ammo'); this.addPickupText('SUPPLY CRATE — FULL AMMO & ARMOR');
      }
    }
  }

  private addPickupText(text: string) {
    const id = this.nextFeedId++;
    this.pickupsFeed.push({ id, text });
    if (this.pickupsFeed.length > 3) this.pickupsFeed.shift();
    setTimeout(() => { this.pickupsFeed = this.pickupsFeed.filter((p) => p.id !== id); }, 1800);
  }

  private completeLevel() {
    if (this.phase !== 'playing') return;
    this.matchWon = this.settings.selectedMode !== 'survival';
    const bonus = this.level * 200;
    this.score += bonus; this.credits += bonus + 150;
    sound.levelComplete();
    if (this.score > this.highScore) { this.highScore = this.score; try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ } }
    if (this.level >= this.bestLevel) { this.bestLevel = this.level + 1; try { localStorage.setItem(BESTLEVEL_KEY, String(this.bestLevel)); } catch { /* ignore */ } }
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 120);
    this.adsTarget = false; this.fireHeld = false; this.touchFireHeld = false; this.keys.clear();
    this.pendingBombs.forEach((b) => { if (b.ring) b.ring.visible = false; });
    this.pendingBombs = [];
    this.gadgets.clear();
    this.banner = null;
    this.setPhase('intermission');
  }

  private damagePlayer(amount: number, attackerPos: THREE.Vector3) {
    if (this.phase !== 'playing') return;
    this.lastHurtAt = this.clockTime;
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.45);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount * 0.012);
    sound.hurt();
    if (this.armor > 0) { const absorbed = Math.min(this.armor, amount); this.armor -= absorbed; amount -= absorbed; }
    if (amount > 0) this.health -= amount;
    const dx = attackerPos.x - this.pos.x, dz = attackerPos.z - this.pos.z;
    const rProj = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    const fProj = -(dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw));
    this.hurtDirs.push({ id: this.nextFeedId++, angle: Math.atan2(rProj, fProj), t: this.clockTime });
    if (this.hurtDirs.length > 6) this.hurtDirs.shift();
    if (this.health <= 0) { this.health = 0; this.triggerGameOver(); }
  }

  private triggerGameOver() {
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 150);
    this.fireHeld = false; this.touchFireHeld = false; this.adsTarget = false; this.keys.clear();
    if (this.score > this.highScore) { this.highScore = this.score; try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ } }
    if (this.level > this.bestLevel) { this.bestLevel = this.level; try { localStorage.setItem(BESTLEVEL_KEY, String(this.bestLevel)); } catch { /* ignore */ } }
    sound.explosion(0, 0);
    this.setPhase('gameover');
  }

  private onFlashbang(radius: number) {
    const c = this.camera.position;
    for (const e of this.enemies) {
      if (e.alive && e.pos.distanceTo(c) < radius) {
        (e as unknown as { resetReactionDelay: (sec: number) => void }).resetReactionDelay(4);
        
      }
    }
    if (this.flashbangBlind <= 0.01) this.addPickupText('FLASHBANG — ENEMIES STUNNED');
    this.flashScreen = Math.max(this.flashScreen, 0.35);
  }
  private onStim() {
    this.health = Math.min(this.maxHealth, this.health + 55);
    this.stimTimer = 8;
    sound.pickup('health');
    this.addPickupText('COMBAT STIM — +55 HP • SPEED & RECOIL BOOST');
  }
  private onUav() {
    this.uavTimer = 18 + 6 * this.upgradeRanks.recon;
    sound.radioBeep(3);
    this.addPickupText('RECON UAV ONLINE — ALL HOSTILES MARKED');
  }

  // ---------------- Explosions ----------------
  private damageBarrel(b: { hp: number; alive: boolean; pos: THREE.Vector3; mesh: THREE.Group; collider: { blocksMove: boolean; blocksBullet: boolean } }, dmg: number) {
    if (!b.alive) return;
    b.hp -= dmg;
    if (b.hp <= 0) {
      b.alive = false; b.mesh.visible = false; b.collider.blocksMove = false; b.collider.blocksBullet = false;
      const ep = b.pos.clone(); ep.y += 0.65;
      this.explodeAt(ep, 8.5, 340, true, true);
    }
  }
  private explodeAt(pos: THREE.Vector3, radius: number, maxDamage: number, fromPlayer: boolean, fromBarrel = false) {
    const overkill = this.settings.equippedPerk === 'overkill' ? 1.25 : 1;
    const actualR = radius * overkill;
    this.effects.explosion(pos, actualR);
    const distP = pos.distanceTo(this.camera.position);
    sound.explosion(distP, Math.atan2(pos.x - this.pos.x, pos.z - this.pos.z));
    this.flashWorldLight(pos, 45, 0xff8a2a, 0.32);
    this.shakeTrauma = Math.min(1.2, this.shakeTrauma + Math.max(0, 1.4 - distP * 0.045));
    if (distP < 24) this.flashScreen = Math.min(0.65, Math.max(this.flashScreen, 0.45 * (1 - distP / 24)));
    const tmpC = new THREE.Vector3();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.getChestWorld(tmpC);
      const d = Math.hypot(Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z), e.pos.y - pos.y);
      if (d > actualR) continue;
      const origin = new THREE.Vector3(pos.x, pos.y + 0.4, pos.z);
      if (!hasLineOfSight(this.world.colliders, origin, tmpC)) continue;
      const killed = e.takeDamage(maxDamage * (1 - (d / actualR) * 0.72), false, true);
      this.effects.impact(tmpC, new THREE.Vector3(0, 1, 0), 'flesh');
      if (killed) this.onEnemyKilled(e, false, fromBarrel ? 'BARREL' : 'EXPLOSIVE', 'explosion');
    }
    for (const b of this.world.barrels) {
      if (b.alive && Math.hypot(b.pos.x - pos.x, b.pos.z - pos.z) <= actualR * 0.92 && b.pos.distanceTo(pos) > 0.2) this.damageBarrel(b, 200);
    }
    const pd = Math.hypot(this.pos.x - pos.x, this.pos.z - pos.z);
    const totalD = Math.hypot(pd, this.pos.y - pos.y);
    if (totalD < actualR * 0.85 && hasLineOfSight(this.world.colliders, new THREE.Vector3(pos.x, pos.y + 0.4, pos.z), new THREE.Vector3(this.pos.x, this.pos.y + 1, this.pos.z))) {
      this.damagePlayer(maxDamage * (1 - totalD / (actualR * 0.85)) * (fromPlayer ? 0.38 : 0.65) * 0.5, pos);
    }
  }

  private updateGadgets(dt: number) {
    if (!this.gadgets) return;
    this.gadgets.update(dt, this.world, this.enemies, this.pos, this.camera.position, this.flashbangBlind > 0);
  }

  private updateExplosionsAndBombs(dt: number) {
    if (this.airstrikeActive) { this.airstrikeTimer -= dt; if (this.airstrikeTimer <= 0) this.airstrikeActive = false; }
    for (let i = this.pendingBombs.length - 1; i >= 0; i--) {
      const b = this.pendingBombs[i];
      b.impactTime -= dt;
      if (b.ring) {
        b.ring.rotation.y += dt * 2;
        (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(this.clockTime * 20) * 0.25;
      }
      if (!b.whistled && b.impactTime <= 1.05) { b.whistled = true; sound.whistle(); }
      if (b.impactTime <= 0) {
        if (b.ring) b.ring.visible = false;
        this.explodeAt(b.pos.clone(), 11.5, 520, false);
        this.pendingBombs.splice(i, 1);
      }
    }
    if (this.multiKillTimer > 0) { this.multiKillTimer -= dt; if (this.multiKillTimer <= 0) this.multiKillCount = 0; }
    if (this.hurtDirs.length > 0) this.hurtDirs = this.hurtDirs.filter((h) => this.clockTime - h.t <= 1.2);
    if (this.viewFlashTime > 0) {
      this.viewFlashTime -= dt;
      this.viewSprite.visible = true;
      const model = this.weaponModels[this.weaponIndex];
      const p = new THREE.Vector3(); model.muzzle.getWorldPosition(p);
      this.viewSprite.position.copy(p);
      const size = WEAPONS[this.weaponIndex].id === 'ax50' ? 0.55 : WEAPONS[this.weaponIndex].id === 'rpg' ? 0.7 : WEAPONS[this.weaponIndex].id === 'm4' ? 0.24 : 0.36;
      this.viewSprite.scale.set(size, size, 1);
      this.viewSprite.material.rotation = Math.random() * Math.PI * 2;
      this.viewFlashLight.position.copy(p).add(new THREE.Vector3(0, 0.05, 0.2));
      this.viewFlashLight.intensity = 7;
    } else if (this.viewSprite) { this.viewSprite.visible = false; this.viewFlashLight.intensity = 0; }
  }

  // ---------------- Radar & Compass ----------------
  private drawCompass() {
    const c = this.compassCanvas; if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let headingDeg = (Math.atan2(fx, -fz) * 180) / Math.PI;
    headingDeg = ((headingDeg % 360) + 360) % 360;
    const pxPerDeg = W / 140;
    ctx.fillStyle = 'rgba(8, 11, 14, 0.42)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const labels: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -90; d <= 450; d += 15) {
      let diff = d - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const x = W / 2 + diff * pxPerDeg;
      if (x < 8 || x > W - 8) continue;
      const norm = ((d % 360) + 360) % 360;
      if (labels[norm] !== undefined) {
        ctx.fillStyle = labels[norm] === 'N' ? '#f5b942' : '#e5e7eb';
        ctx.font = labels[norm].length === 1 ? '700 18px "Barlow Condensed", sans-serif' : '700 14px "Barlow Condensed", sans-serif';
        ctx.fillText(labels[norm], x, H * 0.38);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(x - 0.8, H * 0.14, 1.6, 7);
      }
    }
    const pingAll = this.uavTimer > 0 || this.settings.selectedMode === 'domination' || this.settings.selectedMode === 'extraction';
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (!pingAll && d > 28 && this.settings.selectedMode === 'survival' && this.levelKills < getLevelInfo(this.level).target - 4) continue;
      let bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
      bearing = ((bearing % 360) + 360) % 360;
      let diff = bearing - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const x = W / 2 + Math.max(-W / 2 + 8, Math.min(W / 2 - 8, diff * pxPerDeg));
      ctx.fillStyle = e.kind === 'juggernaut' ? '#ff5a1f' : '#ef4444';
      ctx.beginPath(); ctx.moveTo(x, H - 10); ctx.lineTo(x - 4, H - 3); ctx.lineTo(x + 4, H - 3); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#f5b942';
    ctx.beginPath(); ctx.moveTo(W / 2, H - 1); ctx.lineTo(W / 2 - 5, H - 8); ctx.lineTo(W / 2 + 5, H - 8); ctx.closePath(); ctx.fill();
  }

  private drawRadar() {
    const c = this.radarCanvas; if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const S = c.width, cx = S / 2, cy = S / 2, R = S / 2 - 4;
    const range = 50 + 10 * this.upgradeRanks.recon;
    const scale = R / range;
    ctx.clearRect(0, 0, S, S);
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.closePath();
    ctx.fillStyle = 'rgba(10, 15, 18, 0.62)'; ctx.fill(); ctx.clip();
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    const toU = (dx: number, dz: number) => dx * cos - dz * sin;
    const toV = (dx: number, dz: number) => dx * sin + dz * cos;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
    for (const rr of [R * 0.35, R * 0.7]) { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

    ctx.fillStyle = 'rgba(150, 165, 175, 0.2)';
    ctx.strokeStyle = 'rgba(190, 205, 215, 0.22)';
    for (const b of this.radarBuildings) {
      ctx.save();
      ctx.translate(cx + toU(b.x - this.pos.x, b.z - this.pos.z) * scale, cy + toV(b.x - this.pos.x, b.z - this.pos.z) * scale);
      ctx.rotate(-this.yaw);
      ctx.fillRect(-b.w * scale * 0.5, -b.d * scale * 0.5, b.w * scale, b.d * scale);
      ctx.restore();
    }
    // Objectives
    (this.world.objectives || []).forEach((o, i) => {
      const u = toU(o.x - this.pos.x, o.z - this.pos.z) * scale, v = toV(o.x - this.pos.x, o.z - this.pos.z) * scale;
      if (Math.hypot(u, v) > R - 8) return;
      ctx.fillStyle = this.settings.selectedMode === 'domination' ? (this.zoneOwners[i] === 'friendly' ? '#38bdf8' : this.zoneOwners[i] === 'enemy' ? '#ef4444' : '#f59e0b') : '#22c55e';
      ctx.font = 'bold 13px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String.fromCharCode(65 + i), cx + u, cy + v);
    });
    // Supply crates
    for (const s of this.supplyPoints) {
      const u = Math.max(-R + 6, Math.min(R - 6, toU(s.pos.x - this.pos.x, s.pos.z - this.pos.z) * scale));
      const v = Math.max(-R + 6, Math.min(R - 6, toV(s.pos.x - this.pos.x, s.pos.z - this.pos.z) * scale));
      ctx.fillStyle = s.cooldown <= 0 ? '#38bdf8' : 'rgba(56,189,248,0.35)';
      ctx.fillRect(cx + u - 3.5, cy + v - 3.5, 7, 7);
    }
    // Friendlies
    for (const a of this.friendlies) {
      if (!a.alive) continue;
      const u = toU(a.pos.x - this.pos.x, a.pos.z - this.pos.z) * scale, v = toV(a.pos.x - this.pos.x, a.pos.z - this.pos.z) * scale;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.arc(cx + u, cy + v, 4, 0, Math.PI * 2); ctx.fill();
    }
    // Enemies (UAV reveals all)
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      let u = toU(dx, dz) * scale, v = toV(dx, dz) * scale;
      if (d > range && this.uavTimer <= 0) continue;
      const ds = Math.hypot(u, v);
      if (ds > R - 7) { u = (u / ds) * (R - 7); v = (v / ds) * (R - 7); }
      const size = e.kind === 'juggernaut' ? 5.5 : 4;
      ctx.save(); ctx.translate(cx + u, cy + v); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = e.kind === 'juggernaut' ? '#fb923c' : '#ef4444';
      ctx.fillRect(-size / 2, -size / 2, size, size); ctx.restore();
    }
    // View cone + player arrow
    const fovRad = (this.camera.fov * Math.PI) / 180;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, -Math.PI / 2 - fovRad * 0.5, -Math.PI / 2 + fovRad * 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#0b0f12'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx - 5, cy + 5); ctx.lineTo(cx, cy + 2.5); ctx.lineTo(cx + 5, cy + 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = this.uavTimer > 0 ? '#38bdf8' : 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f5b942'; ctx.font = 'bold 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + toU(0, -1) * (R + 2), cy + toV(0, -1) * (R + 2));
  }

  // ---------------- HUD Snapshot ----------------
  public emitHud() {
    const info = getLevelInfo(this.level);
    const i = this.weaponIndex;
    const mode = this.settings.selectedMode;
    const obj: ObjectiveInfo = {
      label: mode === 'survival' ? `WAVE ${this.level}` : mode === 'team_deathmatch' ? 'FIRST TO 50' : mode === 'domination' ? 'CONTROL POINTS' : 'EXTRACTION LZ',
      progress: mode === 'domination' ? this.dominationScore : mode === 'extraction' ? this.dominationScore : mode === 'team_deathmatch' ? this.kills : this.levelKills,
      max: mode === 'domination' ? 300 : mode === 'extraction' ? 250 : mode === 'team_deathmatch' ? 50 : info.target,
      friendlyScore: this.kills + this.friendlyKills,
      enemyScore: this.enemyTeamScore,
      zones: mode === 'domination' && this.world.objectives ? this.world.objectives.map((o, idx) => ({ id: String.fromCharCode(65 + idx), x: o.x, z: o.z, owner: this.zoneOwners[idx], contested: this.zoneContested[idx] })) : undefined,
      status: this.uavTimer > 0 ? `UAV ${Math.ceil(this.uavTimer)}s` : this.stimTimer > 0 ? `STIM ${Math.ceil(this.stimTimer)}s` : undefined,
    };
    const snap: HudSnapshot = {
      phase: this.phase, score: Math.round(this.score), credits: Math.round(this.credits),
      highScore: Math.max(this.highScore, Math.round(this.score)), bestLevel: Math.max(this.bestLevel, this.level),
      kills: this.kills, headshots: this.headshots, shotsFired: this.shotsFired, shotsHit: this.shotsHit,
      level: this.level, levelName: info.name, levelSub: info.subtitle,
      levelKills: Math.min(info.target, this.levelKills), levelTarget: info.target,
      enemiesAlive: this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0),
      timeElapsed: this.timeElapsed, health: Math.ceil(this.health), maxHealth: this.maxHealth,
      armor: Math.ceil(this.armor), maxArmor: this.maxArmor,
      weaponIndex: i, weaponMag: [...this.mag], weaponMagSize: WEAPONS.map((_, idx) => this.getMagSize(idx)), weaponReserve: [...this.reserve],
      reloading: this.reloading, reloadProgress: this.reloading ? Math.min(1, this.reloadTimer / this.reloadDuration) : 0,
      gadgetCounts: { ...this.gadgetCounts },
      isADS: this.adsTarget && this.adsAmount > 0.5,
      scopeActive: this.isScopeOverlay() || (!!WEAPONS[i].scopeOverlay && this.adsAmount > 0.55),
      isCrouching: this.isCrouching, isSprinting: this.isSprinting, laserOn: this.laserOn,
      streak: this.airstrikeCharge, streakReady: this.airstrikeCharge >= 5 && !this.airstrikeActive,
      airstrikeActive: this.airstrikeActive, uavActive: this.uavTimer > 0, stimActive: this.stimTimer > 0,
      hitmarkerId: this.hitmarkerId, hitmarkerType: this.hitmarkerType, hitmarkerTime: this.clockTime - this.hitmarkerTime,
      medals: [...this.medals], killFeed: [...this.killFeed], pickups: [...this.pickupsFeed],
      banner: this.banner, hurtDir: this.hurtDirs.map((d) => ({ id: d.id, angle: d.angle })),
      levelStats: { scoreEarned: this.score - this.levelStartScore, kills: this.kills - this.levelStartKills, headshots: this.headshots - this.levelStartHeads },
      newRecord: this.newRecord, isTouch: this.isTouch,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      crosshairSpread: this.getCrosshairSpreadPx(), fps: this.fps, mode, map: this.settings.selectedMap,
      objective: obj, matchWon: this.matchWon, flashbangBlind: this.flashbangBlind,
    };
    this.cb.onHud(snap);
  }
  public getCrosshairSpreadPx(): number {
    const spec = WEAPONS[this.weaponIndex];
    const spread = THREE.MathUtils.lerp(spec.spreadHip, spec.spreadAds, this.adsAmount) * (this.playerMoveSpeed > 2 ? 1.3 : 1);
    return 6 + spread * 1100;
  }
}
