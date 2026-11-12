/**
 * The single toolbar, floating at the top of the window. It only renders and emits actions:
 * { name, value }. The editor decides what each action does. The colour palette and the
 * thickness slider are popovers opened from the toolbar, because they are only controls.
 *
 * Blocks, left to right: tools, colour and thickness (always shown), history and zoom,
 * contextual options (only while a tool needs them), copy and save.
 */
import { icon } from "./components/icons.js";
import { HIDE_MODES, PALETTE, STROKE_MAX, STROKE_MIN } from "./options.js";

export const TOOLS = Object.freeze([
  { id: "select", icon: "select", label: "Mover", key: "V" },
  { id: "pen", icon: "pen", label: "Caneta", key: "P" },
  { id: "arrow", icon: "shape-arrow", label: "Seta", key: "A" },
  { id: "rect", icon: "shape-rect", label: "Retângulo", key: "R" },
  { id: "text", icon: "text", label: "Texto", key: "T" },
  { id: "hide", icon: "redact", label: "Ocultar", key: "H" },
  { id: "crop", icon: "crop", label: "Recortar", key: "C" },
]);

const esc = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function button(action, value, content, { title, pressed, extra = "" } = {}) {
  const attrs = [
    `data-action="${action}"`,
    value === undefined ? "" : `data-value="${esc(String(value))}"`,
    `title="${esc(title ?? "")}"`,
    `aria-label="${esc(title ?? "")}"`,
    pressed === undefined ? "" : `aria-pressed="${pressed}"`,
  ].filter(Boolean).join(" ");
  return `<button type="button" class="btn ${extra}" ${attrs}>${content}</button>`;
}

const iconOnly = (name) => icon(name);
const labelled = (name, text) => `${icon(name)}<span>${esc(text)}</span>`;
const separator = () => `<span class="sep" aria-hidden="true"></span>`;

function decodeValue(value) {
  return /^\d+$/.test(value) ? Number(value) : value;
}

function colourPicker(color, open) {
  const palette = open
    ? `<div class="popover palette" role="group" aria-label="Cores">${PALETTE.map((c) =>
        `<button type="button" class="swatch" data-action="color" data-value="${c.hex}" style="--swatch:${c.hex}" aria-pressed="${c.hex === color}" title="${c.name}" aria-label="Cor ${c.name}"></button>`,
      ).join("")}</div>`
    : "";
  return `<div class="picker">
    <button type="button" class="btn picker-btn" data-action="color-toggle" aria-expanded="${open}" title="Cor" aria-label="Cor"><i class="color-dot" style="--swatch:${color}"></i>${icon("chevron")}</button>
    ${palette}
  </div>`;
}

function thicknessPicker(size, open) {
  const popover = open
    ? `<div class="popover size-popover"><label class="size-control"><input type="range" min="${STROKE_MIN}" max="${STROKE_MAX}" step="1" value="${size}" data-range="size" aria-label="Espessura"><output>${size} px</output></label></div>`
    : "";
  return `<div class="picker">
    <button type="button" class="btn picker-btn" data-action="size-toggle" aria-expanded="${open}" title="Espessura" aria-label="Espessura">${icon("stroke-wave")}${icon("chevron")}</button>
    ${popover}
  </div>`;
}

/** Always shown: the colour and thickness of new annotations and of the selection. */
function styleControls({ color, size }, popover) {
  return `${colourPicker(color, popover === "color")}${thicknessPicker(size, popover === "size")}`;
}

/** Shown only while a tool needs them: hide modes, or apply and cancel for crop. */
function contextOptions({ kind, hideMode }) {
  if (kind === "hide") {
    return separator() + HIDE_MODES.map((m) =>
      button("hide-mode", m.id, esc(m.label), { title: `Ocultar: ${m.label.toLowerCase()}`, pressed: m.id === hideMode }),
    ).join("");
  }
  if (kind === "crop") {
    return separator() + [
      button("crop-apply", undefined, labelled("check", "Aplicar"), { title: "Aplicar recorte (Enter)", extra: "btn--primary" }),
      button("crop-cancel", undefined, labelled("close", "Cancelar"), { title: "Cancelar recorte (Esc)", extra: "btn--ghost" }),
    ].join("");
  }
  return "";
}

export function createToolbar(root, { onAction }) {
  let view = { kind: null, color: null, size: null, hideMode: null };
  let popover = null; // "color" | "size" | null: the one popover open at a time.

  root.innerHTML = [
    `<div class="group">${TOOLS.map((t) =>
      button("tool", t.id, iconOnly(t.icon), { title: `${t.label} (${t.key})` }),
    ).join("")}</div>`,
    separator(),
    `<div class="group" id="style"></div>`,
    separator(),
    `<div class="group">${[
      button("undo", undefined, iconOnly("undo"), { title: "Desfazer (Ctrl+Z)" }),
      button("redo", undefined, iconOnly("redo"), { title: "Refazer (Ctrl+Shift+Z)" }),
    ].join("")}</div>`,
    separator(),
    `<div class="group">${[
      button("zoom-out", undefined, iconOnly("zoom-out"), { title: "Diminuir zoom (Ctrl+−)" }),
      `<button type="button" class="btn zoom-label" data-action="zoom-100" title="Ver em 100% (Ctrl+1). Ajustar à janela: Ctrl+0" aria-label="Zoom 100%">100%</button>`,
      button("zoom-in", undefined, iconOnly("zoom-in"), { title: "Aumentar zoom (Ctrl++)" }),
    ].join("")}</div>`,
    `<div class="options" id="options"></div>`,
    `<div class="group">${[
      button("copy", undefined, labelled("copy", "Copiar"), {
        title: "Copiar imagem para colar em outro lugar (Ctrl+Shift+C)",
      }),
      button("save", undefined, labelled("save", "Salvar"), {
        title: "Salvar como arquivo (Ctrl+S)",
        extra: "btn--primary",
      }),
    ].join("")}</div>`,
  ].join("");

  const styleEl = root.querySelector("#style");
  const optionsEl = root.querySelector("#options");
  const zoomLabel = root.querySelector('[data-action="zoom-100"]');

  function render() {
    styleEl.innerHTML = styleControls(view, popover);
    optionsEl.innerHTML = contextOptions(view);
  }

  function togglePopover(name) {
    popover = popover === name ? null : name;
    render();
  }

  function closePopover() {
    if (!popover) return;
    popover = null;
    render();
  }

  root.addEventListener("click", (event) => {
    const target = event.target.closest("[data-action]");
    if (!target || target.disabled) return;
    const action = target.dataset.action;
    if (action === "color-toggle") return togglePopover("color");
    if (action === "size-toggle") return togglePopover("size");
    if (action === "color") popover = null;
    const value = target.dataset.value;
    onAction(action, value === undefined ? undefined : decodeValue(value));
  });

  // The thickness label follows the slider while it moves; the editor gets one value on release,
  // so a drag makes one history step instead of dozens.
  root.addEventListener("input", (event) => {
    if (!event.target.matches('[data-range="size"]')) return;
    event.target.parentElement.querySelector("output").textContent = `${event.target.value} px`;
  });
  root.addEventListener("change", (event) => {
    if (!event.target.matches('[data-range="size"]')) return;
    onAction("size", Number(event.target.value));
  });

  // Clicking outside a popover closes it. composedPath is read during dispatch, because the
  // click handler above may already have replaced the element that was clicked.
  document.addEventListener("click", (event) => {
    if (!popover) return;
    if (event.composedPath().some((el) => el.classList?.contains("picker"))) return;
    closePopover();
  });
  // Capture phase: Esc closes an open popover and stops there, so the tool stays as it is.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !popover) return;
    event.stopPropagation();
    closePopover();
  }, true);

  function setPressed(selector, active) {
    for (const el of root.querySelectorAll(selector)) {
      el.setAttribute("aria-pressed", String(el.dataset.value === active));
    }
  }

  return {
    setTool(id) {
      setPressed('[data-action="tool"]', id);
    },

    setHistory({ canUndo, canRedo }) {
      root.querySelector('[data-action="undo"]').disabled = !canUndo;
      root.querySelector('[data-action="redo"]').disabled = !canRedo;
    },

    setZoom(percent) {
      zoomLabel.textContent = `${percent}%`;
    },

    setEnabled(names, enabled) {
      for (const name of names) {
        for (const el of root.querySelectorAll(`[data-action="${name}"]`)) el.disabled = !enabled;
      }
    },

    /** kind: "draw", "hide", "crop" or null. Colour and thickness stay visible for every kind. */
    setOptions(kind, { color, size, hideMode } = {}) {
      view = { kind, color, size, hideMode };
      render();
    },
  };
}
