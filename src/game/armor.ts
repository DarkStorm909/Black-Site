// ------------------------------------------------------------------
// BODY ARMOR CONFIGURATION
// Operator-side protection: helmet, chest rig, knees, arm guards.
// Each option grants armor points + a movement/mobility penalty.
// ------------------------------------------------------------------

export type HelmetId = 'none' | 'soft' | 'kevlar' | 'fullface';
export type ChestId = 'none' | 'softvest' | 'platecarrier';
export type KneeId = 'none' | 'pads';
export type ArmId = 'none' | 'guards';

export interface HelmetDef { id: HelmetId; name: string; points: number; penalty: number; desc: string; }
export interface ChestDef { id: ChestId; name: string; points: number; penalty: number; desc: string; }
export interface KneeDef { id: KneeId; name: string; points: number; penalty: number; desc: string; }
export interface ArmDef { id: ArmId; name: string; points: number; penalty: number; desc: string; }

export interface BodyArmorConfig {
  helmet: HelmetId;
  chest: ChestId;
  knees: KneeId;
  arms: ArmId;
}

export const HELMETS: HelmetDef[] = [
  { id: 'none', name: 'Unprotected', points: 0, penalty: 0, desc: 'No cover for your head.' },
  { id: 'soft', name: 'Soft Bucket', points: 20, penalty: 0.04, desc: 'Light cloth bucket. Modest head protection.' },
  { id: 'kevlar', name: 'Kevlar II', points: 35, penalty: 0.08, desc: 'Ballistic Kevlar shell. Standard issue.' },
  { id: 'fullface', name: 'Full-Face Riot', points: 55, penalty: 0.14, desc: 'Heavy full-face ballistic shield. Loud & slow.' },
];

export const CHESTS: ChestDef[] = [
  { id: 'none', name: 'Unprotected', points: 0, penalty: 0, desc: 'No cover for your torso.' },
  { id: 'softvest', name: 'Soft Vest', points: 25, penalty: 0.07, desc: 'Light soft-armor insert. Flexible.' },
  { id: 'platecarrier', name: 'Plate Carrier', points: 60, penalty: 0.16, desc: 'Level-3 ceramic plates over Kevlar.' },
];

export const KNEES: KneeDef[] = [
  { id: 'none', name: 'Unprotected', points: 0, penalty: 0, desc: 'No knee protection.' },
  { id: 'pads', name: 'Knee Pads', points: 8, penalty: 0.03, desc: 'Abrasion-resistant knee guards.' },
];

export const ARMS: ArmDef[] = [
  { id: 'none', name: 'Unprotected', points: 0, penalty: 0, desc: 'No arm coverage.' },
  { id: 'guards', name: 'Arm Guards', points: 12, penalty: 0.05, desc: 'Kevlar sleeve patches.' },
];

export const DEFAULT_BODY_ARMOR: BodyArmorConfig = { helmet: 'kevlar', chest: 'softvest', knees: 'pads', arms: 'guards' };

export interface BodyArmorResult {
  points: number;
  movementPenalty: number; // 0 = no penalty, 1 = 100% slower
  movementMult: number; // 0..1
  helmet: HelmetDef;
  chest: ChestDef;
  knees: KneeDef;
  arms: ArmDef;
  labels: string[];
}

export function computeBodyArmor(cfg: BodyArmorConfig): BodyArmorResult {
  const helmet = HELMETS.find((h) => h.id === cfg.helmet) ?? HELMETS[0];
  const chest = CHESTS.find((c) => c.id === cfg.chest) ?? CHESTS[0];
  const knees = KNEES.find((k) => k.id === cfg.knees) ?? KNEES[0];
  const arms = ARMS.find((a) => a.id === cfg.arms) ?? ARMS[0];
  let points = helmet.points + chest.points + knees.points + arms.points;
  const penalty = helmet.penalty + chest.penalty + knees.penalty + arms.penalty;
  // Hardcore challenge: leave headroom — body armor only adds protection, not a buff.
  const labels: string[] = [helmet.name, chest.name, knees.name, arms.name].filter((l) => l !== 'Unprotected');
  return {
    points,
    movementPenalty: penalty,
    movementMult: Math.max(0.6, 1 - penalty),
    helmet, chest, knees, arms, labels,
  };
}

export function bodyArmorLabel(cfg: BodyArmorConfig): string {
  const r = computeBodyArmor(cfg);
  return r.labels.join(' · ') || 'Unprotected';
}
