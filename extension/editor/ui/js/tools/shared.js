/** Helpers shared by the tool modules. */

let nextId = 1;
export function createAnnotationId() {
  nextId += 1;
  return `sd-${Date.now().toString(36)}-${nextId}`;
}

export function selectedOwnedBy(canvas, toolId) {
  return canvas.getActiveObjects().filter((obj) => obj.sdTool === toolId);
}

export function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
