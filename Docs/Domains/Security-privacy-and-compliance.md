# Security, privacy and compliance

_Status: base choices **Decided**; security, privacy and legal details are **Proposal**, **Idea** and **Open**. Last mapped: 2026-12-22._

## What it is

**Decided base.** The rules that keep work private and safe start with permissions and sharing (see [Permissions and sharing](Permissions-and-sharing.md)) and the agent rules:

- Everything is private by default. Nothing is public unless someone chooses it (D-22).
- Roles can limit actions, folders and single items or fields (D-27, D-37). Public links allow view, comment or edit, and can be turned off (D-28).
- Agents act inside their scope; outside it they must ask. Approvals can be one time or a lasting allow for that step (D-23, D-46). A personal agent never has more access than its owner (D-23).
- Each workspace keeps an activity record with who or what did each action. Who can see it and how long it is kept are set per workspace (D-66, D-70).
- Sign-in must be smooth: email and password, Google, GitHub and Apple, plus other common methods where they help; teams can add single sign-on (SSO) later (D-24).
- The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48). People can export everything as open files (D-57). Every app works offline with a full copy (D-59).
- Agent OS tells people about comments, approvals and invites in four channels, and each person can switch each channel on or off (D-43).
- Privacy promise: Agent OS never trains models on people's content and never sells data. A self-hosted install sends nothing to the hosted service. The hosted service collects usage and error data only if a person turns it on (off by default) (D-89).

**Scope of this domain (Idea and Open).** The owner added this row on 2026-12-21: two-factor sign-in, device sessions, encryption, safe key storage, abuse and spam controls, privacy, terms and legal data rules. The privacy promise is decided (D-89). The rest — security controls, encryption, abuse controls, policy pages and legal data rules — is still **Proposal** or **Open**.

## What it is not

- Not a copy of Permissions and sharing. Roles, sharing and public links live there; this domain covers account safety, data protection, legal pages and abuse.
- Not the Admin and Security domain, which covers company controls such as SSO, user provisioning and domain claims.
- Not settled on encryption, two-factor sign-in, compliance or data regions.

## How people work in it

### Workflow: Keep a client's work private (Decided base + Proposal)

- **Goal:** a contractor sees one note, and nothing else in the workspace.
- **Steps:** create the workspace; it is private by default (D-22); invite only the people who need it with a role limited to chosen folders or fields (D-27, D-37); share one note by public link with view or comment only, and turn the link off when the work ends (D-28); give agents only the scope and tools they need (D-23, D-45).
- **What good looks like:** a person can see who can open an item and stop access; no item is public unless chosen.
- **Example:** a contractor opens the link to `Pricing` and comments. They cannot open the rest of `Work`. The link is turned off after the review (D-28).

### Workflow: Protect an account with a second step (Proposal — needs a decision)

- **Goal:** a stolen password alone does not open the account.
- **Steps:** turn on two-factor sign-in (Proposal; D-24 does not decide it); use a second sign-in method such as a passkey or a code (D-24); open Settings → Account to see devices and sessions; end a session on a lost device (Proposal).
- **What good looks like:** a person sees every device that is signed in and can end any session. **Open:** whether two-factor sign-in and a device list come at the start.
- **Example:** Maya loses her laptop. She opens Settings → Account on her phone, sees the laptop session and ends it. (The screen and steps are **Proposal**.)

### Guide: Check who can open a note (Proposal from decided base)

1. Open the note.
2. Open Share.
3. See who in the workspace has a role that can open it (D-27, D-37).
4. See any person shares and public links, with the level (view, comment or edit) and an off switch (D-28).
5. See which agents have a scope that includes the note (D-23).
6. Check the activity record for sharing changes (D-66, D-70).

## How agents work in it

- Personal agents act with their owner's access, never more, and the owner can set limits (D-23).
- Workspace agents get a role and scope; outside it they ask. Approvals can last for a step (D-23, D-46).
- Every agent run, tool action, approval and sharing change is written to the activity record (D-66). Who can read it and how long it is kept are set per workspace (D-70).
- **Open:** how keys for models and connections are stored; how a plugin's access is shown and limited; whether agents may read the activity record.

## What is decided

D-16, D-22, D-23, D-24, D-27, D-28, D-37, D-43, D-45, D-46, D-48, D-57, D-59, D-66, D-70, D-89. See [Decisions](../Decisions.md).

## What is proposed

- Two-factor sign-in for password accounts, and a list of devices and sessions with an end action.
- Safe storage for model and connection keys, kept out of workspace files, logs and exports.
- A safety settings page for the workspace: who sees the activity record, how long it is kept, and public link controls.
- Privacy and terms pages, and a data-processing page for teams.
- Abuse and spam controls: report a public link or plugin, and limits on public links.

## What is research

No research notes yet for this domain. Related old research: [Admin and Security](../../research/admin-and-security/feature-research.md), [Account and Profile](../../research/account-and-profile/feature-research.md) and [Permissions](../../research/permissions/feature-research.md). They are not choices.

## What is an idea

- Passkeys as a main sign-in method (an example in D-24).
- Single sign-on, user provisioning and domain claims for teams (Admin and Security).
- Encryption choices, such as encryption at rest and end-to-end encryption for notes.
- Data regions for hosted workspaces.
- Compliance reports or audits (for example SOC 2 or GDPR readiness). None are decided.
- An account security page with sign-in history.
- Abuse rate limits and spam detection.

## Open questions

- Which security controls come at the start: two-factor sign-in, device sessions, passkeys, sign-in history?
- How are encryption keys, model keys and connection keys stored? What is encrypted at rest and in transit?
- Which legal rules apply, in which regions, and what privacy policy, terms and data-processing pages are needed?
- What data is kept, for how long, and how is an account or workspace deleted? (Export is D-57; activity retention is set per workspace by D-70.)
- What usage and error data the hosted service collects if a person turns it on, and how they turn it off (off by default, D-89).
- What abuse and spam controls are needed for public links, workspace invites, plugins and the hosted service?
- Are any compliance reports or audits needed, and for whom?
- How does self-hosting fit security updates and disclosures (D-16, D-48)?

## Research

None yet.
