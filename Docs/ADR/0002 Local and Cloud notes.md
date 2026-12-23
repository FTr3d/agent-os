# Notes are real files; app things live in Agent OS data

Agent OS could keep all content in a folder of plain files, or keep everything in its own database. We choose two layers. Notes and files stay real files in a folder, Markdown by default, and any file opens as it is. Saved views, agent chats, comments, sharing rules and accounts live in Agent OS's own data and link to the workspace (D-13, D-33). Notes can also live in an Agent OS cloud folder ("cloud notes"); cloud notes and connected folders are set by D-19 and D-30. Calendar events were later moved to `.ics` files in the workspace folder (D-21, [0004 Native .ics Files.md](0004%20Native%20.ics%20Files.md)). The owner chose this on 2026-12-20 (D-13). Plain files keep content portable and easy for agents to edit. Live things like sharing, views and chats need structured data.

## Considered options

- **Folder first:** everything is a file, like Obsidian. Portability is high; live sharing, chat history and permissions are hard to keep in plain files.
- **App first:** everything is in the app's store, like Notion. Sharing is easy; content is not plain files.
- **Two layers:** chosen, with a cloud notes option.

## Consequences

The file layer and the app data layer must stay in step. Renaming a file changes its path; views and links must follow it, and Agent OS updates Markdown and wiki links on a rename or move (D-62).
