/**
 * Shapes: rectangle, rounded rectangle, ellipse/circle, arrow and line.
 * Drag in any direction. Shift constrains to a square, a circle or 45° angles.
 */
import { PALETTE } from "../state/editor-state.js";
import { selectedOwnedBy, clampNumber } from "./shared.js";

const MIN_WIDTH = 1;
const MAX_WIDTH = 40;
const MIN_RADIUS = 0;
const MAX_RADIUS = 80;
const MIN_DRAG_PX = 4;

export const SHAPE_PRESETS = Object.freeze([
  { value: "rect", label: "Retângulo", icon: "shape-rect" },
  { value: "rounded", label: "Retângulo arredondado", icon: "shape-rounded" },
  { value: "ellipse", label: "Círculo ou elipse", icon: "shape-ellipse" },
  { value: "arrow", label: "Seta", icon: "shape-arrow" },
  { value: "line", label: "Linha", icon: "shape-line" },
]);

let draft = null; // { start, preset, obj }

function arrowPath(x1, y1, x2, y2, headLength, withHead) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const left = angle - Math.PI / 7;
  const right = angle + Math.PI / 7;
  let d = `M ${x1} ${y1} L ${x2} ${y2}`;
  if (withHead) {
    d += ` M ${x2 - headLength * Math.cos(left)} ${y2 - headLength * Math.sin(left)} L ${x2} ${y2}`;
    d += ` L ${x2 - headLength * Math.cos(right)} ${y2 - headLength * Math.sin(right)}`;
  }
  return d;
}

function strokeStyle(options) {
  return {
    stroke: options.stroke,
    strokeWidth: options.width,
    fill: options.noFill ? "transparent" : options.fill,
    strokeUniform: true,
  };
}

function constrainEnd(start, end, preset, shift) {
  if (!shift) return end;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (preset === "rect" || preset === "rounded" || preset === "ellipse") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx || 1) * side, y: start.y + Math.sign(dy || 1) * side };
  }
  // Lines and arrows: snap the angle to multiples of 45°.
  const length = Math.hypot(dx, dy);
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
}

function buildShape(preset, start, end, options) {
  const style = strokeStyle(options);
  const common = { sdTool: "shape", sdKind: preset, selectable: true, strokeLineCap: "round", strokeLineJoin: "round" };

  if (preset === "arrow" || preset === "line") {
    const head = 10 + options.width * 2.5;
    return new fabric.Path(arrowPath(start.x, start.y, end.x, end.y, head, preset === "arrow"), {
      ...style,
      ...common,
      fill: "transparent",
    });
  }

  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);

  if (preset === "ellipse") {
    return new fabric.Ellipse({ ...style, ...common, left, top, rx: width / 2, ry: height / 2 });
  }
  const radius = preset === "rounded" ? Math.min(options.radius, width / 2, height / 2) : 0;
  return new fabric.Rect({ ...style, ...common, left, top, width, height, rx: radius, ry: radius, sdRadius: options.radius });
}

function updateShape(canvas, obj, start, end, preset, options) {
  canvas.remove(obj);
  const next = buildShape(preset, start, end, options);
  canvas.add(next);
  return next;
}

function applyToShape(shape, key, value, options) {
  if (key === "stroke") shape.set("stroke", value);
  if (key === "fill") shape.set("fill", options.noFill ? "transparent" : value);
  if (key === "width") shape.set("strokeWidth", value);
  if (key === "radius" && shape.type === "rect" && shape.sdKind === "rounded") {
    const rx = Math.min(value, shape.width * shape.scaleX / 2, shape.height * shape.scaleY / 2);
    shape.set({ rx, ry: rx, sdRadius: value });
  }
}

export const shapeTool = {
  id: "shape",
  label: "Formas",

  activate(ctx) {
    ctx.canvas.selection = false; // Drag draws; clicking an existing shape still selects it.
    ctx.canvas.defaultCursor = "crosshair";
  },

  deactivate(ctx) {
    if (draft?.obj) ctx.canvas.remove(draft.obj);
    draft = null;
    ctx.canvas.defaultCursor = "default";
  },

  onMouseDown(ctx, event) {
    if (event.e.button !== 0) return;
    if (event.target && !event.target.sdBase) return; // Existing annotation: select it.
    const preset = ctx.options("shape").preset;
    draft = { start: ctx.canvas.getPointer(event.e), preset, obj: null };
  },

  onMouseMove(ctx, event) {
    if (!draft) return;
    const pointer = ctx.canvas.getPointer(event.e);
    const end = constrainEnd(draft.start, pointer, draft.preset, event.e.shiftKey);
    const options = ctx.options("shape");
    if (draft.obj) {
      draft.obj = updateShape(ctx.canvas, draft.obj, draft.start, end, draft.preset, options);
    } else {
      draft.obj = buildShape(draft.preset, draft.start, end, options);
      ctx.canvas.add(draft.obj);
    }
    draft.end = end;
    ctx.canvas.requestRenderAll();
  },

  onMouseUp(ctx) {
    if (!draft) return;
    const obj = draft.obj;
    const extent = obj ? Math.hypot(
      (draft.end?.x ?? draft.start.x) - draft.start.x,
      (draft.end?.y ?? draft.start.y) - draft.start.y,
    ) : 0;
    draft = null;
    if (!obj || extent < MIN_DRAG_PX) {
      if (obj) ctx.canvas.remove(obj);
      ctx.canvas.requestRenderAll();
      return;
    }
    obj.setCoords();
    ctx.canvas.setActiveObject(obj);
    ctx.canvas.requestRenderAll();
    ctx.commit();
  },

  getPanel(ctx, target) {
    const options = ctx.options("shape");
    const values = target
      ? {
          preset: target.sdKind,
          stroke: target.stroke,
          fill: target.fill,
          noFill: target.fill === "transparent" || !target.fill,
          width: target.strokeWidth,
          radius: target.sdRadius ?? options.radius,
        }
      : options;
    const isRounded = values.preset === "rounded";
    const controls = [
      {
        type: "segmented",
        key: "preset",
        label: "Forma",
        value: values.preset,
        options: SHAPE_PRESETS.map((p) => ({ value: p.value, label: p.label, icon: p.icon })),
      },
      { type: "divider" },
      { type: "colorchip", key: "stroke", label: "Cor do contorno", value: values.stroke, colors: PALETTE },
      { type: "icon", name: "stroke-wave" },
      { type: "range", key: "width", label: "Espessura", min: MIN_WIDTH, max: MAX_WIDTH, step: 1, value: values.width, unit: "px" },
      { type: "divider" },
      { type: "toggle", key: "noFill", label: "Sem preenchimento", icon: "fill-none", value: values.noFill },
    ];
    if (!values.noFill) {
      controls.push({ type: "colorchip", key: "fill", label: "Cor do preenchimento", value: values.fill, colors: PALETTE });
    }
    if (isRounded) {
      controls.push({ type: "divider" });
      controls.push({ type: "range", key: "radius", label: "Raio dos cantos", min: MIN_RADIUS, max: MAX_RADIUS, step: 1, value: values.radius, unit: "px" });
    }
    return { toolId: "shape", title: "", controls };
  },

  setOption(ctx, key, value) {
    const options = { ...ctx.options("shape") };
    if (key === "preset" && SHAPE_PRESETS.some((p) => p.value === value)) options.preset = value;
    if ((key === "stroke" || key === "fill") && /^#[0-9a-f]{6}$/i.test(value)) options[key] = value;
    if (key === "noFill") options.noFill = !!value;
    if (key === "width") options.width = clampNumber(Math.round(Number(value)), MIN_WIDTH, MAX_WIDTH);
    if (key === "radius") options.radius = clampNumber(Math.round(Number(value)), MIN_RADIUS, MAX_RADIUS);
    ctx.setOptions("shape", options);

    const targets = selectedOwnedBy(ctx.canvas, "shape");
    if (targets.length === 0) return;
    for (const shape of targets) applyToShape(shape, key, value, options);
    ctx.canvas.requestRenderAll();
    ctx.commit();
  },
};
