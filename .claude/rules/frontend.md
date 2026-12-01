---
paths:
  - "src/**/*.tsx"
  - "src/styles/**"
  - "src/components/**"
---
# UI conventions

- Colors, spacing and type come from `src/styles/tokens.css`. No new hard-coded colors; the Design
  Consistency agent (`ops/design-consistency/`) flags drift on every PR.
- Every view works at desktop (1512 wide) and iPhone (390 wide); phones hide some nav under More.
- Show only what is verified. Unknown values say "Not documented" or "Not set up", never a guess.
- Use the time zone helper in `src/lib/timezone.ts` and the copy helpers in `src/components/` for
  selectable values.
- Anything on screen needs before/after screenshots at both widths (`docs/visual-testing.md`).
  Add the `visual` label to the PR to run the screenshot checks on GitHub; they also run nightly.
