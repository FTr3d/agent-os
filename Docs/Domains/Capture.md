# Capture

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-21._

## What it is

**Decided.** Capture includes all three ways from the start (D-72): quick capture everywhere (desktop, mobile, a browser right-click or share sheet, and a global shortcut; text, a link or an image lands in `inbox/` as a note with a captured date); a full web clipper that saves a whole page or a selection as Markdown with templates and tags; and voice notes and document scans turned into notes.

Captured notes are real files in the workspace folder (D-13), and fields live in front matter (D-38). Mobile adds quick capture (D-54).

## What it is not

- Not one input only. Quick capture, the web clipper, voice and scan are all included (D-72).
- Not a separate store. Captured notes are real files in `inbox/` (D-72, D-13).
- Not locked to one device. Quick capture works on desktop, mobile and the browser (D-72).

## How people work in it

### Workflow: Capture a link on the phone (Proposal)

- **Goal:** save a recipe link for later without opening the laptop.
- **Steps:** share the link from the phone to Agent OS; Agent OS saves `inbox/2026-12-21-recipe.md` with the link and `captured: 2026-12-21` in front matter (D-72, D-38); later, open it on the laptop and move it into `recipes/` (D-62 links work).
- **What good looks like:** capture takes seconds, and the note is a real file ready to sort later.
- **Example:** Maya shares a link to a recipe. `inbox/2026-12-21-recipe.md` appears on her laptop.

### Workflow: Clip a web page (Proposal)

- **Goal:** save an article with its main text and tags.
- **Steps:** open the web clipper in the browser (D-72); choose the whole page or a selection; the clipper saves it as Markdown in `inbox/` with a source link and front matter fields (D-38); add or keep tags such as `tags: [research]` (D-63).
- **What good looks like:** the article reads cleanly in Markdown and keeps its source link.
- **Example:** Maya clips a pricing article. `inbox/2026-12-21-pricing-article.md` holds the text, the source link and `tags: [research]`.

### Workflow: Voice note and scan (Proposal)

- **Goal:** capture a spoken idea and a paper receipt.
- **Steps:** record a voice note; Agent OS turns speech into text in a note in `inbox/` (D-72); scan a receipt with the camera; Agent OS saves the image file in the workspace (D-68) and a note with the text.
- **What good looks like:** the text is searchable and the original file stays attached (D-68).
- **Example:** Maya records a two-minute idea. `inbox/2026-12-21-idea.md` holds the transcript. A scanned receipt saves `attachments/receipt.png`.

### Guide: Set up quick capture (Proposal)

1. Open the quick capture box or press the global shortcut on desktop (D-72).
2. Type a note, paste a link or drop an image.
3. Pick the target folder, or keep the default `inbox/` (D-72).
4. Capture. The note is a Markdown file with a `captured` field (D-38).

## How agents work in it

- Agents can read and sort `inbox/` notes inside their scope (D-23, D-45), for example adding tags (D-63) or moving a file into a folder.
- A new file in `inbox/` can start a workflow or an agent run (D-51).
- Agent changes to captured notes are recorded in the activity record (D-66).

## What is decided

D-13, D-23, D-38, D-51, D-54, D-66, D-68, D-72. See [Decisions](../Decisions.md).

## What is proposed

- The quick capture box design and the default global shortcut.
- The web clipper's reader view and template choices.
- Voice transcription provider and language support; scan quality settings.

## What is research

Old Capture feature research describes other tools. It is not choices.

## What is an idea

- Capture by email: send a message to a workspace address and get a note.
- Automatic filing of `inbox/` notes by an agent.

## Open questions

- Exact details of the clipper, voice and scan screens; which transcription models are supported.
- Where the global shortcut works on each system; how scans store their images and text (D-68).
- How many captures a plan allows (D-61).

## Research

- [Capture feature research](../../research/capture/feature-research.md)
