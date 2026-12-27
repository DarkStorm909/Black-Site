export type WeaponId = 'm4' | 'mp7' | 'm870' | 'ax50' | 'ak12' | 'vector' | 'm249' | 'mk14' | 'deagle' | 'glock';
export type DifficultyId = 'recruit' | 'regular' | 'hardened' | 'veteran';
export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';
export type SurfaceType = 'concrete' | 'sand' | 'metal' | 'wood' | 'dirt' | 'glass' | 'flesh' | 'barrel';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  category: string;
  fireMode: 'AUTO' | 'SEMI';
  damage: number;
  headshotMult: number;
  pellets: number;
  fireRate: number; // RPM
  magSize: number;
  maxReserve: number;
  reloadTime: number;
  adsFov: number;
  spreadHip: number;
  spreadAds: number;
  recoilPitch: number;
  recoilYaw: number;
  kick: number;
  falloffStart: number;
  falloffEnd: number;
  falloffMin: number;
  range: number;
  sound: 'ar' | 'smg' | 'shotgun' | 'sniper' | 'pistol' | 'magnum' | 'dmr' | 'lmg';
  sidearm?: boolean;
  scoped?: boolean;
  shell?: boolean;
  laser?: boolean;
  adsSpeed: number;
  mobility: number; // multiplier
  description: string;
  stats: { damage: number; speed: number; range: number; control: number };
}

export const WEAPONS: WeaponSpec[] = [
  {
    id: 'm4',
    laser: true,
    name: 'M4A1 SOPMOD II',
    shortName: 'M4A1',
    category: 'ASSAULT RIFLE',
    fireMode: 'AUTO',
    damage: 34,
    headshotMult: 2.4,
    pellets: 1,
    fireRate: 800,
    magSize: 30,
    maxReserve: 240,
    reloadTime: 2.05,
    adsFov: 50,
    spreadHip: 0.024,
    spreadAds: 0.0035,
    recoilPitch: 0.0125,
    recoilYaw: 0.0045,
    kick: 0.028,
    falloffStart: 28,
    falloffEnd: 68,
    falloffMin: 0.55,
    range: 140,
    sound: 'ar',
    adsSpeed: 13,
    mobility: 1.0,
    description: 'Versatile 5.56 NATO carbine with holographic optic. Deadly accurate at medium range.',
    stats: { damage: 65, speed: 78, range: 72, control: 80 },
  },
  {
    id: 'mp7',
    laser: true,
    name: 'MP7A2 COMPACT',
    shortName: 'MP7',
    category: 'SUBMACHINE GUN',
    fireMode: 'AUTO',
    damage: 25,
    headshotMult: 2.1,
    pellets: 1,
    fireRate: 1120,
    magSize: 40,
    maxReserve: 320,
    reloadTime: 1.75,
    adsFov: 56,
    spreadHip: 0.032,
    spreadAds: 0.007,
    recoilPitch: 0.0105,
    recoilYaw: 0.006,
    kick: 0.02,
    falloffStart: 16,
    falloffEnd: 40,
    falloffMin: 0.42,
    range: 90,
    sound: 'smg',
    adsSpeed: 16,
    mobility: 1.13,
    description: 'Blistering 1,120 RPM close-quarters shredder with fast handling and mobility.',
    stats: { damage: 48, speed: 98, range: 42, control: 70 },
  },
  {
    id: 'm870',
    shell: true,
    name: 'M870 BREACH TACTICAL',
    shortName: 'M870',
    category: 'COMBAT SHOTGUN',
    fireMode: 'SEMI',
    damage: 22,
    headshotMult: 1.5,
    pellets: 9,
    fireRate: 78,
    magSize: 8,
    maxReserve: 72,
    reloadTime: 2.5,
    adsFov: 62,
    spreadHip: 0.058,
    spreadAds: 0.036,
    recoilPitch: 0.048,
    recoilYaw: 0.009,
    kick: 0.11,
    falloffStart: 8,
    falloffEnd: 28,
    falloffMin: 0.25,
    range: 45,
    sound: 'shotgun',
    adsSpeed: 11,
    mobility: 0.97,
    description: '12-gauge pump action. Nine pellets per shell erase hostiles up close.',
    stats: { damage: 96, speed: 32, range: 30, control: 52 },
  },
  {
    id: 'ax50',
    scoped: true,
    name: 'AX-50 INTERVENTION',
    shortName: 'AX-50',
    category: '.50 BMG SNIPER',
    fireMode: 'SEMI',
    damage: 165,
    headshotMult: 3.0,
    pellets: 1,
    fireRate: 54,
    magSize: 8,
    maxReserve: 63,
    reloadTime: 2.7,
    adsFov: 12,
    spreadHip: 0.06,
    spreadAds: 0.0002,
    recoilPitch: 0.055,
    recoilYaw: 0.006,
    kick: 0.13,
    falloffStart: 160,
    falloffEnd: 260,
    falloffMin: 0.92,
    range: 300,
    sound: 'sniper',
    adsSpeed: 11,
    mobility: 1.0,
    description: 'High-caliber anti-materiel rifle with variable optic. Pierces multiple targets.',
    stats: { damage: 105, speed: 22, range: 108, control: 60 },
  },
  {
    id: 'ak12',
    name: 'AK-12 ASSAULT',
    shortName: 'AK-12',
    category: 'ASSAULT RIFLE',
    fireMode: 'AUTO',
    damage: 39,
    headshotMult: 2.3,
    pellets: 1,
    fireRate: 680,
    magSize: 30,
    maxReserve: 240,
    reloadTime: 2.2,
    adsFov: 52,
    spreadHip: 0.027,
    spreadAds: 0.0042,
    recoilPitch: 0.016,
    recoilYaw: 0.0065,
    kick: 0.034,
    falloffStart: 30,
    falloffEnd: 72,
    falloffMin: 0.55,
    range: 140,
    sound: 'ar',
    adsSpeed: 12,
    mobility: 0.98,
    description: 'Modernized 5.45 battle rifle. Heavy hitting rounds with a punchy recoil kick.',
    stats: { damage: 72, speed: 66, range: 74, control: 64 },
  },
  {
    id: 'vector',
    name: 'KRISS VECTOR SBR',
    shortName: 'VECTOR',
    category: 'SUBMACHINE GUN',
    fireMode: 'AUTO',
    damage: 21,
    headshotMult: 2.0,
    pellets: 1,
    fireRate: 1250,
    magSize: 33,
    maxReserve: 297,
    reloadTime: 1.65,
    adsFov: 58,
    spreadHip: 0.034,
    spreadAds: 0.0085,
    recoilPitch: 0.0075,
    recoilYaw: 0.005,
    kick: 0.014,
    falloffStart: 14,
    falloffEnd: 36,
    falloffMin: 0.4,
    range: 80,
    sound: 'smg',
    adsSpeed: 17,
    mobility: 1.15,
    description: 'Super-V recoil mitigation and a blistering 1,250 RPM. Melts targets inside 15 meters.',
    stats: { damage: 42, speed: 100, range: 34, control: 86 },
  },
  {
    id: 'm249',
    name: 'M249 SAW',
    shortName: 'M249',
    category: 'LIGHT MACHINE GUN',
    fireMode: 'AUTO',
    damage: 30,
    headshotMult: 2.0,
    pellets: 1,
    fireRate: 760,
    magSize: 100,
    maxReserve: 300,
    reloadTime: 4.6,
    adsFov: 56,
    spreadHip: 0.03,
    spreadAds: 0.0075,
    recoilPitch: 0.011,
    recoilYaw: 0.008,
    kick: 0.03,
    falloffStart: 26,
    falloffEnd: 64,
    falloffMin: 0.5,
    range: 130,
    sound: 'ar',
    adsSpeed: 9,
    mobility: 0.85,
    description: '100-round belt-fed squad automatic weapon. Suppress everything — if you can lug it.',
    stats: { damage: 56, speed: 80, range: 66, control: 52 },
  },
  {
    id: 'mk14',
    name: 'MK14 EBR',
    shortName: 'MK14',
    category: 'MARKSMAN RIFLE',
    fireMode: 'SEMI',
    damage: 64,
    headshotMult: 2.5,
    pellets: 1,
    fireRate: 260,
    magSize: 20,
    maxReserve: 100,
    reloadTime: 2.5,
    adsFov: 34,
    spreadHip: 0.045,
    spreadAds: 0.0008,
    recoilPitch: 0.03,
    recoilYaw: 0.006,
    kick: 0.07,
    falloffStart: 70,
    falloffEnd: 130,
    falloffMin: 0.75,
    range: 190,
    sound: 'dmr',
    adsSpeed: 11,
    mobility: 0.94,
    description: 'Semi-auto 7.62 designated marksman rifle with magnified optic. Two-shot body kills at range.',
    stats: { damage: 82, speed: 34, range: 92, control: 66 },
  },
  {
    id: 'deagle',
    name: 'DESERT EAGLE .50AE',
    shortName: 'DEAGLE',
    category: 'HAND CANNON',
    fireMode: 'SEMI',
    damage: 78,
    headshotMult: 2.2,
    pellets: 1,
    fireRate: 160,
    magSize: 7,
    maxReserve: 56,
    reloadTime: 1.9,
    adsFov: 64,
    spreadHip: 0.03,
    spreadAds: 0.004,
    recoilPitch: 0.05,
    recoilYaw: 0.01,
    kick: 0.1,
    falloffStart: 18,
    falloffEnd: 50,
    falloffMin: 0.45,
    range: 100,
    sound: 'magnum',
    adsSpeed: 18,
    mobility: 1.1,
    sidearm: true,
    description: 'Gas-operated .50 Action Express magnum. Two body shots drop most hostiles.',
    stats: { damage: 84, speed: 24, range: 40, control: 44 },
  },
  {
    id: 'glock',
    name: 'G18 MACHINE PISTOL',
    shortName: 'G18',
    category: 'MACHINE PISTOL',
    fireMode: 'AUTO',
    damage: 20,
    headshotMult: 2.0,
    pellets: 1,
    fireRate: 1100,
    magSize: 33,
    maxReserve: 198,
    reloadTime: 1.5,
    adsFov: 66,
    spreadHip: 0.04,
    spreadAds: 0.012,
    recoilPitch: 0.012,
    recoilYaw: 0.008,
    kick: 0.02,
    falloffStart: 10,
    falloffEnd: 30,
    falloffMin: 0.35,
    range: 60,
    sound: 'pistol',
    adsSpeed: 19,
    mobility: 1.15,
    sidearm: true,
    description: 'Full-auto 9mm sidearm with an extended 33-round magazine. Fast to draw, hungry for ammo.',
    stats: { damage: 36, speed: 96, range: 22, control: 54 },
  },
];

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  tagline: string;
  enemyDamage: number;
  enemyAccuracy: number; // higher = tighter grouping
  enemyHealth: number;
  spawnRate: number;
  scoreMult: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  recruit: {
    id: 'recruit',
    name: 'RECRUIT',
    tagline: 'Forgiving firefights. Experience the combat.',
    enemyDamage: 0.62,
    enemyAccuracy: 0.55,
    enemyHealth: 0.9,
    spawnRate: 0.85,
    scoreMult: 1.0,
  },
  regular: {
    id: 'regular',
    name: 'REGULAR',
    tagline: 'Balanced tactical combat. The intended experience.',
    enemyDamage: 1.0,
    enemyAccuracy: 1.0,
    enemyHealth: 1.0,
    spawnRate: 1.0,
    scoreMult: 1.25,
  },
  hardened: {
    id: 'hardened',
    name: 'HARDENED',
    tagline: 'Relentless enemies. Punishing suppressive fire.',
    enemyDamage: 1.32,
    enemyAccuracy: 1.4,
    enemyHealth: 1.15,
    spawnRate: 1.2,
    scoreMult: 1.6,
  },
  veteran: {
    id: 'veteran',
    name: 'VETERAN',
    tagline: 'One mistake can be fatal. For elite operators only.',
    enemyDamage: 1.75,
    enemyAccuracy: 1.85,
    enemyHealth: 1.3,
    spawnRate: 1.42,
    scoreMult: 2.0,
  },
};

export interface GameSettings {
  sensitivity: number;
  touchSensitivity: number;
  fov: number;
  volume: number;
  quality: QualityLevel;
  invertY: boolean;
  touchMode: 'auto' | 'on' | 'off';
  aimAssist: boolean;
  motionBlur: boolean;
  depthOfField: boolean;
  rayTracing: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  sensitivity: 1.0,
  touchSensitivity: 1.0,
  fov: 80,
  volume: 0.8,
  quality: 'high',
  invertY: false,
  touchMode: 'auto',
  aimAssist: true,
  motionBlur: true,
  depthOfField: true,
  rayTracing: true,
};

export type UpgradeId = 'damage' | 'mags' | 'reload' | 'armor' | 'speed' | 'grenades';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  description: string;
  baseCost: number;
  maxRank: number;
  icon: string;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'damage', name: 'Hollow-Point Core', description: '+12% bullet damage to all weapons per rank.', baseCost: 350, maxRank: 6, icon: 'crosshair' },
  { id: 'mags', name: 'Extended Mags', description: '+25% magazine capacity per rank.', baseCost: 350, maxRank: 4, icon: 'layers' },
  { id: 'reload', name: 'Fast Hands', description: '-14% reload duration per rank.', baseCost: 300, maxRank: 4, icon: 'zap' },
  { id: 'armor', name: 'Ballistic Plates', description: '+25 max armor and restores armor to full.', baseCost: 300, maxRank: 6, icon: 'shield' },
  { id: 'speed', name: 'Combat Stims', description: '+8% movement and sprint speed per rank.', baseCost: 250, maxRank: 4, icon: 'wind' },
  { id: 'grenades', name: 'Frag Bandolier', description: '+2 max frag grenades and refills supply.', baseCost: 250, maxRank: 4, icon: 'bomb' },
];

export interface LevelInfo {
  level: number;
  name: string;
  subtitle: string;
  target: number;
}

export const LEVEL_NAMES = [
  { name: 'FIRST BLOOD', sub: 'Insurgent patrols have seized the sector.' },
  { name: 'RUSH HOUR', sub: 'Squad assault units moving in from the eastern blocks.' },
  { name: 'HEAVY METAL', sub: 'Juggernaut armor spotted. Aim for the head or use explosives.' },
  { name: 'LONG SHADOWS', sub: 'Enemy marksmen on overwatch. Watch for red lasers.' },
  { name: 'BURNING SKY', sub: 'Combined arms assault converging on your position.' },
  { name: 'IRON HARVEST', sub: 'Elite shock troops flooding every alley.' },
  { name: 'SCORCHED EARTH', sub: 'All hostile battalions committed. Hold the line.' },
  { name: 'NO QUARTER', sub: 'Maximum escalation. Survive.' },
];

export function getLevelInfo(level: number): LevelInfo {
  const preset = LEVEL_NAMES[(level - 1) % LEVEL_NAMES.length];
  const cycle = Math.floor((level - 1) / LEVEL_NAMES.length);
  return {
    level,
    name: level > 8 && cycle > 0 ? `${preset.name} ${cycle + 1}` : preset.name,
    subtitle: preset.sub,
    target: 12 + (level - 1) * 4,
  };
}

export type GamePhase = 'loading' | 'menu' | 'playing' | 'paused' | 'intermission' | 'gameover';

export interface KillFeedItem {
  id: number;
  killer: string;
  weapon: string;
  victim: string;
  headshot: boolean;
  playerInvolved: boolean;
}

export interface MedalItem {
  id: number;
  title: string;
  points: number;
  kind: 'kill' | 'headshot' | 'multi' | 'streak' | 'blast' | 'melee';
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  credits: number;
  highScore: number;
  bestLevel: number;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  level: number;
  levelName: string;
  levelSub: string;
  levelKills: number;
  levelTarget: number;
  enemiesAlive: number;
  timeElapsed: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  weaponIndex: number;
  weaponMag: number[];
  weaponMagSize: number[];
  weaponReserve: number[];
  reloading: boolean;
  reloadProgress: number;
  grenades: number;
  maxGrenades: number;
  isADS: boolean;
  scopeActive: boolean;
  isCrouching: boolean;
  isSprinting: boolean;
  laserOn: boolean;
  streak: number;
  streakReady: boolean;
  airstrikeActive: boolean;
  hitmarkerId: number;
  hitmarkerType: 'body' | 'head' | 'kill' | 'armor';
  hitmarkerTime: number;
  medals: MedalItem[];
  killFeed: KillFeedItem[];
  pickups: { id: number; text: string }[];
  banner: { id: number; title: string; sub: string } | null;
  hurtDir: { id: number; angle: number }[];
  levelStats: { scoreEarned: number; kills: number; headshots: number };
  newRecord: boolean;
  isTouch: boolean;
  pointerLocked: boolean;
  crosshairSpread: number;
  // --- v2 additions ---
  mode: string;
  modeName: string;
  mapId: string;
  mapName: string;
  zoneName: string;
  zoneToastId: number;
  slotWeapons: number[];
  activeSlot: number;
  timeLeft: number;
  gungameStep: number;
  gungameTotal: number;
  gadgetId: string;
  gadgetName: string;
  gadgetUses: number;
  gadgetMax: number;
  gadgetCooldown: number;
  lethalId: string;
  lethalName: string;
  perks: string[];
  uavActive: boolean;
  stimActive: boolean;
  sentryActive: boolean;
  hardcore: boolean;
  endless: boolean;
  victory: boolean;
  endReason: string;
  xpGained: number;
  totalXp: number;
  mapOpen: boolean;
  callsign: string;
  stunFlash: number;
  // --- body-armor / attachments ---
  bodyArmorPoints: number;
  bodyArmorLabel: string;
  attachmentLabel: string;
}
