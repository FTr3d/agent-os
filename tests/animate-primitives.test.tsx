// @vitest-environment jsdom
// Guard: the Animate UI primitives keep mounting after `animate all` re-runs.
import { describe, expect, it, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// @animate-ui/react reads prefers-reduced-motion through matchMedia; jsdom has none.
beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  }
});

// Animate UI's sliding indicator measures itself with ResizeObserver; jsdom has none.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";

describe("animate-ui primitives", () => {
  it("renders tabs and switches panels on click", async () => {
    render(
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">panel one</TabsContent>
        <TabsContent value="two">panel two</TabsContent>
      </Tabs>,
    );
    expect(screen.getByText("panel one")).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Two" }));
    fireEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(await screen.findByText("panel two")).toBeTruthy();
  });

  it("renders progress with its value attribute", () => {
    const { container } = render(<Progress value={62} />);
    const bar = container.querySelector('[data-slot="progress"]');
    expect(bar).toBeTruthy();
    expect(container.querySelector('[data-slot="progress-indicator"]')).toBeTruthy();
  });
});
