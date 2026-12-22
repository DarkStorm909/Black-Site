import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play, Pause, Settings as SettingsIcon, Crosshair, Volume2, VolumeX, Shield, Zap, Layers,
  Wind, Bomb, ChevronRight, Skull, Target, Trophy, RotateCcw, RotateCw, Home, Gamepad2, Keyboard,
  Smartphone, Award, Flame, Plane, Eye, Move, Maximize, Minimize, Compass, Map as MapIcon,
  Swords, Radio, HeartPulse, Activity, User, Palette, Check, Lock, Unlock,
} from 'lucide-react';
import { GameEngine, getSavedSettings } from './game/engine';
import { sound } from './game/audio';
import { TouchControls } from './components/TouchControls';
import menuArt from './assets/menu-art.jpg';
import {
  DIFFICULTIES, DifficultyId, GADGETS, GAME_MODES, GameModeId, GamePhase, GameSettings,
  GadgetId, HudSnapshot, MAPS, MapId, OPERATOR_SKINS, PERKS, PerkId, UPGRADES,
  WEAPONS, WEAPON_SKINS, WeaponId,
} from './game/config';

const LOADOUT_KEY = 'blacksite_loadout_v2';
const DIFF_KEY = 'blacksite_diff_v1';

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** True when the device is primarily touch-driven (phones / tablets). */
function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  return !!(coarse || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) < 900));
}

const IconForUpgrade: React.FC<{ name: string; size?: number; className?: string }> = ({ name, size = 22, className }) => {
  switch (name) {
    case 'crosshair': return <Crosshair size={size} className={className} />;
    case 'layers': return <Layers size={size} className={className} />;
    case 'zap': return <Zap size={size} className={className} />;
    case 'shield': return <Shield size={size} className={className} />;
    case 'wind': return <Wind size={size} className={className} />;
    case 'bomb': return <Bomb size={size} className={className} />;
    case 'radar': return <Radio size={size} className={className} />;
    case 'heart': return <HeartPulse size={size} className={className} />;
    default: return <Target size={size} className={className} />;
  }
};

const IconForGadget: React.FC<{ id: GadgetId; size?: number }> = ({ id, size = 16 }) => {
  switch (id) {
    case 'frag': return <Bomb size={size} />;
    case 'semtex': return <Flame size={size} />;
    case 'flashbang': return <Zap size={size} />;
    case 'smoke': return <Eye size={size} />;
    case 'claymore': return <Shield size={size} />;
    case 'stim': return <HeartPulse size={size} />;
    case 'uav': return <Radio size={size} />;
    case 'airstrike': return <Plane size={size} />;
  }
};

// Screen Orientation / Fullscreen helpers for mobile
async function enterFullscreen() {
  try {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    if (!document.fullscreenElement && (el.requestFullscreen || el.webkitRequestFullscreen)) {
      await (el.requestFullscreen || el.webkitRequestFullscreen!).call(el);
    }
  } catch { /* unsupported */ }
}
async function exitFullscreen() {
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* unsupported */ }
}
async function lockLandscape() {
  const scr = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  try { if (scr?.lock) await scr.lock('landscape'); } catch { /* unsupported on desktop/iOS */ }
}
function unlockOrientation() {
  try { (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.(); } catch { /* ignore */ }
}

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const compassRef = useRef<HTMLCanvasElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('loading');
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStep, setLoadStep] = useState('INITIALIZING RENDER PIPELINE...');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [settings, setSettings] = useState<GameSettings>(() => getSavedSettings());
  const [modal, setModal] = useState<'none' | 'settings' | 'controls' | 'loadout' | 'operator' | 'maps' | 'modes'>('none');
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [showHints, setShowHints] = useState(true);

  // ---- Mobile landscape mode: rotate-device prompt ----
  const [touchDevice] = useState<boolean>(() => isTouchDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() => window.innerHeight > window.innerWidth);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)');
    const update = () => setIsPortrait(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Re-arm the rotate prompt whenever the player rotates back to landscape
  useEffect(() => {
    if (!isPortrait) setPortraitDismissed(false);
  }, [isPortrait]);

  const showRotatePrompt = touchDevice && isPortrait && !portraitDismissed && (phase === 'menu' || phase === 'paused');
  const showRotateBanner = touchDevice && isPortrait && !portraitDismissed && phase === 'playing';

  const [difficulty, setDifficulty] = useState<DifficultyId>(() => {
    const d = localStorage.getItem(DIFF_KEY) as DifficultyId | null;
    return d && DIFFICULTIES[d] ? d : 'regular';
  });
  const [loadoutWeapon, setLoadoutWeapon] = useState<WeaponId>(() => {
    const w = localStorage.getItem(LOADOUT_KEY) as WeaponId | null;
    return w && WEAPONS.some((x) => x.id === w) ? w : 'm4';
  });

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let engine: GameEngine | null = null;
    let cancelled = false;
    const eng = new GameEngine(el, {
      onHud: (h) => { if (!cancelled) setHud(h); },
      onPhase: (p) => { if (!cancelled) setPhase(p); },
    });
    engine = eng;
    engineRef.current = eng;
    (window as unknown as { __blacksite?: GameEngine }).__blacksite = eng;

    const steps = [
      'LOADING PHOTOGRAMMETRY PBR MATERIALS...',
      'SYNTHESIZING 2K NORMAL & ROUGHNESS MAPS...',
      'CONSTRUCTING 3 SECTOR MAPS & SKYLINES...',
      'CALIBRATING BALLISTICS, GADGETS & ACOUSTICS...',
    ];
    const timers = steps.map((s, i) => window.setTimeout(() => { if (!cancelled) setLoadStep(s); }, 240 * (i + 1)));
    eng.init((p) => { if (!cancelled) setLoadProgress(p); }).then(() => {
      if (cancelled) return;
      timers.forEach((t) => clearTimeout(t));
      setLoadProgress(1);
      setPhase('menu');
      eng.emitHud();
    }).catch((err) => {
      console.error('Engine init failed', err);
      if (!cancelled) setLoadStep('RENDER INITIALIZATION FAILED — PLEASE RELOAD');
    });
    return () => {
      cancelled = true;
      timers.forEach((t) => clearTimeout(t));
      engine?.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setCompassCanvas(compassRef.current);
    eng.setRadarCanvas(radarRef.current);
  }, [phase, hud?.isTouch]);

  useEffect(() => {
    if (phase === 'playing') {
      setShowHints(true);
      const t = window.setTimeout(() => setShowHints(false), 21000);
      return () => clearTimeout(t);
    }
  }, [phase]);

  const toggleFullscreen = useCallback(async () => {
    sound.uiClick();
    if (document.fullscreenElement) await exitFullscreen();
    else await enterFullscreen();
    setIsFullscreen(!!document.fullscreenElement);
  }, []);

  const toggleLandscape = useCallback(async () => {
    sound.uiClick();
    const next = !settings.landscapeLock;
    updateSetting('landscapeLock', next);
    if (next) { await enterFullscreen(); await lockLandscape(); }
    else unlockOrientation();
  }, [settings.landscapeLock]);

  const updateSetting = useCallback(<K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    engineRef.current?.updateSettings({ [key]: value });
  }, []);

  const deploy = useCallback((diff = difficulty, wpn = loadoutWeapon, map?: MapId, mode?: GameModeId) => {
    const eng = engineRef.current;
    if (!eng) return;
    sound.init(); sound.resume(); sound.uiClick();
    localStorage.setItem(DIFF_KEY, diff);
    localStorage.setItem(LOADOUT_KEY, wpn);
    setModal('none');
    if (settings.landscapeLock) { enterFullscreen(); lockLandscape(); }
    eng.startGame(diff, wpn, map, mode);
  }, [difficulty, loadoutWeapon, settings.landscapeLock]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && phase === 'menu' && modal === 'none') deploy();
      if (e.code === 'Escape' && modal !== 'none') { e.stopPropagation(); setModal('none'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, modal, deploy]);

  const toggleMute = () => { sound.init(); sound.setMuted(!sound.isMuted()); setMuted(sound.isMuted()); };

  const highScore = hud?.highScore ?? 0;
  const bestLevel = hud?.bestLevel ?? 1;
  const mapInfo = MAPS[settings.selectedMap];
  const modeInfo = GAME_MODES[settings.selectedMode];

  // ---------------- Loadout Cards (8 weapons) ----------------
  const LoadoutCards = () => (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      {WEAPONS.map((w) => {
        const selected = loadoutWeapon === w.id;
        return (
          <button
            key={w.id}
            type="button"
            data-ui-btn="true"
            onClick={() => { setLoadoutWeapon(w.id); sound.uiClick(); }}
            className={`text-left rounded-sm border transition-all duration-150 overflow-hidden ${
              selected ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_24px_rgba(245,166,35,0.22)]' : 'bg-black/55 border-white/15 hover:border-white/40'
            }`}
          >
            <div className="px-3 pt-2.5 flex items-center justify-between gap-1">
              <span className={`text-[9px] font-tech tracking-widest truncate ${selected ? 'text-amber-300' : 'text-zinc-400'}`}>{w.category}</span>
              {selected && <span className="text-[8px] font-bold bg-amber-500 text-black px-1 py-0.5 rounded-sm shrink-0">READY</span>}
            </div>
            <div className="px-3 pb-2.5">
              <div className="text-lg font-display font-bold tracking-wider text-white leading-tight">{w.name}</div>
              <p className="text-[11px] text-zinc-300/80 mt-0.5 leading-snug min-h-[30px]">{w.description}</p>
              <div className="mt-2 space-y-1">
                {([['DMG', w.stats.damage], ['ROF', w.stats.speed], ['RNG', w.stats.range]] as [string, number][]).map(([label, val]) => (
                  <div key={label} className="flex items-center gap-2">
                    <span className="text-[8px] font-mono-num text-zinc-400 w-6">{label}</span>
                    <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${selected ? 'bg-amber-400' : 'bg-zinc-400'}`} style={{ width: `${val}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-mono-num text-zinc-300">
                <span>{w.magSize} RDS • {w.fireMode}</span>
                <span className="text-amber-300/90">{w.explosive ? 'HEAT WARHEAD' : w.pellets > 1 ? `${w.pellets} PELLETS` : w.scopeOverlay ? '6-24x OPTIC' : 'REFLEX OPTIC'}</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none">
      <div ref={mountRef} className="absolute inset-0" />

      {phase === 'loading' && (
        <div className="absolute inset-0 z-50 bg-black overflow-hidden">
          <img src={menuArt} alt="" className="absolute inset-0 w-full h-full object-cover opacity-55 scale-105" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-black/30" />
          <div className="relative z-10 h-full flex flex-col items-center justify-center px-6 text-center">
            <div className="font-tech text-xs tracking-[0.45em] text-amber-400 mb-3">TACTICAL OPERATIONS SIMULATION</div>
            <h1 className="font-display text-6xl sm:text-8xl font-extrabold tracking-[0.14em] text-white drop-shadow-[0_8px_32px_rgba(0,0,0,0.8)]">BLACKSITE</h1>
            <div className="mt-1 text-sm sm:text-lg font-tech tracking-[0.35em] text-zinc-200/90">OPERATION IRON DUSK</div>
            <div className="mt-10 w-72 sm:w-96 h-2 bg-white/10 rounded-full overflow-hidden border border-white/10">
              <div className="h-full bg-gradient-to-r from-amber-600 to-amber-300 transition-all duration-200" style={{ width: `${Math.round(loadProgress * 100)}%` }} />
            </div>
            <div className="mt-3 text-xs font-mono-num text-amber-200/90 tracking-wider">{loadStep} {Math.round(loadProgress * 100)}%</div>
          </div>
        </div>
      )}

      {/* ======================= IN-GAME HUD ======================= */}
      {(phase === 'playing' || phase === 'paused') && hud && (
        <div className="pointer-events-none absolute inset-0 z-20 safe-pad">
          {/* Top-Left: Pause, Fullscreen & Score */}
          <div className="absolute left-3 top-3 flex items-start gap-1.5">
            <button type="button" data-ui-btn="true" onClick={(e) => { e.stopPropagation(); engineRef.current?.pause(); }} className="pointer-events-auto w-9 h-9 rounded-sm bg-black/55 border border-white/25 flex items-center justify-center text-white/90 hover:bg-white/15" title="Pause (ESC)"><Pause size={17} /></button>
            <button type="button" data-ui-btn="true" onClick={toggleFullscreen} className="pointer-events-auto w-9 h-9 rounded-sm bg-black/55 border border-white/25 flex items-center justify-center text-white/90 hover:bg-white/15" title="Toggle Fullscreen">{isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}</button>
            <button type="button" data-ui-btn="true" onClick={toggleLandscape} className="pointer-events-auto w-9 h-9 rounded-sm bg-black/55 border border-white/25 flex items-center justify-center text-white/90 hover:bg-white/15" title="Landscape Mode"><Smartphone size={17} /></button>
            <div className="bg-black/45 border border-white/10 rounded-sm px-2.5 py-1.5 backdrop-blur-sm">
              <div className="flex items-baseline gap-2">
                <span className="text-[10px] font-tech tracking-[0.18em] text-amber-300/90">SCORE</span>
                <span className="font-mono-num text-2xl font-extrabold text-white">{hud.score.toLocaleString()}</span>
              </div>
              <div className="flex items-center gap-2.5 mt-0.5 text-[10px] font-mono-num text-zinc-200/85">
                <span className="flex items-center gap-1"><Skull size={10} className="text-red-400" />{hud.kills}</span>
                <span className="text-amber-300/90">HS {hud.headshots}</span>
                {settings.showFps && <span className="text-emerald-300">{hud.fps} FPS</span>}
              </div>
            </div>
          </div>

          {/* Top-Center Compass + Objective/Mode panel */}
          <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center" style={{ top: 6 }}>
            {!hud.isTouch && <canvas ref={(node) => { compassRef.current = node; engineRef.current?.setCompassCanvas(node); }} width={420} height={44} className="w-[340px] sm:w-[420px] h-[44px]" />}
            <div className="mt-1 rounded-sm bg-black/50 border border-white/10 backdrop-blur-sm px-3 py-1 flex flex-col items-center min-w-[240px]">
              <div className="flex items-center gap-2 text-xs font-display font-bold tracking-[0.14em] text-white">
                <span className="text-amber-400">{hud.objective.label}</span>
                <span className="text-zinc-500">|</span>
                <span>{MAPS[hud.map].name}</span>
              </div>
              <div className="w-full h-1 bg-white/15 rounded-full mt-1 overflow-hidden">
                <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${Math.min(100, (hud.objective.progress / Math.max(1, hud.objective.max)) * 100)}%` }} />
              </div>
              <div className="text-[10px] font-mono-num text-zinc-300 mt-0.5 tracking-wider">
                {hud.objective.progress.toFixed(0)}/{hud.objective.max}
                {hud.mode === 'team_deathmatch' && ` • ALLIES ${hud.objective.friendlyScore} : ${hud.objective.enemyScore} HOSTILES`}
                {hud.mode === 'domination' && hud.objective.zones && ` • ${hud.objective.zones.map((z) => `${z.id}:${z.owner[0].toUpperCase()}`).join(' ')}`}
                {hud.objective.status && ` • ${hud.objective.status}`}
              </div>
            </div>
          </div>

          {/* Radar & Kill Feed */}
          <div className="absolute right-4 top-3 flex flex-col items-end">
            <canvas ref={(node) => { radarRef.current = node; engineRef.current?.setRadarCanvas(node); }} width={hud.isTouch ? 140 : 200} height={hud.isTouch ? 140 : 200} className={hud.isTouch ? 'w-[92px] h-[92px] rounded-full' : 'w-[148px] h-[148px] rounded-full'} />
            {!hud.isTouch && <div className="mt-1 text-[10px] font-tech tracking-widest text-zinc-300/80 bg-black/40 px-2 py-0.5 rounded">SECTOR RADAR</div>}
            <div className="mt-2 flex flex-col items-end gap-1 w-60">
              {hud.killFeed.map((k) => (
                <div key={k.id} className="px-2 py-0.5 rounded-sm bg-black/55 border border-white/10 flex items-center gap-1.5 text-[11px] font-display tracking-wider">
                  <span className={k.playerInvolved ? 'text-white font-bold' : 'text-sky-300 font-bold'}>{k.killer}</span>
                  <span className="px-1 bg-amber-500/20 text-amber-300 text-[9px] font-mono-num">{k.weapon}</span>
                  {k.headshot ? <Crosshair size={12} className="text-amber-400" /> : <ChevronRight size={12} className="text-zinc-400" />}
                  <span className="text-red-300 font-bold">{k.victim}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Vitals */}
          {!hud.isTouch ? (
            <div className="absolute left-5 bottom-5 w-64">
              <div className="mb-1.5 flex items-center gap-2">
                <Shield size={15} className="text-sky-400" />
                <div className="flex-1 flex gap-1 h-2">
                  {Array.from({ length: Math.max(1, Math.round(hud.maxArmor / 25)) }).map((_, i) => {
                    const pct = Math.max(0, Math.min(1, (hud.armor - i * 25) / 25));
                    return <div key={i} className="flex-1 bg-black/50 border border-sky-400/25 overflow-hidden skew-x-[-14deg]"><div className="h-full bg-gradient-to-r from-sky-500 to-sky-300" style={{ width: `${pct * 100}%` }} /></div>;
                  })}
                </div>
                <span className="text-xs font-mono-num text-sky-300 w-7 text-right">{hud.armor}</span>
              </div>
              <div className={`clip-slant px-4 py-3 border backdrop-blur-sm ${hud.health < 35 ? 'bg-red-950/60 border-red-500/60' : 'bg-black/55 border-white/15'}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-tech tracking-widest text-zinc-300">VITALS</span>
                  <span className="font-mono-num text-2xl font-extrabold text-white leading-none flex items-center gap-1"><span className={`text-base ${hud.health < 35 ? 'text-red-400' : 'text-emerald-400'}`}>+</span> {hud.health}</span>
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden"><div className={`h-full ${hud.health < 35 ? 'bg-red-500' : 'bg-emerald-400'}`} style={{ width: `${(hud.health / hud.maxHealth) * 100}%` }} /></div>
                <div className="mt-2 flex items-center justify-between text-[10px] font-tech tracking-wider text-zinc-400">
                  <span>{hud.isCrouching ? 'CROUCHING' : hud.isSprinting ? 'SPRINTING' : 'COMBAT READY'} • {PERKS.find((p) => p.id === settings.equippedPerk)?.name}</span>
                  <span>{hud.laserOn ? 'LASER ON' : ''}</span>
                </div>
              </div>
              {hud.streakReady && (
                <button type="button" data-ui-btn="true" onClick={(e) => { e.stopPropagation(); engineRef.current?.triggerAirstrike(); }} className="pointer-events-auto mt-2 w-full clip-slant bg-amber-500 text-black font-display font-bold tracking-widest py-2 px-3 flex items-center justify-between pulse-slow shadow-[0_0_30px_rgba(245,166,35,0.5)]">
                  <span className="flex items-center gap-2 text-sm"><Plane size={18} /> PRECISION AIRSTRIKE</span><span className="text-xs bg-black/20 px-1.5 rounded">[X]</span>
                </button>
              )}
            </div>
          ) : (
            <div className="absolute left-3 top-14 w-40 drop-shadow">
              <div className="flex gap-1 h-2 mb-1">{Array.from({ length: Math.max(1, Math.round(hud.maxArmor / 25)) }).map((_, i) => <div key={i} className="flex-1 bg-black/60 rounded-xs overflow-hidden"><div className="h-full bg-sky-400" style={{ width: `${Math.max(0, Math.min(1, (hud.armor - i * 25) / 25)) * 100}%` }} /></div>)}</div>
              <div className="h-2.5 bg-black/60 rounded-xs overflow-hidden border border-white/20"><div className={`h-full ${hud.health < 35 ? 'bg-red-500' : 'bg-emerald-400'}`} style={{ width: `${(hud.health / hud.maxHealth) * 100}%` }} /></div>
            </div>
          )}

          {/* Desktop Weapon + Gadget Loadout */}
          {!hud.isTouch && (
            <div className="absolute right-5 bottom-4 w-[300px]">
              <div className="clip-slant bg-black/55 border border-white/15 backdrop-blur-sm px-4 py-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-tech tracking-[0.2em] text-amber-300/90">{WEAPONS[hud.weaponIndex].category}</div>
                    <div className="font-display text-xl font-bold tracking-wider text-white leading-tight">{WEAPONS[hud.weaponIndex].name}</div>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-mono-num font-bold bg-white/10 text-white rounded-xs border border-white/15">{WEAPONS[hud.weaponIndex].fireMode}</span>
                </div>
                <div className="mt-1 flex items-end justify-between">
                  <div className="font-mono-num leading-none">
                    <span className={`text-4xl font-extrabold ${hud.weaponMag[hud.weaponIndex] <= 5 ? 'text-red-400' : 'text-white'}`}>{hud.weaponMag[hud.weaponIndex]}</span>
                    <span className="text-lg text-zinc-400 ml-1.5">/ {hud.weaponReserve[hud.weaponIndex]}</span>
                  </div>
                  <span className="text-[10px] font-tech text-zinc-400">[1-8] SWITCH</span>
                </div>
                {hud.reloading && <div className="mt-2"><div className="flex justify-between text-[10px] font-tech tracking-widest text-amber-300 mb-0.5"><span>RELOADING</span><span>{Math.round(hud.reloadProgress * 100)}%</span></div><div className="h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-amber-400" style={{ width: `${hud.reloadProgress * 100}%` }} /></div></div>}
              </div>
              {/* 8 weapon slots */}
              <div className="mt-1.5 grid grid-cols-4 gap-1 pointer-events-auto">
                {WEAPONS.map((w, idx) => (
                  <button key={w.id} type="button" data-ui-btn="true" onClick={(e) => { e.stopPropagation(); engineRef.current?.switchWeapon(idx); }} className={`py-1 rounded-xs border text-center backdrop-blur-sm transition-colors ${hud.weaponIndex === idx ? 'bg-amber-500/85 text-black border-amber-300 font-bold' : 'bg-black/50 text-zinc-200 border-white/15 hover:bg-black/70'}`}>
                    <div className="text-[8px] font-mono-num opacity-75">{idx + 1}</div>
                    <div className="text-[11px] font-display font-bold tracking-wide">{w.shortName}</div>
                  </button>
                ))}
              </div>
              {/* Gadget bar */}
              <div className="mt-1.5 grid grid-cols-4 gap-1 pointer-events-auto">
                {GADGETS.filter((g) => g.id !== 'airstrike').map((g) => {
                  const count = hud.gadgetCounts[g.id] || 0;
                  return (
                    <button key={g.id} type="button" data-ui-btn="true" disabled={count <= 0} onClick={(e) => { e.stopPropagation(); engineRef.current?.useGadget(g.id); }} title={`${g.name} [${g.key}] — ${g.description}`} className={`py-1.5 px-1.5 rounded-xs border flex items-center justify-between text-[10px] font-mono-num ${count <= 0 ? 'opacity-35 bg-black/30 border-white/10' : 'bg-black/60 border-white/20 hover:border-amber-400/60 hover:bg-amber-500/15'}`}>
                      <span className="flex items-center gap-1 text-zinc-200"><IconForGadget id={g.id} size={13} /><span className="text-[9px] font-tech">{g.key}</span></span>
                      <span className="font-bold text-amber-300">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Dynamic Crosshair / Hitmarker / Damage Indicators */}
          {!hud.scopeActive && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              {hud.isADS && WEAPONS[hud.weaponIndex].id !== 'm870' ? <div className="w-1 h-1 rounded-full bg-white/70" /> : (
                <>
                  {[{ x: 0, y: -hud.crosshairSpread - 10, w: 2, h: 10 }, { x: 0, y: hud.crosshairSpread, w: 2, h: 10 }, { x: -hud.crosshairSpread - 10, y: 0, w: 10, h: 2 }, { x: hud.crosshairSpread, y: 0, w: 10, h: 2 }].map((l, idx) => (
                    <div key={idx} className="absolute bg-white shadow-[0_0_3px_rgba(0,0,0,0.9)] rounded-full" style={{ width: l.w, height: l.h, left: l.x - l.w / 2, top: l.y - l.h / 2 }} />
                  ))}
                  <div className="absolute w-1 h-1 rounded-full bg-white -left-0.5 -top-0.5" />
                </>
              )}
              {hud.hitmarkerTime >= 0 && hud.hitmarkerTime < 0.22 && (
                <svg width="42" height="42" viewBox="0 0 42 42" className="absolute -left-[21px] -top-[21px] overflow-visible" style={{ opacity: 1 - hud.hitmarkerTime / 0.22 }}>
                  {['M 8 8 L 15 15', 'M 34 8 L 27 15', 'M 8 34 L 15 27', 'M 34 34 L 27 27'].map((d, i) => (
                    <path key={i} d={d} stroke={hud.hitmarkerType === 'kill' ? '#ef4444' : hud.hitmarkerType === 'head' ? '#fbbf24' : '#fff'} strokeWidth={hud.hitmarkerType === 'body' ? 2.6 : 3.6} strokeLinecap="round" />
                  ))}
                </svg>
              )}
            </div>
          )}
          <div className="absolute left-1/2 top-1/2 w-0 h-0">
            {hud.hurtDir.map((d) => (
              <div key={d.id} className="absolute" style={{ transform: `rotate(${d.angle}rad)` }}>
                <div style={{ position: 'absolute', left: -45, top: -145, width: 90, height: 26, background: 'radial-gradient(ellipse at 50% 100%, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0) 75%)', borderRadius: '50%' }} />
              </div>
            ))}
          </div>

          {/* Sniper Scope Overlay */}
          {hud.scopeActive && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="relative rounded-full" style={{ width: 'min(88vmin, 88vw)', height: 'min(88vmin, 88vw)', background: 'radial-gradient(circle at 50% 50%, rgba(30,48,38,0.06) 0%, rgba(15,26,20,0.22) 78%, rgba(0,0,0,0.85) 100%)', boxShadow: '0 0 0 120vmax #000000, inset 0 0 90px 35px rgba(0,0,0,0.95)' }}>
                <svg viewBox="-200 -200 400 400" className="absolute inset-0 w-full h-full">
                  <line x1="-195" y1="0" x2="195" y2="0" stroke="#0a0d0a" strokeWidth="1.8" />
                  <line x1="0" y1="-195" x2="0" y2="195" stroke="#0a0d0a" strokeWidth="1.8" />
                  <path d="M -195 -3 L -70 0 L -195 3 Z" fill="#050705" /><path d="M 195 -3 L 70 0 L 195 3 Z" fill="#050705" />
                  <path d="M -3 195 L 0 70 L 3 195 Z" fill="#050705" />
                  {[-90, -65, -40, 40, 65, 90].map((p) => <circle key={`mx${p}`} cx={p} cy={0} r={2} fill="#111" />)}
                  {[40, 65, 90, 115].map((p) => <circle key={`my${p}`} cx={0} cy={p} r={2.2} fill="#111" />)}
                  <path d="M -6 4 L 0 -4 L 6 4" stroke="#ff2e1a" strokeWidth="2.2" fill="none" />
                  <circle cx="0" cy="0" r="1.4" fill="#ff2e1a" />
                  <text x="-92" y="130" fill="rgba(20,30,20,0.75)" fontSize="12" fontFamily="monospace">{WEAPONS[hud.weaponIndex].id === 'mk14' ? '8X42' : '6X42'}</text>
                </svg>
              </div>
            </div>
          )}

          {/* Medals, Banners, Pickups */}
          <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5" style={{ top: '26%' }}>
            {hud.medals.map((m) => (
              <div key={m.id} className={`medal-anim px-5 py-1.5 rounded-xs border backdrop-blur-sm flex items-center gap-3 shadow-xl ${m.kind === 'headshot' ? 'bg-amber-500/20 border-amber-400/80 text-amber-200' : m.kind === 'streak' ? 'bg-orange-600/25 border-orange-400/80 text-orange-200' : 'bg-black/50 border-white/25 text-white'}`}>
                {m.kind === 'headshot' ? <Crosshair size={18} className="text-amber-300" /> : m.kind === 'streak' ? <Flame size={18} className="text-orange-400" /> : <Award size={17} className="text-amber-300" />}
                <span className="font-display text-lg font-bold tracking-[0.18em]">{m.title}</span>
                <span className="font-mono-num text-base font-extrabold text-amber-300">+{m.points}</span>
              </div>
            ))}
          </div>
          {hud.banner && phase === 'playing' && (
            <div key={hud.banner.id} className="banner-anim absolute left-1/2 -translate-x-1/2 w-full max-w-3xl text-center px-4" style={{ top: hud.isTouch ? '36%' : '19%' }}>
              <div className="mx-auto h-[1px] w-64 bg-gradient-to-r from-transparent via-amber-400/80 to-transparent mb-3" />
              <div className={`font-display font-extrabold tracking-[0.18em] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)] ${hud.isTouch ? 'text-xl sm:text-3xl' : 'text-3xl sm:text-5xl'}`}>{hud.banner.title}</div>
              <div className="mt-1.5 text-xs sm:text-base font-tech tracking-[0.14em] text-amber-200/95 drop-shadow">{hud.banner.sub}</div>
              <div className="mx-auto mt-3 h-[1px] w-64 bg-gradient-to-r from-transparent via-amber-400/80 to-transparent" />
            </div>
          )}
          <div className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 ${hud.isTouch ? 'bottom-16' : 'bottom-28'}`}>
            {hud.pickups.map((p) => <div key={p.id} className="px-3 py-1 rounded-xs bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-tech font-bold tracking-widest">{p.text}</div>)}
          </div>
          {phase === 'playing' && !hud.isTouch && !hud.pointerLocked && (
            <div className="absolute left-1/2 -translate-x-1/2 top-[62%] px-4 py-2 rounded bg-black/65 border border-amber-400/40 text-center">
              <div className="text-xs font-display font-bold tracking-widest text-amber-200">CLICK SCREEN TO LOCK MOUSE AIM</div>
              <div className="text-[10px] text-zinc-300 mt-0.5">Or hold Left Mouse to drag-aim • Arrow keys also turn</div>
            </div>
          )}
          {phase === 'playing' && showHints && !hud.isTouch && (
            <div className="absolute left-1/2 -translate-x-1/2 bottom-2 px-3 py-1 rounded bg-black/45 border border-white/10 text-[10px] font-tech tracking-wider text-zinc-200/90 text-center w-[420px] leading-relaxed">
              {'WASD Move • LMB Fire • RMB ADS • 1-8 Weapons • R Reload • T Laser'}
              <br />
              {'G Frag • H Semtex • J Flash • K Smoke • L Claymore • B Stim • U UAV • F Melee • X Airstrike'}
            </div>
          )}
          {showRotateBanner && (
            <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-center gap-2 bg-amber-500/90 text-black text-[11px] font-display font-bold tracking-widest py-1.5 px-3 safe-pad" style={{ paddingTop: 'max(0.375rem, env(safe-area-inset-top))' }}>
              <RotateCw size={14} /> ROTATE TO LANDSCAPE FOR BEST EXPERIENCE
              <button type="button" data-ui-btn="true" onClick={() => setPortraitDismissed(true)} className="ml-2 underline decoration-2 underline-offset-2">DISMISS</button>
            </div>
          )}
        </div>
      )}

      {/* Touch Controls */}
      {phase === 'playing' && hud?.isTouch && engineRef.current && (
        <TouchControls engine={engineRef.current} hud={hud} isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen} onToggleLandscape={toggleLandscape} />
      )}

      {/* ======================= MAIN MENU ======================= */}
      {phase === 'menu' && (
        <div className="absolute inset-0 z-40 overflow-y-auto custom-scroll">
          <div className="fixed inset-0 pointer-events-none bg-gradient-to-r from-black/92 via-black/65 to-black/10" />
          <div className="fixed inset-0 pointer-events-none bg-gradient-to-t from-black/85 via-transparent to-black/45" />

          <div className="relative min-h-full w-full px-4 sm:px-8 py-4 menu-safe flex flex-col justify-between max-w-[1850px] mx-auto">
            {/* Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[10px] sm:text-xs font-tech tracking-[0.22em] text-zinc-300">
                <span className="w-2 h-2 rounded-full bg-red-500 pulse-slow" />
                LIVE COMBAT ZONE // {mapInfo.code}
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" data-ui-btn="true" onClick={toggleFullscreen} className="px-2.5 py-1.5 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5">{isFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}</button>
                <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('modes'); }} className="px-2.5 py-1.5 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5"><Swords size={14} /> <span className="hidden sm:inline">{modeInfo.name}</span></button>
                <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('operator'); }} className="px-2.5 py-1.5 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5"><User size={14} /> <span className="hidden sm:inline">OPERATOR</span></button>
                <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('controls'); }} className="px-2.5 py-1.5 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-display font-bold tracking-widest text-white flex items-center gap-1.5"><Keyboard size={14} /> <span className="hidden sm:inline">CONTROLS</span></button>
                <button type="button" data-ui-btn="true" onClick={toggleMute} className="w-9 h-9 rounded-sm bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white">{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
              </div>
            </div>

            {/* Center grid */}
            <div className="my-4 grid grid-cols-1 xl:grid-cols-12 gap-5 items-center menu-center-grid">
              <div className="xl:col-span-5 max-w-xl">
                <div className="font-tech text-[11px] tracking-[0.4em] text-amber-400 mb-1">CALL SIGN // TASK FORCE BLACKSITE</div>
                <h1 className="font-display text-6xl sm:text-8xl font-extrabold tracking-[0.05em] text-white leading-none drop-shadow-[0_10px_40px_rgba(0,0,0,0.9)] menu-title">BLACKSITE</h1>
                <div className="mt-1 flex items-center gap-3">
                  <div className="h-1 w-12 bg-amber-500" />
                  <span className="font-tech text-sm sm:text-base tracking-[0.34em] text-amber-200 font-semibold">OPERATION IRON DUSK</span>
                </div>
                <p className="mt-3 text-sm text-zinc-300 leading-snug max-w-lg menu-desc">
                  3 vast combat zones. 4 tactical game modes. 8 high-detail weapons. 8 operator gadgets. Build your loadout, customize your operator, and dominate.
                </p>

                <div className="mt-4 flex flex-wrap gap-2.5">
                  <div className="px-3.5 py-2 rounded-sm bg-black/60 border border-amber-400/25 flex items-center gap-2.5">
                    <Trophy size={17} className="text-amber-400" />
                    <div><div className="text-[9px] font-tech tracking-widest text-zinc-400">HIGH SCORE</div><div className="font-mono-num text-lg font-extrabold text-white leading-tight">{highScore.toLocaleString()}</div></div>
                  </div>
                  <div className="px-3.5 py-2 rounded-sm bg-black/60 border border-white/15 flex items-center gap-2.5">
                    <Flame size={17} className="text-orange-400" />
                    <div><div className="text-[9px] font-tech tracking-widest text-zinc-400">BEST LEVEL</div><div className="font-mono-num text-lg font-extrabold text-white leading-tight">{bestLevel}</div></div>
                  </div>
                  <div className="px-3.5 py-2 rounded-sm bg-black/60 border border-white/15 flex items-center gap-2.5">
                    <Activity size={17} className="text-emerald-400" />
                    <div><div className="text-[9px] font-tech tracking-widest text-zinc-400">QUALITY</div><div className="font-mono-num text-lg font-extrabold text-white leading-tight">{settings.quality.toUpperCase()}</div></div>
                  </div>
                </div>

                {/* Map & Mode quick selectors */}
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('maps'); }} className="text-left rounded-sm bg-black/55 hover:bg-white/10 border border-white/15 p-2.5 transition-all">
                    <div className="flex items-center justify-between text-[9px] font-tech tracking-widest text-zinc-400"><span>DEPLOYMENT ZONE</span><MapIcon size={13} className="text-amber-300" /></div>
                    <div className="font-display text-lg font-bold tracking-wider text-white leading-tight mt-0.5">{mapInfo.name}</div>
                    <div className="text-[11px] text-amber-300/85 font-tech">{mapInfo.code}</div>
                  </button>
                  <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('modes'); }} className="text-left rounded-sm bg-black/55 hover:bg-white/10 border border-white/15 p-2.5 transition-all">
                    <div className="flex items-center justify-between text-[9px] font-tech tracking-widest text-zinc-400"><span>GAME MODE</span><Swords size={13} className="text-amber-300" /></div>
                    <div className="font-display text-lg font-bold tracking-wider text-white leading-tight mt-0.5">{modeInfo.name}</div>
                    <div className="text-[11px] text-amber-300/85 font-tech truncate">{modeInfo.subtitle}</div>
                  </button>
                </div>

                {/* Difficulty */}
                <div className="mt-3">
                  <div className="text-[10px] font-tech tracking-[0.25em] text-zinc-400 mb-1.5">DIFFICULTY</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((id) => (
                      <button key={id} type="button" data-ui-btn="true" onClick={() => { setDifficulty(id); sound.uiClick(); }} className={`py-2 rounded-xs border font-display font-bold tracking-widest text-sm transition-all ${difficulty === id ? 'bg-amber-500 text-black border-amber-300 shadow-[0_0_20px_rgba(245,166,35,0.35)]' : 'bg-black/55 text-zinc-200 border-white/15 hover:border-white/40'}`}>{DIFFICULTIES[id].name}</button>
                    ))}
                  </div>
                  <div className="mt-1 text-[11px] font-tech text-zinc-300 flex justify-between"><span className="text-amber-200/90">{DIFFICULTIES[difficulty].tagline}</span><span className="font-mono-num text-amber-300">SCORE {DIFFICULTIES[difficulty].scoreMult}x</span></div>
                </div>

                {/* Deploy & Actions */}
                <div className="mt-5 space-y-2 max-w-md">
                  <button type="button" data-ui-btn="true" onClick={() => deploy()} className="btn-mil clip-slant w-full bg-amber-500 hover:bg-amber-400 text-black font-display text-2xl font-extrabold py-3 px-6 flex items-center justify-between shadow-[0_0_40px_rgba(245,166,35,0.35)]">
                    <span className="flex items-center gap-3"><Play size={24} fill="currentColor" /> DEPLOY TO SECTOR</span><ChevronRight size={26} />
                  </button>
                  <div className="grid grid-cols-3 gap-2">
                    <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('loadout'); }} className="btn-mil clip-slant bg-white/10 hover:bg-white/20 border border-white/20 text-white font-display font-bold py-2 px-3 flex items-center justify-between text-xs"><span>ARSENAL</span><span className="text-amber-300 font-mono-num">{WEAPONS.find((w) => w.id === loadoutWeapon)?.shortName}</span></button>
                    <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('operator'); }} className="btn-mil clip-slant bg-white/10 hover:bg-white/20 border border-white/20 text-white font-display font-bold py-2 px-3 flex items-center justify-center gap-1.5 text-xs"><Palette size={14} /> OPERATOR</button>
                    <button type="button" data-ui-btn="true" onClick={() => { sound.uiClick(); setModal('settings'); }} className="btn-mil clip-slant bg-white/10 hover:bg-white/20 border border-white/20 text-white font-display font-bold py-2 px-3 flex items-center justify-center gap-1.5 text-xs"><SettingsIcon size={14} /> SETTINGS</button>
                  </div>
                  <button type="button" data-ui-btn="true" onClick={() => { const o: GameSettings['touchMode'][] = ['auto', 'on', 'off']; updateSetting('touchMode', o[(o.indexOf(settings.touchMode) + 1) % 3]); sound.uiClick(); }} className="px-3 py-1 rounded-xs bg-black/50 hover:bg-black/70 border border-white/15 text-xs font-tech tracking-wider text-zinc-200 flex items-center gap-2">
                    <Smartphone size={13} className="text-amber-300" /> TOUCH CONTROLS: <span className="text-amber-300 font-bold">{settings.touchMode.toUpperCase()}</span>
                    <span className="mx-1 text-zinc-600">|</span>
                    <button type="button" data-ui-btn="true" onClick={toggleLandscape} className="flex items-center gap-1"><Compass size={13} className="text-sky-300" /> LANDSCAPE: <span className="text-sky-300 font-bold">{settings.landscapeLock ? 'LOCKED' : 'AUTO'}</span></button>
                  </button>
                </div>
              </div>

              {/* Right column: Inline Loadout */}
              <div className="xl:col-span-7 hidden xl:block">
                <div className="rounded-sm bg-black/45 border border-white/12 backdrop-blur-md p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div><div className="text-[10px] font-tech tracking-[0.3em] text-amber-300">ARMORY // CHOOSE STARTING PRIMARY</div><h3 className="font-display text-2xl font-bold tracking-wider text-white">MISSION LOADOUT</h3></div>
                    <button type="button" data-ui-btn="true" onClick={() => setModal('operator')} className="px-3 py-1.5 rounded-xs bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-display font-bold tracking-wider hover:bg-amber-500/25">CUSTOMIZE OPERATOR →</button>
                  </div>
                  <LoadoutCards />
                  <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-300 border-t border-white/10 pt-2.5">
                    <span className="flex items-center gap-2"><Shield size={13} className="text-sky-400" /> All 8 weapons & 8 gadgets available in-field — switch with <b>1–8</b> / <b>G–U</b>.</span>
                    <span className="text-amber-300 font-tech font-bold">PERK: {PERKS.find((p) => p.id === settings.equippedPerk)?.name}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-tech tracking-wider text-zinc-400 border-t border-white/10 pt-2.5 menu-footer">
              <span>THREE.JS PBR HD ENGINE • 2K MATERIALS • DYNAMIC SHADOWS • PROCEDURAL SPATIAL AUDIO</span>
              <span>{hud?.isTouch ? 'TOUCH / LANDSCAPE MODE READY' : 'MOUSE + KEYBOARD READY • PRESS ENTER TO DEPLOY'}</span>
            </div>
          </div>
          {showRotatePrompt && (
            <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/95 text-center px-8">
              <div className="rotate-hint-anim text-amber-400 mb-6"><RotateCw size={64} /></div>
              <div className="font-display text-2xl font-bold tracking-widest text-white">ROTATE YOUR DEVICE</div>
              <div className="mt-2 text-sm text-zinc-300 max-w-xs">BLACKSITE is built for landscape. Turn your phone sideways to deploy.</div>
              <button type="button" data-ui-btn="true" onClick={() => setPortraitDismissed(true)} className="mt-6 px-5 py-2 rounded-sm bg-white/10 hover:bg-white/20 border border-white/20 text-white font-display font-bold tracking-widest text-sm">CONTINUE IN PORTRAIT</button>
            </div>
          )}
        </div>
      )}

      {/* ======================= INTERMISSION UPGRADE SHOP ======================= */}
      {phase === 'intermission' && hud && (
        <div className="fixed inset-0 z-40 bg-black/78 backdrop-blur-md overflow-y-auto custom-scroll">
          <div className="min-h-full flex flex-col items-center justify-center px-4 py-5 max-w-5xl mx-auto">
            <div className="text-xs font-tech tracking-[0.35em] text-emerald-400 mb-1">{hud.matchWon ? `${modeInfo.winText} • OPERATION SUCCESSFUL` : 'SECTOR SECURED • RESUPPLY COMPLETE'}</div>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-[0.12em] text-white text-center">{hud.matchWon ? 'MISSION VICTORY' : `LEVEL ${String(hud.level).padStart(2, '0')} COMPLETE`}</h2>
            <div className="mt-3 flex flex-wrap justify-center gap-3">
              <div className="px-4 py-2 rounded-sm bg-white/5 border border-white/15 text-center"><div className="text-[10px] font-tech tracking-widest text-zinc-400">SCORE EARNED</div><div className="font-mono-num text-xl font-extrabold text-white">+{hud.levelStats.scoreEarned}</div></div>
              <div className="px-4 py-2 rounded-sm bg-white/5 border border-white/15 text-center"><div className="text-[10px] font-tech tracking-widest text-zinc-400">KILLS / HEADSHOTS</div><div className="font-mono-num text-xl font-extrabold text-white">{hud.levelStats.kills} <span className="text-zinc-500">/</span> {hud.levelStats.headshots}</div></div>
              <div className="px-4 py-2 rounded-sm bg-amber-500/15 border border-amber-400/50 text-center"><div className="text-[10px] font-tech tracking-widest text-amber-200">AVAILABLE CREDITS</div><div className="font-mono-num text-xl font-extrabold text-amber-300">{hud.credits.toLocaleString()} CR</div></div>
            </div>
            <div className="mt-4 w-full flex items-center justify-between"><h3 className="font-display text-xl font-bold tracking-widest text-white">FIELD UPGRADES</h3><span className="text-xs font-tech text-zinc-400">Health, Armor, Ammo & Gadgets refilled FREE</span></div>
            <div className="mt-3 w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {UPGRADES.map((u) => {
                const rank = engineRef.current?.getUpgradeRanks()[u.id] || 0;
                const cost = engineRef.current?.getUpgradeCost(u.id) || u.baseCost;
                const maxed = rank >= u.maxRank;
                const can = hud.credits >= cost && !maxed;
                return (
                  <div key={u.id} className={`rounded-sm border p-3 flex flex-col justify-between ${maxed ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-black/60 border-white/15'}`}>
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="w-10 h-10 rounded-sm bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300"><IconForUpgrade name={u.icon} size={21} /></div>
                        <div className="flex gap-1">{Array.from({ length: u.maxRank }).map((_, i) => <div key={i} className={`w-2 h-2 rounded-xs ${i < rank ? 'bg-amber-400' : 'bg-white/15'}`} />)}</div>
                      </div>
                      <div className="mt-2.5 font-display text-lg font-bold tracking-wide text-white">{u.name}</div>
                      <p className="mt-0.5 text-[11px] text-zinc-300/85 leading-snug">{u.description}</p>
                    </div>
                    <button type="button" data-ui-btn="true" disabled={!can} onClick={() => engineRef.current?.buyUpgrade(u.id)} className={`mt-3 w-full py-1.5 rounded-xs font-display font-bold tracking-widest text-sm border transition-all ${maxed ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : can ? 'bg-amber-500 hover:bg-amber-400 text-black border-amber-300' : 'bg-white/5 text-zinc-500 border-white/10 cursor-not-allowed'}`}>{maxed ? 'MAX RANK' : `UPGRADE • ${cost} CR`}</button>
                  </div>
                );
              })}
            </div>
            <button type="button" data-ui-btn="true" onClick={() => engineRef.current?.startNextLevel()} className="btn-mil clip-slant mt-5 px-10 py-3 bg-amber-500 hover:bg-amber-400 text-black font-display text-2xl font-extrabold tracking-[0.16em] flex items-center gap-4 shadow-[0_0_50px_rgba(245,166,35,0.4)]"><Play size={22} fill="currentColor" /> DEPLOY TO LEVEL {hud.level + 1} <ChevronRight size={22} /></button>
          </div>
        </div>
      )}

      {/* ======================= PAUSE MENU ======================= */}
      {phase === 'paused' && modal === 'none' && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="w-full max-w-md bg-zinc-950/90 border border-white/15 rounded-sm p-6 shadow-2xl">
            <div className="text-xs font-tech tracking-[0.3em] text-amber-400 mb-1">{mapInfo.name} // {modeInfo.name}</div>
            <h2 className="font-display text-5xl font-extrabold tracking-widest text-white">PAUSED</h2>
            <div className="mt-2 text-xs font-mono-num text-zinc-400">LEVEL {hud?.level} • SCORE {hud?.score.toLocaleString()} • KILLS {hud?.kills}</div>
            <div className="mt-5 space-y-2">
              <button type="button" data-ui-btn="true" onClick={() => engineRef.current?.resume()} className="btn-mil w-full bg-amber-500 hover:bg-amber-400 text-black font-display text-xl font-extrabold py-3 tracking-widest flex items-center justify-center gap-2"><Play size={20} fill="currentColor" /> RESUME MISSION</button>
              <div className="grid grid-cols-2 gap-2">
                {([['settings', 'SETTINGS', SettingsIcon], ['operator', 'OPERATOR', User], ['loadout', 'ARSENAL', Crosshair], ['maps', 'CHANGE MAP', MapIcon]] as const).map(([key, label, Ico]) => (
                  <button key={key} type="button" data-ui-btn="true" onClick={() => { setModal(key); sound.uiClick(); }} className="btn-mil bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2 tracking-widest flex items-center justify-center gap-1.5 border border-white/15 text-sm"><Ico size={15} /> {label}</button>
                ))}
              </div>
              <button type="button" data-ui-btn="true" onClick={() => { setModal('controls'); sound.uiClick(); }} className="btn-mil w-full bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-white/15"><Gamepad2 size={17} /> CONTROLS & GADGETS</button>
              <button type="button" data-ui-btn="true" onClick={() => engineRef.current?.restartCurrentMission()} className="btn-mil w-full bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-white/15"><RotateCcw size={17} /> RESTART MISSION</button>
              <button type="button" data-ui-btn="true" onClick={() => engineRef.current?.quitToMenu()} className="btn-mil w-full bg-red-950/50 hover:bg-red-900/50 text-red-200 font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-red-500/30"><Home size={17} /> QUIT TO MAIN MENU</button>
            </div>
          </div>
          {showRotatePrompt && (
            <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/95 text-center px-8">
              <div className="rotate-hint-anim text-amber-400 mb-6"><RotateCw size={64} /></div>
              <div className="font-display text-2xl font-bold tracking-widest text-white">ROTATE YOUR DEVICE</div>
              <div className="mt-2 text-sm text-zinc-300 max-w-xs">BLACKSITE is built for landscape. Turn your phone sideways to continue.</div>
              <button type="button" data-ui-btn="true" onClick={() => setPortraitDismissed(true)} className="mt-6 px-5 py-2 rounded-sm bg-white/10 hover:bg-white/20 border border-white/20 text-white font-display font-bold tracking-widest text-sm">CONTINUE IN PORTRAIT</button>
            </div>
          )}
        </div>
      )}

      {/* ======================= GAME OVER ======================= */}
      {phase === 'gameover' && hud && (
        <div className="fixed inset-0 z-40 overflow-y-auto custom-scroll">
          <img src={menuArt} alt="" className="fixed inset-0 w-full h-full object-cover opacity-20 blur-xs" />
          <div className="fixed inset-0 bg-gradient-to-b from-red-950/70 via-black/90 to-black" />
          <div className="relative min-h-full flex items-center justify-center px-4 py-8">
            <div className="w-full max-w-2xl">
              <div className="text-center">
                <div className="font-tech text-xs tracking-[0.45em] text-red-400 mb-2">MISSION FAILED // OPERATOR DOWN</div>
                <h2 className="font-display text-6xl sm:text-8xl font-extrabold tracking-[0.12em] text-white drop-shadow-[0_0_40px_rgba(239,68,68,0.45)]">K.I.A.</h2>
                <p className="text-zinc-300 font-display text-lg tracking-widest mt-1">FELL ON {hud.objective.label} — {MAPS[hud.map].name}</p>
              </div>
              <div className="mt-7 rounded-sm bg-zinc-950/85 border border-white/15 p-6 backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
                  <div><div className="text-xs font-tech tracking-widest text-zinc-400">FINAL SCORE</div><div className="font-mono-num text-5xl font-extrabold text-white">{hud.score.toLocaleString()}</div></div>
                  <div className="text-right">
                    {(hud.newRecord || hud.score >= highScore) && <div className="mb-1 inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500 text-black text-xs font-display font-bold tracking-wider rounded-xs"><Trophy size={14} /> NEW RECORD</div>}
                    <div className="text-xs font-mono-num text-zinc-400">HIGH SCORE</div><div className="font-mono-num text-2xl font-bold text-amber-300">{Math.max(highScore, hud.score).toLocaleString()}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[['LEVEL / WAVE', String(hud.level)], ['TOTAL KILLS', String(hud.kills)], ['HEADSHOTS', String(hud.headshots)], ['ACCURACY', `${hud.shotsFired ? Math.round((hud.shotsHit / hud.shotsFired) * 100) : 0}%`], ['TIME SURVIVED', fmtTime(hud.timeElapsed)], ['DIFFICULTY', difficulty.toUpperCase()]].map(([l, v]) => (
                    <div key={l} className="bg-white/5 rounded-xs p-3 border border-white/10"><div className="text-[10px] font-tech tracking-widest text-zinc-400">{l}</div><div className="font-mono-num text-2xl font-bold text-white mt-0.5">{v}</div></div>
                  ))}
                </div>
                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <button type="button" data-ui-btn="true" onClick={() => deploy(difficulty, WEAPONS[hud.weaponIndex]?.id || loadoutWeapon)} className="btn-mil flex-1 bg-amber-500 hover:bg-amber-400 text-black font-display text-xl font-extrabold py-3.5 tracking-widest flex items-center justify-center gap-2"><RotateCcw size={20} /> REDEPLOY</button>
                  <button type="button" data-ui-btn="true" onClick={() => engineRef.current?.quitToMenu()} className="btn-mil flex-1 bg-white/10 hover:bg-white/20 text-white font-display font-bold text-xl py-3.5 tracking-widest border border-white/15 flex items-center justify-center gap-2"><Home size={20} /> MAIN MENU</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODALS ======================= */}
      {modal !== 'none' && (
        <div className="fixed inset-0 z-50 bg-black/82 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto custom-scroll">
          <div className="w-full max-w-5xl bg-zinc-950 border border-white/20 rounded-sm p-5 my-auto max-h-[94vh] overflow-y-auto custom-scroll">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="text-[10px] font-tech tracking-widest text-amber-400">BLACKSITE COMMAND</div>
                <h3 className="font-display text-3xl font-extrabold tracking-widest text-white">
                  {modal === 'settings' ? 'SETTINGS' : modal === 'controls' ? 'FIELD MANUAL' : modal === 'loadout' ? 'ARSENAL // 8 WEAPONS' : modal === 'operator' ? 'OPERATOR CUSTOMIZATION' : modal === 'maps' ? 'SELECT DEPLOYMENT ZONE' : 'SELECT GAME MODE'}
                </h3>
              </div>
              <button type="button" data-ui-btn="true" onClick={() => { setModal('none'); sound.uiClick(); }} className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-display font-bold tracking-widest rounded-xs text-sm">DONE</button>
            </div>

            {/* MAPS */}
            {modal === 'maps' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(Object.keys(MAPS) as MapId[]).map((id) => {
                  const m = MAPS[id]; const sel = settings.selectedMap === id;
                  return (
                    <button key={id} type="button" data-ui-btn="true" onClick={() => { updateSetting('selectedMap', id); engineRef.current?.setMap(id); sound.uiClick(); }} className={`text-left rounded-sm border p-4 transition-all ${sel ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_24px_rgba(245,166,35,0.2)]' : 'bg-black/60 border-white/15 hover:border-white/40'}`}>
                      <div className="text-[10px] font-tech tracking-widest" style={{ color: m.accent }}>{m.code}</div>
                      <div className="font-display text-2xl font-bold tracking-wider text-white mt-0.5">{m.name}</div>
                      <p className="text-xs text-zinc-300 mt-2 leading-relaxed">{m.description}</p>
                      <div className="mt-3 space-y-1">{m.features.map((f) => <div key={f} className="text-[11px] font-tech text-zinc-300 flex items-center gap-1.5"><Check size={12} className="text-amber-400" /> {f}</div>)}</div>
                      <div className={`mt-4 py-1.5 text-center font-display font-bold tracking-widest text-sm rounded-xs border ${sel ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-300 border-white/15'}`}>{sel ? 'SELECTED ZONE' : 'DEPLOY HERE'}</div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* GAME MODES */}
            {modal === 'modes' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(GAME_MODES) as GameModeId[]).map((id) => {
                  const m = GAME_MODES[id]; const sel = settings.selectedMode === id;
                  return (
                    <button key={id} type="button" data-ui-btn="true" onClick={() => { updateSetting('selectedMode', id); sound.uiClick(); }} className={`text-left rounded-sm border p-4 transition-all ${sel ? 'bg-amber-500/15 border-amber-400' : 'bg-black/60 border-white/15 hover:border-white/40'}`}>
                      <div className="flex items-center justify-between"><div className="font-display text-2xl font-bold tracking-wider text-white">{m.name}</div>{sel && <span className="text-[10px] font-bold bg-amber-500 text-black px-2 py-0.5 rounded-xs">ACTIVE</span>}</div>
                      <div className="text-xs font-tech text-amber-300 mt-0.5">{m.subtitle}</div>
                      <p className="text-xs text-zinc-300 mt-2 leading-relaxed">{m.description}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {/* LOADOUT */}
            {modal === 'loadout' && (
              <>
                <LoadoutCards />
                <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <p className="text-xs text-zinc-400 flex items-center gap-2"><Eye size={14} className="text-amber-300" /> All 8 weapons, 8 gadgets & 8 perks are configurable in-game.</p>
                  <button type="button" data-ui-btn="true" onClick={() => deploy()} className="px-8 py-3 bg-amber-500 hover:bg-amber-400 text-black font-display text-xl font-extrabold tracking-widest rounded-xs flex items-center gap-2"><Play size={20} fill="currentColor" /> DEPLOY NOW</button>
                </div>
              </>
            )}

            {/* OPERATOR CUSTOMIZATION */}
            {modal === 'operator' && (
              <div className="space-y-5">
                <div>
                  <div className="text-xs font-tech tracking-widest text-amber-300 mb-2 flex items-center gap-2"><Palette size={15} /> OPERATOR CAMO UNIFORM</div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {OPERATOR_SKINS.map((s) => (
                      <button key={s.id} type="button" data-ui-btn="true" onClick={() => updateSetting('operatorSkin', s.id)} className={`rounded-sm border p-2.5 text-left transition-all ${settings.operatorSkin === s.id ? 'bg-amber-500/15 border-amber-400' : 'bg-black/60 border-white/15 hover:border-white/40'}`}>
                        <div className="flex h-8 rounded-xs overflow-hidden mb-2">{s.camoColors.map((c, i) => <div key={i} className="flex-1" style={{ background: c }} />)}</div>
                        <div className="text-xs font-display font-bold tracking-wider text-white">{s.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-tech tracking-widest text-amber-300 mb-2 flex items-center gap-2"><Crosshair size={15} /> WEAPON CERAKOTE FINISH</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {WEAPON_SKINS.map((s) => (
                      <button key={s.id} type="button" data-ui-btn="true" onClick={() => updateSetting('weaponSkin', s.id)} className={`rounded-sm border p-2.5 text-left transition-all ${settings.weaponSkin === s.id ? 'bg-amber-500/15 border-amber-400' : 'bg-black/60 border-white/15 hover:border-white/40'}`}>
                        <div className="flex h-7 rounded-xs overflow-hidden mb-2 border border-white/10"><div className="flex-1" style={{ background: s.primary }} /><div className="flex-1" style={{ background: s.secondary }} /><div className="w-4" style={{ background: s.accent }} /></div>
                        <div className="text-[11px] font-display font-bold tracking-wider text-white">{s.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-tech tracking-widest text-amber-300 mb-2 flex items-center gap-2"><Zap size={15} /> EQUIP ACTIVE PERK</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {PERKS.map((p) => (
                      <button key={p.id} type="button" data-ui-btn="true" onClick={() => updateSetting('equippedPerk', p.id as PerkId)} className={`text-left rounded-sm border p-3 transition-all ${settings.equippedPerk === p.id ? 'bg-amber-500/15 border-amber-400' : 'bg-black/60 border-white/15 hover:border-white/40'}`}>
                        <div className="flex items-center justify-between"><span className="font-display text-base font-bold tracking-wider text-white">{p.name}</span>{settings.equippedPerk === p.id && <Check size={15} className="text-amber-400" />}</div>
                        <p className="text-[11px] text-zinc-300 mt-1 leading-snug">{p.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                  {GADGETS.map((g) => (
                    <div key={g.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-sm bg-black/60 border border-white/15 text-[11px] font-tech text-zinc-200">
                      <span className="text-amber-300"><IconForGadget id={g.id} size={14} /></span>
                      <b className="text-white">{g.name}</b>
                      <span className="text-zinc-400">[{g.key}]</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SETTINGS */}
            {modal === 'settings' && (
              <div className="space-y-4 max-w-2xl mx-auto">
                <SliderRow label="MOUSE SENSITIVITY" value={settings.sensitivity} min={0.2} max={2.5} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => updateSetting('sensitivity', v)} />
                <SliderRow label="TOUCH SENSITIVITY" value={settings.touchSensitivity} min={0.2} max={2.5} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => updateSetting('touchSensitivity', v)} />
                <SliderRow label="FIELD OF VIEW (FOV)" value={settings.fov} min={65} max={105} step={1} fmt={(v) => `${Math.round(v)}°`} onChange={(v) => updateSetting('fov', v)} />
                <SliderRow label="MASTER VOLUME" value={settings.volume} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateSetting('volume', v)} />
                <div>
                  <div className="text-xs font-tech tracking-widest text-zinc-300 mb-2">GRAPHICS QUALITY (ULTRA = 4K SHADOWS + 4X MSAA + HD BLOOM)</div>
                  <div className="grid grid-cols-4 gap-2">{(['low', 'medium', 'high', 'ultra'] as const).map((q) => <button key={q} type="button" data-ui-btn="true" onClick={() => updateSetting('quality', q)} className={`py-2 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.quality === q ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15 hover:bg-white/10'}`}>{q.toUpperCase()}</button>)}</div>
                </div>
                <div>
                  <div className="text-xs font-tech tracking-widest text-zinc-300 mb-2 flex items-center gap-2"><Smartphone size={14} className="text-amber-300" /> MOBILE TOUCH CONTROLS</div>
                  <div className="grid grid-cols-3 gap-2">{(['auto', 'on', 'off'] as const).map((m) => <button key={m} type="button" data-ui-btn="true" onClick={() => updateSetting('touchMode', m)} className={`py-2 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.touchMode === m ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15'}`}>{m === 'auto' ? 'AUTO' : m === 'on' ? 'ALWAYS ON' : 'OFF'}</button>)}</div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <ToggleRow label="FULLSCREEN MODE" value={isFullscreen} onChange={toggleFullscreen} />
                  <ToggleRow label="LANDSCAPE LOCK" value={settings.landscapeLock} onChange={toggleLandscape} />
                  <ToggleRow label="INVERT Y-AXIS" value={settings.invertY} onChange={(v) => updateSetting('invertY', v)} />
                  <ToggleRow label="TOUCH AIM ASSIST" value={settings.aimAssist} onChange={(v) => updateSetting('aimAssist', v)} />
                  <ToggleRow label="SHOW FPS COUNTER" value={settings.showFps} onChange={(v) => updateSetting('showFps', v)} />
                </div>
              </div>
            )}

            {/* CONTROLS */}
            {modal === 'controls' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white/5 rounded-sm p-4 border border-white/10">
                  <div className="flex items-center gap-2 font-display text-xl font-bold tracking-widest text-amber-300 mb-3"><Keyboard size={20} /> KEYBOARD & MOUSE</div>
                  <div className="space-y-1.5 text-sm text-zinc-200">
                    {[['Move', 'W A S D'], ['Aim / Look', 'Mouse (click to lock)'], ['Backup Look', 'Arrow Keys'], ['Fire', 'Left Mouse'], ['Aim Down Sights', 'Right Mouse'], ['Sprint / Jump', 'Shift / Space'], ['Crouch', 'C or Ctrl'], ['Switch Weapons', '1 – 8 / Wheel / Q'], ['Reload', 'R'],
                      ['Frag / Semtex / Flash', 'G / H / J'], ['Smoke / Claymore / Stim', 'K / L / B'], ['Recon UAV / Airstrike', 'U / X'], ['Melee / Laser', 'F / T'], ['Pause', 'ESC or P']].map(([k, v]) => (
                      <div key={k} className="flex justify-between border-b border-white/5 pb-1"><span className="text-zinc-300">{k}</span><kbd className="px-2 py-0.5 bg-black/60 border border-white/20 rounded text-xs font-mono-num text-amber-200">{v}</kbd></div>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="bg-white/5 rounded-sm p-4 border border-white/10">
                    <div className="flex items-center gap-2 font-display text-xl font-bold tracking-widest text-amber-300 mb-2"><Smartphone size={20} /> MOBILE / TOUCH & LANDSCAPE</div>
                    <ul className="space-y-1.5 text-xs text-zinc-200 leading-relaxed">
                      <li>• Use the <b>Fullscreen</b> and <b>Landscape</b> buttons in-game or on the menu to rotate & lock orientation on supported phones.</li>
                      <li>• <b>Left side drag:</b> Spawn floating joystick. Push fully forward to sprint.</li>
                      <li>• <b>Right side drag:</b> Aim freely. <b>FIRE</b> / <b>ADS</b> / <b>JUMP</b> / <b>RELOAD</b> / <b>CRCH</b> / <b>MELEE</b> buttons around thumbs.</li>
                      <li>• <b>Bottom gadget bar:</b> Tap Frag, Semtex, Flash, Smoke, Stim, Claymore & UAV. Airstrike appears when charged.</li>
                      <li>• <b>Top weapon bar:</b> Tap any of the 8 weapon pills to swap instantly.</li>
                    </ul>
                  </div>
                  <div className="bg-amber-500/10 rounded-sm p-4 border border-amber-400/30">
                    <div className="font-display text-lg font-bold tracking-widest text-amber-200 mb-1.5">TACTICAL INTEL</div>
                    <ul className="space-y-1 text-xs text-zinc-200 leading-relaxed">
                      <li>• <b>Semtex</b> sticks to walls & vehicles. <b>Claymore</b> guards your flank. <b>Smoke</b> blocks enemy LOS & bullets.</li>
                      <li>• <b>Combat Stim</b> heals 55 HP & boosts speed with reduced recoil for 8s. <b>Recon UAV</b> reveals all enemies on radar.</li>
                      <li>• <b>RPG-7</b> and red fuel barrels chain-detonate through squads & juggernauts.</li>
                      <li>• <b>Marksmen</b> paint a red laser before firing. Break LOS behind concrete.</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <span className="hidden"><Move size={1} /><Unlock size={1} /><Lock size={1} /></span>
    </div>
  );
}

const SliderRow: React.FC<{ label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }> = ({ label, value, min, max, step, fmt, onChange }) => (
  <div>
    <div className="flex justify-between text-xs font-tech tracking-widest text-zinc-300 mb-2"><span>{label}</span><span className="text-amber-300 font-mono-num">{fmt(value)}</span></div>
    <input type="range" min={min} max={max} step={step} value={value} data-ui-btn="true" onChange={(e) => onChange(parseFloat(e.target.value))} className="w-full" />
  </div>
);

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <button type="button" data-ui-btn="true" onClick={() => onChange(!value)} className={`py-2.5 px-3 rounded-xs border font-tech text-xs tracking-wider flex items-center justify-between ${value ? 'bg-amber-500/20 border-amber-400/60 text-amber-200' : 'bg-white/5 border-white/15 text-zinc-400'}`}>
    <span>{label}</span>
    <span className={`w-8 h-4 rounded-full relative transition-colors ${value ? 'bg-amber-400' : 'bg-zinc-600'}`}><span className={`absolute top-0.5 w-3 h-3 rounded-full bg-black transition-all ${value ? 'left-4.5' : 'left-0.5'}`} /></span>
  </button>
);

export default App;
