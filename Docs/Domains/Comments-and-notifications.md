# Comments and notifications

_This doc describes the Comments and notifications domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Comments and notifications owns comments, threads, replies, resolve, mentions, comment rules and moderation, the four notification channels and each person's settings, which events notify, and the in-app inbox. It does not own the items comments attach to (their domains), who can open items and links (Permissions and sharing), approval actions themselves (Approvals and audit), the activity record (Approvals and audit), the shell layout (App shell), or agent behaviour (Agents). (D-197)

### Comments live in Agent OS data
People comment on items: notes, tasks, events, folders, database rows and canvas cards. Comments, threads and resolved state live in Agent OS data and link to the item; they do not change the file. Agents can read them, reply in threads and resolve them inside scope, like people (D-33, D-173). A public link can allow commenting. (D-33, D-28)

### Threads, edits and resolve
Threads can be nested: a person can reply to a reply, shown indented. People edit and delete their own comments. An edited comment shows "edited". A deleted comment with replies leaves "comment deleted". Anyone who can comment on the item can resolve or reopen a thread. Resolved threads stay, collapsed. (D-198)

### Mentions and followers
Typing `@name` mentions a workspace member who can open the item. A mention always notifies that person on the channels they turned on. Other comment notices go only to people in the thread and to people who follow it. People can follow or unfollow a thread. The author is not notified of their own comment. (D-199)

### Who can comment and who can moderate
By default any workspace member who can open an item can comment on it. The roles session (Q-50) can give or remove comment power for custom roles. A public link set to "can comment" (D-28, D-33) lets a visitor comment only with a free Agent OS account; the comment shows under their account name, not as "Guest" (D-234). Owners, admins and a role with moderation power can hide or delete any comment. Agents follow the same rules inside scope. (D-200)

### Four notification channels
Agent OS tells people when something needs them in four channels: in the app, by email, by push and on the desktop. (D-43) Each person switches each channel on or off and chooses which kinds of events use each channel. Defaults: in the app on; email on for approvals, mentions and invitations; push and desktop off until turned on. Desktop notices show only while the desktop app is open. A person's choices belong to them and work in every workspace; owners and admins cannot change another person's choices. Every notice has an off switch for that kind. (D-201)

### What notifies at once and what waits
Agent OS notifies at once for: approvals and requests (D-23, D-46), mentions (D-199), workspace invitations, a run or workflow that fails or needs help, and a request to open a shared link. Comments on followed threads follow the person's choice. Other changes such as file changes, task changes and other comments do not interrupt; they wait in the in-app inbox, with a daily summary email for people who turn it on. Weekly summaries and quiet hours are **Ideas**. (D-202)

### The in-app inbox
A bell in the top bar (D-43, App shell) opens the in-app inbox. It groups waiting items: comments and mentions, approvals, invitations, failed runs and workflow failures. Each row has an action (Open, Approve, Reply) so a person can clear items without leaving the inbox. A badge counts unread items. Read state belongs to the person and syncs across their devices. An inbox item links to the item and does not replace the activity record (D-66). (D-203)

### Notices from agents, workflows and plugins
Agents and workflows can send a notice to a workspace member, for example "run finished" or "needs help". A notice goes only through that person's chosen channels and names the sender (agent, workflow or plugin). These notices go in the activity record (D-66). Plugins can send notices through the same four channels inside their approved permissions (D-178). Nobody can send email to addresses outside the workspace; invitations are handled by Permissions and sharing (D-208). (D-204, D-222)

### Privacy and safety of notices
A notice never shows content from an item the receiver cannot open; it shows the item title, the sender and the kind of event only. On lock screens and in email previews, details stay hidden by default and the person can turn previews on. Email and push notices link back to the app and need sign-in. A mention in a private item reaches only people who can open it. Rate limits and abuse controls on public comment links are Stage 2 (NFR-04). (D-205)

## What it is not

- Not text written into the note file (D-33).
- Not in-app only. Email, push and desktop notices exist, each switchable per person (D-43, D-201).
- Not flat. Threads can be nested (D-198).
- Not a way around permissions. Mentions, notices and link comments follow who can open the item (D-199, D-200, D-205, D-234).
- Not the activity record. The inbox links to the record and does not replace it (D-203).
- Not a way to email outside addresses (D-204).

## How people work in it

### Workflows

#### Workflow: Review comments on a shared note (Proposal)

- **Goal:** agree on a change in `Pricing` before editing.
- **Steps:** Sam opens `Pricing` and leaves a comment; Maya replies in the thread (D-198); Maya mentions a colleague with `@name` (D-199); resolve the thread when done (D-198); Sam is notified in the channels they left on (D-201).
- **What good looks like:** the discussion sits next to the item, threads stay readable, and the file stays clean (D-33).
- **Example:** a contractor with a comment link signs in with a free account, writes "Change the second price"; Maya replies and resolves (D-200, D-234).

#### Workflow: Comment from a public link (Proposal)

- **Goal:** let a client leave feedback on a shared price note without joining the workspace.
- **Steps:** Maya shares a link with "can comment" (D-28, D-33); the client opens it, creates a free account or signs in (D-234), and comments under their account name; Maya replies and resolves (D-200).
- **What good looks like:** feedback arrives from named accounts without spam or open access, and Maya can hide or delete any comment (D-200).
- **Example:** a client signs in and comments "Update the launch date".

#### Workflow: Approve an agent request from your phone (Proposal)

- **Goal:** unblock an agent while away from the desk.
- **Steps:** the agent asks for something outside its scope (D-23); the request reaches the person at once in the app and by email, push or desktop notice (D-202); the inbox row has an Approve action (D-203); the person approves once or chooses "always allow this step" (D-46); the run continues.
- **What good looks like:** approvals are quick to see, the notice shows the item title and kind only, and it clearly says what the agent asks to do (D-205).

#### Workflow: Clear your inbox (Proposal)

- **Goal:** start the day with a clean inbox.
- **Steps:** open the bell in the top bar (D-203); see grouped items: mentions, approvals, invitations, failed runs; use Reply, Approve or Open on each row; the badge clears; read state syncs to the desktop app.
- **What good looks like:** everything that needs a person is in one list, and nothing important is hidden in email.
- **Example:** Maya approves two requests, replies to a mention and opens one failed run.

### Guides

#### Guide: Comment on a note and get notified (Proposal)

1. Open a note, task, event, folder, database row or canvas card.
2. Write a comment; reply in the thread or to a reply; resolve it when done (D-198).
3. Type `@name` to mention a member who can open the item (D-199).
4. Turn channels on or off and choose events per channel in Settings → Notifications (D-201).
5. On a shared link, choose "can comment" (D-28); link commenters need a free account (D-234).

## How agents work in it

### Agents read, reply and resolve comments
Agents read comments, reply in threads and resolve them inside scope, like people (D-33, D-98). An agent's reply shows it came from an agent. Every reply and resolve goes in the activity record. (D-173)

### Agents follow comment rules
Agents comment under the same rules as people: inside scope, on items they can open, with moderation rules applied. Commenting through a public link needs a free account, and agents do not bypass that rule (D-200, D-234).

### Agents and workflows send notices
Agents and workflows can send a notice to a workspace member through that person's chosen channels. The notice names the sender and goes in the activity record. (D-66, D-204)

### Comments can start agent runs
A new comment can trigger an agent run; each run follows the agent's scope and approvals (D-51). **Proposal:** a comments helper drafts a reply when a comment is added to a chosen note.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Settings → Notifications layout, the mention picker and the comment look.
- Inbox layout and row actions.
- What an `@name` that is not a workspace member does: plain text.
- Daily summary send time and what it includes.
- Exact agent and workflow notice tool names and parameters (D-195).
- A comments helper that drafts a reply to a new comment on a chosen note.

## What is research

Old Notifications research and old comments ideas. Not choices.

## What is an idea

- Comment reactions.
- Weekly summary emails.
- Quiet hours.
- Per-comment links that jump straight to a thread.
- Read receipts for comments.

## Open questions

- Which custom roles can comment and moderate (roles session, Q-50).
- Abuse controls and rate limits on public comment links (Stage 2, NFR-04).
- Daily summary send time and content (**Proposal**).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Notifications feature research](../../research/notifications/feature-research.md)
