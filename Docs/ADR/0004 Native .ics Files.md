# Calendar events are .ics files

Agent OS keeps content in two layers: notes and files in a folder, app data in Agent OS data (D-13). The owner chose `.ics` files for calendar events (D-21), so events sit in the file layer. Each calendar event uses the `.ics` format, the calendar file format used by Apple Calendar, Google Calendar and Outlook, and lives in the workspace folder. Each event is its own `.ics` file, with its time, repeat rule and reminder (D-26). The calendar shows events from those files, and notes can link to events (D-26).

## Considered options

- **Agent OS records:** events in app data. Simple for app records; events leave the file layer.
- **`.ics` files:** chosen. Events stay portable and work with outside calendars. The app must read and write `.ics` well.
- **Both:** imported `.ics` files stay files; new events are records. Two places to look.

## Consequences

This amends D-13 and [0002 Local and Cloud notes.md](0002%20Local%20and%20Cloud%20notes.md). Repeats, reminders and live `.ics` links use `.ics` files (D-26, D-53, D-75). Two-way account sync with Google, Apple and Microsoft accounts was added by D-53, so some calendar traffic uses those providers' APIs and must map back to the `.ics` files.
