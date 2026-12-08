import { useEffect, useRef } from "react";
import type { SLASH_ITEM, SlashGroup } from "./slash";

export interface SlashMenuProps {
  /** Basic first, Advanced second — recents/ordering stay caller state. */
  groups: SlashGroup[];
  /** Highlighted position in the flattened group order. */
  index: number;
  /** Absolute page coordinates, from `view.coordsAtPos` at the trigger. */
  position: { left: number; top: number };
  onPick: (item: SLASH_ITEM) => void;
}

/**
 * The `/` block menu overlay. Keyboard-only by design: the editor keymap
 * (`slash.ts`) owns ArrowUp/ArrowDown/Enter/Escape while this menu is open, so
 * options stay out of the tab order (listbox pattern, `aria-activedescendant`
 * points here from the editor). Mouse clicks are a bonus, never a requirement.
 */
export default function SlashMenu({
  groups,
  index,
  position,
  onPick,
}: SlashMenuProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [index]);

  let flat = 0;
  return (
    <div
      className="slash-menu"
      role="listbox"
      aria-label="Slash commands"
      style={{ left: position.left, top: position.top }}
    >
      {groups.map((group) => (
        <div
          key={group.group}
          className="slash-menu__group"
          role="group"
          aria-label={group.group}
        >
          <div className="slash-menu__group-label">{group.group}</div>
          {group.items.map((item) => {
            const current = flat++;
            const active = current === index;
            return (
              <button
                key={item.name}
                type="button"
                role="option"
                id={`slash-option-${current}`}
                aria-selected={active}
                tabIndex={-1}
                ref={active ? activeRef : undefined}
                className={
                  active
                    ? "slash-menu__item slash-menu__item--active"
                    : "slash-menu__item"
                }
                // Keep editor focus (and the caret) put through the click.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(item)}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
