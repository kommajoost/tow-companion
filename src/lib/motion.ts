import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

// Motion helpers. CSS side lives in the "MOTION" section of src/index.css; usage + pitfalls in
// docs/motion.md.

/** Must equal --m-exit in index.css: every exit animation lasts exactly this long. */
export const M_EXIT_MS = 200;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Exit animation helper. `close()` sets closing=true (so the caller renders data-closing on the
 *  backdrop + panel via exitProps), then calls onClose after M_EXIT_MS (immediately under reduced
 *  motion). Idempotent: calling close() twice calls onClose once. If the component stays mounted
 *  with an `open` flag, pass `open`; closing resets to false whenever `open` becomes true again.
 *  Cleans its timer on unmount. onClose is always read from a ref (latest version). */
export function useExit(
  onClose: () => void,
  opts?: { open?: boolean; ms?: number },
): {
  closing: boolean;
  close: () => void;
  exitProps: { 'data-closing'?: '' };
} {
  const open = opts?.open;
  const ms = opts?.ms ?? M_EXIT_MS;
  const [closing, setClosing] = useState(false);
  const onCloseRef = useRef(onClose);
  // Ref, not state: the idempotency check must see a second close() in the same tick.
  const closingRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  // Layout effect: a re-opened sheet must not paint one frame with data-closing still set.
  useLayoutEffect(() => {
    if (open === undefined) return;
    // Closed by the parent while our exit was still pending (hardware Back during the 200 ms): drop
    // the pending onClose, otherwise it would fire a second time on an overlay that is already gone
    // (a stack-popping onClose would pop twice).
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
    if (!open) return;
    // Re-opened: forget the previous close so the next one animates again.
    closingRef.current = false;
    setClosing(false);
  }, [open]);

  useEffect(
    () => () => {
      if (timer.current != null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    if (ms <= 0 || prefersReducedMotion()) {
      onCloseRef.current();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      onCloseRef.current();
    }, ms);
  }, [ms]);

  return { closing, close, exitProps: closing ? { 'data-closing': '' } : {} };
}

export type VtKind = 'tab' | 'push' | 'pop' | 'fade';

// Own structural type: the DOM lib declares startViewTransition as always present, which is not
// true at runtime (older Safari / Firefox, in-app webviews).
interface ViewTransitionLike {
  finished: Promise<unknown>;
  ready: Promise<unknown>;
  updateCallbackDone: Promise<unknown>;
  skipTransition(): void;
}
type StartViewTransition = (callback: () => void) => ViewTransitionLike;

let running: { t: ViewTransitionLike; flush: () => void } | null = null;

function noop() {}

/** Runs a state update inside document.startViewTransition (with react-dom flushSync inside the
 *  callback so the DOM is updated synchronously). Falls back to calling update() directly when the
 *  API is missing, under reduced motion, when the document is hidden, or when another transition
 *  started by this helper is still running (then: skip the running one's animation via
 *  transition.skipTransition() and just run update). Never throws: wrap in try/catch and fall back
 *  to update(). Removes data-vt when the transition finishes (finished promise, both resolve and reject).
 *
 *  NOTE: inside a transition the browser calls `update` asynchronously (after it has captured the
 *  old frame, ~1 frame later). Anything that depends on the new state (scroll restore, focus) must
 *  happen inside `update` or in an effect, not on the line after this call. */
export function withViewTransition(update: () => void, kind: VtKind = 'fade'): void {
  if (typeof document === 'undefined') {
    update();
    return;
  }
  const doc = document as unknown as { startViewTransition?: unknown };
  const start = typeof doc.startViewTransition === 'function'
    ? (doc.startViewTransition as StartViewTransition).bind(document)
    : null;

  if (running) {
    // A new navigation during a running transition: finish the previous update first (its callback
    // may not have run yet; the browser would otherwise run it AFTER ours and undo our state), then
    // drop the animation and apply this update directly.
    const prev = running;
    running = null;
    try {
      prev.flush();
    } catch (e) {
      console.error(e);
    }
    try {
      prev.t.skipTransition();
    } catch {
      /* already finished */
    }
    update();
    return;
  }

  if (!start || prefersReducedMotion() || document.visibilityState === 'hidden') {
    update();
    return;
  }

  const root = document.documentElement;
  let called = false;
  const flush = () => {
    if (called) return;
    called = true;
    flushSync(update);
  };

  try {
    root.dataset.vt = kind;
    const t = start(flush);
    const entry = { t, flush };
    running = entry;
    const done = () => {
      if (running === entry) running = null;
      // A newer transition may own data-vt by now; only clear it when nothing is running.
      if (!running) delete root.dataset.vt;
    };
    t.finished.then(done, done);
    t.ready.catch(noop); // rejects when skipped or aborted; not an error for us
    t.updateCallbackDone.catch((e: unknown) => console.error(e));
  } catch {
    running = null;
    delete root.dataset.vt;
    if (!called) {
      called = true;
      update();
    }
  }
}

/** Joins class names, skipping falsy values. Tiny helper so components can write cx('m-sheet', x && 'y'). */
export function cx(...parts: (string | false | null | undefined)[]): string {
  let out = '';
  for (const p of parts) {
    if (p) out = out ? `${out} ${p}` : p;
  }
  return out;
}
