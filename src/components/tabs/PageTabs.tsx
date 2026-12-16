import { useEffect, useRef, useState } from "react";
import type { Tab } from "./tabState";

/**
 * One strip for the whole surface (task 2 of the 2026-12-11 tab-navigation
 * plan): every open page is a tab here, whatever kind it is. Text-forward —
 * the title at 13px, the active tab in `--text` over a 2px `--accent`
 * underline, no boxed pill, no border around the strip, one hairline under
 * the whole row — so five or more tabs survive as a horizontal scroll with
 * the trailing `+` pinned after the last tab.
 *
 * The per-tab `×` (accessible name `Close <title>`) lives inside the tab body
 * — a native button nested in a `div[role=tab]`, because a button may not
 * contain interactive content — and mounts only while the tab is hovered or
 * holds focus (`:hover` / `:focus-within` semantics, tracked natively), so
 * keyboard users tab into the tab, then into the close control. Its click
 * stops propagation: closing never also activates. The trailing `+` (name
 * `New tab`) appends a new note through the immediate-create path; it is
 * never rendered inside a tab.
 *
 * Registry note: this is a row-level tab strip, the standing example of the
 * keep-raw decision in docs/ui-component-audit.md — a Radix/Animate wrapper
 * buys nothing for a row of named buttons, so none was adopted.
 */

function PageTab({
  tab,
  active,
  onActivate,
  onClose,
}: {
  tab: Tab;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const tabRef = useRef<HTMLDivElement | null>(null);
  // `:focus-within`, tracked natively: focus moving into/out of the tab (or
  // its close control) reveals/hides the control exactly like the CSS
  // pseudo-class would, but without depending on synthetic event plumbing.
  useEffect(() => {
    const tab = tabRef.current;
    if (!tab) return;
    const focusIn = () => setFocusWithin(true);
    const focusOut = (event: FocusEvent) => {
      if (!tab.contains(event.relatedTarget as Node | null)) {
        setFocusWithin(false);
      }
    };
    // Browsers fire both pairs (focus+focusin, blur+focusout) in sequence;
    // listening to both is idempotent and keeps either path authoritative.
    tab.addEventListener("focus", focusIn);
    tab.addEventListener("focusin", focusIn);
    tab.addEventListener("blur", focusOut);
    tab.addEventListener("focusout", focusOut);
    return () => {
      tab.removeEventListener("focus", focusIn);
      tab.removeEventListener("focusin", focusIn);
      tab.removeEventListener("blur", focusOut);
      tab.removeEventListener("focusout", focusOut);
    };
  }, []);
  return (
    <div
      ref={tabRef}
      role="tab"
      tabIndex={0}
      aria-selected={active}
      /* The name is pinned to the label so the nested close control's own
         name ("Close <title>") can never leak into the tab's. */
      aria-label={tab.title}
      title={tab.title}
      data-tab-id={tab.id}
      className={"page-tab" + (active ? " page-tab--active" : "")}
      onClick={onActivate}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="page-tab-label">{tab.title}</span>
      {hovered || focusWithin ? (
        <button
          type="button"
          className="page-tab-close"
          aria-label={`Close ${tab.title}`}
          title={`Close ${tab.title}`}
          onClick={(event) => {
            // Closing never also activates the tab.
            event.stopPropagation();
            onClose();
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export type PageTabsProps = {
  tabs: readonly Tab[];
  /** The focused tab id, null while no page is open. */
  activeId: string | null;
  onClickTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  /** The trailing `+`: open a new note immediately. */
  onNewTab: () => void;
};

export default function PageTabs({
  tabs,
  activeId,
  onClickTab,
  onCloseTab,
  onNewTab,
}: PageTabsProps) {
  return (
    <div className="page-tabs">
      {/* The tablist owns only tabs (axe: aria-required-children); the
          trailing `+` is a sibling of the list, not a child of it. */}
      <div
        className="page-tab-strip"
        role="tablist"
        aria-label="Open pages"
        style={{ display: "contents" }}
      >
        {tabs.map((tab) => (
          <PageTab
            key={tab.id}
            tab={tab}
            active={tab.id === activeId}
            onActivate={() => onClickTab(tab.id)}
            onClose={() => onCloseTab(tab.id)}
          />
        ))}
      </div>
      {/* The `+` sits after the last tab, not inside one. */}
      <button
        type="button"
        className="page-tab-new"
        aria-label="New tab"
        title="New tab"
        onClick={onNewTab}
      >
        +
      </button>
    </div>
  );
}
