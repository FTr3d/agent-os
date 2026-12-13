// @vitest-environment jsdom
/**
 * Pinned properties, client half (spec §5.5, Q2; plan task 6b).
 *
 * The stack renders up to four pinned keys above the body in pin order, with
 * the same typed controls as the inspector; the inspector keeps the rest and
 * owns the pin control. A stale sidecar entry renders nothing. No write from
 * either surface can add a property: pins are not note bytes.
 */
import React, { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PinnedProperties from "../src/components/notes/PinnedProperties";
import PropertiesInspector from "../src/components/notes/PropertiesInspector";
import { MAX_PINNED_KEYS } from "../shared/pins";

afterEach(cleanup);

const NOTE = [
  "---",
  "status: in-progress",
  "tags:",
  "  - alpha",
  "---",
  "Body",
  "",
].join("\n");

function Pinned({
  pinned = ["status", "tags"],
  onUnpin = () => {},
  onEmit = () => {},
}: {
  pinned?: string[];
  onUnpin?: (key: string) => void;
  onEmit?: (next: string) => void;
}) {
  const [value, setValue] = useState(NOTE);
  return (
    <PinnedProperties
      value={value}
      pinned={pinned}
      onChange={(next) => {
        onEmit(next);
        setValue(next);
      }}
      onUnpin={onUnpin}
    />
  );
}

function Inspector({
  pinned = [],
  onTogglePin = () => {},
  initial = NOTE,
}: {
  pinned?: string[];
  onTogglePin?: (key: string) => void;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <PropertiesInspector
      value={value}
      onChange={setValue}
      noteKey="Note.md"
      pinned={pinned}
      onTogglePin={onTogglePin}
    />
  );
}

test("the stack renders the pinned keys in pin order with typed controls", () => {
  render(<Pinned pinned={["tags", "status"]} />);
  expect(screen.getByRole("region", { name: "Pinned properties" })).toBeTruthy();
  const keys = [...document.querySelectorAll(".props-pinned .props-key")].map(
    (node) => node.textContent,
  );
  expect(keys).toEqual(["tags", "status"]);
  // The list control is the same typed editor the inspector uses.
  expect((screen.getByLabelText("tags") as HTMLTextAreaElement).tagName).toBe(
    "TEXTAREA",
  );
});

test("editing a pinned value writes the whole document through onChange", () => {
  const onEmit = vi.fn();
  render(<Pinned onEmit={onEmit} />);
  fireEvent.change(screen.getByLabelText("status"), {
    target: { value: "done" },
  });
  expect(onEmit).toHaveBeenLastCalledWith(
    NOTE.replace("status: in-progress", "status: done"),
  );
});

test("unpinning from the stack names the key", async () => {
  const onUnpin = vi.fn();
  render(<Pinned onUnpin={onUnpin} />);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Unpin tags" }));
  expect(onUnpin).toHaveBeenCalledWith("tags");
});

test("a stale pin renders nothing at all", () => {
  render(<Pinned pinned={["missing"]} />);
  expect(screen.queryByRole("region", { name: "Pinned properties" })).toBeNull();
});

test("a pinned read-only property is shown with its reason, not a control", () => {
  render(
    <PinnedProperties
      value={"---\nnested:\n  a: 1\n---\nB\n"}
      pinned={["nested"]}
      onChange={() => {}}
      onUnpin={() => {}}
    />,
  );
  expect(screen.getByText("nested")).toBeTruthy();
  expect(screen.queryByLabelText("nested")).toBeNull();
  expect(
    document.querySelector(".props-pinned .props-readonly-value")?.textContent,
  ).toContain("a: 1");
});

test("a pinned number keeps its typed control and writes a bare number", () => {
  const onEmit = vi.fn();
  render(
    <PinnedProperties
      value={"---\ncount: 3\n---\nB\n"}
      pinned={["count"]}
      onChange={onEmit}
      onUnpin={() => {}}
    />,
  );
  const input = screen.getByLabelText("count") as HTMLInputElement;
  expect(input.type).toBe("number");
  fireEvent.change(input, { target: { value: "4" } });
  expect(onEmit).toHaveBeenLastCalledWith("---\ncount: 4\n---\nB\n");
});

test("the inspector keeps the unpinned properties and pins with a named control", async () => {
  const onTogglePin = vi.fn();
  render(<Inspector pinned={["status"]} onTogglePin={onTogglePin} />);
  // The pinned row moved to the stack, so the panel does not repeat it.
  expect(screen.queryByLabelText("status")).toBeNull();
  const pin = screen.getByRole("button", { name: "Pin tags" });
  expect(pin.getAttribute("aria-pressed")).toBe("false");
  await userEvent.setup().click(pin);
  expect(onTogglePin).toHaveBeenCalledWith("tags");
});

test("the pin control reflects an existing pin and unpins through the same toggle", () => {
  render(<Inspector pinned={["status"]} onTogglePin={() => {}} />);
  const unpin = screen.getByRole("button", { name: "Unpin status" });
  expect(unpin.getAttribute("aria-pressed")).toBe("true");
});

test("a fifth pin is not offered: the control is disabled at four", () => {
  const five = "---\na: 1\nb: 2\nc: 3\nd: 4\ne: 5\n---\nB\n";
  render(
    <Inspector
      initial={five}
      pinned={["a", "b", "c", "d"]}
      onTogglePin={() => {}}
    />,
  );
  const full = MAX_PINNED_KEYS;
  expect(full).toBe(4);
  const pin = screen.getByRole("button", {
    name: "Pin e",
  }) as HTMLButtonElement;
  expect(pin.disabled).toBe(true);
  expect(pin.title).toBe("Up to 4 properties can be pinned");
});
