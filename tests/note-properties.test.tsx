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
      {
        key: "metadata",
        value: "icon: private",
        kind: "text",
        readonly: "nested structure",
      },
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

describe("structural ownership and safe-side refusals (fix round 1)", () => {
  test("indentless lists are read as lists and preserved byte-exact", () => {
    const doc = "---\ntags:\n- alpha\n- beta\nstatus: in-progress\n---\nB\n";
    expect(parseProps(doc).props.find((p) => p.key === "tags")).toEqual({
      key: "tags",
      value: "alpha\nbeta",
      kind: "list",
    });
    // Editing another property leaves the indentless list byte-identical.
    expect(serializeProps(doc, new Map([["status", "done"]]))).toBe(
      doc.replace("status: in-progress", "status: done"),
    );
    // Editing the list rewrites every item line into valid YAML.
    const out = serializeProps(doc, new Map([["tags", "alpha\ngamma"]]));
    expect(out).toBe(
      doc.replace("tags:\n- alpha\n- beta", "tags:\n  - alpha\n  - gamma"),
    );
    expect(parseProps(out).props.find((p) => p.key === "tags")?.value).toBe(
      "alpha\ngamma",
    );
  });

  test("blank lines inside a list never hide values", () => {
    const doc = "---\ntags:\n  - alpha\n\n  - beta\nstatus: x\n---\nB\n";
    expect(parseProps(doc).props.find((p) => p.key === "tags")?.value).toBe(
      "alpha\nbeta",
    );
    // An edit to another property leaves the whole list byte-identical.
    expect(serializeProps(doc, new Map([["status", "y"]]))).toBe(
      doc.replace("status: x", "status: y"),
    );
    // A list edit owns every item line: no orphaned leftovers survive.
    expect(serializeProps(doc, new Map([["tags", "alpha\ngamma"]]))).toBe(
      "---\ntags:\n  - alpha\n  - gamma\nstatus: x\n---\nB\n",
    );
  });

  test("quoted strings render as text and keep their YAML type", () => {
    const doc =
      '---\nstatus: "true"\ncount: "42"\ndue: "2026-12-24"\n---\nB\n';
    expect(parseProps(doc).props.map((p) => [p.key, p.kind])).toEqual([
      ["status", "text"],
      ["count", "text"],
      ["due", "text"],
    ]);
    // The writer keeps the stored string type: edits stay quoted.
    expect(serializeProps(doc, new Map([["status", "false"]]))).toBe(
      doc.replace('status: "true"', 'status: "false"'),
    );
  });

  test("inline comments sit outside the value and survive edits", () => {
    const doc = "---\ndone: true # checked\ncount: 42 # max\n---\nB\n";
    expect(parseProps(doc).props).toEqual([
      { key: "done", value: "true", kind: "checkbox" },
      { key: "count", value: "42", kind: "number" },
    ]);
    expect(serializeProps(doc, new Map([["done", "false"]]))).toBe(
      "---\ndone: false # checked\ncount: 42 # max\n---\nB\n",
    );
  });

  test("quoted keys are read, edited and inserted symmetrically", () => {
    const doc = '---\n"a:b": one\n---\nB\n';
    expect(parseProps(doc).props).toEqual([
      { key: "a:b", value: "one", kind: "text" },
    ]);
    expect(serializeProps(doc, new Map([["a:b", "two"]]))).toBe(
      '---\n"a:b": two\n---\nB\n',
    );
    // Validate-then-emit: a new key must re-parse cleanly (no invisible or
    // duplicate-key entries) before the draft is emitted.
    const added = serializeProps("---\nx: 1\n---\nB\n", new Map([
      ["c:d", "v"],
    ]));
    expect(added).toBe('---\nx: 1\n"c:d": v\n---\nB\n');
    expect(parseProps(added).props.map((p) => p.key)).toEqual(["x", "c:d"]);
  });

  test("duplicate keys are read-only and refuse edits", () => {
    const doc = "---\na: 1\na: 2\n---\nB\n";
    expect(parseProps(doc).props.map((p) => p.readonly)).toEqual([
      "duplicate key",
      "duplicate key",
    ]);
    expect(() => serializeProps(doc, new Map([["a", "3"]]))).toThrow(
      /read-only: duplicate key/,
    );
  });

  test("structures the CST cannot own are read-only with named reasons", () => {
    const doc = [
      "---",
      "nested:",
      "  a: 1",
      "block: |",
      "  text",
      "anchored: &a v",
      "alias: *a",
      "multiline: one",
      "  two",
      "complex:",
      "  - key: v",
      "plain: ok",
      "---",
      "B",
      "",
    ].join("\n");
    const byKey = new Map(parseProps(doc).props.map((p) => [p.key, p]));
    expect(byKey.get("nested")?.readonly).toBe("nested structure");
    expect(byKey.get("block")?.readonly).toBe("multi-line value");
    expect(byKey.get("anchored")?.readonly).toBe("anchored value");
    expect(byKey.get("alias")?.readonly).toBe("alias reference");
    expect(byKey.get("multiline")?.readonly).toBe("multi-line value");
    expect(byKey.get("complex")?.readonly).toBe("complex list items");
    expect(byKey.get("plain")?.readonly).toBeUndefined();
    expect(() => serializeProps(doc, new Map([["nested", "x"]]))).toThrow(
      /read-only: nested structure/,
    );
  });

  test("explicit keys are read-only", () => {
    const doc = "---\n? foo\n: bar\n---\nB\n";
    expect(parseProps(doc).props[0].readonly).toBe("explicit key");
    expect(() => serializeProps(doc, new Map([["foo", "x"]]))).toThrow(
      /read-only: explicit key/,
    );
  });

  test("invalid YAML refuses all writes with a named reason", () => {
    const doc = "---\nkey: [unclosed\n---\nB\n";
    const parsed = parseProps(doc);
    expect(parsed.props).toEqual([]);
    expect(parsed.refusal).toBe("invalid YAML frontmatter");
    expect(() => serializeProps(doc, new Map([["x", "1"]]))).toThrow(
      /invalid YAML frontmatter/,
    );
  });

  test("refusal reasons stay separate from link-resolution reasons", () => {
    // T11's link-resolution reasons are "missing" | "ambiguous" | "resolved".
    const linkReasons = new Set(["missing", "ambiguous", "resolved"]);
    const docs = [
      "---\nnested:\n  a: 1\n---\nB\n",
      "---\nblock: |\n  text\n---\nB\n",
      "---\na: 1\na: 2\n---\nB\n",
      "---\n? foo\n: bar\n---\nB\n",
      "---\nkey: [unclosed\n---\nB\n",
    ];
    for (const doc of docs) {
      const parsed = parseProps(doc);
      if (parsed.refusal) expect(linkReasons.has(parsed.refusal)).toBe(false);
      for (const prop of parsed.props) {
        if (prop.readonly) expect(linkReasons.has(prop.readonly)).toBe(false);
      }
    }
  });
});

describe("parsed-type preservation (fix round 2)", () => {
  test("text edits never store YAML numbers or special floats", () => {
    for (const spelling of ["0x2a", "0o52", "012", ".inf", ".NaN"]) {
      const out = serializeProps('---\nstatus: "true"\n---\nB\n', new Map([
        ["status", spelling],
      ]));
      const prop = parseProps(out).props.find((p) => p.key === "status");
      expect(prop?.kind).toBe("text");
      expect(prop?.value).toBe(spelling);
    }
    // The emitted YAML is a quoted string, not a number spelling:
    expect(
      serializeProps('---\nstatus: "true"\n---\nB\n', new Map([
        ["status", "0x2a"],
      ])),
    ).toBe('---\nstatus: "0x2a"\n---\nB\n');
    expect(
      serializeProps('---\nstatus: "true"\n---\nB\n', new Map([
        ["status", ".inf"],
      ])),
    ).toBe('---\nstatus: ".inf"\n---\nB\n');
  });

  test("number properties keep their parsed type across edits", () => {
    const out = serializeProps("---\ncount: 3\n---\nB\n", new Map([
      ["count", "42"],
    ]));
    expect(out).toBe("---\ncount: 42\n---\nB\n");
    expect(parseProps(out).props[0]).toEqual({
      key: "count",
      value: "42",
      kind: "number",
    });
    // A non-numeric value in a number property is refused, not stored as text.
    expect(() =>
      serializeProps("---\ncount: 3\n---\nB\n", new Map([["count", "abc"]])),
    ).toThrow(/does not round-trip/);
  });

  test("checkbox properties keep their parsed type across edits", () => {
    const out = serializeProps("---\ndone: true\n---\nB\n", new Map([
      ["done", "false"],
    ]));
    expect(parseProps(out).props[0].kind).toBe("checkbox");
    // A non-boolean value in a checkbox property is refused as well.
    expect(() =>
      serializeProps("---\ndone: true\n---\nB\n", new Map([["done", "yes"]])),
    ).toThrow(/does not round-trip/);
  });

  test("list items are stored as strings", () => {
    const out = serializeProps("---\ntags:\n  - a\n---\nB\n", new Map([
      ["tags", "a\n0x2a"],
    ]));
    expect(out).toBe('---\ntags:\n  - a\n  - "0x2a"\n---\nB\n');
    expect(parseProps(out).props[0]).toEqual({
      key: "tags",
      value: "a\n0x2a",
      kind: "list",
    });
  });

  test("a value followed by a trailing comment is editable", () => {
    const doc = "---\nx: # keep\ny: 1\n---\nB\n";
    expect(parseProps(doc).props[0]).toEqual({
      key: "x",
      value: "",
      kind: "text",
    });
    expect(serializeProps(doc, new Map([["x", "v"]]))).toBe(
      "---\nx: v # keep\ny: 1\n---\nB\n",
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
  startWithAddForm = false,
  onAddFormClosed,
}: {
  initial: string;
  vaultKeys?: readonly string[];
  onEmit: (next: string) => void;
  /** Mirrors the ⋯ menu's first-property flow from XWorkspace. */
  startWithAddForm?: boolean;
  onAddFormClosed?: () => void;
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
      startWithAddForm={startWithAddForm}
      onAddFormClosed={onAddFormClosed}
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

  test("read-only properties show their named reason and no control", () => {
    render(
      <Harness
        initial={"---\nnested:\n  a: 1\nstatus: ok\n---\nB\n"}
        onEmit={() => {}}
      />,
    );
    expect(screen.queryByLabelText("nested")).toBeNull();
    expect(screen.getByText("read-only: nested structure")).toBeTruthy();
    expect(screen.getByLabelText("status")).toBeTruthy();
  });

  test("a text control stays text after a numeric-spelling edit", () => {
    const onEmit = vi.fn();
    render(<Harness initial={'---\nstatus: "true"\n---\nB\n'} onEmit={onEmit} />);
    const input = screen.getByLabelText("status") as HTMLInputElement;
    expect(input.type).toBe("text");
    fireEvent.change(input, { target: { value: "0x2a" } });
    expect(onEmit).toHaveBeenLastCalledWith('---\nstatus: "0x2a"\n---\nB\n');
    const after = screen.getByLabelText("status") as HTMLInputElement;
    expect(after.type).toBe("text");
    expect(after.value).toBe("0x2a");
  });

  test("the add form refuses keys already on the note", async () => {
    const onEmit = vi.fn();
    render(<Harness initial={heartDoc()} onEmit={onEmit} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "+ Add property" }));
    await user.type(screen.getByLabelText("Property key"), "status");
    await user.type(screen.getByLabelText("Property value"), "x");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(
      screen.getByText(/"status" is already a property on this note/),
    ).toBeTruthy();
    expect(onEmit).not.toHaveBeenCalled();
  });

  test("a note with no frontmatter renders no Properties block at all", () => {
    render(<Harness initial={"Body only\n"} onEmit={() => {}} />);
    expect(screen.queryByRole("button", { name: "Properties" })).toBeNull();
    // Its add-property entry point is not here either: the ⋯ menu owns it.
    expect(screen.queryByRole("button", { name: "+ Add property" })).toBeNull();
    expect(screen.queryByLabelText("Property key")).toBeNull();
  });

  test("the ⋯ menu's first-property flow starts the add form and creates the first property", async () => {
    const onEmit = vi.fn();
    const onAddFormClosed = vi.fn();
    render(
      <Harness
        initial={"Body only\n"}
        onEmit={onEmit}
        startWithAddForm
        onAddFormClosed={onAddFormClosed}
      />,
    );
    // The add form is open with no click: this is how XWorkspace mounts the
    // panel when the ⋯ menu's "Add property" item is used on a note with no
    // properties yet — the same form the panel's own button drives later.
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Property key"), "status");
    await user.type(screen.getByLabelText("Property value"), "open");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(onEmit).toHaveBeenLastCalledWith(
      "---\nstatus: open\n---\nBody only\n",
    );
    expect(onAddFormClosed).toHaveBeenCalledTimes(1);
    // Once a property exists the block appears and keeps adding through its
    // own button, exactly as before.
    expect(screen.getByLabelText("status")).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Add property" })).toBeTruthy();
  });

  test("cancelling the first-property flow closes the form and reports it", async () => {
    const onAddFormClosed = vi.fn();
    const onEmit = vi.fn();
    render(
      <Harness
        initial={"Body only\n"}
        onEmit={onEmit}
        startWithAddForm
        onAddFormClosed={onAddFormClosed}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAddFormClosed).toHaveBeenCalledTimes(1);
    // Nothing was written, and with no properties the block goes away.
    expect(onEmit).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Property key")).toBeNull();
    expect(screen.queryByRole("button", { name: "Properties" })).toBeNull();
  });
});
