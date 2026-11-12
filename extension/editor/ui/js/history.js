/**
 * Undo/redo over whole-document snapshots: { source, objects, signature }.
 *
 *  - `source` is the base image element. Snapshots share it by reference, so an
 *    unchanged image costs nothing and an edited one is kept only while it is in the stack.
 *  - `objects` are the serialised annotations (small JSON, no pixel data).
 *  - commit() records the state after a user action; identical states are skipped.
 */
export function createHistory({ capture, restore, limit = 40, onChange = () => {} }) {
  let undoStack = [];
  let redoStack = [];
  let current = null;
  let busy = false;

  const same = (a, b) => a.source === b.source && a.signature === b.signature;
  const emit = () => onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

  async function move(from, to) {
    if (busy || from.length === 0) return false;
    busy = true;
    try {
      const target = from.pop();
      to.push(current);
      current = target;
      await restore(target);
      return true;
    } finally {
      busy = false;
      emit();
    }
  }

  return {
    start() {
      current = capture();
      undoStack = [];
      redoStack = [];
      emit();
    },

    commit() {
      if (busy) return;
      const next = capture();
      if (same(current, next)) return;
      undoStack.push(current);
      if (undoStack.length > limit) undoStack.shift();
      current = next;
      redoStack = [];
      emit();
    },

    undo: () => move(undoStack, redoStack),
    redo: () => move(redoStack, undoStack),
  };
}
