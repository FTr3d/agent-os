# Notes mockup

The Notes mockup comes **before** any code changes to Notes or other surfaces.

- **Why it comes first.** The owner says the current build is unusable for daily
  notes: it "feels and looks horrible". v0.1.0 comes when the app is navigable
  enough to use for daily notes ("the day i somewhat can navigate it we move to
  version 0.1.0"). The mockup is where the UX bar is met.
- **Apart from production.** The mockup lives apart from the production app.
  It is not a route in the shipped app.
- **Scope.** The scope comes from
  [Domains/Notes/Notes.md](../../Domains/Notes/Notes.md): the scope rule
  (everything people do in Word, Notion, Obsidian and other note/file/text
  editors), fast Markdown typing, `[` link autocomplete with a note list, the
  quality-of-life checklist, responsive at every width, complete keyboard paths,
  built-in sample data and opening the user's own folder, split panes tested
  here first. The session history tab is left out.
- **File and link rules.** Native files are what they are; links become path
  routes; Markdown links stay usable wikilinks in Obsidian; `.txt` links work
  inside Agent OS; no permanent label; one-time notice for file types whose
  links do not resolve outside Agent OS.
- **Visual reference.** `docs/Screens/Notes/Reference.png` is a slot only. Add
  the image when the mockup is approved.
- **Status.** Not built yet. Idea.

When the mockup is approved, record the choices in
[Decisions.md](../../Decisions.md) and update the Notes doc.
