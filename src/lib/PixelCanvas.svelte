<script lang="ts">
  import { onMount } from "svelte";
  import {
    editorState,
    pixelGrid,
    renderTick,
    setPixel,
    setPixelSilent,
    getPixel,
    floodFill,
    pushUndo,
    undo,
    redo,
  } from "./stores.svelte";
  import { hexToRgba, pixelToHexAlpha } from "./color";
  import { getCheckerLayer, getPixelLayer } from "./pixelLayer";

  interface Cell {
    x: number;
    y: number;
  }

  const MIN_ZOOM = 0.05;
  const MAX_ZOOM = 64;
  const FIT_PADDING = 32;

  let viewportEl: HTMLDivElement;
  let canvasEl: HTMLCanvasElement;
  let isDrawing = false;
  let isPanning = $state(false);
  let spacePanning = $state(false);
  let lastCell: Cell | null = null;
  let panStartX = 0;
  let panStartY = 0;
  let panStartOffsetX = 0;
  let panStartOffsetY = 0;

  let zoom = $state(1);
  let offsetX = $state(0);
  let offsetY = $state(0);
  let viewportWidth = $state(1);
  let viewportHeight = $state(1);
  let fittedGridWidth = 0;
  let fittedGridHeight = 0;

  const zoomPercent = $derived(Math.round(zoom * 100));
  const cursorClass = $derived(
    isPanning
      ? "cursor-grabbing"
      : editorState.tool === "pan" || spacePanning
        ? "cursor-grab"
        : "cursor-crosshair",
  );

  function clampZoom(value: number): number {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
    // Integer zoom steps keep logical pixels square and crisp once editing at
    // or above actual size. Fractional zoom is still available when fitting
    // large canvases into the viewport.
    return clamped >= 1 ? Math.round(clamped) : clamped;
  }

  function getAlignedOffsets() {
    return {
      x: zoom >= 1 ? Math.round(offsetX) : offsetX,
      y: zoom >= 1 ? Math.round(offsetY) : offsetY,
    };
  }

  function getCheckerCellSize(): number {
    let size = 1;
    const longestEdge = Math.max(editorState.gridWidth, editorState.gridHeight);
    while (size * zoom < 8 && size * 2 <= longestEdge) {
      size *= 2;
    }
    return size;
  }

  function fitCanvas() {
    const availableWidth = Math.max(1, viewportWidth - FIT_PADDING * 2);
    const availableHeight = Math.max(1, viewportHeight - FIT_PADDING * 2);
    const fitZoom = Math.min(
      availableWidth / editorState.gridWidth,
      availableHeight / editorState.gridHeight,
    );
    // Fit uses floor rather than nearest integer so a large logical pixel never
    // falls outside the viewport after zoom is quantized for crisp rendering.
    const nextZoom = clampZoom(fitZoom >= 1 ? Math.floor(fitZoom) : fitZoom);
    zoom = nextZoom;
    offsetX = (viewportWidth - editorState.gridWidth * nextZoom) / 2;
    offsetY = (viewportHeight - editorState.gridHeight * nextZoom) / 2;
  }

  function applyZoom(
    nextZoom: number,
    anchorX = viewportWidth / 2,
    anchorY = viewportHeight / 2,
  ) {
    const clampedZoom = clampZoom(nextZoom);
    if (clampedZoom === zoom) return;

    const logicalX = (anchorX - offsetX) / zoom;
    const logicalY = (anchorY - offsetY) / zoom;
    zoom = clampedZoom;
    offsetX = anchorX - logicalX * clampedZoom;
    offsetY = anchorY - logicalY * clampedZoom;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const delta =
      e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    applyZoom(
      zoom * Math.exp(-delta * 0.0018),
      e.clientX - rect.left,
      e.clientY - rect.top,
    );
  }

  function syncViewportSize() {
    if (!viewportEl) return;
    viewportWidth = Math.max(1, viewportEl.clientWidth);
    viewportHeight = Math.max(1, viewportEl.clientHeight);
  }

  onMount(() => {
    syncViewportSize();
    const resizeObserver = new ResizeObserver(syncViewportSize);
    resizeObserver.observe(viewportEl);
    canvasEl.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      resizeObserver.disconnect();
      canvasEl.removeEventListener("wheel", onWheel);
    };
  });

  function getCellFromEvent(e: PointerEvent): Cell | null {
    const rect = canvasEl.getBoundingClientRect();
    const aligned = getAlignedOffsets();
    const x = Math.floor((e.clientX - rect.left - aligned.x) / zoom);
    const y = Math.floor((e.clientY - rect.top - aligned.y) / zoom);
    if (
      x >= 0 &&
      x < editorState.gridWidth &&
      y >= 0 &&
      y < editorState.gridHeight
    ) {
      return { x, y };
    }
    return null;
  }

  function getActiveColor(): string {
    if (editorState.tool === "eraser") return "transparent";
    return hexToRgba(editorState.currentColor, editorState.currentAlpha);
  }

  function applyTool(x: number, y: number) {
    const tool = editorState.tool;
    if (tool === "pen" || tool === "eraser") {
      setPixel(x, y, getActiveColor());
    } else if (tool === "fill") {
      floodFill(x, y, getActiveColor());
    } else if (tool === "eyedropper") {
      const picked = pixelToHexAlpha(getPixel(x, y));
      if (picked) {
        editorState.currentColor = picked.hex;
        editorState.currentAlpha = picked.alpha;
      }
      editorState.tool = "pen";
    }
  }

  /** Bresenham line so fast pointer strokes stay continuous. */
  function drawLine(from: Cell, to: Cell, color: string) {
    const dx = Math.abs(to.x - from.x);
    const dy = Math.abs(to.y - from.y);
    const sx = from.x < to.x ? 1 : -1;
    const sy = from.y < to.y ? 1 : -1;
    let err = dx - dy;
    let cx = from.x;
    let cy = from.y;
    while (true) {
      setPixelSilent(cx, cy, color);
      if (cx === to.x && cy === to.y) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
    }
    renderTick.value++;
  }

  function onPointerDown(e: PointerEvent) {
    e.preventDefault();

    if (e.button === 1 || editorState.tool === "pan" || spacePanning) {
      isPanning = true;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panStartOffsetX = offsetX;
      panStartOffsetY = offsetY;
      return;
    }

    const cell = getCellFromEvent(e);
    if (!cell) return;
    pushUndo();
    isDrawing = true;
    lastCell = cell;
    applyTool(cell.x, cell.y);
  }

  function onPointerMove(e: PointerEvent) {
    if (isPanning) {
      offsetX = panStartOffsetX + (e.clientX - panStartX);
      offsetY = panStartOffsetY + (e.clientY - panStartY);
      return;
    }

    if (!isDrawing) return;
    const cell = getCellFromEvent(e);
    if (!cell || (lastCell && cell.x === lastCell.x && cell.y === lastCell.y))
      return;
    if (
      lastCell &&
      (editorState.tool === "pen" || editorState.tool === "eraser")
    ) {
      drawLine(lastCell, cell, getActiveColor());
    }
    lastCell = cell;
  }

  function onPointerUp() {
    isDrawing = false;
    isPanning = false;
    lastCell = null;
  }

  function isTextInput(target: HTMLElement): boolean {
    return (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable
    );
  }

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const isInput = isTextInput(target);
    const isNativeControl = ["BUTTON", "SELECT", "A"].includes(target.tagName);
    const isMeta = e.metaKey || e.ctrlKey;
    if (isInput) return;

    if (isMeta && e.key === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (isMeta && e.key === "z" && e.shiftKey) {
      e.preventDefault();
      redo();
    } else if (isMeta && e.key === "y") {
      e.preventDefault();
      redo();
    } else if (!isMeta) {
      if (e.key === " ") {
        if (!isNativeControl) {
          e.preventDefault();
          spacePanning = true;
        }
      } else if (e.key === "b" || e.key === "p") {
        editorState.tool = "pen";
      } else if (e.key === "e") {
        editorState.tool = "eraser";
      } else if (e.key === "g") {
        editorState.tool = "fill";
      } else if (e.key === "i") {
        editorState.tool = "eyedropper";
      } else if (e.key === "h") {
        editorState.tool = "pan";
      }
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    if (e.key === " ") spacePanning = false;
  }

  function onWindowBlur() {
    isDrawing = false;
    isPanning = false;
    spacePanning = false;
    lastCell = null;
  }

  function render() {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;

    const ratio = window.devicePixelRatio || 1;
    const backingWidth = Math.max(1, Math.round(viewportWidth * ratio));
    const backingHeight = Math.max(1, Math.round(viewportHeight * ratio));
    if (canvasEl.width !== backingWidth) canvasEl.width = backingWidth;
    if (canvasEl.height !== backingHeight) canvasEl.height = backingHeight;

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);
    ctx.imageSmoothingEnabled = false;

    const gridWidth = editorState.gridWidth;
    const gridHeight = editorState.gridHeight;
    const aligned = getAlignedOffsets();
    const viewOffsetX = aligned.x;
    const viewOffsetY = aligned.y;
    const checker = getCheckerLayer(
      gridWidth,
      gridHeight,
      getCheckerCellSize(),
    );
    const pixels = getPixelLayer(pixelGrid, gridWidth, gridHeight);

    const startX = Math.min(
      gridWidth,
      Math.max(0, Math.floor(-viewOffsetX / zoom)),
    );
    const startY = Math.min(
      gridHeight,
      Math.max(0, Math.floor(-viewOffsetY / zoom)),
    );
    const endX = Math.max(
      0,
      Math.min(gridWidth, Math.ceil((viewportWidth - viewOffsetX) / zoom)),
    );
    const endY = Math.max(
      0,
      Math.min(gridHeight, Math.ceil((viewportHeight - viewOffsetY) / zoom)),
    );

    if (endX > startX && endY > startY) {
      const sourceWidth = endX - startX;
      const sourceHeight = endY - startY;
      const destX = viewOffsetX + startX * zoom;
      const destY = viewOffsetY + startY * zoom;
      const destWidth = sourceWidth * zoom;
      const destHeight = sourceHeight * zoom;

      if (checker) {
        ctx.drawImage(
          checker,
          startX,
          startY,
          sourceWidth,
          sourceHeight,
          destX,
          destY,
          destWidth,
          destHeight,
        );
      }

      if (editorState.bgColor !== "transparent") {
        ctx.fillStyle = editorState.bgColor;
        ctx.fillRect(
          viewOffsetX,
          viewOffsetY,
          gridWidth * zoom,
          gridHeight * zoom,
        );
      }

      if (pixels) {
        ctx.drawImage(
          pixels,
          startX,
          startY,
          sourceWidth,
          sourceHeight,
          destX,
          destY,
          destWidth,
          destHeight,
        );
      }
    }

    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      viewOffsetX,
      viewOffsetY,
      gridWidth * zoom,
      gridHeight * zoom,
    );

    if (editorState.showGrid && zoom >= 4) {
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      for (let x = startX; x <= endX; x++) {
        const pos = Math.round(viewOffsetX + x * zoom) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pos, viewOffsetY);
        ctx.lineTo(pos, viewOffsetY + gridHeight * zoom);
        ctx.stroke();
      }
      for (let y = startY; y <= endY; y++) {
        const pos = Math.round(viewOffsetY + y * zoom) + 0.5;
        ctx.beginPath();
        ctx.moveTo(viewOffsetX, pos);
        ctx.lineTo(viewOffsetX + gridWidth * zoom, pos);
        ctx.stroke();
      }
    }
  }

  $effect(() => {
    if (viewportWidth <= 1 || viewportHeight <= 1) return;
    if (
      editorState.gridWidth !== fittedGridWidth ||
      editorState.gridHeight !== fittedGridHeight
    ) {
      fittedGridWidth = editorState.gridWidth;
      fittedGridHeight = editorState.gridHeight;
      fitCanvas();
    }
  });

  $effect(() => {
    renderTick.value;
    editorState.gridWidth;
    editorState.gridHeight;
    editorState.bgColor;
    editorState.showGrid;
    zoom;
    offsetX;
    offsetY;
    viewportWidth;
    viewportHeight;
    render();
  });
</script>

<svelte:window
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onkeydown={onKeyDown}
  onkeyup={onKeyUp}
  onblur={onWindowBlur}
/>

<div class="w-full flex flex-col items-center gap-3">
  <div
    bind:this={viewportEl}
    class="relative w-full overflow-hidden border border-border bg-bg-input rounded"
    style="height: min(64vh, 680px);"
  >
    <canvas
      bind:this={canvasEl}
      class="block w-full h-full select-none touch-none image-render-pixelated {cursorClass}"
      onpointerdown={onPointerDown}
      tabindex="0"
      aria-label="Pixel art canvas - {editorState.gridWidth}x{editorState.gridHeight} grid"
    ></canvas>

    <div
      class="absolute top-2 right-2 flex items-center gap-1 border border-border bg-bg/90 px-1.5 py-1 rounded"
      aria-label="Canvas zoom controls"
    >
      <button
        type="button"
        class="px-2 py-1 text-xs text-text-dim hover:text-text hover:border-border-bright border border-transparent rounded"
        onclick={() => applyZoom(zoom > 1 ? zoom - 1 : zoom / 1.25)}
        aria-label="Zoom out"
        title="Zoom out"
      >
        −
      </button>
      <span
        class="min-w-12 text-center text-xs text-text-dim font-mono"
        aria-live="polite"
      >
        {zoomPercent}%
      </span>
      <button
        type="button"
        class="px-2 py-1 text-xs text-text-dim hover:text-text hover:border-border-bright border border-transparent rounded"
        onclick={() => applyZoom(zoom >= 1 ? zoom + 1 : zoom * 1.25)}
        aria-label="Zoom in"
        title="Zoom in"
      >
        +
      </button>
      <button
        type="button"
        class="px-2 py-1 text-xs uppercase tracking-wider text-text-dim hover:text-text hover:border-border-bright border border-transparent rounded"
        onclick={fitCanvas}
        aria-label="Fit canvas to viewport"
        title="Fit canvas to viewport"
      >
        Fit
      </button>
      {#each [1, 2, 4] as preset}
        <button
          type="button"
          class="px-2 py-1 text-xs text-text-dim hover:text-text hover:border-border-bright border border-transparent rounded"
          onclick={() => applyZoom(preset)}
          aria-label="Show canvas at {preset}x zoom"
          title="{preset}x zoom"
        >
          {preset}×
        </button>
      {/each}
    </div>
  </div>
</div>
