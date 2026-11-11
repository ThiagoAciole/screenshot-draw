/**
 * Three separate kinds of state:
 *   - tool state:     which tool is active and its option values (defaults for new objects)
 *   - document state: image size, file info and load status
 *   - UI state:       zoom, busy operations, notifications
 * Document changes are reversible through core/history.js; UI state is never recorded.
 */

export const PALETTE = Object.freeze([
  "#ff3b30", "#ff9500", "#f6d32d", "#33d17a",
  "#3584e4", "#9141ac", "#ffffff", "#000000",
]);

export const FONT_CANDIDATES = Object.freeze([
  { label: "Adwaita Sans", value: '"Adwaita Sans", Cantarell, sans-serif' },
  { label: "Cantarell", value: "Cantarell, sans-serif" },
  { label: "Ubuntu", value: "Ubuntu, sans-serif" },
  { label: "Noto Sans", value: '"Noto Sans", sans-serif' },
  { label: "DejaVu Sans", value: '"DejaVu Sans", sans-serif' },
  { label: "Liberation Sans", value: '"Liberation Sans", Arial, sans-serif' },
  { label: "Noto Serif", value: '"Noto Serif", serif' },
  { label: "Padrão do sistema", value: "sans-serif" },
]);

export const DEFAULT_OPTIONS = Object.freeze({
  select: {},
  pen: { color: "#ff3b30", width: 6 },
  text: {
    fontFamily: FONT_CANDIDATES[0].value,
    fontSize: 36,
    color: "#ff3b30",
    bold: false,
    italic: false,
    underline: false,
    align: "left",
  },
  shape: {
    preset: "rect",
    stroke: "#ff3b30",
    fill: "#3584e4",
    noFill: true,
    width: 4,
    radius: 14,
  },
  crop: { ratio: "free" },
  redact: { mode: "pixelate", block: 14, color: "#000000" },
});

/** Minimal observable store. Subscribers are called after every change. */
export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    update(patch) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function createInitialState() {
  return {
    tool: { active: "select", options: structuredClone(DEFAULT_OPTIONS) },
    document: { loaded: false, width: 0, height: 0, fileName: "", mime: "image/png", path: "" },
    ui: { zoom: 1, busy: null, canUndo: false, canRedo: false },
  };
}
