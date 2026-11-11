/** Freehand pen. Stays active after each stroke. */
import { PALETTE } from "../state/editor-state.js";
import { selectedOwnedBy, clampNumber } from "./shared.js";

const MIN_WIDTH = 1;
const MAX_WIDTH = 40;

function applyBrush(ctx) {
  const { color, width } = ctx.options("pen");
  const brush = new fabric.PencilBrush(ctx.canvas);
  brush.color = color;
  brush.width = width;
  brush.strokeLineCap = "round";
  brush.strokeLineJoin = "round";
  ctx.canvas.freeDrawingBrush = brush;
}

export const penTool = {
  id: "pen",
  label: "Caneta",

  activate(ctx) {
    ctx.canvas.discardActiveObject();
    ctx.canvas.selection = false;
    ctx.canvas.isDrawingMode = true;
    applyBrush(ctx);
    ctx.canvas.requestRenderAll();
  },

  deactivate(ctx) {
    ctx.canvas.isDrawingMode = false;
    ctx.canvas.selection = true;
  },

  onPathCreated(ctx, path) {
    path.set({ sdTool: "pen", sdKind: "stroke", selectable: true });
    path.setCoords();
    ctx.commit();
  },

  getPanel(ctx, target) {
    const values = target
      ? { color: target.stroke, width: target.strokeWidth }
      : ctx.options("pen");
    return {
      toolId: "pen",
      title: "",
      controls: [
        { type: "colorchip", key: "color", label: "Cor da caneta", value: values.color, colors: PALETTE },
        { type: "divider" },
        { type: "icon", name: "stroke-wave" },
        {
          type: "range",
          key: "width",
          label: "Espessura",
          min: MIN_WIDTH,
          max: MAX_WIDTH,
          step: 1,
          value: values.width,
          unit: "px",
        },
      ],
    };
  },

  setOption(ctx, key, value) {
    const options = { ...ctx.options("pen") };
    if (key === "color" && /^#[0-9a-f]{6}$/i.test(value)) options.color = value;
    if (key === "width") options.width = clampNumber(Math.round(Number(value)), MIN_WIDTH, MAX_WIDTH);
    ctx.setOptions("pen", options);
    applyBrush(ctx);

    const targets = selectedOwnedBy(ctx.canvas, "pen");
    if (targets.length > 0) {
      for (const stroke of targets) {
        if (key === "color") stroke.set("stroke", options.color);
        if (key === "width") stroke.set("strokeWidth", options.width);
      }
      ctx.canvas.requestRenderAll();
      ctx.commit();
    }
  },
};
