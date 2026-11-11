/**
 * Renders the composition at native image resolution (1 image pixel = 1 output pixel),
 * regardless of zoom, pan or window size. Crop overlays are removed for the export.
 */
export function renderComposition(canvas, { width, height, format = "png", quality = 0.95 }) {
  const overlays = canvas.getObjects().filter((obj) => obj.sdOverlay);
  const savedVpt = canvas.viewportTransform.slice();

  canvas.discardActiveObject();
  for (const overlay of overlays) canvas.remove(overlay);
  try {
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    return canvas.toDataURL({
      format: format === "jpeg" ? "jpeg" : "png",
      quality: format === "jpeg" ? quality : undefined,
      left: 0,
      top: 0,
      width,
      height,
      multiplier: 1,
      enableRetinaScaling: false,
    });
  } finally {
    canvas.setViewportTransform(savedVpt);
    for (const overlay of overlays) canvas.add(overlay);
    canvas.requestRenderAll();
  }
}
