import { rgbToHex } from "./color";
import {
  invalidatePixelCell,
  invalidatePixelLayer,
  invalidatePixelRegion,
} from "./pixelLayer";

export type Tool = "pen" | "eraser" | "fill" | "eyedropper" | "pan";

export const MIN_CANVAS_DIMENSION = 1;
export const MAX_CANVAS_DIMENSION = 1024;

export interface EditorState {
  gridWidth: number;
  gridHeight: number;
  currentColor: string;
  currentAlpha: number;
  tool: Tool;
  bgColor: string;
  showGrid: boolean;
}

function createPixelGrid(width: number, height: number): string[][] {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => "transparent"),
  );
}

function createEditorState(): EditorState {
  const gridWidth = 16;
  const gridHeight = 16;
  return {
    gridWidth,
    gridHeight,
    currentColor: "#ff3e3e",
    currentAlpha: 1,
    tool: "pen",
    bgColor: "transparent",
    showGrid: true,
  };
}

export let editorState = $state<EditorState>(createEditorState());

/**
 * Logical pixels live outside Svelte's deep reactivity. renderTick signals
 * updates explicitly; proxying a million cells made large-canvas strokes slow.
 */
export let pixelGrid = createPixelGrid(16, 16);
export let renderTick = $state({ value: 0 });

function bumpRender() {
  renderTick.value++;
}

interface Snapshot {
  gridWidth: number;
  gridHeight: number;
  pixels: string[][];
}

const undoStack = $state<Snapshot[]>([]);
const redoStack = $state<Snapshot[]>([]);
const MAX_UNDO = 50;
const MAX_HISTORY_PIXELS = 4_000_000;

function clonePixels(pixels: string[][]): string[][] {
  return pixels.map((row) => [...row]);
}

function snapshotPixelCount(snapshot: Snapshot): number {
  return snapshot.gridWidth * snapshot.gridHeight;
}

function trimHistoryStack(stack: Snapshot[]) {
  while (stack.length > MAX_UNDO) stack.shift();

  let pixelCount = stack.reduce(
    (total, snapshot) => total + snapshotPixelCount(snapshot),
    0,
  );
  while (stack.length > 1 && pixelCount > MAX_HISTORY_PIXELS) {
    pixelCount -= snapshotPixelCount(stack.shift()!);
  }
}

function takeSnapshot(): Snapshot {
  return {
    gridWidth: editorState.gridWidth,
    gridHeight: editorState.gridHeight,
    pixels: clonePixels(pixelGrid),
  };
}

function applySnapshot(snap: Snapshot) {
  editorState.gridWidth = snap.gridWidth;
  editorState.gridHeight = snap.gridHeight;
  pixelGrid = clonePixels(snap.pixels);
  invalidatePixelLayer();
  bumpRender();
}

/**
 * Captures current canvas state and pushes it to the undo stack.
 * Clears the redo stack since a new action invalidates forward history.
 * History is bounded by total pixel count because full-resolution snapshots
 * of large canvases consume memory even when most cells share one string value.
 */
export function pushUndo() {
  undoStack.push(takeSnapshot());
  trimHistoryStack(undoStack);
  redoStack.length = 0;
}

/**
 * Restores the previous canvas state from the undo stack.
 * Pushes current state to redo stack to enable redo.
 */
export function undo() {
  if (undoStack.length === 0) return;
  redoStack.push(takeSnapshot());
  trimHistoryStack(redoStack);
  applySnapshot(undoStack.pop()!);
}

/**
 * Restores the next canvas state from the redo stack.
 * Pushes current state to undo stack to maintain history.
 */
export function redo() {
  if (redoStack.length === 0) return;
  undoStack.push(takeSnapshot());
  trimHistoryStack(undoStack);
  applySnapshot(redoStack.pop()!);
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

export function canRedo(): boolean {
  return redoStack.length > 0;
}

function isValidCanvasDimension(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= MIN_CANVAS_DIMENSION &&
    value <= MAX_CANVAS_DIMENSION
  );
}

/**
 * Changes the canvas dimensions while preserving existing pixel data.
 * Copies pixels from the old grid to the new grid (top-left aligned).
 * Creates an undo snapshot before resizing.
 *
 * @param width - New canvas width in pixels
 * @param height - New canvas height in pixels
 */
export function setCanvasSize(width: number, height: number) {
  if (!isValidCanvasDimension(width) || !isValidCanvasDimension(height)) return;
  if (width === editorState.gridWidth && height === editorState.gridHeight)
    return;

  pushUndo();
  const old = pixelGrid;
  const newPixels = createPixelGrid(width, height);
  const copyWidth = Math.min(width, editorState.gridWidth);
  const copyHeight = Math.min(height, editorState.gridHeight);
  for (let y = 0; y < copyHeight; y++) {
    for (let x = 0; x < copyWidth; x++) {
      newPixels[y][x] = old[y][x];
    }
  }
  editorState.gridWidth = width;
  editorState.gridHeight = height;
  pixelGrid = newPixels;
  invalidatePixelLayer();
  bumpRender();
}

export function clearCanvas() {
  pixelGrid = createPixelGrid(editorState.gridWidth, editorState.gridHeight);
  invalidatePixelLayer();
  bumpRender();
}

function isInBounds(x: number, y: number): boolean {
  return (
    x >= 0 && x < editorState.gridWidth && y >= 0 && y < editorState.gridHeight
  );
}

export function setPixel(x: number, y: number, color: string) {
  if (isInBounds(x, y)) {
    pixelGrid[y][x] = color;
    invalidatePixelCell(x, y);
    bumpRender();
  }
}

export function setPixelSilent(x: number, y: number, color: string) {
  if (isInBounds(x, y)) {
    pixelGrid[y][x] = color;
    invalidatePixelCell(x, y);
  }
}

export function getPixel(x: number, y: number): string {
  if (isInBounds(x, y)) {
    return pixelGrid[y][x];
  }
  return "transparent";
}

/**
 * Fills a contiguous region with the specified color using iterative flood fill.
 * Replaces all connected pixels of the same color starting from (startX, startY).
 * Uses a stack-based approach to avoid recursion limits on large canvases.
 *
 * @param startX - X coordinate of the starting pixel
 * @param startY - Y coordinate of the starting pixel
 * @param fillColor - Color to apply to the filled region
 */
export function floodFill(startX: number, startY: number, fillColor: string) {
  if (!isInBounds(startX, startY)) return;

  const width = editorState.gridWidth;
  const height = editorState.gridHeight;
  const targetColor = pixelGrid[startY][startX];
  if (targetColor === fillColor) return;

  const stack: number[] = [startY * width + startX];
  let minX = startX;
  let maxX = startX;
  let minY = startY;
  let maxY = startY;

  while (stack.length > 0) {
    const index = stack.pop()!;
    const y = Math.floor(index / width);
    const row = pixelGrid[y];
    let x = index % width;

    while (x > 0 && row[x - 1] === targetColor) x--;
    const spanStart = x;
    let seedAbove = -1;
    let seedBelow = -1;

    while (x < width && row[x] === targetColor) {
      if (y > 0) {
        if (pixelGrid[y - 1][x] === targetColor) {
          if (seedAbove === -1) seedAbove = x;
        } else if (seedAbove !== -1) {
          stack.push((y - 1) * width + seedAbove);
          seedAbove = -1;
        }
      }
      if (y + 1 < height) {
        if (pixelGrid[y + 1][x] === targetColor) {
          if (seedBelow === -1) seedBelow = x;
        } else if (seedBelow !== -1) {
          stack.push((y + 1) * width + seedBelow);
          seedBelow = -1;
        }
      }
      x++;
    }

    const spanEnd = x - 1;
    if (spanEnd < spanStart) continue;

    // Scanline fills write each horizontal span in one native array operation,
    // avoiding a million individually typed cell assignments on empty canvases.
    row.fill(fillColor, spanStart, spanEnd + 1);
    if (seedAbove !== -1) stack.push((y - 1) * width + seedAbove);
    if (seedBelow !== -1) stack.push((y + 1) * width + seedBelow);

    minX = Math.min(minX, spanStart);
    maxX = Math.max(maxX, spanEnd);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  invalidatePixelRegion(minX, minY, maxX, maxY);
  bumpRender();
}

/**
 * Imports pixel data from a Canvas ImageData object into the editor.
 * Converts RGBA values to hex colors (or rgba() for partial transparency).
 * Fully transparent pixels (alpha=0) become "transparent".
 *
 * @param imageData - Canvas ImageData containing RGBA pixel values
 * @param targetWidth - Canvas width to import (should match imageData width)
 * @param targetHeight - Canvas height to import (defaults to targetWidth)
 */
export function loadPixelsFromImageData(
  imageData: ImageData,
  targetWidth: number,
  targetHeight = targetWidth,
) {
  const newPixels = createPixelGrid(targetWidth, targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const i = (y * imageData.width + x) * 4;
      const r = imageData.data[i];
      const g = imageData.data[i + 1];
      const b = imageData.data[i + 2];
      const a = imageData.data[i + 3];
      if (a === 0) {
        newPixels[y][x] = "transparent";
      } else if (a < 255) {
        const alpha = (a / 255).toFixed(2);
        newPixels[y][x] = `rgba(${r},${g},${b},${alpha})`;
      } else {
        newPixels[y][x] = rgbToHex({ r, g, b });
      }
    }
  }
  editorState.gridWidth = targetWidth;
  editorState.gridHeight = targetHeight;
  pixelGrid = newPixels;
  invalidatePixelLayer();
  bumpRender();
}

export const DEFAULT_PALETTE = [
  "#000000",
  "#ffffff",
  "#ff3e3e",
  "#ff9e3e",
  "#ffe03e",
  "#3eff7e",
  "#3ec8ff",
  "#3e5eff",
  "#9e3eff",
  "#ff3ec8",
  "#00e5ff",
  "#ff6600",
  "#8b4513",
  "#808080",
  "#c0c0c0",
  "#1a1a2e",
];
