# Meetings

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Agent OS does not join calls itself. A person brings a transcript or recording from an outside call tool through a connection or plugin. An agent turns it into notes, tasks and decisions in the workspace, with a summary (D-77). Connections use open standards first plus plugins (D-73). Agents can be started by a trigger such as a new file in a folder (D-51), and an agent run follows its scope and approvals (D-23, D-51). Tasks are notes with fields, and a quick checkbox line links to a task note (D-20, D-25). Notes are real Markdown files with fields in front matter (D-13, D-38). Meeting notes can use a note template (D-69). All agent runs and file changes go in the activity record (D-66).

**Proposal.** Meetings are Markdown notes in a `meetings/` folder, for example `meetings/2026-12-21-weekly.md`, with front matter fields such as `date`, `attendees`, `source` and `tags: [meeting]`. The transcript or recording sits beside the note or in `meetings/transcripts/`. Each meeting note has a summary, the decisions made, action items as task notes or links, open questions and links to related notes. A built-in "meetings" helper can do the work, and a workspace can use a meeting template.

## What it is not

- Not a call recorder or a meeting bot. Agent OS does not join calls (D-77).
- Not a separate database of meeting records. Meeting notes are files in the workspace (D-13).
- Not only a transcript dump. The agent writes notes, tasks and decisions with a summary (D-77).
- Not a calendar. Calls and times live in calendar events (`.ics`, D-21, D-26); a meeting note can link to its event (**Proposal**).

## How people work in it

### Workflow: Turn a call transcript into notes and tasks (Proposal)

- **Goal:** after a weekly call, get notes, decisions and tasks without typing them.
- **Steps:** the call tool delivers the transcript, for example through a plugin or connection to `meetings/inbox/` (D-77, D-51, D-73); a trigger starts the meetings helper on the new file (D-51), or a person drops the file into `meetings/` and asks the helper; the agent reads the transcript and writes `meetings/2026-12-21-weekly.md` with a summary, decisions and action items; each action item becomes a task note with fields such as `status`, `due` and `owner` (D-20, D-25); the agent links people, projects and earlier meetings with standard Markdown links; if the agent needs anything outside its scope, it asks (D-23, D-46).
- **What good looks like:** the meeting note is readable in any Markdown editor, the tasks show on the task board, and the run is in the activity record (D-13, D-66).
- **Example:** Maya drops `weekly-transcript.txt` into `meetings/`. The notes helper writes `meetings/2026-12-21-weekly.md` with a summary, two decisions and three tasks, and links `Launch plan.md`.

### Workflow: Capture a recording and get notes later (Proposal)

- **Goal:** keep the recording of a call and work from it.
- **Steps:** save the recording from the call tool into `meetings/recordings/` through a connection, plugin or upload (D-77); an agent turns it into a transcript if the call tool gave only audio, using a model or plugin transcription tool (**Proposal**); the agent then writes the meeting note and tasks (D-77); the recording stays as a real file in the workspace (D-13); both files count toward storage (D-61).
- **What good looks like:** the recording and transcript sit in the workspace folder and the note links them.
- **Example:** Sam shares the recording of a client call. The helper writes `meetings/2026-12-20-client.md` and links `recordings/client-call.m4a`.

### Workflow: Keep a searchable history of meetings (Proposal)

- **Goal:** find what was decided in any meeting about pricing.
- **Steps:** meeting notes carry `date`, `attendees` and `tags: [meeting]` in front matter (D-38, D-63); a saved view lists meetings as a table sorted by date (D-36); search finds words in notes and transcripts (D-74); a person opens the meeting note and follows links to the decisions and tasks.
- **What good looks like:** past meetings show in one view and in search results.
- **Example:** Maya searches "pricing"; the `Pricing review` meeting note and the task "Update pricing page" both show (D-74).

### Guide: Go from call to notes (Proposal)

1. Connect the call tool (for example through a connection or plugin) or save the transcript file by hand (D-77).
2. Let the transcript or recording land in `meetings/` or `meetings/inbox/` (D-51).
3. Start the meetings helper on the file, or let the trigger start it (D-51).
4. Check the summary, decisions and tasks in the new meeting note (D-77).
5. Fix any task that needs a different owner or due date (D-20, D-38).
6. Add the meeting to a view or link it from the project note (D-36, D-62).

## How agents work in it

- **Decided:** an agent turns a transcript or recording into notes, tasks and decisions with a summary (D-77).
- **Decided:** the agent follows its scope and approvals and can be started by a trigger such as a new file in a folder (D-23, D-51, D-67). Runs and file changes go in the activity record (D-66).
- **Decided:** agents can be started from a schedule or trigger (D-51); the first working version starts runs from a person only (D-82).
- **Proposal:** the agent writes the meeting note as a Markdown file with front matter, and links every person and project it mentions with standard Markdown links (D-38, D-62).
- **Proposal:** the agent drafts tasks with owners and due dates, and links each task note into the meeting note (D-20, D-25).
- **Proposal:** the agent can draft a summary to send by email or chat through a connection (D-73) after a person approves it.
- **Idea:** a prep brief before the next call, built from earlier meeting notes, open tasks and the calendar event (D-36, D-74).
- **Idea:** speaker labels, chapters and a searchable audio player; agent-written follow-up comments on the project notes.
- **Open:** the full tool list and approval flow the meetings helper uses (D-45, D-46).

## What is decided

D-13, D-20, D-23, D-25, D-36, D-38, D-46, D-51, D-61, D-62, D-63, D-66, D-67, D-69, D-73, D-74, D-77, D-82. See [Decisions](../Decisions.md).

## What is proposed

- The `meetings/` folder, file naming and the meeting template.
- The front matter fields: `date`, `attendees`, `source`, `tags` and links to the event.
- Where transcripts and recordings are stored and how the note links them.
- The "meetings" agent helper and its summary format: summary, decisions, tasks, open questions.
- A trigger on a new transcript in `meetings/inbox/` (D-51).
- Call tools to connect first, for example common video-call and note-taker tools (D-73).
- The meeting note layout: summary at the top, decisions, action items, notes by topic, transcript link.

## What is research

The old Meetings feature research describes call recording and transcription in other tools. It is not a choice. It records tools that join calls; the owner chose not to join calls (D-77).

## What is an idea

- A built-in recorder or a meeting bot that joins calls (not chosen, D-77).
- Live notes during a call.
- A meeting dashboard with action item status and follow-ups.
- A one-click "next meeting prep" note.
- Speaker labels and audio search.
- Calendar events that link to the meeting note and the other way round.
- Meeting summaries shared by email or chat through a connection (D-73).

## Open questions

- Transcript formats and which call connections and plugins come first (from Q-66).
- How a recording is transcribed when the call tool gives no transcript, and which model or plugin does it.
- Where recordings and transcripts live, and how plan storage limits apply (D-61).
- How attendees map to workspace people (D-14, D-38), and what happens with guests who have no account.
- How the meeting note links to the calendar event `.ics` file (D-21, D-26).
- Who can start a meetings run, and which folders are in the helper's scope (D-23).
- Whether meeting notes need a special view or only normal views and search (D-36, D-74).

## Research

- [Meetings feature research](../../research/meetings/feature-research.md)
