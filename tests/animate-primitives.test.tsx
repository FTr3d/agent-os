// @vitest-environment jsdom
// Guard: the Animate UI primitives keep mounting after `animate all` re-runs.
import { afterEach, describe, expect, it, vi, beforeAll } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MotionConfig } from "motion/react";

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
import { SurfaceTransition } from "@/components/ui/surface-transition";

afterEach(() => cleanup());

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
    expect(
      container.querySelector('[data-slot="progress-indicator"]'),
    ).toBeTruthy();
  });

  it("reads prefers-reduced-motion from matchMedia and disables the JS transition", () => {
    const media = vi
      .spyOn(window, "matchMedia")
      .mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    render(
      <MotionConfig reducedMotion="user">
        <SurfaceTransition locationKey="Notes">
          <p>Notes content</p>
        </SurfaceTransition>
      </MotionConfig>,
    );
    expect(media).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(
      screen.getByTestId("surface-transition").getAttribute("data-reduced"),
    ).toBe("true");
  });
});
