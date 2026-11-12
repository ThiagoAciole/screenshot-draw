/**
 * Pixel operations on the base image. Both return a new canvas and never touch the input,
 * so the previous base stays valid for undo.
 */

/** Natural size of an image element or canvas. */
export function sizeOf(source) {
  return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height };
}

function newCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Copy of `source` restricted to `rect` (integer image pixels, already clamped). */
export function cropSource(source, rect) {
  const out = newCanvas(rect.width, rect.height);
  out.getContext("2d").drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return out;
}

/** Copy of `source` with `rect` hidden: solid black, or pixelated in blocks. */
export function redactSource(source, rect, mode) {
  const { width, height } = sizeOf(source);
  const out = newCanvas(width, height);
  const ctx = out.getContext("2d");
  ctx.drawImage(source, 0, 0);

  if (mode === "solid") {
    ctx.fillStyle = "#000000";
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    return out;
  }

  // Pixelate: shrink the region to a few blocks (smoothing averages each block), then scale it back up
  // with smoothing off. The block size follows the region, so small and large regions both read as blocks.
  const block = Math.max(6, Math.round(Math.min(rect.width, rect.height) / 8));
  const small = newCanvas(Math.max(1, Math.ceil(rect.width / block)), Math.max(1, Math.ceil(rect.height / block)));
  const smallCtx = small.getContext("2d");
  smallCtx.imageSmoothingEnabled = true;
  smallCtx.drawImage(out, rect.x, rect.y, rect.width, rect.height, 0, 0, small.width, small.height);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width, small.height, rect.x, rect.y, rect.width, rect.height);
  return out;
}
