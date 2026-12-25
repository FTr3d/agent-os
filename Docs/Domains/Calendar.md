# Calendar

_This doc describes the Calendar domain. Includes Meetings. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Events are `.ics` files
Calendar events are `.ics` files in the workspace folder, one file per event (for example `events/Dentist.ics`). Each file holds time, repeat rule and reminder. The calendar gathers event files, and notes can link to events. (D-21, D-26)

### Reminders live in the event file
Reminders live in each event's `.ics` file. Each event can have one or more reminders. The event form shows a list of reminders, each a time before the event (presets such as 10 minutes, 1 hour or 1 day, plus a custom value), and a person can add or remove as many as wanted. A workspace sets a default reminder for new events in settings. When a reminder is due, Agent OS sends it through the person's notification channels. (D-43, D-75, D-135)

Snooze on a reminder stays **Proposal** (D-135). Task reminders stay **Idea** (D-130).

### Repeat rules and time zones
A repeating event stores its repeat rule in the `.ics` file. Editing a repeating event asks: this event, this and following events, or all events. The choice is stored so outside calendars read it the same way. The exact `.ics` mechanics belong to Stage 2. (D-26, D-136)

Each timed event stores its own named time zone in the `.ics` file (for example `Europe/Berlin`). Agent OS shows events in the person's current time zone, and the event form shows the zone the event was set in. All-day events have a date and no time zone. Outside calendars read the same zone from the file. (D-137)

### Outside calendars connect two ways
Outside calendars connect two ways (D-53):
- **Live `.ics` links by web address.** Add an outside calendar's secret `.ics` address to Agent OS to see it (usually read-only), and add your Agent OS calendar link to an outside calendar.
- **Two-way account sync** with Google, Apple and Microsoft accounts. Edits flow both ways, invitations work, and this gives the better experience.

Two-way account sync connects either for one person (their own account, seen only by them) or for a workspace. A workspace connection is added by an owner, admin or a custom role with the connection permission, and members with calendar access see it. When the same event changes in Agent OS and an outside calendar between syncs, Agent OS stops that event and asks a person which version to keep; nothing is overwritten silently. (D-138, D-29, D-52)

### Invitations
Invitations go through the connected Google, Apple or Microsoft account. Agent OS itself sends no email invitations. To invite a workspace member, share the event file or its note by the normal sharing rules. (D-140, D-22, D-28)

### Meetings do not join calls
Agent OS does not join calls itself. A person brings a transcript or recording from an outside call tool through a connection or plugin. An agent turns it into notes, tasks and decisions in the workspace, with a summary (D-77). Connections use open standards first plus plugins (D-73).

### Meeting notes and transcripts (Proposal)
Meetings are Markdown notes in a `meetings/` folder, for example `meetings/2026-12-21-weekly.md`, with front matter fields such as `date`, `attendees`, `source` and `tags: [meeting]`. The transcript or recording sits beside the note or in `meetings/transcripts/`. Each meeting note has a summary, the decisions made, action items as linked tasks, open questions and links to related notes. A built-in "meetings" helper can do the work, and a workspace can use a meeting template.

Meeting notes use ordinary notes, tasks and templates: notes are real Markdown files with fields in front matter (D-13, D-38); meeting notes can use a note template (D-69); tasks are app records with fields, and a quick checkbox line in a note links to a task (D-132, D-133, D-25); all agent runs and file changes go in the activity record (D-66).

### Meetings use calendar events
Calls and times live in calendar events (`.ics`, D-21, D-26); a meeting note can link to its event (**Proposal**).

## What it is not

- Not an app-only calendar. Events are files (D-21).
- Not limited to Agent OS. Outside calendars connect (D-53).
- Not only meetings. A calendar shows any event saved as `.ics`.
- Not a view or an invite server. Calendar layouts belong to Views and databases; Agent OS does not send its own email invitations (D-139, D-140).
- Not a call recorder or a meeting bot. Agent OS does not join calls (D-77).
- Not a separate database of meeting records. Meeting notes are files in the workspace (D-13).
- Not only a transcript dump. The agent writes notes, tasks and decisions with a summary (D-77).

## How people work in it

### Workflows

#### Workflow: Add a repeating event and link a note (Proposal)

- **Goal:** track a repeating appointment and its notes.
- **Steps:** add "Dentist, 3pm, repeats every 6 months"; Agent OS writes `events/Dentist.ics` with the repeat rule and any reminders (D-26, D-75); editing one occurrence asks this event, this and following, or all events (D-136); the calendar shows it; link `Dentist notes.md` to the event (D-26).
- **What good looks like:** the event is a real `.ics` file and the note links to it.
- **Example (Proposal):** rescheduling one occurrence leaves the series intact.

#### Workflow: Bring your Google or Apple calendar in (Proposal)

- **Goal:** one calendar view for everything.
- **Steps:** open Settings → Calendars; choose two-way account sync and sign in to Google, Apple or Microsoft (D-53); events sync both ways; invitations work through the connected account (D-140). For a simple read-only feed, add an outside calendar's secret `.ics` address instead; to publish yours, add the Agent OS calendar link in the outside calendar (D-53). If the same event changes in both places, Agent OS stops that event and asks which version to keep (D-138).
- **What good looks like:** edits show on both sides; duplicates do not appear.
- **Example:** a meeting moved in Google Calendar moves in Agent OS.

#### Workflow: Turn a call transcript into notes and tasks (Proposal)

- **Goal:** after a weekly call, get notes, decisions and tasks without typing them.
- **Steps:** the call tool delivers the transcript, for example through a plugin or connection to `meetings/inbox/` (D-77, D-51, D-73); a trigger starts the meetings helper on the new file (D-51), or a person drops the file into `meetings/` and asks the helper; the agent reads the transcript and writes `meetings/2026-12-21-weekly.md` with a summary, decisions and action items; each action item becomes a task with fields such as `status`, `due` and `owner` (D-132, D-25); the agent links people, projects and earlier meetings with standard Markdown links; if the agent needs anything outside its scope, it asks (D-23, D-46).
- **What good looks like:** the meeting note is readable in any Markdown editor, the tasks show on the task board, and the run is in the activity record (D-13, D-66).
- **Example:** Maya drops `weekly-transcript.txt` into `meetings/`. The notes helper writes `meetings/2026-12-21-weekly.md` with a summary, two decisions and three tasks, and links `Launch plan.md`.

#### Workflow: Capture a recording and get notes from it (Proposal)

- **Goal:** keep the recording of a call and work from it.
- **Steps:** save the recording from the call tool into `meetings/recordings/` through a connection, plugin or upload (D-77); an agent turns it into a transcript if the call tool gave only audio, using a model or plugin transcription tool (**Proposal**); the agent then writes the meeting note and tasks (D-77); the recording stays as a real file in the workspace (D-13); both files count toward storage (D-61).
- **What good looks like:** the recording and transcript sit in the workspace folder and the note links them.
- **Example:** Sam shares the recording of a client call. The helper writes `meetings/2026-12-20-client.md` and links `recordings/client-call.m4a`.

#### Workflow: Keep a searchable history of meetings (Proposal)

- **Goal:** find what was decided in any meeting about pricing.
- **Steps:** meeting notes carry `date`, `attendees` and `tags: [meeting]` in front matter (D-38, D-63); a saved view lists meetings as a table sorted by date (D-36); search finds words in notes and transcripts (D-74); a person opens the meeting note and follows links to the decisions and tasks.
- **What good looks like:** past meetings show in one view and in search results.
- **Example:** Maya searches "pricing"; the `Pricing review` meeting note and the task "Update pricing page" both show (D-74).

### Guides

#### Guide: Plan a week with events and task deadlines (Proposal)

1. Save a calendar view over your event files and tasks with `due` dates (D-36). Tasks show as due items, not timed events; clicking one opens the task (D-139).
2. Add events as needed; each becomes a `.ics` file (D-26).
3. Open the view on your workspace home (D-17, D-36).
4. Connect outside calendars for a full picture (D-53).

#### Guide: Go from call to notes (Proposal)

1. Connect the call tool (for example through a connection or plugin) or save the transcript file by hand (D-77).
2. Let the transcript or recording land in `meetings/` or `meetings/inbox/` (D-51).
3. Start the meetings helper on the file, or let the trigger start it (D-51).
4. Check the summary, decisions and tasks in the new meeting note (D-77).
5. Fix any task that needs a different owner or due date (D-132).
6. Add the meeting to a view or link it from the project note (D-36, D-62).

## How agents work in it

### Agents edit events
Agents create and edit `.ics` events, including repeat rules and reminders, like a person and inside their scope. The exact tools stay part of the MCP and tool design (**Proposal**; D-171). Every change goes in the activity record. (D-141, D-23, D-45, D-66)

### Triggers and plugins reach calendars
Triggers can start agent runs on an outside event through a plugin (D-51). Official and community plugins add outside calendar tools (D-44, D-50).

### Event reminders reach people
Reminders in each event file are sent through the person's notification channels (D-43, D-75); a workspace can set a default reminder for new events (D-75, D-135).

### Agents turn transcripts into notes
An agent turns a transcript or recording into notes, tasks and decisions with a summary (D-77). Agents start from scope, triggers and schedules (D-23, D-51, D-67, D-82). Runs and file changes go in the activity record (D-66).

### Agents write notes, tasks and summaries (Proposal)
**Proposal:** the agent writes the meeting note as a Markdown file with front matter, and links every person and project it mentions with standard Markdown links (D-38, D-62). The agent drafts tasks with owners and due dates, and links each task into the meeting note (D-132, D-133, D-25). The agent can draft a summary to send by email or chat through a connection (D-73) after a person approves it.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Event colours, multiple visible calendars and a mini month picker.
- Snooze on a reminder (D-135).
- The `meetings/` folder, file naming and the meeting template.
- The front matter fields: `date`, `attendees`, `source`, `tags` and links to the event.
- Where transcripts and recordings are stored and how the note links them.
- The "meetings" agent helper and its summary format: summary, decisions, tasks, open questions.
- A trigger on a new transcript in `meetings/inbox/` (D-51).
- Call tools to connect, for example common video-call and note-taker tools (D-73).
- The meeting note layout: summary at the top, decisions, action items, notes by topic, transcript link.

## What is research

Calendar, Tasks and Views research files from the old map. Not choices. The old Meetings feature research describes call recording and transcription in other tools. It is not a choice. It records tools that join calls; the owner chose not to join calls (D-77).

## What is an idea

- Scheduling links and availability.
- A prep brief before the next call, built from earlier meeting notes, open tasks and the calendar event (D-36, D-74).
- Speaker labels, chapters and a searchable audio player; agent-written follow-up comments on the project notes.
- A built-in recorder or a meeting bot that joins calls (not chosen, D-77).
- Live notes during a call.
- A meeting dashboard with action item status and follow-ups.
- A one-click "next meeting prep" note.
- Calendar events that link to the meeting note and the other way round.
- Meeting summaries shared by email or chat through a connection (D-73).
- Calendars shared as public pages.

## Open questions

- Exact `.ics` mechanics for repeat choices and exceptions, and sync mechanics for outside accounts (Stage 2; D-136, D-138).
- Role default powers are **Open** (Q-50).
- Transcript formats and which call connections and plugins to support (from Q-66).
- How a recording is transcribed when the call tool gives no transcript, and which model or plugin does it.
- Where recordings and transcripts live, and how plan storage limits apply (D-61).
- How attendees map to workspace people (D-14, D-38), and what happens with guests who have no account.
- How the meeting note links to the calendar event `.ics` file (D-21, D-26).
- Who can start a meetings run, and which folders are in the helper's scope (D-23).
- Whether meeting notes need a special view or only normal views and search (D-36, D-74).

## Research

- [Calendar feature research](../../research/calendar/feature-research.md)
- [Meetings feature research](../../research/meetings/feature-research.md)
