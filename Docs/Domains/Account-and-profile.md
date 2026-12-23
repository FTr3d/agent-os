# Account and profile

_Status: sign-in is **Decided**; most other parts are **Open**. Last mapped: 2026-12-20._

## What it is

**Decided.** A person has an account so they can sign in, belong to workspaces, and keep their own personal agents. Sign-in must be as smooth and easy as possible. Email and password, Google, GitHub and Apple are supported, plus other common methods where they help (for example Microsoft, magic link, passkeys). Teams can add single sign-on (SSO) later (D-24).

A workspace belongs to one or more people (D-14). A personal agent belongs to one person's account and acts with that person's access (D-15, D-23). Each person can switch notification channels on or off (D-43). A new person gets a guided start (D-47).

## What it is not

- Not a workspace (D-14).
- Not only for email sign-in; common methods are included (D-24).
- Not fully mapped. Profile details, security settings and account deletion are still **Open**.

## How people work in it

### Workflow: Sign in for the first time (Proposal)

- **Goal:** get into Agent OS with as little friction as possible.
- **Steps:** open Agent OS; choose Google, GitHub, Apple, email and password, or another shown method (D-24); if the account is new, the guided first run starts (D-47); skip or connect an agent; land in `My workspace`.
- **What good looks like:** one or two clicks from sign-in to a useful workspace.
- **Example:** Maya clicks "Continue with Google" and lands in first-run setup.

### Guide: Sign in with email and password (Proposal)

1. Choose email.
2. Enter your email and password, or create the account.
3. Confirm your email if asked.
4. Add a second sign-in method later in Settings → Account.

## How agents work in it

- Personal agents belong to the account and act with the owner's access; the owner can set limits; never more access than the owner (D-15, D-23).
- Agents never sign in as a person. **Open:** how a person reviews and removes an agent's connections.

## What is decided

D-14, D-15, D-23, D-24, D-43, D-47, D-57. See [Decisions](../Decisions.md). Profile fields are not decided.

## What is proposed

- Profile shows display name, avatar from the sign-in provider, and time zone.
- Settings → Account lets a person add sign-in methods, see devices and delete the account.
- Two-factor authentication for password sign-in.

## What is research

Old Account and Profile, Admin and Security research files. Not choices.

## What is an idea

- Passkeys as a main sign-in method.
- Single sign-on, user provisioning and domain claims for companies (Admin and Security).

## Open questions

- What the profile holds; whether a person has a public profile; account deletion and data download (export is D-57).
- Which extra sign-in methods join first; how sessions and devices are managed; two-factor authentication.
- Team and SSO details (later, Admin and Security).

## Research

- [Account and Profile feature research](../../research/account-and-profile/feature-research.md)
- [Admin and Security feature research](../../research/admin-and-security/feature-research.md)
