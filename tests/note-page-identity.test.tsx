// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
