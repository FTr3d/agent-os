# Images

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Images show in notes and in a viewer with zoom and full screen. On insert, people can resize, crop and compress an image. Agents and plugins can generate or edit images, with results saved as files in the workspace (D-76). Attachments and images are copied into the workspace folder (for example `attachments/` or beside the note) and linked from a note with a standard Markdown link, so any editor shows them and moving the workspace keeps them (D-68). Quick capture can save an image as a note in `inbox/` (D-72). Images are real files in the workspace folders (D-13, D-19, D-30). A file field in a database can hold an image (D-39).

**Proposal.** An image in a note opens in a viewer with zoom in and out, fit to screen, actual size, pan, full screen and next or previous image in the note. The viewer shows the file name, size, dimensions and folder, and a button to copy the file path. On insert and later, a person can resize, crop, rotate and compress an image, with a size preview and a choice to keep the original copy. Formats include common ones such as PNG, JPEG, WebP, GIF and SVG. File tree and cards show small thumbnails.

## What it is not

- Not a full image studio. Layers, filters and a built-in generator panel are not the chosen base (Q-65 option B; D-76).
- Not a closed library. Images stay real files in the workspace folder (D-13, D-68).
- Not only attachments. Agents and plugins can make and change images as files (D-76).
- Not stored in Agent OS data only. Images are files; comments and metadata live where the related item keeps them (D-13, D-33, D-38).

## How people work in it

### Workflow: Paste a screenshot and shrink it (Proposal)

- **Goal:** add a 4 MB screenshot to a note without making the folder heavy.
- **Steps:** paste or drag the image into `Launch plan.md`; Agent OS saves it as `attachments/launch-plan-1.png` and writes `![Screenshot](attachments/launch-plan-1.png)` (D-68); the insert panel offers resize, crop and compress (D-76); pick "compress" and see the new size before saving; open the folder in VS Code and see the same image (D-68).
- **What good looks like:** the image shows in Agent OS and in any Markdown editor, and the file stays in the workspace folder (D-68, D-76).
- **Example:** Maya pastes a dashboard screenshot, crops the browser frame and compresses it from 4 MB to 600 KB.

### Workflow: Make a launch banner with an agent (Proposal)

- **Goal:** get a banner image for the launch note.
- **Steps:** ask the design or notes helper: "Make a 1200×630 banner with the launch title and save it next to `Launch plan.md`"; the agent uses an image model or plugin tool (D-76); the result is saved as a file, for example `attachments/launch-banner.png`; the agent links it in the note with a standard Markdown link (D-68); the run and tool actions go in the activity record (D-66).
- **What good looks like:** the image is a real file in the workspace, linked from the note, and the person can view and edit it like any image (D-68, D-76).
- **Example:** Maya asks for three banner options. The agent saves three files and adds them to the note in a small table.

### Workflow: Use one image in several notes (Proposal)

- **Goal:** reuse a logo in a note, a view and a database row.
- **Steps:** keep `attachments/logo.png` once (D-68); link it from notes with standard Markdown; add it to an image field in a full database (D-39); edit it once and every note shows the new file.
- **What good looks like:** one file, many links, no copies.
- **Example:** Sam updates `attachments/logo.png`; the notes that link it show the new logo.

### Guide: View and edit an image in a note (Proposal)

1. Click the image in a note to open the viewer (D-76).
2. Zoom, fit to screen or go full screen (D-76).
3. Click Edit to resize, crop or compress (D-76).
4. Check the size preview, and choose to keep the original copy if you want (**Proposal**).
5. Save. Agent OS writes the changed file in the workspace folder (D-68, D-76).
6. Check the file opens in any editor or file viewer (D-68).

### Guide: Add an image from the clipboard or phone (Proposal)

1. Copy a screenshot and paste it into a note, or drag a file into the note.
2. Agent OS saves it in `attachments/` or beside the note and writes the Markdown link (D-68).
3. On a phone, share an image to Agent OS quick capture. It lands in `inbox/` as a note with a captured date (D-72).
4. Move or rename the image from the file tree; Agent OS updates the links (D-62).

## How agents work in it

- **Decided:** agents and plugins can generate or edit images, with results saved as files in the workspace (D-76).
- **Decided:** agents act inside their tools and scope; outside it they ask for approval (D-23, D-46). Every tool action and file change goes in the activity record (D-66).
- **Proposal:** agents can open and look at images in the workspace when their model supports image input, and link an image into a note with a standard Markdown link (D-68).
- **Proposal:** an agent can resize, crop, compress, convert, write alt text, or generate a new image through a model or plugin tool (D-76, D-80). Each result is saved as a new file or a versioned change, never a silent overwrite (D-52, D-58).
- **Proposal:** image tools come from models, plugins and connections (D-45, D-73), so the list can grow without changing the app.
- **Idea:** an agent that turns a whiteboard photo into notes and tasks, or takes screenshots of a built app and adds them to docs.
- **Open:** which image tools ship in the base product and how people turn them on or off (D-45, D-76).

## What is decided

D-13, D-19, D-23, D-30, D-38, D-39, D-52, D-58, D-62, D-66, D-68, D-72, D-76. See [Decisions](../Decisions.md).

## What is proposed

- The viewer controls: zoom, fit, actual size, pan, full screen, previous and next.
- The insert and edit panel: resize, crop, rotate, compress with a size preview, and an option to keep the original copy.
- Supported formats and how an uncommon format is shown or converted.
- Thumbnails in the file tree, views and cards.
- Alt text: a prompt on insert and an option for an agent to write it.
- Where pasted images go: `attachments/` or beside the note (D-68 says either; the default is **Open**).
- File naming for pasted and generated images.

## What is research

The old Images feature research describes image tools in other products. It is not a choice.

## What is an idea

- A built-in layers and filters editor.
- Background removal, upscale and style transfer as built-in tools.
- A gallery view over images in a folder or database (D-36).
- Annotations: arrows, boxes and text on a screenshot.
- A shared image library with tags and owners.
- OCR text search inside images (see [Search](Search.md)).
- Image comparison views for generated options.
- Image templates in a marketplace (see [Marketplace](Marketplace.md)).

## Open questions

- The exact viewer controls and how the viewer looks (from Q-65).
- When compression offers a copy and what quality it picks (from Q-65).
- Which image tools agents get, and whether they come from plugins, models or the app (D-45, D-76).
- Size limits per file and per plan (D-61); how large images and many images affect sync and search (D-74).
- How images in public links show, and how a person stops image download (D-28).
- Whether generated images carry a label or metadata.
- How images behave offline on each app (D-59) and in file history with large files (D-58).

## Research

- [Images feature research](../../research/images/feature-research.md)
