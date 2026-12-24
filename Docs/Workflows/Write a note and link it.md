# Write a note and link it

_Status: **Proposal**. Domain: Editor. Last mapped: 2026-12-24._

- **Goal:** write a launch note and connect it to pricing.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Click New note. `Untitled.md` starts with the title selected (D-113).
  2. Type `Launch plan`. The file becomes `Launch plan.md` (D-110).
  3. Type `# Launch plan` and format with the rich editor (D-64).
  4. Add `tags: [launch]` in the properties panel or raw front matter (D-111, D-63).
  5. Type `[Pricing]` and pick `Pricing.md`. Agent OS writes a standard Markdown link (D-62).
  6. Rename `Pricing.md` to `Prices.md`. The link updates (D-62, D-94).
- **What good looks like:** the note opens in Agent OS and VS Code; the link works in both; the tag shows in views (D-36).
- **Example:** Maya writes `Launch plan.md`, links `Pricing.md`, then renames it to `Prices.md`. The link in `Launch plan.md` now points to `Prices.md`.
- **Decisions:** D-36, D-62, D-63, D-64, D-94, D-110, D-111, D-113.
