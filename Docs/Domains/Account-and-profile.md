# Account and profile

_This doc describes the Account and profile domain. Includes Onboarding. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### An account for sign-in, workspaces and personal agents
A person has an account so they can sign in, belong to workspaces, and keep their own personal agents. A workspace belongs to one or more people. (D-14, D-15)

### Simple sign-in methods
Sign-in must be as smooth and easy as possible. Email and password, Google, GitHub and Apple are supported, plus other common methods where they help (for example Microsoft, magic link, passkeys). Teams can add single sign-on (SSO). (D-24)

### Personal agents and notifications
A personal agent belongs to one person's account and acts with that person's access. Each person can switch notification channels on or off. A new person gets a guided start. (D-15, D-23, D-43, D-47)

### First run gives a ready workspace
First run is a guided start with a ready workspace: a new person picks what they mostly do (notes, writing, code, team), connects an agent or model or skips that step, and lands in a workspace with a welcome note, a sample task and a quick tour they can delete (D-47). Sign-in must be as smooth and easy as possible (D-24). Ready-made agent helpers work out of the box (D-49). Guided importers exist for major tools: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more (D-56).

## What it is not

- Not a workspace (D-14).
- Not only for email sign-in; common methods are included (D-24).
- Not a lock-in; export covers the content as open files (D-57).
- Profile details, security settings and account deletion are **Open**.
- Not an empty workspace with no help (D-47).
- Not import-only. Import stays available (D-56).
- Not lessons only. Lessons in the app are an unmapped **Idea**.

## How people work in it

### Workflows

#### Workflow: Sign in for the first time (Proposal)

- **Goal:** get into Agent OS with as little friction as possible.
- **Steps:** open Agent OS; choose Google, GitHub, Apple, email and password, or another shown method (D-24); if the account is new, the guided first run starts (D-47); skip or connect an agent; land in `My workspace`.
- **What good looks like:** one or two clicks from sign-in to a useful workspace.
- **Example:** Maya clicks "Continue with Google" and lands in first-run setup.

#### Workflow: Your first ten minutes (Proposal)

- **Goal:** a new person gets a useful workspace fast.
- **Steps:** sign in with Google, GitHub, Apple, email or another method (D-24); pick what you mostly do: notes, writing, code or team (D-47); connect an agent or model, or click Skip (D-47); land in `My workspace` with a welcome note, a sample task and a quick tour; delete the sample when ready (D-47); use a ready-made agent helper (D-49).
- **What good looks like:** the person writes or edits something real in the first few minutes and knows where agents live.
- **Example:** Maya picks "Notes and writing", clicks Skip on the agent step, reads the welcome note and completes the sample task.

#### Workflow: Bring a whole workspace from another tool (Proposal)

- **Goal:** move notes from Obsidian or Notion.
- **Steps:** pick the matching guided importer (Obsidian, Notion, Evernote, Apple Notes, Google Docs and more) (D-56); imported notes become real files in a folder (D-13); front matter fields come in as fields (D-38). **Open:** details per tool and where imports land.
- **What good looks like:** the person's notes and links work after import and stay real files.

### Guides

#### Guide: Sign in with email and password (Proposal)

1. Choose email.
2. Enter your email and password, or create the account.
3. Confirm your email if asked.
4. Add a second sign-in method in Settings → Account.

#### Guide: Finish first-run setup (Proposal)

1. Sign in (D-24).
2. Pick what you mostly do (D-47).
3. Connect an agent or model, or skip (D-47).
4. Open the welcome note and try the sample task; delete them when done (D-47).
5. Import or connect a folder if you brought work with you (D-19, D-56).

## How agents work in it

### Personal agents act with the owner's access
Personal agents belong to the account and act with the owner's access; the owner can set limits; personal agents never have more access than the owner. (D-15, D-23)

### Agents never sign in as a person
Agents never sign in as a person and never get a person's login session. Keys are stored as secrets and never shown. A person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once. (D-175)

### Agent connection is part of first run
Connecting an agent or model is part of first run and can be skipped (D-47). Common connectors and model providers are one click (D-41); plugins add more (D-44).

### Helpers work out of the box
Ready-made agent helpers work out of the box (D-49).

### Workspace agents need a role and scope
Workspace agents need scopes and roles set by an owner, admin or a custom role (D-23, D-29).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled. Profile fields are not decided.

## What is proposed

- Profile shows display name, avatar from the sign-in provider, and time zone.
- Settings → Account lets a person add sign-in methods, see devices and delete the account.
- Two-factor authentication for password sign-in.
- The choices on the "what do you mostly do" screen: notes, writing, code, team.
- Sample content: one welcome note, one sample task, one short tour.
- Import sits on the workspace home and at the end of first run.
- Lessons in the app.

## What is research

Old Onboarding and Lessons, Account and Profile, and Import and Migration research files. Not choices.

## What is an idea

- Passkeys as a main sign-in method.
- Single sign-on, user provisioning and domain claims for companies (the **Later** part of [Security, privacy and compliance](Security-privacy-and-compliance.md), D-81).
- Team onboarding with roles and a sample workspace.
- Interactive lessons and checklists in the app.
- Templates in the sharing library (see [Connections and plugins](Connections-and-plugins.md)).

## Open questions

- What the profile holds; whether a person has a public profile; account deletion and data download (export is D-57).
- Which extra sign-in methods are included; how sessions and devices are managed; two-factor authentication.
- Team and SSO details (the **Later** part of [Security, privacy and compliance](Security-privacy-and-compliance.md)).
- Exact onboarding steps and words; what the tour shows; which importers to support and where imports land.
- Team setup and invitations during onboarding; where the plan prompt appears (the free plan is D-48; plan limits are D-61).

## Research

- [Account and Profile feature research](../../research/account-and-profile/feature-research.md)
- [Admin and Security feature research](../../research/admin-and-security/feature-research.md)
- [Onboarding and Lessons feature research](../../research/onboarding-and-lessons/feature-research.md)
- [Import and Migration feature research](../../research/import-and-migration/feature-research.md)
