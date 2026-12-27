import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { AfterimagePass } from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import { AttachmentSpec, applyAttachments, describeAttachments, defaultAttachments } from './attachments';
import { DEFAULT_BODY_ARMOR, computeBodyArmor, bodyArmorLabel } from './armor';
import { createDepthTarget, VisionPass } from './postfx';
import { DEFAULT_SETTINGS, DIFFICULTIES, DifficultyId, GamePhase, GameSettings, getLevelInfo, HudSnapshot, KillFeedItem, MedalItem, UPGRADES, UpgradeId, WEAPONS, WeaponId, WeaponSpec } from './types';
import { TextureSet, createSpriteTextures, boxGeo, createEnvironmentMap, applyEnvToMaterials } from './textures';
import { buildWeaponModel, WeaponModel } from './weapons';
import { buildMapWorld } from './maps';
import { GADGETS, GAME_MODES, GUN_GAME_LADDER, LETHALS, MAPS, DEFAULT_CUSTOM, DEFAULT_LOADOUT, Customization, GameMode, Loadout, MapId, PerkId } from './content';
import { WorldData, raycastWorld, resolvePlayerCollision, getGroundHeightAt, hasLineOfSight, isCircleBlocked } from './world';
import { EffectsManager } from './effects';
import { Enemy, EnemyContext, EnemyKind } from './enemies';
import { sound } from './audio';

export interface EngineCallbacks {
  onHud: (h: HudSnapshot) => void;
  onPhase: (p: GamePhase) => void;
}

interface Grenade {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  timer: number;
  mesh: THREE.Group;
  bounceCd: number;
  kind: 'frag' | 'semtex' | 'molotov' | 'flash';
  stuck: boolean;
}

interface Sentry {
  group: THREE.Group;
  head: THREE.Group;
  pos: THREE.Vector3;
  t: number;
  cd: number;
}

interface FireZone {
  pos: THREE.Vector3;
  t: number;
  r: number;
  tick: number;
}

export interface StartConfig {
  difficulty: DifficultyId;
  mode: GameMode;
  map: MapId;
  loadout: Loadout;
  custom: Customization;
}

interface Pickup {
  kind: 'ammo' | 'armor' | 'health';
  pos: THREE.Vector3;
  mesh: THREE.Group;
  life: number;
  phase: number;
}

interface SupplyPoint {
  pos: THREE.Vector3;
  mesh: THREE.Group;
  glowMat: THREE.MeshStandardMaterial;
  cooldown: number;
}

interface FlashLightSlot {
  light: THREE.PointLight;
  time: number;
  maxTime: number;
}

interface PendingBomb {
  pos: THREE.Vector3;
  impactTime: number;
  whistled: boolean;
  ring: THREE.Mesh | null;
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uHurt: { value: 0 },
    uFlash: { value: 0 },
    uVignette: { value: 0.3 },
    uSpeed: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uHurt;
    uniform float uFlash;
    uniform float uVignette;
    uniform float uSpeed;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 center = uv - 0.5;
      float r2 = dot(center, center);

      // Subtle edge chromatic aberration (stronger when hurt / sprinting)
      float ca = (0.0012 + uHurt * 0.006 + uSpeed * 0.006) * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + center * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - center * ca).b;

      // Cinematic warm/cool grade & slight desaturation
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, 1.06);
      // cool shadows, warm highlights
      vec3 shadowTint = vec3(0.88, 0.95, 1.12);
      vec3 highTint = vec3(1.06, 1.0, 0.88);
      float lumT = clamp((lum - 0.1) / 0.6, 0.0, 1.0);
      col *= mix(shadowTint, highTint, smoothstep(0.15, 0.85, lumT));
      col *= vec3(1.04, 1.01, 0.95);

      // Vignette
      float vig = smoothstep(0.85, 0.18, r2 * 2.2);
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Hurt red edge pulse
      float hurtEdge = smoothstep(0.35, 1.1, sqrt(r2) * 2.0);
      col = mix(col, vec3(0.62, 0.03, 0.02), hurtEdge * uHurt * 0.85);
      col = mix(col, col * vec3(1.15, 0.82, 0.8), uHurt * 0.4);

      // Flash
      col = mix(col, vec3(1.0, 0.95, 0.85), clamp(uFlash, 0.0, 1.0));

      // Fine film grain
      float grain = (rand(uv * 900.0 + uTime * 13.7) - 0.5) * 0.024;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

const SETTINGS_KEY = 'blacksite_settings_v1';
const HIGHSCORE_KEY = 'blacksite_highscore_v1';
const BESTLEVEL_KEY = 'blacksite_bestlevel_v1';
const XP_KEY = 'blacksite_xp_v1';

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: GameSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function getSavedSettings(): GameSettings {
  return loadSavedSettings();
}

function autoTouch(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  return !!(coarse || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) < 900));
}

export class GameEngine {
  private mapId: MapId = 'alrashid';
  private mode: GameMode = 'survival';
  private loadout: Loadout = { slots: [...DEFAULT_LOADOUT.slots] as Loadout['slots'], perks: [...DEFAULT_LOADOUT.perks], gadget: DEFAULT_LOADOUT.gadget, lethal: DEFAULT_LOADOUT.lethal, attachments: DEFAULT_LOADOUT.attachments.map((a) => ({ ...a })) };
  private custom: Customization = { ...DEFAULT_CUSTOM };
  private slotWeapons: number[] = [0, 2, 9];
  private perkSet = new Set<PerkId>();
  private envCache = new Map<MapId, THREE.Texture>();
  private modeTimeLeft = 0;
  private gunGameStep = 0;
  private endReason: 'kia' | 'timeup' | 'victory' = 'kia';
  private xpGained = 0;
  private totalXp = 0;
  private xpCommitted = false;
  private gadgetUses = 0;
  private gadgetCd = 0;
  private stimTimer = 0;
  private uavTimer = 0;
  private stunFlash = 0;
  private sentries: Sentry[] = [];
  private fireZones: FireZone[] = [];
  private grenMats: Record<string, THREE.MeshStandardMaterial> = {};
  private zoneName = '';
  private zoneToastId = 0;
  private zoneTimer = 0;
  private mapOpen = false;
  private mapCanvas: HTMLCanvasElement | null = null;
  private allowForce = false;
  private lastCfg?: StartConfig;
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
  private depthRT!: THREE.WebGLRenderTarget;
  private visionPass!: VisionPass;
  private motionPass!: AfterimagePass;
  private activeAttachments: Record<number, AttachmentSpec> = {};
  private bodyArmor = computeBodyArmor(DEFAULT_BODY_ARMOR);

  private world!: WorldData;
  private effects!: EffectsManager;
  private texRef!: TextureSet;
  private viewSprite!: THREE.Sprite;
  private weaponModels: WeaponModel[] = [];
  private viewRoot!: THREE.Group;
  private viewFlashLight!: THREE.PointLight;
  private flashLights: FlashLightSlot[] = [];
  private flashCursor = 0;

  private laserLine!: THREE.Mesh;
  private laserDot!: THREE.Mesh;
  private grenades: Grenade[] = [];
  private pickups: Pickup[] = [];
  private supplyPoints: SupplyPoint[] = [];
  private pendingBombs: PendingBomb[] = [];
  private bombRingsPool: THREE.Mesh[] = [];

  public settings: GameSettings;
  public phase: GamePhase = 'menu';
  public difficulty: DifficultyId = 'regular';
  public isTouch = false;

  // Player physics
  private pos = new THREE.Vector3(0, 0, 26);
  private vel = new THREE.Vector3();
  private yaw = 0; // facing north (-Z) initially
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

  // Weapons state
  private weaponIndex = 0;
  private lastWeaponIndex = 0;
  private mag = WEAPONS.map((w) => w.magSize);
  private reserve = WEAPONS.map((w) => Math.round(w.maxReserve * 0.65));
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
  private rightMouseHeld = false;
  private fireHeld = false;
  private touchFireHeld = false;
  private secondFireHeld = false;
  // Adaptive resolution (frame-rate protection)
  private resolutionScale = 1;
  private frameAvg = 1 / 60;
  private perfTimer = 0;
  private crosshairSpread = 6;
  private semiTriggerReady = true;
  private recoilPool = 0;
  private lastShotAt = -10;
  private kickZ = 0;
  private kickPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private gunPos = new THREE.Vector3();
  private grenadesCount = 3;
  private maxGrenades = 3;
  private laserOn = true;
  private upgradeRanks: Record<UpgradeId, number> = { damage: 0, mags: 0, reload: 0, armor: 0, speed: 0, grenades: 0 };

  // Input
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0; // -1 forward, +1 back
  private touchSprint = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hasMousePos = false;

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
  private streakCount = 0; // for streak medals
  private airstrikeCharge = 0; // 5 kills -> airstrike ready
  private airstrikeActive = false;
  private airstrikeTimer = 0;
  private multiKillCount = 0;
  private multiKillTimer = 0;
  private timeElapsed = 0;
  private levelStartScore = 0;
  private levelStartKills = 0;
  private levelStartHeads = 0;

  // HUD & feedback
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

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private clockTime = 0;
  private hudTimer = 0;
  private disposed = false;
  private suppressPointerPause = false;
  private resizeObserver: ResizeObserver | null = null;

  // Temp vectors (avoid per-frame allocations in hot paths)
  private _v1 = new THREE.Vector3();
  private _v2 = new THREE.Vector3();

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.cb = callbacks;
    this.settings = loadSavedSettings();
    // Auto default quality for mobile devices
    const autoTouchDevice = autoTouch();
    if (!localStorage.getItem(SETTINGS_KEY) && autoTouchDevice) {
      this.settings.quality = 'medium';
      this.settings.fov = 76;
    }
    this.isTouch = this.settings.touchMode === 'on' || (this.settings.touchMode === 'auto' && autoTouchDevice);
    try { this.highScore = parseInt(localStorage.getItem(HIGHSCORE_KEY) || '0', 10) || 0; } catch { /* ignore */ }
    try { this.bestLevel = parseInt(localStorage.getItem(BESTLEVEL_KEY) || '0', 10) || 0; } catch { /* ignore */ }
    try { this.totalXp = parseInt(localStorage.getItem(XP_KEY) || '0', 10) || 0; } catch { /* ignore */ }

    const q = this.settings.quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.getBasePixelRatio());
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, this.aspect(), 0.08, 900);
    this.camera.rotation.order = 'YXZ';

    this.wScene = new THREE.Scene();
    this.wCamera = new THREE.PerspectiveCamera(60, this.aspect(), 0.015, 20);
  }

  public async init(onProgress?: (p: number) => void) {
    const q = this.settings.quality;
    // Texture loading happens before constructing world; we lazily bind world after textures load
    const texModule = await import('./textures');
    const tex: TextureSet = await texModule.loadTextureSet(this.renderer, (p) => onProgress?.(p * 0.85));
    if (this.disposed) return;
    this.texRef = tex;

    onProgress?.(0.88);
    this.envCache.set('alrashid', tex.envMap as THREE.Texture);
    this.loadMap('alrashid');

    // Viewmodel scene lighting
    const wHemi = new THREE.HemisphereLight(0xbcd0e8, 0x4a3a28, 0.5);
    this.wScene.add(wHemi);
    const wKey = new THREE.DirectionalLight(0xffc98f, 1.9);
    wKey.position.set(2.2, 2.2, -0.8);
    this.wScene.add(wKey);
    const wRim = new THREE.DirectionalLight(0x8fc4ff, 1.3);
    wRim.position.set(-2.0, 1.2, 1.5);
    this.wScene.add(wRim);
    this.wScene.environment = tex.envMap;
    this.wScene.environmentIntensity = 0.42;

    this.viewRoot = new THREE.Group();
    this.wScene.add(this.viewRoot);

    this.rebuildWeapons();

    // Viewmodel muzzle flash mesh (attached to current weapon muzzle dynamically via per-model or position update)
    const spriteMat = new THREE.SpriteMaterial({ map: createSpriteTextures().muzzle, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.viewSprite = new THREE.Sprite(spriteMat);
    this.viewSprite.visible = false;
    this.wScene.add(this.viewSprite);

    this.viewFlashLight = new THREE.PointLight(0xffb85c, 0, 5, 2);
    this.wScene.add(this.viewFlashLight);

    // Post-processing composer with MSAA on High
    const pr = this.getPixelRatio();
    const w = Math.max(2, Math.floor((this.container.clientWidth || window.innerWidth) * pr));
    const h = Math.max(2, Math.floor((this.container.clientHeight || window.innerHeight) * pr));
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: q === 'ultra' ? Math.min(8, this.renderer.capabilities.maxSamples) : q === 'high' ? 4 : 0,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);

    this.worldPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.worldPass);

    this.weaponPass = new RenderPass(this.wScene, this.wCamera);
    this.weaponPass.clear = false;
    this.weaponPass.clearDepth = true;
    this.composer.addPass(this.weaponPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.55, 0.86);
    this.bloomPass.enabled = q !== 'low';
    this.composer.addPass(this.bloomPass);

    // --- Motion blur (frame-image accumulation) ---
    this.motionPass = new AfterimagePass(0.72);
    this.motionPass.enabled = this.settings.motionBlur && q !== 'low';
    this.composer.addPass(this.motionPass);

    // --- Ray-traced soft shadows + DOF (screen-space full-screen pass on shared depth RT) ---
    const cw = Math.max(2, Math.floor((this.container.clientWidth || window.innerWidth) * pr));
    const ch = Math.max(2, Math.floor((this.container.clientHeight || window.innerHeight) * pr));
    this.depthRT = createDepthTarget(cw, ch);
    this.visionPass = new VisionPass(this.depthRT);
    this.visionPass.enabled = (this.settings.rayTracing || this.settings.depthOfField) && q !== 'low';
    this.visionPass.renderToScreen = false;
    this.composer.addPass(this.visionPass);

    const outPass = new OutputPass();
    this.composer.addPass(outPass);

    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);

    if (this.disposed) return;
    this.bindEvents();
    this.setPositionToMenuCam();
    onProgress?.(1);

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private getBasePixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    if (this.settings.quality === 'ultra') return Math.min(dpr, 1.75);
    if (this.settings.quality === 'high') return Math.min(dpr, 1.4);
    if (this.settings.quality === 'medium') return Math.min(dpr, 1.1);
    return 1;
  }

  // Effective pixel ratio = capped base x adaptive scale (auto-tuned to keep stable frame rate)
  private getPixelRatio(): number {
    return this.getBasePixelRatio() * this.resolutionScale;
  }

  private applyPixelRatio() {
    const pr = this.getPixelRatio();
    this.renderer.setPixelRatio(pr);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
  }

  private aspect(): number {
    const w = this.container.clientWidth || window.innerWidth || 16;
    const h = this.container.clientHeight || window.innerHeight || 9;
    return w / h;
  }

  public getWorld() {
    return this.world;
  }

  public setRadarCanvas(c: HTMLCanvasElement | null) { this.radarCanvas = c; }
  public setCompassCanvas(c: HTMLCanvasElement | null) { this.compassCanvas = c; }

  private setupSupplyCrates() {
    for (const loc of this.world.ammoCrates) {
      const g = new THREE.Group();
      g.position.copy(loc);
      const base = new THREE.Mesh(boxGeo(1.05, 0.56, 0.65, 1), new THREE.MeshStandardMaterial({ color: 0x3c4935, roughness: 0.65, metalness: 0.3 }));
      base.position.y = 0.28;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x18c8f0, emissiveIntensity: 2.2, roughness: 0.3 });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.06, 0.68), glowMat);
      stripe.position.y = 0.48;
      g.add(stripe);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.62), new THREE.MeshStandardMaterial({ color: 0x2d3829, roughness: 0.7 }));
      lid.position.y = 0.58;
      g.add(lid);
      this.scene.add(g);
      this.supplyPoints.push({ pos: loc.clone(), mesh: g, glowMat, cooldown: 0 });
    }
  }

  // ---------------- Public game flow controls ----------------

  public startGame(cfg: StartConfig) {
    sound.init();
    sound.resume();
    this.lastCfg = cfg;
    this.difficulty = cfg.difficulty;
    this.mode = cfg.mode;
    this.clearEnemies();
    this.clearTransientEntities();
    const attachmentsChanged = JSON.stringify(cfg.loadout.attachments) !== JSON.stringify(this.loadout.attachments);
    this.loadout = { slots: [...cfg.loadout.slots] as Loadout['slots'], perks: [...cfg.loadout.perks].slice(0, 3), gadget: cfg.loadout.gadget, lethal: cfg.loadout.lethal, attachments: (cfg.loadout.attachments ?? DEFAULT_LOADOUT.attachments).map((a) => ({ ...a })) };
    const customChanged = JSON.stringify(cfg.custom) !== JSON.stringify(this.custom);
    this.custom = { ...cfg.custom };
    const mapChanged = cfg.map !== this.mapId;
    if (mapChanged) this.loadMap(cfg.map);
    if (mapChanged || customChanged || attachmentsChanged) this.rebuildWeapons();
    this.perkSet = new Set(this.loadout.perks);
    this.xpGained = 0;
    this.xpCommitted = false;
    this.endReason = 'kia';
    this.modeTimeLeft = this.mode === 'blitz' ? 180 : 0;
    this.gunGameStep = 0;
    this.mapOpen = false;
    this.stimTimer = 0;
    this.uavTimer = 0;
    this.stunFlash = 0;
    this.gadgetCd = 0;

    this.score = 0;
    this.credits = 0;
    this.newRecord = false;
    this.kills = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.timeElapsed = 0;
    this.upgradeRanks = { damage: 0, mags: 0, reload: 0, armor: 0, speed: 0, grenades: 0 };
    this.bodyArmor = computeBodyArmor(this.custom.armor);
    const baseArmor = this.mode === 'hardcore' ? 25 : 50;
    this.maxArmor = Math.min(200, baseArmor + this.bodyArmor.points);
    this.maxHealth = 100 + (this.perkSet.has('toughskin') ? 25 : 0);
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    // compute per-weapon adjusted specs (attachments applied)
    this.activeAttachments = {};
    for (let i = 0; i < WEAPONS.length; i++) {
      this.activeAttachments[i] = this.attachmentsForWeapon(WEAPONS[i].id);
    }
    this.maxGrenades = this.lethalBase();
    this.grenadesCount = this.maxGrenades;
    this.airstrikeCharge = 0;
    this.airstrikeActive = false;
    this.pendingBombs.forEach((b) => { if (b.ring) b.ring.visible = false; });
    this.pendingBombs = [];
    this.streakCount = 0;

    for (let i = 0; i < WEAPONS.length; i++) {
      this.mag[i] = this.getMagSize(i);
      this.reserve[i] = WEAPONS[i].maxReserve;
    }
    if (this.mode === 'gungame') {
      this.slotWeapons = [Math.max(0, WEAPONS.findIndex((w) => w.id === GUN_GAME_LADDER[0]))];
    } else {
      this.slotWeapons = this.loadout.slots.map((id) => WEAPONS.findIndex((w) => w.id === id)).filter((i) => i >= 0);
      if (this.slotWeapons.length === 0) this.slotWeapons = [0];
    }
    this.weaponIndex = this.slotWeapons[0];
    this.lastWeaponIndex = this.slotWeapons[1] ?? this.slotWeapons[0];
    this.weaponModels.forEach((wm, i) => { wm.group.visible = i === this.weaponIndex; });
    this.gunPos.copy(this.weaponModels[this.weaponIndex].hipPos);
    this.reloading = false;
    this.adsTarget = false;
    this.adsAmount = 0;

    this.pos.copy(this.world.playerStart);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.crouchToggled = false;
    this.isCrouching = false;
    this.hurtFlash = 0;
    this.flashScreen = 0;

    this.medals = [];
    this.killFeed = [];
    this.pickupsFeed = [];
    this.hurtDirs = [];

    this.beginLevel(1);
    this.setPhase('playing');
    this.requestLockIfNeeded();
  }

  private beginLevel(level: number) {
    this.level = level;
    const info = getLevelInfo(level);
    this.levelKills = 0;
    this.spawnedCount = 0;
    this.spawnTimer = 0.4;
    this.levelIntroTimer = 1.0;
    this.levelStartScore = this.score;
    this.levelStartKills = this.kills;
    this.levelStartHeads = this.headshots;
    if (this.mode === 'survival' || this.mode === 'hardcore') {
      this.banner = { id: this.bannerId++, title: `LEVEL ${String(level).padStart(2, '0')} — ${info.name}`, sub: info.subtitle };
    } else {
      const md = GAME_MODES[this.mode];
      this.banner = { id: this.bannerId++, title: md.name, sub: md.tagline };
    }
    sound.radioBeep(2);

    // Full resupply on entering level
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    this.grenadesCount = this.maxGrenades;
    this.gadgetUses = GADGETS.find((g) => g.id === this.loadout.gadget)!.uses;
    for (let i = 0; i < WEAPONS.length; i++) {
      this.mag[i] = this.getMagSize(i);
      this.reserve[i] = WEAPONS[i].maxReserve;
    }
    this.reloading = false;
    this.adsTarget = false;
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

    if (id === 'armor') {
      this.maxArmor = 50 + 25 * this.upgradeRanks.armor;
      this.armor = this.maxArmor;
    } else if (id === 'mags') {
      for (let i = 0; i < WEAPONS.length; i++) this.mag[i] = this.getMagSize(i);
    } else if (id === 'grenades') {
      this.maxGrenades = this.lethalBase() + 2 * this.upgradeRanks.grenades;
      this.grenadesCount = this.maxGrenades;
    }
    sound.pickup('ammo');
    this.emitHud();
    return true;
  }

  public getUpgradeRanks(): Record<UpgradeId, number> {
    return this.upgradeRanks;
  }

  public getUpgradeCost(id: UpgradeId): number {
    const def = UPGRADES.find((u) => u.id === id)!;
    return Math.round((def.baseCost * (1 + this.upgradeRanks[id] * 0.5)) / 10) * 10;
  }

  public pause() {
    if (this.phase !== 'playing') return;
    this.fireHeld = false;
    this.touchFireHeld = false;
    this.secondFireHeld = false;
    this.rightMouseHeld = false;
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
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
    if (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'intermission') { this.endReason = 'kia'; this.commitXp(); }
    this.mapOpen = false;
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 100);
    this.clearEnemies();
    this.clearTransientEntities();
    this.phase = 'menu';
    this.setPhase('menu');
    this.setPositionToMenuCam();
  }

  public restartCurrentMission() {
    if (this.lastCfg) this.startGame(this.lastCfg);
  }

  private setPhase(p: GamePhase) {
    this.phase = p;
    this.cb.onPhase(p);
    this.emitHud();
  }

  public updateSettings(patch: Partial<GameSettings>) {
    const prevQ = this.settings.quality;
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    sound.setVolume(this.settings.volume);
    if (patch.motionBlur !== undefined && this.motionPass) this.motionPass.enabled = this.settings.motionBlur && this.settings.quality !== 'low';
    if (patch.rayTracing !== undefined || patch.depthOfField !== undefined) {
      const q = this.settings.quality;
      if (this.visionPass) this.visionPass.enabled = (this.settings.rayTracing || this.settings.depthOfField) && q !== 'low';
    }

    if (patch.touchMode !== undefined) {
      this.isTouch = patch.touchMode === 'on' || (patch.touchMode === 'auto' && autoTouch());
    }
    if (prevQ !== this.settings.quality && this.world) {
      const q = this.settings.quality;
      this.resolutionScale = 1;
      this.applyPixelRatio();
      this.renderer.shadowMap.enabled = q !== 'low';
      this.world.sunLight.castShadow = q !== 'low';
      const smSize = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
      if (this.world.sunLight.shadow.mapSize.x !== smSize) {
        this.world.sunLight.shadow.mapSize.set(smSize, smSize);
        if (this.world.sunLight.shadow.map) {
          this.world.sunLight.shadow.map.dispose();
          this.world.sunLight.shadow.map = null;
        }
      }
      this.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = (o as THREE.Mesh).material;
          if (m && !Array.isArray(m)) m.needsUpdate = true;
        }
      });
      this.bloomPass.enabled = q !== 'low';
      this.onResize();
    }
  }

  public applyCameraSensitivity() {
    // recalculates on pointer move
  }

  // ---------------- Input API (used by keyboard/mouse and TouchControls) ----------------

  public setTouchMove(x: number, y: number, sprint = false) {
    this.touchMoveX = x;
    this.touchMoveY = y;
    this.touchSprint = sprint;
  }

  public addLook(dxPixels: number, dyPixels: number, isTouch: boolean) {
    if (this.phase !== 'playing') return;
    const sens = isTouch
      ? 0.0042 * this.settings.touchSensitivity
      : 0.0021 * this.settings.sensitivity;
    // Scale down sensitivity when zoomed in (sniper / ADS) so tracking feels natural
    const zoomScale = this.camera.fov / this.settings.fov;
    this.yaw -= dxPixels * sens * zoomScale;
    this.pitch -= dyPixels * sens * zoomScale * (this.settings.invertY ? -1 : 1);
    this.pitch = Math.max(-1.48, Math.min(1.48, this.pitch));
    this.swayX = Math.max(-1, Math.min(1, this.swayX + dxPixels * 0.004));
    this.swayY = Math.max(-1, Math.min(1, this.swayY + dyPixels * 0.004));
  }

  public setFireHeld(held: boolean, fromTouch = false) {
    sound.init();
    if (fromTouch) {
      this.touchFireHeld = held;
      if (held) this.semiTriggerReady = true;
    } else {
      if (held && !this.fireHeld) this.semiTriggerReady = true;
      this.fireHeld = held;
    }
  }

  public touchFirePress() {
    sound.init();
    this.touchFireHeld = true;
    this.semiTriggerReady = true;
    this.tryFire(true);
  }

  // Secondary trigger: hold to aim down sights and fire that way (semi-respecting).
  public secondFirePress() {
    sound.init();
    this.semiTriggerReady = true;
    this.secondFireHeld = true;
    this.adsTarget = true;
    this.tryFire(true);
  }

  public secondFireRelease() {
    this.secondFireHeld = false;
    this.adsTarget = false;
  }

  public setAdsTarget(target: boolean) {
    this.adsTarget = target;
  }

  public toggleAds() {
    if (this.reloading) this.adsTarget = false;
    else this.adsTarget = !this.adsTarget;
  }

  public triggerJump() {
    if (this.phase !== 'playing') return;
    if (this.onGround) {
      this.vel.y = 7.6;
      this.onGround = false;
      this.crouchToggled = false;
    }
  }

  public toggleCrouch() {
    if (this.phase !== 'playing') return;
    this.crouchToggled = !this.crouchToggled;
  }

  public switchWeapon(index: number) {
    if (this.phase !== 'playing') return;
    if (index < 0 || index >= WEAPONS.length || index === this.weaponIndex) return;
    if (this.mode === 'gungame' && !this.allowForce) return;
    this.lastWeaponIndex = this.weaponIndex;
    this.weaponIndex = index;
    this.reloading = false;
    this.switchTimer = this.perkSet.has('quickhands') ? 0.25 : 0.38;
    this.adsTarget = false;
    this.meleeTimer = 0;
    sound.reload('in');
    for (let i = 0; i < this.weaponModels.length; i++) {
      this.weaponModels[i].group.visible = i === this.weaponIndex;
    }
    this.gunPos.copy(this.weaponModels[index].hipPos).add(new THREE.Vector3(0, -0.22, 0.12));
    this.emitHud();
  }

  public cycleWeapon(dir = 1) {
    const n = this.slotWeapons.length;
    if (n < 2) return;
    const cur = Math.max(0, this.slotWeapons.indexOf(this.weaponIndex));
    this.switchWeapon(this.slotWeapons[(cur + dir + n) % n]);
  }

  public quickSwitch() {
    this.switchWeapon(this.lastWeaponIndex);
  }

  public startReload() {
    if (this.phase !== 'playing') return;
    const i = this.weaponIndex;
    if (this.reloading || this.mag[i] >= this.getMagSize(i) || this.reserve[i] <= 0 || this.switchTimer > 0) return;
    this.reloading = true;
    this.reloadTimer = 0;
    this.reloadStage = 0;
    this.reloadDuration = WEAPONS[i].reloadTime * Math.pow(0.86, this.upgradeRanks.reload) * (this.perkSet.has('quickhands') ? 0.78 : 1);
    this.adsTarget = false;
    sound.reload('start');
    this.emitHud();
  }

  public triggerGrenade() {
    if (this.phase !== 'playing') return;
    if (this.grenadesCount <= 0 || this.throwAnim > 0) {
      if (this.grenadesCount <= 0) sound.dryFire();
      return;
    }
    this.grenadesCount--;
    this.throwGrenadeKind(this.loadout.lethal);
    this.emitHud();
  }

  public triggerMelee() {
    if (this.phase !== 'playing') return;
    if (this.meleeTimer > 0 || this.switchTimer > 0) return;
    this.meleeTimer = 0.42;
    this.meleeHitDone = false;
    this.reloading = false;
    this.adsTarget = false;
  }

  public triggerAirstrike() {
    if (this.phase !== 'playing' || this.airstrikeCharge < 5 || this.airstrikeActive) return;
    this.airstrikeCharge = 0;
    this.airstrikeActive = true;
    this.airstrikeTimer = 3.8;
    sound.jetFlyby();
    sound.radioBeep(2);
    this.banner = { id: this.bannerId++, title: 'PRECISION AIRSTRIKE INBOUND', sub: 'Danger close — take cover in a building or behind walls' };

    // Pick up to 7 impact sites near clusters of alive enemies (min 15m from player horizontally)
    const alive = this.enemies.filter((e) => e.alive);
    const sites: THREE.Vector3[] = [];
    const sorted = [...alive].sort(() => Math.random() - 0.5);
    for (const e of sorted) {
      if (sites.length >= 7) break;
      const p = e.pos.clone();
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 15) continue;
      if (sites.some((s) => s.distanceTo(p) < 6)) continue;
      sites.push(p);
    }
    while (sites.length < 7) {
      const ang = Math.random() * Math.PI * 2;
      const r = 20 + Math.random() * 22;
      const p = new THREE.Vector3(this.pos.x + Math.cos(ang) * r, 0, this.pos.z + Math.sin(ang) * r);
      p.x = Math.max(-(this.world.bounds - 5), Math.min(this.world.bounds - 5, p.x));
      p.z = Math.max(-(this.world.bounds - 5), Math.min(this.world.bounds - 5, p.z));
      sites.push(p);
    }
    sites.forEach((p, i) => {
      const impactTime = 2.15 + i * 0.17;
      const ring = this.bombRingsPool[i] || null;
      if (ring) {
        ring.position.set(p.x, 0.06, p.z);
        ring.visible = true;
      }
      this.pendingBombs.push({ pos: p, impactTime, whistled: false, ring });
    });
    this.emitHud();
  }

  public toggleLaser() {
    this.laserOn = !this.laserOn;
    sound.uiClick();
  }

  public requestLockIfNeeded() {
    if (this.isTouch) return;
    const el = this.renderer.domElement;
    try {
      const p = el.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* fallback drag-look works if pointer lock blocked */ }
  }

  // ---------------- Private helpers ----------------

  private getMagSize(i: number): number {
    return Math.round(this.spec(i).magSize * (1 + 0.25 * this.upgradeRanks.mags));
  }

  private clearEnemies() {
    for (const e of this.enemies) e.dispose(this.scene);
    this.enemies = [];
  }

  private clearTransientEntities() {
    for (const s of this.sentries) this.scene.remove(s.group);
    this.sentries = [];
    this.fireZones = [];
    for (const g of this.grenades) {
      g.active = false;
      g.mesh.visible = false;
    }
    for (const p of this.pickups) this.scene.remove(p.mesh);
    this.pickups = [];
    this.effects?.clearTransient();
  }

  private resetBarrels() {
    for (const b of this.world.barrels) {
      b.alive = true;
      b.hp = 45;
      b.mesh.visible = true;
      b.collider.blocksMove = true;
      b.collider.blocksBullet = true;
    }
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
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w === 0 || h === 0 || !this.composer) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.wCamera.aspect = w / h;
    this.wCamera.updateProjectionMatrix();
    this.applyPixelRatio();
    if (this.depthRT) {
      // half-resolution depth texture; recreate on resize
      const dw = Math.max(2, Math.floor(w * this.getPixelRatio() / 2));
      const dh = Math.max(2, Math.floor(h * this.getPixelRatio() / 2));
      if (this.depthRT.width !== dw || this.depthRT.height !== dh) {
        this.depthRT.dispose();
        this.depthRT = createDepthTarget(dw * 2, dh * 2);
        this.visionPass.setDepthRT(this.depthRT);
      }
    }
    const scale = (h * this.getPixelRatio()) / (2 * Math.tan((60 * Math.PI / 180) / 2));
    this.effects?.setPointScale(scale);
  };

  private onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.pause();
  };

  private onFirstTouch = () => {
    if (this.settings.touchMode === 'auto' && !this.isTouch) {
      this.isTouch = true;
      this.emitHud();
    }
  };

  private onPointerLockChange = () => {
    if (document.pointerLockElement === this.renderer.domElement) {
      if (this.settings.touchMode === 'auto' && this.isTouch && !autoTouch()) {
        this.isTouch = false;
      }
      this.emitHud();
    } else {
      this.fireHeld = false;
      this.rightMouseHeld = false;
      this.keys.clear();
      if (this.phase === 'playing' && !this.suppressPointerPause && !this.isTouch) {
        // Small grace: if exit was caused by ESC, pause cleanly
        this.pause();
      } else {
        this.emitHud();
      }
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === 'playing') { e.preventDefault(); this.pause(); }
      return;
    }
    if (this.phase !== 'playing') return;
    // Prevent scrolling on Space / Arrows
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();

    if (!e.repeat) {
      if (e.code === 'KeyR') this.startReload();
      else if (e.code === 'KeyG') this.triggerGrenade();
      else if (e.code === 'KeyF' || e.code === 'KeyV') this.triggerMelee();
      else if (e.code === 'Digit1') this.switchSlot(0);
      else if (e.code === 'Digit2') this.switchSlot(1);
      else if (e.code === 'Digit3') this.switchSlot(2);
      else if (e.code === 'KeyE') this.triggerGadget();
      else if (e.code === 'Tab' || e.code === 'KeyN') this.toggleMap();
      else if (e.code === 'KeyQ') this.quickSwitch();
      else if (e.code === 'KeyX') this.triggerAirstrike();
      else if (e.code === 'KeyT') this.toggleLaser();
      else if (e.code === 'Space') this.triggerJump();
      else if (e.code === 'KeyC') this.crouchToggled = !this.crouchToggled;
      else if (e.code === 'KeyM') {
        sound.setMuted(!sound.isMuted());
      }
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.isTouch) {
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      return;
    }
    if (document.pointerLockElement === this.renderer.domElement) {
      this.addLook(e.movementX, e.movementY, false);
    } else if (this.fireHeld || this.rightMouseHeld || e.buttons !== 0) {
      // Fallback drag-to-aim when pointer lock is unavailable (sandboxed iframes)
      if (this.hasMousePos) {
        this.addLook(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY, false);
      }
    }
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.hasMousePos = true;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('[data-ui-btn]')) return;
    sound.init();
    sound.resume();

    if (this.isTouch && (e as PointerEvent).pointerType === 'touch') return;

    if (document.pointerLockElement !== this.renderer.domElement && !this.isTouch) {
      this.requestLockIfNeeded();
    }

    if (e.button === 0) {
      this.setFireHeld(true, false);
      if (!this.reloading) this.tryFire(false);
    } else if (e.button === 2) {
      this.rightMouseHeld = true;
      if (!this.isTouch) this.adsTarget = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.fireHeld = false;
      this.semiTriggerReady = true;
    } else if (e.button === 2) {
      this.rightMouseHeld = false;
      if (!this.isTouch) this.adsTarget = false;
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    if (document.pointerLockElement === this.renderer.domElement || this.isTouch) {
      e.preventDefault();
      this.cycleWeapon(e.deltaY > 0 ? 1 : -1);
    }
  };

  // ---------------- Main Loop ----------------

  private loop = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.0005, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.clockTime += dt;

    // --- Adaptive resolution: keep a stable frame rate under load ---
    this.frameAvg += (dt - this.frameAvg) * 0.05;
    this.perfTimer += dt;
    if (this.perfTimer >= 0.8) {
      this.perfTimer = 0;
      if (this.frameAvg > 0.038 && this.resolutionScale > 0.6) {
        this.resolutionScale = Math.max(0.6, this.resolutionScale * 0.9);
        this.applyPixelRatio();
      } else if (this.frameAvg < 0.021 && this.resolutionScale < 1) {
        this.resolutionScale = Math.min(1, this.resolutionScale + 0.07);
        this.applyPixelRatio();
      }
    }

    if (this.phase === 'menu') {
      this.updateMenuScene(dt);
    } else if (this.phase === 'playing') {
      this.timeElapsed += dt;
      this.updatePlayer(dt);
      this.updateWeapons(dt);
      this.updateSpawning(dt);
      this.updateEnemies(dt);
      this.updateGadgets(dt);
      this.updateModeLogic(dt);
      this.updateGrenades(dt);
      this.updateExplosionsAndBombs(dt);
      this.updatePickups(dt);
      this.updateWorldAmbient(dt);
    } else {
      // Paused or Intermission or Gameover: keep subtle ambient fire visuals frozen/soft, no gameplay progression
      if (this.phase === 'gameover') {
        this.updateDeathCam(dt);
      }
      this.updateViewmodelVisualOnly(dt);
    }

    // Render via composer (world + viewmodel + bloom + output + grade)
    this.weaponPass.enabled = this.phase === 'playing' || this.phase === 'paused' || this.phase === 'intermission' || this.phase === 'gameover';
    this.weaponPass.enabled = this.weaponPass.enabled && !this.isScopeOverlay();
    if (this.phase === 'menu') this.weaponPass.enabled = false;

    this.gradePass.uniforms.uTime.value = this.clockTime;
    const lowHp = this.health < 40 && this.phase === 'playing' ? (0.25 + Math.sin(this.clockTime * 6) * 0.12) * (1 - this.health / 40) : 0;
    this.gradePass.uniforms.uHurt.value = Math.min(1, this.hurtFlash + lowHp);
    this.gradePass.uniforms.uFlash.value = Math.min(1, Math.max(this.flashScreen, this.stunFlash));
    const speedNorm = Math.min(1, this.playerMoveSpeed / 7);
    this.gradePass.uniforms.uVignette.value = 0.28 + this.adsAmount * 0.12 + speedNorm * 0.1;
    this.gradePass.uniforms.uSpeed.value = speedNorm;

    // ---- Motion blur (frame-image accumulation, adaptive to movement) ----
    this.motionPass.enabled = !!(this.settings.motionBlur && this.settings.quality !== 'low' && this.phase === 'playing' && speedNorm > 0.04 && this.adsAmount < 0.25);
    if (this.motionPass.enabled) {
      this.motionPass.uniforms.damp.value = 0.45 + speedNorm * 0.35;
    }

    // ---- Ray-traced soft shadows + full depth-of-field (screen-space) ----
    const rayOn = !!this.settings.rayTracing && this.settings.quality !== 'low';
    const dofOn = !!this.settings.depthOfField && this.settings.quality !== 'low';
    this.visionPass.enabled = rayOn || dofOn;
    if (this.visionPass.enabled && this.depthRT) {
      this.renderer.setRenderTarget(this.depthRT);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);

      const q = this.settings.quality;
      this.visionPass.setNearFar(this.camera.near, this.camera.far);
      const focus = this.adsAmount > 0.5 ? 14 : 28;
      this.visionPass.setFocus(focus);
      this.visionPass.setAperture(q === 'ultra' ? 0.0032 : q === 'high' ? 0.0022 : 0.0015);
      this.visionPass.setMaxBlur(this.settings.depthOfField ? (q === 'ultra' ? 0.02 : 0.013) : 0.0001);
      this.visionPass.setBlurScale(dofOn ? 1 : 0.0001);
      this.visionPass.setAoStrength(rayOn ? (q === 'ultra' ? 0.95 : 0.8) : 0.0);
      this.visionPass.setShadowStrength(rayOn ? (q === 'ultra' ? 0.9 : 0.7) : 0.0);
      this.visionPass.setIntensity(rayOn || dofOn ? 1.0 : 0.0);
    }

    this.composer.render(dt);

    // HUD sync (30Hz + immediate on events handled via emitHud)
    this.hudTimer += dt;
    if (this.hudTimer >= 0.033) {
      this.hudTimer = 0;
      this.emitHud();
    }
    this.drawCompass();
    this.drawRadar();
    this.drawTacticalMap();
  };

  private isScopeOverlay(): boolean {
    return !!this.spec(this.weaponIndex).scoped && this.adsAmount > 0.74 && this.phase === 'playing';
  }

  private setPositionToMenuCam() {
    this.camera.position.set(4, 4.5, 32);
    this.camera.lookAt(0, 5, -40);
    this.camera.fov = 62;
    this.camera.updateProjectionMatrix();
    this.world?.update(this.clockTime, this.camera.position);
  }

  private updateMenuScene(dt: number) {
    // Cinematic slow dolly through the sunset boulevard with palm trees, Humvee, mosque & smoke in background
    const mc = this.world.menuCam;
    const t = this.clockTime * 0.13;
    this.camera.position.set(mc.pos[0] + Math.sin(t) * 3.0 * mc.sway, mc.pos[1] + Math.sin(t * 1.3) * 0.3, mc.pos[2] + Math.cos(t * 0.8) * 3.5 * mc.sway);
    const look = new THREE.Vector3(mc.look[0] + Math.sin(t * 0.5) * 5, mc.look[1], mc.look[2]);
    this.camera.lookAt(look);
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
    this.updateWorldAmbient(dt, this.camera.position);
    sound.setListenerYaw(0);
    sound.update(dt, false);
  }

  private updateDeathCam(dt: number) {
    // Slow fall to ground & tilt on KIA
    this.camera.position.y += (this.pos.y + 0.35 - this.camera.position.y) * Math.min(1, dt * 3);
    this.camera.rotation.z += (0.32 - this.camera.rotation.z) * Math.min(1, dt * 2);
  }

  private updateViewmodelVisualOnly(_dt: number) {
    // Keep viewmodel visible frozen in pause/intermission
  }

  private updateWorldAmbient(dt: number, camPos = this.camera.position) {
    this.world.update(this.clockTime, camPos);
    this.effects.update(dt, this.clockTime, camPos, this.world.fires, this.world.smokeColumns);
    this.supplyPoints.forEach((s) => {
      if (s.cooldown > 0) {
        s.cooldown = Math.max(0, s.cooldown - dt);
      }
      const ready = s.cooldown <= 0;
      s.glowMat.emissiveIntensity = ready ? 1.8 + Math.sin(this.clockTime * 4) * 0.7 : 0.12;
      s.glowMat.color.setHex(ready ? 0x22d3ee : 0x3a4a52);
      s.glowMat.emissive.setHex(ready ? 0x18c8f0 : 0x000000);
    });
    // Flash lights decay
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
    slot.time = duration;
    slot.maxTime = duration;
  }

  // ---------------- Player movement & health ----------------

  private updatePlayer(dt: number) {
    // Arrow-key fallback look (works without pointer lock too!)
    const lookSpeed = 2.3 * dt;
    if (this.keys.has('ArrowLeft')) this.yaw += lookSpeed * (this.camera.fov / this.settings.fov);
    if (this.keys.has('ArrowRight')) this.yaw -= lookSpeed * (this.camera.fov / this.settings.fov);
    if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.48, this.pitch + lookSpeed * 0.7);
    if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.48, this.pitch - lookSpeed * 0.7);

    // Touch aim assist (soft magnetism toward nearby target when firing/ADS)
    if (this.settings.aimAssist && (this.isTouch || this.touchFireHeld) && (this.fireHeld || this.touchFireHeld || this.adsAmount > 0.6)) {
      this.applyAimAssist(dt);
    }

    const ctrlHeld = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    this.isCrouching = this.crouchToggled || ctrlHeld;

    let inF = 0, inR = 0;
    if (this.keys.has('KeyW') || this.keys.has('KeyZ')) inF += 1;
    if (this.keys.has('KeyS')) inF -= 1;
    if (this.keys.has('KeyD')) inR += 1;
    if (this.keys.has('KeyA')) inR -= 1;
    inF += -this.touchMoveY;
    inR += this.touchMoveX;
    const inLen = Math.hypot(inF, inR);
    if (inLen > 1) { inF /= inLen; inR /= inLen; }

    const sprintHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
    this.isSprinting = sprintHeld && inF > 0.3 && !this.isCrouching && !this.adsTarget && !this.reloading && this.throwAnim <= 0;
    if (this.isSprinting) {
      this.adsTarget = false;
    }

    const spec = this.spec(this.weaponIndex);
    const armorMult = this.bodyArmor.movementMult;
    const speedUpgrade = (1 + 0.08 * this.upgradeRanks.speed) * (this.perkSet.has('marathon') ? 1.12 : 1) * (this.stimTimer > 0 ? 1.25 : 1);
    let speed = 4.9 * spec.mobility * speedUpgrade * armorMult;
    if (this.isSprinting) speed = 7.4 * spec.mobility * speedUpgrade * armorMult;
    if (this.isCrouching) speed = 2.5 * speedUpgrade * armorMult;
    if (this.adsAmount > 0.3) speed *= (spec.id === 'ax50' ? 0.42 : 0.6);

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const targetVx = (fx * inF + rx * inR) * speed;
    const targetVz = (fz * inF + rz * inR) * speed;
    const accel = this.onGround ? 14 : 3.5;
    this.vel.x += (targetVx - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (targetVz - this.vel.z) * Math.min(1, accel * dt);

    this.vel.y -= 22 * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    this.isCrouching = this.crouchToggled || ctrlHeld;
    const height = this.isCrouching ? 1.25 : 1.78;
    resolvePlayerCollision(this.world, this.pos, 0.36, height);

    const groundY = getGroundHeightAt(this.world, this.pos.x, this.pos.z, this.pos.y, 0.36, 0.48);
    if (this.pos.y <= groundY) {
      if (!this.onGround && this.vel.y < -7) {
        this.landDip = Math.min(0.22, Math.abs(this.vel.y) * 0.016);
      }
      this.pos.y = groundY;
      this.vel.y = 0;
      this.onGround = true;
    } else if (this.pos.y > groundY + 0.08) {
      // Check if just walked off a step (small drop stays grounded without floatiness)
      if (this.onGround && this.pos.y - groundY < 0.28 && this.vel.y <= 0) {
        this.pos.y = groundY;
        this.vel.y = 0;
      } else {
        this.onGround = false;
      }
    }

    // Health regeneration like COD Modern Warfare after 4.2s out of fire
    if (this.mode !== 'hardcore' && this.health < this.maxHealth && this.clockTime - this.lastHurtAt > (this.perkSet.has('toughskin') ? 2.6 : 4.2)) {
      this.health = Math.min(this.maxHealth, this.health + 30 * dt);
    }

    // Low HP heartbeat
    if (this.health < 35) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = 1.05;
        sound.heartbeat();
      }
    }

    // Footsteps & view bob
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.playerMoveSpeed = horizSpeed;
    if (this.onGround && horizSpeed > 0.6) {
      const freq = this.isSprinting ? 11.5 : this.isCrouching ? 6.5 : 8.8;
      this.bobPhase += dt * freq * Math.min(1.2, horizSpeed / 4.5);
      this.stepAcc += dt * freq;
      if (this.stepAcc >= Math.PI) {
        this.stepAcc -= Math.PI;
        sound.footstep(this.isSprinting, this.isCrouching);
      }
    } else {
      this.bobPhase += dt * 1.4;
    }
    this.landDip = Math.max(0, this.landDip - dt * 0.7);
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.6);
    this.flashScreen = Math.max(0, this.flashScreen - dt * 2.4);

    const targetEye = this.isCrouching ? 1.06 : 1.62;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 11);
    const bobScale = Math.min(1, horizSpeed / 5);
    const bobY = Math.sin(this.bobPhase * 2) * 0.028 * bobScale;
    const shakeAmt = this.shakeTrauma * this.shakeTrauma;
    const sx = (Math.random() - 0.5) * shakeAmt * 0.5;
    const sy = (Math.random() - 0.5) * shakeAmt * 0.5;

    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight + bobY - this.landDip, this.pos.z);
    const roll = -inR * 0.016 + (this.isSprinting ? 0.012 : 0) + (Math.random() - 0.5) * shakeAmt * 0.12;
    this.camera.rotation.set(this.pitch + sy, this.yaw + sx, roll, 'YXZ');
    sound.setListenerYaw(this.yaw);

    // FOV zoom
    this.sprintVisual += ((this.isSprinting ? 1 : 0) - this.sprintVisual) * Math.min(1, dt * 8);
    const targetFov = this.adsAmount > 0.01
      ? THREE.MathUtils.lerp(this.settings.fov + this.sprintVisual * 5, spec.adsFov, this.adsAmount)
      : this.settings.fov + this.sprintVisual * 5;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * spec.adsSpeed);
      this.camera.updateProjectionMatrix();
    }

    this.updateCrosshairSpread(dt);
    this.updateWorldAmbient(dt, this.camera.position);
    sound.update(dt, this.enemies.some((e) => e.alive));
  }

  private applyAimAssist(dt: number) {
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let bestAngle = 0.095; // ~5.4 degrees cone
    let targetYaw: number | null = null;
    let targetPitch: number | null = null;
    const tmp = new THREE.Vector3();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.getChestWorld(tmp);
      const dir = tmp.clone().sub(this.camera.position).normalize();
      const dot = Math.max(-1, Math.min(1, dir.dot(camDir)));
      const ang = Math.acos(dot);
      if (ang < bestAngle) {
        bestAngle = ang;
        const dx = tmp.x - this.pos.x, dz = tmp.z - this.pos.z;
        // Camera looks along (-sin(yaw), -cos(yaw)) -> yaw = atan2(-dx, -dz)
        targetYaw = Math.atan2(-dx, -dz);
        targetPitch = Math.atan2(tmp.y - (this.pos.y + this.eyeHeight), Math.hypot(dx, dz));
      }
    }
    if (targetYaw !== null && targetPitch !== null) {
      let dyaw = targetYaw - this.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      this.yaw += dyaw * Math.min(1, dt * 5.5);
      this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 4.2);
    }
  }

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
      if (this.reloadStage === 2 && p > 0.84 && !WEAPONS[this.weaponIndex].shell) { this.reloadStage = 3; sound.reload('bolt'); }
      if (this.reloadTimer >= this.reloadDuration) {
        const need = this.getMagSize(this.weaponIndex) - this.mag[this.weaponIndex];
        const take = Math.min(need, this.reserve[this.weaponIndex]);
        this.mag[this.weaponIndex] += take;
        this.reserve[this.weaponIndex] -= take;
        this.reloading = false;
      }
    }

    // Recoil centering (partial recovery when trigger released)
    if (this.recoilPool > 0 && this.clockTime - this.lastShotAt > 0.16) {
      const r = Math.min(this.recoilPool, this.recoilPool * 9 * dt, 0.32 * dt);
      this.pitch -= r;
      this.recoilPool -= r;
    }

    // ADS smoothing (cancel ADS while sprinting/reloading/switching)
    const wantAds = this.adsTarget && !this.reloading && this.switchTimer <= 0 && this.meleeTimer <= 0 && !this.isSprinting && this.throwAnim <= 0;
    const adsSpeed = this.spec(this.weaponIndex).adsSpeed;
    this.adsAmount += ((wantAds ? 1 : 0) - this.adsAmount) * Math.min(1, dt * adsSpeed);

    // Automatic / held fire (touch auto-fires semi weapons on hold; mouse respects fireMode for SEMI)
    const activeFire = this.fireHeld || this.touchFireHeld || this.secondFireHeld;
    const spec = this.spec(this.weaponIndex);
    if (this.secondFireHeld) {
      // ADS-style trigger: semi-respecting (AUTO weapons still stream)
      if (spec.fireMode === 'AUTO') this.tryFire(false);
      else if (this.semiTriggerReady) {
        this.tryFire(false);
        this.semiTriggerReady = false;
      }
    } else if (activeFire) {
      if (spec.fireMode === 'AUTO' || this.touchFireHeld) {
        this.tryFire(this.touchFireHeld);
      } else if (this.semiTriggerReady) {
        this.tryFire(false);
        this.semiTriggerReady = false;
      }
    }

    // Melee hit moment
    if (!this.meleeHitDone && this.meleeTimer < 0.31) {
      this.meleeHitDone = true;
      this.performMeleeHit();
    }

    this.updateViewmodel(dt);
    this.updateLaserBeam();
  }

  private updateViewmodel(dt: number) {
    const model = this.weaponModels[this.weaponIndex];

    // Spring decay for kick & sway
    this.kickZ *= Math.exp(-dt * 16);
    this.kickPitch *= Math.exp(-dt * 14);
    this.swayX *= Math.exp(-dt * 10);
    this.swayY *= Math.exp(-dt * 10);

    const ads = this.adsAmount;
    const basePos = new THREE.Vector3().lerpVectors(model.hipPos, model.adsPos, ads);

    // Bob & breathing
    const moveFactor = Math.min(1, this.playerMoveSpeed / 4.5) * (this.onGround ? 1 : 0.2);
    const bobAmp = (1 - ads * 0.86) * 0.012 * (0.4 + moveFactor);
    const bobX = Math.sin(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * bobAmp * 1.4;
    const breathY = Math.sin(this.clockTime * 1.7) * 0.0018 * (1 - ads * 0.7);

    // Sprint tilt
    const sprintTilt = this.sprintVisual * (1 - ads) * 0.65;

    // Reload pose
    let reloadDip = 0, reloadRoll = 0, reloadPitch = 0, magOffset = 0;
    if (this.reloading) {
      const p = Math.min(1, this.reloadTimer / this.reloadDuration);
      const bell = Math.sin(p * Math.PI);
      reloadDip = -0.06 * bell;
      reloadRoll = -0.42 * bell;
      reloadPitch = 0.26 * bell;
      // Magazine drop and insertion animation
      if (p < 0.38) {
        magOffset = -Math.pow(p / 0.38, 2) * 0.34;
      } else if (p < 0.62) {
        magOffset = -0.34;
      } else if (p < 0.82) {
        const q = (p - 0.62) / 0.2;
        magOffset = -0.34 * (1 - q * q);
      } else {
        // Insert tap
        magOffset = Math.sin((p - 0.82) * 40) * 0.01;
      }
    } else {
      magOffset = 0;
    }
    // Store original mag base Y & Z via userData on first frame
    if (model.mag.userData.baseY === undefined) {
      model.mag.userData.baseY = model.mag.position.y;
      model.mag.userData.baseZ = model.mag.position.z;
    }
    const magBaseY = model.mag.userData.baseY as number;
    const magBaseZ = model.mag.userData.baseZ as number;
    if (this.reloading) {
      if (!!WEAPONS[this.weaponIndex].shell) {
        // Shotgun shell-loading & final pump rack
        const rp = Math.min(1, this.reloadTimer / this.reloadDuration);
        model.mag.position.y = magBaseY;
        model.mag.position.z = magBaseZ + (rp > 0.78 ? Math.sin(((rp - 0.78) / 0.22) * Math.PI) * 0.075 : 0);
      } else {
        model.mag.position.y = magBaseY + magOffset;
        model.mag.position.z = magBaseZ;
      }
    } else {
      model.mag.position.y = magBaseY;
      // Shotgun pump action visual rack after shot
      if (!!WEAPONS[this.weaponIndex].shell && this.fireCooldown > 0.12 && this.fireCooldown < 0.38) {
        model.mag.position.z = magBaseZ + Math.sin(((this.fireCooldown - 0.12) / 0.26) * Math.PI) * 0.075;
      } else {
        model.mag.position.z = magBaseZ;
      }
    }

    // Support arm follows magazine during reload (or feeds shells on shotgun, or racks pump!)
    if (model.supportArm.userData.baseY === undefined) {
      model.supportArm.userData.baseY = model.supportArm.position.y;
      model.supportArm.userData.baseZ = model.supportArm.position.z;
    }
    const sBaseY = model.supportArm.userData.baseY as number;
    const sBaseZ = model.supportArm.userData.baseZ as number;
    if (this.reloading && !!WEAPONS[this.weaponIndex].shell) {
      const rp = Math.min(1, this.reloadTimer / this.reloadDuration);
      if (rp <= 0.78) {
        const cyc = Math.sin((rp / 0.78) * Math.PI * 3);
        model.supportArm.position.y = sBaseY - 0.04 * Math.abs(cyc);
        model.supportArm.position.z = sBaseZ + 0.18 * Math.sin((rp / 0.78) * Math.PI);
      } else {
        model.supportArm.position.y = sBaseY;
        model.supportArm.position.z = sBaseZ + Math.sin(((rp - 0.78) / 0.22) * Math.PI) * 0.075;
      }
    } else {
      model.supportArm.position.y = sBaseY + (this.reloading ? magOffset * 0.85 - 0.04 * Math.sin((this.reloadTimer / this.reloadDuration) * Math.PI) : 0);
      model.supportArm.position.z = sBaseZ + (!!WEAPONS[this.weaponIndex].shell ? (model.mag.position.z - magBaseZ) : 0);
    }

    // Bolt blowback preserving initial bolt coordinates
    if (model.bolt.userData.baseZ === undefined) {
      model.bolt.userData.baseZ = model.bolt.position.z;
      model.bolt.userData.baseX = model.bolt.position.x;
    }
    model.bolt.position.z = (model.bolt.userData.baseZ as number) + this.kickZ * (WEAPONS[this.weaponIndex].sidearm ? 0.3 : 0.85);
    model.bolt.position.x = model.bolt.userData.baseX as number;

    // Melee lunge animation
    let meleeZ = 0, meleeRotX = 0, meleeRotY = 0;
    if (this.meleeTimer > 0) {
      const mt = 1 - this.meleeTimer / 0.42; // 0..1
      const curve = Math.sin(mt * Math.PI);
      meleeZ = -0.28 * curve;
      meleeRotX = -0.45 * curve;
      meleeRotY = -0.4 * curve;
    }

    // Throw dip
    const throwDip = this.throwAnim > 0 ? -0.16 * Math.sin((this.throwAnim / 0.48) * Math.PI) : 0;
    // Switch raise
    const switchRaise = this.switchTimer > 0 ? -0.26 * (this.switchTimer / 0.38) : 0;

    // M4 holo reticle emissive bloom
    if (model.reticleMat) {
      model.reticleMat.opacity = 1;
    }

    // Hide viewmodel when sniper fully scoped (DOM scope overlay shows instead)
    model.group.visible = !this.isScopeOverlay();

    const targetX = basePos.x + bobX + this.swayX * 0.018 * (1 - ads * 0.8);
    const targetY = basePos.y - bobY + breathY + reloadDip + throwDip + switchRaise + this.swayY * 0.012 * (1 - ads * 0.8);
    const targetZ = basePos.z + this.kickZ + meleeZ;

    this.gunPos.x += (targetX - this.gunPos.x) * Math.min(1, dt * 28);
    this.gunPos.y += (targetY - this.gunPos.y) * Math.min(1, dt * 28);
    this.gunPos.z += (targetZ - this.gunPos.z) * Math.min(1, dt * 36);
    model.group.position.copy(this.gunPos);

    const targetRotX = reloadPitch + this.kickPitch * (1 - ads * 0.5) + meleeRotX - this.swayY * 0.05 * (1 - ads);
    const targetRotY = sprintTilt * -0.45 + meleeRotY + this.swayX * 0.05 * (1 - ads);
    const targetRotZ = reloadRoll + sprintTilt * 0.55 - this.swayX * 0.03 * (1 - ads);
    model.group.rotation.x += (targetRotX - model.group.rotation.x) * Math.min(1, dt * 24);
    model.group.rotation.y += (targetRotY - model.group.rotation.y) * Math.min(1, dt * 24);
    model.group.rotation.z += (targetRotZ - model.group.rotation.z) * Math.min(1, dt * 24);

    // Viewmodel muzzle flash sprite decay & position on muzzle
    const muzzleLocal = new THREE.Vector3();
    model.muzzle.getWorldPosition(muzzleLocal); // in viewRoot space (viewRoot at origin in wScene)
    this.viewSprite.position.copy(muzzleLocal);
  }

  private updateLaserBeam() {
    const showLaser = this.laserOn && !!WEAPONS[this.weaponIndex].laser && this.adsAmount < 0.85 && this.phase === 'playing';
    this.laserLine.visible = showLaser;
    this.laserDot.visible = showLaser;
    if (!showLaser) return;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(this.camera.quaternion);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const start = this.camera.position.clone().addScaledVector(right, 0.17).addScaledVector(down, 0.13);
    // Aim parallel to screen center converging at hit point
    const hit = raycastWorld(this.world.colliders, this.camera.position, dir, 90);
    let endDist = 90;
    if (hit) endDist = hit.dist;
    // Also stop laser on enemies
    for (const e of this.enemies) {
      const h = e.hitTest(this.camera.position, dir, endDist);
      if (h) endDist = h.dist;
    }
    const endPoint = this.camera.position.clone().addScaledVector(dir, endDist);
    const laserStart = start.clone();
    laserStart.addScaledVector(dir, endDist * 0.0);
    const beamLen = Math.max(0.2, endPoint.distanceTo(laserStart));
    const beamDir = endPoint.clone().sub(laserStart).normalize();
    this.laserLine.position.copy(laserStart);
    this.laserLine.lookAt(endPoint);
    this.laserLine.scale.set(1, 1, beamLen);
    this.laserDot.position.copy(endPoint).addScaledVector(beamDir, -0.03);
  }

  private tryFire(fromTouch: boolean) {
    if (this.phase !== 'playing') return;
    if (this.fireCooldown > 0 || this.reloading || this.switchTimer > 0 || this.meleeTimer > 0 || this.throwAnim > 0) return;
    const i = this.weaponIndex;
    const spec = this.spec(i);
    if (this.mag[i] <= 0) {
      if (this.dryFireCd <= 0) {
        this.dryFireCd = 0.28;
        sound.dryFire();
        if (this.reserve[i] > 0) this.startReload();
        else this.emitHud();
      }
      return;
    }

    this.mag[i]--;
    this.semiTriggerReady = false;
    this.fireCooldown = 60 / spec.fireRate;
    this.shotsFired++;
    let anyHit = false;
    let anyKill = false;
    let anyHead = false;
    let headKill = false;

    // Spread cone
    const spreadBase = THREE.MathUtils.lerp(spec.spreadHip, spec.spreadAds, this.adsAmount)
      * (this.isSprinting ? 1.6 : this.playerMoveSpeed > 3 ? 1.25 : 1.0)
      * (this.isCrouching ? 0.72 : 1.0);

    const camOrigin = this.camera.position.clone();
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);

    // Compute world muzzle position near viewmodel barrel for tracers & flash light
    const muzzleWorld = camOrigin.clone().addScaledVector(camRight, 0.2 * (1 - this.adsAmount)).addScaledVector(camUp, -0.18 * (1 - this.adsAmount)).addScaledVector(camForward, 0.65);

    // Max penetrations for AX-50 = 2 enemies
    const pierceCount = spec.id === 'ax50' ? 3 : 1;

    for (let p = 0; p < spec.pellets; p++) {
      const rx = (Math.random() + Math.random() - 1) * spreadBase;
      const ry = (Math.random() + Math.random() - 1) * spreadBase;
      const dir = camForward.clone().addScaledVector(camRight, rx).addScaledVector(camUp, ry).normalize();

      const wallHit = raycastWorld(this.world.colliders, camOrigin, dir, spec.range);
      let maxTravel = wallHit ? wallHit.dist : spec.range;
      let tracerEnd = wallHit ? wallHit.point.clone() : camOrigin.clone().addScaledVector(dir, spec.range);

      // Gather all enemy hits along this ray sorted by distance (for sniper penetration)
      const hits: { e: Enemy; dist: number; part: 'head' | 'body'; point: THREE.Vector3 }[] = [];
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const h = e.hitTest(camOrigin, dir, maxTravel);
        if (h) hits.push({ e, ...h });
      }
      hits.sort((a, b) => a.dist - b.dist);

      let blockedByWallAfter = wallHit ? wallHit.point.clone() : null;
      let count = 0;
      for (const h of hits) {
        if (count >= pierceCount) break;
        // Ensure enemy hit is before wall (hitTest already limited to maxTravel = wall dist!)
        count++;
        anyHit = true;
        const isHead = h.part === 'head';
        anyHead = anyHead || isHead;

        // Damage falloff
        const tFall = THREE.MathUtils.clamp((h.dist - spec.falloffStart) / Math.max(1, spec.falloffEnd - spec.falloffStart), 0, 1);
        const falloff = THREE.MathUtils.lerp(1, spec.falloffMin, tFall);
        let dmg = spec.damage * falloff * (1 + 0.12 * this.upgradeRanks.damage) * (isHead ? spec.headshotMult * (this.perkSet.has('deadeye') ? 1.2 : 1) : 1);
        if (count > 1) dmg *= 0.75; // reduced damage after piercing first target

        const killed = h.e.takeDamage(dmg, isHead, false);
        if (killed) {
          anyKill = true;
          if (isHead) headKill = true;
          this.onEnemyKilled(h.e, isHead, spec.shortName, 'gun');
        }
        tracerEnd = h.point.clone();
        this.effects.impact(h.point, dir.clone().negate(), 'flesh');
        // Blood splatter on wall/floor behind enemy
        if (!blockedByWallAfter) {
          const bh = raycastWorld(this.world.colliders, h.point, dir, 6);
          if (bh && bh.mat !== 'flesh') this.effects.addBloodDecal(bh.point, bh.normal);
        } else if (blockedByWallAfter.distanceTo(h.point) < 5) {
          const wallN = wallHit ? wallHit.normal.clone() : dir.clone().negate();
          this.effects.addBloodDecal(h.point.clone().addScaledVector(dir, Math.min(0.4, h.point.distanceTo(blockedByWallAfter) - 0.1)), wallN);
        }
        if (count >= pierceCount || spec.id !== 'ax50') break;
        // Slightly reduce further hits? Keep loop continue for sniper
      }

      // If not consumed by enemy (or sniper still has pierce? Keep simple: if no enemy hit consumed, hit world)
      if (count === 0 && wallHit) {
        this.effects.impact(wallHit.point, wallHit.normal, wallHit.mat);
        if (wallHit.mat === 'barrel') {
          const barrel = this.world.barrels.find((b) => b.collider === wallHit.collider && b.alive);
          if (barrel) this.damageBarrel(barrel, spec.damage * spec.pellets * 0.5 * (1 + 0.12 * this.upgradeRanks.damage));
        }
      } else if (wallHit && count > 0) {
        // Tracer passes through to wall for sniper else to first enemy
        if (spec.id !== 'ax50') {
          // Keep tracerEnd at enemy hit
        }
      }

      // Tracer for every pellet? For shotgun draw fewer thin tracers (3 of 9) for visual clarity
      if (spec.pellets === 1 || p % 3 === 0) {
        this.effects.addTracer(muzzleWorld, tracerEnd, false);
      }
    }

    if (anyHit) {
      this.shotsHit++;
      sound.hit(anyHead, anyKill);
      this.hitmarkerType = anyKill ? 'kill' : anyHead ? 'head' : 'body';
      this.hitmarkerId++;
      this.hitmarkerTime = this.clockTime;
      void headKill;
      this.emitHud();
    }

    // Audio gunshot & muzzle feedback
    sound.shot(spec.sound);
    sound.shellDrop();
    this.viewFlashSoundTrigger();

    // Camera recoil kick
    const adsRecoilMult = 1 - this.adsAmount * 0.35;
    const kickP = spec.recoilPitch * adsRecoilMult * (0.85 + Math.random() * 0.3) * (this.perkSet.has('deadeye') ? 0.65 : 1);
    this.pitch = Math.min(1.48, this.pitch + kickP);
    this.recoilPool += kickP;
    this.lastShotAt = this.clockTime;
    this.yaw += (Math.random() - 0.5) * spec.recoilYaw * 2 * adsRecoilMult * (this.perkSet.has('deadeye') ? 0.65 : 1);
    this.kickZ = Math.min(0.18, this.kickZ + spec.kick);
    this.kickPitch = Math.min(0.35, this.kickPitch + spec.recoilPitch * 3.2);

    // World muzzle light & smoke & casing
    this.flashWorldLight(muzzleWorld, 6, 0xffb55c, 0.06);
    this.effects.muzzleSmoke(muzzleWorld, camForward);
    this.effects.spawnCasing(camOrigin.clone().addScaledVector(camForward, 0.45).addScaledVector(camRight, 0.15).addScaledVector(camUp, -0.12), camRight, camUp, this.pos.y);

    // Alert nearby enemies to player's position (gunfire sound attracts enemies!)
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.pos.distanceTo(this.pos) < (this.perkSet.has('ghost') ? 24 : 48)) e.alertTo(this.pos);
    }

    if (this.mag[i] === 0 && this.reserve[i] > 0 && fromTouch) {
      // Auto reload on empty mag for touch convenience after brief moment
      this.startReload();
    }
  }

  private viewFlashSoundTrigger() {
    // Flash sprite on viewmodel
    this.viewFlashTime = 0.042;
  }
  private viewFlashTime = 0;

  private performMeleeHit() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    fwd.y = 0;
    fwd.normalize();
    let hit = false;
    let killed = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.7) continue;
      const dot = (dx / (d || 1)) * fwd.x + (dz / (d || 1)) * fwd.z;
      if (dot < 0.5) continue;
      if (!hasLineOfSight(this.world.colliders, this.camera.position, e.getChestWorld(new THREE.Vector3()))) continue;
      hit = true;
      const dmg = e.kind === 'juggernaut' ? 200 : 260;
      const head = e.kind !== 'juggernaut';
      if (e.takeDamage(dmg, head, false)) {
        killed = true;
        this.onEnemyKilled(e, false, 'MELEE', 'melee');
      }
      this.effects.impact(e.getChestWorld(new THREE.Vector3()), fwd.clone().negate(), 'flesh');
    }
    sound.melee(hit);
    if (hit) {
      this.hitmarkerType = killed ? 'kill' : 'body';
      this.hitmarkerId++;
      this.hitmarkerTime = this.clockTime;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
    }
  }

  // ---------------- Enemies, spawning, kills ----------------

  private maxConcurrentEnemies(): number {
    const base = Math.min(this.world.bounds > 60 ? 18 : 14, 4 + Math.ceil(this.level * 1.15) + (this.mode === 'blitz' ? 3 : 0));
    return this.isTouch || this.settings.quality === 'medium' ? Math.min(11, base - 1) : base;
  }

  private updateSpawning(dt: number) {
    const info = getLevelInfo(this.level);
    if (this.levelIntroTimer > 0) {
      this.levelIntroTimer -= dt;
      return;
    }
    const aliveCount = this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
    const target = info.target;
    const maxConcurrent = this.maxConcurrentEnemies();
    this.spawnTimer -= dt * DIFFICULTIES[this.difficulty].spawnRate;
    const endless = this.mode === 'blitz' || this.mode === 'gungame';
    if (this.spawnTimer <= 0 && (endless || this.spawnedCount < target) && aliveCount < maxConcurrent) {
      const initialBurst = this.levelKills === 0 && this.spawnedCount < Math.min(4, maxConcurrent);
      this.spawnOneEnemy();
      this.spawnTimer = initialBurst ? 0.55 : Math.max(0.85, 3.0 - this.level * 0.2) * (0.75 + Math.random() * 0.5) * (this.mode === 'blitz' ? 0.55 : 1);
    }
  }

  private spawnOneEnemy() {
    const pts = this.world.spawnPoints;
    // Choose spawn far from player (>20m) and out of direct crosshair when possible
    const scored = pts.map((p) => {
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const dot = d > 0.1 ? (dx / d) * fx + (dz / d) * fz : 0;
      let score = Math.random() * 10;
      if (d < 19) score -= 80;
      score -= Math.abs(d - 29) * 1.4; // prefer spawning ~29m away in visible engagement range
      if (dot > 0.78) score -= 8; // mostly off to flanks
      return { p, score };
    }).sort((a, b) => b.score - a.score);

    const chosen = scored[Math.floor(Math.random() * Math.min(5, scored.length))].p;
    const spawnPos = chosen.clone();
    // Jitter slightly so they don't all pop on exact dot
    for (let i = 0; i < 6; i++) {
      const tx = spawnPos.x + (Math.random() - 0.5) * 4;
      const tz = spawnPos.z + (Math.random() - 0.5) * 4;
      if (!isCircleBlocked(this.world, tx, tz, 0, 0.5)) {
        spawnPos.x = tx; spawnPos.z = tz;
        break;
      }
    }

    // Class probabilities by level
    const roll = Math.random();
    let kind: EnemyKind = 'rifleman';
    if (this.level === 1) {
      kind = roll < 0.88 ? 'rifleman' : 'rusher';
    } else if (this.level === 2) {
      kind = roll < 0.7 ? 'rifleman' : 'rusher';
    } else {
      const jugP = Math.min(0.22, 0.14 + (this.level - 3) * 0.01);
      const markP = this.level >= 4 ? Math.min(0.2, 0.12 + (this.level - 4) * 0.01) : 0;
      if (roll < jugP) kind = 'juggernaut';
      else if (roll < jugP + markP) kind = 'marksman';
      else if (roll < jugP + markP + 0.26) kind = 'rusher';
      else kind = 'rifleman';
    }

    // Respect class concurrency caps so heavies/snipers stay special
    const jugAlive = this.enemies.filter((e) => e.alive && e.kind === 'juggernaut').length;
    const markAlive = this.enemies.filter((e) => e.alive && e.kind === 'marksman').length;
    const maxJug = Math.min(5, 1 + Math.floor(this.level / 2));
    const maxMark = Math.min(4, 1 + Math.floor(this.level / 3));
    if (kind === 'juggernaut' && jugAlive >= maxJug) kind = 'rifleman';
    if (kind === 'marksman' && markAlive >= maxMark) kind = 'rifleman';

    const diff = DIFFICULTIES[this.difficulty];
    const levelScale = 1 + (this.level - 1) * 0.09;
    const enemy = new Enemy(this.nextEnemyId++, kind, spawnPos, levelScale, diff.enemyHealth, this.texRef, this.scene);
    enemy.resetReactionDelay(Math.max(0.22, 0.6 - this.level * 0.03));
    this.enemies.push(enemy);
    this.spawnedCount++;
  }


  private updateEnemies(dt: number) {
    const diff = DIFFICULTIES[this.difficulty];
    const ctx: EnemyContext = {
      world: this.world,
      playerPos: this.pos,
      playerSpeed: this.playerMoveSpeed,
      time: this.clockTime,
      dt,
      enemyDamageMult: diff.enemyDamage * (1 + (this.level - 1) * 0.05),
      accuracyMult: diff.enemyAccuracy * (1 + Math.min(0.7, (this.level - 1) * 0.04)),
      levelScale: 1,
      enemies: this.enemies,
      onFire: (e, muzzle, target, dmgMult, isLmg) => this.onEnemyFire(e, muzzle, target, dmgMult, isLmg),
      onMelee: (damage) => this.damagePlayer(damage * diff.enemyDamage, this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)))),
    };

    for (const e of this.enemies) e.update(ctx);
    // Cleanup old corpses
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].shouldRemove()) {
        this.enemies[i].dispose(this.scene);
        this.enemies.splice(i, 1);
      }
    }

    // Level completion check
    const info = getLevelInfo(this.level);
    const aliveCount = this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
    if (this.mode !== 'blitz' && this.mode !== 'gungame' && (this.levelKills >= info.target || (this.spawnedCount >= info.target && aliveCount === 0))) {
      this.completeLevel();
    }
  }

  private onEnemyFire(e: Enemy, muzzle: THREE.Vector3, target: THREE.Vector3, dmgMult: number, isLmg?: boolean) {
    const dir = target.clone().sub(muzzle);
    const dist = dir.length();
    if (dist < 0.1) return;
    dir.multiplyScalar(1 / dist);

    // Muzzle flash world & sound
    this.effects.muzzleFlashWorld(muzzle, isLmg);
    if (dist < 38) this.flashWorldLight(muzzle, 3.5, 0xffa64d, 0.06);
    sound.shot(isLmg ? 'lmg' : 'enemy', muzzle.distanceTo(this.pos), Math.atan2(muzzle.x - this.pos.x, muzzle.z - this.pos.z));

    // Ray from muzzle toward target direction; check world obstruction first
    const wallHit = raycastWorld(this.world.colliders, muzzle, dir, dist + 4);

    // Check if ray hits player body (capsule approximated by 2 spheres: chest & legs, plus head)
    let hitsPlayer = false;
    let playerT = dist;
    const sphereHit = (center: THREE.Vector3, r: number) => {
      const ox = muzzle.x - center.x, oy = muzzle.y - center.y, oz = muzzle.z - center.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const c = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - c;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t >= 0 ? t : -1;
    };
    const headC = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    const chestC = new THREE.Vector3(this.pos.x, this.pos.y + (this.isCrouching ? 0.8 : 1.15), this.pos.z);
    const legC = new THREE.Vector3(this.pos.x, this.pos.y + 0.45, this.pos.z);
    for (const [c, r] of [[headC, 0.22], [chestC, 0.36], [legC, 0.3]] as [THREE.Vector3, number][]) {
      const t = sphereHit(c, r);
      if (t >= 0 && t < playerT) {
        if (!wallHit || wallHit.dist > t - 0.05) {
          playerT = t;
          hitsPlayer = true;
        }
      }
    }

    const tracerEnd = hitsPlayer
      ? muzzle.clone().addScaledVector(dir, playerT)
      : wallHit
        ? wallHit.point
        : muzzle.clone().addScaledVector(dir, dist + 3);
    this.effects.addTracer(muzzle, tracerEnd, true);

    if (hitsPlayer) {
      const baseDmg = e.kind === 'marksman' ? 22 : isLmg ? 9.5 : e.kind === 'rusher' ? 6.5 : 8.5;
      this.damagePlayer(baseDmg * dmgMult, muzzle);
    } else if (wallHit) {
      // Impact effects only near player to save CPU
      if (wallHit.point.distanceTo(this.pos) < 35) {
        this.effects.impact(wallHit.point, wallHit.normal, wallHit.mat);
      }
    }
  }

  private onEnemyKilled(e: Enemy, headshot: boolean, weaponLabel: string, method: 'gun' | 'explosion' | 'melee') {
    this.kills++;
    this.levelKills++;
    if (headshot) this.headshots++;
    this.streakCount++;
    this.airstrikeCharge = Math.min(5, this.airstrikeCharge + 1);

    const diffMult = DIFFICULTIES[this.difficulty].scoreMult * GAME_MODES[this.mode].scoreMult;
    let pts = Math.round(e.scoreValue * diffMult);
    if (headshot) pts = Math.round(pts * 1.5);
    if (method === 'explosion') pts += 50;

    // Multi-kill window
    this.multiKillTimer = 3.4;
    this.multiKillCount++;
    let medalTitle = 'ELIMINATED';
    let medalKind: MedalItem['kind'] = 'kill';
    if (method === 'melee') { medalTitle = 'KNIFE TAKEDOWN'; medalKind = 'melee'; }
    else if (method === 'explosion') { medalTitle = e.kind === 'juggernaut' ? 'JUGGERNAUT DOWN' : 'BLAST KILL'; medalKind = 'blast'; }
    else if (headshot) { medalTitle = 'HEADSHOT'; medalKind = 'headshot'; }

    if (this.multiKillCount === 2) { medalTitle = 'DOUBLE KILL'; pts += 80; medalKind = 'multi'; }
    else if (this.multiKillCount === 3) { medalTitle = 'TRIPLE KILL'; pts += 160; medalKind = 'multi'; }
    else if (this.multiKillCount >= 4) { medalTitle = 'CARNAGE'; pts += 250; medalKind = 'multi'; }

    // Streak milestone medals (separate announcement via extra medal item)
    if (this.streakCount > 0 && this.streakCount % 5 === 0) {
      const bonus = this.streakCount * 20;
      pts += bonus;
      this.addMedal(`${this.streakCount} KILL STREAK`, bonus, 'streak');
    }

    this.score += pts;
    this.credits += pts;
    if (!this.newRecord && this.score > this.highScore) {
      this.newRecord = true;
      try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ }
      this.highScore = this.score;
    }

    this.addMedal(medalTitle, pts, medalKind);
    this.killFeed.unshift({ id: this.nextFeedId++, killer: this.custom.callsign || 'YOU', weapon: weaponLabel, victim: e.label, headshot, playerInvolved: true });
    if (this.killFeed.length > 5) this.killFeed.pop();

    this.afterKill(e, headshot, method);
    // Drops on ground at corpse position
    this.spawnLoot(e.pos, e.kind);
  }

  private addMedal(title: string, points: number, kind: MedalItem['kind']) {
    const id = this.nextFeedId++;
    this.medals.push({ id, title, points, kind });
    if (this.medals.length > 4) this.medals.shift();
    setTimeout(() => {
      this.medals = this.medals.filter((m) => m.id !== id);
    }, 1900);
  }

  private spawnLoot(pos: THREE.Vector3, kind: EnemyKind) {
    const spawnItem = (type: Pickup['kind'], ox: number, oz: number) => {
      if (this.pickups.length > 32) return;
      const g = new THREE.Group();
      if (type === 'ammo') {
        const b = new THREE.Mesh(boxGeo(0.32, 0.2, 0.22, 1), new THREE.MeshStandardMaterial({ color: 0x4b5636, roughness: 0.7 }));
        b.position.y = 0.1;
        g.add(b);
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.24), new THREE.MeshBasicMaterial({ color: 0xf5b942 }));
        s.position.y = 0.19;
        g.add(s);
      } else if (type === 'armor') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.05), new THREE.MeshStandardMaterial({ color: 0x3b8dd6, emissive: 0x134a80, emissiveIntensity: 0.7, roughness: 0.4 }));
        b.position.y = 0.18;
        b.rotation.x = 0.3;
        g.add(b);
      } else {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.26), new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.5 }));
        b.position.y = 0.1;
        g.add(b);
        const crossMat = new THREE.MeshBasicMaterial({ color: 0xd92323 });
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.05), crossMat);
        c1.position.y = 0.195;
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.16), crossMat);
        c2.position.y = 0.195;
        g.add(c1, c2);
      }
      const p = new THREE.Vector3(pos.x + ox, getGroundHeightAt(this.world, pos.x + ox, pos.z + oz, pos.y, 0.2), pos.z + oz);
      g.position.copy(p);
      this.scene.add(g);
      this.pickups.push({ kind: type, pos: p, mesh: g, life: 32, phase: Math.random() * 6 });
    };

    spawnItem('ammo', (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6);
    const r = Math.random();
    if (kind === 'juggernaut') {
      spawnItem('armor', 0.6, 0.2);
      spawnItem('armor', -0.6, -0.2);
      spawnItem('ammo', 0, 0.7);
    } else {
      if (r < 0.34) spawnItem('armor', 0.5, -0.3);
      else if (r < 0.52) spawnItem('health', -0.5, 0.3);
    }
  }

  private updatePickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      p.phase += dt * 3;
      // Gentle hover glow effect via slight rotation, stay near ground
      p.mesh.rotation.y = p.phase * 0.5;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
        continue;
      }
      const d = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
      const dy = Math.abs(p.pos.y - this.pos.y);
      if (d < 1.45 && dy < 1.4) {
        if (p.kind === 'ammo') {
          for (let w = 0; w < WEAPONS.length; w++) {
            const mult = w === this.weaponIndex ? 1.0 : 0.35;
            const give = Math.round(this.getMagSize(w) * mult);
            this.reserve[w] = Math.min(WEAPONS[w].maxReserve, this.reserve[w] + give);
          }
          sound.pickup('ammo');
          this.addPickupText('AMMO RESUPPLIED');
        } else if (p.kind === 'armor') {
          if (this.armor >= this.maxArmor) continue; // leave plate on ground if full!
          const gain = Math.min(25, this.maxArmor - this.armor);
          this.armor += gain;
          sound.pickup('armor');
          this.addPickupText(`ARMOR PLATE +${Math.round(gain)}`);
        } else {
          if (this.health >= this.maxHealth) continue;
          const gain = Math.min(40, this.maxHealth - this.health);
          this.health += gain;
          sound.pickup('health');
          this.addPickupText(`STIM SHOT +${Math.round(gain)} HP`);
        }
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
      }
    }

    // Supply crate proximity (cooldown-based full resupply)
    for (const s of this.supplyPoints) {
      if (s.cooldown > 0) continue;
      const d = Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z);
      const dy = Math.abs(s.pos.y - this.pos.y);
      if (d < 2.4 && dy < 2.5) {
        let needed = false;
        for (let w = 0; w < WEAPONS.length; w++) {
          if (this.reserve[w] < WEAPONS[w].maxReserve || this.mag[w] < this.getMagSize(w)) needed = true;
        }
        if (this.armor < this.maxArmor) needed = true;
        if (!needed) continue;
        for (let w = 0; w < WEAPONS.length; w++) {
          this.reserve[w] = WEAPONS[w].maxReserve;
          this.mag[w] = this.getMagSize(w);
        }
        this.armor = this.maxArmor;
        s.cooldown = 40;
        sound.pickup('ammo');
        this.addPickupText('SUPPLY CRATE — FULL AMMO & ARMOR');
      }
    }
  }

  private addPickupText(text: string) {
    const id = this.nextFeedId++;
    this.pickupsFeed.push({ id, text });
    if (this.pickupsFeed.length > 3) this.pickupsFeed.shift();
    setTimeout(() => {
      this.pickupsFeed = this.pickupsFeed.filter((p) => p.id !== id);
    }, 1800);
  }

  private completeLevel() {
    if (this.phase !== 'playing') return;
    const bonus = this.level * 200;
    this.score += bonus;
    this.credits += bonus + 150;
    sound.levelComplete();
    if (this.score > this.highScore) {
      this.highScore = this.score;
      try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ }
    }
    if (this.level >= this.bestLevel) {
      this.bestLevel = this.level + 1;
      try { localStorage.setItem(BESTLEVEL_KEY, String(this.bestLevel)); } catch { /* ignore */ }
    }

    // Clear enemy lasers & grenades & bombs so intermission is safe & clean
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 120);
    this.adsTarget = false;
    this.fireHeld = false;
    this.touchFireHeld = false;
    this.secondFireHeld = false;
    this.keys.clear();
    this.pendingBombs.forEach((b) => { if (b.ring) b.ring.visible = false; });
    this.pendingBombs = [];
    for (const g of this.grenades) { g.active = false; g.mesh.visible = false; }

    this.banner = null;
    this.setPhase('intermission');
  }

  private damagePlayer(amount: number, attackerPos: THREE.Vector3) {
    if (this.phase !== 'playing') return;
    if (this.mode === 'hardcore') amount *= 2.4;
    this.lastHurtAt = this.clockTime;
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.45);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount * 0.012);
    sound.hurt();

    // Armor absorbs first (Warzone style)
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    if (amount > 0) {
      this.health -= amount;
    }

    // Directional indicator relative to screen facing
    const dx = attackerPos.x - this.pos.x, dz = attackerPos.z - this.pos.z;
    const rProj = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    const fProj = -(dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw));
    const angle = Math.atan2(rProj, fProj);
    this.hurtDirs.push({ id: this.nextFeedId++, angle, t: this.clockTime });
    if (this.hurtDirs.length > 6) this.hurtDirs.shift();

    if (this.health <= 0) {
      this.health = 0;
      this.triggerGameOver();
    }
  }

  private triggerGameOver(reason: 'kia' | 'timeup' | 'victory' = 'kia') {
    if (this.phase !== 'playing') return;
    this.endReason = reason;
    this.commitXp();
    this.mapOpen = false;
    this.suppressPointerPause = true;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    setTimeout(() => { this.suppressPointerPause = false; }, 150);
    this.fireHeld = false;
    this.touchFireHeld = false;
    this.secondFireHeld = false;
    this.adsTarget = false;
    this.keys.clear();
    if (this.score > this.highScore) {
      this.highScore = this.score;
      try { localStorage.setItem(HIGHSCORE_KEY, String(this.score)); } catch { /* ignore */ }
    }
    if (this.level > this.bestLevel) {
      this.bestLevel = this.level;
      try { localStorage.setItem(BESTLEVEL_KEY, String(this.bestLevel)); } catch { /* ignore */ }
    }
    if (reason === 'kia') sound.explosion(0, 0); else sound.levelComplete();
    this.setPhase('gameover');
  }

  // ---------------- Grenades, Barrels & Airstrike Explosions ----------------

  private damageBarrel(b: { hp: number; alive: boolean; pos: THREE.Vector3; mesh: THREE.Group; collider: { blocksMove: boolean; blocksBullet: boolean } }, dmg: number) {
    if (!b.alive) return;
    b.hp -= dmg;
    if (b.hp <= 0) {
      b.alive = false;
      b.mesh.visible = false;
      b.collider.blocksMove = false;
      b.collider.blocksBullet = false;
      const ep = b.pos.clone();
      ep.y += 0.65;
      // Schedule tiny delay for chain reaction feel when triggered by explosion? Direct immediate looks punchy!
      this.explodeAt(ep, 8.5, 340, true, true);
    }
  }

  private explodeAt(pos: THREE.Vector3, radius: number, maxDamage: number, fromPlayer: boolean, fromBarrel = false) {
    this.effects.explosion(pos, radius);
    const distP = pos.distanceTo(this.camera.position);
    sound.explosion(distP, Math.atan2(pos.x - this.pos.x, pos.z - this.pos.z));
    this.flashWorldLight(pos, 45, 0xff8a2a, 0.32);
    this.shakeTrauma = Math.min(1.2, this.shakeTrauma + Math.max(0, 1.4 - distP * 0.045));
    if (distP < 24) this.flashScreen = Math.min(0.65, Math.max(this.flashScreen, 0.45 * (1 - distP / 24)));

    let killsHere = 0;
    const tmpC = new THREE.Vector3();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.getChestWorld(tmpC);
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
      const vert = Math.abs(e.pos.y - pos.y);
      const effD = Math.hypot(d, vert);
      if (effD > radius) continue;
      // Check blast LOS from slightly above blast origin so walls protect targets
      const blastOrigin = new THREE.Vector3(pos.x, pos.y + 0.4, pos.z);
      if (!hasLineOfSight(this.world.colliders, blastOrigin, tmpC)) continue;
      const falloff = 1 - (effD / radius) * 0.72;
      const dmg = maxDamage * falloff;
      const killed = e.takeDamage(dmg, false, true);
      this.effects.impact(tmpC, new THREE.Vector3(0, 1, 0), 'flesh');
      if (killed) {
        killsHere++;
        this.onEnemyKilled(e, false, fromBarrel ? 'BARREL' : 'EXPLOSIVE', 'explosion');
      }
    }

    // Chain-detonate other barrels in radius (with slight randomness via immediate loop guard `alive` flag prevents recursion loops!)
    for (const b of this.world.barrels) {
      if (!b.alive) continue;
      const bd = Math.hypot(b.pos.x - pos.x, b.pos.z - pos.z);
      if (bd <= radius * 0.92 && b.pos.distanceTo(pos) > 0.2) {
        this.damageBarrel(b, 200);
      }
    }

    // Player self-damage if close (reduced for friendly-thrown ordnance)
    const pd = Math.hypot(this.pos.x - pos.x, this.pos.z - pos.z);
    const pv = Math.abs(this.pos.y - pos.y);
    const totalD = Math.hypot(pd, pv);
    if (totalD < radius * 0.85) {
      const blastO = new THREE.Vector3(pos.x, pos.y + 0.4, pos.z);
      if (hasLineOfSight(this.world.colliders, blastO, new THREE.Vector3(this.pos.x, this.pos.y + 1, this.pos.z))) {
        const ratio = 1 - totalD / (radius * 0.85);
        const selfMult = fromPlayer ? 0.38 : 0.65;
        this.damagePlayer(maxDamage * ratio * selfMult * 0.5 * (this.perkSet.has('blastshield') ? 0.25 : 1), pos);
      }
    }
    void killsHere;
  }

  private stickGrenade(g: Grenade) {
    g.stuck = true;
    g.vel.set(0, 0, 0);
    g.timer = Math.min(g.timer, 1.4);
    g.mesh.position.copy(g.pos);
    sound.bounce(g.pos.distanceTo(this.pos), Math.atan2(g.pos.x - this.pos.x, g.pos.z - this.pos.z));
  }

  private updateGrenades(dt: number) {
    const dmgMul = 1 + 0.12 * this.upgradeRanks.damage;
    for (const g of this.grenades) {
      if (!g.active) continue;
      g.timer -= dt;
      g.bounceCd -= dt;
      if (g.timer <= 0) {
        g.active = false;
        g.mesh.visible = false;
        if (g.kind === 'flash') this.flashBang(g.pos.clone());
        else if (g.kind === 'molotov') this.igniteAt(g.pos.clone());
        else if (g.kind === 'semtex') this.explodeAt(g.pos.clone(), 9.5, 380 * dmgMul, true, false);
        else this.explodeAt(g.pos.clone(), 8.5, 300 * dmgMul, true, false);
        continue;
      }
      if (g.stuck) { g.mesh.position.copy(g.pos); continue; }
      const prev = g.pos.clone();
      g.vel.y -= 16.5 * dt;
      const step = this._v1.copy(g.vel).multiplyScalar(dt);
      const stepLen = step.length();
      if (stepLen > 1e-5) {
        const dir = this._v2.copy(step).multiplyScalar(1 / stepLen);
        const hit = raycastWorld(this.world.colliders, prev, dir, stepLen + 0.08);
        if (hit) {
          g.pos.copy(hit.point).addScaledVector(hit.normal, 0.085);
          if (g.kind === 'molotov') { g.active = false; g.mesh.visible = false; this.igniteAt(g.pos.clone()); continue; }
          if (g.kind === 'semtex') { this.stickGrenade(g); continue; }
          const vn = g.vel.dot(hit.normal);
          if (vn < 0) {
            g.vel.addScaledVector(hit.normal, -1.42 * vn);
            g.vel.multiplyScalar(0.65);
            if (Math.abs(vn) > 1.8 && g.bounceCd <= 0) {
              g.bounceCd = 0.12;
              sound.bounce(g.pos.distanceTo(this.pos), Math.atan2(g.pos.x - this.pos.x, g.pos.z - this.pos.z));
            }
          }
        } else {
          g.pos.add(step);
        }
      }
      const gy = getGroundHeightAt(this.world, g.pos.x, g.pos.z, g.pos.y, 0.1, 0.5) + 0.07;
      if (g.pos.y < gy) {
        g.pos.y = gy;
        if (g.kind === 'molotov') { g.active = false; g.mesh.visible = false; this.igniteAt(g.pos.clone()); continue; }
        if (g.kind === 'semtex') { this.stickGrenade(g); continue; }
        if (g.vel.y < -1.5) {
          g.vel.y = -g.vel.y * 0.4;
          g.vel.x *= 0.72;
          g.vel.z *= 0.72;
          if (g.bounceCd <= 0) {
            g.bounceCd = 0.12;
            sound.bounce(g.pos.distanceTo(this.pos), Math.atan2(g.pos.x - this.pos.x, g.pos.z - this.pos.z));
          }
        } else {
          g.vel.y = 0;
          g.vel.x *= 0.88;
          g.vel.z *= 0.88;
        }
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * g.vel.length() * 2;
    }
  }

  private updateExplosionsAndBombs(dt: number) {
    if (this.airstrikeActive) {
      this.airstrikeTimer -= dt;
      if (this.airstrikeTimer <= 0) this.airstrikeActive = false;
    }
    for (let i = this.pendingBombs.length - 1; i >= 0; i--) {
      const b = this.pendingBombs[i];
      const nowT = this.timeElapsed;
      void nowT;
      b.impactTime -= dt;
      if (b.ring) {
        b.ring.rotation.y += dt * 2;
        (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(this.clockTime * 20) * 0.25;
      }
      if (!b.whistled && b.impactTime <= 1.05) {
        b.whistled = true;
        sound.whistle();
      }
      if (b.impactTime <= 0) {
        if (b.ring) b.ring.visible = false;
        this.explodeAt(b.pos.clone(), 11.5, 520, false, false);
        this.pendingBombs.splice(i, 1);
      }
    }
    if (this.multiKillTimer > 0) {
      this.multiKillTimer -= dt;
      if (this.multiKillTimer <= 0) this.multiKillCount = 0;
    }
    // Clear old damage direction indicators (>1.2s)
    if (this.hurtDirs.length > 0 && this.clockTime - this.hurtDirs[0].t > 1.2) {
      this.hurtDirs = this.hurtDirs.filter((h) => this.clockTime - h.t <= 1.2);
    }
    // Decay viewmodel flash sprite
    if (this.viewFlashTime > 0) {
      this.viewFlashTime -= dt;
      this.viewSprite.visible = true;
      const model = this.weaponModels[this.weaponIndex];
      model.muzzle.updateMatrixWorld(true);
      // Get muzzle local position relative to viewRoot
      const p = new THREE.Vector3();
      model.muzzle.getWorldPosition(p);
      this.viewSprite.position.copy(p);
      const size = WEAPONS[this.weaponIndex].id === 'ax50' ? 0.55 : WEAPONS[this.weaponIndex].id === 'm4' ? 0.24 : 0.36;
      this.viewSprite.scale.set(size, size, 1);
      this.viewSprite.material.rotation = Math.random() * Math.PI * 2;
      this.viewFlashLight.position.copy(p).add(new THREE.Vector3(0, 0.05, 0.2));
      this.viewFlashLight.intensity = 7;
    } else if (this.viewSprite) {
      this.viewSprite.visible = false;
      this.viewFlashLight.intensity = 0;
    }
  }

  // ---------------- Map loading & weapon models ----------------

  private loadMap(mapId: MapId) {
    const tex = this.texRef;
    const q = this.settings.quality;
    if (this.world) {
      this.scene.traverse((o) => {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if (g && typeof g.dispose === 'function') g.dispose();
      });
    }
    this.scene = new THREE.Scene();
    let env = this.envCache.get(mapId);
    if (!env) {
      env = createEnvironmentMap(this.renderer, MAPS[mapId].env);
      this.envCache.set(mapId, env);
    }
    applyEnvToMaterials(tex, env);
    const shadowSize = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
    this.world = buildMapWorld(this.scene, tex, mapId, shadowSize, autoTouch());
    this.world.sunLight.castShadow = q !== 'low';
    this.scene.environment = env;
    if (mapId !== 'alrashid') this.scene.environmentIntensity = mapId === 'frost' ? 0.3 : 0.42;
    this.renderer.toneMappingExposure = this.world.exposure;
    this.effects = new EffectsManager(this.scene, createSpriteTextures(), q);
    this.effects.weather = this.world.weather;

    this.radarBuildings = [];
    for (const c of this.world.colliders) {
      if (c.hh < 15 && c.hh >= 1.2 && c.hw * c.hd * 4 > 14) this.radarBuildings.push({ x: c.cx, z: c.cz, w: c.hw * 2, d: c.hd * 2 });
    }

    // per-scene pools: muzzle/explosion lights, laser, grenades, supply crates, airstrike rings
    this.flashLights = [];
    this.flashCursor = 0;
    for (let i = 0; i < 5; i++) {
      const pl = new THREE.PointLight(0xffb45c, 0, 24, 1.8);
      this.scene.add(pl);
      this.flashLights.push({ light: pl, time: 0, maxTime: 0.1 });
    }
    const beamGeo = new THREE.CylinderGeometry(0.004, 0.004, 1, 6);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5);
    this.laserLine = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xff2218, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.laserLine.visible = false;
    this.scene.add(this.laserLine);
    this.laserDot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3322 }));
    this.laserDot.visible = false;
    this.scene.add(this.laserDot);

    this.grenades = [];
    const gGeo = new THREE.SphereGeometry(0.07, 12, 12);
    const kindCol: Record<string, number> = { frag: 0x3e4a2e, semtex: 0x9a7a38, molotov: 0xa5421f, flash: 0xcfd6dc };
    this.grenMats = {};
    for (const k of Object.keys(kindCol)) this.grenMats[k] = new THREE.MeshStandardMaterial({ color: kindCol[k], roughness: 0.55, metalness: 0.3 });
    for (let i = 0; i < 10; i++) {
      const gm = new THREE.Group();
      gm.add(new THREE.Mesh(gGeo, this.grenMats.frag));
      gm.visible = false;
      this.scene.add(gm);
      this.grenades.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), timer: 0, mesh: gm, bounceCd: 0, kind: 'frag', stuck: false });
    }
    this.supplyPoints = [];
    this.setupSupplyCrates();
    this.bombRingsPool = [];
    const brGeo = new THREE.RingGeometry(2.6, 3.0, 40);
    brGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const rm = new THREE.Mesh(brGeo, new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
      rm.visible = false;
      this.scene.add(rm);
      this.bombRingsPool.push(rm);
    }
    this.sentries = [];
    this.fireZones = [];
    this.pickups = [];
    this.pendingBombs = [];
    if (this.worldPass) this.worldPass.scene = this.scene;
    this.wScene.environment = env;
    this.mapId = mapId;
    this.zoneName = '';
    this.zoneTimer = 0;
  }

  private attachmentsForWeapon(id: WeaponId): AttachmentSpec {
    for (let i = 0; i < this.loadout.slots.length; i++) {
      if (this.loadout.slots[i] === id) {
        return this.loadout.attachments?.[i] ?? defaultAttachments();
      }
    }
    // gungame ladder weapon: inherit the primary slot's attachments
    return this.loadout.attachments?.[0] ?? defaultAttachments();
  }



  private spec(i: number): WeaponSpec {
    const att = this.activeAttachments[i];
    return att ? applyAttachments(WEAPONS[i], att) : WEAPONS[i];
  }

  private rebuildWeapons() {
    const tex = this.texRef;
    for (const m of this.weaponModels) this.viewRoot.remove(m.group);
    this.weaponModels = [];
    for (const spec of WEAPONS) {
      const att = this.attachmentsForWeapon(spec.id);
      const m = buildWeaponModel(spec.id, tex, this.custom, att);
      m.group.visible = false;
      this.viewRoot.add(m.group);
      this.weaponModels.push(m);
    }
    const cur = this.weaponModels[this.weaponIndex] || this.weaponModels[0];
    cur.group.visible = true;
    this.gunPos.copy(cur.hipPos);
  }

  private lethalBase(): number {
    return LETHALS.find((l) => l.id === this.loadout.lethal)?.base ?? 3;
  }

  // ---------------- Slots, gadgets & lethals ----------------

  public switchSlot(slot: number) {
    if (this.mode === 'gungame') return;
    const wi = this.slotWeapons[slot];
    if (wi === undefined) return;
    this.switchWeapon(wi);
  }

  private throwGrenadeKind(kind: Grenade['kind'], timer?: number) {
    this.throwAnim = 0.48;
    this.adsTarget = false;
    sound.grenadeThrow();
    const g = this.grenades.find((it) => !it.active) || this.grenades[0];
    g.active = true;
    g.stuck = false;
    g.kind = kind;
    (g.mesh.children[0] as THREE.Mesh).material = this.grenMats[kind];
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    g.pos.copy(this.camera.position).addScaledVector(fwd, 0.55);
    g.pos.y -= 0.12;
    g.vel.copy(fwd).multiplyScalar(17.5);
    g.vel.y += 4.4;
    g.vel.addScaledVector(this.vel, 0.45);
    g.timer = timer ?? (kind === 'semtex' ? 3.2 : kind === 'molotov' ? 5 : kind === 'flash' ? 1.3 : 2.05);
    g.bounceCd = 0;
    g.mesh.visible = true;
    g.mesh.position.copy(g.pos);
  }

  public triggerGadget() {
    if (this.phase !== 'playing') return;
    if (this.gadgetUses <= 0) { sound.dryFire(); return; }
    if (this.gadgetCd > 0 || this.throwAnim > 0) return;
    const def = GADGETS.find((g) => g.id === this.loadout.gadget)!;
    this.gadgetUses--;
    this.gadgetCd = def.cooldown;
    switch (def.id) {
      case 'flashbang':
        this.throwGrenadeKind('flash');
        break;
      case 'stim':
        this.health = Math.min(this.maxHealth, this.health + 60);
        this.stimTimer = 6;
        sound.pickup('health');
        this.addPickupText('COMBAT STIM — +60 HP / SPEED BOOST');
        break;
      case 'uav':
        this.uavTimer = 14;
        sound.radioBeep(3);
        this.addPickupText('UAV ONLINE — ALL HOSTILES MARKED');
        break;
      case 'sentry':
        this.deploySentry();
        break;
    }
    this.emitHud();
  }

  private deploySentry() {
    while (this.sentries.length >= 2) {
      const old = this.sentries.shift()!;
      this.scene.remove(old.group);
    }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    fwd.y = 0;
    fwd.normalize();
    const px = this.pos.x + fwd.x * 1.8, pz = this.pos.z + fwd.z * 1.8;
    const py = getGroundHeightAt(this.world, px, pz, this.pos.y, 0.3, 0.6);
    const group = new THREE.Group();
    group.position.set(px, py, pz);
    const dark = this.texRef.darkMetal;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.74, 6), dark);
      leg.position.set(Math.sin(a) * 0.2, 0.34, Math.cos(a) * 0.2);
      leg.rotation.set(Math.cos(a) * 0.38, 0, -Math.sin(a) * 0.38);
      leg.castShadow = true;
      group.add(leg);
    }
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.3, 10), dark);
    post.position.y = 0.66;
    group.add(post);
    const head = new THREE.Group();
    head.position.y = 0.86;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.34), this.texRef.metalOlive);
    body.castShadow = true;
    head.add(body);
    const barrelGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.5, 10);
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, this.texRef.gunMetal);
    barrel.position.set(0, 0.02, 0.36);
    head.add(barrel);
    const ammo = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.2), this.texRef.crateOlive);
    ammo.position.set(0.16, -0.04, -0.02);
    head.add(ammo);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.02), new THREE.MeshStandardMaterial({ color: 0x0a2a30, emissive: 0x22d3ee, emissiveIntensity: 3 }));
    led.position.set(0, 0.07, 0.18);
    head.add(led);
    group.add(head);
    this.scene.add(group);
    group.updateMatrixWorld(true);
    this.sentries.push({ group, head, pos: new THREE.Vector3(px, py + 0.86, pz), t: 30, cd: 0.5 });
    sound.pickup('ammo');
    this.addPickupText('SENTRY TURRET DEPLOYED — 30s');
  }

  private igniteAt(pos: THREE.Vector3) {
    this.fireZones.push({ pos: pos.clone(), t: 6.5, r: 4.2, tick: 0 });
    const d = pos.distanceTo(this.camera.position);
    sound.explosion(d + 38, Math.atan2(pos.x - this.pos.x, pos.z - this.pos.z));
    this.flashWorldLight(new THREE.Vector3(pos.x, pos.y + 1, pos.z), 22, 0xff7a22, 0.4);
    for (let i = 0; i < 8; i++) this.effects.fireZone(pos, 4.2);
  }

  private flashBang(pos: THREE.Vector3) {
    this.effects.flashBang(pos);
    this.flashWorldLight(pos, 70, 0xffffff, 0.25);
    const distP = pos.distanceTo(this.camera.position);
    sound.explosion(distP + 32, Math.atan2(pos.x - this.pos.x, pos.z - this.pos.z));
    const origin = new THREE.Vector3(pos.x, pos.y + 0.4, pos.z);
    const tc = new THREE.Vector3();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.getChestWorld(tc);
      const d = origin.distanceTo(tc);
      if (d <= 14 && hasLineOfSight(this.world.colliders, origin, tc)) e.stun(5.2 - d * 0.12);
    }
    if (distP < 13 && hasLineOfSight(this.world.colliders, origin, this.camera.position)) {
      this.stunFlash = Math.max(this.stunFlash, Math.max(0.45, 1 - distP / 15));
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.4);
    }
  }

  private updateGadgets(dt: number) {
    this.gadgetCd = Math.max(0, this.gadgetCd - dt);
    this.stimTimer = Math.max(0, this.stimTimer - dt);
    this.uavTimer = Math.max(0, this.uavTimer - dt);
    this.stunFlash = Math.max(0, this.stunFlash - dt * 0.4);

    const tc = this._v2;
    for (let i = this.sentries.length - 1; i >= 0; i--) {
      const s = this.sentries[i];
      s.t -= dt;
      s.cd -= dt;
      if (s.t <= 0) { this.scene.remove(s.group); this.sentries.splice(i, 1); continue; }
      const mz = s.head.localToWorld(new THREE.Vector3(0, 0.02, 0.62));
      let best: Enemy | null = null;
      let bd = 46;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = e.pos.distanceTo(s.pos);
        if (d >= bd) continue;
        e.getChestWorld(tc);
        if (!hasLineOfSight(this.world.colliders, mz, tc)) continue;
        best = e;
        bd = d;
      }
      if (best) {
        best.getChestWorld(tc);
        s.head.lookAt(tc);
        if (s.cd <= 0) {
          s.cd = 0.11;
          const killed = best.takeDamage(13 * (1 + 0.12 * this.upgradeRanks.damage), false, false);
          this.effects.addTracer(mz, tc.clone(), false);
          this.effects.muzzleFlashWorld(mz);
          this.effects.impact(tc.clone(), new THREE.Vector3(0, 1, 0), 'flesh');
          sound.shot('enemy', Math.max(8, mz.distanceTo(this.pos)), Math.atan2(mz.x - this.pos.x, mz.z - this.pos.z));
          if (killed) this.onEnemyKilled(best, false, 'SENTRY', 'gun');
        }
      } else {
        s.head.rotation.y += dt * 0.9;
      }
    }

    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const z = this.fireZones[i];
      z.t -= dt;
      z.tick -= dt;
      if (z.t <= 0) { this.fireZones.splice(i, 1); continue; }
      this.effects.fireZone(z.pos, z.r);
      if (z.tick <= 0) {
        z.tick = 0.25;
        this.flashWorldLight(new THREE.Vector3(z.pos.x, 1, z.pos.z), 8, 0xff7a22, 0.3);
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (Math.hypot(e.pos.x - z.pos.x, e.pos.z - z.pos.z) < z.r) {
            if (e.takeDamage(9 * (1 + 0.1 * this.upgradeRanks.damage), false, true)) this.onEnemyKilled(e, false, 'MOLOTOV', 'explosion');
          }
        }
        if (Math.hypot(this.pos.x - z.pos.x, this.pos.z - z.pos.z) < z.r && Math.abs(this.pos.y - z.pos.y) < 1.5) this.damagePlayer(5, z.pos);
      }
    }
  }

  // ---------------- Game mode logic ----------------

  private updateModeLogic(dt: number) {
    this.zoneTimer -= dt;
    if (this.zoneTimer <= 0) {
      this.zoneTimer = 0.4;
      let name = '';
      for (const z of this.world.zones) {
        if (Math.hypot(this.pos.x - z.x, this.pos.z - z.z) < z.r) { name = z.name; break; }
      }
      if (name !== this.zoneName) {
        this.zoneName = name;
        if (name) this.zoneToastId++;
      }
    }
    if (this.mode === 'blitz') {
      this.modeTimeLeft -= dt;
      if (this.modeTimeLeft <= 0) {
        this.modeTimeLeft = 0;
        this.triggerGameOver('timeup');
      }
    }
  }

  private setGunGameWeapon(step: number) {
    const id = GUN_GAME_LADDER[Math.min(step, GUN_GAME_LADDER.length - 1)];
    const wi = Math.max(0, WEAPONS.findIndex((w) => w.id === id));
    this.slotWeapons = [wi];
    this.mag[wi] = this.getMagSize(wi);
    this.reserve[wi] = WEAPONS[wi].maxReserve;
    this.allowForce = true;
    this.switchWeapon(wi);
    this.allowForce = false;
  }

  private afterKill(e: Enemy, headshot: boolean, method: string) {
    this.xpGained += 8 + Math.round(e.scoreValue / 12) + (headshot ? 6 : 0) + (method === 'melee' ? 4 : 0);

    if (this.perkSet.has('bloodlust')) this.health = Math.min(this.maxHealth, this.health + 12);
    if (this.perkSet.has('scavenger') && this.mode !== 'gungame') {
      for (const wi of this.slotWeapons) {
        this.reserve[wi] = Math.min(WEAPONS[wi].maxReserve, this.reserve[wi] + Math.ceil(this.getMagSize(wi) * 0.3));
      }
      if (Math.random() < 0.22) this.grenadesCount = Math.min(this.maxGrenades, this.grenadesCount + 1);
    }

    if (this.mode === 'blitz') {
      this.modeTimeLeft = Math.min(240, this.modeTimeLeft + (headshot ? 4 : 2.5));
      const lv = 1 + Math.floor(this.kills / 10);
      if (lv > this.level) {
        this.level = lv;
        this.banner = { id: this.bannerId++, title: `ESCALATION — THREAT LEVEL ${lv}`, sub: 'Hostile strength increasing. Keep the clock alive.' };
        sound.radioBeep(2);
      }
    } else if (this.mode === 'gungame') {
      const lv = 1 + Math.floor(this.kills / 5);
      if (lv > this.level) this.level = lv;
      const step = Math.floor(this.kills / 2);
      if (step >= GUN_GAME_LADDER.length) {
        this.triggerGameOver('victory');
      } else if (step !== this.gunGameStep) {
        this.gunGameStep = step;
        this.setGunGameWeapon(step);
        const wi = this.slotWeapons[0];
        this.addPickupText(`NEW WEAPON: ${WEAPONS[wi].name}`);
        sound.radioBeep(2);
      }
    }
  }

  private commitXp() {
    if (this.xpCommitted) return;
    this.xpCommitted = true;
    this.xpGained += Math.floor(this.score / 25) + (this.endReason === 'victory' ? 250 : 0);
    this.totalXp += this.xpGained;
    try { localStorage.setItem(XP_KEY, String(this.totalXp)); } catch { /* ignore */ }
  }

  // ---------------- Tactical map overlay ----------------

  public setMapCanvas(c: HTMLCanvasElement | null) { this.mapCanvas = c; }

  public toggleMap() {
    if (this.phase !== 'playing' && !this.mapOpen) return;
    this.mapOpen = !this.mapOpen;
    sound.uiClick();
    this.emitHud();
  }

  public getTotalXp() { return this.totalXp; }

  private drawTacticalMap() {
    const c = this.mapCanvas;
    if (!c || !this.mapOpen) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const S = c.width;
    const B = this.world.bounds;
    const k = (S - 56) / (B * 2);
    const tx = (x: number) => S / 2 + x * k;
    const tz = (z: number) => S / 2 + z * k;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(7, 13, 17, 0.94)';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(120, 160, 180, 0.12)';
    ctx.lineWidth = 1;
    for (let g = -B; g <= B; g += 20) {
      ctx.beginPath(); ctx.moveTo(tx(g), tz(-B)); ctx.lineTo(tx(g), tz(B)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx(-B), tz(g)); ctx.lineTo(tx(B), tz(g)); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(tx(-B), tz(-B), B * 2 * k, B * 2 * k);

    for (const col of this.world.colliders) {
      if (col.hh > 15 || col.hh < 0.4) continue;
      const area = col.hw * col.hd * 4;
      if (area < 0.5) continue;
      ctx.save();
      ctx.translate(tx(col.cx), tz(col.cz));
      ctx.rotate(-col.yaw);
      const tall = col.hh > 3;
      ctx.fillStyle = tall ? 'rgba(150, 175, 190, 0.5)' : 'rgba(110, 135, 150, 0.4)';
      ctx.fillRect(-col.hw * k, -col.hd * k, col.hw * 2 * k, col.hd * 2 * k);
      ctx.restore();
    }

    ctx.font = '700 12px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    for (const z of this.world.zones) {
      ctx.strokeStyle = 'rgba(245, 166, 35, 0.14)';
      ctx.setLineDash([5, 6]);
      ctx.beginPath(); ctx.arc(tx(z.x), tz(z.z), z.r * k, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(245, 190, 90, 0.85)';
      ctx.fillText(z.name, tx(z.x), tz(z.z));
    }

    for (const s of this.supplyPoints) {
      ctx.fillStyle = s.cooldown <= 0 ? '#38bdf8' : 'rgba(56,189,248,0.3)';
      ctx.fillRect(tx(s.pos.x) - 4, tz(s.pos.z) - 4, 8, 8);
    }
    ctx.fillStyle = 'rgba(249, 115, 22, 0.8)';
    for (const b of this.world.barrels) {
      if (!b.alive) continue;
      ctx.beginPath(); ctx.arc(tx(b.pos.x), tz(b.pos.z), 2.4, 0, Math.PI * 2); ctx.fill();
    }
    const uav = this.uavTimer > 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const near = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 30;
      if (!uav && !near) continue;
      ctx.save();
      ctx.translate(tx(e.pos.x), tz(e.pos.z));
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = e.kind === 'juggernaut' ? '#fb923c' : '#ef4444';
      const sz = e.kind === 'juggernaut' ? 9 : 6;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    for (const s of this.sentries) {
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(tx(s.pos.x), tz(s.pos.z), 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.save();
    ctx.translate(tx(this.pos.x), tz(this.pos.z));
    ctx.rotate(-this.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#05080a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(-7, 8); ctx.lineTo(0, 4); ctx.lineTo(7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#f5b942';
    ctx.font = '700 18px "Barlow Condensed", sans-serif';
    ctx.fillText('N', S / 2, 22);
    ctx.font = '600 11px monospace';
    ctx.fillStyle = 'rgba(200,215,225,0.7)';
    ctx.fillText('20m', tx(-B) + 36, S - 14);
    ctx.fillRect(tx(-B) + 20, S - 10, 20 * k, 2);
  }

  // ---------------- Radar & Compass Canvases ----------------

  private drawCompass() {
    const c = this.compassCanvas;
    if (!c) return;
    if (this.phase !== 'playing' && this.phase !== 'paused') {
      const ctx0 = c.getContext('2d');
      if (ctx0) ctx0.clearRect(0, 0, c.width, c.height);
      return;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let headingDeg = (Math.atan2(fx, -fz) * 180) / Math.PI; // 0 = N, 90 = E
    headingDeg = ((headingDeg % 360) + 360) % 360;

    const pxPerDeg = W / 140; // 140 degrees visible
    // Background strip
    ctx.fillStyle = 'rgba(8, 11, 14, 0.42)';
    ctx.fillRect(0, 0, W, H);

    ctx.font = '700 15px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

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
        ctx.font = '700 15px "Barlow Condensed", sans-serif';
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(x - 0.8, H * 0.14, 1.6, 7);
      }
    }

    // Marks on compass: remaining enemies ping if few left or enemies nearby
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      const showPing = this.levelKills >= getLevelInfo(this.level).target - 4 && this.spawnedCount >= getLevelInfo(this.level).target || d < 28 || this.uavTimer > 0;
      if (!showPing) continue;
      let bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
      bearing = ((bearing % 360) + 360) % 360;
      let diff = bearing - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const x = W / 2 + Math.max(-W / 2 + 8, Math.min(W / 2 - 8, diff * pxPerDeg));
      ctx.fillStyle = e.kind === 'juggernaut' ? '#ff5a1f' : '#ef4444';
      ctx.beginPath();
      ctx.moveTo(x, H - 10);
      ctx.lineTo(x - 4, H - 3);
      ctx.lineTo(x + 4, H - 3);
      ctx.closePath();
      ctx.fill();
    }

    // Center caret
    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.moveTo(W / 2, H - 1);
    ctx.lineTo(W / 2 - 5, H - 8);
    ctx.lineTo(W / 2 + 5, H - 8);
    ctx.closePath();
    ctx.fill();
  }

  private drawRadar() {
    const c = this.radarCanvas;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const S = c.width;
    const cx = S / 2, cy = S / 2;
    ctx.clearRect(0, 0, S, S);
    if (this.phase !== 'playing' && this.phase !== 'paused') return;

    const R = S / 2 - 4;
    const range = 48; // meters shown to edge
    const scale = R / range;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10, 15, 18, 0.62)';
    ctx.fill();
    ctx.clip();

    // Translate so player at center, rotate world by yaw so player forward points UP
    ctx.save();
    ctx.translate(cx, cy);
    // Mapping: u = dx*cos - dz*sin, v = dx*sin + dz*cos (verified earlier)
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    ctx.transform(cos, sin, -sin, cos, 0, 0);
    // Note: transform(a,b,c,d) maps (u,v) -> (a*u + c*v, b*u + d*v). We want screen sx = dx*cos - dz*sin, sy = dx*sin + dz*cos.
    // So screen sx = c11*dx + c12*dz where c11 = cos, c12 = -sin; sy = s21*dx + s22*dz where s21 = sin, s22 = cos. Matches!
    const toU = (dx: number, dz: number) => dx * cos - dz * sin;
    const toV = (dx: number, dz: number) => dx * sin + dz * cos;

    // Grid rings (in screen space below)
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (const rr of [R * 0.35, R * 0.7]) {
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // Buildings footprints rotated into radar orientation
    ctx.fillStyle = 'rgba(150, 165, 175, 0.2)';
    ctx.strokeStyle = 'rgba(190, 205, 215, 0.22)';
    for (const b of this.radarBuildings) {
      ctx.save();
      const dx = b.x - this.pos.x, dz = b.z - this.pos.z;
      const ux = toU(dx, dz) * scale;
      const uy = toV(dx, dz) * scale;
      ctx.translate(cx + ux, cy + uy);
      ctx.rotate(-this.yaw); // aligns local building axes in rotated screen space
      ctx.fillRect(-b.w * scale * 0.5, -b.d * scale * 0.5, b.w * scale, b.d * scale);
      ctx.restore();
    }

    // Supply crates (cyan)
    for (const s of this.supplyPoints) {
      const dx = s.pos.x - this.pos.x, dz = s.pos.z - this.pos.z;
      const u = Math.max(-R + 6, Math.min(R - 6, toU(dx, dz) * scale));
      const v = Math.max(-R + 6, Math.min(R - 6, toV(dx, dz) * scale));
      ctx.fillStyle = s.cooldown <= 0 ? '#38bdf8' : 'rgba(56,189,248,0.35)';
      ctx.fillRect(cx + u - 3.5, cy + v - 3.5, 7, 7);
    }

    // Explosive barrels (tiny orange dots)
    ctx.fillStyle = 'rgba(249, 115, 22, 0.55)';
    for (const b of this.world.barrels) {
      if (!b.alive) continue;
      const dx = b.pos.x - this.pos.x, dz = b.pos.z - this.pos.z;
      if (Math.hypot(dx, dz) > range) continue;
      ctx.beginPath();
      ctx.arc(cx + toU(dx, dz) * scale, cy + toV(dx, dz) * scale, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pickups on ground nearby (tiny green/gold glints)
    ctx.fillStyle = 'rgba(250, 204, 21, 0.8)';
    for (const p of this.pickups) {
      const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
      if (Math.hypot(dx, dz) > range) continue;
      ctx.fillRect(cx + toU(dx, dz) * scale - 2, cy + toV(dx, dz) * scale - 2, 4, 4);
    }

    // Enemies (red diamonds — larger for Juggernaut)
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      let u = toU(dx, dz) * scale;
      let v = toV(dx, dz) * scale;
      const clampEdge = d > range;
      if (clampEdge && this.uavTimer <= 0 && this.levelKills < getLevelInfo(this.level).target - 4) continue;
      const distScreen = Math.hypot(u, v);
      if (distScreen > R - 7) {
        u = (u / distScreen) * (R - 7);
        v = (v / distScreen) * (R - 7);
      }
      const x = cx + u, y = cy + v;
      const size = e.kind === 'juggernaut' ? 5.5 : e.kind === 'marksman' ? 4 : 3.8;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = e.kind === 'juggernaut' ? '#fb923c' : '#ef4444';
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    }

    // View cone
    const fovRad = (this.camera.fov * Math.PI) / 180;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, -Math.PI / 2 - fovRad * 0.5, -Math.PI / 2 + fovRad * 0.5);
    ctx.closePath();
    ctx.fill();

    // Player center arrow
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0f12';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 5, cy + 5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Outer ring & cardinal N indicator
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // North marker on rim
    const northU = toU(0, -1) * (R + 2);
    const northV = toV(0, -1) * (R + 2);
    ctx.fillStyle = '#f5b942';
    ctx.font = 'bold 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + northU, cy + northV);
  }

  // ---------------- HUD Snapshot ----------------

  public emitHud() {
    const info = getLevelInfo(this.level);
    const i = this.weaponIndex;
    const snap: HudSnapshot = {
      phase: this.phase,
      score: Math.round(this.score),
      credits: Math.round(this.credits),
      highScore: Math.max(this.highScore, Math.round(this.score)),
      bestLevel: Math.max(this.bestLevel, this.level),
      kills: this.kills,
      headshots: this.headshots,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      level: this.level,
      levelName: info.name,
      levelSub: info.subtitle,
      levelKills: Math.min(info.target, this.levelKills),
      levelTarget: info.target,
      enemiesAlive: this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0),
      timeElapsed: this.timeElapsed,
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      armor: Math.ceil(this.armor),
      maxArmor: this.maxArmor,
      weaponIndex: i,
      weaponMag: [...this.mag],
      weaponMagSize: WEAPONS.map((_, idx) => this.getMagSize(idx)),
      weaponReserve: [...this.reserve],
      reloading: this.reloading,
      reloadProgress: this.reloading ? Math.min(1, this.reloadTimer / this.reloadDuration) : 0,
      grenades: this.grenadesCount,
      maxGrenades: this.maxGrenades,
      isADS: this.adsTarget && this.adsAmount > 0.5,
      scopeActive: this.isScopeOverlay() || (!!this.spec(i).scoped && this.adsAmount > 0.55),
      isCrouching: this.isCrouching,
      isSprinting: this.isSprinting,
      laserOn: this.laserOn,
      streak: this.airstrikeCharge,
      streakReady: this.airstrikeCharge >= 5 && !this.airstrikeActive,
      airstrikeActive: this.airstrikeActive,
      hitmarkerId: this.hitmarkerId,
      hitmarkerType: this.hitmarkerType,
      hitmarkerTime: this.clockTime - this.hitmarkerTime,
      medals: [...this.medals],
      killFeed: [...this.killFeed],
      pickups: [...this.pickupsFeed],
      banner: this.banner,
      hurtDir: this.hurtDirs.map((d) => ({ id: d.id, angle: d.angle })),
      levelStats: {
        scoreEarned: this.score - this.levelStartScore,
        kills: this.kills - this.levelStartKills,
        headshots: this.headshots - this.levelStartHeads,
      },
      newRecord: this.newRecord,
      isTouch: this.isTouch,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      crosshairSpread: this.crosshairSpread,
      mode: this.mode,
      modeName: GAME_MODES[this.mode].name,
      mapId: this.mapId,
      mapName: MAPS[this.mapId].name,
      bodyArmorPoints: this.bodyArmor.points,
      bodyArmorLabel: bodyArmorLabel(this.custom.armor),
      attachmentLabel: describeAttachments(this.attachmentsForWeapon(WEAPONS[i].id)),
      zoneName: this.zoneName,
      zoneToastId: this.zoneToastId,
      slotWeapons: [...this.slotWeapons],
      activeSlot: this.slotWeapons.indexOf(this.weaponIndex),
      timeLeft: this.modeTimeLeft,
      gungameStep: this.gunGameStep,
      gungameTotal: GUN_GAME_LADDER.length,
      gadgetId: this.loadout.gadget,
      gadgetName: GADGETS.find((g) => g.id === this.loadout.gadget)?.name ?? '',
      gadgetUses: this.gadgetUses,
      gadgetMax: GADGETS.find((g) => g.id === this.loadout.gadget)?.uses ?? 0,
      gadgetCooldown: Math.max(0, this.gadgetCd),
      lethalId: this.loadout.lethal,
      lethalName: LETHALS.find((l) => l.id === this.loadout.lethal)?.name ?? '',
      perks: [...this.perkSet],
      uavActive: this.uavTimer > 0,
      stimActive: this.stimTimer > 0,
      sentryActive: this.sentries.length > 0,
      hardcore: this.mode === 'hardcore',
      endless: this.mode === 'blitz' || this.mode === 'gungame',
      victory: this.endReason === 'victory',
      endReason: this.endReason,
      xpGained: this.xpGained,
      totalXp: this.totalXp,
      mapOpen: this.mapOpen,
      callsign: this.custom.callsign,
      stunFlash: this.stunFlash,
    };
    // Compute hitmarker age directly for React timing
    snap.hitmarkerTime = this.clockTime - this.hitmarkerTime;
    this.cb.onHud(snap);
  }

  public getCrosshairSpreadPx(): number {
    const spec = this.spec(this.weaponIndex);
    const moveFactor = this.playerMoveSpeed > 2 ? 1.3 : 1;
    const spread = THREE.MathUtils.lerp(spec.spreadHip, spec.spreadAds, this.adsAmount) * moveFactor;
    // Movement expands the reticle; crouching tightens it; recoil kick bounces it out
    const movePx = Math.min(34, this.playerMoveSpeed * 5.4) * (1 - this.adsAmount * 0.6);
    const crouchFactor = this.isCrouching ? 0.7 : 1;
    return (6 + spread * 1100 + this.kickZ * 55) * crouchFactor + movePx;
  }

  private updateCrosshairSpread(dt: number) {
    const target = this.getCrosshairSpreadPx();
    this.crosshairSpread += (target - this.crosshairSpread) * Math.min(1, dt * 7);
  }
}

