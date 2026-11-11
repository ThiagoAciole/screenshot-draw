/**
 * Top toolbar. It only reports action names (data-action) and shows state it is given.
 * Tools and document state are changed by the app, not here.
 */
import { icon } from "./icons.js";

const ICON_BY_ACTION = Object.freeze({
  "tool:select": "hand",
  "tool:pen": "pen",
  "tool:text": "text",
  "tool:shape": "shape",
  "tool:crop": "crop",
  "tool:redact": "redact",
  undo: "undo",
  redo: "redo",
  "zoom-out": "zoom-out",
  "zoom-in": "zoom-in",
  "zoom-fit": "zoom-fit",
  ocr: "ocr",
  "copy-image": "copy",
  "save-as": "save",
  "clear-all": "trash",
});

export function createMainToolbar(root, { onAction }) {
  const menu = document.getElementById("overflow-menu");
  const menuToggle = root.querySelector("[data-overflow-toggle]");

  for (const button of root.querySelectorAll("[data-action]")) {
    // Overflow-menu items keep their written labels; only the toolbar buttons get icons.
    if (menu && menu.contains(button)) continue;
    const name = ICON_BY_ACTION[button.dataset.action];
    if (name) button.innerHTML = icon(name);
  }
  if (menuToggle) menuToggle.innerHTML = icon("more");
  const saveIcon = root.querySelector('[data-action="done"] .sd-btn__icon');
  if (saveIcon) saveIcon.innerHTML = icon("save");

  const setMenuOpen = (open) => {
    if (!menu || !menuToggle) return;
    menu.hidden = !open;
    menuToggle.setAttribute("aria-expanded", String(open));
  };

  root.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    if (menu && menu.contains(button)) setMenuOpen(false);
    onAction(button.dataset.action);
  });

  menuToggle?.addEventListener("click", () => setMenuOpen(menu.hidden));
  document.addEventListener("click", (event) => {
    if (!menu || menu.hidden) return;
    if (menu.contains(event.target) || menuToggle.contains(event.target)) return;
    setMenuOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu && !menu.hidden) {
      setMenuOpen(false);
      menuToggle?.focus();
    }
  });

  return {
    setActiveTool(id) {
      for (const button of root.querySelectorAll("[data-tool]")) {
        button.setAttribute("aria-pressed", String(button.dataset.tool === id));
      }
    },

    setHistory({ canUndo, canRedo }) {
      const undo = root.querySelector('[data-action="undo"]');
      const redo = root.querySelector('[data-action="redo"]');
      if (undo) undo.disabled = !canUndo;
      if (redo) redo.disabled = !canRedo;
    },

    setZoom(zoom) {
      const value = document.getElementById("zoom-value");
      if (value) value.textContent = `${Math.round(zoom * 100)}%`;
    },

    setDisabled(action, disabled) {
      const button = root.querySelector(`[data-action="${action}"]`);
      if (button) button.disabled = disabled;
    },

    /** Icon-only buttons show progress in their tooltip and accessible name. */
    setLabel(action, text) {
      const button = root.querySelector(`[data-action="${action}"]`);
      if (!button) return;
      button.title = text;
      button.setAttribute("aria-label", text);
    },
  };
}
