# Notes Mockup Sample Data

This is the brief for the small sample wiki inside the Notes mockup. The wiki
is for a **non-technical beginner who is learning AI engineering basics from
scratch**. It uses plain words, short notes and no code. It stays small on
purpose: a mockup needs enough to show the workflow, not a full course.

Do not write the full note bodies yet. This brief sets the scope, counts and
what each part must show off.

## What it covers

A learning path from zero to one small practice project:

1. What AI is and what a language model does.
2. Tokens, context and why prompts behave the way they do.
3. Prompting basics and good habits.
4. The difference between a workflow and an agent.
5. Tools and function calling in plain words.
6. What RAG means (giving the model your own sources).
7. One tiny practice project: a personal note helper.
8. A running glossary, a daily learning log, open questions and a source list.

Out of scope: maths, model training, fine-tuning, coding tutorials, big
datasets and vendor comparisons.

## Size and shape

Keep it small and easy to click through:

- **About 14 Markdown notes** in **4 folders**, plus **1 template**.
- **1 `.txt` file** (`Scratch Notes.txt`) and **2 attachments** (one diagram
  image and one PDF cheat sheet) to show that any file opens.
- **About 35 internal links**, around 2 to 4 outgoing links per note.
- **About 8 tags** and **6 properties**.
- **No orphan notes.** Every note is reachable from `Start Here` or a folder note.

Folders and notes (names can change if the mockup needs it):

| Folder        | Notes                                                                                     | Purpose                                                             |
| ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Start Here/` | `Start Here`, `Glossary`                                                                  | Entry note with the path; glossary collects plain-word definitions. |
| `AI Basics/`  | `What Is AI`, `How Language Models Work`, `Tokens and Context`, `Prompting Basics`        | Core concepts in order.                                             |
| `Building/`   | `Workflow vs Agent`, `Tools and Function Calling`, `RAG Explained`, `First Small Project` | How pieces fit and one practice project.                            |
| `Practice/`   | `Daily Log`, `Questions to Answer`, `Sources and Next Steps`, `2026-12-18`                | Daily notes and learning capture.                                   |
| `Templates/`  | `Learning Note`                                                                           | Template for a new concept note.                                    |

Attachments: an image `How a Prompt Flows.png` embedded in `Prompting Basics`,
and a PDF `AI Terms Cheat Sheet.pdf` linked from `Glossary`. `Scratch Notes.txt`
holds a few rough ideas and one link, to show the `.txt` link rule.

## How it shows off each feature

### Links and path routes

- Every note links to the next note in the path and back to `Start Here`.
- Use both forms: a wikilink such as `[[What Is AI]]`, a link with a display
  label such as `[[How Language Models Work|how the model works]]`, and one
  Markdown link whose file is a `.txt` note to show the Agent OS rule.
- A link to a missing note (for example `[[Fine-Tuning Notes]]` in
  `Questions to Answer`) shows the missing-link look. Do not create that note.
- A link to a heading (`[[Prompting Basics#Good Habits]]`) shows a jump into
  the note.
- Clicking a link must show the target as a path route inside the workspace,
  not open a separate preview.

### Backlinks

- `How Language Models Work` gets links from `What Is AI`, `Tokens and Context`,
  `Prompting Basics` and `RAG Explained`. Its backlinks panel shows those linked
  mentions.
- `Prompting Basics` has one plain-text mention of "Prompting Basics" in
  `Daily Log` with no link. Its backlinks panel shows that unlinked mention
  so the mockup can show the "link this mention" action.
- `Glossary` gets a link from each `AI Basics` note.
- Hovering a link shows the page preview, including on mobile with a tap or
  long-press path instead of hover.

### Tags

Use about 8 tags with clear, repeated use:

- `#ai-basics` on all four concept notes.
- `#llm` on `How Language Models Work` and `Tokens and Context`.
- `#prompting` on `Prompting Basics`.
- `#agent` on `Workflow vs Agent` and `Tools and Function Calling`.
- `#rag` on `RAG Explained`.
- `#project/beginner-lab` on `First Small Project` (shows a nested tag).
- `#question` on `Questions to Answer`.
- `#review` on `Sources and Next Steps`.

The tag view must show counts, and clicking a tag must list matching notes.

### Properties

Put frontmatter on the concept, project, log and source notes. Show these six
properties and at least one of each type:

| Property      | Type     | Example                                         | Why                                         |
| ------------- | -------- | ----------------------------------------------- | ------------------------------------------- |
| `type`        | Text     | `concept`, `how-to`, `project`, `log`, `source` | Group notes by kind.                        |
| `status`      | Text     | `seedling`, `growing`, `evergreen`              | Show note maturity.                         |
| `difficulty`  | Number   | `1` to `3`                                      | Show a number property.                     |
| `tags`        | List     | `[ai-basics, llm]`                              | Show tags in properties, not only in text.  |
| `next_review` | Date     | `2026-12-21`                                    | Show a date picker in the properties panel. |
| `reviewed`    | Checkbox | `false`                                         | Show a checkbox property.                   |

Set values so they vary: some notes are `seedling`, one is `evergreen`
(`Glossary`), and `Prompting Basics` has a `next_review` date. The properties
panel must show the types correctly and let the user edit them.

### Split panes, tabs and panes

The mockup must show three pane setups:

1. **Note and backlinks:** `How Language Models Work` in the main pane, with
   the backlinks panel open beside it.
2. **Two notes side by side:** `Prompting Basics` beside `How Language Models
Work`, linked from one to the other, to compare a concept with the habit
   built on it.
3. **Writing with reference:** `Daily Log` in the editor with `Glossary` in a
   narrow second pane, and the day's note `2026-12-18` open as a tab.

Show tabs for several open files, a split control on the pane edge, and a
layout with 2 panes on desktop. On phone width, the same content must stack or
open one pane at a time with a clear back path; no horizontal page scroll.

## Opening state for the mockup

The mockup opens on `Start Here`. That note states the learning path, links to
the next note and links to the glossary. The file tree starts with `Start Here`
visible and the four folders expanded or easy to open. The user can finish the
path by clicking links only.

The sample must not pre-open too many tabs, and it must not need the user's
real notes. Sample data ships with the mockup, separate from production code.
