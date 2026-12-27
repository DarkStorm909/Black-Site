import { WeaponId, WeaponSpec } from './types';

// ------------------------------------------------------------------
// WEAPON ATTACHMENT SYSTEM
// Additive/modifiable attachments per weapon slot. Physics are applied
// as multipliers on the base spec; the engine reads the adjusted spec.
// ------------------------------------------------------------------

export type SightId = 'iron' | 'reddot' | 'holo' | 'acog' | 'scope';
export type MuzzleId = 'compensator' | 'flashhider' | 'silencer';
export type UnderbarrelId = 'foregrip' | 'rail' | 'flashlight';
export type BarrelId = 'extended' | 'lightweight';

export type Slot = 'sight' | 'muzzle' | 'underbarrel' | 'barrel';

export type AttachmentId = SightId | MuzzleId | UnderbarrelId | BarrelId;

export interface AttachmentSpec {
  sight: SightId | 'default';
  muzzle: MuzzleId | 'default';
  underbarrel: UnderbarrelId | 'default';
  barrel: BarrelId | 'default';
}

export const DEFAULT_ATTACH_SLOTS: Record<'sight' | 'muzzle' | 'underbarrel' | 'barrel', 'default'> = {
  sight: 'default',
  muzzle: 'default',
  underbarrel: 'default',
  barrel: 'default',
};

export function defaultAttachments(): AttachmentSpec {
  return { sight: 'default', muzzle: 'default', underbarrel: 'default', barrel: 'default' };
}

// ---------------- categories ----------------
export type WeaponCategory = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'lmg' | 'dmr' | 'sniper';

export const WEAPON_CATEGORY: Record<WeaponId, WeaponCategory> = {
  m4: 'rifle',
  mp7: 'smg',
  m870: 'shotgun',
  ax50: 'sniper',
  ak12: 'rifle',
  vector: 'smg',
  m249: 'lmg',
  mk14: 'dmr',
  deagle: 'pistol',
  glock: 'pistol',
};

// ---------------- definitions ----------------
export interface AttachmentBase {
  id: AttachmentId;
  slot: Slot;
  name: string;
  desc: string;
  categories: WeaponCategory[]; // which categories allow this
}

export const SIGHTS: Record<SightId, AttachmentBase & { recoilMult: number; spreadAdsMult: number; adsFovDelta: number; rangeMult: number; adsSpeedMult: number; stats: { control?: number; range?: number; speed?: number; damage?: number } }> = {
  iron: {
    id: 'iron', slot: 'sight', name: 'Folded Flip Sights', desc: 'Fixed iron sights. Rugged, light, no parallax.', categories: ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.95, spreadAdsMult: 1.28, adsFovDelta: 6, rangeMult: 1.0, adsSpeedMult: 1.03, stats: { control: -4 },
  },
  reddot: {
    id: 'reddot', slot: 'sight', name: 'Red Dot (Aimpoint)', desc: 'Reflex red dot. Fast target acquisition.', categories: ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.92, spreadAdsMult: 0.88, adsFovDelta: 2, rangeMult: 1.02, adsSpeedMult: 1.05, stats: { control: 6, speed: 4 },
  },
  holo: {
    id: 'holo', slot: 'sight', name: 'Holographic (EOTech)', desc: 'Wide-window holographic reticle. Stable at all distances.', categories: ['smg', 'rifle', 'lmg'],
    recoilMult: 0.93, spreadAdsMult: 0.86, adsFovDelta: 3, rangeMult: 1.05, adsSpeedMult: 1.06, stats: { control: 7, speed: 6 },
  },
  acog: {
    id: 'acog', slot: 'sight', name: 'ACOG 2.5x Optic', desc: 'Prism 2.5x optic. Long-range precision at speed.', categories: ['rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.85, spreadAdsMult: 0.72, adsFovDelta: -6, rangeMult: 1.18, adsSpeedMult: 0.9, stats: { control: 9, range: 9, speed: -6, damage: 5 },
  },
  scope: {
    id: 'scope', slot: 'sight', name: 'Sniper Scope', desc: 'Heavy 6x telescopic scope. Extreme range, slow mobility.', categories: ['rifle', 'dmr', 'sniper'],
    recoilMult: 0.8, spreadAdsMult: 0.5, adsFovDelta: -16, rangeMult: 1.5, adsSpeedMult: 0.7, stats: { control: 8, range: 24, speed: -22, damage: 10 },
  },
};

export const MUZZLES: Record<MuzzleId, AttachmentBase & { recoilMult: number; damageMult: number; rangeMult: number; mobilityMult: number; adsSpeedMult: number; stats: { control?: number; speed?: number; range?: number } }> = {
  compensator: {
    id: 'compensator', slot: 'muzzle', name: 'Muzzle Compensator', desc: 'Directional baffle. Cancels vertical recoil.', categories: ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.78, damageMult: 1.0, rangeMult: 1.0, mobilityMult: 0.96, adsSpeedMult: 0.96, stats: { control: 10, speed: -4 },
  },
  flashhider: {
    id: 'flashhider', slot: 'muzzle', name: 'Flash Hider', desc: 'Shrouds burn for reduced blast & light.', categories: ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.9, damageMult: 0.98, rangeMult: 1.0, mobilityMult: 0.98, adsSpeedMult: 0.98, stats: { control: 5, speed: 0 },
  },
  silencer: {
    id: 'silencer', slot: 'muzzle', name: 'Suppressed Barrel', desc: 'Heat-quenched suppressor. Quieter, slightly weaker shot.', categories: ['pistol', 'smg', 'shotgun', 'rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.88, damageMult: 0.88, rangeMult: 0.96, mobilityMult: 0.9, adsSpeedMult: 0.9, stats: { control: 6, speed: -6, range: -3 },
  },
};

export const UNDERRIFLES: Record<UnderbarrelId, AttachmentBase & { recoilMult: number; adsSpeedMult: number; mobilityMult: number; rangeMult: number; stats: { control?: number; speed?: number } }> = {
  foregrip: {
    id: 'foregrip', slot: 'underbarrel', name: 'Vertical Foregrip', desc: 'Hands the operator a second grip. Cuts recoil.', categories: ['rifle', 'lmg', 'dmr', 'sniper', 'smg'],
    recoilMult: 0.85, adsSpeedMult: 0.96, mobilityMult: 0.95, rangeMult: 1.0, stats: { control: 8, speed: -4 },
  },
  rail: {
    id: 'rail', slot: 'underbarrel', name: 'Side Rail', desc: 'Extra picatinny under the handguard. Better grip.', categories: ['rifle', 'lmg', 'dmr', 'sniper'],
    recoilMult: 0.95, adsSpeedMult: 1.0, mobilityMult: 0.99, rangeMult: 1.03, stats: { control: 4, speed: 0 },
  },
  flashlight: {
    id: 'flashlight', slot: 'underbarrel', name: 'SureFire Flashlight', desc: 'Weapon-mounted illuminator.', categories: ['rifle', 'lmg', 'dmr', 'smg'],
    recoilMult: 1.02, adsSpeedMult: 0.95, mobilityMult: 0.95, rangeMult: 1.06, stats: { control: 2, speed: -5 },
  },
};

export const BARRELS: Record<BarrelId, AttachmentBase & { rangeMult: number; adsSpeedMult: number; recoilMult: number; stats: { range?: number; speed?: number } }> = {
  extended: {
    id: 'extended', slot: 'barrel', name: 'Extended Barrel', desc: '+10% range, heavier.', categories: ['rifle', 'lmg', 'dmr', 'sniper'],
    rangeMult: 1.1, adsSpeedMult: 0.9, recoilMult: 1.05, stats: { range: 8, speed: -6 },
  },
  lightweight: {
    id: 'lightweight', slot: 'barrel', name: 'Lightweight Barrel', desc: 'Lighter, snappier, range suffers.', categories: ['rifle', 'lmg', 'dmr', 'sniper', 'smg'],
    rangeMult: 0.92, adsSpeedMult: 1.1, recoilMult: 0.94, stats: { range: -6, speed: 10 },
  },
};

// ---------------- constraints ----------------

const SIGHT_LIMITS: Record<WeaponCategory, SightId[]> = {
  pistol: ['iron', 'reddot'],
  smg: ['iron', 'reddot', 'holo'],
  shotgun: ['iron', 'reddot'],
  rifle: ['iron', 'reddot', 'holo', 'acog'],
  lmg: ['iron', 'reddot', 'holo'],
  dmr: ['iron', 'reddot', 'acog'],
  sniper: ['iron', 'reddot', 'acog', 'scope'],
};

const UNDER_LIMITS: Record<WeaponCategory, UnderbarrelId[]> = {
  pistol: [],
  smg: ['foregrip', 'flashlight'],
  shotgun: [],
  rifle: ['foregrip', 'rail', 'flashlight'],
  lmg: ['foregrip', 'rail'],
  dmr: ['foregrip', 'rail'],
  sniper: ['foregrip', 'rail'],
};

const BARREL_LIMITS: Record<WeaponCategory, BarrelId[]> = {
  pistol: [],
  smg: ['lightweight'],
  shotgun: [],
  rifle: ['extended', 'lightweight'],
  lmg: ['extended', 'lightweight'],
  dmr: ['extended', 'lightweight'],
  sniper: ['extended', 'lightweight'],
};

const MUZZLE_LIMITS: Record<WeaponCategory, MuzzleId[]> = {
  pistol: ['compensator', 'flashhider'],
  smg: ['compensator', 'flashhider', 'silencer'],
  shotgun: ['compensator', 'flashhider'],
  rifle: ['compensator', 'flashhider', 'silencer'],
  lmg: ['compensator', 'flashhider', 'silencer'],
  dmr: ['compensator', 'flashhider', 'silencer'],
  sniper: ['compensator', 'silencer'],
};

// ---------------- API ----------------

export function categoryFor(id: WeaponId): WeaponCategory {
  return WEAPON_CATEGORY[id];
}

export function allowedAttachments(spec: WeaponSpec, slot: Slot): AttachmentId[] {
  const cat = WEAPON_CATEGORY[spec.id];
  if (slot === 'sight') return [...SIGHT_LIMITS[cat]];
  if (slot === 'muzzle') return [...MUZZLE_LIMITS[cat]];
  if (slot === 'underbarrel') return [...UNDER_LIMITS[cat]];
  return [...BARREL_LIMITS[cat]];
}

export function isAllowed(spec: WeaponSpec, slot: Slot, id: AttachmentId): boolean {
  return allowedAttachments(spec, slot).includes(id);
}

/** The full list of attachment options for a weapon: (def, allowed) pairs */
export function attachmentCatalog(spec: WeaponSpec) {
  const cat = WEAPON_CATEGORY[spec.id];
  return {
    sight: (SIGHT_LIMITS[cat] as SightId[]).map((id) => SIGHTS[id]),
    muzzle: (MUZZLE_LIMITS[cat] as MuzzleId[]).map((id) => MUZZLES[id]),
    underbarrel: (UNDER_LIMITS[cat] as UnderbarrelId[]).map((id) => UNDERRIFLES[id]),
    barrel: (BARREL_LIMITS[cat] as BarrelId[]).map((id) => BARRELS[id]),
  };
}

export function describeAttachments(att: AttachmentSpec): string {
  const parts: string[] = [];
  if (att.sight !== 'default') parts.push(SIGHTS[att.sight].name);
  if (att.muzzle !== 'default') parts.push(MUZZLES[att.muzzle].name);
  if (att.underbarrel !== 'default') parts.push(UNDERRIFLES[att.underbarrel].name);
  if (att.barrel !== 'default') parts.push(BARRELS[att.barrel].name);
  return parts.length ? parts.join(' · ') : 'Factory config';
}

/**
 * Convert an AttachmentSpec into an adjusted WeaponSpec.
 * The base WeaponSpec is not mutated.
 */
export function applyAttachments(spec: WeaponSpec, att?: AttachmentSpec): WeaponSpec {
  if (!att) return spec;
  const copy: WeaponSpec = { ...spec, stats: { ...spec.stats } };
  const sight = att.sight !== 'default' ? SIGHTS[att.sight] : undefined;
  const muzzle = att.muzzle !== 'default' ? MUZZLES[att.muzzle] : undefined;
  const under = att.underbarrel !== 'default' ? UNDERRIFLES[att.underbarrel] : undefined;
  const barrel = att.barrel !== 'default' ? BARRELS[att.barrel] : undefined;

  // sight
  if (sight) {
    copy.recoilPitch *= sight.recoilMult;
    copy.recoilYaw *= sight.recoilMult;
    copy.spreadAds *= sight.spreadAdsMult;
    copy.adsFov += sight.adsFovDelta;
    copy.range *= sight.rangeMult;
    copy.adsSpeed *= sight.adsSpeedMult;
    copy.stats.control = Math.max(1, Math.min(100, copy.stats.control + (sight.stats.control ?? 0)));
    if (sight.stats.range !== undefined) copy.stats.range = Math.max(1, Math.min(100, copy.stats.range + sight.stats.range));
    if (sight.stats.speed !== undefined) copy.stats.speed = Math.max(1, Math.min(100, copy.stats.speed + sight.stats.speed));
    if (sight.stats.damage !== undefined) copy.stats.damage = Math.max(1, Math.min(100, copy.stats.damage + sight.stats.damage));
    if (att.sight === 'scope' || att.sight === 'acog') copy.scoped = att.sight === 'scope' ? true : copy.scoped;
  }
  // muzzle (+ barrel: extends range)
  if (muzzle) {
    copy.recoilPitch *= muzzle.recoilMult;
    copy.recoilYaw *= muzzle.recoilMult;
    copy.kick *= muzzle.recoilMult;
    copy.damage *= muzzle.damageMult;
    copy.adsSpeed *= muzzle.adsSpeedMult;
    copy.range *= muzzle.rangeMult;
    copy.stats.control = Math.max(1, Math.min(100, copy.stats.control + (muzzle.stats.control ?? 0)));
    if (muzzle.stats.speed !== undefined) copy.stats.speed = Math.max(1, Math.min(100, copy.stats.speed + muzzle.stats.speed));
    if (muzzle.stats.range !== undefined) copy.stats.range = Math.max(1, Math.min(100, copy.stats.range + muzzle.stats.range));
  }
  if (barrel) {
    copy.range *= barrel.rangeMult;
    copy.adsSpeed *= barrel.adsSpeedMult;
    copy.recoilPitch *= barrel.recoilMult;
    copy.recoilYaw *= barrel.recoilMult;
    if (barrel.stats.range !== undefined) copy.stats.range = Math.max(1, Math.min(100, copy.stats.range + barrel.stats.range));
    if (barrel.stats.speed !== undefined) copy.stats.speed = Math.max(1, Math.min(100, copy.stats.speed + barrel.stats.speed));
  }
  if (under) {
    copy.recoilPitch *= under.recoilMult;
    copy.recoilYaw *= under.recoilMult;
    copy.kick *= under.recoilMult;
    copy.adsSpeed *= under.adsSpeedMult;
    copy.mobility *= under.mobilityMult;
    copy.range *= under.rangeMult;
    copy.stats.control = Math.max(1, Math.min(100, copy.stats.control + (under.stats.control ?? 0)));
    if (under.stats.speed !== undefined) copy.stats.speed = Math.max(1, Math.min(100, copy.stats.speed + under.stats.speed));
  }

  copy.magSize = Math.max(1, Math.round(copy.magSize * 1)); // mag size unaffected by attachments
  return copy;
}

/**
 * A short text label (e.g. "M4A1 SOPMOD II • O/A · compensator · foregrip")
 */
export function attachmentReport(spec: WeaponSpec, att?: AttachmentSpec): string {
  if (!att || (att.sight === 'default' && att.muzzle === 'default' && att.underbarrel === 'default' && att.barrel === 'default')) return spec.name;
  return `${spec.name} · ${describeAttachments(att)}`;
}
