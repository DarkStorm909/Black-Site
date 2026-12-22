import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { GameEngine } from '../game/engine';
import type { HudSnapshot } from '../game/types';
import { MAPS, MapId } from '../game/content';

interface Props {
  engine: GameEngine | null;
  hud: HudSnapshot;
}

export const TacticalMap: React.FC<Props> = ({ engine, hud }) => {
  useEffect(() => () => engine?.setMapCanvas(null), [engine]);
  const map = MAPS[hud.mapId as MapId];
  return (
    <div data-ui-btn="true" className="pointer-events-auto fixed inset-0 z-[35] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3" onMouseDown={(e) => e.stopPropagation()}>
      <div className="relative flex flex-col sm:flex-row gap-4 items-stretch max-h-full">
        <div className="relative rounded-sm border border-amber-400/40 overflow-hidden shadow-[0_0_60px_rgba(0,0,0,0.8)] bg-black" style={{ width: 'min(84vh, 62vw)', height: 'min(84vh, 62vw)' }}>
          <canvas ref={(n) => engine?.setMapCanvas(n)} width={900} height={900} className="w-full h-full block" />
        </div>
        <div className="w-64 hidden md:flex flex-col gap-3 text-zinc-200">
          <div>
            <div className="text-[10px] font-tech tracking-[0.3em] text-amber-400">TACTICAL MAP</div>
            <div className="font-display text-2xl font-extrabold tracking-wider text-white leading-tight">{map?.name}</div>
            <div className="text-xs font-tech text-zinc-400">{map?.region}</div>
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">{map?.description}</p>
          <div className="space-y-1.5 text-[11px] font-tech tracking-wide">
            <div className="flex items-center gap-2"><span className="w-3 h-3 bg-white rotate-0" />YOU</div>
            <div className="flex items-center gap-2"><span className="w-3 h-3 bg-red-500 rotate-45" />HOSTILE {hud.uavActive ? '(UAV ACTIVE)' : '(NEARBY ONLY)'}</div>
            <div className="flex items-center gap-2"><span className="w-3 h-3 bg-sky-400" />SUPPLY CRATE</div>
            <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-orange-500" />EXPLOSIVE BARREL</div>
            <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-cyan-400" />SENTRY</div>
          </div>
          {hud.zoneName && <div className="mt-auto text-[11px] font-tech tracking-widest text-amber-300">CURRENT: {hud.zoneName}</div>}
        </div>
        <button type="button" data-ui-btn="true" onClick={() => engine?.toggleMap()} className="absolute -top-1 -right-1 sm:top-0 sm:right-0 w-9 h-9 rounded-sm bg-black/80 border border-white/30 text-white flex items-center justify-center hover:bg-white/15"><X size={18} /></button>
      </div>
    </div>
  );
};
