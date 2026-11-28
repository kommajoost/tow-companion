import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { M_EXIT_MS, prefersReducedMotion } from './motion';

// Bottom-sheet "swipe down from the top to dismiss" gesture. Returns:
//  - handleProps: touch handlers to put on a top grab area (the DragHandle), so dragging there (not
//    the scrollable body) drives the dismiss.
//  - sheetStyle: a translateY that follows the finger; spread onto the sheet element.
//  - backdropStyle (optional): opacity that dims the scrim as the sheet is pulled down. Only use it
//    on a scrim that is a SIBLING of the sheet; on a wrapper that contains the sheet it would fade
//    the sheet too.
//  - dragging (optional): true while the finger is down.
// Releasing past DISMISS_PX or flinging down faster than FLING_PX_PER_MS slides the sheet out and
// then calls onClose; otherwise it springs back.

const DISMISS_PX = 90;
const FLING_PX_PER_MS = 0.5;
const FLING_MIN_PX = 12; // a fling must still travel a little, so a tap-jitter never dismisses
const RUBBER_FACTOR = 0.2;
const RUBBER_MAX_PX = 12;
const DIM_RANGE_PX = 400; // drag distance over which the scrim dims to its minimum
const DIM_MIN = 0.4;
const SAMPLE_WINDOW_MS = 100;

type Phase = 'idle' | 'drag' | 'dismiss';
type Sample = { y: number; t: number };

// Upward drags get a soft rubber band: slope RUBBER_FACTOR at the start, approaching RUBBER_MAX_PX.
function rubber(raw: number): number {
  if (raw >= 0) return raw;
  return -RUBBER_MAX_PX * (1 - Math.exp((raw * RUBBER_FACTOR) / RUBBER_MAX_PX));
}

export function useSwipeToDismiss(onClose: () => void) {
  const start = useRef<number | null>(null);
  const cur = useRef(0); // latest offset, read synchronously on release (no stale-state batching)
  const samples = useRef<Sample[]>([]);
  const phaseRef = useRef<Phase>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  const [dy, setDy] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(
    () => () => {
      if (timer.current != null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const reset = () => {
    start.current = null;
    cur.current = 0;
    samples.current = [];
    go('idle');
    setDy(0);
  };

  const finishDismiss = () => {
    timer.current = null;
    // Reset first: batched with whatever onClose does, so an unmounting sheet never flashes back,
    // and one that stays mounted (open-flag pattern) starts fresh next time.
    reset();
    onCloseRef.current();
  };

  const release = (cancelled: boolean, now: number) => {
    if (start.current == null) return;
    const d = cur.current;
    const s = samples.current;
    let v = 0;
    if (s.length >= 2) {
      const last = s[s.length - 1];
      const first = s[0];
      const dt = last.t - first.t;
      // A finger that stopped before lifting is not a fling.
      if (dt > 0 && now - last.t < SAMPLE_WINDOW_MS) v = (last.y - first.y) / dt;
    }
    start.current = null;
    samples.current = [];
    const dismiss = !cancelled && (d > DISMISS_PX || (v > FLING_PX_PER_MS && d > FLING_MIN_PX));
    if (!dismiss) {
      cur.current = 0;
      go('idle');
      setDy(0);
      return;
    }
    if (prefersReducedMotion()) {
      finishDismiss();
      return;
    }
    go('dismiss');
    timer.current = setTimeout(finishDismiss, M_EXIT_MS);
  };

  const handleProps = {
    onTouchStart: (e: React.TouchEvent) => {
      if (phaseRef.current === 'dismiss') return; // already on its way out
      const y = e.touches[0].clientY;
      start.current = y;
      cur.current = 0;
      samples.current = [{ y, t: e.timeStamp }];
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (start.current == null) return;
      const y = e.touches[0].clientY;
      const t = e.timeStamp;
      const s = samples.current;
      s.push({ y, t });
      while (s.length > 2 && t - s[0].t > SAMPLE_WINDOW_MS) s.shift();
      cur.current = rubber(y - start.current);
      if (phaseRef.current !== 'drag') go('drag');
      setDy(cur.current);
    },
    onTouchEnd: (e: React.TouchEvent) => release(false, e.timeStamp),
    onTouchCancel: (e: React.TouchEvent) => release(true, e.timeStamp),
  };

  let sheetStyle: React.CSSProperties;
  let backdropStyle: React.CSSProperties;
  if (phase === 'drag') {
    sheetStyle = { transform: `translateY(${dy}px)`, transition: 'none' };
    const dim = 1 - (1 - DIM_MIN) * Math.min(1, Math.max(0, dy) / DIM_RANGE_PX);
    backdropStyle = { opacity: dim, transition: 'none' };
  } else if (phase === 'dismiss') {
    sheetStyle = { transform: 'translateY(100%)', transition: `transform ${M_EXIT_MS}ms var(--m-ease-out)` };
    backdropStyle = { opacity: 0, transition: `opacity ${M_EXIT_MS}ms var(--m-ease-out)` };
  } else {
    // Idle doubles as the spring-back after a cancelled drag.
    sheetStyle = { transition: 'transform var(--m-base) var(--m-ease-spring)' };
    backdropStyle = { transition: 'opacity var(--m-base) var(--m-ease-out)' };
  }

  return { handleProps, sheetStyle, backdropStyle, dragging: phase === 'drag' };
}

// The grab bar shown at the top of a bottom sheet. Spread the hook's handleProps onto it.
export function DragHandle(props: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '7px 0 3px', cursor: 'grab', touchAction: 'none', flexShrink: 0 }}
    >
      <div style={{ width: 38, height: 4, borderRadius: 99, background: 'var(--tow-line-strong)' }} />
    </div>
  );
}
