import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, RotateCcw, ArrowUp, ChevronDown, Bomb, Swords, Plane, Zap, Sun, Syringe, Radar, Map as MapIcon, Target } from 'lucide-react';
import { GameEngine } from '../game/engine';
import { HudSnapshot, WEAPONS } from '../game/types';

interface Props {
  engine: GameEngine;
  hud: HudSnapshot;
}

export const TouchControls: React.FC<Props> = ({ engine, hud }) => {
  const knobRef = useRef<HTMLDivElement | null>(null);
  const joyIdRef = useRef<number | null>(null);
  const joyOriginRef = useRef({ x: 0, y: 0 });
  const lookIdRef = useRef<number | null>(null);
  const lookLastRef = useRef({ x: 0, y: 0 });
  const fireIdRef = useRef<number | null>(null);
  const fireLastRef = useRef({ x: 0, y: 0 });

  const [joyActive, setJoyActive] = useState(false);
  const [joyCenter, setJoyCenter] = useState<{ x: number; y: number }>(() => ({
    x: 92,
    y: window.innerHeight - 105,
  }));

  useEffect(() => {
    const R = 52;

    const isUi = (t: Touch) => {
      const el = t.target as HTMLElement | null;
      return !!(el && el.closest('[data-ui-btn]'));
    };

    const onTouchStart = (e: TouchEvent) => {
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

    const onTouchMove = (e: TouchEvent) => {
      if (engine.phase !== 'playing') return;
      let used = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === joyIdRef.current) {
          used = true;
          let dx = t.clientX - joyOriginRef.current.x;
          let dy = t.clientY - joyOriginRef.current.y;
          const len = Math.hypot(dx, dy);
          if (len > R) {
            dx = (dx / len) * R;
            dy = (dy / len) * R;
          }
          if (knobRef.current) {
            knobRef.current.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
          }
          const nx = dx / R, ny = dy / R;
          const mag = Math.hypot(nx, ny);
          engine.setTouchMove(nx, ny, mag > 0.88 && ny < -0.45);
        } else if (t.identifier === lookIdRef.current) {
          used = true;
          const dx = t.clientX - lookLastRef.current.x;
          const dy = t.clientY - lookLastRef.current.y;
          lookLastRef.current = { x: t.clientX, y: t.clientY };
          engine.addLook(dx * 1.25, dy * 1.25, true);
        }
      }
      if (used) e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === joyIdRef.current) {
          joyIdRef.current = null;
          engine.setTouchMove(0, 0, false);
          setJoyActive(false);
          if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
        } else if (t.identifier === lookIdRef.current) {
          lookIdRef.current = null;
        }
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      engine.setTouchMove(0, 0, false);
      engine.setFireHeld(false, true);
      engine.secondFireRelease();
      engine.setAdsTarget(false);
    };
  }, [engine]);

  const bindBtn = (onDown: () => void, onUp?: () => void) => ({
    'data-ui-btn': 'true',
    onTouchStart: (e: React.TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onDown();
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (onUp) onUp();
    },
    onTouchCancel: () => {
      if (onUp) onUp();
    },
    onMouseDown: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onDown();
    },
    onMouseUp: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (onUp) onUp();
    },
  });

  const sizeClass = 'touch-btn relative select-none';

  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none" style={{ touchAction: 'none' }}>
      {/* Joystick visual (moves to touch origin on left side, or sits at rest position) */}
      <div
        className="absolute rounded-full transition-opacity duration-150"
        style={{
          width: 136,
          height: 136,
          left: joyActive ? joyCenter.x - 68 : 22,
          top: joyActive ? joyCenter.y - 68 : undefined,
          bottom: joyActive ? undefined : 20,
          opacity: joyActive ? 0.95 : 0.52,
          background: 'radial-gradient(circle, rgba(20,26,32,0.35) 40%, rgba(255,255,255,0.08) 100%)',
          border: '2px solid rgba(255,255,255,0.28)',
          boxShadow: 'inset 0 0 24px rgba(0,0,0,0.4)',
        }}
      >
        {/* Forward tick */}
        <div className="absolute left-1/2 top-1.5 -translate-x-1/2 w-1 h-3 rounded bg-amber-400/70" />
        {/* Knob */}
        <div
          ref={knobRef}
          className="absolute rounded-full"
          style={{
            width: 58,
            height: 58,
            left: 37,
            top: 37,
            background: 'radial-gradient(circle at 35% 30%, rgba(235,240,245,0.85), rgba(120,132,142,0.75))',
            border: '2px solid rgba(255,255,255,0.85)',
            boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
          }}
        />
        <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] font-bold tracking-widest text-white/60">MOVE / SPRINT</div>
      </div>

      {/* FIRE button — hold to fire; drag while held to move aim */}
      <div
        data-ui-btn="true"
        className={`${sizeClass} ${hud.isADS ? 'border-amber-300/70' : ''}`}
        style={{
          position: 'absolute', right: 22, bottom: 26, width: 88, height: 88,
          border: '2px solid rgba(251, 191, 36, 0.5)',
          background: 'radial-gradient(circle at 50% 30%, rgba(88, 44, 12, 0.6), rgba(26, 13, 3, 0.65))',
          boxShadow: '0 4px 18px rgba(0,0,0,0.45), inset 0 2px 8px rgba(255,196,100,0.18)',
        }}
        onTouchStart={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const t = e.changedTouches[0];
          fireIdRef.current = t.identifier;
          fireLastRef.current = { x: t.clientX, y: t.clientY };
          engine.touchFirePress();
        }}
        onTouchMove={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const t = Array.from(e.changedTouches).find((tt) => tt.identifier === fireIdRef.current);
          if (!t) return;
          const dx = t.clientX - fireLastRef.current.x;
          const dy = t.clientY - fireLastRef.current.y;
          fireLastRef.current = { x: t.clientX, y: t.clientY };
          if (dx !== 0 || dy !== 0) engine.addLook(dx * 1.5, dy * 1.5, true);
        }}
        onTouchEnd={(e) => {
          e.preventDefault();
          e.stopPropagation();
          fireIdRef.current = null;
          engine.setFireHeld(false, true);
        }}
        onTouchCancel={() => {
          fireIdRef.current = null;
          engine.setFireHeld(false, true);
        }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          engine.touchFirePress();
        }}
        onMouseUp={(e) => {
          e.stopPropagation();
          engine.setFireHeld(false, true);
        }}
      >
        <Crosshair size={38} strokeWidth={2.2} className="text-white" />
        <span className="absolute bottom-2 text-[10px] font-bold tracking-widest text-white/80">FIRE</span>
      </div>

      {/* SECOND FIRE button — hold to aim down sights and fire */}
      <div
        className="touch-btn"
        style={{
          position: 'absolute',
          right: 138,
          bottom: 162,
          width: 56,
          height: 56,
          border: '1.5px solid rgba(251, 191, 36, 0.75)',
          background: 'radial-gradient(circle at 50% 40%, rgba(70, 44, 12, 0.65), rgba(24, 14, 4, 0.7))',
          boxShadow: '0 4px 16px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,196,100,0.25)',
        }}
        {...bindBtn(() => engine.secondFirePress(), () => engine.secondFireRelease())}
      >
        <Target size={24} strokeWidth={2.3} className="text-amber-300" />
        <span className="absolute bottom-1 text-[8px] font-bold tracking-wider text-amber-200/90">TRG</span>
      </div>

      {/* ADS button (toggle) */}
      <div
        className={`touch-btn ${hud.isADS ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', right: 124, bottom: 22, width: 64, height: 64 }}
        {...bindBtn(() => engine.toggleAds())}
      >
        <Crosshair size={28} strokeWidth={2} />
        <span className="absolute bottom-1 text-[9px] font-bold tracking-wider">ADS</span>
      </div>

      {/* JUMP */}
      <div
        className={sizeClass}
        style={{ position: 'absolute', right: 30, bottom: 126, width: 58, height: 58 }}
        {...bindBtn(() => engine.triggerJump())}
      >
        <ArrowUp size={28} strokeWidth={2.4} />
        <span className="absolute bottom-0.5 text-[8px] font-bold tracking-wider">JUMP</span>
      </div>

      {/* RELOAD */}
      <div
        className={`${sizeClass} ${hud.reloading ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', right: 124, bottom: 102, width: 54, height: 54 }}
        {...bindBtn(() => engine.startReload())}
      >
        <RotateCcw size={24} strokeWidth={2.3} className={hud.reloading ? 'animate-spin' : ''} />
        <span className="absolute bottom-0 text-[8px] font-bold tracking-wider">
          {hud.weaponMag[hud.weaponIndex]}
        </span>
      </div>

      {/* CROUCH toggle */}
      <div
        className={`touch-btn ${hud.isCrouching ? 'touch-btn-active' : ''}`}
        style={{ position: 'absolute', left: 172, bottom: 24, width: 56, height: 56 }}
        {...bindBtn(() => engine.toggleCrouch())}
      >
        <ChevronDown size={26} strokeWidth={2.5} />
        <span className="absolute bottom-0.5 text-[8px] font-bold tracking-wider">CRCH</span>
      </div>

      {/* GRENADE */}
      <div
        className={`touch-btn ${hud.grenades <= 0 ? 'opacity-40' : ''}`}
        style={{ position: 'absolute', right: 24, bottom: 194, width: 50, height: 50 }}
        {...bindBtn(() => engine.triggerGrenade())}
      >
        <Bomb size={23} />
        <span className="absolute -top-1 -right-1 bg-amber-500 text-black text-[11px] font-bold rounded-full w-5 h-5 flex items-center justify-center border border-black">
          {hud.grenades}
        </span>
      </div>

      {/* MELEE */}
      <div
        className={sizeClass}
        style={{ position: 'absolute', right: 84, bottom: 188, width: 48, height: 48 }}
        {...bindBtn(() => engine.triggerMelee())}
      >
        <Swords size={22} />
      </div>

      {/* Airstrike button when ready */}
      {hud.streakReady && (
        <div
          className="touch-btn touch-btn-active pulse-slow flex-col"
          style={{ position: 'absolute', left: 18, top: 158, width: 76, height: 76 }}
          {...bindBtn(() => engine.triggerAirstrike())}
        >
          <Plane size={30} className="text-white" />
          <span className="text-[9px] font-bold tracking-wider text-white mt-0.5">AIRSTRIKE</span>
        </div>
      )}

      {/* Loadout weapon switcher */}
      <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: 76 }}>
        {hud.slotWeapons.map((wi, slot) => (
          <button
            key={wi}
            type="button"
            data-ui-btn="true"
            onTouchStart={(e) => { e.preventDefault(); e.stopPropagation(); engine.switchSlot(slot); }}
            onClick={(e) => { e.stopPropagation(); engine.switchSlot(slot); }}
            className={`px-2 py-0.5 rounded border text-[11px] font-bold tracking-wider backdrop-blur-sm ${hud.weaponIndex === wi ? 'bg-amber-500/85 text-black border-amber-200' : 'bg-black/50 text-white/85 border-white/20'}`}
          >
            {WEAPONS[wi].shortName}
            <span className="ml-1 font-mono-num text-[10px] opacity-80">{hud.weaponMag[wi]}</span>
          </button>
        ))}
      </div>

      {/* Tactical gadget */}
      <div
        className={`touch-btn ${hud.gadgetUses <= 0 || hud.gadgetCooldown > 0 ? 'opacity-45' : ''}`}
        style={{ position: 'absolute', left: 244, bottom: 30, width: 54, height: 54 }}
        {...bindBtn(() => engine.triggerGadget())}
      >
        {hud.gadgetId === 'flashbang' ? <Sun size={24} /> : hud.gadgetId === 'stim' ? <Syringe size={24} /> : hud.gadgetId === 'uav' ? <Radar size={24} /> : <Crosshair size={24} />}
        <span className="absolute -top-1 -right-1 bg-cyan-400 text-black text-[11px] font-bold rounded-full w-5 h-5 flex items-center justify-center border border-black">{hud.gadgetUses}</span>
      </div>

      {/* Tactical map */}
      <div
        className="touch-btn"
        style={{ position: 'absolute', right: 108, top: 58, width: 40, height: 40 }}
        {...bindBtn(() => engine.toggleMap())}
      >
        <MapIcon size={18} />
      </div>

      {/* Small airstrike progress hint on touch when not ready */}
      {!hud.streakReady && hud.streak > 0 && (
        <div className="absolute left-4 flex items-center gap-1 text-amber-300/80 text-[11px] font-bold" style={{ top: 158 }}>
          <Zap size={13} /> {hud.streak}/5
        </div>
      )}
    </div>
  );
};
