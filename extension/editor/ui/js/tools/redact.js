/**
 * Pixelate or solid-cover a region.
 *
 * The effect is written into the base image when confirmed, so the exported file
 * cannot reveal the original pixels by moving or deleting an annotation.
 * Annotations that touch the region are flattened into the base first, so a stroke
 * drawn over sensitive text is covered too. Untouched annotations stay editable.
 * Apply and Cancel are explicit; Escape cancels. Undo restores the previous base.
 */
import { getBase, setBase, annotationsOf } from "../core/canvas.js";
import { PALETTE } from "../state/editor-state.js";
import { clampNumber } from "./shared.js";

const MIN_BLOCK = 4;
const MAX_BLOCK = 60;
const MIN_REGION = 4;

let session = null; // { start, draftRect, region, preview, mode, block, color }

function regionFrom(start, end, imageW, imageH) {
  const x1 = Math.max(0, Math.min(start.x, end.x));
  const y1 = Math.max(0, Math.min(start.y, end.y));
  const x2 = Math.min(imageW, Math.max(start.x, end.x));
  const y2 = Math.min(imageH, Math.max(start.y, end.y));
  return { x: Math.round(x1), y: Math.round(y1), width: Math.round(x2 - x1), height: Math.round(y2 - y1) };
}

function overlaps(box, region) {
  return box.left < region.x + region.width &&
    box.left + box.width > region.x &&
    box.top < region.y + region.height &&
    box.top + box.height > region.y;
}

/** Block-average pixelation of a region of `source`, on native pixels. Returns a canvas. */
export function pixelateRegion(source, region, block) {
  const { x, y, width, height } = region;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, x, y, width, height, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;

  for (let by = 0; by < height; by += block) {
    for (let bx = 0; bx < width; bx += block) {
      const bw = Math.min(block, width - bx);
      const bh = Math.min(block, height - by);
      let r = 0;
      let g = 0;
      let b = 0;
      for (let py = by; py < by + bh; py += 1) {
        for (let px = bx; px < bx + bw; px += 1) {
          const i = (py * width + px) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      }
      const n = bw * bh;
      r = Math.round(r / n);
      g = Math.round(g / n);
      b = Math.round(b / n);
      for (let py = by; py < by + bh; py += 1) {
        for (let px = bx; px < bx + bw; px += 1) {
          const i = (py * width + px) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Renders the base plus only the annotations that touch `region`, at native size.
 * Other annotations and overlays are hidden during the render, then restored.
 */
function flattenForRegion(canvas, region) {
  const { width: W, height: H } = { width: getBase(canvas).width, height: getBase(canvas).height };
  const touched = new Set(annotationsOf(canvas).filter((obj) => overlaps(obj.getBoundingRect(), region)));
  const hidden = canvas.getObjects().filter((obj) => obj.sdOverlay || (obj.sdTool && !touched.has(obj)));
  const previousVisibility = hidden.map((obj) => obj.visible);
  const previousSelection = canvas.getActiveObject();
  const savedViewport = canvas.viewportTransform.slice();
  canvas.discardActiveObject();
  hidden.forEach((obj) => { obj.visible = false; });
  // toCanvasElement renders through the current viewport: use identity so image pixels map 1:1.
  canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
  try {
    const flat = canvas.toCanvasElement(1, { left: 0, top: 0, width: W, height: H });
    return { flat, touched: [...touched] };
  } finally {
    canvas.setViewportTransform(savedViewport);
    hidden.forEach((obj, index) => { obj.visible = previousVisibility[index]; });
    if (previousSelection) canvas.setActiveObject(previousSelection);
    canvas.requestRenderAll();
  }
}

function buildPreview(ctx) {
  if (!session?.region) return;
  const base = getBase(ctx.canvas);
  if (!base) return;
  if (session.preview) ctx.canvas.remove(session.preview);

  const { region, mode, block, color } = session;
  const { flat } = flattenForRegion(ctx.canvas, region);
  let preview;
  if (mode === "solid") {
    preview = new fabric.Rect({ left: region.x, top: region.y, width: region.width, height: region.height, fill: color, stroke: null, strokeWidth: 0 });
  } else {
    const pixels = pixelateRegion(flat, region, block);
    preview = new fabric.Image(pixels, { left: region.x, top: region.y, originX: "left", originY: "top" });
  }
  preview.set({ sdOverlay: true, excludeFromExport: true, selectable: false, evented: false });
  session.preview = preview;
  ctx.canvas.add(preview);
  ctx.canvas.requestRenderAll();
}

function clearDraft(ctx) {
  if (session?.draftRect) ctx.canvas.remove(session.draftRect);
  if (session) session.draftRect = null;
}

function discardSession(ctx) {
  if (!session) return;
  clearDraft(ctx);
  if (session.preview) ctx.canvas.remove(session.preview);
  session = null;
  ctx.canvas.requestRenderAll();
}

/** Writes the effect into a new base image. One undoable step. */
function apply(ctx) {
  if (!session?.region) return;
  const canvas = ctx.canvas;
  const base = getBase(canvas);
  if (!base) return;
  const { region, mode, block, color } = session;

  const { flat, touched } = flattenForRegion(canvas, region);
  const target = document.createElement("canvas");
  target.width = flat.width;
  target.height = flat.height;
  const tctx = target.getContext("2d");
  tctx.drawImage(flat, 0, 0);
  if (mode === "solid") {
    tctx.fillStyle = color;
    tctx.fillRect(region.x, region.y, region.width, region.height);
  } else {
    tctx.drawImage(pixelateRegion(flat, region, block), region.x, region.y);
  }

  discardSession(ctx);
  // Annotations that were flattened are now part of the base image.
  for (const obj of touched) canvas.remove(obj);
  const next = new fabric.Image(target, {
    left: 0, top: 0, originX: "left", originY: "top", selectable: false, evented: false, hasControls: false,
  });
  next.sdBase = true;
  next.sdBaseId = `base-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  setBase(canvas, next);
  canvas.requestRenderAll();
  ctx.commit();
}

export const redactTool = {
  id: "redact",
  label: "Pixelizar ou ocultar",

  activate(ctx) {
    ctx.canvas.selection = false;
    ctx.canvas.discardActiveObject();
    ctx.canvas.defaultCursor = "crosshair";
    session = { start: null, draftRect: null, region: null, preview: null, ...readOptions(ctx) };
  },

  deactivate(ctx) {
    discardSession(ctx);
    ctx.canvas.selection = true;
    ctx.canvas.defaultCursor = "default";
  },

  onMouseDown(ctx, event) {
    if (event.e.button !== 0 || !session) return;
    const p = ctx.canvas.getPointer(event.e);
    session.start = p;
    session.region = null;
    if (session.preview) {
      ctx.canvas.remove(session.preview);
      session.preview = null;
    }
    session.draftRect = new fabric.Rect({
      left: p.x,
      top: p.y,
      width: 0,
      height: 0,
      fill: "rgba(53,132,228,0.15)",
      stroke: "#78aeed",
      strokeWidth: 2,
      strokeDashArray: [6, 4],
      strokeUniform: true,
      selectable: false,
      evented: false,
      sdOverlay: true,
      excludeFromExport: true,
    });
    ctx.canvas.add(session.draftRect);
  },

  onMouseMove(ctx, event) {
    if (!session?.start || !session.draftRect) return;
    const p = ctx.canvas.getPointer(event.e);
    const { width: W, height: H } = ctx.imageSize();
    const r = regionFrom(session.start, p, W, H);
    session.draftRect.set({ left: r.x, top: r.y, width: r.width, height: r.height });
    ctx.canvas.requestRenderAll();
  },

  onMouseUp(ctx, event) {
    if (!session?.start) return;
    const p = ctx.canvas.getPointer(event.e);
    const { width: W, height: H } = ctx.imageSize();
    const r = regionFrom(session.start, p, W, H);
    session.start = null;
    clearDraft(ctx);
    if (r.width < MIN_REGION || r.height < MIN_REGION) {
      ctx.canvas.requestRenderAll();
      return;
    }
    session.region = r;
    buildPreview(ctx);
    ctx.refreshPanel();
  },

  onKey(ctx, event) {
    if (!session) return false;
    if (event.key === "Escape") {
      discardSession(ctx);
      ctx.refreshPanel();
      return true;
    }
    if (event.key === "Enter" && session.region) {
      apply(ctx);
      ctx.requestTool("select");
      return true;
    }
    return false;
  },

  onAction(ctx, action) {
    if (action === "redact-apply") {
      apply(ctx);
      ctx.requestTool("select");
    }
    if (action === "redact-cancel") {
      discardSession(ctx);
      ctx.refreshPanel();
    }
  },

  getPanel(ctx) {
    const options = ctx.options("redact");
    const controls = [
      {
        type: "segmented",
        key: "mode",
        label: "Modo",
        value: options.mode,
        options: [
          { value: "pixelate", label: "Pixelizar", icon: "grid-lines" },
          { value: "solid", label: "Ocultar (sólido)", icon: "solid-cover" },
        ],
      },
    ];
    if (options.mode === "pixelate") {
      controls.push({ type: "range", key: "block", label: "Tamanho do bloco", min: MIN_BLOCK, max: MAX_BLOCK, step: 1, value: options.block, unit: "px" });
    } else {
      controls.push({ type: "swatches", key: "color", label: "Cor de ocultação", value: options.color, colors: PALETTE });
    }
    controls.push({ type: "divider" });
    if (session?.region) {
      controls.push({ type: "action", action: "redact-cancel", label: "Cancelar" });
      controls.push({ type: "action", action: "redact-apply", label: "Aplicar", primary: true });
    } else {
      controls.push({ type: "text", text: "Arraste sobre a área a proteger." });
    }
    controls.push({
      type: "text",
      text: options.mode === "pixelate"
        ? "Pixelizar não garante sigilo para senhas ou tokens. Prefira Ocultar."
        : "Ocultação sólida cobre totalmente a área no arquivo final.",
    });
    return { toolId: "redact", title: "Pixelizar ou ocultar", controls };
  },

  setOption(ctx, key, value) {
    const options = { ...ctx.options("redact") };
    if (key === "mode" && (value === "pixelate" || value === "solid")) options.mode = value;
    if (key === "block") options.block = clampNumber(Math.round(Number(value)), MIN_BLOCK, MAX_BLOCK);
    if (key === "color" && /^#[0-9a-f]{6}$/i.test(value)) options.color = value;
    ctx.setOptions("redact", options);
    if (session) {
      Object.assign(session, options);
      if (session.region) buildPreview(ctx);
    }
    ctx.refreshPanel();
  },

  hasPendingRegion: () => Boolean(session?.region),
};

function readOptions(ctx) {
  const { mode, block, color } = ctx.options("redact");
  return { mode, block, color };
}
