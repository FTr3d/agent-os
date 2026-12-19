# Account and Profile Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Account and Profile](Account%20and%20Profile.md) domain.

Tools researched: Auth0, Clerk, Okta, Google Workspace Admin, 1Password, Doppler; Stripe, Paddle, Lemon Squeezy.

How we researched it: web search and page reads over product help docs, developer guides and API references. Most evidence comes from search excerpts because direct page opens were rate limited. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Account and Profile](Account%20and%20Profile.md).

## Feature catalogue

| Feature                                     | Tool (core or add-on)         | How it behaves and the workflow it shows (what good looks like)                                                                                                                                   | Reference link                                                                                             | Fit with Agent OS (file rules and domain map)                                                                            |
| ------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| User object with synced attributes          | Clerk (core)                  | A user has profile fields; changes made in the IdP sync down through Directory Sync and fire user.updated. Good: one source of truth for name and email.                                          | <https://clerk.com/docs/guides/configure/auth-strategies/enterprise-connections/directory-sync>            | Account and Profile holds the person record; workspace membership stays separate.                                        |
| Account portal for sign-in and sign-up      | Clerk (core)                  | Hosted pages handle sign-in, sign-up and account actions; invite links and sign-up redirect into the app.                                                                                         | <https://clerk.com/docs/guides/users/inviting>                                                             | Baseline for a plain account screen separate from workspace settings.                                                    |
| Organization profile component              | Clerk (Organizations)         | A prebuilt profile screen where members manage the organization and admins handle security such as SSO and Directory Sync, with attribute mapping and a provisioning test.                        | <https://clerk.com/docs/guides/configure/auth-strategies/enterprise-connections/self-serve-directory-sync> | Shows the split: personal profile vs workspace settings vs admin security.                                               |
| User lifecycle status                       | Okta (core)                   | Statuses include STAGED, ACTIVE, SUSPENDED, DEPROVISIONED. Activate works from STAGED or DEPROVISIONED; suspend works from ACTIVE and keeps assignments; each action is a named state transition. | <https://developer.okta.com/docs/api/openapi/okta-management/management/tag/UserLifecycle>                 | Profile can show a clear account state and only the actions valid for that state.                                        |
| Create and manage a person in the directory | Google Workspace Admin (core) | Admin adds a user with name, primary email and optional password; can add up to 10 at once or in bulk. Suspending blocks sign-in but keeps the profile and data.                                  | <https://knowledge.workspace.google.com/admin/users/add-an-account-for-a-new-user>                         | Account creation inside a managed workspace; ties to admin provisioning.                                                 |
| Global customer account vs store portal     | Lemon Squeezy (core)          | My Orders is a global account for a customer across any Lemon Squeezy-powered store. The Customer Portal is limited to one store and handles subscriptions, license keys and billing.             | <https://docs.lemonsqueezy.com/help/online-store/customer-portal>                                          | Mirrors person-level account vs workspace-scoped billing and settings.                                                   |
| CLI sign-in without copying secrets         | 1Password (core CLI)          | Sign in with fingerprint or account password, then read and write items and run scripts without copying secrets into plaintext.                                                                   | <https://www.1password.dev/cli>                                                                            | Account security posture for developer-style users; no plaintext keys in files.                                          |
| One person, several organizations           | Clerk (Organizations)         | The same user belongs to multiple organizations and switches active organization; role and data follow the active one.                                                                            | <https://clerk.com/docs/guides/organizations/overview>                                                     | Account is global; workspace context is chosen. Matches the owner answer that a person can belong to several workspaces. |

## Gaps and unreached sources

- Direct page opens via read_url were rate limited late in the session; most facts come from search result excerpts of the official docs listed above. A few numeric details (Clerk seat example, Stripe tier example) come from official docs and changelogs, not independent testing.
- Okta access request and approval workflows were not researched; the pages read did not cover a per-action approval queue. Clerk, Auth0 and Google Workspace docs read also show roles and audit rather than approval queues.
- Clerk articles describe event or consumption metering as not available yet and on the roadmap; this is a Clerk article claim, not a primary docs guarantee.
- Google Workspace audit log retention windows were not read beyond the 7-day default view; retention varies by edition and service.
- 1Password Events API audit events apply to Business accounts; Teams behaviour for the Events API was not verified.
