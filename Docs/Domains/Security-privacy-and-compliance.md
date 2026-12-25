# Security, privacy and compliance

_This doc describes the Security, privacy and compliance domain. Includes Admin and Security (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Everything is private by default
Nothing is public unless someone chooses it. (D-22)

### Roles, links and agent scope
Roles can limit actions, folders and single items or fields. (D-27, D-37) Public links allow view, comment or edit, and can be turned off. (D-28) Agents act inside their scope; outside it they must ask. Approvals can be one time or a lasting allow for that step. (D-23, D-46) A personal agent never has more access than its owner. (D-23) The rules live in [Permissions and sharing](Permissions-and-sharing.md).

### The activity record
Each workspace keeps an activity record with who or what did each action. Who can see it and how long it is kept are set per workspace. (D-66, D-70)

### Sign-in and accounts
Sign-in must be smooth: email and password, Google, GitHub and Apple, plus other common methods where they help; teams can add single sign-on (SSO). (D-24)

### Open source, export and offline
The whole app is open source under AGPL 3.0, and self-hosting is free. (D-16, D-48) People can export everything as open files. (D-57) Every app works offline with a full copy. (D-59)

### Notifications
Agent OS tells people about comments, approvals and invites in four channels, and each person can switch each channel on or off. (D-43, D-201) Notices never show content from an item the receiver cannot open. (D-205)

### Agent keys and sign-in
Agents never sign in as a person. Keys for models and connections are stored as secrets and never show in chats, files, exports or the activity record. A person can see which connections an agent uses and remove them in Settings → Agents. (D-175)

### Privacy promise
Agent OS never trains models on people's content and never sells data. A self-hosted install sends nothing to the hosted service. The hosted service collects usage and error data only if a person turns it on (off by default). (D-89)

### Scope of this domain
**Idea and Open.** This domain covers two-factor sign-in, device sessions, encryption, safe key storage, abuse and spam controls, privacy, terms and legal data rules. The privacy promise is settled (D-89). The rest — security controls, encryption, abuse controls, policy pages and legal data rules — is **Proposal** or **Open**.

### Company admin layer (Later: Idea and Open)
Admin and Security is a **Later** row (D-81, D-165): it is not part of the core product. It is the admin layer above permissions for companies and teams: single sign-on, user provisioning, domain claims and data controls. No product choice has been made on scope or how it works.

## What it is not

- Not a copy of Permissions and sharing. Roles, sharing and public links live there; this domain covers account safety, data protection, legal pages and abuse.
- Not company controls only. Company controls such as SSO, user provisioning and domain claims are the **Later** part of this domain (D-81, D-165); they are not decided.
- Not workspace permissions and sharing. Roles, sharing notes and folders, public links, agent scopes and approvals live in [Permissions and sharing](Permissions-and-sharing.md) (D-22, D-27, D-28, D-37).
- Not settled on encryption, two-factor sign-in, compliance or data regions.

## How people work in it

### Workflows

#### Workflow: Keep a client's work private (Proposal on settled rules)

- **Goal:** a contractor sees one note, and nothing else in the workspace.
- **Steps:** create the workspace; it is private by default (D-22); invite only the people who need it with a role limited to chosen folders or fields (D-27, D-37); share one note by public link with view or comment only, and turn the link off when the work ends (D-28); give agents only the scope and tools they need (D-23, D-45).
- **What good looks like:** a person can see who can open an item and stop access; no item is public unless chosen.
- **Example:** a contractor opens the link to `Pricing` and comments. They cannot open the rest of `Work`. The link is turned off after the review (D-28).

#### Workflow: Protect an account with a second step (Proposal)

- **Goal:** a stolen password alone does not open the account.
- **Steps:** turn on two-factor sign-in (Proposal; D-24 does not settle it); use a second sign-in method such as a passkey or a code (D-24); open Settings → Account to see devices and sessions; end a session on a lost device (Proposal).
- **What good looks like:** a person sees every device that is signed in and can end any session. **Open:** whether two-factor sign-in and a device list are part of the base product.
- **Example:** Maya loses her laptop. She opens Settings → Account on her phone, sees the laptop session and ends it. (The screen and steps are **Proposal**.)

### Guides

#### Workflow: Enforce company sign-in and manage accounts (Idea — needs a decision)

- **Goal:** a company controls who can join and how they sign in.
- **Steps:** a company admin connects its sign-in provider (single sign-on); it claims the company domain; new people get accounts and roles automatically; the admin sets data controls and can remove access. **Open:** all of this.
- **What good looks like:** people sign in with the company account, access follows roles, and one owner stays in control.
- **Example:** Sam's company requires single sign-on for its `Work` workspace and removes a contractor's access when the contract ends.

### Guides

#### Guide: Check who can open a note (Proposal)

1. Open the note.
2. Open Share.
3. See who in the workspace has a role that can open it (D-27, D-37).
4. See any person shares and public links, with the level (view, comment or edit) and an off switch (D-28).
5. See which agents have a scope that includes the note (D-23).
6. Check the activity record for sharing changes (D-66, D-70).

## How agents work in it

### Agents act with their owner's access
Personal agents act with their owner's access, never more, and the owner can set limits. (D-23)

### Workspace agents ask outside their scope
Workspace agents get a role and scope; outside it they ask. Approvals can last for a step. (D-23, D-46)

### Every agent action is recorded
Every agent run, tool action, approval and sharing change is written to the activity record. (D-66) Who can read it and how long it is kept are set per workspace. (D-70) Agents can search and read the record when the person or role they act for can see it, inside scope. (D-173)

### Company controls on agents (Idea)
Company admins could limit what agents may do across the workspace. **Open.** (D-23)

### Open agent security questions
Plugin access is shown before install and limited to the permissions a person approved; one plugin cannot read another plugin's data or any key (D-178, D-180). Keys for models and connections are stored as secrets and never shown (D-175); agents can read the activity record when the person or role they act for can see it (D-173).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Two-factor sign-in for password accounts, and a list of devices and sessions with an end action.
- A safety settings page for the workspace: who sees the activity record, how long it is kept, and public link controls.
- Privacy and terms pages, and a data-processing page for teams.
- Abuse and spam controls: limits on public links, abuse rate limits and spam detection. Report buttons on items and plugins, and workspace blocks, are settled (D-184).

## What is research

No research notes for this domain. Related old research: [Admin and Security](../../research/admin-and-security/feature-research.md), [Account and Profile](../../research/account-and-profile/feature-research.md) and [Permissions](../../research/permissions/feature-research.md). They are not choices.

## What is an idea

- Passkeys as a main sign-in method (an example in D-24).
- Single sign-on, user provisioning and domain claims for companies (the **Later** part of this domain, D-81).
- Company data controls and retention rules.
- An admin console for a company's workspaces.
- Encryption choices, such as encryption at rest and end-to-end encryption for notes.
- Data regions for hosted workspaces.
- Compliance reports or audits (for example SOC 2 or GDPR readiness). None are settled.
- An account security page with sign-in history.
- Abuse rate limits and spam detection.

## Open questions

- Which security controls are part of the base product: two-factor sign-in, device sessions, passkeys, sign-in history?
- How are encryption keys stored? What is encrypted at rest and in transit? Model and connection keys are stored as secrets and never shown (D-175).
- Which legal rules apply, in which regions, and what privacy policy, terms and data-processing pages are needed?
- What data is kept, for how long, and how is an account or workspace deleted? (Export is D-57; activity retention is set per workspace by D-70.)
- What usage and error data the hosted service collects if a person turns it on, and how they turn it off (off by default, D-89).
- What abuse rate limits and spam detection are needed for public links, workspace invites, plugins and the hosted service? (Report buttons and workspace blocks are settled, D-184.)
- Are any compliance reports or audits needed, and for whom?
- How does self-hosting fit security updates and disclosures (D-16, D-48)?
- What Admin and Security covers.
- Which sign-in and provisioning standards to support.
- How company controls work with custom roles (D-37).
- Who can claim a domain, and what happens when people leave.
- Data controls, audit exports and data regions.
- Which plan includes admin features (D-61).

## Research

None.
