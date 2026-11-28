# Motion

Subtle, Apple-like motion: fast, calm, eases out, never bounces, never slows the user down.
CSS lives in the `MOTION` section at the end of `src/index.css`; JS helpers in `src/lib/motion.ts`
and `src/lib/useSwipeToDismiss.tsx`.

## Tokens (`:root`)

| Token | Value | Use |
|---|---|---|
| `--m-ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | default for everything |
| `--m-ease-spring` | `cubic-bezier(0.32, 0.72, 0, 1)` | sheets, spring-back (iOS sheet curve) |
| `--m-ease-inout` | `cubic-bezier(0.45, 0, 0.25, 1)` | value morphs that start and stop on screen |
| `--m-fast` / `--m-base` / `--m-slow` | 140 / 240 / 380 ms | press / most enters / sheets |
| `--m-exit` | 200 ms | every exit (equals `M_EXIT_MS`) |

## Global behaviour (no class needed)

- `button:not(:disabled)`, `[role=button]`, `a[href]` scale to 0.97 on `:active` (via the `scale`
  property, so an inline `transform` is kept). Low specificity (`:where`, `@layer base`): inline
  styles, existing classes and Tailwind utilities win. If an element has its own inline
  `transition`, the scale still happens but snaps.
- `.m-nopress` on an element or any ancestor opts out (use it on big full-width rows/cards, where
  3% shrink is a visible jump, and on drag handles). Labels never get press feedback.
- `.m-press`: stronger press (0.95) for small pills, icon buttons, primary buttons.
- `.m-hover`: subtle brightness on hover, only on devices that truly hover. Write any own hover
  styles inside `@media (hover: hover)` too, otherwise they stick after a tap on touch screens.
- `:focus-visible` ring: 2px `--tow-gold` outline, offset 2px (outline, so no layout shift). Text
  inputs are excluded.
- No global `scroll-behavior: smooth`: code restores scroll positions and needs instant jumps.

## Classes

| Class | Enter | Exit (`data-closing`) |
|---|---|---|
| `m-backdrop` | fade in, base | fade out |
| `m-sheet` | slide up from 100% of own height, slow, spring | slide down |
| `m-dialog` | opacity 0, scale .96, 8px down → rest, base | reverse |
| `m-layer` | opacity 0, 28px from right → rest, 320 ms | reverse |
| `m-rise` | opacity 0, 8px down → rest, base | reverse |
| `m-fade` | opacity only, base | fade out |
| `m-stagger` | direct children rise, +30 ms each for children 2-10 (max 270 ms), 11+ no delay | none |
| `m-pop` | one-shot pulse 1 → 1.08 → 1, 260 ms. Re-key the element to replay: `<span key={value} className="m-pop">`. A plain inline `<span>` cannot be scaled: give it `display: inline-block` unless it is a flex or grid item | none |
| `m-collapse` | height open/close, see below | |
| `m-vt-chrome`, `m-vt-chrome-2` | keep chrome out of view transitions, see below | |

All exits last exactly 200 ms and disable pointer events on the closing element.

### m-collapse (disclosure)

```tsx
<div className="m-collapse" data-open={open ? '' : undefined}>
  <div className="m-collapse-inner">{/* content, padding goes INSIDE this or deeper */}</div>
</div>
```

- Exactly two levels: the outer gets `m-collapse` + `data-open`, the single direct child gets
  `m-collapse-inner`. Put padding/margins on the inner's children, not on the outer (padding on the
  outer stays visible when collapsed).
- `data-open="false"` counts as closed, so `data-open={open}` is also fine.
- Keep the content mounted; the class animates height via `grid-template-rows: 0fr → 1fr`. Closed
  content is `visibility: hidden` (not tabbable, not read out).
- If the content is expensive, it may be rendered only while open, but then there is no close
  animation.

## Hooks

### `useExit(onClose, { open?, ms? })` → `{ closing, close, exitProps }`

Call `close()` instead of `onClose()` from every close button, backdrop tap and Escape. It renders
`data-closing` (spread `{...exitProps}` on the backdrop and the panel), waits 200 ms, then calls
`onClose` (immediately under reduced motion). Idempotent. For a component that stays mounted with
an `open`/id flag (`if (!ruleId) return null`), pass `{ open: ruleId !== null }` so closing resets
when it reopens. A close done by the parent directly (e.g. `useBackClose`, route change) has no
exit animation; that is acceptable.

### `useSwipeToDismiss(onClose)` → `{ handleProps, sheetStyle, backdropStyle, dragging }`

Same call shape as before. Follows the finger, rubber-bands upward, dismisses past 90 px or on a
downward fling (> 0.5 px/ms), slides the sheet out (200 ms) and then calls `onClose`. Because the
swipe already animates the sheet out, pass it the plain `onClose`, NOT `close` from `useExit`.
`backdropStyle` may only go on a scrim that is a sibling of the sheet.

### Recommended sheet pattern (useExit + useSwipeToDismiss)

```tsx
const { close, exitProps } = useExit(onClose, { open: ruleId !== null });
const { handleProps, sheetStyle, backdropStyle } = useSwipeToDismiss(onClose); // swipe animates itself
if (!ruleId) return null;
return createPortal(
  <div style={{ position: 'fixed', inset: 0, zIndex: 95, display: 'flex', alignItems: 'flex-end' }}>
    <div className="m-backdrop" {...exitProps} onClick={close}
      style={{ position: 'absolute', inset: 0, background: 'rgba(30,20,8,0.5)', ...backdropStyle }} />
    <div className="m-sheet" {...exitProps} style={{ position: 'relative', /* panel styles */ ...sheetStyle }}>
      <DragHandle {...handleProps} />
      <button onClick={close} aria-label="Close">×</button>
    </div>
  </div>,
  document.body,
);
```

The scrim is a sibling (not the wrapper) so dimming it does not fade the sheet; the sheet needs
`position: relative` to paint above the absolutely positioned scrim. If you keep the old structure
(scrim colour on the wrapper that contains the sheet), put `m-backdrop` + exitProps on the wrapper,
`m-sheet` + exitProps on the panel, and simply ignore `backdropStyle`. For a sheet that becomes a
centred dialog on wide screens: `className={wide ? 'm-dialog' : 'm-sheet'}`.

### `withViewTransition(update, kind?)`

Runs `update` inside `document.startViewTransition` (with `flushSync`). Kinds: `tab` (main tab
switch, 180 ms cross-fade + 6 px rise), `push` (going deeper), `pop` (going back), `fade`
(default). Falls back to a plain `update()` when unsupported, reduced motion, hidden document, or a
transition is already running.

- `update` runs ASYNCHRONOUSLY (about one frame later) when a transition happens. Put scroll
  restoration / focus inside `update` or in an effect, never on the next line.
- Only for user-caused navigation, never for data refreshes or timers.
- During the transition (max 280 ms) the page does not receive taps; keep it to navigation.
- Chrome that must not cross-fade (bottom tab bar, nav rail, header): add `m-vt-chrome`. A
  view-transition-name must be unique in the document or the browser aborts the transition, so a
  second piece of chrome gets `m-vt-chrome-2`, and never put these classes on list items or on
  something rendered twice (e.g. both a mobile and a desktop nav mounted at once; hide with
  conditional rendering, `display: none` elements are ignored).

### `cx(...parts)`

`cx('m-sheet', wide && 'm-dialog')` joins truthy class names.

## Pitfalls (read before applying)

1. **Enter animations use `animation-fill-mode: backwards`, never `forwards`/`both`.** An
   animation value beats inline styles; a forwards fill would keep overriding the sheet's inline
   `transform` from swipe-to-dismiss forever and break dragging. Exits (under `[data-closing]`) do
   use `forwards` so the element stays hidden until React unmounts it. If you write a new
   animation, follow the same rule.
2. **Transforms break `position: fixed` descendants.** Any `transform`/`translate`/`scale` on an
   ancestor (even only while animating) makes fixed descendants position relative to that ancestor
   instead of the viewport. So `m-rise`, `m-layer`, `m-dialog`, `m-sheet`, `m-stagger` and `m-pop`
   go only on elements that contain no fixed-position descendants (overlays, toasts, nested sheets,
   pickers). Fixed overlays should be portalled to `<body>` anyway. **`m-fade` (opacity only) is
   the safe choice for page-level containers.**
3. No permanent `will-change`. No animated `filter: blur` on large surfaces (jank on mid-range
   Android).
4. Animate only `opacity` and `transform`/`translate`/`scale`. Never width/height/top/left/margin.
   The one exception is `m-collapse`.
5. Classes animate the individual `translate`/`scale` properties, so they compose with an inline
   `transform` (e.g. `translate(-50%, -50%)` centring) instead of replacing it. Browsers without
   these properties (Chrome < 104, Safari < 14.1) still get the opacity part.
6. Do not put `m-*` enter classes on elements that re-mount on every render (unstable `key`, a
   component defined inside another component): they would replay constantly.
7. Under `prefers-reduced-motion: reduce` there is no movement: enters become a 120 ms fade, exits
   and pops are off, the hooks skip their waits, view transitions are skipped.

## Found while applying (28-11-2026)

- **`view-transition-name` makes the chrome a stacking context.** A `position: fixed` popover rendered inside the tab bar or nav rail can end up underneath page content. Portal such a popover to `<body>`.
- **No view transition inside a full-screen layer that covers the chrome.** During a transition the chrome snapshot is drawn on top of everything, so the tab bar would flash over the layer. Inside such layers (the Tactics page) use `m-layer` / `m-fade`.
- **A view transition swallows taps while it runs.** Do not use one on controls that are tapped in quick succession (Advance in the turn companion, the me/opponent switch at the table).
- **`.m-nopress` also switches off the global colour transition.** A selectable full-width row needs its own inline `transition` on background and border.
