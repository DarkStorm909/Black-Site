import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play, Pause, Settings as SettingsIcon, Crosshair, Shield, Zap, Layers,
  Wind, Bomb, ChevronRight, Skull, Target, Trophy, RotateCcw, Home, Gamepad2, Keyboard,
  Smartphone, Award, Flame, Plane, Move, Sun, Syringe, Radar,
} from 'lucide-react';
import { GameEngine, getSavedSettings } from './game/engine';
import type { StartConfig } from './game/engine';
import { MenuScreen } from './components/MenuScreen';
import { TacticalMap } from './components/TacticalMap';
import { FullscreenButton, RotateOverlay, usePortrait } from './components/FullscreenButton';
import { MAPS } from './game/content';
import { sound } from './game/audio';
import { TouchControls } from './components/TouchControls';
import {
  GamePhase, GameSettings, HudSnapshot, UPGRADES, UpgradeId,
  WEAPONS,
} from './game/types';
import menuArt from './assets/menu-art.jpg';


function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const UpgradeIcon: React.FC<{ name: string; size?: number; className?: string }> = ({ name, size = 24, className }) => {
  switch (name) {
    case 'crosshair': return <Crosshair size={size} className={className} />;
    case 'layers': return <Layers size={size} className={className} />;
    case 'zap': return <Zap size={size} className={className} />;
    case 'shield': return <Shield size={size} className={className} />;
    case 'wind': return <Wind size={size} className={className} />;
    case 'bomb': return <Bomb size={size} className={className} />;
    default: return <Target size={size} className={className} />;
  }
};

const GadgetGlyph: React.FC<{ id: string }> = ({ id }) => {
  if (id === 'flashbang') return <Sun size={13} />;
  if (id === 'stim') return <Syringe size={13} />;
  if (id === 'uav') return <Radar size={13} />;
  return <Crosshair size={13} />;
};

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
  const [modal, setModal] = useState<'none' | 'settings' | 'controls' | 'loadout'>('none');
  const [muted, setMuted] = useState(false);

  const [deploying, setDeploying] = useState<string | null>(null);
  const portrait = usePortrait();
  const [showHints, setShowHints] = useState(true);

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

    const timers: number[] = [];
    const steps = [
      'LOADING PHOTOGRAMMETRY PBR MATERIALS...',
      'SYNTHESIZING NORMAL & ROUGHNESS MAPS...',
      'BUILDING AL-RASHID DISTRICT GEOMETRY...',
      'CALIBRATING BALLISTICS & ACOUSTICS...',
    ];
    steps.forEach((s, i) => {
      timers.push(window.setTimeout(() => { if (!cancelled) setLoadStep(s); }, 260 * (i + 1)));
    });

    eng.init((p) => {
      if (!cancelled) setLoadProgress(p);
    }).then(() => {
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

  // Attach canvases for radar & compass
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setCompassCanvas(compassRef.current);
    eng.setRadarCanvas(radarRef.current);
  }, [phase, hud?.isTouch]);

  // Hide tutorial hints after 20s of playing
  useEffect(() => {
    if (phase === 'playing') {
      setShowHints(true);
      const t = window.setTimeout(() => setShowHints(false), 21000);
      return () => clearTimeout(t);
    }
  }, [phase]);

  // Escape closes modals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && modal !== 'none') {
        e.stopPropagation();
        setModal('none');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [modal]);

  const updateSetting = useCallback(<K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    engineRef.current?.updateSettings({ [key]: value });
  }, []);

  const startRun = useCallback((cfg: StartConfig) => {
    const eng = engineRef.current;
    if (!eng) return;
    sound.init();
    sound.resume();
    sound.uiClick();
    setModal('none');
    setDeploying(MAPS[cfg.map].name);
    window.setTimeout(() => { eng.startGame(cfg); setDeploying(null); }, 90);
  }, []);

  const touchDevice = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  const needRotate = portrait && touchDevice && !!hud?.isTouch && phase !== 'loading';
  useEffect(() => {
    if (needRotate && phase === 'playing') engineRef.current?.pause();
  }, [needRotate, phase]);

  const toggleMute = () => {
    sound.init();
    sound.setMuted(!sound.isMuted());
    setMuted(sound.isMuted());
  };

  const highScore = hud?.highScore ?? 0;

  // ---------------- Screens ----------------

  const showHudLayer = phase === 'playing' || phase === 'paused';

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none">
      {/* Three.js Canvas Mount (always mounted!) */}
      <div ref={mountRef} className="absolute inset-0" />

      {phase === 'loading' && (
        <div className="fixed inset-0 z-50 bg-black overflow-hidden">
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
      {showHudLayer && hud && (
        <div className="pointer-events-none absolute inset-0 z-20">
          {/* Pause button (always clickable for mouse/touch) */}
          <button
            type="button"
            data-ui-btn="true"
            onClick={(e) => { e.stopPropagation(); engineRef.current?.pause(); }}
            className="pointer-events-auto absolute left-3 top-3 w-10 h-10 rounded-sm bg-black/55 border border-white/25 flex items-center justify-center text-white/90 hover:bg-white/15 active:scale-95"
            title="Pause (ESC)"
          >
            <Pause size={18} />
          </button>

          {hud.isTouch && <div className="absolute right-2 top-2"><FullscreenButton /></div>}
          <div className="absolute flex gap-1.5 flex-wrap" style={{ top: hud.isTouch ? 84 : 76, left: hud.isTouch ? 12 : 56 }}>
            {hud.uavActive && <span className="px-2 py-0.5 rounded-sm bg-cyan-500/20 border border-cyan-300/60 text-cyan-200 text-[10px] font-tech font-bold tracking-widest pulse-slow">UAV ONLINE</span>}
            {hud.stimActive && <span className="px-2 py-0.5 rounded-sm bg-emerald-500/20 border border-emerald-300/60 text-emerald-200 text-[10px] font-tech font-bold tracking-widest pulse-slow">STIM ACTIVE</span>}
            {hud.sentryActive && <span className="px-2 py-0.5 rounded-sm bg-sky-500/20 border border-sky-300/60 text-sky-200 text-[10px] font-tech font-bold tracking-widest">SENTRY DEPLOYED</span>}
            {hud.hardcore && <span className="px-2 py-0.5 rounded-sm bg-red-500/20 border border-red-300/60 text-red-200 text-[10px] font-tech font-bold tracking-widest">HARDCORE</span>}
          </div>
          {hud.zoneName && (
            <div key={hud.zoneToastId} className="zone-toast absolute left-1/2 -translate-x-1/2 text-center" style={{ top: hud.isTouch ? 58 : 116 }}>
              <div className="px-3 py-0.5 rounded-sm bg-black/50 border border-amber-400/30 text-[11px] font-display font-bold tracking-[0.2em] text-amber-200 whitespace-nowrap">▸ {hud.zoneName}</div>
            </div>
          )}
          {hud.mapOpen && phase === 'playing' && <TacticalMap engine={engineRef.current} hud={hud} />}

          {/* Score block (desktop & touch positions) */}
          {!hud.isTouch ? (
            <div className="absolute left-14 top-2.5 bg-black/45 border border-white/10 rounded-sm px-3 py-1.5 backdrop-blur-sm">
              <div className="flex items-baseline gap-2.5">
                <span className="text-[11px] font-tech tracking-[0.2em] text-amber-300/90">SCORE</span>
                <span className="font-mono-num text-3xl font-extrabold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">{hud.score.toLocaleString()}</span>
              </div>
              <div className="flex items-center gap-3 mt-0.5 text-[11px] font-mono-num text-zinc-200/85 drop-shadow">
                <span className="flex items-center gap-1"><Skull size={11} className="text-red-400" /> {hud.kills}</span>
                <span className="text-amber-300/90">HS {hud.headshots}</span>
                <span className="text-zinc-400">BEST {Math.max(highScore, hud.score).toLocaleString()}</span>
              </div>
            </div>
          ) : (
            <div className="absolute left-16 top-3 flex flex-col drop-shadow">
              <div className="font-mono-num text-lg font-extrabold text-white leading-tight">{hud.score.toLocaleString()}</div>
              <div className="text-[10px] font-mono-num text-amber-300/90">LVL {hud.level} • K {hud.kills}</div>
            </div>
          )}

          {/* Top-center Compass + Level progress */}
          <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center" style={{ top: hud.isTouch ? 10 : 10 }}>
            {!hud.isTouch && !hud.hardcore && (
              <canvas ref={(node) => { compassRef.current = node; engineRef.current?.setCompassCanvas(node); }} width={420} height={44} className="w-[340px] sm:w-[420px] h-[44px] rounded-sm" />
            )}
            <div className={`mt-1 rounded-sm bg-black/45 border border-white/10 backdrop-blur-sm px-3 py-1 flex flex-col items-center ${hud.isTouch ? 'mt-0' : ''}`}>
              <div className="flex items-center gap-3 text-xs font-display font-bold tracking-[0.16em] text-white">
                {hud.mode === 'blitz' ? (
                  <><span className="text-cyan-300">BLITZ</span><span className="text-zinc-400">|</span><span>THREAT LEVEL {hud.level}</span></>
                ) : hud.mode === 'gungame' ? (
                  <><span className="text-violet-300">ARMS RACE</span><span className="text-zinc-400">|</span><span>{WEAPONS[hud.slotWeapons[0]]?.shortName}</span></>
                ) : (
                  <><span className="text-amber-400">{hud.hardcore ? 'HARDCORE ' : ''}LEVEL {String(hud.level).padStart(2, '0')}</span><span className="text-zinc-400">|</span><span>{hud.levelName}</span></>
                )}
              </div>
              <div className="w-full h-1 bg-white/15 rounded-full mt-1 overflow-hidden">
                <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${hud.mode === 'blitz' ? Math.min(100, (hud.timeLeft / 180) * 100) : hud.mode === 'gungame' ? (hud.gungameStep / hud.gungameTotal) * 100 : (hud.levelKills / Math.max(1, hud.levelTarget)) * 100}%` }} />
              </div>
              <div className="text-[10px] font-mono-num text-zinc-300 mt-0.5 tracking-wider">
                {hud.mode === 'blitz' ? `TIME ${fmtTime(hud.timeLeft)} • KILLS ${hud.kills}` : hud.mode === 'gungame' ? `WEAPON ${Math.min(hud.gungameStep + 1, hud.gungameTotal)}/${hud.gungameTotal} • KILLS ${hud.kills}` : `HOSTILES ELIMINATED ${hud.levelKills}/${hud.levelTarget} ${hud.enemiesAlive > 0 ? `• ${hud.enemiesAlive} ACTIVE` : ''}`}
              </div>
            </div>
          </div>

          {/* Radar (hidden on small landscape phones to save look space? Keep compact top-right! Position above look area) */}
          {!hud.isTouch ? (
            <div className="absolute right-4 top-4 flex flex-col items-end">
              <div className="relative rounded-full p-0.5">
                <canvas ref={(node) => { radarRef.current = node; engineRef.current?.setRadarCanvas(node); }} width={200} height={200} className={`w-[148px] h-[148px] rounded-full ${hud.hardcore ? 'hidden' : ''}`} />
              </div>
              <div className="mt-1 text-[10px] font-tech tracking-widest text-zinc-300/80 bg-black/40 px-2 py-0.5 rounded">SECTOR RADAR</div>
              {/* Kill Feed */}
              <div className="mt-3 flex flex-col items-end gap-1.5 w-64">
                {hud.killFeed.map((k) => (
                  <div key={k.id} className="px-2.5 py-1 rounded-sm bg-black/55 border border-white/10 flex items-center gap-2 text-xs font-display tracking-wider backdrop-blur-sm">
                    <span className="text-white font-bold">{k.killer}</span>
                    <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 text-[10px] font-mono-num rounded-sm">{k.weapon}</span>
                    {k.headshot ? <Crosshair size={13} className="text-amber-400" /> : <ChevronRight size={13} className="text-zinc-400" />}
                    <span className="text-red-300 font-bold">{k.victim}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="absolute" style={{ right: 8, top: 56 }}>
              <canvas ref={(node) => { radarRef.current = node; engineRef.current?.setRadarCanvas(node); }} width={140} height={140} className={`w-[92px] h-[92px] rounded-full ${hud.hardcore ? 'hidden' : ''}`} />
            </div>
          )}

          {/* Health & Armor (desktop bottom-left; touch top-left below score compact) */}
          {!hud.isTouch ? (
            <div className="absolute left-5 bottom-5 w-64">
              {/* Armor bar */}
              <div className="mb-1 flex items-center gap-2">
                <Shield size={15} className="text-sky-400 drop-shadow" />
                <span className="text-[10px] font-tech tracking-wider text-sky-300 truncate max-w-[200px]">{hud.bodyArmorLabel}</span>
                <span className="text-[10px] font-mono-num text-sky-300">+{hud.bodyArmorPoints}</span>
              </div>
              <div className="mb-1 flex items-center gap-2">
                <Shield size={15} className="text-sky-400 drop-shadow" />
                <div className="flex-1 flex gap-1 h-2">
                  {Array.from({ length: Math.max(1, Math.round(hud.maxArmor / 25)) }).map((_, i) => {
                    const segVal = hud.armor - i * 25;
                    const pct = Math.max(0, Math.min(1, segVal / 25));
                    return (
                      <div key={i} className="flex-1 bg-black/50 border border-sky-400/25 overflow-hidden skew-x-[-14deg]">
                        <div className="h-full bg-gradient-to-r from-sky-500 to-sky-300 transition-all duration-200" style={{ width: `${pct * 100}%` }} />
                      </div>
                    );
                  })}
                </div>
                <span className="text-xs font-mono-num text-sky-300 w-7 text-right">{hud.armor}</span>
              </div>
              {/* Health bar */}
              <div className={`clip-slant px-4 py-3 border backdrop-blur-sm ${hud.health < 35 ? 'bg-red-950/60 border-red-500/60' : 'bg-black/55 border-white/15'}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-tech tracking-widest text-zinc-300">VITALS</span>
                  <span className="font-mono-num text-2xl font-extrabold text-white leading-none flex items-center gap-1">
                    <span className={`text-base ${hud.health < 35 ? 'text-red-400' : 'text-emerald-400'}`}>+</span> {hud.health}
                  </span>
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                  <div className={`h-full transition-all duration-150 ${hud.health < 35 ? 'bg-red-500' : 'bg-emerald-400'}`} style={{ width: `${(hud.health / hud.maxHealth) * 100}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] font-tech tracking-wider text-zinc-400">
                  <span>{hud.isCrouching ? 'CROUCHING' : hud.isSprinting ? 'SPRINTING' : 'COMBAT READY'}</span>
                  <span>{hud.laserOn && (hud.weaponIndex < 2) ? 'PEQ LASER ON' : ''}</span>
                </div>
              </div>
              {/* Airstrike Ready Button (clickable) */}
              {hud.streakReady && (
                <button
                  type="button"
                  data-ui-btn="true"
                  onClick={(e) => { e.stopPropagation(); engineRef.current?.triggerAirstrike(); }}
                  className="pointer-events-auto mt-3 w-full clip-slant bg-amber-500 text-black font-display font-bold tracking-widest py-2 px-3 flex items-center justify-between pulse-slow shadow-[0_0_30px_rgba(245,166,35,0.5)]"
                >
                  <span className="flex items-center gap-2 text-sm"><Plane size={18} /> PRECISION AIRSTRIKE</span>
                  <span className="text-xs bg-black/20 px-1.5 rounded">[X]</span>
                </button>
              )}
              {!hud.streakReady && hud.streak > 0 && (
                <div className="mt-2 flex items-center gap-1.5 text-xs font-tech tracking-wider text-amber-200/80 bg-black/35 w-fit px-2 py-0.5 rounded">
                  <Plane size={12} /> AIRSTRIKE {hud.streak}/5 KILLS
                </div>
              )}
            </div>
          ) : (
            <div className="absolute left-3 top-14 w-40 drop-shadow">
              <div className="flex gap-1 h-2 mb-1">
                {Array.from({ length: Math.max(1, Math.round(hud.maxArmor / 25)) }).map((_, i) => {
                  const pct = Math.max(0, Math.min(1, (hud.armor - i * 25) / 25));
                  return (
                    <div key={i} className="flex-1 bg-black/60 rounded-xs overflow-hidden">
                      <div className="h-full bg-sky-400" style={{ width: `${pct * 100}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="h-2.5 bg-black/60 rounded-xs overflow-hidden border border-white/20">
                <div className={`h-full ${hud.health < 35 ? 'bg-red-500' : 'bg-emerald-400'}`} style={{ width: `${(hud.health / hud.maxHealth) * 100}%` }} />
              </div>
            </div>
          )}

          {/* Ammo & Weapon panel (desktop bottom-right; touch bottom-center compact) */}
          {!hud.isTouch ? (
            <div className="absolute right-5 bottom-5 w-72">
              <div className="clip-slant bg-black/55 border border-white/15 backdrop-blur-sm px-4 py-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-tech tracking-[0.2em] text-amber-300/90">{WEAPONS[hud.weaponIndex].category}</div>
                    <div className="font-display text-xl font-bold tracking-wider text-white">{WEAPONS[hud.weaponIndex].name}</div>
                  </div>
                  <div className="text-right">
                    <span className="px-2 py-0.5 text-[10px] font-mono-num font-bold bg-white/10 text-white rounded-xs border border-white/15">{WEAPONS[hud.weaponIndex].fireMode}</span>
                  </div>
                </div>
                <div className="mt-1 text-[9px] font-tech tracking-wider text-zinc-400 truncate" title={hud.attachmentLabel}>{hud.attachmentLabel}</div>
                <div className="mt-0.5 flex items-end justify-between">
                  <div className="font-mono-num leading-none whitespace-nowrap">
                    <span className={`text-4xl font-extrabold ${hud.weaponMag[hud.weaponIndex] <= 5 ? 'text-red-400' : 'text-white'}`}>{hud.weaponMag[hud.weaponIndex]}</span>
                    <span className="text-lg text-zinc-400 ml-1.5">/ {hud.weaponReserve[hud.weaponIndex]}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono-num text-zinc-200">
                    <span title={hud.lethalName} className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-xs"><Bomb size={13} className="text-amber-300" /> {hud.grenades} <span className="text-[9px] text-zinc-400">[G]</span></span>
                    <button type="button" data-ui-btn="true" title={hud.gadgetName} onClick={(e) => { e.stopPropagation(); engineRef.current?.triggerGadget(); }} className={`pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-xs border ${hud.gadgetUses > 0 && hud.gadgetCooldown <= 0 ? 'bg-cyan-500/15 border-cyan-300/50 text-cyan-100' : 'bg-white/5 border-white/10 text-zinc-500'}`}><GadgetGlyph id={hud.gadgetId} /> {hud.gadgetUses}<span className="text-[9px] text-zinc-400">[E]</span></button>
                  </div>
                </div>
                {hud.reloading && (
                  <div className="mt-2">
                    <div className="flex justify-between text-[10px] font-tech tracking-widest text-amber-300 mb-0.5"><span>RELOADING</span><span>{Math.round(hud.reloadProgress * 100)}%</span></div>
                    <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div className="h-full bg-amber-400" style={{ width: `${hud.reloadProgress * 100}%` }} />
                    </div>
                  </div>
                )}
              </div>
              {/* Weapon slots (loadout) */}
              <div className="mt-2 flex justify-between gap-1 pointer-events-auto">
                {hud.slotWeapons.map((wi, slot) => (
                  <button
                    key={wi}
                    type="button"
                    data-ui-btn="true"
                    onClick={(e) => { e.stopPropagation(); engineRef.current?.switchSlot(slot); }}
                    className={`flex-1 py-1.5 px-1 rounded-xs border text-center backdrop-blur-sm transition-colors ${hud.weaponIndex === wi ? 'bg-amber-500/85 text-black border-amber-300 font-bold' : 'bg-black/50 text-zinc-200 border-white/15 hover:bg-black/70'}`}
                  >
                    <div className="text-[9px] font-mono-num opacity-80">{slot + 1}</div>
                    <div className="text-[11px] font-display font-bold tracking-wide">{WEAPONS[wi].shortName}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-sm bg-black/50 border border-white/15 flex items-center gap-3 backdrop-blur-xs">
              <span className="text-[11px] font-display font-bold text-amber-300 tracking-wider">{WEAPONS[hud.weaponIndex].shortName}</span>
              <span className="font-mono-num text-base font-extrabold text-white">{hud.weaponMag[hud.weaponIndex]}<span className="text-zinc-400 text-xs">/{hud.weaponReserve[hud.weaponIndex]}</span></span>
              {hud.reloading && <span className="text-[10px] font-bold text-amber-400 animate-pulse">RELOADING</span>}
            </div>
          )}

          {/* Dynamic Crosshair — grows while moving, settles when stationary */}
          {!hud.scopeActive && !hud.hardcore && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.85))' }}>
              {hud.isADS ? (
                <div className="relative">
                  <div className="w-[3px] h-[3px] rounded-full mx-auto" style={{ background: '#fcd34d', boxShadow: '0 0 6px rgba(252,211,77,0.9)' }} />
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/35" style={{ width: 16, height: 16 }} />
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[1.5px] w-[16px] bg-white/50" />
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[1.5px] h-[16px] bg-white/50" />
                </div>
              ) : (
                <div className="relative" style={{ width: 0, height: 0 }}>
                  {/* center dot */}
                  <div className="absolute rounded-full" style={{ left: -2.25, top: -2.25, width: 4.5, height: 4.5, background: '#f59e0b', boxShadow: '0 0 5px rgba(0,0,0,0.9)' }}>
                    <div className="absolute rounded-full" style={{ left: 1.25, top: 1.25, width: 2, height: 2, background: '#ffffff' }} />
                  </div>
                  {/* 4 ticks — distance driven by hud.crosshairSpread */}
                  {[
                    { x: -1.5, y: -hud.crosshairSpread - 11, w: 3, h: 11 },
                    { x: -1.5, y: hud.crosshairSpread, w: 3, h: 11 },
                    { x: -hud.crosshairSpread - 11, y: -1.5, w: 11, h: 3 },
                    { x: hud.crosshairSpread, y: -1.5, w: 11, h: 3 },
                  ].map((l, idx) => (
                    <div
                      key={idx}
                      className="absolute rounded-full"
                      style={{ left: l.x, top: l.y, width: l.w, height: l.h, background: '#ffffff', boxShadow: '0 0 3px rgba(0,0,0,0.9)' }}
                    />
                  ))}
                  {/* corner brackets — amber, rotate around crosshair */}
                  {[
                    { sx: -1, sy: -1, rot: 0 },
                    { sx: 1, sy: -1, rot: 90 },
                    { sx: 1, sy: 1, rot: 180 },
                    { sx: -1, sy: 1, rot: 270 },
                  ].map((c, idx) => (
                    <div
                      key={idx}
                      className="absolute"
                      style={{
                        left: c.sx * (hud.crosshairSpread + 26) - 4,
                        top: c.sy * (hud.crosshairSpread + 26) - 4,
                        width: 8,
                        height: 8,
                        borderLeft: '2px solid rgba(251,191,36,0.9)',
                        borderTop: '2px solid rgba(251,191,36,0.9)',
                        transform: `rotate(${c.rot}deg)`,
                        borderRadius: 2,
                      }}
                    />
                  ))}
                  {/* rotating outer ring — reads as a tactical reticle */}
                  <div
                    className="reticle-ring absolute rounded-full"
                    style={{
                      left: -(hud.crosshairSpread + 38),
                      top: -(hud.crosshairSpread + 38),
                      width: (hud.crosshairSpread + 38) * 2,
                      height: (hud.crosshairSpread + 38) * 2,
                      border: '1.5px dashed rgba(255,255,255,0.28)',
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Hitmarker */}
          {!hud.scopeActive && hud.hitmarkerTime >= 0 && hud.hitmarkerTime < 0.22 && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ opacity: 1 - hud.hitmarkerTime / 0.22 }}>
              <svg width="42" height="42" viewBox="0 0 42 42" className="overflow-visible">
                {[
                  'M 8 8 L 15 15', 'M 34 8 L 27 15', 'M 8 34 L 15 27', 'M 34 34 L 27 27',
                ].map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    stroke={hud.hitmarkerType === 'kill' ? '#ef4444' : hud.hitmarkerType === 'head' ? '#fbbf24' : '#ffffff'}
                    strokeWidth={hud.hitmarkerType === 'body' ? 2.6 : 3.6}
                    strokeLinecap="round"
                  />
                ))}
              </svg>
            </div>
          )}

          {/* Directional Damage Indicators */}
          <div className="absolute left-1/2 top-1/2 w-0 h-0">
            {hud.hurtDir.map((d) => (
              <div key={d.id} className="absolute" style={{ transform: `rotate(${d.angle}rad)` }}>
                <div
                  style={{
                    position: 'absolute',
                    left: -45,
                    top: -145,
                    width: 90,
                    height: 26,
                    background: 'radial-gradient(ellipse at 50% 100%, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0) 75%)',
                    borderRadius: '50%',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Sniper Scope Overlay */}
          {hud.scopeActive && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div
                className="relative rounded-full bg-black"
                style={{
                  width: 'min(88vmin, 88vw)',
                  height: 'min(88vmin, 88vw)',
                  background: 'radial-gradient(circle at 50% 50%, rgba(30,48,38,0.06) 0%, rgba(15,26,20,0.22) 78%, rgba(0,0,0,0.85) 100%)',
                  boxShadow: '0 0 0 120vmax #000000, inset 0 0 90px 35px rgba(0,0,0,0.95)',
                }}
              >
                {/* Scope glass glare */}
                <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_28%_26%,rgba(180,230,255,0.12),transparent_45%)]" />
                <svg viewBox="-200 -200 400 400" className="absolute inset-0 w-full h-full">
                  <line x1="-195" y1="0" x2="195" y2="0" stroke="#0a0d0a" strokeWidth="1.8" />
                  <line x1="0" y1="-195" x2="0" y2="195" stroke="#0a0d0a" strokeWidth="1.8" />
                  {/* Heavy duplex thick posts */}
                  <path d="M -195 -3 L -70 0 L -195 3 Z" fill="#050705" />
                  <path d="M 195 -3 L 70 0 L 195 3 Z" fill="#050705" />
                  <path d="M -3 195 L 0 70 L 3 195 Z" fill="#050705" />
                  {/* Mil dots */}
                  {[-90, -65, -40, 40, 65, 90].map((p) => (
                    <circle key={`mx${p}`} cx={p} cy={0} r={2} fill="#111" />
                  ))}
                  {[40, 65, 90, 115].map((p) => (
                    <circle key={`my${p}`} cx={0} cy={p} r={2.2} fill="#111" />
                  ))}
                  {/* Illuminated center chevron */}
                  <path d="M -6 4 L 0 -4 L 6 4" stroke="#ff2e1a" strokeWidth="2.2" fill="none" />
                  <circle cx="0" cy="0" r="1.4" fill="#ff2e1a" />
                  {/* Rangefinder ticks on left */}
                  {[0, 1, 2, 3, 4].map((i) => (
                    <g key={i}>
                      <line x1={-125 + i * 11} y1={28 + i * 14} x2={-115 + i * 11} y2={28 + i * 14} stroke="#151a15" strokeWidth="1.4" />
                    </g>
                  ))}
                  <text x="-92" y="130" fill="rgba(20,30,20,0.75)" fontSize="12" fontFamily="monospace">6X42</text>
                  <text x="40" y="-70" fill="rgba(20,30,20,0.75)" fontSize="11" fontFamily="monospace">.50 BMG</text>
                </svg>
              </div>
            </div>
          )}

          {/* Medals / Score Popups */}
          <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5" style={{ top: '26%' }}>
            {hud.medals.map((m) => (
              <div
                key={m.id}
                className={`medal-anim px-5 py-1.5 rounded-xs border backdrop-blur-sm flex items-center gap-3 shadow-xl ${
                  m.kind === 'headshot'
                    ? 'bg-amber-500/20 border-amber-400/80 text-amber-200'
                    : m.kind === 'streak'
                      ? 'bg-orange-600/25 border-orange-400/80 text-orange-200'
                      : m.kind === 'multi' || m.kind === 'blast'
                        ? 'bg-red-500/20 border-red-400/70 text-red-100'
                        : 'bg-black/50 border-white/25 text-white'
                }`}
              >
                {m.kind === 'headshot' ? <Crosshair size={18} className="text-amber-300" /> : m.kind === 'streak' ? <Flame size={18} className="text-orange-400" /> : <Award size={17} className="text-amber-300" />}
                <span className="font-display text-lg font-bold tracking-[0.18em]">{m.title}</span>
                <span className="font-mono-num text-base font-extrabold text-amber-300">+{m.points}</span>
              </div>
            ))}
          </div>

          {/* Level Banner */}
          {hud.banner && phase === 'playing' && (
            <div key={hud.banner.id} className="banner-anim absolute left-1/2 -translate-x-1/2 w-full max-w-3xl text-center px-4" style={{ top: hud.isTouch ? '38%' : '19%' }}>
              <div className="mx-auto h-[1px] w-64 bg-gradient-to-r from-transparent via-amber-400/80 to-transparent mb-3" />
              <div className={`font-display font-extrabold tracking-[0.18em] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)] ${hud.isTouch ? 'text-xl sm:text-3xl' : 'text-3xl sm:text-5xl'}`}>
                {hud.banner.title}
              </div>
              <div className="mt-1.5 text-xs sm:text-base font-tech tracking-[0.14em] text-amber-200/95 drop-shadow">{hud.banner.sub}</div>
              <div className="mx-auto mt-3 h-[1px] w-64 bg-gradient-to-r from-transparent via-amber-400/80 to-transparent" />
            </div>
          )}

          {/* Pickup Toasts */}
          <div className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 ${hud.isTouch ? 'bottom-16' : 'bottom-28'}`}>
            {hud.pickups.map((p) => (
              <div key={p.id} className="px-3 py-1 rounded-xs bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-tech font-bold tracking-widest backdrop-blur-xs">
                {p.text}
              </div>
            ))}
          </div>

          {/* Pointer lock hint (when mouse look not locked on desktop) */}
          {phase === 'playing' && !hud.isTouch && !hud.pointerLocked && (
            <div className="absolute left-1/2 -translate-x-1/2 top-[62%] px-4 py-2 rounded bg-black/65 border border-amber-400/40 text-center backdrop-blur-xs">
              <div className="text-xs font-display font-bold tracking-widest text-amber-200">CLICK SCREEN TO LOCK MOUSE AIM</div>
              <div className="text-[10px] text-zinc-300 mt-0.5">Or hold Left Mouse to drag-aim • Arrow keys also turn</div>
            </div>
          )}

          {/* Controls hint strip */}
          {phase === 'playing' && showHints && !hud.isTouch && (
            <div className="absolute left-1/2 -translate-x-1/2 bottom-2 px-3 py-1 rounded bg-black/45 border border-white/10 text-[10px] font-tech tracking-wider text-zinc-200/90 text-center w-[380px] leading-relaxed">
              {'WASD Move • LMB Fire • RMB ADS • R Reload • G Frag • F Melee'}
              <br />
              {'Shift Sprint • C Crouch • 1-4 Weapons • T Laser • X Airstrike'}
            </div>
          )}
        </div>
      )}

      {/* Touch controls overlay */}
      {phase === 'playing' && hud?.isTouch && engineRef.current && (
        <TouchControls engine={engineRef.current} hud={hud} />
      )}

      {phase === 'menu' && (
        <MenuScreen
          hud={hud}
          muted={muted}
          touchMode={settings.touchMode}
          totalXp={hud?.totalXp ?? 0}
          enterEnabled={modal === 'none' && !deploying}
          onToggleMute={toggleMute}
          onOpenSettings={() => setModal('settings')}
          onOpenControls={() => setModal('controls')}
          onCycleTouch={() => {
            const order: GameSettings['touchMode'][] = ['auto', 'on', 'off'];
            updateSetting('touchMode', order[(order.indexOf(settings.touchMode) + 1) % order.length]);
          }}
          onDeploy={startRun}
        />
      )}

      {/* ======================= INTERMISSION UPGRADE SHOP ======================= */}
      {phase === 'intermission' && hud && (
        <div className="fixed inset-0 z-40 bg-black/78 backdrop-blur-md overflow-y-auto custom-scroll">
          <div className="min-h-full flex flex-col items-center justify-center px-4 py-6 max-w-5xl mx-auto">
            <div className="text-xs font-tech tracking-[0.35em] text-emerald-400 mb-1">SECTOR SECURED • RESUPPLY COMPLETE</div>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-[0.12em] text-white text-center">
              LEVEL {String(hud.level).padStart(2, '0')} COMPLETE
            </h2>

            <div className="mt-3 flex flex-wrap justify-center gap-3">
              <div className="px-5 py-2.5 rounded-sm bg-white/5 border border-white/15 text-center">
                <div className="text-[10px] font-tech tracking-widest text-zinc-400">LEVEL SCORE</div>
                <div className="font-mono-num text-xl font-extrabold text-white">+{hud.levelStats.scoreEarned}</div>
              </div>
              <div className="px-5 py-2.5 rounded-sm bg-white/5 border border-white/15 text-center">
                <div className="text-[10px] font-tech tracking-widest text-zinc-400">KILLS / HEADSHOTS</div>
                <div className="font-mono-num text-xl font-extrabold text-white">{hud.levelStats.kills} <span className="text-zinc-500">/</span> {hud.levelStats.headshots}</div>
              </div>
              <div className="px-5 py-2.5 rounded-sm bg-amber-500/15 border border-amber-400/50 text-center">
                <div className="text-[10px] font-tech tracking-widest text-amber-200">AVAILABLE CREDITS</div>
                <div className="font-mono-num text-xl font-extrabold text-amber-300">{hud.credits.toLocaleString()} CR</div>
              </div>
            </div>

            <div className="mt-4 w-full flex items-center justify-between">
              <h3 className="font-display text-xl font-bold tracking-widest text-white">FIELD UPGRADES</h3>
              <span className="text-xs font-tech text-zinc-400">Health, Armor, Ammo & Frags are refilled FREE each level</span>
            </div>

            <div className="mt-3 w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {UPGRADES.map((u) => {
                const ranks = engineRef.current?.getUpgradeRanks() || ({ damage: 0, mags: 0, reload: 0, armor: 0, speed: 0, grenades: 0 } as Record<UpgradeId, number>);
                const rank = ranks[u.id] || 0;
                const cost = engineRef.current?.getUpgradeCost(u.id) || u.baseCost;
                const maxed = rank >= u.maxRank;
                const affordable = hud.credits >= cost && !maxed;
                return (
                  <div key={u.id} className={`rounded-sm border p-3 flex flex-col justify-between ${maxed ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-black/60 border-white/15'}`}>
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="w-11 h-11 rounded-sm bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                          <UpgradeIcon name={u.icon} size={24} />
                        </div>
                        <div className="flex gap-1">
                          {Array.from({ length: u.maxRank }).map((_, i) => (
                            <div key={i} className={`w-2.5 h-2.5 rounded-xs ${i < rank ? 'bg-amber-400' : 'bg-white/15'}`} />
                          ))}
                        </div>
                      </div>
                      <div className="mt-3 font-display text-xl font-bold tracking-wide text-white">{u.name}</div>
                      <p className="mt-1 text-xs text-zinc-300/85 leading-relaxed">{u.description}</p>
                    </div>
                    <button
                      type="button"
                      data-ui-btn="true"
                      disabled={!affordable}
                      onClick={() => engineRef.current?.buyUpgrade(u.id)}
                      className={`mt-3 w-full py-1.5 rounded-xs font-display font-bold tracking-widest text-sm border transition-all ${
                        maxed
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 cursor-default'
                          : affordable
                            ? 'bg-amber-500 hover:bg-amber-400 text-black border-amber-300 cursor-pointer'
                            : 'bg-white/5 text-zinc-500 border-white/10 cursor-not-allowed'
                      }`}
                    >
                      {maxed ? 'MAX RANK' : `UPGRADE • ${cost} CR`}
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              data-ui-btn="true"
              onClick={() => engineRef.current?.startNextLevel()}
              className="btn-mil clip-slant mt-5 px-10 py-3 bg-amber-500 hover:bg-amber-400 text-black font-display text-2xl font-extrabold tracking-[0.16em] flex items-center gap-4 shadow-[0_0_50px_rgba(245,166,35,0.4)]"
            >
              <Play size={24} fill="currentColor" /> DEPLOY TO LEVEL {hud.level + 1} <ChevronRight size={24} />
            </button>
          </div>
        </div>
      )}

      {/* ======================= PAUSE MENU ======================= */}
      {phase === 'paused' && modal === 'none' && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="w-full max-w-md bg-zinc-950/90 border border-white/15 rounded-sm p-7 shadow-2xl">
            <div className="text-xs font-tech tracking-[0.3em] text-amber-400 mb-1">OPERATION IRON DUSK</div>
            <h2 className="font-display text-5xl font-extrabold tracking-widest text-white">PAUSED</h2>
            <div className="mt-2 text-xs font-mono-num text-zinc-400">LEVEL {hud?.level} • SCORE {hud?.score.toLocaleString()} • KILLS {hud?.kills}</div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => engineRef.current?.resume()}
                className="btn-mil w-full bg-amber-500 hover:bg-amber-400 text-black font-display text-xl font-extrabold py-3 tracking-widest flex items-center justify-center gap-2"
              >
                <Play size={20} fill="currentColor" /> RESUME MISSION
              </button>
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => { setModal('settings'); sound.uiClick(); }}
                className="btn-mil w-full bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-white/15"
              >
                <SettingsIcon size={17} /> SETTINGS
              </button>
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => { setModal('controls'); sound.uiClick(); }}
                className="btn-mil w-full bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-white/15"
              >
                <Gamepad2 size={17} /> CONTROLS
              </button>
              <FullscreenButton label className="w-full !py-2.5 !text-base" />
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => engineRef.current?.restartCurrentMission()}
                className="btn-mil w-full bg-white/10 hover:bg-white/20 text-white font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-white/15"
              >
                <RotateCcw size={17} /> RESTART MISSION
              </button>
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => engineRef.current?.quitToMenu()}
                className="btn-mil w-full bg-red-950/50 hover:bg-red-900/50 text-red-200 font-display font-bold py-2.5 tracking-widest flex items-center justify-center gap-2 border border-red-500/30"
              >
                <Home size={17} /> QUIT TO MAIN MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================= GAME OVER ======================= */}
      {phase === 'gameover' && hud && (
        <div className="fixed inset-0 z-40 overflow-y-auto custom-scroll">
          <img src={menuArt} alt="" className="fixed inset-0 w-full h-full object-cover opacity-20 blur-xs" />
          <div className={`fixed inset-0 bg-gradient-to-b ${hud.victory ? 'from-emerald-950/70' : 'from-red-950/70'} via-black/90 to-black`} />
          <div className="relative min-h-full flex items-center justify-center px-4 py-8">
            <div className="w-full max-w-2xl">
              <div className="text-center">
                <div className={`font-tech text-xs tracking-[0.45em] mb-2 ${hud.endReason === 'kia' ? 'text-red-400' : 'text-emerald-400'}`}>{hud.endReason === 'victory' ? 'ARMS RACE COMPLETE // ALL OBJECTIVES MET' : hud.endReason === 'timeup' ? 'BLITZ ENDED // CLOCK EXPIRED' : 'MISSION FAILED // OPERATOR DOWN'}</div>
                <h2 className="font-display text-6xl sm:text-8xl font-extrabold tracking-[0.12em] text-white drop-shadow-[0_0_40px_rgba(239,68,68,0.45)]">{hud.endReason === 'victory' ? 'VICTORY' : hud.endReason === 'timeup' ? 'TIME UP' : 'K.I.A.'}</h2>
                <p className="text-zinc-300 font-display text-lg tracking-widest mt-1">{hud.modeName} • {hud.mapName} • {hud.callsign}</p>
              </div>

              <div className="mt-7 rounded-sm bg-zinc-950/85 border border-white/15 p-6 backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
                  <div>
                    <div className="text-xs font-tech tracking-widest text-zinc-400">FINAL SCORE</div>
                    <div className="font-mono-num text-5xl font-extrabold text-white">{hud.score.toLocaleString()}</div>
                  </div>
                  <div className="text-right">
                    {hud.newRecord || hud.score >= highScore ? (
                      <div className="mb-1 inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500 text-black text-xs font-display font-bold tracking-wider rounded-xs">
                        <Trophy size={14} /> NEW RECORD
                      </div>
                    ) : null}
                    <div className="text-xs font-mono-num text-zinc-400">HIGH SCORE</div>
                    <div className="font-mono-num text-2xl font-bold text-amber-300">{Math.max(highScore, hud.score).toLocaleString()}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {[
                    ['LEVEL REACHED', String(hud.level)],
                    ['TOTAL KILLS', String(hud.kills)],
                    ['HEADSHOTS', String(hud.headshots)],
                    ['ACCURACY', `${hud.shotsFired > 0 ? Math.round((hud.shotsHit / hud.shotsFired) * 100) : 0}%`],
                    ['TIME SURVIVED', fmtTime(hud.timeElapsed)],
                    ['XP EARNED', `+${hud.xpGained}`],
                  ].map(([label, val]) => (
                    <div key={label} className="bg-white/5 rounded-xs p-3 border border-white/10">
                      <div className="text-[10px] font-tech tracking-widest text-zinc-400">{label}</div>
                      <div className="font-mono-num text-2xl font-bold text-white mt-0.5">{val}</div>
                    </div>
                  ))}
                </div>

                <div className="mt-7 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    data-ui-btn="true"
                    onClick={() => engineRef.current?.restartCurrentMission()}
                    className="btn-mil flex-1 bg-amber-500 hover:bg-amber-400 text-black font-display text-xl font-extrabold py-3.5 tracking-widest flex items-center justify-center gap-2"
                  >
                    <RotateCcw size={20} /> REDEPLOY
                  </button>
                  <button
                    type="button"
                    data-ui-btn="true"
                    onClick={() => engineRef.current?.quitToMenu()}
                    className="btn-mil flex-1 bg-white/10 hover:bg-white/20 text-white font-display font-bold text-xl py-3.5 tracking-widest border border-white/15 flex items-center justify-center gap-2"
                  >
                    <Home size={20} /> MAIN MENU
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODALS ======================= */}

      {/* Settings Modal */}
      {modal === 'settings' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto custom-scroll">
          <div className="w-full max-w-xl bg-zinc-950 border border-white/20 rounded-sm p-6 my-auto max-h-[92vh] overflow-y-auto custom-scroll">
            <div className="flex items-center justify-between mb-5">
              <div>
                <div className="text-[10px] font-tech tracking-widest text-amber-400">CONFIGURATION</div>
                <h3 className="font-display text-3xl font-extrabold tracking-widest text-white">SETTINGS</h3>
              </div>
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => { setModal('none'); sound.uiClick(); }}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-display font-bold tracking-widest rounded-xs"
              >
                DONE
              </button>
            </div>

            <div className="space-y-5">
              <SliderRow label="MOUSE SENSITIVITY" value={settings.sensitivity} min={0.2} max={2.5} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => updateSetting('sensitivity', v)} />
              <SliderRow label="TOUCH SENSITIVITY" value={settings.touchSensitivity} min={0.2} max={2.5} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => updateSetting('touchSensitivity', v)} />
              <SliderRow label="FIELD OF VIEW (FOV)" value={settings.fov} min={65} max={105} step={1} fmt={(v) => `${Math.round(v)}°`} onChange={(v) => updateSetting('fov', v)} />
              <SliderRow label="MASTER VOLUME" value={settings.volume} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateSetting('volume', v)} />

              {/* Quality */}
              <div>
                <div className="text-xs font-tech tracking-widest text-zinc-300 mb-2">GRAPHICS QUALITY</div>
                <div className="grid grid-cols-4 gap-2">
                  {(['low', 'medium', 'high', 'ultra'] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      data-ui-btn="true"
                      onClick={() => updateSetting('quality', q)}
                      className={`py-2 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.quality === q ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15 hover:bg-white/10'}`}
                    >
                      {q.toUpperCase()}
                    </button>
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">High: 2K shadows, 4x MSAA & bloom. Ultra: 4K shadows, 8x MSAA & 2x render scale (needs a strong GPU). Medium suits phones.</div>
              </div>

              {/* Touch Controls Mode */}
              <div>
                <div className="text-xs font-tech tracking-widest text-zinc-300 mb-2 flex items-center gap-2"><Smartphone size={14} className="text-amber-300" /> TOUCH CONTROLS</div>
                <div className="grid grid-cols-3 gap-2">
                  {(['auto', 'on', 'off'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-ui-btn="true"
                      onClick={() => updateSetting('touchMode', m)}
                      className={`py-2 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.touchMode === m ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15 hover:bg-white/10'}`}
                    >
                      {m === 'auto' ? 'AUTO' : m === 'on' ? 'ALWAYS ON' : 'OFF'}
                    </button>
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">Choose ALWAYS ON to use the on-screen mobile joystick & buttons on desktop too.</div>
              </div>

              {/* Graphics pipeline */}
              <div>
                <div className="text-xs font-tech tracking-widest text-zinc-300 mb-2">VISUAL PIPELINE</div>
                <div className="rounded-sm border border-white/10 bg-white/5 divide-y divide-white/10">
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div>
                      <div className="font-display text-sm font-bold tracking-wider text-white">MOTION BLUR</div>
                      <div className="text-[11px] text-zinc-500">Frame-image accumulation; softens fast-motion frames.</div>
                    </div>
                    <button type="button" data-ui-btn="true" onClick={() => updateSetting('motionBlur', !settings.motionBlur)} className={`px-4 py-1.5 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.motionBlur ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15'}`}>{settings.motionBlur ? 'ON' : 'OFF'}</button>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div>
                      <div className="font-display text-sm font-bold tracking-wider text-white">FULL DEPTH OF FIELD</div>
                      <div className="text-[11px] text-zinc-500">Depth-aware bokeh blur focused on the target plane.</div>
                    </div>
                    <button type="button" data-ui-btn="true" onClick={() => updateSetting('depthOfField', !settings.depthOfField)} className={`px-4 py-1.5 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.depthOfField ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15'}`}>{settings.depthOfField ? 'ON' : 'OFF'}</button>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div>
                      <div className="font-display text-sm font-bold tracking-wider text-white">RAY TRACING</div>
                      <div className="text-[11px] text-zinc-500">Ray-marched ambient occlusion + screen-space soft shadows. Honest approximation (real-time RT not available in this browser engine).</div>
                    </div>
                    <button type="button" data-ui-btn="true" onClick={() => updateSetting('rayTracing', !settings.rayTracing)} className={`px-4 py-1.5 rounded-xs border font-display font-bold tracking-widest text-sm ${settings.rayTracing ? 'bg-amber-500 text-black border-amber-300' : 'bg-white/5 text-zinc-200 border-white/15'}`}>{settings.rayTracing ? 'ON' : 'OFF'}</button>
                  </div>
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <ToggleRow label="INVERT Y-AXIS" value={settings.invertY} onChange={(v) => updateSetting('invertY', v)} />
                <ToggleRow label="TOUCH AIM ASSIST" value={settings.aimAssist} onChange={(v) => updateSetting('aimAssist', v)} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Controls Modal */}
      {modal === 'controls' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-zinc-950 border border-white/20 rounded-sm p-6 max-h-[92vh] overflow-y-auto custom-scroll">
            <div className="flex items-center justify-between mb-5">
              <div>
                <div className="text-[10px] font-tech tracking-widest text-amber-400">FIELD MANUAL</div>
                <h3 className="font-display text-3xl font-extrabold tracking-widest text-white">HOW TO PLAY</h3>
              </div>
              <button
                type="button"
                data-ui-btn="true"
                onClick={() => { setModal('none'); sound.uiClick(); }}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-display font-bold tracking-widest rounded-xs"
              >
                GOT IT
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="bg-white/5 rounded-sm p-4 border border-white/10">
                <div className="flex items-center gap-2 font-display text-xl font-bold tracking-widest text-amber-300 mb-3"><Keyboard size={20} /> KEYBOARD & MOUSE</div>
                <div className="space-y-2 text-sm text-zinc-200">
                  {[
                    ['Move', 'W A S D'],
                    ['Look / Aim', 'Mouse (click to lock)'],
                    ['Backup Look', 'Arrow Keys'],
                    ['Fire', 'Left Mouse Button'],
                    ['Aim Down Sights (ADS)', 'Right Mouse Button (hold)'],
                    ['Sprint', 'Left Shift'],
                    ['Jump', 'Space'],
                    ['Crouch', 'C (toggle) or Ctrl (hold)'],
                    ['Reload', 'R'],
                    ['Switch Weapons', '1 – 3 or Mouse Wheel'],
                    ['Quick Switch Last Gun', 'Q'],
                    ['Lethal Equipment', 'G'],
                    ['Tactical Gadget', 'E'],
                    ['Tactical Map', 'Tab or N'],
                    ['Melee Strike', 'F or V'],
                    ['PEQ Laser Sight Toggle', 'T (M4A1 / MP7)'],
                    ['Precision Airstrike (5 Kills)', 'X'],
                    ['Pause', 'ESC or P'],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-2 border-b border-white/5 pb-1">
                      <span className="text-zinc-300">{k}</span>
                      <kbd className="px-2 py-0.5 bg-black/60 border border-white/20 rounded text-xs font-mono-num text-amber-200">{v}</kbd>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="bg-white/5 rounded-sm p-4 border border-white/10">
                  <div className="flex items-center gap-2 font-display text-xl font-bold tracking-widest text-amber-300 mb-3"><Smartphone size={20} /> TOUCH CONTROLS</div>
                  <ul className="space-y-2 text-sm text-zinc-200 leading-snug">
                    <li><b className="text-white">Left side of screen:</b> Touch & drag anywhere to spawn the joystick. Push fully up to <b>sprint</b>.</li>
                    <li><b className="text-white">Right side of screen:</b> Drag anywhere to aim & look around.</li>
                    <li><b className="text-white">FIRE:</b> Hold to shoot (supports auto-fire for all guns on touch!).</li>
                    <li><b className="text-white">ADS:</b> Tap to toggle aim-down-sights.</li>
                    <li><b className="text-white">Side Buttons:</b> Jump, Reload, Crouch, Frag Grenade & Melee are placed around your thumbs.</li>
                    <li><b className="text-white">Weapon Bar:</b> Tap weapon pills below the compass to switch guns.</li>
                    <li><b className="text-white">Airstrike:</b> After 5 kills, tap the glowing Airstrike button.</li>
                  </ul>
                </div>

                <div className="bg-amber-500/10 rounded-sm p-4 border border-amber-400/30">
                  <div className="font-display text-lg font-bold tracking-widest text-amber-200 mb-2">TACTICAL TIPS</div>
                  <ul className="space-y-1.5 text-xs text-zinc-200 leading-relaxed">
                    <li>• <b>Headshots</b> deal 2.1x–2.6x damage and grant +50% score.</li>
                    <li>• <b>Red fuel barrels</b> explode when shot — chain-react them into squads!</li>
                    <li>• <b>Health regenerates</b> after ~4 seconds without taking damage. Blue <b>armor plates</b> drop from enemies.</li>
                    <li>• <b>Marksmen (Level 4+)</b> paint you with a red laser before firing — get behind concrete!</li>
                    <li>• Climb the <b>overwatch building ramps</b> on the boulevard shoulders for high ground.</li>
                    <li>• Cyan supply crates on the map give <b>free full ammo & armor</b> on a cooldown.</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {deploying && (
        <div className="fixed inset-0 z-[70] bg-black flex flex-col items-center justify-center text-center px-6">
          <div className="font-tech text-xs tracking-[0.4em] text-amber-400 mb-2">INSERTION IN PROGRESS</div>
          <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-[0.14em] text-white">{deploying}</div>
          <div className="mt-6 w-64 h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full w-1/2 bg-amber-400 rounded-full animate-pulse" /></div>
          <div className="mt-3 text-[11px] font-mono-num text-zinc-400 tracking-widest">BUILDING TERRAIN • LOADING WEAPONS • SYNTHESIZING AUDIO</div>
        </div>
      )}
      {needRotate && <RotateOverlay />}

      {/* Unused icon suppressions for clean imports */}
      <span className="hidden"><Move size={1} /></span>
    </div>
  );
}

const SliderRow: React.FC<{ label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }> = ({ label, value, min, max, step, fmt, onChange }) => (
  <div>
    <div className="flex justify-between text-xs font-tech tracking-widest text-zinc-300 mb-2">
      <span>{label}</span>
      <span className="text-amber-300 font-mono-num">{fmt(value)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      data-ui-btn="true"
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full"
    />
  </div>
);

const ToggleRow: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <button
    type="button"
    data-ui-btn="true"
    onClick={() => onChange(!value)}
    className={`py-2.5 px-3 rounded-xs border font-tech text-xs tracking-wider flex items-center justify-between ${value ? 'bg-amber-500/20 border-amber-400/60 text-amber-200' : 'bg-white/5 border-white/15 text-zinc-400'}`}
  >
    <span>{label}</span>
    <span className={`w-8 h-4 rounded-full relative transition-colors ${value ? 'bg-amber-400' : 'bg-zinc-600'}`}>
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-black transition-all ${value ? 'left-4.5' : 'left-0.5'}`} />
    </span>
  </button>
);

export default App;
