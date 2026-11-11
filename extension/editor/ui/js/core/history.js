/**
 * Undo/redo by snapshots of the annotation layer and the base image.
 *
 *  - commit() records the current state after a user action. Identical states are skipped.
 *  - undo()/redo() restore a snapshot. Restoring never records a new snapshot.
 *  - The stack is capped at `limit` entries; the oldest entries are dropped.
 *
 * Snapshots are plain JSON for annotations (image data goes through core/assets.js)
 * plus references to base-image objects, so every document change is reversible.
 */
import { ANNOTATION_PROPS, annotationsOf, getBase, setBase } from "./canvas.js";
import { getAsset, registerAsset } from "./assets.js";

export function createHistory({ canvas, limit = 100, onChange = () => {}, onRestored = () => {} }) {
  let undoStack = [];
  let redoStack = [];
  let current = null;
  let restoring = false;
  let restoreToken = 0;
  let lastCoalesceKey = null;
  let lastCommitAt = 0;
  const COALESCE_WINDOW_MS = 700;

  function serializeObject(obj) {
    const json = obj.toObject([...ANNOTATION_PROPS]);
    if (obj.type === "image") {
      // Image data lives in the asset store; the JSON only keeps its id.
      if (!obj.sdAssetId) obj.sdAssetId = registerAsset(obj.getSrc());
      delete json.src;
      json.sdAssetId = obj.sdAssetId;
    }
    return json;
  }

  function capture() {
    const objects = annotationsOf(canvas).map(serializeObject);
    const base = getBase(canvas);
    const signature = JSON.stringify([objects, base?.sdBaseId ?? null]);
    return { objects, base, signature };
  }

  function emit() {
    onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
  }

  async function restore(snapshot) {
    const token = ++restoreToken;
    restoring = true;
    try {
      if (getBase(canvas) !== snapshot.base) setBase(canvas, snapshot.base);
      for (const obj of annotationsOf(canvas)) canvas.remove(obj);

      const jsons = snapshot.objects.map((json) => {
        if (json.type !== "image") return json;
        const src = getAsset(json.sdAssetId);
        return { ...json, src: src ?? "" };
      });
      const objects = await new Promise((resolve) => {
        fabric.util.enlivenObjects(jsons, (created) => resolve(created), "");
      });
      if (token !== restoreToken) return; // A newer restore started meanwhile.
      for (const obj of objects) canvas.add(obj);
      canvas.discardActiveObject();
      canvas.requestRenderAll();
    } finally {
      if (token === restoreToken) {
        restoring = false;
        onRestored();
      }
      emit();
    }
  }

  return {
    /** Sets the baseline state. Call once after the image is loaded. */
    reset() {
      current = capture();
      undoStack = [];
      redoStack = [];
      emit();
    },

    /**
     * Records the current state. Returns true when something changed.
     * Pass a coalesceKey (e.g. a slider name) so a continuous drag becomes one undo step.
     */
    commit({ coalesceKey = null } = {}) {
      if (restoring || !current) return false;
      const next = capture();
      if (next.signature === current.signature) return false;
      const now = Date.now();
      const continuous = coalesceKey !== null && coalesceKey === lastCoalesceKey && now - lastCommitAt < COALESCE_WINDOW_MS;
      lastCoalesceKey = coalesceKey;
      lastCommitAt = now;
      if (!continuous) {
        undoStack.push(current);
        if (undoStack.length > limit) undoStack.shift();
      }
      current = next;
      redoStack = [];
      emit();
      return true;
    },

    undo() {
      if (undoStack.length === 0) return false;
      redoStack.push(current);
      current = undoStack.pop();
      restore(current);
      return true;
    },

    redo() {
      if (redoStack.length === 0) return false;
      undoStack.push(current);
      current = redoStack.pop();
      restore(current);
      return true;
    },

    get canUndo() {
      return undoStack.length > 0;
    },

    get canRedo() {
      return redoStack.length > 0;
    },

    isRestoring: () => restoring,
  };
}
