import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play, Settings as SettingsIcon, Keyboard, Volume2, VolumeX, Trophy, Flame, ChevronRight, Crosshair, Zap, Heart, Layers,
  Wind, Shield, Eye, Sun, Syringe, Radar, Bomb, Timer, Skull, Map as MapIcon, Smartphone, User, Swords, Target, Award, Cloud, Clock, Ruler,
} from 'lucide-react';
import { DIFFICULTIES, DifficultyId, HudSnapshot, WEAPONS, WeaponSpec } from '../game/types';
import {
  CAMOS, Customization, DEFAULT_CUSTOM, DEFAULT_LOADOUT, FINISHES, GADGETS, GAME_MODES, GLOVES, GameMode, LETHALS, Loadout, MAPS, MapId, PERKS,
  PerkId, RETICLES, rankFromXp,
} from '../game/content';
import type { StartConfig } from '../game/engine';
import { FullscreenButton } from './FullscreenButton';
import { defaultAttachments, SIGHTS, MUZZLES, UNDERRIFLES, BARRELS, allowedAttachments, describeAttachments, applyAttachments, type AttachmentId, type AttachmentSpec, type SightId, type MuzzleId, type UnderbarrelId, type BarrelId } from '../game/attachments';
import { HELMETS, CHESTS, KNEES, ARMS, computeBodyArmor } from '../game/armor';
import { sound } from '../game/audio';
import menuArt from '../assets/menu-art.jpg';
import harborArt from '../assets/map-harbor.jpg';
import frostArt from '../assets/map-frost.jpg';

const PROFILE_KEY = 'blacksite_profile_v2';
const MAP_ART: Record<MapId, string> = { alrashid: menuArt, harbor: harborArt, frost: frostArt };

interface Profile {
  mode: GameMode;
  map: MapId;
  difficulty: DifficultyId;
  loadout: Loadout;
  custom: Customization;
}

function loadProfile(): Profile {
  const base: Profile = {
    mode: 'survival', map: 'alrashid', difficulty: 'regular',
    loadout: { slots: [...DEFAULT_LOADOUT.slots] as Loadout['slots'], perks: [...DEFAULT_LOADOUT.perks], gadget: DEFAULT_LOADOUT.gadget, lethal: DEFAULT_LOADOUT.lethal, attachments: DEFAULT_LOADOUT.attachments.map((a) => ({ ...a })) },
    custom: { ...DEFAULT_CUSTOM },
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    if (!raw) return base;
    const ids = new Set(WEAPONS.map((w) => w.id as string));
    if (raw.mode in GAME_MODES) base.mode = raw.mode;
    if (raw.map in MAPS) base.map = raw.map;
    if (raw.difficulty in DIFFICULTIES) base.difficulty = raw.difficulty;
    if (raw.loadout) {
      const s = raw.loadout.slots;
      if (Array.isArray(s) && s.length === 3 && s.every((x: string) => ids.has(x))) base.loadout.slots = s as Loadout['slots'];
      if (Array.isArray(raw.loadout.perks)) base.loadout.perks = raw.loadout.perks.filter((p: string) => PERKS.some((d) => d.id === p)).slice(0, 3);
      if (GADGETS.some((g) => g.id === raw.loadout.gadget)) base.loadout.gadget = raw.loadout.gadget;
      if (LETHALS.some((l) => l.id === raw.loadout.lethal)) base.loadout.lethal = raw.loadout.lethal;
      if (Array.isArray(raw.loadout.attachments) && raw.loadout.attachments.length === 3) {
        base.loadout.attachments = raw.loadout.attachments.map((a: any, i: number) => {
          const baseAtt = DEFAULT_LOADOUT.attachments[i] ?? defaultAttachments();
          return {
            sight: (typeof a?.sight === 'string' ? a.sight : baseAtt.sight) as any,
            muzzle: (typeof a?.muzzle === 'string' ? a.muzzle : baseAtt.muzzle) as any,
            underbarrel: (typeof a?.underbarrel === 'string' ? a.underbarrel : baseAtt.underbarrel) as any,
            barrel: (typeof a?.barrel === 'string' ? a.barrel : baseAtt.barrel) as any,
          };
        });
      }
    }
    if (raw.custom) base.custom = { ...base.custom, ...raw.custom, callsign: String(raw.custom.callsign || 'GHOST').slice(0, 12) };
  } catch { /* ignore corrupt profile */ }
  return base;
}

const PerkIcon: React.FC<{ name: string; size?: number }> = ({ name, size = 20 }) => {
  switch (name) {
    case 'wind': return <Wind size={size} />;
    case 'zap': return <Zap size={size} />;
    case 'heart': return <Heart size={size} />;
    case 'crosshair': return <Crosshair size={size} />;
    case 'layers': return <Layers size={size} />;
    case 'flame': return <Flame size={size} />;
    case 'eye': return <Eye size={size} />;
    case 'shield': return <Shield size={size} />;
    case 'sun': return <Sun size={size} />;
    case 'syringe': return <Syringe size={size} />;
    case 'radar': return <Radar size={size} />;
    default: return <Target size={size} />;
  }
};

const ModeIcon: React.FC<{ id: GameMode }> = ({ id }) => {
  if (id === 'survival') return <Swords size={22} />;
  if (id === 'blitz') return <Timer size={22} />;
  if (id === 'gungame') return <Crosshair size={22} />;
  return <Skull size={22} />;
};

const StatBar: React.FC<{ label: string; value: number; on: boolean }> = ({ label, value, on }) => (
  <div className="flex items-center gap-1.5">
    <span className="text-[9px] font-mono-num text-zinc-400 w-7">{label}</span>
    <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${on ? 'bg-amber-400' : 'bg-zinc-400'}`} style={{ width: `${Math.max(4, value)}%` }} />
    </div>
  </div>
);

const WeaponCard: React.FC<{ w: WeaponSpec; selected: boolean; taken?: boolean; onClick: () => void }> = ({ w, selected, taken, onClick }) => (
  <button
    type="button"
    data-ui-btn="true"
    onClick={onClick}
    className={`text-left rounded-sm border px-3 py-2.5 transition-all ${selected ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_20px_rgba(245,166,35,0.2)]' : 'bg-black/50 border-white/15 hover:border-white/40 hover:bg-white/5'}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className={`text-[10px] font-tech tracking-widest ${selected ? 'text-amber-300' : 'text-zinc-400'}`}>{w.category}</span>
      {selected ? <span className="text-[9px] font-bold bg-amber-500 text-black px-1.5 rounded-sm tracking-wider">EQUIPPED</span> : taken ? <span className="text-[9px] text-zinc-500 tracking-wider">IN OTHER SLOT</span> : null}
    </div>
    <div className="font-display text-lg font-bold tracking-wide text-white leading-tight">{w.name}</div>
    <div className="mt-1.5 space-y-1">
      <StatBar label="DMG" value={w.stats.damage} on={selected} />
      <StatBar label="ROF" value={w.stats.speed} on={selected} />
      <StatBar label="RNG" value={w.stats.range} on={selected} />
      <StatBar label="CTL" value={w.stats.control} on={selected} />
    </div>
    <div className="mt-1.5 flex justify-between text-[10px] font-mono-num text-zinc-300">
      <span>{w.magSize} RDS • {w.fireMode}</span>
      <span className="text-amber-300/90">{w.pellets > 1 ? `${w.pellets} PELLETS` : `${Math.round(w.fireRate)} RPM`}</span>
    </div>
  </button>
);

const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="flex items-center justify-between mb-2">
    <div className="text-[11px] font-tech tracking-[0.28em] text-amber-300/90">{children}</div>
    {right}
  </div>
);

interface Props {
  hud: HudSnapshot | null;
  muted: boolean;
  touchMode: 'auto' | 'on' | 'off';
  totalXp: number;
  enterEnabled: boolean;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenControls: () => void;
  onCycleTouch: () => void;
  onDeploy: (cfg: StartConfig) => void;
}

export const MenuScreen: React.FC<Props> = ({ hud, muted, touchMode, totalXp, enterEnabled, onToggleMute, onOpenSettings, onOpenControls, onCycleTouch, onDeploy }) => {
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [tab, setTab] = useState<'play' | 'loadout' | 'operator'>('play');
  const [slotTab, setSlotTab] = useState(0);

  useEffect(() => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* ignore */ } }, [profile]);

  const set = useCallback(<K extends keyof Profile>(k: K, v: Profile[K]) => setProfile((p) => ({ ...p, [k]: v })), []);
  const click = (fn: () => void) => () => { sound.uiClick(); fn(); };

  const deploy = useCallback(() => {
    onDeploy({ difficulty: profile.difficulty, mode: profile.mode, map: profile.map, loadout: profile.loadout, custom: profile.custom });
  }, [onDeploy, profile]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (enterEnabled && e.code === 'Enter' && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) deploy();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [deploy, enterEnabled]);

  const rank = useMemo(() => rankFromXp(totalXp), [totalXp]);
  const mode = GAME_MODES[profile.mode];
  const map = MAPS[profile.map];

  const pickWeapon = (slot: number, id: string) => {
    const slots = [...profile.loadout.slots] as Loadout['slots'];
    const other = slots.findIndex((s, i) => i !== slot && s === id);
    if (other >= 0) slots[other] = slots[slot];
    slots[slot] = id as Loadout['slots'][number];
    set('loadout', { ...profile.loadout, slots });
  };
  const togglePerk = (id: PerkId) => {
    const has = profile.loadout.perks.includes(id);
    let perks = has ? profile.loadout.perks.filter((p) => p !== id) : [...profile.loadout.perks, id];
    if (perks.length > 3) perks = perks.slice(perks.length - 3);
    set('loadout', { ...profile.loadout, perks });
  };

  const slotNames = ['PRIMARY', 'SECONDARY', 'SIDEARM'];
  const slotPool = WEAPONS.filter((w) => (slotTab === 2 ? !!w.sidearm : !w.sidearm));

  const setAttachment = (slotIdx: number, slot: keyof AttachmentSpec, id: AttachmentId) => {
    set('loadout', {
      ...profile.loadout,
      attachments: profile.loadout.attachments.map((a, i) => i === slotIdx ? { ...a, [slot]: id } : a),
    });
  };

  const renderAttachments = (slotIdx: number) => {
    const w = WEAPONS.find((x) => x.id === profile.loadout.slots[slotIdx]);
    if (!w) return null;
    const att = profile.loadout.attachments[slotIdx] ?? defaultAttachments();
    const allowed = (slot: 'sight' | 'muzzle' | 'underbarrel' | 'barrel'): (AttachmentId | 'default')[] => {
      const out: (AttachmentId | 'default')[] = ['default'];
      const list = allowedAttachments(w, slot);
      for (const id of list) out.push(id);
      return out;
    };
    const specBase = WEAPONS.find((x) => x.id === w.id)!;
    const adjusted = applyAttachments(specBase, att);
    const renderGroup = (slot: 'sight' | 'muzzle' | 'underbarrel' | 'barrel', title: string) => (
      <div className="mb-2.5">
        <div className="text-[10px] font-tech tracking-widest text-zinc-400 mb-1">{title}</div>
        <div className="flex flex-wrap gap-1.5">
          {allowed(slot).map((id) => {
            const sel = att[slot] === id;
            const def = id === 'default' ? null : slot === 'sight' ? SIGHTS[id as SightId] : slot === 'muzzle' ? MUZZLES[id as MuzzleId] : slot === 'underbarrel' ? UNDERRIFLES[id as UnderbarrelId] : BARRELS[id as BarrelId];
            return (
              <button key={id} type="button" data-ui-btn="true" onClick={click(() => setAttachment(slotIdx, slot, id as AttachmentId))} className={`px-2 py-1.5 rounded-sm border text-left ${sel ? 'border-amber-400 bg-amber-500/15' : 'border-white/15 bg-black/50 hover:border-white/40'} ${!def && !sel ? 'opacity-50' : ''}`}>
                <div className="text-[11px] font-display font-bold tracking-wider text-white">{def ? def.name : 'Factory'}</div>
                {def && <div className="text-[9px] font-mono-num text-zinc-400 leading-tight max-w-[190px]">{def.desc}</div>}
              </button>
            );
          })}
        </div>
      </div>
    );
    return (
      <div className="rounded-sm border border-white/12 bg-black/40 p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <div className="font-display text-sm font-bold tracking-wider text-white">{w.name} — <span className="text-zinc-400">{w.category}</span></div>
          <div className="text-[10px] font-mono-num text-amber-300">DMG {adjusted.damage.toFixed(0)} • RNG {adjusted.range.toFixed(0)} • CTL {adjusted.stats.control}</div>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-4">
          <div>
            {renderGroup('sight', 'SIGHT')}
            {renderGroup('muzzle', 'MUZZLE')}
          </div>
          <div>
            {renderGroup('underbarrel', 'UNDERBARREL')}
            {renderGroup('barrel', 'BARREL')}
          </div>
        </div>
        <div className="mt-2 text-[10px] font-tech tracking-wider text-zinc-500">{describeAttachments(att)}</div>
      </div>
    );
  };

  return (
    <div className="absolute inset-0 z-40 overflow-y-auto custom-scroll">
      <div className="fixed inset-0 pointer-events-none bg-gradient-to-r from-black/92 via-black/70 to-black/25" />
      <div className="fixed inset-0 pointer-events-none bg-gradient-to-t from-black/85 via-transparent to-black/50" />

      <div className="relative min-h-full w-full max-w-[1600px] mx-auto px-4 sm:px-8 py-4 flex flex-col">
        {/* top bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[11px] font-tech tracking-[0.22em] text-zinc-300 min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-500 pulse-slow shrink-0" />
            <span className="truncate">{map.region.toUpperCase()}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <FullscreenButton label className="hidden sm:flex" />
            <FullscreenButton className="sm:hidden" />
            <button type="button" data-ui-btn="true" onClick={click(onOpenControls)} className="px-3 h-10 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5"><Keyboard size={14} /><span className="hidden sm:inline">CONTROLS</span></button>
            <button type="button" data-ui-btn="true" onClick={click(onOpenSettings)} className="px-3 h-10 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5"><SettingsIcon size={14} /><span className="hidden sm:inline">SETTINGS</span></button>
            <button type="button" data-ui-btn="true" onClick={onToggleMute} className="w-10 h-10 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white">{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(300px,400px)_1fr] gap-5 lg:gap-8 items-center py-3">
          {/* LEFT: identity & nav */}
          <div>
            <div className="font-tech text-[11px] tracking-[0.4em] text-amber-400 mb-1">TASK FORCE BLACKSITE</div>
            <h1 className="font-display text-6xl sm:text-7xl lg:text-8xl font-extrabold tracking-[0.05em] text-white leading-none drop-shadow-[0_10px_40px_rgba(0,0,0,0.9)]">BLACKSITE</h1>
            <div className="mt-1 flex items-center gap-3"><div className="h-1 w-12 bg-amber-500" /><span className="font-tech text-xs sm:text-sm tracking-[0.3em] text-amber-200 font-semibold">OPERATION IRON DUSK</span></div>

            <div className="mt-4 flex items-center gap-3 rounded-sm bg-black/60 border border-white/15 backdrop-blur-sm p-3">
              <div className="w-12 h-12 rounded-sm bg-amber-500/15 border border-amber-400/40 flex items-center justify-center"><Award size={24} className="text-amber-300" /></div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between">
                  <span className="font-display text-lg font-bold tracking-widest text-white truncate">{profile.custom.callsign || 'GHOST'}</span>
                  <span className="text-[10px] font-mono-num text-amber-300">RANK {rank.level}</span>
                </div>
                <div className="text-[10px] font-tech tracking-widest text-zinc-400">{rank.name} • {rank.xpToNext} XP TO NEXT</div>
                <div className="mt-1 h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-amber-600 to-amber-300" style={{ width: `${rank.progress * 100}%` }} /></div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="px-3 py-2 rounded-sm bg-black/60 border border-amber-400/25 flex items-center gap-2"><Trophy size={16} className="text-amber-400" /><div><div className="text-[9px] font-tech tracking-widest text-zinc-400">HIGH SCORE</div><div className="font-mono-num text-base font-extrabold text-white leading-tight">{(hud?.highScore ?? 0).toLocaleString()}</div></div></div>
              <div className="px-3 py-2 rounded-sm bg-black/60 border border-white/15 flex items-center gap-2"><Flame size={16} className="text-orange-400" /><div><div className="text-[9px] font-tech tracking-widest text-zinc-400">BEST LEVEL</div><div className="font-mono-num text-base font-extrabold text-white leading-tight">{hud?.bestLevel ?? 1}</div></div></div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {([['play', 'PLAY', MapIcon], ['loadout', 'LOADOUT', Target], ['operator', 'OPERATOR', User]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" data-ui-btn="true" onClick={click(() => setTab(id))} className={`py-2 rounded-sm border font-display font-bold tracking-widest text-sm flex items-center justify-center gap-1.5 ${tab === id ? 'bg-amber-500 text-black border-amber-300' : 'bg-black/55 text-zinc-200 border-white/15 hover:border-white/40'}`}><Icon size={14} />{label}</button>
              ))}
            </div>

            <button type="button" data-ui-btn="true" onClick={deploy} className="btn-mil clip-slant mt-3 w-full bg-amber-500 hover:bg-amber-400 text-black font-display text-2xl font-extrabold py-3 px-5 flex items-center justify-between shadow-[0_0_40px_rgba(245,166,35,0.35)]">
              <span className="flex items-center gap-3"><Play size={22} fill="currentColor" /> DEPLOY</span>
              <span className="text-xs font-tech tracking-widest opacity-80 hidden sm:inline">{mode.name} • {map.name}</span>
              <ChevronRight size={24} />
            </button>
            <button type="button" data-ui-btn="true" onClick={click(onCycleTouch)} className="mt-2 px-3 py-1.5 rounded-sm bg-black/50 hover:bg-black/70 border border-white/15 text-[11px] font-tech tracking-wider text-zinc-200 flex items-center gap-2"><Smartphone size={13} className="text-amber-300" /> TOUCH CONTROLS: <span className="text-amber-300 font-bold">{touchMode.toUpperCase()}</span></button>
          </div>

          {/* RIGHT: panels */}
          <div className="rounded-sm bg-black/50 border border-white/12 backdrop-blur-md p-4 sm:p-5 max-h-[calc(100vh-130px)] min-h-[320px] overflow-y-auto custom-scroll">
            {tab === 'play' && (
              <div className="space-y-5">
                <div>
                  <SectionTitle>GAME MODE</SectionTitle>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
                    {(Object.keys(GAME_MODES) as GameMode[]).map((id) => {
                      const m = GAME_MODES[id];
                      const sel = profile.mode === id;
                      return (
                        <button key={id} type="button" data-ui-btn="true" onClick={click(() => set('mode', id))} className={`text-left rounded-sm border p-3 transition-all ${sel ? 'bg-white/10' : 'bg-black/50 hover:bg-white/5 border-white/15'}`} style={sel ? { borderColor: m.accent, boxShadow: `0 0 22px ${m.accent}33` } : undefined}>
                          <div className="flex items-center gap-2" style={{ color: m.accent }}><ModeIcon id={id} /><span className="font-display text-base font-extrabold tracking-wider">{m.name}</span></div>
                          <div className="mt-1 text-[11px] text-zinc-300 leading-snug">{m.tagline}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 rounded-sm bg-white/5 border border-white/10 p-3">
                    <p className="text-xs text-zinc-300 leading-relaxed">{mode.description}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">{mode.rules.map((r) => <span key={r} className="text-[10px] font-tech tracking-wider px-2 py-0.5 rounded-sm bg-black/50 border border-white/15 text-amber-200">{r}</span>)}</div>
                  </div>
                </div>

                <div>
                  <SectionTitle>LOCATION</SectionTitle>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(Object.keys(MAPS) as MapId[]).map((id) => {
                      const m = MAPS[id];
                      const sel = profile.map === id;
                      return (
                        <button key={id} type="button" data-ui-btn="true" onClick={click(() => set('map', id))} className={`relative text-left rounded-sm border overflow-hidden h-28 sm:h-32 group ${sel ? 'border-amber-400 shadow-[0_0_24px_rgba(245,166,35,0.3)]' : 'border-white/15 hover:border-white/45'}`}>
                          <img src={MAP_ART[id]} alt="" className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
                          <div className="absolute left-0 right-0 bottom-0 p-2.5">
                            <div className="font-display text-base font-extrabold tracking-wider text-white leading-tight">{m.name}</div>
                            <div className="text-[10px] font-tech tracking-wider text-amber-200/90">{m.size} • {m.timeOfDay}</div>
                          </div>
                          {sel && <span className="absolute top-2 right-2 text-[9px] font-bold bg-amber-500 text-black px-1.5 py-0.5 rounded-sm tracking-wider">SELECTED</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 rounded-sm bg-white/5 border border-white/10 p-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-tech tracking-wider text-zinc-300">
                      <span className="font-display text-base font-bold text-white tracking-widest">{map.region}</span>
                      <span className="flex items-center gap-1"><Ruler size={12} className="text-amber-300" />{map.size}</span>
                      <span className="flex items-center gap-1"><Clock size={12} className="text-amber-300" />{map.timeOfDay}</span>
                      <span className="flex items-center gap-1"><Cloud size={12} className="text-amber-300" />{map.weather}</span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-300 leading-relaxed">{map.description}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">{map.features.map((f) => <span key={f} className="text-[10px] font-tech tracking-wider px-2 py-0.5 rounded-sm bg-black/50 border border-white/15 text-zinc-200">{f}</span>)}</div>
                    <div className="mt-1.5 text-[11px] text-amber-200/90 font-tech tracking-wide">Recommended: {map.recommended}</div>
                  </div>
                </div>

                <div>
                  <SectionTitle right={<span className="text-[11px] font-mono-num text-amber-300">SCORE {DIFFICULTIES[profile.difficulty].scoreMult}x</span>}>DIFFICULTY</SectionTitle>
                  <div className="grid grid-cols-4 gap-2">
                    {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((id) => (
                      <button key={id} type="button" data-ui-btn="true" onClick={click(() => set('difficulty', id))} className={`py-2 rounded-sm border font-display font-bold tracking-widest text-sm ${profile.difficulty === id ? 'bg-amber-500 text-black border-amber-300' : 'bg-black/55 text-zinc-200 border-white/15 hover:border-white/40'}`}>{DIFFICULTIES[id].name}</button>
                    ))}
                  </div>
                  <div className="mt-1 text-[11px] font-tech text-amber-200/90">{DIFFICULTIES[profile.difficulty].tagline}</div>
                </div>
              </div>
            )}

            {tab === 'loadout' && (
              <div className="space-y-5">
                <div>
                  <SectionTitle right={profile.mode === 'gungame' ? <span className="text-[10px] font-tech text-violet-300 tracking-wider">ARMS RACE USES A FIXED WEAPON LADDER</span> : undefined}>WEAPONS</SectionTitle>
                  <div className="grid grid-cols-3 gap-1.5 mb-2">
                    {slotNames.map((n, i) => {
                      const w = WEAPONS.find((x) => x.id === profile.loadout.slots[i])!;
                      return (
                        <button key={n} type="button" data-ui-btn="true" onClick={click(() => setSlotTab(i))} className={`text-left px-3 py-2 rounded-sm border ${slotTab === i ? 'bg-amber-500 text-black border-amber-300' : 'bg-black/55 text-zinc-200 border-white/15 hover:border-white/40'}`}>
                          <div className="text-[9px] font-tech tracking-widest opacity-80">{i + 1} • {n}</div>
                          <div className="font-display font-bold tracking-wide text-sm truncate">{w.shortName}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 xl:grid-cols-3 gap-2">
                    {slotPool.map((w) => (
                      <WeaponCard key={w.id} w={w} selected={profile.loadout.slots[slotTab] === w.id} taken={profile.loadout.slots.some((s, i) => i !== slotTab && s === w.id)} onClick={click(() => pickWeapon(slotTab, w.id))} />
                    ))}
                  </div>
                </div>

                <div>
                  <SectionTitle right={<span className="text-[11px] font-mono-num text-amber-300">{slotNames[slotTab]}</span>}>GUN ATTACHMENTS — {WEAPONS.find((w) => w.id === profile.loadout.slots[slotTab])?.shortName}</SectionTitle>
                  {renderAttachments(slotTab)}
                </div>

                <div>
                  <SectionTitle right={<span className="text-[11px] font-mono-num text-amber-300">{profile.loadout.perks.length}/3 SELECTED</span>}>PERKS</SectionTitle>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
                    {PERKS.map((p) => {
                      const sel = profile.loadout.perks.includes(p.id);
                      return (
                        <button key={p.id} type="button" data-ui-btn="true" onClick={click(() => togglePerk(p.id))} className={`text-left rounded-sm border p-2.5 ${sel ? 'bg-amber-500/15 border-amber-400' : 'bg-black/50 border-white/15 hover:border-white/40'}`}>
                          <div className={`flex items-center gap-2 ${sel ? 'text-amber-300' : 'text-zinc-300'}`}><PerkIcon name={p.icon} size={18} /><span className="font-display text-sm font-bold tracking-wider">{p.name}</span></div>
                          <div className="mt-1 text-[10px] text-zinc-400 leading-snug">{p.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div>
                    <SectionTitle>TACTICAL GADGET <span className="text-zinc-500">[E]</span></SectionTitle>
                    <div className="space-y-1.5">
                      {GADGETS.map((g) => {
                        const sel = profile.loadout.gadget === g.id;
                        return (
                          <button key={g.id} type="button" data-ui-btn="true" onClick={click(() => set('loadout', { ...profile.loadout, gadget: g.id }))} className={`w-full text-left rounded-sm border p-2.5 flex items-start gap-3 ${sel ? 'bg-amber-500/15 border-amber-400' : 'bg-black/50 border-white/15 hover:border-white/40'}`}>
                            <span className={sel ? 'text-amber-300' : 'text-zinc-300'}><PerkIcon name={g.icon} size={22} /></span>
                            <span className="flex-1"><span className="flex justify-between"><span className="font-display text-sm font-bold tracking-wider text-white">{g.name}</span><span className="text-[10px] font-mono-num text-amber-300">x{g.uses} / LEVEL</span></span><span className="block text-[10px] text-zinc-400 leading-snug">{g.description}</span></span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <SectionTitle>LETHAL EQUIPMENT <span className="text-zinc-500">[G]</span></SectionTitle>
                    <div className="space-y-1.5">
                      {LETHALS.map((l) => {
                        const sel = profile.loadout.lethal === l.id;
                        return (
                          <button key={l.id} type="button" data-ui-btn="true" onClick={click(() => set('loadout', { ...profile.loadout, lethal: l.id }))} className={`w-full text-left rounded-sm border p-2.5 flex items-start gap-3 ${sel ? 'bg-amber-500/15 border-amber-400' : 'bg-black/50 border-white/15 hover:border-white/40'}`}>
                            <span className={sel ? 'text-amber-300' : 'text-zinc-300'}><Bomb size={22} /></span>
                            <span className="flex-1"><span className="flex justify-between"><span className="font-display text-sm font-bold tracking-wider text-white">{l.name}</span><span className="text-[10px] font-mono-num text-amber-300">x{l.base}</span></span><span className="block text-[10px] text-zinc-400 leading-snug">{l.description}</span></span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'operator' && (
              <div className="space-y-5">
                <div>
                  <SectionTitle>CALL SIGN</SectionTitle>
                  <input
                    value={profile.custom.callsign}
                    maxLength={12}
                    onChange={(e) => set('custom', { ...profile.custom, callsign: e.target.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, '') })}
                    className="w-full sm:w-72 px-3 py-2 rounded-sm bg-black/60 border border-white/20 focus:border-amber-400 outline-none font-display text-xl font-bold tracking-[0.2em] text-white"
                    placeholder="GHOST"
                  />
                  <div className="mt-1 text-[10px] font-tech tracking-wider text-zinc-400">Shown in the kill feed and on your operator card.</div>
                </div>
                <div>
                  <SectionTitle>UNIFORM CAMO <span className="text-zinc-500">(first-person sleeves)</span></SectionTitle>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {CAMOS.map((c) => {
                      const sel = profile.custom.camo === c.id;
                      return (
                        <button key={c.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, camo: c.id }))} className={`rounded-sm border overflow-hidden text-left ${sel ? 'border-amber-400 shadow-[0_0_18px_rgba(245,166,35,0.25)]' : 'border-white/15 hover:border-white/40'}`}>
                          <div className="h-10 flex">{c.swatch.map((s) => <div key={s} className="flex-1" style={{ background: s }} />)}</div>
                          <div className="px-2 py-1 bg-black/60 text-[11px] font-display font-bold tracking-wider text-white">{c.name}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <SectionTitle>TACTICAL GLOVES</SectionTitle>
                    <div className="flex flex-wrap gap-2">
                      {GLOVES.map((g) => {
                        const sel = profile.custom.gloves === g.id;
                        return (
                          <button key={g.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, gloves: g.id }))} className={`px-3 py-1.5 rounded-sm border flex items-center gap-2 ${sel ? 'border-amber-400 bg-amber-500/10' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                            <span className="w-5 h-5 rounded-full border border-white/40" style={{ background: g.css }} /><span className="text-xs font-display font-bold tracking-wider text-white">{g.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <SectionTitle>OPTIC RETICLE COLOR</SectionTitle>
                    <div className="flex flex-wrap gap-2">
                      {RETICLES.map((r) => {
                        const sel = profile.custom.reticle === r.id;
                        return (
                          <button key={r.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, reticle: r.id }))} className={`px-3 py-1.5 rounded-sm border flex items-center gap-2 ${sel ? 'border-amber-400 bg-amber-500/10' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                            <span className="w-5 h-5 rounded-full border-2" style={{ borderColor: r.css, boxShadow: `0 0 8px ${r.css}` }} /><span className="text-xs font-display font-bold tracking-wider text-white">{r.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div>
                  <SectionTitle right={<span className="text-[11px] font-mono-num text-amber-300">{computeBodyArmor(profile.custom.armor).points} PTS • −{Math.round(computeBodyArmor(profile.custom.armor).movementPenalty * 100)}% MOBILITY</span>}>BODY ARMOR</SectionTitle>
                  <div className="space-y-3">
                    <div>
                      <div className="text-[10px] font-tech tracking-widest text-zinc-400 mb-1.5">HELMET</div>
                      <div className="flex flex-wrap gap-1.5">
                        {HELMETS.map((h) => {
                          const sel = profile.custom.armor.helmet === h.id;
                          return (
                            <button key={h.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, armor: { ...profile.custom.armor, helmet: h.id } }))} className={`px-2.5 py-1.5 rounded-sm border text-left ${sel ? 'border-amber-400 bg-amber-500/15' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                              <div className="text-xs font-display font-bold tracking-wider text-white">{h.name}</div>
                              <div className="text-[9px] font-mono-num text-zinc-400">+{h.points} PTS • −{Math.round(h.penalty * 100)}%</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-tech tracking-widest text-zinc-400 mb-1.5">CHEST</div>
                      <div className="flex flex-wrap gap-1.5">
                        {CHESTS.map((c) => {
                          const sel = profile.custom.armor.chest === c.id;
                          return (
                            <button key={c.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, armor: { ...profile.custom.armor, chest: c.id } }))} className={`px-2.5 py-1.5 rounded-sm border text-left ${sel ? 'border-amber-400 bg-amber-500/15' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                              <div className="text-xs font-display font-bold tracking-wider text-white">{c.name}</div>
                              <div className="text-[9px] font-mono-num text-zinc-400">+{c.points} PTS • −{Math.round(c.penalty * 100)}%</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="text-[10px] font-tech tracking-widest text-zinc-400 mb-1.5">KNEES</div>
                        <div className="flex flex-wrap gap-1.5">
                          {KNEES.map((k) => {
                            const sel = profile.custom.armor.knees === k.id;
                            return (
                              <button key={k.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, armor: { ...profile.custom.armor, knees: k.id } }))} className={`px-2.5 py-1.5 rounded-sm border text-left ${sel ? 'border-amber-400 bg-amber-500/15' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                                <div className="text-xs font-display font-bold tracking-wider text-white">{k.name}</div>
                                <div className="text-[9px] font-mono-num text-zinc-400">+{k.points} PTS • −{Math.round(k.penalty * 100)}%</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-tech tracking-widest text-zinc-400 mb-1.5">ARMS</div>
                        <div className="flex flex-wrap gap-1.5">
                          {ARMS.map((a) => {
                            const sel = profile.custom.armor.arms === a.id;
                            return (
                              <button key={a.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, armor: { ...profile.custom.armor, arms: a.id } }))} className={`px-2.5 py-1.5 rounded-sm border text-left ${sel ? 'border-amber-400 bg-amber-500/15' : 'border-white/15 bg-black/50 hover:border-white/40'}`}>
                                <div className="text-xs font-display font-bold tracking-wider text-white">{a.name}</div>
                                <div className="text-[9px] font-mono-num text-zinc-400">+{a.points} PTS • −{Math.round(a.penalty * 100)}%</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <SectionTitle>WEAPON FINISH <span className="text-zinc-500">(applies to every weapon)</span></SectionTitle>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
                    {FINISHES.map((f) => {
                      const sel = profile.custom.finish === f.id;
                      return (
                        <button key={f.id} type="button" data-ui-btn="true" onClick={click(() => set('custom', { ...profile.custom, finish: f.id }))} className={`rounded-sm border overflow-hidden text-left ${sel ? 'border-amber-400 shadow-[0_0_18px_rgba(245,166,35,0.25)]' : 'border-white/15 hover:border-white/40'}`}>
                          <div className="h-12" style={{ background: `linear-gradient(135deg, #${f.dark.toString(16).padStart(6, '0')}, ${f.css} 55%, #${f.metal.toString(16).padStart(6, '0')})` }} />
                          <div className="px-2 py-1 bg-black/60 text-[11px] font-display font-bold tracking-wider text-white">{f.name}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-tech tracking-wider text-zinc-400 border-t border-white/10 pt-2">
          <span>THREE.JS PBR ENGINE • 3 LOCATIONS • 4 GAME MODES • 10 WEAPONS</span>
          <span>{hud?.isTouch ? 'TOUCH MODE READY' : 'PRESS ENTER TO DEPLOY'}</span>
        </div>
      </div>
    </div>
  );
};
