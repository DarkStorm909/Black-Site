import { WeaponId } from './types';
import { BodyArmorConfig, DEFAULT_BODY_ARMOR } from './armor';
import { AttachmentSpec, defaultAttachments } from './attachments';

// ---------------------------------------------------------------- GAME MODES
export type GameMode = 'survival' | 'blitz' | 'gungame' | 'hardcore';

export interface ModeDef {
  id: GameMode;
  name: string;
  tagline: string;
  description: string;
  rules: string[];
  scoreMult: number;
  accent: string;
}

export const GAME_MODES: Record<GameMode, ModeDef> = {
  survival: {
    id: 'survival',
    name: 'SURVIVAL OPS',
    tagline: 'Clear escalating waves. Upgrade between levels.',
    description: 'The classic campaign. Eliminate every hostile to secure the sector, spend credits on field upgrades, then push deeper as insurgents, shock troopers, marksmen and juggernauts flood in.',
    rules: ['Level-based waves with a kill quota', 'Field upgrade shop between levels', 'Health regenerates after 4s out of combat'],
    scoreMult: 1,
    accent: '#f5a623',
  },
  blitz: {
    id: 'blitz',
    name: 'BLITZ',
    tagline: '3 minutes. Chain kills. Beat the clock.',
    description: 'Aggressive time attack. Hostiles pour in continuously and difficulty escalates every 10 kills. Each kill adds time to the clock — keep the streak alive to survive.',
    rules: ['180 second countdown', '+2.5s per kill, +4s per headshot', 'Endless reinforcements, +20% score'],
    scoreMult: 1.2,
    accent: '#22d3ee',
  },
  gungame: {
    id: 'gungame',
    name: 'ARMS RACE',
    tagline: 'Every 2 kills your weapon changes. Finish with the AX-50.',
    description: 'A 10-weapon gauntlet. You are issued a new weapon every two eliminations — from a machine pistol all the way up to the .50 BMG anti-materiel rifle. Survive the ladder to win.',
    rules: ['Fixed weapon ladder (10 guns)', 'Weapon swaps are locked to the ladder', 'Win by clearing the final rung'],
    scoreMult: 1,
    accent: '#a78bfa',
  },
  hardcore: {
    id: 'hardcore',
    name: 'HARDCORE',
    tagline: 'No HUD aids. No regen. Double score.',
    description: 'The operator\'s trial. Enemies hit 2.4x harder, health never regenerates, and the crosshair, radar and compass are stripped away. Medkits and armor plates are your only lifeline.',
    rules: ['No health regeneration', 'No crosshair / radar / compass', 'Enemy damage x2.4, score x2'],
    scoreMult: 2,
    accent: '#ef4444',
  },
};

export const GUN_GAME_LADDER: WeaponId[] = ['glock', 'deagle', 'vector', 'mp7', 'm870', 'ak12', 'm4', 'm249', 'mk14', 'ax50'];

// ---------------------------------------------------------------- MAPS
export type MapId = 'alrashid' | 'harbor' | 'frost';

export interface MapMeta {
  id: MapId;
  name: string;
  region: string;
  tagline: string;
  description: string;
  size: string;
  timeOfDay: string;
  weather: string;
  features: string[];
  recommended: string;
  env: { horizon: [number, number, number]; top: [number, number, number]; ground: [number, number, number]; sun: [number, number, number]; sunDir: [number, number, number] };
}

export const MAPS: Record<MapId, MapMeta> = {
  alrashid: {
    id: 'alrashid',
    name: 'AL-RASHID DISTRICT',
    region: 'Sector 07 — Urban Warzone',
    tagline: 'Golden-hour street fighting around a grand mosque.',
    description: 'A burning commercial boulevard at sunset. Burnt-out vehicles and sandbag nests choke the central crossroads, while two concrete overwatch posts with roof access give snipers the high ground. Tight alleys favor SMGs and shotguns; the long north avenue rewards precision rifles.',
    size: '100 × 100 m',
    timeOfDay: 'Sunset 18:42',
    weather: 'Dust haze',
    features: ['Overwatch roof posts', 'Explosive barrels', 'Armored Humvees', 'Cover-rich crossroads'],
    recommended: 'Balanced — all weapon classes',
    env: { horizon: [1.25, 0.78, 0.42], top: [0.32, 0.46, 0.58], ground: [0.5, 0.36, 0.22], sun: [4, 2.8, 1.5], sunDir: [0.2, 0.22, -1] },
  },
  harbor: {
    id: 'harbor',
    name: 'PORT KHARZAN',
    region: 'Southern Coast — Container Terminal',
    tagline: 'A sprawling cargo port at cold dawn.',
    description: 'A massive container terminal of stacked steel canyons, gantry cranes, fuel tanks and warehouses, bordered by dark water and a docked freighter. Long sightlines run down the quay while the container maze forces brutal close-quarters flanks. Enterable warehouses offer cover from marksmen.',
    size: '170 × 170 m',
    timeOfDay: 'Dawn 05:50',
    weather: 'Overcast, cold mist',
    features: ['Container maze', 'Gantry cranes', 'Enterable warehouses', 'Dockside freighter'],
    recommended: 'Assault rifles, DMRs & SMGs',
    env: { horizon: [0.72, 0.8, 0.86], top: [0.28, 0.38, 0.5], ground: [0.22, 0.26, 0.3], sun: [2.4, 2.2, 2.0], sunDir: [0.3, 0.18, -1] },
  },
  frost: {
    id: 'frost',
    name: 'FROSTLINE STATION',
    region: 'Arctic Circle — Radar Outpost',
    tagline: 'A frozen early-warning base under the northern lights.',
    description: 'A remote radar installation buried in snow at twilight. Quonset barracks, a giant radome, fuel depot and pine forests ring a wide central yard. Whiteout drifts and falling snow reduce visibility; the open yard is deadly, so use the huts and tree lines to advance.',
    size: '190 × 190 m',
    timeOfDay: 'Blue hour 16:10',
    weather: 'Light snowfall, aurora',
    features: ['Radar dome', 'Pine forest belts', 'Barracks bunkers', 'Falling snow & aurora'],
    recommended: 'Marksman rifles & LMGs for the open yard',
    env: { horizon: [0.45, 0.58, 0.78], top: [0.1, 0.18, 0.38], ground: [0.55, 0.62, 0.72], sun: [0.9, 1.1, 1.6], sunDir: [-0.4, 0.3, -0.8] },
  },
};

// ---------------------------------------------------------------- PERKS (pick up to 3)
export type PerkId = 'marathon' | 'quickhands' | 'toughskin' | 'deadeye' | 'scavenger' | 'bloodlust' | 'ghost' | 'blastshield';

export interface PerkDef {
  id: PerkId;
  name: string;
  description: string;
  icon: string;
}

export const PERKS: PerkDef[] = [
  { id: 'marathon', name: 'Marathon', description: '+12% movement & sprint speed.', icon: 'wind' },
  { id: 'quickhands', name: 'Quick Hands', description: '-22% reload time, 35% faster weapon swap.', icon: 'zap' },
  { id: 'toughskin', name: 'Tough Skin', description: '+25 max health and health regenerates sooner.', icon: 'heart' },
  { id: 'deadeye', name: 'Deadeye', description: '-35% recoil and +20% headshot damage.', icon: 'crosshair' },
  { id: 'scavenger', name: 'Scavenger', description: 'Kills refill ammo for your equipped weapons.', icon: 'layers' },
  { id: 'bloodlust', name: 'Bloodlust', description: 'Restore 12 health on every kill.', icon: 'flame' },
  { id: 'ghost', name: 'Ghost', description: 'Gunfire only alerts hostiles within 24m.', icon: 'eye' },
  { id: 'blastshield', name: 'Blast Shield', description: 'Take 75% less self-inflicted explosive damage.', icon: 'shield' },
];

// ---------------------------------------------------------------- TACTICAL GADGETS & LETHALS
export type GadgetId = 'flashbang' | 'stim' | 'uav' | 'sentry';

export interface GadgetDef {
  id: GadgetId;
  name: string;
  description: string;
  uses: number;
  cooldown: number;
  icon: string;
}

export const GADGETS: GadgetDef[] = [
  { id: 'flashbang', name: 'Stun Grenade', description: 'Blinds & stuns every hostile with line of sight within 14m for 5 seconds.', uses: 3, cooldown: 1.2, icon: 'sun' },
  { id: 'stim', name: 'Combat Stim', description: 'Instantly heal 60 HP and gain +25% speed for 6 seconds.', uses: 2, cooldown: 2, icon: 'syringe' },
  { id: 'uav', name: 'UAV Recon', description: 'Reveals every hostile on radar, compass and tactical map for 14 seconds.', uses: 2, cooldown: 3, icon: 'radar' },
  { id: 'sentry', name: 'Sentry Turret', description: 'Deploys an auto-targeting gun that engages hostiles for 30 seconds.', uses: 1, cooldown: 3, icon: 'turret' },
];

export type LethalId = 'frag' | 'semtex' | 'molotov';

export interface LethalDef {
  id: LethalId;
  name: string;
  description: string;
  base: number;
}

export const LETHALS: LethalDef[] = [
  { id: 'frag', name: 'Frag Grenade', description: 'Classic 2s fuse. Big radius, bounces.', base: 3 },
  { id: 'semtex', name: 'Semtex', description: 'Sticks to the first surface it hits. Shorter fuse, bigger boom.', base: 2 },
  { id: 'molotov', name: 'Molotov', description: 'Shatters on impact, creating a 6s fire zone that burns hostiles.', base: 2 },
];

// ---------------------------------------------------------------- CUSTOMIZATION
export type CamoId = 'desert' | 'woodland' | 'urban' | 'arctic' | 'blackops';
export type GloveId = 'black' | 'tan' | 'olive' | 'grey' | 'red';
export type FinishId = 'tactical' | 'desert' | 'woodland' | 'arctic' | 'crimson' | 'gold';
export type ReticleId = 'red' | 'green' | 'cyan' | 'amber';

export interface Customization {
  callsign: string;
  camo: CamoId;
  gloves: GloveId;
  finish: FinishId;
  reticle: ReticleId;
  armor: BodyArmorConfig;
}

export const DEFAULT_CUSTOM: Customization = { callsign: 'GHOST', camo: 'desert', gloves: 'black', finish: 'tactical', reticle: 'red', armor: { ...DEFAULT_BODY_ARMOR } };

export const CAMOS: { id: CamoId; name: string; swatch: string[] }[] = [
  { id: 'desert', name: 'Desert MultiCam', swatch: ['#a49371', '#7b6b4c', '#584c35'] },
  { id: 'woodland', name: 'Woodland', swatch: ['#595e39', '#3d4527', '#78774b'] },
  { id: 'urban', name: 'Urban Grey', swatch: ['#3b4046', '#525860', '#262a2e'] },
  { id: 'arctic', name: 'Arctic Snow', swatch: ['#d9dee2', '#aab4bd', '#eef2f4'] },
  { id: 'blackops', name: 'Black Ops', swatch: ['#1d1f22', '#26292d', '#101113'] },
];

export const GLOVES: { id: GloveId; name: string; color: number; css: string }[] = [
  { id: 'black', name: 'Black', color: 0x1d1f23, css: '#1d1f23' },
  { id: 'tan', name: 'Coyote Tan', color: 0x8a7552, css: '#8a7552' },
  { id: 'olive', name: 'OD Green', color: 0x434d34, css: '#434d34' },
  { id: 'grey', name: 'Wolf Grey', color: 0x5d6368, css: '#5d6368' },
  { id: 'red', name: 'Crimson', color: 0x7b1d1a, css: '#7b1d1a' },
];

export interface FinishDef {
  id: FinishId;
  name: string;
  metal: number;
  poly: number;
  dark: number;
  fde: number;
  fdeMap: boolean;
  metalness: number;
  roughness: number;
  css: string;
}

export const FINISHES: FinishDef[] = [
  { id: 'tactical', name: 'Tactical Black', metal: 0x1d2025, poly: 0x16181c, dark: 0x262a30, fde: 0x8f7c5e, fdeMap: true, metalness: 0.88, roughness: 0.3, css: '#26292e' },
  { id: 'desert', name: 'Desert Cerakote', metal: 0x57493a, poly: 0x6b5a3e, dark: 0x6a5a45, fde: 0xb69c6b, fdeMap: true, metalness: 0.75, roughness: 0.42, css: '#a9916a' },
  { id: 'woodland', name: 'OD Woodland', metal: 0x2b3326, poly: 0x2f3a25, dark: 0x3a4430, fde: 0x5a6340, fdeMap: false, metalness: 0.75, roughness: 0.46, css: '#4d5a3a' },
  { id: 'arctic', name: 'Arctic White', metal: 0x9aa3ab, poly: 0xcfd6db, dark: 0xaab3bb, fde: 0xe6ebee, fdeMap: false, metalness: 0.7, roughness: 0.38, css: '#dfe5e9' },
  { id: 'crimson', name: 'Crimson Anodized', metal: 0x3b1013, poly: 0x5b1114, dark: 0x4a1216, fde: 0x9c2025, fdeMap: false, metalness: 0.9, roughness: 0.26, css: '#9c2025' },
  { id: 'gold', name: 'Gold Plated', metal: 0xb48a2b, poly: 0x1a1a1a, dark: 0xcaa13a, fde: 0xd9b043, fdeMap: false, metalness: 1.0, roughness: 0.2, css: '#d9b043' },
];

export const RETICLES: { id: ReticleId; name: string; css: string; hex: string }[] = [
  { id: 'red', name: 'Red', css: '#ff2a1a', hex: '#ff2a1a' },
  { id: 'green', name: 'Green', css: '#3dff6a', hex: '#3dff6a' },
  { id: 'cyan', name: 'Cyan', css: '#2ad8ff', hex: '#2ad8ff' },
  { id: 'amber', name: 'Amber', css: '#ffb21e', hex: '#ffb21e' },
];

// ---------------------------------------------------------------- LOADOUT
export interface Loadout {
  slots: [WeaponId, WeaponId, WeaponId]; // primary, secondary, sidearm
  perks: PerkId[];
  gadget: GadgetId;
  lethal: LethalId;
  attachments: AttachmentSpec[]; // per-slot
}

function defaultAttachmentsForSlots(slots: [WeaponId, WeaponId, WeaponId]): AttachmentSpec[] {
  return slots.map(() => defaultAttachments());
}

function makeDefaultLoadoutSlots(): [WeaponId, WeaponId, WeaponId] {
  return ['m4', 'm870', 'glock'];
}

export const DEFAULT_LOADOUT: Loadout = {
  slots: makeDefaultLoadoutSlots(),
  perks: ['marathon', 'quickhands', 'scavenger'],
  gadget: 'uav',
  lethal: 'frag',
  attachments: defaultAttachmentsForSlots(makeDefaultLoadoutSlots()),
};

// ---------------------------------------------------------------- RANKS
export const RANK_NAMES = ['RECRUIT', 'PRIVATE', 'CORPORAL', 'SERGEANT', 'STAFF SGT', 'LIEUTENANT', 'CAPTAIN', 'MAJOR', 'COLONEL', 'GENERAL', 'COMMANDER'];

export function rankFromXp(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 120)) + 1;
  const base = Math.pow(level - 1, 2) * 120;
  const next = Math.pow(level, 2) * 120;
  return {
    level,
    name: RANK_NAMES[Math.min(RANK_NAMES.length - 1, Math.floor((level - 1) / 2))],
    progress: Math.max(0, Math.min(1, (xp - base) / (next - base))),
    xpToNext: Math.max(0, next - xp),
  };
}
