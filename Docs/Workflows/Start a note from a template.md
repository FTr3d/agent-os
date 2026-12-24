# Start a note from a template

_Status: **Proposal**. Domain: Editor. Last mapped: 2026-12-24._

- **Goal:** start a meeting note with the same fields every time.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Set a template folder or pick `templates/meeting.md` as a template (D-69).
  2. Pick the template from a note menu or command (D-97).
  3. Agent OS copies it into the target folder and fills placeholders like `{{title}}` and `{{date}}` (D-69, D-97).
  4. Fill fields in front matter (D-38).
  5. Open a second note beside it in a split pane (D-65).
- **What good looks like:** templates are plain files that any editor can change, and picking one takes a moment.
- **Example:** Maya picks `meeting.md` and gets `Meetings/Sync.md` with `date` and `tags: [meeting]` at the top. `{{title}}` becomes `Sync` and `{{date}}` becomes `2026-12-23` (D-97).
- **Decisions:** D-38, D-65, D-69, D-97.
