import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The shared shell on every surface (AGENTS.md "Shell and design invariants"):
 * one 58px icon strip, one 260px rail, and — on every surface — the rail's
 * view tab row beside the collapse chevron in the panel header. A surface is
 * a page; the chrome around it is the SAME chrome, not a per-surface copy.
 *
 * Two parts of that sentence are corrected here, and neither is papered over:
 *
 * 1. The tab row is `Notes · Archive · Sessions`. AGENTS.md still says
 *    `Notes · Chats · Archive · Sessions`; the `Chats` tab is stale. The
 *    product decision — docs/Screens/Screens Map.md §2.1, docs/Design/Design.md and the running app —
 *    is three tabs, and there is no Chats view in the rail at all:
 *    `switchView` accepts `"files" | "trash" | "sessions"` only
 *    (XWorkspace.tsx:3404). A fourth tab would be a failure, not a pass.
 * 2. `Archive` is CONDITIONAL: it renders only for the canonical workspace
 *    (`{!foreignWorkspace && …}` at XWorkspace.tsx:4540, inside the row built
 *    at 4530–4559). A shell-selected foreign workspace browses general files,
 *    has no trash of its own, and shows `Notes · Sessions`. The e2e seed
 *    (tests/browser/seed.ts) writes only the policy fixture and no suite route
 *    registers a second workspace (`POST /workspaces` would write
 *    state/workspaces.json into the shared data dir and change what every
 *    other spec boots into), so the foreign-workspace case is NOT reachable
 *    from this suite. It is documented from source instead of pretended: the
 *    three-label assertion below is the canonical-workspace contract.
 *
 * Selectors and expected values come from docs/Screens/Screens Map.md §1–§2 and the source.
 * This suite is never rendered locally (GitHub Actions is the only gate), so
 * these are the unverified assumptions, kept explicit:
 *
 * - `.panel-tabs .rail-tabs` (x-workspace.css:1100) is content-sized inside
 *   the header slot; the row holds ~135px of labels at 11.5px over an 8px
 *   gap, and the chevron lands strictly to its right. The CSS comment above
 *   `.panel-header` (styles.css:287) measures the whole 42px header row at
 *   ≤253.2px of the 260px column; the "one line beside the chevron" test
 *   below turns that arithmetic into a check.
 * - The phone layout (≤760px) keeps the row INLINE above the file list,
 *   because `tabsPortalTarget` is null when `phone` (XWorkspace.tsx:4516),
 *   and hides the panel sheet unless it is pinned open (styles.css phone
 *   block). The bottom strip is the surface switch there. The row lives in
 *   the always-mounted Notes workspace (App.tsx:331–334 mounts it with the
 *   session so "every surface shows the same files"), so on Kanban/Chat at
 *   phone width it exists but sits in the `hidden` Notes section.
 * - Grid tracks, collapse-to-0, page-not-card geometry and sideways scrolling
 *   are tests/browser/design-invariants.spec.ts and are deliberately NOT repeated here.
 */

/** SURFACES, in the strip's order (src/app/navigation.ts:3). */
const SURFACE_CASES = ["Notes", "Kanban", "Chat"] as const;

type SurfaceName = (typeof SURFACE_CASES)[number];

/** The rail's views, in order. Pinned product decision — see header §1. */
const VIEW_LABELS = ["Notes", "Archive", "Sessions"];

/** The rail's view row in the panel header (docs/Screens/Screens Map.md §2.1). */
const railRow = (page: Page) => page.locator(".panel-header .rail-tabs");

/** The collapse chevron in the same header (ShellPanel.tsx:65). */
const headerChevron = (page: Page) =>
  page.locator(".panel-header .panel-collapse");

/** The 58px icon strip. */
const iconStrip = (page: Page) => page.locator(".shell-strip");

/** The panel scaffold, mounted on every surface, collapsed to 0px by class. */
const shellPanel = (page: Page) => page.locator("#shell-panel");

/** The files tree region — the "list" the views swap out (§2.1). */
const filesTree = (page: Page) =>
  page.getByRole("region", { name: "Workspace file tree" });

/** Boot a surface by deep link (src/app/navigation.ts:88) and wait for the shell. */
async function openSurface(page: Page, surface: SurfaceName) {
  await page.goto(`/?surface=${surface}`);
  await expect(page.locator(`main[data-surface="${surface}"]`)).toBeVisible();
  await expect(page.locator(".app-shell")).toBeVisible();
}

type Reach = {
  /** The control sits inside an `[inert]` subtree. */
  inertAncestor: boolean;
  /** A hit test at its centre lands on the control itself. */
  hitSelf: boolean;
  /** Calling `.focus()` actually moved focus to it. */
  focusable: boolean;
};

/**
 * Reachability, not visibility: a collapsed rail is `opacity: 0` with a 0px
 * track (still "visible" to Playwright), so the honest question is whether a
 * person can hit or focus the control. Inert subtrees ignore both.
 */
function reachability(locator: Locator): Promise<Reach> {
  return locator.first().evaluate((element) => {
    const node = element as HTMLElement;
    const rect = node.getBoundingClientRect();
    const point =
      rect.width > 0 && rect.height > 0
        ? document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          )
        : null;
    node.focus();
    return {
      inertAncestor: node.closest("[inert]") !== null,
      hitSelf: point === node || (point !== null && node.contains(point)),
      focusable: document.activeElement === node,
    };
  });
}

/** Poll reachability: collapse/expand animates the track over 160ms. */
async function expectReach(
  locator: Locator,
  expected: "reachable" | "blocked",
  label: string,
) {
  await expect
    .poll(
      async () => {
        const state = await reachability(locator);
        // "blocked" covers all three ways a control can be out of reach: an
        // inert ancestor, a hit test that lands on something else (a 0px
        // column clipping it), or focus landing elsewhere.
        if (state.inertAncestor) return "blocked";
        return state.hitSelf && state.focusable ? "reachable" : "blocked";
      },
      { message: label },
    )
    .toBe(expected);
}

for (const surface of SURFACE_CASES) {
  test(`desktop · ${surface}: one shell, one rail row, one chevron`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      `${surface}: desktop shell chrome`,
    );
    await openSurface(page, surface);

    await expect(page.locator(".app-shell")).toHaveCount(1);
    await expect(iconStrip(page)).toHaveCount(1);
    await expect(shellPanel(page)).toHaveCount(1);
    // No duplicate rail: ONE view row on the page at all (the inline copy is
    // only for shell-less/phone renders, never beside the portalled one), and
    // the collapse control exists exactly once (ShellPanel.tsx:59–80).
    await expect(page.locator(".rail-tabs")).toHaveCount(1);
    await expect(railRow(page)).toHaveCount(1);
    await expect(headerChevron(page)).toHaveCount(1);
  });

  test(`desktop · ${surface}: the tab row is Notes · Archive · Sessions in the panel header`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      `${surface}: desktop shell chrome`,
    );
    await openSurface(page, surface);

    const row = railRow(page);
    await expect(row).toBeVisible();
    // Labels, in order, and nothing else. Canonical workspace: the foreign
    // workspace drops `Archive` (XWorkspace.tsx:4540) — see the header note;
    // that case is not reachable from this suite.
    await expect(row.getByRole("button")).toHaveText(VIEW_LABELS);
    // Both live in the one header row: tabs left, chevron right.
    await expect(page.locator(".panel-header .rail-tabs")).toHaveCount(1);
    await expect(page.locator(".panel-header .panel-collapse")).toHaveCount(1);
  });

  test(`desktop · ${surface}: the tab row holds one line beside the chevron`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      `${surface}: desktop shell chrome`,
    );
    await openSurface(page, surface);

    const row = railRow(page);
    await expect(row).toBeVisible();

    // One line at the 260px rail: the row is `flex-wrap: nowrap`, buttons are
    // `flex: 0 0 auto` and `white-space: nowrap` (x-workspace.css:1100–1123),
    // so "no wrap" shows up as (a) no vertical overflow, (b) every button on
    // the same top edge, and (c) the content fitting the row's own width —
    // the row is `flex: 0 1 auto; min-width: 0`, so if the labels outgrew the
    // header slot the row would shrink and scroll (scrollWidth > clientWidth)
    // rather than wrap. The +1px tolerances absorb the selected tab's 2px
    // underline at `bottom: -1px`, which is 1px of scrollable overflow.
    const fit = await row.evaluate((element) => {
      const buttons = Array.from(element.querySelectorAll("button"));
      const gap = Number.parseFloat(getComputedStyle(element).columnGap || "0");
      const content =
        buttons.reduce(
          (sum, button) => sum + button.getBoundingClientRect().width,
          0,
        ) +
        gap * Math.max(buttons.length - 1, 0);
      return {
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        contentWidth: content,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        tops: buttons.map((button) =>
          Math.round(button.getBoundingClientRect().top),
        ),
      };
    });
    expect(fit.scrollHeight, "the row is one line tall").toBeLessThanOrEqual(
      fit.clientHeight + 1,
    );
    expect(
      new Set(fit.tops).size,
      "all three labels share one baseline, none wrapped below",
    ).toBe(1);
    expect(
      fit.contentWidth,
      "the three labels + 8px gaps fit the header slot at 260px",
    ).toBeLessThanOrEqual(fit.clientWidth + 1);
    expect(
      fit.scrollWidth,
      "the row does not have to scroll horizontally to show the labels",
    ).toBeLessThanOrEqual(fit.clientWidth + 1);

    // The chevron sits BESIDE the group, not above/below it: the boxes
    // overlap vertically and the chevron starts to the right of the row.
    const rowBox = (await row.boundingBox())!;
    const chevronBox = (await headerChevron(page).boundingBox())!;
    const overlap =
      Math.min(rowBox.y + rowBox.height, chevronBox.y + chevronBox.height) -
      Math.max(rowBox.y, chevronBox.y);
    expect(overlap, "chevron and tabs share one line").toBeGreaterThan(0);
    expect(
      chevronBox.x,
      "the chevron is to the right of the tab group",
    ).toBeGreaterThanOrEqual(rowBox.x + rowBox.width - 1);
  });

  test(`desktop · ${surface}: Archive and Sessions switch the rail list, Notes returns`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      `${surface}: desktop shell chrome`,
    );
    await openSurface(page, surface);

    const row = railRow(page);
    await expect(row).toBeVisible();
    const notes = row.getByRole("button", { name: "Notes", exact: true });
    const archive = row.getByRole("button", { name: "Archive", exact: true });
    const sessions = row.getByRole("button", { name: "Sessions", exact: true });
    const tree = filesTree(page);
    // The rail body is loading-aware: the tree only paints once the listing
    // settles (`loading ? … : view === "files" ? …`).
    await expect(tree).toBeVisible();

    await archive.click();
    await expect(archive).toHaveAttribute("aria-pressed", "true");
    await expect(archive).toHaveClass(/\bselected\b/);
    await expect(notes).toHaveAttribute("aria-pressed", "false");
    // The trash branch replaces the tree; the seeded workspace has nothing
    // deleted, so the empty copy is the deterministic marker.
    await expect(
      page.locator(".file-list .empty-copy, .file-list .trash-item").first(),
    ).toBeVisible();
    await expect(tree).toHaveCount(0);

    await sessions.click();
    await expect(sessions).toHaveAttribute("aria-pressed", "true");
    await expect(sessions).toHaveClass(/\bselected\b/);
    await expect(archive).toHaveAttribute("aria-pressed", "false");
    // SessionsList paints `Reading sessions…` first (`.rail-note[role=status]`),
    // then the feed or its empty copy — all three are the sessions branch.
    await expect(
      page.locator(".file-list .sessions-list, .file-list .rail-note").first(),
    ).toBeVisible();
    await expect(tree).toHaveCount(0);

    await notes.click();
    await expect(notes).toHaveAttribute("aria-pressed", "true");
    await expect(notes).toHaveClass(/\bselected\b/);
    await expect(sessions).toHaveAttribute("aria-pressed", "false");
    await expect(tree).toBeVisible();
  });

  test(`desktop · ${surface}: collapsing keeps the strip and puts the row out of reach`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      `${surface}: desktop shell chrome`,
    );
    await openSurface(page, surface);

    const row = railRow(page);
    await expect(row).toBeVisible();
    const firstTab = row.getByRole("button", { name: "Notes", exact: true });
    await expectReach(firstTab, "reachable", `${surface}: tab row starts live`);

    await page.getByRole("button", { name: "Collapse panel" }).click();
    await expect(shellPanel(page)).toHaveAttribute("data-collapsed", "true");
    expect(
      await shellPanel(page).evaluate((element) =>
        element.hasAttribute("inert"),
      ),
      `${surface}: the collapsed rail is inert, not merely transparent`,
    ).toBe(true);
    // The chevron is clipped away with the 0px column, so the row must be
    // unreachable by pointer AND by focus — the rule, not just the paint.
    await expectReach(firstTab, "blocked", `${surface}: collapsed row`);

    // The 58px strip itself is untouched and still usable.
    await expect(iconStrip(page)).toBeVisible();
    const stripBox = (await iconStrip(page).boundingBox())!;
    expect(
      Math.round(stripBox.width),
      `${surface}: the icon strip keeps its 58px`,
    ).toBe(58);
    await expectReach(
      iconStrip(page).locator("nav button").first(),
      "reachable",
      `${surface}: the strip stays live while the rail is collapsed`,
    );

    // Expanding brings the row back — the same row, reachable again.
    await page.getByRole("button", { name: "Show panel" }).click();
    await expect(shellPanel(page)).not.toHaveAttribute(
      "data-collapsed",
      "true",
    );
    await expect(headerChevron(page)).toBeVisible();
    await expectReach(firstTab, "reachable", `${surface}: row restored`);
  });

  test(`phone · ${surface}: one rail row in the phone layout`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", `${surface}: phone layout`);
    await openSurface(page, surface);

    // The row lives in the always-mounted Notes workspace, so exactly one
    // exists on every surface even though only one surface is on screen.
    const row = page.locator(".rail-tabs");
    await expect(row).toHaveCount(1);
    // Read the buttons off the DOM, not the accessibility tree: on phone Kanban
    // and Chat the row sits in the hidden Notes section, so `getByRole` resolves
    // nothing and the labels would look absent. The row is still the same row —
    // three view switches, in order — and the branch below asserts whether it is
    // presented or hidden.
    await expect(row.locator("button")).toHaveText(VIEW_LABELS);

    if (surface === "Notes") {
      // Notes is where the phone layout shows the row: inline above the file
      // list (no panel header portal at ≤760px), and it is a live control.
      await expect(row).toBeVisible();
      const notesTab = row.getByRole("button", { name: "Notes", exact: true });
      await expectReach(notesTab, "reachable", "phone: inline rail row");
      const archive = row.getByRole("button", {
        name: "Archive",
        exact: true,
      });
      await archive.click();
      await expect(archive).toHaveAttribute("aria-pressed", "true");
      await expect(notesTab).toHaveAttribute("aria-pressed", "false");
      await notesTab.click();
      await expect(notesTab).toHaveAttribute("aria-pressed", "true");
    } else {
      // Kanban and Chat at phone width: the row is mounted in the hidden
      // Notes section. The bottom strip is the surface switch there, so the
      // row is NOT presented as reachable — asserted as such, not skipped.
      await expect(row).toBeHidden();
    }
  });

  test(`phone · ${surface}: the surface owns the viewport, the strip switches it`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", `${surface}: phone layout`);
    await openSurface(page, surface);
    const main = page.locator(`main[data-surface="${surface}"]`);

    // No rail column beside the surface at phone width: the shell is a block
    // and the panel is a sheet, so the surface owns the whole viewport. The
    // page-not-card box and the sideways-scroll checks are
    // design-invariants.spec.ts; this is the navigation half — nothing of the
    // rail's 58px + 260px belongs beside the surface here.
    await expect(page.locator(".app-shell")).toHaveCSS("display", "block");
    const viewport = page.viewportSize()!;
    const mainBox = (await main.boundingBox())!;
    expect(
      Math.round(mainBox.width),
      `${surface}: the content column spans the phone viewport`,
    ).toBe(viewport.width);
    expect(
      Math.round(mainBox.x),
      `${surface}: and starts at the viewport's left edge`,
    ).toBe(0);

    // The strip is the surface switch on the phone: three destinations, the
    // current one marked — the rail row above is a view switch, not this.
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(nav.getByRole("button")).toHaveCount(3);
    await expect(
      nav.getByRole("button", { name: surface, exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });
}
