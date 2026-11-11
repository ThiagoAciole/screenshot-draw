/**
 * Fabric canvas setup and the base image.
 *
 * Coordinate system: every annotation is stored in IMAGE pixels (native resolution).
 * Zoom and pan only change the viewport transform, so exports never depend on the view.
 */
import { createAnnotationId } from "../tools/shared.js";

/** Custom properties kept when objects are serialized for undo/redo. */
export const ANNOTATION_PROPS = Object.freeze([
  "sdTool",
  "sdKind",
  "sdBlock",
  "sdAssetId",
  "sdRadius",
  "excludeFromExport",
  "strokeUniform",
]);

export function createFabricCanvas(element, width, height) {
  const canvas = new fabric.Canvas(element, {
    width,
    height,
    selection: true,
    preserveObjectStacking: true,
    enableRetinaScaling: true,
    stopContextMenu: true,
    fireRightClick: false,
    fireMiddleClick: true,
  });
  canvas.imageSmoothingEnabled = true;
  return canvas;
}

/** Loads a PNG/JPEG data URL as the base image (at native size, unscaled). */
export function loadBaseImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => {
      const base = new fabric.Image(element, {
        left: 0,
        top: 0,
        originX: "left",
        originY: "top",
        selectable: false,
        evented: false,
        hasControls: false,
        hoverCursor: "default",
      });
      base.sdBase = true;
      base.sdBaseId = createAnnotationId();
      resolve(base);
    };
    element.onerror = () => reject(new Error("A imagem não pôde ser decodificada."));
    element.src = dataUrl;
  });
}

/**
 * Builds a new base image from a rectangle of the current one. Used by crop.
 * Pixels are copied at native resolution, so the result is lossless.
 */
export function cropBaseImage(base, rect) {
  const source = base.getElement();
  const out = document.createElement("canvas");
  out.width = rect.width;
  out.height = rect.height;
  const ctx = out.getContext("2d");
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return createBaseImage(out);
}

/** Wraps pixels (a canvas or image element) as a new base image object. */
export function createBaseImage(element) {
  const image = new fabric.Image(element, {
    left: 0,
    top: 0,
    originX: "left",
    originY: "top",
    selectable: false,
    evented: false,
    hasControls: false,
  });
  image.sdBase = true;
  image.sdBaseId = createAnnotationId();
  return image;
}

/** Annotations are everything except the base image and temporary overlays (crop UI). */
export function isAnnotation(obj) {
  return !obj.sdBase && !obj.sdOverlay;
}

export function annotationsOf(canvas) {
  return canvas.getObjects().filter(isAnnotation);
}

export function getBase(canvas) {
  return canvas.getObjects().find((obj) => obj.sdBase) ?? null;
}

/** Replaces the base image, keeping it at the bottom of the stack. */
export function setBase(canvas, base) {
  const previous = getBase(canvas);
  if (previous) canvas.remove(previous);
  canvas.add(base);
  canvas.sendToBack(base);
}
