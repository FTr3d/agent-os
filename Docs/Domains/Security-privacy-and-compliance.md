# Security, privacy and compliance

_This doc describes the Security, privacy and compliance domain. Includes Admin and Security (Later), and Account and profile (D-222). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Security, privacy and compliance owns accounts and sign-in rules (sign-in methods, two-factor, device sessions, recovery), profile details, account deletion and data download, encryption and safe key storage, abuse and spam controls, the privacy promise and data handling, policy and legal pages, compliance and data regions, and the **Later** company admin layer (SSO, provisioning, domain claims, data controls). It does not own workspace roles, sharing and links (Permissions and sharing), who sees the activity record and its retention (Approvals and audit), notification channels (Comments and notifications), first run and onboarding (Workspace and folders), or prices and limits (Open with Q-68, D-256). (D-223)

### Everything is private by default
Nothing is public unless someone chooses it. (D-22)

### Roles, links and agent scope
Roles can limit actions, folders and single items or fields. (D-27, D-37) Public links allow view, comment or edit, and can be turned off. (D-28) Agents act inside their scope; outside it they must ask. Approvals can be one time or a lasting allow for that step. (D-23, D-46) A personal agent never has more access than its owner. (D-23) The rules live in [Permissions and sharing](Permissions-and-sharing.md).

### The activity record
Each workspace keeps an activity record with who or what did each action. Who can see it and how long it is kept are set per workspace. (D-66, D-70, D-218) The record is append-only and keeps entries after an item is deleted. (D-217)

### An account for sign-in, workspaces and personal agents
A person has an account so they can sign in, belong to workspaces, and keep their own personal agents. A workspace belongs to one or more people, and a person can belong to several workspaces. (D-14, D-15)

### Sign-in methods
Sign-in must be smooth and easy. Base sign-in includes email and password, Google, GitHub, Apple, Microsoft, magic link by email and passkeys. A person can add more than one method in Settings → Account and sign in with any of them. Teams can add single sign-on (SSO) later. (D-24, D-226)

### Two-factor sign-in
Two-factor sign-in is part of the base product, optional for each person on email and password accounts: an authenticator app code or a passkey as the second step. Recovery codes are shown once to save. Turning it on asks for a code again when a new device signs in. (D-227)

### Devices and sessions
Settings → Account lists signed-in devices and sessions (browser or app, last active, rough location if known). A person can end any session or sign out everywhere, and ending a session stops access at once. A session can be remembered for a set time (for example 30 days), then asks to sign in again. Workspace owners and admins cannot see or end another person's sessions; they remove the member instead. A sign-in history page stays an **Idea**. (D-228)

### Recovery when someone cannot sign in
Recovery is self-service: reset the password by an email link; with two-factor on, use the saved recovery codes. Agent OS support never unlocks an account or bypasses two-factor. A workspace should keep more than one owner. (D-229)

### Profile
A profile holds display name, an avatar (from the sign-in provider or uploaded), time zone, and an optional short bio or role title. People who share a workspace see it. There is no public profile page in the base (a public profile stays an **Idea**). A person's email is shown to workspace owners and admins for administration and to nobody else. (D-224)

### Deleting the account and downloading data
A person can delete their account in Settings → Account. Deletion removes their profile, personal settings, personal agents, personal chats and sessions. In workspaces, their comments and activity record entries stay with the name "Deleted member" (D-217 keeps the record append-only). A person must transfer or give up workspace ownership first, and the last owner must transfer it or delete the workspace (Workspace and folders, D-121). A person can download their account data (profile, personal settings and personal agent chat history) as a file from Settings → Account; workspace content stays with the workspace export (D-57). (D-225)

### Encryption and key storage
Model and connection keys are stored as secrets, encrypted at rest and never shown after saving, and never appear in files, chats, logs, exports or the activity record (D-175). Traffic between apps, devices and servers is encrypted in transit. Workspace content is encrypted at rest on the hosted service. End-to-end encryption for notes stays an **Idea**. Exact standards and key management are Stage 2. (D-230)

### Notifications
Agent OS tells people about comments, approvals and invites in four channels, and each person can switch each channel on or off. (D-43, D-201) Notices never show content from an item the receiver cannot open. (D-205)

### Abuse and spam controls
Rate limits apply to public links, comment links, invites, sign-in and hosted endpoints. The report button on library items and workspace blocks stay (D-184). Public comment links get extra limits and repeated posts can be hidden. Self-hosters can adjust limits. Exact limits are Stage 2 and NFR-04. (D-231) A visitor who comments or edits through a public link must have a free account (D-234).

### Open source, export and offline
The whole app is open source under AGPL 3.0, and self-hosting is free. (D-16, D-48) People can export everything as open files. (D-57) Every app works offline with a full copy. (D-59)

### Privacy promise and legal pages
Agent OS never trains models on people's content and never sells data. A self-hosted install sends nothing to the hosted service. The hosted service collects usage and error data only if a person turns it on (off by default). (D-89) The hosted service provides a privacy policy, terms of service, and a data-processing agreement for teams, in plain language, linked from the sign-in screen and in the app. Compliance reports, audits and data regions stay **Ideas** or **Open**; which laws apply and where data is stored are decided before public launch. (D-232)

### Scope of this domain
**Proposal and Open.** Security standards and key management (Stage 2, D-230), exact abuse limits (Stage 2, D-231), compliance reports, audits and data regions, which laws apply, and the exact admin layer remain **Proposal** or **Open**. The privacy promise (D-89), encryption at rest and in transit (D-230), and the legal pages (D-232) are settled.

### Company admin layer (Later: Idea and Open)
Admin and Security is a **Later** row (D-81, D-165): it is not part of the core product. It is the admin layer above permissions for companies and teams: single sign-on, user provisioning, domain claims and data controls. No product choice has been made on scope or how it works. (D-233)

## What it is not

- Not a copy of Permissions and sharing. Roles, sharing and public links live there; this domain covers account safety, data protection, legal pages and abuse.
- Not company controls in the base product. Company controls such as SSO, user provisioning and domain claims are the **Later** part of this domain (D-81, D-233).
- Not workspace permissions and sharing. Roles, sharing notes and folders, public links, agent scopes and approvals live in [Permissions and sharing](Permissions-and-sharing.md) (D-22, D-27, D-28, D-37).
- Not settled on compliance, audits, data regions or exact security standards.
- Not a separate Account and profile domain. Account, profile, sign-in and personal agents live here (D-222, D-223).
- Not open comment links. A visitor needs a free account to comment or edit through a public link; view links stay open to anyone (D-234).
- Not a support back door. Agent OS support never unlocks an account or bypasses two-factor (D-229).

## How people work in it

### Workflows

#### Workflow: Sign in for the first time (Proposal)

- **Goal:** get into Agent OS with as little friction as possible.
- **Steps:** open Agent OS; choose Google, GitHub, Apple, Microsoft, email and password, a magic link, a passkey or another shown method (D-24, D-226); if the account is new, the guided first run starts (D-47; see [Workspace and folders](Workspace-and-folders.md)); skip or connect an agent; land in `My workspace`.
- **What good looks like:** one or two clicks from sign-in to a useful workspace.
- **Example:** Maya clicks "Continue with Google" and lands in first-run setup.

#### Workflow: Protect an account with a second step (Proposal)

- **Goal:** a stolen password alone does not open the account.
- **Steps:** turn on two-factor sign-in in Settings → Account (D-227); choose an authenticator app code or a passkey as the second step; save the recovery codes shown once (D-227); open Settings → Account to see devices and sessions; end a session on a lost device (D-228).
- **What good looks like:** a person sees every device that is signed in and can end any session; a new device asks for a second step.
- **Example:** Maya loses her laptop. She opens Settings → Account on her phone, sees the laptop session and ends it.

#### Workflow: Recover a lost sign-in (Proposal)

- **Goal:** get back in when the password is forgotten.
- **Steps:** reset the password by the email link (D-229); if two-factor is on, enter a saved recovery code (D-229); if every method is lost, a workspace owner removes the member and invites them again (D-229); Agent OS support cannot unlock the account.
- **What good looks like:** recovery works without support, and a lost phone does not lock a workspace out because another owner exists.

#### Workflow: Comment on a public link (Proposal)

- **Goal:** let a client comment on a shared note without joining the workspace.
- **Steps:** the sharer sends a link with "can comment" (D-28); the client opens it and creates a free account or signs in (D-234); the client comments, and the comment shows under their account name; comments live in Agent OS data (D-33); owners and admins can hide or delete any comment (D-200); the sharer turns the link off when done, and access stops at once (D-209).
- **What good looks like:** comments arrive from named accounts, spam is rare, and the link can be stopped at any time.
- **Example:** a contractor creates a free account, comments "Change the second price" on `Pricing`, and Maya replies and resolves the thread.

#### Workflow: Keep a client's work private (Proposal on settled rules)

- **Goal:** a contractor sees one note, and nothing else in the workspace.
- **Steps:** create the workspace; it is private by default (D-22); invite only the people who need it with a role limited to chosen folders or fields (D-27, D-37); share one note by public link with view or comment only, and turn the link off when the work ends (D-28, D-209); give agents only the scope and tools they need (D-23, D-45).
- **What good looks like:** a person can see who can open an item and stop access; no item is public unless chosen.
- **Example:** a contractor opens the link to `Pricing` and comments under their account name. They cannot open the rest of `Work`. The link is turned off after the review.

#### Workflow: Enforce company sign-in and manage accounts (Idea — Later)

- **Goal:** a company controls who can join and how they sign in.
- **Steps:** a company admin connects its sign-in provider (single sign-on); it claims the company domain; new people get accounts and roles automatically; the admin sets data controls and can remove access. **Open:** all of this, and the company admin layer stays **Later** (D-233).
- **What good looks like:** people sign in with the company account, access follows roles, and one owner stays in control.
- **Example:** Sam's company requires single sign-on for its `Work` workspace and removes a contractor's access when the contract ends.

### Guides

#### Guide: Sign in with email and password (Proposal)

1. Choose email.
2. Enter your email and password, or create the account.
3. Confirm your email if asked.
4. Add a second sign-in method in Settings → Account (D-226).

#### Guide: Check who can open a note (Proposal)

1. Open the note.
2. Open Share.
3. See who in the workspace has a role that can open it (D-27, D-37).
4. See any person shares and public links, with the level (view, comment or edit) and an off switch (D-28).
5. See which agents have a scope that includes the note (D-23).
6. Check the activity record for sharing changes (D-66, D-70).

#### Guide: Delete your account (Proposal)

1. Transfer or give up any workspace you own first; the last owner must transfer the workspace or delete it (D-121, D-225).
2. Open Settings → Account and choose Delete account.
3. Choose whether to download your account data first (D-225).
4. Confirm; your profile, personal settings, personal agents, personal chats and sessions are removed (D-225).
5. Your comments and activity entries stay as "Deleted member" (D-217, D-225).

## How agents work in it

### Agents act with their owner's access
Personal agents belong to the account and act with their owner's access, never more, and the owner can set limits. (D-15, D-23)

### Agents never sign in as a person
Agents never sign in as a person and never get a person's login session. Keys are stored as secrets and never shown. A person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once. (D-175)

### Workspace agents ask outside their scope
Workspace agents get a role and scope; outside it they ask. Approvals can last for a step. (D-23, D-46)

### Every agent action is recorded
Every agent run, tool action, approval and sharing change is written to the activity record. (D-66) Who can read it and how long it is kept are set per workspace. (D-70) Agents can search and read the record when the person or role they act for can see it, inside scope. (D-173)

### Company controls on agents (Idea)
Company admins could limit what agents may do across the workspace. **Open.** (D-23)

### Agent security rules
Plugin access is shown before install and limited to the permissions a person approved; one plugin cannot read another plugin's data or any key (D-178, D-180). Keys for models and connections are stored as secrets and never shown (D-175); agents can read the activity record when the person or role they act for can see it (D-173). Personal agents never have more access than their owner (D-23).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Exact security standards and key management (Stage 2, D-230).
- Exact rate limits and spam detection details (Stage 2, D-231).
- The sign-in screen, the Settings → Account layout, the two-factor setup flow, the device list and recovery codes screens.
- Exact legal page wording and where they are linked (D-232).
- A safety settings page for the workspace: who sees the activity record, how long it is kept, and public link controls.
- Session remember time and its default (for example 30 days, D-228).
- Which extra sign-in methods need more setup than others.

## What is research

No research notes for this domain. Related old research: [Admin and Security](../../research/admin-and-security/feature-research.md), [Account and Profile](../../research/account-and-profile/feature-research.md) and [Permissions](../../research/permissions/feature-research.md). They are not choices.

## What is an idea

- A public profile page with a web address (D-224).
- A sign-in history page (D-228).
- End-to-end encryption for notes (D-230).
- Company data controls and retention rules (Later).
- An admin console for a company's workspaces (Later).
- Encryption choices, such as encryption at rest and end-to-end encryption for notes.
- Data regions for hosted workspaces.
- Compliance reports or audits (for example SOC 2 or GDPR readiness). None are settled.
- Abuse rate limits and spam detection beyond the base controls.

## Open questions

- Which laws apply and where data is stored (decided before public launch, D-232).
- Whether any compliance reports or audits are needed, and for whom.
- Exact security standards, key management and data regions (Stage 2, D-230).
- Session remember time default and exact wording (**Proposal**, D-228).
- What Admin and Security covers (Later, D-233).
- Which sign-in and provisioning standards to support; how company controls work with custom roles (D-37); who can claim a domain and what happens when people leave.
- Which plan includes admin features (D-61).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

None.
