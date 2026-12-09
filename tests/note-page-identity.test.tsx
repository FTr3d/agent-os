// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parse as parseYaml } from "yaml";
import {
  parseIdentity,
  updateIdentity,
} from "../src/components/notes/pageIdentity";
import PageIdentity from "../src/components/notes/PageIdentity";

afterEach(cleanup);

describe("parseIdentity", () => {
  test("finds both keys in a CRLF document", () => {
    const doc =
      "---\r\nicon: 📚\r\ncover: covers/lib.png\r\ntitle: t\r\n---\r\nBody\r\n";
    const identity = parseIdentity(doc);
    expect(identity.icon).toBe("📚");
    expect(identity.cover).toBe("covers/lib.png");
    expect(identity.bodyStart).toBe(doc.indexOf("Body"));
  });

  test("finds none in a document without frontmatter", () => {
    const doc = "Just a note.\nicon: 🚫\ncover: nope\n";
    const identity = parseIdentity(doc);
    expect(identity.icon).toBeUndefined();
    expect(identity.cover).toBeUndefined();
    expect(identity.bodyStart).toBe(0);
  });
});

describe("updateIdentity", () => {
  test("prepends a frontmatter block and leaves the body untouched", () => {
    const body = "Line one\nLine two\n";
    expect(updateIdentity(body, { icon: "📚" })).toBe(
      "---\nicon: 📚\n---\n" + body,
    );
  });

  test("edits only the icon line in an existing block, byte-identical elsewhere", () => {
    const doc =
      "---\nicon: old\ntitle: Keep me \ncover: c.png\n---\nBody\r\n\r\n---\nnot frontmatter\n";
    expect(updateIdentity(doc, { icon: "📚" })).toBe(
      doc.replace("icon: old", "icon: 📚"),
    );
  });

  test("creates a CRLF block for a CRLF document", () => {
    const body = "Body\r\n";
    expect(updateIdentity(body, { icon: "📚" })).toBe(
      "---\r\nicon: 📚\r\n---\r\n" + body,
    );
  });

  test("appends a missing key inside an existing block without shifting bytes", () => {
    const doc = "---\nicon: 📚\n---\nBody\n";
    expect(updateIdentity(doc, { cover: "c.png" })).toBe(
      "---\nicon: 📚\ncover: c.png\n---\nBody\n",
    );
  });

  test("removes a key line when patched to null", () => {
    const doc = "---\nicon: 📚\ncover: c.png\n---\nBody\n";
    expect(updateIdentity(doc, { icon: null })).toBe(
      "---\ncover: c.png\n---\nBody\n",
    );
  });
});

describe("PageIdentity", () => {
  test("clicking the icon opens the emoji picker and writes through onChange", async () => {
    const onChange = vi.fn();
    render(<PageIdentity value={"Body only\n"} onChange={onChange} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /add icon/i }));
    await user.click(screen.getByRole("button", { name: "📚" }));
    expect(onChange).toHaveBeenCalledWith("---\nicon: 📚\n---\nBody only\n");
  });

  test("remove icon deletes the key through onChange", async () => {
    const onChange = vi.fn();
    render(
      <PageIdentity value={"---\nicon: 📚\n---\nBody\n"} onChange={onChange} />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /page icon/i }));
    await user.click(screen.getByRole("button", { name: /remove icon/i }));
    expect(onChange).toHaveBeenCalledWith("---\n---\nBody\n");
  });

  test("cover input writes a vault-relative cover through onChange", async () => {
    const onChange = vi.fn();
    render(
      <PageIdentity value={"---\nicon: 📚\n---\nBody\n"} onChange={onChange} />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /add cover/i }));
    await user.type(
      screen.getByLabelText(/cover path or url/i),
      "covers/lib.png",
    );
    await user.click(screen.getByRole("button", { name: /save cover/i }));
    expect(onChange).toHaveBeenCalledWith(
      "---\nicon: 📚\ncover: covers/lib.png\n---\nBody\n",
    );
  });

  test("renders a cover URL in the cover strip", () => {
    render(
      <PageIdentity
        value={"---\ncover: https://example.com/c.png\n---\nBody\n"}
        onChange={() => {}}
      />,
    );
    const img = screen.getByRole("img", { name: /cover/i });
    expect(img.getAttribute("src")).toBe("https://example.com/c.png");
  });
});

describe("frontmatter safety", () => {
  test("nested metadata keys are never read as page identity", () => {
    const doc =
      "---\nmetadata:\n  icon: private\n  cover: secret.png\nicon: 📚\n---\nBody\n";
    const identity = parseIdentity(doc);
    expect(identity.icon).toBe("📚");
    expect(identity.cover).toBeUndefined();
  });

  test("updateIdentity leaves nested keys byte-identical", () => {
    const doc = "---\r\nmetadata:\r\n  icon: private\r\n---\r\nBody\r\n";
    expect(updateIdentity(doc, { icon: "📚" })).toBe(
      "---\r\nmetadata:\r\n  icon: private\r\nicon: 📚\r\n---\r\nBody\r\n",
    );
    // No top-level key to remove: the nested line must survive untouched.
    expect(updateIdentity(doc, { icon: null })).toBe(doc);
  });

  test("a YAML-sensitive cover path is quoted and round-trips", () => {
    const out = updateIdentity("Body\n", { cover: "[cover].png" });
    expect(out).toBe('---\ncover: "[cover].png"\n---\nBody\n');
    expect(parseIdentity(out).cover).toBe("[cover].png");
  });

  test("quotes and hash signs round-trip through the quoted scalar", () => {
    const out = updateIdentity("Body\n", { cover: 'covers/a # "b".png' });
    expect(out).toBe('---\ncover: "covers/a # \\"b\\".png"\n---\nBody\n');
    expect(parseIdentity(out).cover).toBe('covers/a # "b".png');
  });

  test("single-quoted scalars decode on read", () => {
    const doc = "---\ncover: 'a''s.png'\n---\nBody\n";
    expect(parseIdentity(doc).cover).toBe("a's.png");
  });

  test("a trailing colon is quoted, YAML-valid and round-trips", () => {
    const out = updateIdentity("Body\n", {
      cover: "https://example.com/a:",
    });
    expect(out).toBe('---\ncover: "https://example.com/a:"\n---\nBody\n');
    expect(parseIdentity(out).cover).toBe("https://example.com/a:");
    const bodyStart = parseIdentity(out).bodyStart;
    const parsed = parseYaml(out.slice(4, bodyStart - 4)) as Record<
      string,
      unknown
    >;
    expect(parsed.cover).toBe("https://example.com/a:");
  });

  test("a colon followed by a tab is quoted, YAML-valid and round-trips", () => {
    const out = updateIdentity("Body\n", { cover: "a:\tb.png" });
    expect(out).toBe('---\ncover: "a:\\tb.png"\n---\nBody\n');
    expect(parseIdentity(out).cover).toBe("a:\tb.png");
    const bodyStart = parseIdentity(out).bodyStart;
    const parsed = parseYaml(out.slice(4, bodyStart - 4)) as Record<
      string,
      unknown
    >;
    expect(parsed.cover).toBe("a:\tb.png");
  });

  test("a colon-space value is quoted, YAML-valid and round-trips", () => {
    const out = updateIdentity("Body\n", { cover: "notes: draft" });
    expect(out).toBe('---\ncover: "notes: draft"\n---\nBody\n');
    expect(parseIdentity(out).cover).toBe("notes: draft");
    const bodyStart = parseIdentity(out).bodyStart;
    const parsed = parseYaml(out.slice(4, bodyStart - 4)) as Record<
      string,
      unknown
    >;
    expect(parsed.cover).toBe("notes: draft");
  });
});

describe("PageIdentity note switching", () => {
  test("switching notes clears pending cover form state", async () => {
    const onChangeA = vi.fn();
    const onChangeB = vi.fn();
    const { rerender } = render(
      <PageIdentity noteKey="note-a" value={"A body\n"} onChange={onChangeA} />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /add cover/i }));
    await user.type(
      screen.getByLabelText(/cover path or url/i),
      "from-a.png",
    );
    rerender(
      <PageIdentity
        noteKey="note-b"
        value={"---\nicon: 📚\n---\nB body\n"}
        onChange={onChangeB}
      />,
    );
    // The pending form from note A is gone, so it can never submit into note B.
    expect(screen.queryByLabelText(/cover path or url/i)).toBeNull();
    expect(onChangeA).not.toHaveBeenCalled();
    expect(onChangeB).not.toHaveBeenCalled();
  });
});
