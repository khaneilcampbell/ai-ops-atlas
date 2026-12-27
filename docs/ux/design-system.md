# Atlas design system (ATLAS-UX-006)

Atlas keeps one look: cream and sage surfaces, deep forest green, restrained gold, serif headings,
system sans for everything else, and the 3D city underneath. This page is the standard new screens
follow. It extends what already exists instead of starting a second system:

| Topic | Where it lives |
|---|---|
| Tokens (colors, type, spacing, radii, shadows, focus, targets, motion) | `src/styles/tokens.css` |
| Drift check and automatic token swaps | `ops/design-consistency/` (README), runs on every PR |
| Token rules that fail a build | `src/styles/tokens.test.ts` |
| Screenshots and baselines | `docs/visual-testing.md` |
| What counts as "needs you" and how it is worded | `docs/ux/attention-model.md` |
| Daily review layout (headline, Act / Read) | `docs/ux/daily-review.md` |
| Where each feature lives | `docs/ux/navigation-architecture.md`, `src/lib/navPlan.ts` |

## Principles

1. **One Atlas.** Every screen uses the tokens and shared pieces below. A screen should be
   recognizable as Atlas with its title covered.
2. **Order of a screen.** Purpose (title and one line), the most important answer, the main
   action, supporting detail, then technical detail folded away.
3. **Truth first.** Zero, unknown and unavailable look different. "0" means checked and none;
   "Not set up", "Not reached" or "Not documented" means Atlas could not check. Never a guess.
4. **Plain words on owner screens.** Technical names (n8n ids, tables, keys) sit under a
   "Details" fold, not in headings.
5. **Same control, same behavior.** A button, tab or chip looks and responds the same in every
   section, by mouse, keyboard and touch.

## Tokens

Use `var(--token)`; never write a hex, `rgb()` or px size that a token already has.

- **Surfaces:** `--sage-50` page, `--white` card, `--sage-100/200` wells and lines, `--forest-*`
  for the dark chrome, `--ivory*` and `--glass*` for panels over the map.
- **Text:** `--ink` body, `--ink-2` secondary, `--ink-3` hints only (4.2:1 on `--sage-50`, so not
  for anything you must read at 11px), `--on-dark` / `--on-dark-2` on forest.
- **Status:** `--good`, `--warn`, `--bad`, `--unknown`. Status is never color alone: pair it with a
  word (`StatusWordChip`, `StatusPill`) or an icon.
- **Gold:** `--gold` for accents on dark surfaces; on light surfaces use `--gold-deep` for text
  and lines (gold is 1.9:1 on cream).
- **Type:** `--serif` headings, `--sans` text, `--mono` ids. Sizes `--text-3xs` (9px) to
  `--text-7xl` (34px). Body is `--text-md`/`--text-lg`; nothing smaller than `--text-xs` (11px)
  for text people need to read.
- **Spacing:** `--space-N` = N x 2px. **Radii:** `--radius` cards, `--radius-sm` controls,
  `--radius-pill` chips. **Shadow:** `--shadow` cards, `--glass-shadow` map panels.
- **Focus:** `--focus-color`, `--focus-width`, `--focus-offset`. Every focusable control shows a
  ring on `:focus-visible`.
- **Touch targets:** `--target-min` (24px, the WCAG 2.2 AA floor) everywhere; `--target-comfort`
  (44px) for anything tapped on iPhone.
- **Motion:** `--motion-fast` (hover), `--motion-base` (open and close), `--motion-slow` (progress).
  Every animation stops under `prefers-reduced-motion` (`src/lib/motion.ts` in React).

A deliberate one-off keeps its literal with a `design-ok: why` comment on the same line.
The 3D map and building interiors (`src/views/map3d`, `src/views/office`) are artwork with their own
materials and are outside these rules.

## Screen widths

Three widths, written in `tokens.css` and `src/lib/media.ts`:

| Name | Rule | Use |
|---|---|---|
| phone | `max-width: 760px` | iPhone layout (`mobile.css`, `PHONE_QUERY`) |
| narrow | `max-width: 1180px` | narrow Mac windows: side panels stack |
| wide | `min-width: 1601px` | iMac and large displays |

Every screen is checked at 390 and 1512 wide. No page scrolls sideways; long tab rows scroll inside
their own row.

## Shared pieces

Use these before writing a new one. If none fits, extend the closest one.

| Need | Use | Notes |
|---|---|---|
| Button | `.btn`, `.btn small`, `.btn primary`, `.btn ghost`, `.text-btn` | One primary per area |
| Card | `.card` | Title in serif, one answer first |
| Status | `StatusPill`, `StatusWordChip`, `HealthDot` (`src/components/bits.tsx`) | Word plus color |
| Tabs | `role="tablist"` with `role="tab"` buttons, `.section-tabs` for section level | Arrow keys move |
| Dialog / drawer | `role="dialog"`, `aria-modal`, Escape closes, focus returns to the opener | |
| Empty state | `Empty` (`src/views/business/parts.tsx`) or `.empty` | Says what is missing and what to do |
| Copyable value | `CopyValue`, `CopyButton` | |
| Times | `src/lib/timezone.ts` | Never format dates by hand |

## Accessibility

Target: WCAG 2.2 AA where it applies. Atlas does not claim compliance until each item below has
evidence (automated check plus a manual pass with VoiceOver and the keyboard).

- Every button, link, tab and input has a name people can read or hear (text, `aria-label`, or a
  `<label>`). Icon-only and avatar buttons need `aria-label`.
- Text contrast 4.5:1 (3:1 for 18px+ or bold 14px+); focus rings and control borders 3:1.
- Keyboard: everything reachable with Tab, in reading order; Escape closes overlays.
- Status changes that matter (a run finished, an approval sent) are announced with `role="status"`.
- Targets at least `--target-min`; aim for `--target-comfort` on iPhone.

## Data displays

- Every number says what it counts and its unit, and when it was last read ("as of 9:40 AM").
- Zero, unknown and stale are different: stale data is labeled, unknown shows "Not reached".
- Charts use `--good`/`--warn`/`--bad`/`--unknown` plus a label, never color alone, and only for
  numbers Atlas actually records.

## New features

1. Use tokens and the shared pieces above; no new hard-coded colors or sizes.
2. Follow the screen order and truth rules.
3. Name every control; check keyboard and focus.
4. Screenshots at 390 and 1512 wide, before and after (`docs/visual-testing.md`).
5. The Design Consistency check on the pull request shows no new drift.

## Roadmap (UX-006)

| Step | What | Visible change | Status |
|---|---|---|---|
| 006A | Token audit and standard: exact swaps, focus/target/motion tokens, width standard, token test | No | This PR |
| 006C | Names for unnamed controls (Agents avatars, Mission Control, Settings), focus ring contrast | Names: no; ring: small | Next |
| 006B | One button, card, chip and tab family; fold look-alike classes into them | Yes, needs a pick | Needs mockups |
| 006E | One loading, empty, error, unavailable, stale component | Yes, needs a pick | Needs mockups |
| 006D | Fold the other 23 screen widths into these three; 24px targets on Projects and Intel > Activity | Small | After 006B |
| 006F | Chart and metric standard (labels, units, freshness) | Yes, needs a pick | Needs mockups |
| 006G | Fail the build on new drift, not just warn | No | After 006B |
