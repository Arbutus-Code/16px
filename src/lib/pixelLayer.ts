import { hexToRgb, pixelToHexAlpha } from "./color";

let pixelLayer: HTMLCanvasElement | null = null;
let pixelLayerWidth = 0;
let pixelLayerHeight = 0;
const DIRTY_TILE_SIZE = 16;
const DIRTY_TILE_KEY_STRIDE = 1024;
const dirtyTiles = new Set<number>();
let isFullyDirty = true;

let checkerLayer: HTMLCanvasElement | null = null;
let checkerLayerWidth = 0;
let checkerLayerHeight = 0;
let checkerLayerCellSize = 0;

/**
 * Marks one logical pixel as needing a refresh in the shared bitmap cache.
 * Drawing tools invalidate individual cells so large canvases do not need to
 * be reparsed on every pointer movement.
 */
export function invalidatePixelCell(x: number, y: number) {
  if (isFullyDirty) return;
  const tileX = Math.floor(x / DIRTY_TILE_SIZE);
  const tileY = Math.floor(y / DIRTY_TILE_SIZE);
  dirtyTiles.add(tileX * DIRTY_TILE_KEY_STRIDE + tileY);
}

/** Marks a logical pixel rectangle as needing a bitmap refresh. */
export function invalidatePixelRegion(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
) {
  if (isFullyDirty) return;
  const firstTileX = Math.floor(minX / DIRTY_TILE_SIZE);
  const lastTileX = Math.floor(maxX / DIRTY_TILE_SIZE);
  const firstTileY = Math.floor(minY / DIRTY_TILE_SIZE);
  const lastTileY = Math.floor(maxY / DIRTY_TILE_SIZE);
  for (let tileY = firstTileY; tileY <= lastTileY; tileY++) {
    for (let tileX = firstTileX; tileX <= lastTileX; tileX++) {
      dirtyTiles.add(tileX * DIRTY_TILE_KEY_STRIDE + tileY);
    }
  }
}

/** Invalidates the complete logical bitmap after bulk pixel replacement. */
export function invalidatePixelLayer() {
  isFullyDirty = true;
  dirtyTiles.clear();
}

const rgbaCache = new Map<string, [number, number, number, number] | null>();

function colorToRgba(color: string): [number, number, number, number] | null {
  const cached = rgbaCache.get(color);
  if (cached !== undefined) return cached;

  const parsed = pixelToHexAlpha(color);
  const rgba = parsed
    ? (() => {
        const { r, g, b } = hexToRgb(parsed.hex);
        return [r, g, b, Math.round(parsed.alpha * 255)] as [
          number,
          number,
          number,
          number,
        ];
      })()
    : null;
  if (rgbaCache.size < 4096) rgbaCache.set(color, rgba);
  return rgba;
}

function paintRegion(
  ctx: CanvasRenderingContext2D,
  pixels: string[][],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
) {
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const firstColor = pixels[minY][minX];
  let isUniform = true;

  for (let y = minY; y <= maxY && isUniform; y++) {
    const row = pixels[y];
    for (let x = minX; x <= maxX; x++) {
      if (row[x] !== firstColor) {
        isUniform = false;
        break;
      }
    }
  }

  // Large canvases often begin empty or become one flat color after filling.
  // Native rectangles avoid allocating and populating a megapixel ImageData.
  if (isUniform) {
    ctx.clearRect(minX, minY, width, height);
    if (firstColor !== "transparent") {
      ctx.fillStyle = firstColor;
      ctx.fillRect(minX, minY, width, height);
    }
    return;
  }

  const imageData = ctx.createImageData(width, height);
  let offset = 0;

  for (let y = minY; y <= maxY; y++) {
    const row = pixels[y];
    for (let x = minX; x <= maxX; x++) {
      const color = colorToRgba(row[x]);
      if (color) {
        imageData.data[offset] = color[0];
        imageData.data[offset + 1] = color[1];
        imageData.data[offset + 2] = color[2];
        imageData.data[offset + 3] = color[3];
      }
      offset += 4;
    }
  }

  ctx.putImageData(imageData, minX, minY);
}

/**
 * Returns a 1:1 bitmap of the logical pixel grid, refreshing only invalidated
 * regions. Dirty tiles bound the cost of diagonal strokes without repainting
 * their entire bounding box. Viewports and previews scale this bitmap instead
 * of iterating over every logical pixel for each frame.
 */
export function getPixelLayer(
  pixels: string[][],
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  if (!pixelLayer) pixelLayer = document.createElement("canvas");
  if (width !== pixelLayerWidth || height !== pixelLayerHeight) {
    pixelLayer.width = width;
    pixelLayer.height = height;
    pixelLayerWidth = width;
    pixelLayerHeight = height;
    isFullyDirty = true;
    dirtyTiles.clear();
  }

  const ctx = pixelLayer.getContext("2d");
  if (!ctx) return null;

  if (isFullyDirty) {
    paintRegion(ctx, pixels, 0, 0, width - 1, height - 1);
    isFullyDirty = false;
  } else {
    for (const key of dirtyTiles) {
      const tileX = Math.floor(key / DIRTY_TILE_KEY_STRIDE);
      const tileY = key % DIRTY_TILE_KEY_STRIDE;
      const minX = tileX * DIRTY_TILE_SIZE;
      const minY = tileY * DIRTY_TILE_SIZE;
      const maxX = Math.min(width - 1, minX + DIRTY_TILE_SIZE - 1);
      const maxY = Math.min(height - 1, minY + DIRTY_TILE_SIZE - 1);
      if (maxX >= minX && maxY >= minY) {
        paintRegion(ctx, pixels, minX, minY, maxX, maxY);
      }
    }
  }
  dirtyTiles.clear();

  return pixelLayer;
}

function rebuildCheckerLayer(width: number, height: number, cellSize: number) {
  if (!checkerLayer) return;
  const ctx = checkerLayer.getContext("2d");
  if (!ctx) return;

  const imageData = ctx.createImageData(width, height);
  let offset = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isLight =
        (Math.floor(x / cellSize) + Math.floor(y / cellSize)) % 2 === 0;
      imageData.data[offset] = isLight ? 42 : 26;
      imageData.data[offset + 1] = isLight ? 42 : 26;
      imageData.data[offset + 2] = isLight ? 62 : 46;
      imageData.data[offset + 3] = 255;
      offset += 4;
    }
  }
  ctx.putImageData(imageData, 0, 0);
}

/**
 * Returns the transparency checkerboard in logical-pixel coordinates.
 * Cell size stays aligned to the logical grid but can group pixels so the
 * pattern remains legible instead of turning into noise when zoomed out.
 */
export function getCheckerLayer(
  width: number,
  height: number,
  cellSize = 1,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  if (!checkerLayer) checkerLayer = document.createElement("canvas");
  if (
    width !== checkerLayerWidth ||
    height !== checkerLayerHeight ||
    cellSize !== checkerLayerCellSize
  ) {
    checkerLayer.width = width;
    checkerLayer.height = height;
    checkerLayerWidth = width;
    checkerLayerHeight = height;
    checkerLayerCellSize = cellSize;
    rebuildCheckerLayer(width, height, cellSize);
  }

  return checkerLayer;
}
