import React, { useCallback, useEffect, useState } from 'react';
import { Maximize, Minimize, RotateCw, Smartphone } from 'lucide-react';

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
type OrientationLock = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };

export function useFullscreen() {
  const doc = document as FsDoc;
  const [isFs, setIsFs] = useState(!!(doc.fullscreenElement || doc.webkitFullscreenElement));
  const el = document.documentElement as FsEl;
  const supported = !!(el.requestFullscreen || el.webkitRequestFullscreen);

  useEffect(() => {
    const h = () => setIsFs(!!(doc.fullscreenElement || doc.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', h);
    document.addEventListener('webkitfullscreenchange', h);
    return () => {
      document.removeEventListener('fullscreenchange', h);
      document.removeEventListener('webkitfullscreenchange', h);
    };
  }, [doc]);

  const toggle = useCallback(async () => {
    try {
      if (!(doc.fullscreenElement || doc.webkitFullscreenElement)) {
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
        try { await (screen.orientation as OrientationLock).lock?.('landscape'); } catch { /* not supported / not allowed */ }
      } else {
        try { (screen.orientation as OrientationLock).unlock?.(); } catch { /* ignore */ }
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      }
    } catch { /* fullscreen blocked by the embedding page */ }
  }, [doc, el]);

  return { isFs, supported, toggle };
}

interface BtnProps {
  className?: string;
  label?: boolean;
  size?: number;
}

export const FullscreenButton: React.FC<BtnProps> = ({ className = '', label = false, size = 16 }) => {
  const { isFs, toggle, supported } = useFullscreen();
  if (!supported) return null;
  return (
    <button
      type="button"
      data-ui-btn="true"
      onClick={(e) => { e.stopPropagation(); void toggle(); }}
      onTouchStart={(e) => e.stopPropagation()}
      title={isFs ? 'Exit fullscreen' : 'Fullscreen (landscape)'}
      className={`pointer-events-auto flex items-center justify-center gap-1.5 rounded-sm border border-white/20 bg-black/55 hover:bg-white/15 text-white active:scale-95 ${label ? 'px-3 py-1.5' : 'w-10 h-10'} ${className}`}
    >
      {isFs ? <Minimize size={size} /> : <Maximize size={size} />}
      {label && <span className="text-xs font-display font-bold tracking-widest">{isFs ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}</span>}
    </button>
  );
};

export function usePortrait(): boolean {
  const get = () => window.innerHeight > window.innerWidth * 1.05;
  const [p, setP] = useState(get);
  useEffect(() => {
    const h = () => setP(get());
    window.addEventListener('resize', h);
    window.addEventListener('orientationchange', h);
    return () => { window.removeEventListener('resize', h); window.removeEventListener('orientationchange', h); };
  }, []);
  return p;
}

export const RotateOverlay: React.FC = () => {
  const { isFs, toggle, supported } = useFullscreen();
  return (
    <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col items-center justify-center text-center px-8">
      <div className="relative w-28 h-28 mb-6">
        <Smartphone size={96} className="absolute inset-0 m-auto text-amber-400 animate-[spin_3.2s_ease-in-out_infinite]" style={{ animationName: 'rotatePhone' }} />
      </div>
      <div className="font-display text-3xl font-extrabold tracking-[0.18em] text-white">ROTATE YOUR DEVICE</div>
      <p className="mt-2 text-sm font-tech tracking-wide text-zinc-300 max-w-xs">BLACKSITE is built for landscape. Turn your phone sideways for the full battlefield view and thumb controls.</p>
      {supported && (
        <button
          type="button"
          data-ui-btn="true"
          onClick={() => void toggle()}
          className="mt-6 px-6 py-3 bg-amber-500 text-black font-display text-lg font-extrabold tracking-widest rounded-sm flex items-center gap-2 active:scale-95"
        >
          <RotateCw size={18} /> {isFs ? 'FULLSCREEN ACTIVE' : 'ENTER FULLSCREEN LANDSCAPE'}
        </button>
      )}
    </div>
  );
};
