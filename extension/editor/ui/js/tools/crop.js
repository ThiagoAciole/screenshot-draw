/**
 * Crop with a preview. Nothing changes until Apply. Escape cancels.
 * While the preview is open, the image and annotations are untouched; overlays are excluded from export.
 */
import { getBase, setBase, annotationsOf, cropBaseImage } from "../core/canvas.js";
import { rotateDocumentClockwise, flipDocumentHorizontal } from "../core/transform.js";

const MIN_SIZE = 16;
const RATIOS = Object.freeze({
  free: null,
  "1:1": 1,
  "4:3": 4 / 3,
  "16:9": 16 / 9,
});

let session = null; // { rect, masks, thirds, ratio }

function clampRectToImage(rect, imageW, imageH) {
  const w = Math.min(imageW, Math.max(MIN_SIZE, rect.width));
  const h = Math.min(imageH, Math.max(MIN_SIZE, rect.height));
  const left = Math.min(Math.max(0, rect.left), imageW - w);
  const top = Math.min(Math.max(0, rect.top), imageH - h);
  return { left, top, width: w, height: h };
}

/** Fits the rectangle to a ratio inside the image, keeping its center. */
function fitRatio(rect, ratio, imageW, imageH) {
  if (!ratio) return rect;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let width = Math.min(rect.width, imageW);
  let height = width / ratio;
  if (height > imageH) {
    height = imageH;
    width = height * ratio;
  }
  return clampRectToImage({ left: cx - width / 2, top: cy - height / 2, width, height }, imageW, imageH);
}

function normalizeAfterScale(rect, ratio, imageW, imageH) {
  const width = rect.width * rect.scaleX;
  const height = rect.height * rect.scaleY;
  let next = { left: rect.left, top: rect.top, width, height };
  if (ratio) {
    next.height = next.width / ratio;
    next = fitRatio(next, ratio, imageW, imageH);
  } else {
    next = clampRectToImage(next, imageW, imageH);
  }
  rect.set({ ...next, scaleX: 1, scaleY: 1 });
  rect.setCoords();
}

function clampMove(rect, imageW, imageH) {
  const w = rect.width * rect.scaleX;
  const h = rect.height * rect.scaleY;
  rect.set({
    left: Math.min(Math.max(0, rect.left), imageW - w),
    top: Math.min(Math.max(0, rect.top), imageH - h),
  });
  rect.setCoords();
}

function drawMasks(ctx) {
  const { rect } = session;
  const { width: W, height: H } = ctx.imageSize();
  const x = rect.left;
  const y = rect.top;
  const w = rect.width * rect.scaleX;
  const h = rect.height * rect.scaleY;
  const rects = [
    { left: 0, top: 0, width: W, height: Math.max(0, y) },
    { left: 0, top: y + h, width: W, height: Math.max(0, H - (y + h)) },
    { left: 0, top: y, width: Math.max(0, x), height: h },
    { left: x + w, top: y, width: Math.max(0, W - (x + w)), height: h },
  ];
  session.masks.forEach((mask, index) => mask.set(rects[index]));
  session.masks.forEach((mask) => mask.setCoords());
  for (const line of session.thirds) ctx.canvas.remove(line);
  session.thirds = [];
  for (let i = 1; i <= 2; i += 1) {
    const vx = x + (w * i) / 3;
    const hy = y + (h * i) / 3;
    session.thirds.push(
      new fabric.Line([vx, y, vx, y + h], { stroke: "rgba(255,255,255,0.45)", strokeWidth: 1, selectable: false, evented: false, sdOverlay: true, excludeFromExport: true }),
      new fabric.Line([x, hy, x + w, hy], { stroke: "rgba(255,255,255,0.45)", strokeWidth: 1, selectable: false, evented: false, sdOverlay: true, excludeFromExport: true }),
    );
  }
  for (const line of session.thirds) ctx.canvas.add(line);
  ctx.canvas.requestRenderAll();
}

function cropRectFor(ctx, ratio) {
  const { width: W, height: H } = ctx.imageSize();
  const width = Math.round(W * 0.8);
  const height = Math.round(H * 0.8);
  const rect = fitRatio({ left: Math.round(W * 0.1), top: Math.round(H * 0.1), width, height }, ratio, W, H);
  return rect;
}

function openSession(ctx, ratioKey) {
  closeSession(ctx, false);
  const ratio = RATIOS[ratioKey] ?? null;
  const start = cropRectFor(ctx, ratio);
  const rect = new fabric.Rect({
    ...start,
    fill: "rgba(0,0,0,0)",
    stroke: "#ffffff",
    strokeWidth: 2,
    strokeUniform: true,
    cornerColor: "#ffffff",
    cornerStrokeColor: "#3584e4",
    borderColor: "#3584e4",
    cornerStyle: "circle",
    cornerSize: 12,
    transparentCorners: false,
    hasRotatingPoint: false,
    lockRotation: true,
    lockScalingFlip: true,
    sdOverlay: true,
    excludeFromExport: true,
  });
  const masks = Array.from({ length: 4 }, () =>
    new fabric.Rect({ fill: "rgba(0,0,0,0.55)", selectable: false, evented: false, sdOverlay: true, excludeFromExport: true, stroke: null }),
  );
  // Cropping does not rotate: hide the rotate handle that Fabric draws above the box.
  rect.setControlsVisibility({ mtr: false });
  session = { rect, masks, thirds: [], ratio };
  for (const mask of masks) ctx.canvas.add(mask);
  ctx.canvas.add(rect);
  drawMasks(ctx);
  ctx.canvas.setActiveObject(rect);
  ctx.canvas.requestRenderAll();
}

function closeSession(ctx, restoreRender = true) {
  if (!session) return;
  const { rect, masks, thirds } = session;
  for (const obj of [rect, ...masks, ...thirds]) ctx.canvas.remove(obj);
  session = null;
  ctx.canvas.discardActiveObject();
  if (restoreRender) ctx.canvas.requestRenderAll();
}

export const cropTool = {
  id: "crop",
  label: "Recortar",

  activate(ctx) {
    if (!getBase(ctx.canvas)) return;
    ctx.canvas.selection = true;
    ctx.canvas.defaultCursor = "default";
    openSession(ctx, ctx.options("crop").ratio);
  },

  deactivate(ctx) {
    closeSession(ctx);
  },

  isActive: () => session !== null,

  /** Keeps the crop rectangle inside the image, on the chosen ratio, after every edit. */
  onObjectMoving(ctx, target) {
    if (!session || target !== session.rect) return;
    const { width: W, height: H } = ctx.imageSize();
    clampMove(session.rect, W, H);
    drawMasks(ctx);
  },

  onObjectScaling(ctx, target) {
    if (!session || target !== session.rect) return;
    const { width: W, height: H } = ctx.imageSize();
    normalizeAfterScale(session.rect, session.ratio, W, H);
    drawMasks(ctx);
  },

  onKey(ctx, event) {
    if (!session) return false;
    if (event.key === "Escape") {
      closeSession(ctx);
      ctx.requestTool("select");
      return true;
    }
    if (event.key === "Enter") {
      apply(ctx);
      return true;
    }
    return false;
  },

  onAction(ctx, action) {
    if (action === "crop-apply") apply(ctx);
    if (action === "crop-cancel") {
      closeSession(ctx);
      ctx.requestTool("select");
    }
    if (action === "rotate-cw") transformDocument(ctx, rotateDocumentClockwise);
    if (action === "flip-h") transformDocument(ctx, flipDocumentHorizontal);
  },

  getPanel(ctx) {
    const ratio = ctx.options("crop").ratio;
    return {
      toolId: "crop",
      title: "",
      controls: [
        {
          type: "segmented",
          key: "ratio",
          label: "Proporção",
          value: ratio,
          options: [
            { value: "free", label: "Livre" },
            { value: "1:1", label: "1:1" },
            { value: "4:3", label: "4:3" },
            { value: "16:9", label: "16:9" },
          ],
        },
        { type: "divider" },
        { type: "action", action: "rotate-cw", label: "Girar 90° no sentido horário", icon: "rotate" },
        { type: "action", action: "flip-h", label: "Espelhar na horizontal", icon: "flip-h" },
        { type: "divider" },
        { type: "action", action: "crop-cancel", label: "Cancelar" },
        { type: "action", action: "crop-apply", label: "Aplicar recorte", primary: true },
      ],
    };
  },

  setOption(ctx, key, value) {
    if (key !== "ratio" || !(value in RATIOS)) return;
    ctx.setOptions("crop", { ratio: value });
    if (!session) return;
    session.ratio = RATIOS[value];
    const { width: W, height: H } = ctx.imageSize();
    const next = fitRatio(
      { left: session.rect.left, top: session.rect.top, width: session.rect.width * session.rect.scaleX, height: session.rect.height * session.rect.scaleY },
      session.ratio,
      W,
      H,
    );
    session.rect.set({ ...next, scaleX: 1, scaleY: 1 });
    session.rect.setCoords();
    drawMasks(ctx);
    ctx.refreshPanel();
  },
};

/**
 * Rotates or mirrors the whole document, then reopens the crop preview on the new size.
 * The crop area is reset to the default, so the preview always fits the image.
 */
function transformDocument(ctx, transform) {
  closeSession(ctx, false);
  if (!transform(ctx.canvas)) return;
  ctx.onDocumentResized?.();
  ctx.commit();
  openSession(ctx, ctx.options("crop").ratio);
  ctx.canvas.requestRenderAll();
}

/** Applies the crop: new base image, annotations shifted, one undoable step. */
function apply(ctx) {
  if (!session) return;
  const base = getBase(ctx.canvas);
  if (!base) return;
  const { rect } = session;
  const { width: W, height: H } = ctx.imageSize();
  const r = clampRectToImage(
    { left: rect.left, top: rect.top, width: rect.width * rect.scaleX, height: rect.height * rect.scaleY },
    W,
    H,
  );
  const x = Math.round(r.left);
  const y = Math.round(r.top);
  const width = Math.max(1, Math.round(r.width));
  const height = Math.max(1, Math.round(r.height));

  const cropped = cropBaseImage(base, { x, y, width, height });
  closeSession(ctx, false);
  for (const obj of annotationsOf(ctx.canvas)) {
    obj.set({ left: obj.left - x, top: obj.top - y });
    obj.setCoords();
  }
  setBase(ctx.canvas, cropped);
  ctx.canvas.requestRenderAll();
  ctx.onDocumentResized?.();
  ctx.commit();
  ctx.requestTool("select");
}
