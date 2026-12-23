# Comments and notifications

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-20._

## What it is

**Decided.** People comment on items: notes, tasks, events, folders and database rows. Comments, threads and resolved state live in Agent OS data and link to the item; they do not change the file. Agents can read them through Agent OS (D-33). A public link can allow commenting (D-28).

Agent OS tells people when something needs them in four channels: in the app, by email, by push and on the desktop. Each person can switch each channel on or off (D-43).

## What it is not

- Not text written into the note file (D-33).
- Not in-app only. Email, push and desktop notices exist, each switchable (D-43).
- Not fully mapped. Mentions, digests and notification defaults are **Open**.

## How people work in it

### Workflow: Review comments on a shared note (Proposal)

- **Goal:** agree on a change in `Pricing` before editing.
- **Steps:** Sam opens `Pricing` and leaves a comment; you reply in the thread; resolve it when done (D-33); Sam is notified in the channels they left on (D-43). **Open:** mentions, editing and deleting comments, who can resolve.
- **What good looks like:** the discussion sits next to the item, and the file stays clean.
- **Example:** a contractor with a comment link writes "Change the second price"; Maya replies and resolves.

### Workflow: Approve an agent request from your phone (Proposal)

- **Goal:** unblock an agent while away from the desk.
- **Steps:** the agent asks for something outside its scope (D-23); the request reaches the person in the app and by email, push or desktop notice (D-43); the person approves once or chooses "always allow this step" (D-46); the run continues.
- **What good looks like:** approvals are quick to see and clearly say what the agent will do.

### Guide: Comment on a note and get notified (Proposal)

1. Open a note, task, event, folder or database row.
2. Write a comment; reply in the thread; resolve it when done (D-33).
3. Turn channels on or off in Settings → Notifications (D-43).
4. On a shared link, choose "can comment" (D-28).

## How agents work in it

- Agents read comments through Agent OS (D-33).
- A new comment can trigger an agent run; each run follows the agent's scope and approvals (D-51). **Proposal:** a comments helper drafts a reply when a comment is added to a chosen note.
- Whether agents can write comments or resolve them is **Open**.

## What is decided

D-23, D-28, D-33, D-43, D-46, D-51. See [Decisions](../Decisions.md).

## What is proposed

- Mentions with `@name`, threads one level deep, and resolve by the note owner or commenter.
- Default notifications: mentions, approvals and invites notify; other comments wait for a digest.
- An in-app inbox groups all waiting items: comments, approvals, invites, failed runs.

## What is research

Old Notifications research and old comments ideas. Not choices.

## What is an idea

- Comment reactions.
- Daily or weekly summary emails.
- Quiet hours.

## Open questions

- Who can comment by default in each role (deferred in Q-50); anonymous public commenters; comment editing and deleting.
- Which events notify by default; digest rules; notification screen layout (App shell is unmapped).
- Whether agents can write or resolve comments.

## Research

- [Notifications feature research](../../research/notifications/feature-research.md)
