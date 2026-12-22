import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair, RotateCcw, ArrowUp, ChevronDown, Bomb, Swords, Plane, Zap,
  Flame, Eye, Shield, Radio, Maximize, Smartphone,
} from 'lucide-react';
import { GameEngine } from '../game/engine';
import { GADGETS, GadgetId, HudSnapshot, WEAPONS } from '../game/config';

interface Props {
  engine: GameEngine;
  hud: HudSnapshot;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onToggleLandscape: () => void;
}

const GADGET_ICONS: Record<GadgetId, React.ReactNode> = {
  frag: <Bomb size={20} />,
  semtex: <Flame size={20} />,
  flashbang: <Zap size={20} />,
  smoke: <Eye size={20} />,
  claymore: <Shield size={20} />,
  stim: <Crosshair size={20} />,
  uav: <Radio size={20} />,
  airstrike: <Plane size={20} />,
};

// Mobile visible gadget quick bar (compact: 6 + airstrike)
const QUICK_GADGETS: GadgetId[] = ['frag', 'semtex', 'flashbang', 'smoke', 'stim', 'claymore', 'uav'];

export const TouchControls: React.FC<Props> = ({ engine, hud, isFullscreen, onToggleFullscreen, onToggleLandscape }) => {
  const knobRef = useRef<HTMLDivElement | null>(null);
  const joyIdRef = useRef<number | null>(null);
  const joyOriginRef = useRef({ x: 0, y: 0 });
  const lookIdRef = useRef<number | null>(null);
  const lookLastRef = useRef({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);
  const [joyCenter, setJoyCenter] = useState({ x: 92, y: window.innerHeight - 105 });

  useEffect(() => {
    const R = 54;
    const isUi = (t: Touch) => {
      const el = t.target as HTMLElement | null;
      return !!(el && el.closest('[data-ui-btn]'));
    };
    const onStart = (e: TouchEvent) => {
      if (engine.phase !== 'playing') return;
      let used = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (isUi(t)) continue;
        used = true;
        if (t.clientX < window.innerWidth * 0.42 && joyIdRef.current === null) {
          joyIdRef.current = t.identifier;
          joyOriginRef.current = { x: t.clientX, y: t.clientY };
          setJoyCenter({ x: t.clientX, y: t.clientY });
          setJoyActive(true);
          if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
        } else if (lookIdRef.current === null) {
          lookIdRef.current = t.identifier;
          lookLastRef.current = { x: t.clientX, y: t.clientY };
        }
      }
      if (used) e.preventDefault();
    };
    const onMove = (e: TouchEvent) => {
      if (engine.phase !== 'playing') return;
      let used = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === joyIdRef.current) {
          used = true;
          let dx = t.clientX - joyOriginRef.current.x, dy = t.clientY - joyOriginRef.current.y;
          const len = Math.hypot(dx, dy);
          if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
          if (knobRef.current) knobRef.current.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
          const nx = dx / R, ny = dy / R;
          engine.setTouchMove(nx, ny, Math.hypot(nx, ny) > 0.88 && ny < -0.45);
        } else if (t.identifier === lookIdRef.current) {
          used = true;
          const dx = t.clientX - lookLastRef.current.x, dy = t.clientY - lookLastRef.current.y;
          lookLastRef.current = { x: t.clientX, y: t.clientY };
          engine.addLook(dx * 1.25, dy * 1.25, true);
        }
      }
      if (used) e.preventDefault();
    };
    const onEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === joyIdRef.current) {
          joyIdRef.current = null;
          engine.setTouchMove(0, 0, false);
          setJoyActive(false);
          if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
        } else if (t.identifier === lookIdRef.current) lookIdRef.current = null;
      }
    };
    window.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      engine.setTouchMove(0, 0, false);
      engine.setFireHeld(false, true);
      engine.setAdsTarget(false);
    };
  }, [engine]);

  const bindBtn = (onDown: () => void, onUp?: () => void) => ({
    'data-ui-btn': 'true',
    onTouchStart: (e: React.TouchEvent) => { e.preventDefault(); e.stopPropagation(); onDown(); },
    onTouchEnd: (e: React.TouchEvent) => { e.preventDefault(); e.stopPropagation(); if (onUp) onUp(); },
    onTouchCancel: () => { if (onUp) onUp(); },
    onMouseDown: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onDown(); },
    onMouseUp: (e: React.MouseEvent) => { e.stopPropagation(); if (onUp) onUp(); },
  });

  const compact = window.innerHeight < 460;
  void isFullscreen;
  const btn = (size: number, opacity = 1) => ({
    width: size,
    height: size,
    opacity,
  });

  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none safe-pad" style={{ touchAction: 'none' }}>
      {/* Top-left mobile orientation & fullscreen controls */}
      <div className="pointer-events-auto absolute flex gap-1.5" style={{ left: 8, top: 8 }}>
        <div
          className="touch-btn !rounded-sm !w-8 !h-8"
          {...bindBtn(onToggleFullscreen)}
          title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
        >
          <Maximize size={15} />
        </div>
        <div
          className="touch-btn !rounded-sm !w-8 !h-8"
          {...bindBtn(onToggleLandscape)}
          title="Landscape Mode"
        >
          <Smartphone size={15} />
        </div>
      </div>

      {/* Floating Joystick */}
      <div
        className="absolute rounded-full"
        style={{
          width: 132, height: 132,
          left: joyActive ? joyCenter.x - 66 : 20,
          top: joyActive ? joyCenter.y - 66 : undefined,
          bottom: joyActive ? undefined : 16,
          opacity: joyActive ? 0.95 : 0.5,
          background: 'radial-gradient(circle, rgba(20,26,32,0.35) 40%, rgba(255,255,255,0.08) 100%)',
          border: '2px solid rgba(255,255,255,0.28)',
          boxShadow: 'inset 0 0 24px rgba(0,0,0,0.4)',
        }}
      >
        <div className="absolute left-1/2 top-1.5 -translate-x-1/2 w-1 h-3 rounded bg-amber-400/70" />
        <div
          ref={knobRef}
          className="absolute rounded-full"
          style={{
            width: 56, height: 56, left: 36, top: 36,
            background: 'radial-gradient(circle at 35% 30%, rgba(235,240,245,0.85), rgba(120,132,142,0.75))',
            border: '2px solid rgba(255,255,255,0.85)',
            boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
          }}
        />
      </div>

      {/* FIRE */}
      <div
        className={`touch-btn ${hud.isADS ? 'border-amber-300/70' : ''}`}
        style={{ position: 'absolute', right: 18, bottom: compact ? 18 : 24, ...btn(compact ? 78 : 88) }}
        {...bindBtn(() => engine.touchFirePress(), () => engine.setFireHeld(false, true))}
      >
        <Crosshair size={34} strokeWidth={2.2} />
        <span className="absolute bottom-1.5 text-[9px] font-bold tracking-widest">FIRE</span>
      </div>

      {/* ADS */}
      <div
        className={`touch-btn ${hud.isADS ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', right: compact ? 108 : 118, bottom: compact ? 14 : 20, ...btn(compact ? 56 : 64) }}
        {...bindBtn(() => engine.toggleAds())}
      >
        <Crosshair size={24} strokeWidth={2} />
        <span className="absolute bottom-0.5 text-[9px] font-bold tracking-wider">ADS</span>
      </div>

      {/* JUMP */}
      <div
        className="touch-btn"
        style={{ position: 'absolute', right: 24, bottom: compact ? 104 : 118, ...btn(compact ? 50 : 58) }}
        {...bindBtn(() => engine.triggerJump())}
      >
        <ArrowUp size={24} strokeWidth={2.4} />
        <span className="absolute bottom-0 text-[8px] font-bold tracking-wider">JUMP</span>
      </div>

      {/* RELOAD */}
      <div
        className={`touch-btn ${hud.reloading ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', right: compact ? 108 : 118, bottom: compact ? 88 : 98, ...btn(compact ? 48 : 54) }}
        {...bindBtn(() => engine.startReload())}
      >
        <RotateCcw size={21} strokeWidth={2.3} className={hud.reloading ? 'animate-spin' : ''} />
        <span className="absolute bottom-0 text-[9px] font-bold font-mono-num">{hud.weaponMag[hud.weaponIndex]}</span>
      </div>

      {/* CROUCH */}
      <div
        className={`touch-btn ${hud.isCrouching ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', left: 166, bottom: compact ? 14 : 20, ...btn(compact ? 48 : 56) }}
        {...bindBtn(() => engine.toggleCrouch())}
      >
        <ChevronDown size={22} strokeWidth={2.5} />
        <span className="absolute bottom-0 text-[8px] font-bold tracking-wider">CRCH</span>
      </div>

      {/* MELEE */}
      <div
        className="touch-btn"
        style={{ position: 'absolute', right: compact ? 80 : 90, bottom: compact ? 156 : 178, ...btn(compact ? 42 : 48) }}
        {...bindBtn(() => engine.triggerMelee())}
      >
        <Swords size={20} />
      </div>

      {/* Weapon quick bar (8 slots, horizontally scrollable feel in compact row) */}
      <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 flex gap-1" style={{ top: compact ? 62 : 70 }}>
        {WEAPONS.map((w, idx) => (
          <button
            key={w.id}
            type="button"
            data-ui-btn="true"
            onTouchStart={(e) => { e.preventDefault(); e.stopPropagation(); engine.switchWeapon(idx); }}
            onClick={(e) => { e.stopPropagation(); engine.switchWeapon(idx); }}
            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold tracking-wider backdrop-blur-sm ${
              hud.weaponIndex === idx
                ? 'bg-amber-500/90 text-black border-amber-200'
                : 'bg-black/55 text-white/85 border-white/20'
            }`}
          >
            {w.shortName}
          </button>
        ))}
      </div>

      {/* Gadget quick bar (bottom center-left above joystick) */}
      <div className="pointer-events-auto absolute flex gap-1" style={{ left: 160, bottom: compact ? 68 : 82 }}>
        {QUICK_GADGETS.map((g) => {
          const def = GADGETS.find((x) => x.id === g)!;
          const count = hud.gadgetCounts[g] || 0;
          return (
            <div
              key={g}
              className={`touch-btn !rounded-sm ${count <= 0 ? 'opacity-35' : ''}`}
              style={{ width: compact ? 34 : 40, height: compact ? 34 : 40 }}
              {...bindBtn(() => engine.useGadget(g))}
              title={def.name}
            >
              {GADGET_ICONS[g]}
              <span className="absolute -top-1 -right-1 bg-black/85 text-amber-300 text-[9px] font-bold rounded-full min-w-[15px] h-[15px] flex items-center justify-center border border-amber-400/50">
                {count}
              </span>
            </div>
          );
        })}
        {hud.streakReady && (
          <div
            className="touch-btn touch-btn-active !rounded-sm pulse-slow flex-col"
            style={{ width: compact ? 40 : 48, height: compact ? 34 : 40 }}
            {...bindBtn(() => engine.triggerAirstrike())}
          >
            <Plane size={18} />
            <span className="text-[7px] font-bold">STRIKE</span>
          </div>
        )}
      </div>
    </div>
  );
};
