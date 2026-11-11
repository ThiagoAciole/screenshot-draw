/**
 * Image data stored once and referenced by id, so undo snapshots stay small.
 * Used by image annotations; the base image is referenced directly by history.
 */
const assets = new Map();
let nextAssetId = 1;

export function registerAsset(dataUrl) {
  const id = `asset-${nextAssetId}`;
  nextAssetId += 1;
  assets.set(id, dataUrl);
  return id;
}

export function getAsset(id) {
  return assets.get(id) ?? null;
}
