# Backups and Transfers

_Status: scope **Decided** (Later, D-81); details are **Idea** and **Open**. Last mapped: 2026-12-23._

## What it is

**Decided.** Domain triage (D-81): Backups and Transfers is a **Later** row. It is not in the base product before public launch.

**Idea.** Backups and transfers of workspace data: scheduled copies, restore points, and moving a workspace or its content to another place. No product choice has been made on scope or how it works.

## What it is not

- Not in the base product before public launch (D-81).
- Not decided. The scope is open.
- Not Export. Export is a download a person starts, with open files and app data (D-57); see [Export](Export.md).
- Not History and Restore. History works like Git with named versions, branches and merges (D-58); see [History and Restore](History-and-restore.md).

## How people work in it

### Workflow: Restore from a backup (Idea — needs a decision)

- **Goal:** get a workspace or folder back after a bad change or loss.
- **Steps:** pick a backup or time; choose a workspace, folder or item to restore; restore it to a new folder or over the old one; conflicts or overlaps wait for a person (D-52). **Open:** all of this.
- **What good looks like:** nothing is overwritten silently, and a person sees what will change before restore.
- **Example:** Maya restores `Launch plan.md` from yesterday's backup after an agent removes a section.

### Guide: Export your workspace today (Decided base)

1. Open Settings → Export and pick the scope: everything, content files only, a folder or single items (D-57).
2. Click Download workspace. The zip holds workspace files and app data as readable files (D-57).
3. Read the README inside the zip, then the folders you need.
4. See [Export](Export.md) for the full base.

## How agents work in it

- **Idea:** an agent could run a backup or restore through tools, with a person's approval. **Open** (D-45, D-46).
- **Decided:** agent runs and changes are recorded in the activity record (D-66).

## What is decided

D-45, D-46, D-52, D-57, D-58, D-66, D-81. See [Decisions](../Decisions.md).

## What is proposed

No proposals yet. Research and a grill come later.

## What is research

No research notes yet for this domain.

## What is an idea

- Scheduled backups and restore points.
- Restore for one note, folder or whole workspace.
- Backups to connected cloud drives.
- Moving or transferring a workspace to another owner or workspace.
- Encrypted backups and a restore preview.

## Open questions

- What Backups and Transfers covers and when it is built.
- What is backed up: files only, or files and app data (D-13).
- Where backups live, how long they are kept, and who pays for the space (D-61).
- How restore fits conflicts (D-52) and history (D-58).
- What "transfer" means: moving a workspace, sharing a copy, or both.

## Research

None yet.
