import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

test.describe("16px editor", () => {
  test.describe("core shell and SEO", () => {
    test("renders page title, heading, and key UI elements", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(page).toHaveTitle(/16px/i);
      await expect(
        page.getByRole("heading", { name: /16px/i, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Import Image/i }),
      ).toBeVisible();
      await expect(page.getByLabel(/Pixel art canvas/i)).toBeVisible();
    });

    test("includes required SEO metadata", async ({ page }) => {
      await page.goto("/");

      await expect(page.locator('html[lang="en"]')).toHaveCount(1);
      await expect(
        page.locator('meta[name="description"][content*="pixel art editor" i]'),
      ).toHaveCount(1);
      await expect(
        page.locator('meta[name="viewport"][content*="width=device-width"]'),
      ).toHaveCount(1);
    });
  });

  test.describe("tool and size controls", () => {
    test("tool buttons reflect selected state via aria-pressed", async ({
      page,
    }) => {
      await page.goto("/");

      const penBtn = page.getByRole("button", { name: "Pen tool" });
      const eraserBtn = page.getByRole("button", { name: "Eraser tool" });

      await expect(penBtn).toHaveAttribute("aria-pressed", "true");
      await expect(eraserBtn).toHaveAttribute("aria-pressed", "false");

      await eraserBtn.click();
      await expect(eraserBtn).toHaveAttribute("aria-pressed", "true");
      await expect(penBtn).toHaveAttribute("aria-pressed", "false");
    });

    test("keyboard shortcuts switch tools", async ({ page }) => {
      // Use desktop viewport so the canvas isn't obscured by the header
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/");

      // Click the canvas first so keyboard events reach the window handler
      const canvas = page.getByLabel(/Pixel art canvas/i);
      await canvas.click({ position: { x: 10, y: 10 } });

      await page.keyboard.press("e");
      await expect(
        page.getByRole("button", { name: "Eraser tool" }),
      ).toHaveAttribute("aria-pressed", "true");

      await page.keyboard.press("b");
      await expect(
        page.getByRole("button", { name: "Pen tool" }),
      ).toHaveAttribute("aria-pressed", "true");

      await page.keyboard.press("g");
      await expect(
        page.getByRole("button", { name: "Fill tool" }),
      ).toHaveAttribute("aria-pressed", "true");

      await page.keyboard.press("i");
      await expect(
        page.getByRole("button", { name: "Pick tool" }),
      ).toHaveAttribute("aria-pressed", "true");

      await page.keyboard.press("h");
      await expect(
        page.getByRole("button", { name: "Pan tool" }),
      ).toHaveAttribute("aria-pressed", "true");
    });

    test("canvas size buttons reflect selected state", async ({ page }) => {
      await page.goto("/");

      const btn16 = page.getByRole("button", { name: "16 by 16 pixels" });
      const btn64 = page.getByRole("button", { name: "64 by 64 pixels" });

      await expect(btn16).toHaveAttribute("aria-pressed", "true");
      await expect(btn64).toHaveAttribute("aria-pressed", "false");

      await btn64.click();
      await expect(btn64).toHaveAttribute("aria-pressed", "true");
      await expect(btn16).toHaveAttribute("aria-pressed", "false");

      await expect(page.getByRole("banner").getByText("64x64")).toBeVisible();
    });

    test("applies custom rectangular canvas dimensions", async ({ page }) => {
      await page.goto("/");

      await page.getByLabel("Custom width in pixels").fill("320");
      await page.getByLabel("Custom height in pixels").fill("240");
      await page.getByRole("button", { name: "Apply Custom Size" }).click();

      await expect(page.getByRole("banner").getByText("320x240")).toBeVisible();
      await expect(
        page.getByLabel("Pixel art canvas - 320x240 grid"),
      ).toBeVisible();
    });

    test("supports a 1024 by 1024 canvas", async ({ page }) => {
      await page.goto("/");

      await page.getByRole("button", { name: "1024 by 1024 pixels" }).click();

      await expect(
        page.getByRole("banner").getByText("1024x1024"),
      ).toBeVisible();
      await expect(
        page.getByLabel("Pixel art canvas - 1024x1024 grid"),
      ).toBeVisible();
    });

    test("rejects custom dimensions outside the supported range", async ({
      page,
    }) => {
      await page.goto("/");

      await page.getByLabel("Custom width in pixels").fill("1025");
      await page.getByLabel("Custom height in pixels").fill("240");
      await page.getByRole("button", { name: "Apply Custom Size" }).click();

      await expect(page.getByRole("alert")).toHaveText(
        "Use whole numbers from 1 to 1024.",
      );
      await expect(page.getByRole("banner").getByText("16x16")).toBeVisible();
    });
  });

  test.describe("canvas drawing", () => {
    test("draws on canvas and supports undo/redo", async ({ page }) => {
      // Use desktop viewport so the canvas isn't obscured by the header
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/");

      const canvas = page.getByLabel(/Pixel art canvas/i);
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Canvas has no bounding box");
      const clickPosition = { x: box.width / 2 + 5, y: box.height / 2 + 5 };
      await canvas.click({ position: clickPosition });

      const sampleMaxRed = async () => {
        return await canvas.evaluate((el) => {
          const canvasEl = el as HTMLCanvasElement;
          const ctx = canvasEl.getContext("2d");
          if (!ctx) return 0;
          const rect = canvasEl.getBoundingClientRect();
          const scale = canvasEl.width / rect.width;
          const centerX = Math.floor((rect.width / 2 + 5) * scale);
          const centerY = Math.floor((rect.height / 2 + 5) * scale);
          const radius = Math.ceil(10 * scale);
          let maxRed = 0;
          for (let y = centerY - radius; y <= centerY + radius; y++) {
            for (let x = centerX - radius; x <= centerX + radius; x++) {
              const pixel = ctx.getImageData(x, y, 1, 1).data;
              maxRed = Math.max(maxRed, pixel[0]);
            }
          }
          return maxRed;
        });
      };

      expect(await sampleMaxRed()).toBeGreaterThan(200);

      await page.keyboard.press("Meta+z");
      expect(await sampleMaxRed()).toBeLessThan(200);

      await page.keyboard.press("Meta+Shift+z");
      expect(await sampleMaxRed()).toBeGreaterThan(200);
    });

    test("fill tool colors the full contiguous canvas", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/");

      await page.getByRole("button", { name: "Fill tool" }).click();
      const canvas = page.getByLabel(/Pixel art canvas/i);
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Canvas has no bounding box");
      await canvas.click({
        position: { x: box.width / 2, y: box.height / 2 },
      });

      const zoomText = await page
        .locator('[aria-label="Canvas zoom controls"] span')
        .first()
        .textContent();
      const zoom = parseInt(zoomText ?? "100", 10) / 100;
      const samples = await canvas.evaluate((el, scale) => {
        const canvasEl = el as HTMLCanvasElement;
        const ctx = canvasEl.getContext("2d");
        if (!ctx) return [];
        const rect = canvasEl.getBoundingClientRect();
        const gridSize = 16;
        const imageSize = gridSize * scale;
        const offsetX = (rect.width - imageSize) / 2;
        const offsetY = (rect.height - imageSize) / 2;
        const pixelRatioX = canvasEl.width / rect.width;
        const pixelRatioY = canvasEl.height / rect.height;
        return [0, 8, 15].flatMap((gridY) =>
          [0, 8, 15].map((gridX) => {
            const x = Math.floor(
              (offsetX + (gridX + 0.5) * scale) * pixelRatioX,
            );
            const y = Math.floor(
              (offsetY + (gridY + 0.5) * scale) * pixelRatioY,
            );
            return ctx.getImageData(x, y, 1, 1).data[0];
          }),
        );
      }, zoom);

      expect(samples).toHaveLength(9);
      for (const red of samples) expect(red).toBeGreaterThan(200);
    });

    test("canvas is focusable via keyboard", async ({ page }) => {
      await page.goto("/");

      const canvas = page.getByLabel(/Pixel art canvas/i);
      await expect(canvas).toHaveAttribute("tabindex", "0");
    });

    test("zoom controls support quick scales and fit mode", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/");

      const zoomLabel = page
        .locator('[aria-label="Canvas zoom controls"] span')
        .first();

      await page
        .getByRole("button", { name: "Show canvas at 1x zoom" })
        .click();
      await expect(zoomLabel).toHaveText("100%");

      await page
        .getByRole("button", { name: "Show canvas at 2x zoom" })
        .click();
      await expect(zoomLabel).toHaveText("200%");

      await page
        .getByRole("button", { name: "Show canvas at 4x zoom" })
        .click();
      await expect(zoomLabel).toHaveText("400%");

      await page
        .getByRole("button", { name: "Fit canvas to viewport" })
        .click();
      await expect(zoomLabel).not.toHaveText("400%");
    });

    test("pan tool moves the canvas viewport", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/");

      const canvas = page.getByLabel(/Pixel art canvas/i);
      const readLeftEdge = async () => {
        return await canvas.evaluate((el) => {
          const canvasEl = el as HTMLCanvasElement;
          const ctx = canvasEl.getContext("2d");
          if (!ctx) return -1;
          const y = Math.floor(canvasEl.height / 2);
          for (let x = 0; x < canvasEl.width; x++) {
            const pixel = ctx.getImageData(x, y, 1, 1).data;
            if (pixel[0] > 20) return x;
          }
          return -1;
        });
      };

      const before = await readLeftEdge();
      await page.getByRole("button", { name: "Pan tool" }).click();
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Canvas has no bounding box");
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      await page.mouse.move(centerX, centerY);
      await page.mouse.down();
      await page.mouse.move(centerX + 100, centerY, { steps: 5 });
      await page.mouse.up();

      const after = await readLeftEdge();
      expect(before).toBeGreaterThanOrEqual(0);
      expect(after).toBeGreaterThan(before + 40);
    });
  });

  test.describe("export dialog", () => {
    test("opens export dialog with format controls", async ({ page }) => {
      await page.goto("/");

      const exportBtn = page.getByRole("button", { name: /Export \/ Save/i });
      await expect(exportBtn).toHaveAttribute("aria-expanded", "false");

      await exportBtn.click();
      await expect(exportBtn).toHaveAttribute("aria-expanded", "true");

      await expect(page.getByText(/Export Settings/i)).toBeVisible();
      await expect(page.getByRole("button", { name: "png" })).toBeVisible();
      await expect(page.getByRole("button", { name: "svg" })).toBeVisible();
      await expect(page.getByLabel(/Export scale/i)).toBeVisible();
      await expect(
        page.getByRole("checkbox", { name: /Transparent background/i }),
      ).toBeVisible();
    });

    test("format buttons reflect selected state", async ({ page }) => {
      await page.goto("/");

      await page.getByRole("button", { name: /Export \/ Save/i }).click();

      const pngBtn = page.getByRole("button", { name: "png" });
      const svgBtn = page.getByRole("button", { name: "svg" });

      await expect(pngBtn).toHaveAttribute("aria-pressed", "true");
      await expect(svgBtn).toHaveAttribute("aria-pressed", "false");

      await svgBtn.click();
      await expect(svgBtn).toHaveAttribute("aria-pressed", "true");
      await expect(pngBtn).toHaveAttribute("aria-pressed", "false");
    });

    test("hides scale slider when SVG is selected", async ({ page }) => {
      await page.goto("/");

      await page.getByRole("button", { name: /Export \/ Save/i }).click();
      await expect(page.getByLabel(/Export scale/i)).toBeVisible();

      await page.getByRole("button", { name: "svg" }).click();
      await expect(page.getByLabel(/Export scale/i)).not.toBeVisible();
    });

    test("exports rectangular canvases at the reconstructed scale", async ({
      page,
    }) => {
      await page.goto("/");

      await page.getByLabel("Custom width in pixels").fill("20");
      await page.getByLabel("Custom height in pixels").fill("10");
      await page.getByRole("button", { name: "Apply Custom Size" }).click();
      await page.getByRole("button", { name: /Export \/ Save/i }).click();

      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download" }).click();
      const download = await downloadPromise;
      const path = await download.path();
      if (!path) throw new Error("Download did not produce a file");

      const png = await readFile(path);
      expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
      expect(png.readUInt32BE(16)).toBe(160);
      expect(png.readUInt32BE(20)).toBe(80);
    });
  });

  test.describe("accessibility", () => {
    test("skip-to-content link is present and targets the canvas", async ({
      page,
    }) => {
      await page.goto("/");

      const skipLink = page.locator('a[href="#main-canvas"]');
      await expect(skipLink).toHaveCount(1);

      const target = page.locator("#main-canvas");
      await expect(target).toHaveCount(1);
    });

    test("header announces current color to screen readers", async ({
      page,
    }) => {
      await page.goto("/");

      const colorSwatch = page.locator(
        'header span[aria-label^="Current color"]',
      );
      await expect(colorSwatch).toHaveCount(1);
    });

    test("grid size changes are announced via aria-live", async ({ page }) => {
      await page.goto("/");

      const liveRegion = page.locator("header span[aria-live]");
      await expect(liveRegion).toHaveCount(1);
      await expect(liveRegion).toHaveText("16x16");

      await page.getByRole("button", { name: "32 by 32 pixels" }).click();
      await expect(liveRegion).toHaveText("32x32");
    });

    test("background controls toggle has aria-expanded", async ({ page }) => {
      await page.goto("/");

      const bgBtn = page
        .locator("aside")
        .getByRole("button", { name: /Edit background/i });

      await expect(bgBtn).toHaveAttribute("aria-expanded", "false");
      await bgBtn.click();
      await expect(bgBtn).toHaveAttribute("aria-expanded", "true");
    });

    test("color mode buttons have aria-pressed", async ({ page }) => {
      await page.goto("/");

      const hexBtn = page
        .locator("aside")
        .getByRole("button", { name: "hex" })
        .first();
      const rgbBtn = page
        .locator("aside")
        .getByRole("button", { name: "rgb" })
        .first();

      await expect(hexBtn).toHaveAttribute("aria-pressed", "true");
      await expect(rgbBtn).toHaveAttribute("aria-pressed", "false");

      await rgbBtn.click();
      await expect(rgbBtn).toHaveAttribute("aria-pressed", "true");
      await expect(hexBtn).toHaveAttribute("aria-pressed", "false");
    });

    test("palette colors have aria-pressed for selected state", async ({
      page,
    }) => {
      await page.goto("/");

      const selectedSwatch = page
        .locator("aside")
        .getByRole("button", { name: /Select color #ff3e3e/i })
        .first();

      await expect(selectedSwatch).toHaveAttribute("aria-pressed", "true");
    });

    test("tools section has toolbar role", async ({ page }) => {
      await page.goto("/");

      const toolbar = page.locator('[role="toolbar"]');
      await expect(toolbar).toHaveCount(1);
    });
  });

  test.describe("background controls", () => {
    test("toggles between transparent and solid background", async ({
      page,
    }) => {
      // Use desktop viewport so the color controls panel is visible
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/");

      const bgBtn = page.getByRole("button", { name: /Edit background/i });
      await expect(bgBtn).toBeVisible();

      // Default: bgColor is "transparent", so button shows "Transparent"
      const transparentBtn = page.getByRole("button", {
        name: /^Transparent$/i,
      });
      await expect(transparentBtn).toBeVisible();

      // Click "Transparent" — it switches bg to solid "#0a0a0f", button text becomes "Clear"
      await transparentBtn.click();
      await expect(
        page.getByRole("button", { name: /^Clear$/i }),
      ).toBeVisible();
    });
  });
});
