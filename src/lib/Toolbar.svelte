<script lang="ts">
  import {
    editorState,
    clearCanvas,
    setCanvasSize,
    undo,
    redo,
    pushUndo,
    canUndo,
    canRedo,
    MIN_CANVAS_DIMENSION,
    MAX_CANVAS_DIMENSION,
  } from "./stores.svelte";
  import type { Tool } from "./stores.svelte";

  let {
    onOpenColorOverlay,
  }: {
    onOpenColorOverlay?: () => void;
  } = $props();

  const tools: { id: Tool; label: string; icon: string }[] = [
    {
      id: "pen",
      label: "Pen",
      icon: "M12 19l7-7 3 3-7 7-3-3z M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z M2 2l7.586 7.586",
    },
    {
      id: "eraser",
      label: "Eraser",
      icon: "M7 21h10 M5.5 13.5L9 17l6.5-6.5-7-7L5 7l.5 6.5z M2.5 10.5l4-4",
    },
    {
      id: "fill",
      label: "Fill",
      icon: "M19 11V9a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h4 M12 12l4.5 4.5 M16 16l2 2 M2 12h4",
    },
    {
      id: "eyedropper",
      label: "Pick",
      icon: "M2 22l1-1h3l9-9 M3 21v-3l9-9 M14.5 5.5l4 4 M18 2l4 4-4.5 4.5-4-4L18 2z",
    },
    {
      id: "pan",
      label: "Pan",
      icon: "M5 9l-3 3 3 3 M9 5l3-3 3 3 M15 19l-3 3-3-3 M19 9l3 3-3 3 M2 12h20 M12 2v20",
    },
  ];

  const sizes = [16, 32, 64, 128, 256, 512, 1024];

  let customWidth = $state(String(editorState.gridWidth));
  let customHeight = $state(String(editorState.gridHeight));
  let customSizeError = $state("");

  $effect(() => {
    customWidth = String(editorState.gridWidth);
    customHeight = String(editorState.gridHeight);
  });

  function handleCustomSizeSubmit(e: SubmitEvent) {
    e.preventDefault();
    const width = Number(customWidth);
    const height = Number(customHeight);
    const isValid =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      width >= MIN_CANVAS_DIMENSION &&
      width <= MAX_CANVAS_DIMENSION &&
      height >= MIN_CANVAS_DIMENSION &&
      height <= MAX_CANVAS_DIMENSION;

    if (!isValid) {
      customSizeError = `Use whole numbers from ${MIN_CANVAS_DIMENSION} to ${MAX_CANVAS_DIMENSION}.`;
      return;
    }

    customSizeError = "";
    setCanvasSize(width, height);
  }

  function handleClear() {
    if (confirm("Clear the entire canvas?")) {
      pushUndo();
      clearCanvas();
    }
  }
</script>

<div class="flex flex-col gap-5">
  <div>
    <span
      class="text-xs text-text-dim uppercase tracking-wider block mb-1.5"
      id="tools-label"
    >
      Tools
    </span>
    <div
      class="grid grid-cols-3 gap-2"
      role="toolbar"
      aria-labelledby="tools-label"
    >
      {#each tools as tool}
        <button
          class="flex flex-col items-center gap-2 px-3 py-3 border text-xs rounded {editorState.tool ===
          tool.id
            ? 'border-accent bg-accent/20 text-accent'
            : 'border-border text-text-dim hover:border-border-bright hover:text-text'}"
          onclick={() => (editorState.tool = tool.id)}
          aria-label="{tool.label} tool"
          aria-pressed={editorState.tool === tool.id}
          title={tool.label}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d={tool.icon} />
          </svg>
          <span class="text-xs uppercase tracking-wider">{tool.label}</span>
        </button>
      {/each}

      <button
        class="lg:hidden flex flex-col items-center gap-2 px-3 py-3 border text-xs rounded border-border text-text-dim hover:border-border-bright hover:text-text"
        onclick={onOpenColorOverlay}
        aria-label="Open colour controls"
        title="Colour"
      >
        <span
          class="w-[18px] h-[18px] border border-border-bright rounded-sm"
          style="background-color: {editorState.currentColor};"
        ></span>
        <span class="text-xs uppercase tracking-wider">Colour</span>
      </button>
    </div>
  </div>

  <div>
    <span
      class="text-xs text-text-dim uppercase tracking-wider block mb-1.5"
      id="canvas-size-label"
    >
      Canvas Size
    </span>
    <div
      class="grid grid-cols-4 gap-2"
      role="group"
      aria-labelledby="canvas-size-label"
    >
      {#each sizes as size}
        <button
          class="px-3 py-2 text-xs border font-mono rounded {editorState.gridWidth ===
            size && editorState.gridHeight === size
            ? 'border-accent-secondary bg-accent-secondary/20 text-accent-secondary'
            : 'border-border text-text-dim hover:border-border-bright'}"
          onclick={() => setCanvasSize(size, size)}
          aria-pressed={editorState.gridWidth === size &&
            editorState.gridHeight === size}
          aria-label="{size} by {size} pixels"
        >
          {size}
        </button>
      {/each}
    </div>

    <form
      class="mt-3 flex flex-col gap-2"
      onsubmit={handleCustomSizeSubmit}
      novalidate
    >
      <div class="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <label
          class="flex flex-col gap-1 text-[10px] text-text-dim uppercase tracking-wider"
        >
          Width
          <input
            type="number"
            min={MIN_CANVAS_DIMENSION}
            max={MAX_CANVAS_DIMENSION}
            step="1"
            inputmode="numeric"
            bind:value={customWidth}
            class="w-full px-2 py-1.5 bg-bg-input border border-border text-text text-sm font-mono rounded"
            aria-label="Custom width in pixels"
            aria-invalid={customSizeError !== ""}
          />
        </label>
        <span class="pb-2 text-xs text-text-dim font-mono">×</span>
        <label
          class="flex flex-col gap-1 text-[10px] text-text-dim uppercase tracking-wider"
        >
          Height
          <input
            type="number"
            min={MIN_CANVAS_DIMENSION}
            max={MAX_CANVAS_DIMENSION}
            step="1"
            inputmode="numeric"
            bind:value={customHeight}
            class="w-full px-2 py-1.5 bg-bg-input border border-border text-text text-sm font-mono rounded"
            aria-label="Custom height in pixels"
            aria-invalid={customSizeError !== ""}
          />
        </label>
      </div>

      <button
        type="submit"
        class="w-full px-3 py-2 text-xs uppercase tracking-wider border border-accent-secondary/50 text-accent-secondary hover:bg-accent-secondary/10 rounded"
      >
        Apply Custom Size
      </button>

      {#if customSizeError}
        <p class="text-xs text-accent" role="alert">{customSizeError}</p>
      {/if}
    </form>
  </div>

  <div>
    <span
      class="text-xs text-text-dim uppercase tracking-wider block mb-1.5"
      id="history-label"
    >
      History
    </span>
    <div
      class="grid grid-cols-2 gap-2"
      role="group"
      aria-labelledby="history-label"
    >
      <button
        class="px-3 py-2 text-xs border border-border text-text-dim hover:border-border-bright hover:text-text rounded disabled:opacity-40 disabled:pointer-events-none"
        onclick={undo}
        disabled={!canUndo()}
        aria-label="Undo"
        title="Undo (Cmd+Z)"
      >
        Undo
      </button>
      <button
        class="px-3 py-2 text-xs border border-border text-text-dim hover:border-border-bright hover:text-text rounded disabled:opacity-40 disabled:pointer-events-none"
        onclick={redo}
        disabled={!canRedo()}
        aria-label="Redo"
        title="Redo (Cmd+Shift+Z)"
      >
        Redo
      </button>
    </div>
  </div>

  <div class="flex items-center gap-2">
    <label class="flex items-center gap-2 text-xs text-text-dim cursor-pointer">
      <input
        type="checkbox"
        bind:checked={editorState.showGrid}
        class="accent-accent"
      />
      Show Grid
    </label>
  </div>

  <button
    class="w-full px-3 py-2.5 text-xs uppercase tracking-wider border border-accent/50 text-accent hover:bg-accent/10 rounded"
    onclick={handleClear}
  >
    Clear Canvas
  </button>
</div>
