# Add a screenshot to a note

_Status: **Proposal**. Domain: Editor. Last mapped: 2026-12-24._

- **Goal:** attach a screenshot to a note so it shows in any editor.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Paste the image into `Launch plan.md`. By default Agent OS saves `attachments/launch-plan-1.png` at the top of the folder that holds the note and writes `![Screenshot](attachments/launch-plan-1.png)` (D-68, D-99).
  2. Resize, crop or compress it on insert if needed (D-76).
  3. Open the folder in VS Code to see the same image (D-68).
- **What good looks like:** the file stays in the workspace folder and moves with it.
- **Example:** Maya pastes a dashboard screenshot. It shows in Agent OS and in any Markdown editor.
- **Decisions:** D-68, D-76, D-99.
