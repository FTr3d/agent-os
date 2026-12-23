# Calendar

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Calendar events are `.ics` files in the workspace folder, one file per event (for example `events/Dentist.ics`). Each file holds time, repeat rule and reminder. The calendar gathers event files, and notes can link to events (D-21, D-26).

**Decided.** Reminders live in each event's `.ics` file. Each event can have one or more reminders. When a reminder is due, Agent OS sends it through the person's notification channels (D-43, D-75). A workspace can set a default reminder for new events (D-75).

Outside calendars connect two ways (D-53):
- **Live `.ics` links by web address.** Add an outside calendar's secret `.ics` address to Agent OS to see it (usually read-only), and add your Agent OS calendar link to an outside calendar.
- **Two-way account sync** with Google, Apple and Microsoft accounts. Edits flow both ways and invitations work. The owner chose this for the better experience.

## What it is not

- Not an app-only calendar. Events are files (D-21).
- Not limited to Agent OS. Outside calendars connect (D-53).
- Not only meetings. A calendar shows any event saved as `.ics`.

## How people work in it

### Workflow: Add a repeating event and link a note (Proposal)

- **Goal:** track a repeating appointment and its notes.
- **Steps:** add "Dentist, 3pm, repeats every 6 months"; Agent OS writes `events/Dentist.ics` with the repeat rule and any reminders (D-26, D-75); the calendar shows it; link `Dentist notes.md` to the event (D-26). **Open:** how repeat edits choose one event or all.
- **What good looks like:** the event is a real `.ics` file and the note links to it.
- **Example (Proposal):** rescheduling one occurrence leaves the series intact.

### Workflow: Bring your Google or Apple calendar in (Proposal)

- **Goal:** one calendar view for everything.
- **Steps:** open Settings → Calendars; choose two-way account sync and sign in to Google, Apple or Microsoft (D-53); events sync both ways; invitations work. For a simple read-only feed, add an outside calendar's secret `.ics` address instead; to publish yours, add the Agent OS calendar link in the outside calendar (D-53).
- **What good looks like:** edits show on both sides; duplicates do not appear.
- **Example:** a meeting moved in Google Calendar moves in Agent OS.

### Guide: Plan a week with events and task deadlines (Proposal)

1. Save a calendar view over your event files and task notes with `due` dates (D-36). **Proposal:** due dates can show on the calendar.
2. Add events as needed; each becomes a `.ics` file (D-26).
3. Open the view on your workspace home (D-17, D-36).
4. Connect outside calendars for a full picture (D-53).

## How agents work in it

**Proposal:** agents create and edit `.ics` events inside their tools and scope (D-23, D-45). Triggers can start agent runs on an outside event through a plugin (D-51). Official and community plugins add outside calendar tools (D-44, D-50). Reminders in each event file are sent through the person's notification channels (D-43, D-75); a workspace can set a default reminder for new events (D-75).

## What is decided

D-21, D-26, D-36, D-43, D-51, D-53, D-75. See [Decisions](../Decisions.md).

## What is proposed

- Event colours, multiple visible calendars and a mini month picker.
- Editing a repeating event asks "this event or all events".
- Task due dates appear on calendar layouts.

## What is research

Calendar, Tasks and Views research files from the old map. Not choices.

## What is an idea

- Scheduling links and availability.
- Meeting notes and recordings (Meetings has D-77; not mapped yet).
- Calendars shared as public pages.

## Open questions

- Reminder details: how several reminders are shown and edited; how repeat edits work; time zones.
- Who can connect a shared workspace's calendar accounts; what happens when sync meets a conflict.

## Research

- [Calendar feature research](../../research/calendar/feature-research.md)
