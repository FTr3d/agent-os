// Shared jsdom shims. Keep every shim guarded so node-only suites are untouched.
if (typeof window !== "undefined") {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    })) as unknown as typeof window.matchMedia;
  }

  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = function scrollIntoView() {};
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = function scrollTo() {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.getAnimations) {
    Element.prototype.getAnimations = () => [];
  }
  if (!Element.prototype.animate) {
    Element.prototype.animate = (() =>
      ({
        finished: Promise.resolve(),
        cancel() {},
        commitStyles() {},
        finish() {},
        play() {},
        pause() {},
        reverse() {},
        updatePlaybackRate() {},
        addEventListener() {},
        removeEventListener() {},
        onfinish: null,
        oncancel: null,
        currentTime: 0,
        playbackRate: 1,
        playState: "finished",
      }) as unknown as Animation) as typeof Element.prototype.animate;
  }
  if (typeof SVGGeometryElement === "undefined") {
    (
      globalThis as unknown as { SVGGeometryElement: typeof SVGElement }
    ).SVGGeometryElement = SVGElement;
  }
  // jsdom Ranges have no layout: CodeMirror measures text through
  // Range#getClientRects. Return empty measurements instead of throwing.
  if (typeof Range !== "undefined") {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          x: 0,
          y: 0,
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          width: 0,
          height: 0,
          toJSON() {
            return {};
          },
        }) as DOMRect;
    }
  }
  if (typeof CSS === "undefined") {
    (globalThis as unknown as { CSS: { escape(value: unknown): string } }).CSS =
      {
        escape(value: unknown) {
          return String(value).replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
        },
      };
  } else if (!CSS.escape) {
    (CSS as unknown as { escape(value: unknown): string }).escape = (value) =>
      String(value).replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  }
}

export {};
