# Databases have two modes: files-only and full

Notes stay in files (D-13), and tasks are notes with fields (D-20; superseded by D-132: tasks are app records now). The owner chose both database kinds (D-31), then refined them into two modes (D-32). A files-only database is built only from notes with fields, so every row is a Markdown file that people can view and edit in any editor or IDE (D-32, D-38). A full database can hold anything: notes, app rows, integration data and other records a person wants to store or find. In a full database, a row can be a note file or an app data record, and each row shows which it is (D-40). Both modes use views (D-36) and the same field types (D-39).

## Considered options

- **Notes only:** every database is notes with fields. One data model, full portability; app-style records, like invoices, must still be files.
- **App data only:** every database lives in Agent OS data. Easy app records; database content leaves the file layer.
- **Both kinds:** chosen, as files-only and full databases.

## Consequences

Views, search and links must read both modes (D-36, D-74). In a full database, every row shows whether it is a note file or app data (D-40).
