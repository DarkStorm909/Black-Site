export type WeaponId = 'm4' | 'mp7' | 'm870' | 'ax50' | 'ak47' | 'p90' | 'mk14' | 'rpg';
export type DifficultyId = 'recruit' | 'regular' | 'hardened' | 'veteran';
export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';
export type SurfaceType = 'concrete' | 'sand' | 'metal' | 'wood' | 'dirt' | 'glass' | 'flesh' | 'barrel';
export type MapId = 'al_rashid' | 'harbor' | 'highlands';
export type GameModeId = 'survival' | 'team_deathmatch' | 'domination' | 'extraction';
export type DifficultySetting = 'recruit' | 'regular' | 'veteran';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  category: string;
  fireMode: 'AUTO' | 'SEMI';
  damage: number;
  headshotMult: number;
  pellets: number;
  fireRate: number;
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
  sound: 'ar' | 'smg' | 'shotgun' | 'sniper' | 'dmr' | 'rpg';
  adsSpeed: number;
  mobility: number;
  explosive?: number;
  scopeOverlay?: boolean;
  description: string;
  stats: { damage: number; speed: number; range: number; control: number };
}

export const WEAPONS: WeaponSpec[] = [
  {
    id: 'm4', name: 'M4A1 SOPMOD II', shortName: 'M4A1', category: 'ASSAULT RIFLE',
    fireMode: 'AUTO', damage: 34, headshotMult: 2.4, pellets: 1, fireRate: 800,
    magSize: 30, maxReserve: 240, reloadTime: 2.05, adsFov: 50,
    spreadHip: 0.024, spreadAds: 0.0035, recoilPitch: 0.0125, recoilYaw: 0.0045, kick: 0.028,
    falloffStart: 28, falloffEnd: 68, falloffMin: 0.55, range: 140,
    sound: 'ar', adsSpeed: 13, mobility: 1.0,
    description: 'Modular 5.56 NATO carbine with EOTech holo, PEQ-15 laser & SOCOM suppressor.',
    stats: { damage: 65, speed: 78, range: 72, control: 80 },
  },
  {
    id: 'ak47', name: 'AK-47 WZ. 96 BERYL', shortName: 'AK-47', category: 'ASSAULT RIFLE',
    fireMode: 'AUTO', damage: 44, headshotMult: 2.4, pellets: 1, fireRate: 640,
    magSize: 30, maxReserve: 210, reloadTime: 2.3, adsFov: 52,
    spreadHip: 0.030, spreadAds: 0.0045, recoilPitch: 0.0185, recoilYaw: 0.0075, kick: 0.042,
    falloffStart: 24, falloffEnd: 60, falloffMin: 0.6, range: 130,
    sound: 'ar', adsSpeed: 11, mobility: 0.94,
    description: 'Hard-hitting 7.62x39 steel-and-wood battle rifle. Heavy recoil, brutal stopping power.',
    stats: { damage: 84, speed: 68, range: 74, control: 55 },
  },
  {
    id: 'mp7', name: 'MP7A2 COMPACT', shortName: 'MP7', category: 'SUBMACHINE GUN',
    fireMode: 'AUTO', damage: 25, headshotMult: 2.1, pellets: 1, fireRate: 1120,
    magSize: 40, maxReserve: 320, reloadTime: 1.75, adsFov: 56,
    spreadHip: 0.032, spreadAds: 0.007, recoilPitch: 0.0105, recoilYaw: 0.006, kick: 0.02,
    falloffStart: 16, falloffEnd: 40, falloffMin: 0.42, range: 90,
    sound: 'smg', adsSpeed: 16, mobility: 1.13,
    description: 'Blistering 1,120 RPM PDW with Aimpoint Micro T-2. Built for room clearing.',
    stats: { damage: 48, speed: 98, range: 42, control: 70 },
  },
  {
    id: 'p90', name: 'FN P90 TR', shortName: 'P90', category: 'SUBMACHINE GUN',
    fireMode: 'AUTO', damage: 27, headshotMult: 2.2, pellets: 1, fireRate: 1050,
    magSize: 50, maxReserve: 350, reloadTime: 2.0, adsFov: 55,
    spreadHip: 0.035, spreadAds: 0.0065, recoilPitch: 0.0095, recoilYaw: 0.005, kick: 0.018,
    falloffStart: 18, falloffEnd: 46, falloffMin: 0.45, range: 95,
    sound: 'smg', adsSpeed: 15, mobility: 1.15,
    description: 'Top-loading 50-round 5.7x28mm bullpup. Panoramic reflex sight &和平 armor penetration.',
    stats: { damage: 52, speed: 96, range: 46, control: 76 },
  },
  {
    id: 'm870', name: 'M870 BREACH TACTICAL', shortName: 'M870', category: 'COMBAT SHOTGUN',
    fireMode: 'SEMI', damage: 22, headshotMult: 1.5, pellets: 9, fireRate: 78,
    magSize: 8, maxReserve: 72, reloadTime: 2.5, adsFov: 62,
    spreadHip: 0.058, spreadAds: 0.036, recoilPitch: 0.048, recoilYaw: 0.009, kick: 0.11,
    falloffStart: 8, falloffEnd: 28, falloffMin: 0.25, range: 45,
    sound: 'shotgun', adsSpeed: 11, mobility: 0.97,
    description: '12-gauge breacher with side-saddle shells & stand-off choke. Devastating up close.',
    stats: { damage: 96, speed: 32, range: 30, control: 52 },
  },
  {
    id: 'mk14', name: 'MK14 EBR MOD 1', shortName: 'MK14', category: 'DESIGNATED MARKSMAN',
    fireMode: 'SEMI', damage: 62, headshotMult: 2.5, pellets: 1, fireRate: 285,
    magSize: 20, maxReserve: 160, reloadTime: 2.35, adsFov: 30,
    spreadHip: 0.048, spreadAds: 0.0012, recoilPitch: 0.031, recoilYaw: 0.004, kick: 0.06,
    falloffStart: 55, falloffEnd: 120, falloffMin: 0.72, range: 180,
    sound: 'dmr', adsSpeed: 11, mobility: 0.92,
    description: 'Semi-auto 7.62mm M14 platform with 8x variable optic. Fast precision follow-ups.',
    stats: { damage: 88, speed: 46, range: 90, control: 62 },
  },
  {
    id: 'ax50', name: 'AX-50 INTERVENTION', shortName: 'AX-50', category: '.50 BMG SNIPER',
    fireMode: 'SEMI', damage: 145, headshotMult: 2.6, pellets: 1, fireRate: 52,
    magSize: 7, maxReserve: 49, reloadTime: 2.85, adsFov: 15,
    spreadHip: 0.085, spreadAds: 0.0004, recoilPitch: 0.075, recoilYaw: 0.008, kick: 0.16,
    falloffStart: 120, falloffEnd: 180, falloffMin: 0.85, range: 220,
    sound: 'sniper', adsSpeed: 9, mobility: 0.88, scopeOverlay: true,
    description: 'Anti-materiel .50 BMG with 6-24x56 PM II scope. Pierces multiple targets.',
    stats: { damage: 100, speed: 20, range: 100, control: 48 },
  },
  {
    id: 'rpg', name: 'RPG-7V2 ROCKET LAUNCHER', shortName: 'RPG-7', category: 'EXPLOSIVE LAUNCHER',
    fireMode: 'SEMI', damage: 40, headshotMult: 1.0, pellets: 1, fireRate: 28,
    magSize: 1, maxReserve: 8, reloadTime: 2.8, adsFov: 62,
    spreadHip: 0.009, spreadAds: 0.004, recoilPitch: 0.09, recoilYaw: 0.01, kick: 0.2,
    falloffStart: 40, falloffEnd: 90, falloffMin: 0.8, range: 140,
    sound: 'rpg', adsSpeed: 8, mobility: 0.83, explosive: 10.5,
    description: 'Shoulder-fired PG-7VL HEAT warhead. Obliterates juggernauts & clustered squads.',
    stats: { damage: 100, speed: 14, range: 82, control: 35 },
  },
];

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  tagline: string;
  enemyDamage: number;
  enemyAccuracy: number;
  enemyHealth: number;
  spawnRate: number;
  scoreMult: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  recruit: { id: 'recruit', name: 'RECRUIT', tagline: 'Forgiving firefights. Learn the ropes.', enemyDamage: 0.62, enemyAccuracy: 0.55, enemyHealth: 0.9, spawnRate: 0.85, scoreMult: 1.0 },
  regular: { id: 'regular', name: 'REGULAR', tagline: 'Balanced tactical combat. Intended experience.', enemyDamage: 1.0, enemyAccuracy: 1.0, enemyHealth: 1.0, spawnRate: 1.0, scoreMult: 1.25 },
  hardened: { id: 'hardened', name: 'HARDENED', tagline: 'Relentless squads & punishing suppressive fire.', enemyDamage: 1.32, enemyAccuracy: 1.4, enemyHealth: 1.15, spawnRate: 1.2, scoreMult: 1.6 },
  veteran: { id: 'veteran', name: 'VETERAN', tagline: 'One mistake can be fatal. For elite operators.', enemyDamage: 1.75, enemyAccuracy: 1.85, enemyHealth: 1.3, spawnRate: 1.42, scoreMult: 2.0 },
};

export interface MapInfo {
  id: MapId;
  name: string;
  code: string;
  subtitle: string;
  description: string;
  accent: string;
  features: string[];
}

export const MAPS: Record<MapId, MapInfo> = {
  al_rashid: {
    id: 'al_rashid',
    name: 'AL-RASHID DISTRICT',
    code: 'SECTOR 07 · CITY',
    subtitle: 'Sunset urban combat in a war-torn Middle Eastern city',
    description: 'Wide boulevards, enterable overwatch buildings with ramps, rooftop terraces, market awnings, palm groves, armored checkpoints, and a grand mosque skyline.',
    accent: '#f59e0b',
    features: ['2 Enterable Overwatch Posts', 'Underground Market Alleys', 'Explosive Fuel Depots', 'Armored Vehicle Checkpoints'],
  },
  harbor: {
    id: 'harbor',
    name: 'PORT IRON HARBOR',
    code: 'SECTOR 12 · COASTAL',
    subtitle: 'Industrial container terminal at golden dusk',
    description: 'Massive stacked shipping containers, gantry cranes, warehouse interiors with catwalks, fuel tank farms, dockside dories, and a sunlit ocean horizon.',
    accent: '#38bdf8',
    features: ['Container Maze & Gantry Cranes', 'Warehouse Catwalks', 'Fuel Tank Farm', 'Dockside Flanking Routes'],
  },
  highlands: {
    id: 'highlands',
    name: 'DARK RIDGE OUTPOST',
    code: 'SECTOR 21 · MOUNTAIN',
    subtitle: 'High-altitude mountain military installation',
    description: 'Terraced rocky cliffs, sandbag fortresses, radar domes, watchtowers, bunker complexes, armored convoys, and sweeping alpine sniper vistas.',
    accent: '#a3e635',
    features: ['Cliffside Terraces & Watchtowers', 'Underground Bunker Bases', 'Radar Installation', 'Long-Range Overwatch Lanes'],
  },
};

export interface GameModeInfo {
  id: GameModeId;
  name: string;
  subtitle: string;
  description: string;
  winText: string;
}

export const GAME_MODES: Record<GameModeId, GameModeInfo> = {
  survival: {
    id: 'survival', name: 'SURVIVAL',
    subtitle: 'Escalating waves, level upgrades, high score chase',
    description: 'Survive endless escalating waves. Complete kill quotas to advance levels and spend credits on field upgrades.',
    winText: 'WAVE CLEARED',
  },
  team_deathmatch: {
    id: 'team_deathmatch', name: 'TEAM DEATHMATCH',
    subtitle: 'Race to 50 kills with allied friendly fire support',
    description: 'Friendly AI operators fight alongside you. First team to 50 eliminations wins the match.',
    winText: 'VICTORY — 50 KILLS',
  },
  domination: {
    id: 'domination', name: 'DOMINATION',
    subtitle: 'Capture & hold three tactical control points',
    description: 'Stand inside A, B, and C capture zones to secure them. Earn ticks and credits for each held objective. Reach 300 points to win.',
    winText: 'SECTOR DOMINATED',
  },
  extraction: {
    id: 'extraction', name: 'HIGH-VALUE EXTRACTION',
    subtitle: 'Hold the landing zone against escalating counterattacks',
    description: 'Defend the extraction LZ and accumulate 250 intel points while hostile forces attempt to breach it. Call in evac when ready.',
    winText: 'EXTRACTION COMPLETE',
  },
};

export type GadgetId = 'frag' | 'semtex' | 'flashbang' | 'smoke' | 'claymore' | 'stim' | 'uav' | 'airstrike';

export interface GadgetDef {
  id: 'frag' | 'semtex' | 'flashbang' | 'smoke' | 'claymore' | 'stim' | 'uav' | 'airstrike';
  name: string;
  key: string;
  description: string;
  max: number;
  cooldown: number;
  color: string;
}

export const GADGETS: GadgetDef[] = [
  { id: 'frag', name: 'M67 FRAG', key: 'G', description: 'Bouncing anti-personnel fragmentation grenade.', max: 3, cooldown: 0, color: '#f59e0b' },
  { id: 'semtex', name: 'SEMTEX', key: 'H', description: 'Sticky high-explosive charge. Detonates 1.6s after sticking.', max: 2, cooldown: 0, color: '#ef4444' },
  { id: 'flashbang', name: 'FLASHBANG', key: 'J', description: 'Blinds & stuns nearby hostiles for 4 seconds.', max: 2, cooldown: 0, color: '#e2e8f0' },
  { id: 'smoke', name: 'SMOKE CANISTER', key: 'K', description: 'Deploys dense concealing smoke for 12s.', max: 2, cooldown: 0, color: '#94a3b8' },
  { id: 'claymore', name: 'M18 CLAYMORE', key: 'L', description: 'Directional proximity mine. Place behind cover to watch your flank.', max: 2, cooldown: 0, color: '#22c55e' },
  { id: 'stim', name: 'COMBAT STIM', key: 'B', description: 'Instant +55 HP, sprint boost & reduced recoil for 8s.', max: 2, cooldown: 0, color: '#10b981' },
  { id: 'uav', name: 'RECON UAV', key: 'U', description: 'Reveals all hostiles on radar & compass for 18s.', max: 1, cooldown: 0, color: '#38bdf8' },
  { id: 'airstrike', name: 'PRECISION AIRSTRIKE', key: 'X', description: 'Call in 7 guided bombs on hostile clusters. Earn 5 kills to recharge.', max: 1, cooldown: 0, color: '#fb923c' },
];

export type PerkId = 'ghost' | 'quickdraw' | 'sleight' | 'toughness' | 'scavenger' | 'ninja' | 'engineer' | 'overkill';

export interface PerkDef {
  id: PerkId;
  name: string;
  description: string;
  icon: string;
}

export const PERKS: PerkDef[] = [
  { id: 'ghost', name: 'GHOST', description: 'Enemies take longer to detect you and lose track faster.', icon: 'ghost' },
  { id: 'quickdraw', name: 'QUICKDRAW', description: '+60% ADS & weapon swap speed.', icon: 'zap' },
  { id: 'sleight', name: 'SLEIGHT OF HAND', description: '+35% faster reloads.', icon: 'rotate' },
  { id: 'toughness', name: 'TOUGHNESS', description: '-25% incoming damage & reduced flinch.', icon: 'shield' },
  { id: 'scavenger', name: 'SCAVENGER', description: 'Auto-resupply 25% ammo & +10 armor on every kill.', icon: 'briefcase' },
  { id: 'ninja', name: 'NINJA', description: 'Silent footsteps & +15% movement speed.', icon: 'footprints' },
  { id: 'engineer', name: 'ENGINEER', description: '+1 to all gadget counts & faster gadget recharge.', icon: 'wrench' },
  { id: 'overkill', name: 'OVERKILL', description: '+18% weapon damage and +25% explosive radius.', icon: 'flame' },
];

export interface OperatorSkin {
  id: 'desert' | 'urban' | 'ghillie' | 'woodland' | 'arctic';
  name: string;
  camoColors: string[];
  accent: string;
  sleeveTint: string;
}

export const OPERATOR_SKINS: OperatorSkin[] = [
  { id: 'desert', name: 'DESERT TIGER', camoColors: ['#b39f78', '#7e6b4b', '#5a4d36', '#c8b794'], accent: '#f59e0b', sleeveTint: '#c8bda9' },
  { id: 'urban', name: 'URBAN GHOST', camoColors: ['#464c54', '#282d34', '#666f79', '#1b1e23'], accent: '#38bdf8', sleeveTint: '#a2abb6' },
  { id: 'ghillie', name: 'GHILLIE WRAITH', camoColors: ['#59603b', '#3d4628', '#7c7d51', '#2a301e'], accent: '#84cc16', sleeveTint: '#a6ad85' },
  { id: 'woodland', name: 'WOODLAND ERDL', camoColors: ['#4f603c', '#303f27', '#7a7550', '#252e1d'], accent: '#22c55e', sleeveTint: '#b3b79a' },
  { id: 'arctic', name: 'ARCTIC SNOW', camoColors: ['#d8dfe4', '#a8b5c0', '#748593', '#eff3f5'], accent: '#60a5fa', sleeveTint: '#e5eaf0' },
];

export interface WeaponSkin {
  id: 'factory' | 'fde' | 'carbon' | 'crimson' | 'digital' | 'gold';
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  metallic: number;
}

export const WEAPON_SKINS: WeaponSkin[] = [
  { id: 'factory', name: 'FACTORY BLACK', primary: '#1d2025', secondary: '#8f7c5e', accent: '#38bdf8', metallic: 0.85 },
  { id: 'fde', name: 'DESERT TAN', primary: '#6b5c43', secondary: '#b29a72', accent: '#fbbf24', metallic: 0.35 },
  { id: 'carbon', name: 'CARBON FIBER', primary: '#141619', secondary: '#272b31', accent: '#22d3ee', metallic: 0.65 },
  { id: 'crimson', name: 'CRIMSON OPS', primary: '#5c1518', secondary: '#8b262a', accent: '#ef4444', metallic: 0.6 },
  { id: 'digital', name: 'DIGITAL CAMO', primary: '#2d455e', secondary: '#53728f', accent: '#60a5fa', metallic: 0.45 },
  { id: 'gold', name: 'GOLDEN EAGLE', primary: '#8a6a24', secondary: '#d6ac4b', accent: '#fde047', metallic: 0.92 },
];

export interface GameSettings {
  sensitivity: number;
  touchSensitivity: number;
  fov: number;
  volume: number;
  quality: QualityLevel;
  invertY: boolean;
  touchMode: 'auto' | 'on' | 'off';
  aimAssist: boolean;
  showFps: boolean;
  landscapeLock: boolean;
  operatorSkin: OperatorSkin['id'];
  weaponSkin: WeaponSkin['id'];
  equippedPerk: PerkId;
  selectedMap: MapId;
  selectedMode: GameModeId;
  difficultySetting: DifficultySetting;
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
  showFps: false,
  landscapeLock: false,
  operatorSkin: 'desert',
  weaponSkin: 'factory',
  equippedPerk: 'toughness',
  selectedMap: 'al_rashid',
  selectedMode: 'survival',
  difficultySetting: 'regular',
};

export type UpgradeId = 'damage' | 'mags' | 'reload' | 'armor' | 'speed' | 'grenades' | 'recon' | 'vitality';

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
  { id: 'grenades', name: 'Gadget Bandolier', description: '+1 to all tactical gadgets & refills supply.', baseCost: 250, maxRank: 4, icon: 'bomb' },
  { id: 'recon', name: 'Recon Suite', description: 'Extends UAV & airstrike charge rate, +10% radar range.', baseCost: 400, maxRank: 3, icon: 'radar' },
  { id: 'vitality', name: 'Combat Medicine', description: '+20 max health & faster health regeneration.', baseCost: 400, maxRank: 4, icon: 'heart' },
];

export interface LevelInfo {
  level: number;
  name: string;
  subtitle: string;
  target: number;
}

export const LEVEL_NAMES = [
  { name: 'FIRST BLOOD', sub: 'Hostile patrols have seized the perimeter.' },
  { name: 'RUSH HOUR', sub: 'Shock assault units pushing through the flanks.' },
  { name: 'HEAVY METAL', sub: 'Juggernaut armor spotted. Use explosives.' },
  { name: 'LONG SHADOWS', sub: 'Marksmen on overwatch. Watch for red lasers.' },
  { name: 'BURNING SKY', sub: 'Combined arms assault converging on your position.' },
  { name: 'IRON HARVEST', sub: 'Elite battalions flooding every lane.' },
  { name: 'SCORCHED EARTH', sub: 'All hostile forces committed. Hold the line.' },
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

export interface ObjectiveInfo {
  label: string;
  progress: number;
  max: number;
  friendlyScore: number;
  enemyScore: number;
  zones?: { id: string; x: number; z: number; owner: 'neutral' | 'friendly' | 'enemy'; contested: boolean }[];
  status?: string;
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
  gadgetCounts: Record<string, number>;
  isADS: boolean;
  scopeActive: boolean;
  isCrouching: boolean;
  isSprinting: boolean;
  laserOn: boolean;
  streak: number;
  streakReady: boolean;
  airstrikeActive: boolean;
  uavActive: boolean;
  stimActive:boolean;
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
  fps: number;
  mode: GameModeId;
  map: MapId;
  objective: ObjectiveInfo;
  matchWon: boolean;
  flashbangBlind: number;
}
