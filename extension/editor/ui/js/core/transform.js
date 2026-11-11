/**
 * Whole-document transforms: rotate 90° clockwise and mirror horizontally.
 * The base pixels and every annotation move together, so they stay aligned.
 * Pixels are copied at native resolution; the caller records one undo step.
 */
import { annotationsOf, createBaseImage, getBase, setBase } from "./canvas.js";

const QUARTER_TURN = Math.PI / 2;

function normalizeAngle(angle) {
  return ((angle % 360) + 360) % 360;
}

/** Returns a new canvas with the given size, filled by `draw(ctx)`. */
function pixelCanvas(width, height, draw) {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  draw(out.getContext("2d"));
  return out;
}

/** Rotates the document 90° clockwise. A point (x, y) of a W×H image goes to (H − y, x). */
export function rotateDocumentClockwise(canvas) {
  const base = getBase(canvas);
  if (!base) return false;
  const W = base.width;
  const H = base.height;

  const pixels = pixelCanvas(H, W, (ctx) => {
    ctx.translate(H, 0);
    ctx.rotate(QUARTER_TURN);
    ctx.drawImage(base.getElement(), 0, 0);
  });

  for (const obj of annotationsOf(canvas)) {
    const center = obj.getCenterPoint();
    obj.set({ angle: normalizeAngle(obj.angle + 90) });
    obj.setPositionByOrigin(new fabric.Point(H - center.y, center.x), "center", "center");
    obj.setCoords();
  }
  setBase(canvas, createBaseImage(pixels));
  return true;
}

/** Mirrors the document left to right. A point (x, y) of a W×H image goes to (W − x, y). */
export function flipDocumentHorizontal(canvas) {
  const base = getBase(canvas);
  if (!base) return false;
  const W = base.width;
  const H = base.height;

  const pixels = pixelCanvas(W, H, (ctx) => {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(base.getElement(), 0, 0);
  });

  for (const obj of annotationsOf(canvas)) {
    const center = obj.getCenterPoint();
    // Mirroring flips the object's own axis and reverses its rotation.
    obj.set({ flipX: !obj.flipX, angle: normalizeAngle(-obj.angle) });
    obj.setPositionByOrigin(new fabric.Point(W - center.x, center.y), "center", "center");
    obj.setCoords();
  }
  setBase(canvas, createBaseImage(pixels));
  return true;
}
