/**
 * Text annotations (fabric.IText). Clicking empty image creates a text and starts editing.
 * Formatting applies to the whole text, or to the selected characters while editing.
 */
import { FONT_CANDIDATES, PALETTE } from "../state/editor-state.js";
import { selectedOwnedBy, clampNumber } from "./shared.js";

const MIN_SIZE = 8;
const MAX_SIZE = 200;
const PLACEHOLDER = "Texto";

/** Which fonts exist on this system. Compares rendered widths against a fallback. */
const availableFontCache = new Map();
export function isFontInstalled(family) {
  if (availableFontCache.has(family)) return availableFontCache.get(family);
  const context = document.createElement("canvas").getContext("2d");
  const probe = "mmmmmmmmmmlli0Oo@#";
  context.font = "72px monospace";
  const fallbackWidth = context.measureText(probe).width;
  context.font = `72px ${family}, monospace`;
  const installed = context.measureText(probe).width !== fallbackWidth;
  availableFontCache.set(family, installed);
  return installed;
}

export function availableFonts() {
  return FONT_CANDIDATES.filter((font) => font.value === "sans-serif" || isFontInstalled(font.value.split(",")[0].replace(/"/g, "").trim()));
}

const STYLE_TO_FABRIC = {
  fontFamily: (v) => ({ fontFamily: v }),
  fontSize: (v) => ({ fontSize: v }),
  color: (v) => ({ fill: v }),
  bold: (v) => ({ fontWeight: v ? "bold" : "normal" }),
  italic: (v) => ({ fontStyle: v ? "italic" : "normal" }),
  underline: (v) => ({ underline: !!v }),
  align: (v) => ({ textAlign: v }),
};

/** Applies one style to a text object, or to the selected characters while it is being edited. */
function applyStyle(text, key, value) {
  const patch = STYLE_TO_FABRIC[key]?.(value);
  if (!patch) return;
  const hasRange = text.isEditing && text.selectionStart !== text.selectionEnd;
  if (hasRange && key !== "align") {
    text.setSelectionStyles(patch, text.selectionStart, text.selectionEnd);
  } else {
    text.set(patch);
  }
  text.initDimensions?.();
  text.setCoords();
}

function textOptionsFromDefaults(options) {
  return {
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    fill: options.color,
    fontWeight: options.bold ? "bold" : "normal",
    fontStyle: options.italic ? "italic" : "normal",
    underline: options.underline,
    textAlign: options.align,
  };
}

export const textTool = {
  id: "text",
  label: "Texto",

  activate(ctx) {
    ctx.canvas.defaultCursor = "text";
    ctx.canvas.selection = false; // Drag does not start a rubber-band selection.
  },

  deactivate(ctx) {
    const editing = ctx.canvas.getActiveObjects().find((obj) => obj.isEditing);
    if (editing) editing.exitEditing();
    ctx.canvas.defaultCursor = "default";
  },

  onMouseDown(ctx, event) {
    if (event.e.button !== 0) return;
    const target = event.target;
    if (target && target.type === "i-text") {
      ctx.canvas.setActiveObject(target);
      target.enterEditing();
      return;
    }
    if (target && !target.sdBase) return; // Other annotations: let selection handle them.

    const pointer = ctx.canvas.getPointer(event.e);
    const options = ctx.options("text");
    const text = new fabric.IText(PLACEHOLDER, {
      ...textOptionsFromDefaults(options),
      left: pointer.x,
      top: pointer.y,
      originX: "left",
      originY: "top",
      sdTool: "text",
      sdKind: "text",
      selectable: true,
    });
    ctx.canvas.add(text);
    ctx.canvas.setActiveObject(text);
    text.enterEditing();
    text.selectAll();
    ctx.canvas.requestRenderAll();
  },

  onEditingExited(ctx, text) {
    if (!text || text.sdTool !== "text") return;
    if (!text.text || !text.text.trim()) {
      ctx.canvas.remove(text);
    }
    ctx.canvas.requestRenderAll();
    ctx.commit();
  },

  getPanel(ctx, target) {
    const values = target
      ? {
          fontFamily: target.fontFamily,
          fontSize: target.fontSize,
          color: target.fill,
          bold: target.fontWeight === "bold",
          italic: target.fontStyle === "italic",
          underline: !!target.underline,
          align: target.textAlign,
        }
      : ctx.options("text");
    const fonts = availableFonts().map((font) => ({ value: font.value, label: font.label }));
    const currentFont = fonts.find((font) => font.value === values.fontFamily) ? values.fontFamily : fonts[0]?.value;

    return {
      toolId: "text",
      title: "",
      controls: [
        { type: "select", key: "fontFamily", label: "Fonte", caption: "Fonte", value: currentFont, options: fonts },
        { type: "number", key: "fontSize", label: "Tamanho", caption: "Tamanho", min: MIN_SIZE, max: MAX_SIZE, step: 1, value: values.fontSize },
        { type: "colorchip", key: "color", label: "Cor do texto", caption: "Cor", value: values.color, colors: PALETTE },
        { type: "divider" },
        { type: "toggle", key: "bold", label: "Negrito", icon: "bold", value: values.bold },
        { type: "toggle", key: "italic", label: "Itálico", icon: "italic", value: values.italic },
        { type: "toggle", key: "underline", label: "Sublinhado", icon: "underline", value: values.underline },
        { type: "divider" },
        {
          type: "segmented",
          key: "align",
          label: "Alinhamento",
          value: values.align,
          options: [
            { value: "left", label: "Esquerda", icon: "align-left" },
            { value: "center", label: "Centro", icon: "align-center" },
            { value: "right", label: "Direita", icon: "align-right" },
          ],
        },
      ],
    };
  },

  setOption(ctx, key, value) {
    const options = { ...ctx.options("text") };
    if (key === "fontFamily") options.fontFamily = String(value);
    if (key === "fontSize") options.fontSize = clampNumber(Math.round(Number(value)), MIN_SIZE, MAX_SIZE);
    if (key === "color" && /^#[0-9a-f]{6}$/i.test(value)) options.color = value;
    if (key === "bold" || key === "italic" || key === "underline") options[key] = !!value;
    if (key === "align") options.align = ["left", "center", "right"].includes(value) ? value : "left";
    ctx.setOptions("text", options);

    const targets = selectedOwnedBy(ctx.canvas, "text");
    if (targets.length === 0) return;
    for (const text of targets) applyStyle(text, key, value);
    ctx.canvas.requestRenderAll();
    ctx.commit();
  },
};
