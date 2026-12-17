/**
 * Paints the pixel grid onto a 2D context at the given scale.
 * Shared by the editor canvas, live preview strip, and image export.
 *
 * @param background - Optional color painted beneath the pixels
 *   ("transparent" is treated as no background)
 */
export function paintPixels(
  ctx: CanvasRenderingContext2D,
  pixels: string[][],
  scaleX: number,
  scaleY: number,
  background?: string,
) {
  const height = pixels.length;
  const width = pixels[0]?.length ?? 0;
  if (background && background !== "transparent") {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width * scaleX, height * scaleY);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = pixels[y][x];
      if (color === "transparent") continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * scaleX, y * scaleY, scaleX, scaleY);
    }
  }
}
