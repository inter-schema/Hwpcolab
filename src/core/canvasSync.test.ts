// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventBus } from "@upstream/core/event-bus";
import { PageRenderer } from "@upstream/view/page-renderer";
import { CanvasView } from "@upstream/view/canvas-view";

describe("PageRenderer & CanvasView sync", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("passes HTMLCanvasElement (not CanvasRenderingContext2D) to wasm.renderPageToCanvas", () => {
    const receivedTargets: unknown[] = [];
    const mockCanvas = document.createElement("canvas");
    vi.spyOn(mockCanvas, "getContext").mockReturnValue({
      save: vi.fn(),
      fillRect: vi.fn(),
      restore: vi.fn(),
      fillStyle: "#ffffff",
    } as unknown as CanvasRenderingContext2D);

    const mockWasm = {
      getPageInfo: () => ({ width: 794, height: 1123 }),
      renderPageToCanvas: vi.fn((_pageIndex: number, target: unknown, _scale: number) => {
        receivedTargets.push(target);
      }),
    };

    const renderer = new PageRenderer(mockWasm as any);
    const result = renderer.renderPage({
      pageIndex: 0,
      zoom: 1,
      dpr: 1,
      canvas: mockCanvas,
    });

    expect(result.widthPx).toBe(794);
    expect(result.heightPx).toBe(1123);
    expect(receivedTargets).toHaveLength(1);
    expect(receivedTargets[0]).toBe(mockCanvas);
    expect(receivedTargets[0]).toBeInstanceOf(HTMLCanvasElement);
  });

  it("repaints page canvas with transform:none on document-changed and document-page-invalidated", async () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "clientWidth", { value: 960, configurable: true });
    Object.defineProperty(container, "clientHeight", { value: 700, configurable: true });
    document.body.appendChild(container);

    const eventBus = new EventBus();
    const renderCalls: number[] = [];
    const mockWasm = {
      pageCount: 2,
      getPageInfo: () => ({ width: 794, height: 1123 }),
      renderPageToCanvas: vi.fn((pageIndex: number) => {
        renderCalls.push(pageIndex);
      }),
    };

    const view = new CanvasView(container, mockWasm as any, eventBus);
    await view.loadDocument();
    expect(renderCalls).toEqual([0, 1]);

    const canvases = container.querySelectorAll<HTMLCanvasElement>("#scroll-content canvas");
    expect(canvases).toHaveLength(2);
    expect(canvases[0].style.transform).toBe("none");

    renderCalls.length = 0;
    eventBus.emit("document-page-invalidated", { pageIndex: 1 });
    expect(renderCalls).toEqual([1]);

    renderCalls.length = 0;
    eventBus.emit("document-changed");
    expect(renderCalls).toEqual([0, 1]);
  });
});
