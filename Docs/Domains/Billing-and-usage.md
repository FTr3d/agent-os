# Billing and Usage

_This doc describes the Billing and Usage domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Payment method is **Open** (Q-68). Last mapped: 2026-12-22._

## What it is

### Free, personal and team plans
The hosted service has a free tier and paid plans. The free plan has limits (for example storage and cloud agent time). Paid personal and team plans add more. Self-hosting is free under AGPL 3.0. (D-48)

Hosted plans differ by a mix of limits: the free plan caps storage, cloud agent time and members per workspace; personal plans raise storage and cloud agent time; team plans add more members, shared controls and support. (D-61)

### Anyone can use Agent OS with their own setup
Anyone can use Agent OS with their own agents, models and folders (D-04), and outside agents use their own models and login (D-34). Agent OS is open source under AGPL 3.0 (D-16). Agent OS is a web app first and a hosted service long term (D-05). The Storage row is folded into this domain and [Workspace and folders](Workspace-and-folders.md) (D-81).

### Who pays first
Priority paid customers are individuals on personal plans; team plans are offered as well. Sharing and teams are part of the base product; this sets priority, not scope. (D-83)

Invited testers use the hosted service; public sign-up is open to everyone, and anyone may self-host the open code. (D-84)

### Self-hosting is first-class
Official install docs and a short install path, the same full app, no paid gate; hosted and self-host are both supported. (D-88)

### Payments and usage are Open
**Open.** How payments and usage work on the hosted service (Q-68). Prices, exact plan limits and the payment path are not settled.

**Proposal.** Settings → Plans and usage shows the current plan, usage meters (storage used against the limit, cloud agent time this month, members per workspace), and a short history of usage. A plans page compares free, personal and team, with upgrade and downgrade buttons. The usage page refreshes as work happens and warns a person before a limit is reached. Self-hosted installs have no hosted limits and no bill.

## What it is not

- Not a paywall around the code. Self-hosting is free under AGPL 3.0 (D-16, D-48).
- Not a charge for a person's own model use when they bring their own keys (**Proposal**, from Q-68 option A; not decided).
- Not a separate Storage domain. Storage limits and usage belong here and in [Workspace and folders](Workspace-and-folders.md) (D-81).
- Not the activity record. The activity record is a workspace history of actions (D-66, D-70); usage meters count resources against plan limits.

## How people work in it

### Workflows

#### Workflow: Check usage before a limit stops work (Proposal)

- **Goal:** see how close a workspace is to its limits.
- **Steps:** open Settings → Plans and usage; see storage at 8.2 GB of 10 GB, cloud agent time at 3 h of 5 h this month, and members at 2 of 2 (D-48, D-61); read what counts in each meter (**Proposal**); if a limit is close, upgrade on the plans page, or delete old files, or pause cloud agent runs; the details of payment are **Open** (Q-68).
- **What good looks like:** a person sees every limit and its use in one place, with a plain warning before a limit is hit.
- **Example:** Maya sees cloud agent time at 4 h 40 m of 5 h and turns off a weekly schedule until next month.

#### Workflow: Upgrade to a team plan (Proposal)

- **Goal:** add a third member and get team controls.
- **Steps:** open the plans page and compare personal and team plans (D-61); pick Team; pay through the payment path (**Open**, Q-68); the workspace gets more member seats, shared controls and support (D-61); the usage page shows the new limits at once (**Proposal**); Maya invites Sam with a role (D-22, D-27).
- **What good looks like:** the new limits apply straight away, and the old usage carries over.
- **Example:** Maya's team plan lets her add Sam as an editor and get team support.

#### Workflow: Run on your own server with your own keys (Proposal)

- **Goal:** use Agent OS without a hosted plan.
- **Steps:** host Agent OS under AGPL 3.0 (D-16, D-48); connect your own model provider or a local model such as Ollama or LM Studio (D-41); use your own folders or cloud drives (D-19); storage, agent time and members follow your own server, not hosted limits (D-48); there is no bill from Agent OS.
- **What good looks like:** self-hosting is free and needs no hosted account for billing.
- **Example:** Sam runs Agent OS on a home server with a local model and pays nothing to Agent OS.

### Guides

#### Guide: Understand your plan and usage (Proposal)

1. Open Settings → Plans and usage.
2. Check the current plan and each meter: storage, cloud agent time and members (D-48, D-61).
3. Open the plans page to compare free, personal and team (D-61).
4. Read what counts in each meter before you upgrade (**Proposal**).
5. Upgrade, downgrade or contact support. The payment steps are **Open** (Q-68).

## How agents work in it

### Cloud agent time is a plan limit
Cloud agent time is one of the limits plans differ by. Each cloud agent run uses cloud agent time. (D-48, D-61)

### Outside agents use their own models and login
Outside agents use their own models and login. Hosted plan limits for model use stay as Q-68 sets them (**Open**). (D-34)

### Every agent run is recorded
Every agent run and tool action is recorded in the workspace activity record. (D-66)

### What agents can do with plan data
- **Proposal:** an agent can read the current plan limits and usage so it can warn a person before a long run, or pick a lighter plan of steps.
- **Proposal:** a workspace owner can set a monthly ceiling for cloud agent time per agent or workflow; when it is reached, runs pause and the person gets a notice (D-43). **Idea, possibly Open.**
- **Proposal:** an agent cannot change a plan or start a payment; a person does that.

### Open items for agents
Plugin storage and cloud run time count toward the workspace plan limits, with no separate plugin quota (D-181). **Open:** whether bring-your-own keys have no model charge on hosted plans (Q-68 option A), and the exact numbers for plugin and connection usage.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled. Payment method is **Open**; see [Q-68 in Questions log](../Questions%20log.md#q-68--how-do-payments-and-usage-work-on-the-hosted-service).

## What is proposed

- The Plans and usage page: current plan, meters for storage, cloud agent time and members, usage history.
- The plans page: compare free, personal and team; upgrade and downgrade.
- What counts as storage: workspace files, attachments, history versions (counted, D-238) and recordings. Local folders stay on their own drive (**Open** in detail).
- What counts as cloud agent time: time a built-in cloud agent runs. Outside agents and local agents run on a person's own account or computer (D-34, D-35).
- Bring your own keys: a person's own model key or provider login has no extra model charge, following Q-68 option A (**Proposal** only; Q-68 is **Open**).
- Warnings at 80% and 100% of a limit, and what pauses when a limit is reached (for example new cloud agent runs or new uploads).
- Team plans are paid by the workspace owner; team controls and support come with team plans (D-61).
- Self-hosted installs show no hosted plan meters and no bill (D-48).

## What is research

The old Billing and Usage feature research describes billing and usage tools in other products. It is not a choice. Related old research: [Storage](../../research/storage/feature-research.md) (folded into this domain and Files and Sync, D-81).

## What is an idea

- Monthly and yearly billing, with a discount for a year.
- Invoices and receipts downloads; tax fields on invoices.
- Usage alerts by email or push (D-43).
- Spend caps per agent, workflow or workspace.
- A free trial of a paid plan.
- A supporter or donation tier.
- One bill for several workspaces a person owns (D-14).
- A usage export as CSV.

## Open questions

- How payments and usage work on the hosted service: the payment path, card or invoice, and the usage page (Q-68).
- Prices and exact limits for each plan (D-48, D-61).
- What counts toward storage: attachments, recordings and app data beyond history versions, which count (D-238); and what happens to files in local folders (D-19, D-58, D-61).
- What counts toward cloud agent time, and how scheduled and triggered runs are counted (D-51).
- Who in a team can see usage and change the plan: owner only or admins too (D-27, Q-50).
- What happens when a limit is reached: which actions pause, how long, and how a person restores service.
- What happens when a plan is downgraded with more storage or members than the new limit allows.
- Whether bring-your-own keys or providers carry any model charge (Q-68).
- Taxes, receipts and invoices, refunds and plan changes mid-month.

## Research

- [Billing and Usage feature research](../../research/billing-and-usage/feature-research.md)
- [Storage feature research](../../research/storage/feature-research.md)
