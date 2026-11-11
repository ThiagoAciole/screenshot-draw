/**
 * Zoom and pan. The viewport transform is the only thing that changes here;
 * annotations keep their image coordinates, so export is independent of the view.
 */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
const FIT_PADDING = 48;

export function createViewport({ canvas, stage, getImageSize, onChange = () => {} }) {
  let userZoomed = false;

  const clamp = (zoom) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

  function emit() {
    onChange(canvas.getZoom());
  }

  function centerAt(zoom) {
    const { width, height } = getImageSize();
    const vpt = [
      zoom,
      0,
      0,
      zoom,
      (canvas.getWidth() - width * zoom) / 2,
      (canvas.getHeight() - height * zoom) / 2,
    ];
    canvas.setViewportTransform(vpt);
  }

  return {
    /** Fits the whole image in the stage. Images smaller than the stage are not enlarged. */
    fit() {
      const { width, height } = getImageSize();
      if (!width || !height) return;
      const zoom = clamp(
        Math.min(
          (canvas.getWidth() - FIT_PADDING * 2) / width,
          (canvas.getHeight() - FIT_PADDING * 2) / height,
          1,
        ),
      );
      userZoomed = false;
      centerAt(zoom);
      canvas.requestRenderAll();
      emit();
    },

    resetTo100() {
      userZoomed = true;
      centerAt(1);
      canvas.requestRenderAll();
      emit();
    },

    /** Zoom around a point in canvas pixels (defaults to the stage center). */
    zoomBy(factor, anchor) {
      const point = anchor ?? { x: canvas.getWidth() / 2, y: canvas.getHeight() / 2 };
      userZoomed = true;
      canvas.zoomToPoint(point, clamp(canvas.getZoom() * factor));
      canvas.requestRenderAll();
      emit();
    },

    panBy(dx, dy) {
      const vpt = canvas.viewportTransform.slice();
      vpt[4] += dx;
      vpt[5] += dy;
      canvas.setViewportTransform(vpt);
      canvas.requestRenderAll();
    },

    /** Keeps the stage in sync with its size. Refits until the user zooms manually. */
    syncSize() {
      const width = Math.max(1, Math.floor(stage.clientWidth));
      const height = Math.max(1, Math.floor(stage.clientHeight));
      if (canvas.getWidth() === width && canvas.getHeight() === height) return;
      canvas.setDimensions({ width, height });
      canvas.calcOffset();
      if (userZoomed) canvas.requestRenderAll();
      else this.fit();
    },

    get userZoomed() {
      return userZoomed;
    },
  };
}
