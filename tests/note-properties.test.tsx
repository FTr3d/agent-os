// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parse as parseYaml } from "yaml";
import {
  collectFrontmatterKeys,
  parseProps,
  serializeProps,
} from "../src/components/notes/properties";
import PropertiesInspector from "../src/components/notes/PropertiesInspector";

afterEach(cleanup);

const CRLF = "\r\n";

/**
 * The heart fixture: CRLF endings, a comment line, a blank line, a YAML list,
 * a text property, a checkbox, a date, an unknown custom key and a body.
 */
function heartDoc(): string {
  return (
    [
      "---",
      "# keep this comment",
      "",
      "tags:",
      "  - alpha",
      "  - beta",
      "status: in-progress",
      "done: true",
      "due: 2026-12-24",
      "custom-key: custom-value",
      "",
      "---",
      "Body line one",
      "",
    ].join(CRLF) + CRLF
  );
}

describe("parseProps", () => {
  test("reads every top-level property with its inferred kind (CRLF fixture)", () => {
    const { props } = parseProps(heartDoc());
    expect(props).toEqual([
      { key: "tags", value: "alpha\nbeta", kind: "list" },
      { key: "status", value: "in-progress", kind: "text" },
      { key: "done", value: "true", kind: "checkbox" },
      { key: "due", value: "2026-12-24", kind: "date" },
      { key: "custom-key", value: "custom-value", kind: "text" },
    ]);
  });

  test("range spans the whole leading block; null without frontmatter", () => {
    const doc = heartDoc();
    const { range } = parseProps(doc);
    expect(range).toEqual({ start: 0, end: doc.indexOf("Body line one") });
    expect(parseProps("Body only\n")).toEqual({ props: [], range: null });
  });

  test("numbers are typed, refs stays text, nested keys are not properties", () => {
    const doc =
      "---\ncount: 42\nrating: 4.5\nrefs: [a, b]\nmetadata:\n  icon: private\n---\nB\n";
    const { props } = parseProps(doc);
    expect(props).toEqual([
      { key: "count", value: "42", kind: "number" },
      { key: "rating", value: "4.5", kind: "number" },
      { key: "refs", value: "[a, b]", kind: "text" },
      { key: "metadata", value: "", kind: "text" },
    ]);
  });
});

describe("serializeProps — round-trip fidelity (Review Focus 2)", () => {
  test("editing two properties leaves every other byte identical", () => {
    const doc = heartDoc();
    const out = serializeProps(
      doc,
      new Map([
        ["status", "done"],
        ["done", "false"],
      ]),
    );
    const expected = doc
      .replace("status: in-progress", "status: done")
      .replace("done: true", "done: false");
    expect(out).toBe(expected);
    // The comment line is preserved.
    expect(out).toContain("# keep this comment");
    // The list stays a YAML list, byte-identical.
    expect(out).toContain("tags:" + CRLF + "  - alpha" + CRLF + "  - beta");
    const block = out.slice(0, out.indexOf(CRLF + "---" + CRLF));
    expect(parseYaml(block.replace(/---\r?\n/, "")).tags).toEqual([
      "alpha",
      "beta",
    ]);
  });

  test("editing a list keeps it a YAML list and preserves CRLF", () => {
    const doc = heartDoc();
    const out = serializeProps(doc, new Map([["tags", "alpha\nbeta\ngamma"]]));
    expect(out).toBe(
      doc.replace(
        "tags:" + CRLF + "  - alpha" + CRLF + "  - beta",
        "tags:" + CRLF + "  - alpha" + CRLF + "  - beta" + CRLF + "  - gamma",
      ),
    );
    const block = out.slice(0, out.indexOf(CRLF + "---" + CRLF));
    expect(parseYaml(block.replace(/---\r?\n/, "")).tags).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
  });

  test("emptying a list writes an empty YAML list", () => {
    const doc = "---\ntags:\n  - a\n---\nB\n";
    expect(serializeProps(doc, new Map([["tags", ""]]))).toBe(
      "---\ntags: []\n---\nB\n",
    );
  });

  test("text values that look like scalars stay quoted", () => {
    const doc = "---\nstatus: ok\n---\nB\n";
    expect(serializeProps(doc, new Map([["status", "true"]]))).toBe(
      "---\nstatus: \"true\"\n---\nB\n",
    );
    expect(serializeProps(doc, new Map([["status", "42"]]))).toBe(
      "---\nstatus: \"42\"\n---\nB\n",
    );
  });

  test("checkbox and number edits stay bare typed scalars", () => {
    expect(
      serializeProps("---\ndone: true\n---\nB\n", new Map([["done", "false"]])),
    ).toBe("---\ndone: false\n---\nB\n");
    expect(
      serializeProps("---\ncount: 3\n---\nB\n", new Map([["count", "7"]])),
    ).toBe("---\ncount: 7\n---\nB\n");
    expect(
      serializeProps("---\ndue: 2026-12-24\n---\nB\n", new Map([
        ["due", "2026-12-25"],
      ])),
    ).toBe("---\ndue: 2026-12-25\n---\nB\n");
  });

  test("nested keys and their lines are never touched by a top-level edit", () => {
    const doc =
      "---\r\nmetadata:\r\n  icon: private\r\n  cover: c.png\r\nicon: public\r\n---\r\nB\r\n";
    expect(serializeProps(doc, new Map([["icon", "📚"]]))).toBe(
      doc.replace("icon: public", "icon: 📚"),
    );
  });

  test("a doc without frontmatter gets a fresh block at the head", () => {
    expect(
      serializeProps("Body only\n", new Map([["status", "done"]])),
    ).toBe("---\nstatus: done\n---\nBody only\n");
    // BOM first, body bytes untouched.
    expect(
      serializeProps("\uFEFFBody only\n", new Map([["status", "done"]])),
    ).toBe("\uFEFF---\nstatus: done\n---\nBody only\n");
    // A fresh block round-trips back through parseProps.
    const out = serializeProps("Body only\n", new Map([["status", "done"]]));
    expect(parseProps(out).props).toEqual([
      { key: "status", value: "done", kind: "text" },
    ]);
  });

  test("a new key is inserted before the closing fence, nothing else shifts", () => {
    const doc = "---\nstatus: ok\n---\nB\n";
    expect(serializeProps(doc, new Map([["author", "Ada"]]))).toBe(
      "---\nstatus: ok\nauthor: Ada\n---\nB\n",
    );
    // New keys take their kind from the value shape.
    expect(serializeProps(doc, new Map([["done", "false"]]))).toBe(
      "---\nstatus: ok\ndone: false\n---\nB\n",
    );
    expect(serializeProps(doc, new Map([["tags", "a\nb"]]))).toBe(
      "---\nstatus: ok\ntags:\n  - a\n  - b\n---\nB\n",
    );
  });
});

describe("collectFrontmatterKeys", () => {
  test("scans keys across note contents, deduped and sorted", () => {
    const keys = collectFrontmatterKeys([
      "---\nstatus: x\nauthor: A\n---\nB\n",
      "---\nauthor: B\ntags:\n  - t\n---\nB\n",
      "no frontmatter here\n",
    ]);
    expect(keys).toEqual(["author", "status", "tags"]);
  });
});

/** Feeds emitted values back in, exactly like the editor draft path does. */
function Harness({
  initial,
  vaultKeys,
  onEmit,
}: {
  initial: string;
  vaultKeys?: readonly string[];
  onEmit: (next: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <PropertiesInspector
      value={value}
      onChange={(next) => {
        onEmit(next);
        setValue(next);
      }}
      noteKey="Note.md"
      vaultKeys={vaultKeys}
    />
  );
}

describe("PropertiesInspector", () => {
  test("checkbox toggle writes the whole document through onChange", async () => {
    const onEmit = vi.fn();
    render(<Harness initial={heartDoc()} onEmit={onEmit} />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("done"));
    expect(onEmit).toHaveBeenCalledWith(
      heartDoc().replace("done: true", "done: false"),
    );
  });

  test("date input edits only its own line", () => {
    const onEmit = vi.fn();
    render(<Harness initial={heartDoc()} onEmit={onEmit} />);
    fireEvent.change(screen.getByLabelText("due"), {
      target: { value: "2026-12-25" },
    });
    expect(onEmit).toHaveBeenCalledWith(
      heartDoc().replace("due: 2026-12-24", "due: 2026-12-25"),
    );
  });

  test("list editor writes one item per line as a YAML list", () => {
    const onEmit = vi.fn();
    render(<Harness initial={heartDoc()} onEmit={onEmit} />);
    fireEvent.change(screen.getByLabelText("tags"), {
      target: { value: "alpha\nbeta\ngamma" },
    });
    expect(onEmit).toHaveBeenCalledWith(
      heartDoc().replace(
        "tags:" + CRLF + "  - alpha" + CRLF + "  - beta",
        "tags:" + CRLF + "  - alpha" + CRLF + "  - beta" + CRLF + "  - gamma",
      ),
    );
  });

  test("text input round-trips typing through serializeProps", async () => {
    const onEmit = vi.fn();
    render(<Harness initial={heartDoc()} onEmit={onEmit} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText("status");
    await user.type(input, "X");
    expect(input).toHaveProperty("value", "in-progressX");
    expect(onEmit).toHaveBeenLastCalledWith(
      heartDoc().replace("status: in-progress", "status: in-progressX"),
    );
  });

  test("+ Add property inserts before the closing fence and searches vault keys", async () => {
    const onEmit = vi.fn();
    render(
      <Harness
        initial={heartDoc()}
        vaultKeys={["author", "owner", "status"]}
        onEmit={onEmit}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "+ Add property" }));
    await user.type(screen.getByLabelText("Property key"), "a");
    // Keys used in the vault are searchable; keys already in this note are not
    // re-offered, and non-matching keys are hidden.
    expect(
      screen.getByRole("button", { name: "author" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "status" })).toBeNull();
    expect(screen.queryByRole("button", { name: "owner" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "author" }));
    await user.type(screen.getByLabelText("Property value"), "Ada");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(onEmit).toHaveBeenLastCalledWith(
      heartDoc().replace(
        CRLF + "---" + CRLF + "Body line one",
        CRLF + "author: Ada" + CRLF + "---" + CRLF + "Body line one",
      ),
    );
  });

  test("the panel collapses and expands", async () => {
    render(<Harness initial={heartDoc()} onEmit={() => {}} />);
    const user = userEvent.setup();
    expect(screen.getByLabelText("status")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Properties" }));
    expect(screen.queryByLabelText("status")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Properties" }));
    expect(screen.getByLabelText("status")).toBeTruthy();
  });
});
