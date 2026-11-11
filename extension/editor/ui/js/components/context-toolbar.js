/**
 * Contextual toolbar (bottom). Renders a descriptor produced by the tool controller.
 * It emits (toolId, key, value) for option changes and (toolId, action) for buttons.
 * It never reads or changes tool or document state.
 */
import { icon } from "./icons.js";

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function textControl(text) {
  const span = el("span", "sd-context__hint");
  span.textContent = text;
  return span;
}

function labelControl(text) {
  const span = el("span", "sd-context__label");
  span.textContent = text;
  return span;
}

function swatchesControl(control, change) {
  const group = el("div", "sd-swatches", { role: "group", "aria-label": control.label });
  for (const color of control.colors) {
    const selected = color.toLowerCase() === String(control.value).toLowerCase();
    const swatch = el("button", "sd-swatch", {
      type: "button",
      "aria-label": `${control.label}: ${color}`,
      "aria-pressed": String(selected),
      title: color,
    });
    swatch.style.background = color;
    // Swatches are discrete: the panel is redrawn so the selected swatch updates at once.
    swatch.addEventListener("click", () => change(control.key, color, { refresh: true }));
    group.append(swatch);
  }
  return group;
}

function colorChipControl(control, change) {
  const wrap = el("div", "sd-chip-wrap");
  const chip = el("button", "sd-chip", { type: "button", "aria-label": `${control.label}: ${control.value}`, "aria-haspopup": "true", "aria-expanded": "false", title: control.label });
  const dot = el("span", "sd-chip__dot");
  dot.style.background = control.value;
  chip.append(dot);
  chip.insertAdjacentHTML("beforeend", icon("chevron"));
  const popover = el("div", "sd-popover", { role: "group", "aria-label": control.label, hidden: "" });
  for (const color of control.colors ?? []) {
    const swatch = el("button", "sd-swatch", { type: "button", "aria-label": `${control.label}: ${color}`, "aria-pressed": String(color.toLowerCase() === String(control.value).toLowerCase()), title: color });
    swatch.style.background = color;
    swatch.addEventListener("click", () => { change(control.key, color); dot.style.background = color; });
    popover.append(swatch);
  }
  const custom = colorControl({ ...control, label: "Cor personalizada" }, (key, value) => { change(key, value); dot.style.background = value; });
  popover.append(custom);
  chip.addEventListener("click", () => {
    const open = popover.hidden;
    popover.hidden = !open;
    chip.setAttribute("aria-expanded", String(open));
  });
  wrap.append(chip, popover);
  return wrap;
}

function colorControl(control, change) {
  const input = el("input", "sd-color-input", { type: "color", "aria-label": control.label, title: control.label });
  input.value = control.value;
  input.addEventListener("input", () => change(control.key, input.value));
  return input;
}

function rangeControl(control, change) {
  const wrap = el("div", "sd-context__section");
  const input = el("input", "sd-range", {
    type: "range",
    min: control.min,
    max: control.max,
    step: control.step ?? 1,
    value: control.value,
    "aria-label": control.label,
    title: control.label,
  });
  const output = el("span", "sd-range-value");
  const paint = () => {
    const percent = ((Number(input.value) - control.min) / (control.max - control.min)) * 100;
    input.style.setProperty("--sd-range-fill", `${percent}%`);
    output.textContent = `${input.value}${control.unit ?? ""}`;
  };
  paint();
  input.addEventListener("input", () => {
    paint();
    // Live update while dragging; the history coalesces the drag into one undo step.
    change(control.key, Number(input.value), { coalesceKey: control.key });
  });
  wrap.append(input, output);
  return wrap;
}

function numberControl(control, change) {
  const input = el("input", "sd-number", {
    type: "number",
    min: control.min,
    max: control.max,
    step: control.step ?? 1,
    value: control.value,
    "aria-label": control.label,
    title: control.label,
  });
  input.addEventListener("change", () => {
    const value = Math.min(control.max, Math.max(control.min, Number(input.value) || control.min));
    input.value = value;
    change(control.key, value);
  });
  return input;
}

function toggleControl(control, change) {
  const button = el("button", "sd-btn sd-btn--icon", {
    type: "button",
    "aria-pressed": String(!!control.value),
    "aria-label": control.label,
    title: control.label,
  });
  button.innerHTML = icon(control.icon ?? "check");
  // Toggles are discrete: they can show or hide other controls, so the panel is redrawn.
  button.addEventListener("click", () => change(control.key, !control.value, { refresh: true }));
  return button;
}

function segmentedControl(control, change) {
  const group = el("div", "sd-segmented", { role: "group", "aria-label": control.label });
  for (const option of control.options) {
    // Icon options get a square button; text options size to their label.
    const button = el("button", option.icon ? "sd-btn sd-btn--icon" : "sd-btn", {
      type: "button",
      "aria-pressed": String(option.value === control.value),
      "aria-label": option.label,
      title: option.label,
    });
    if (option.icon) {
      button.innerHTML = icon(option.icon);
    } else {
      button.textContent = option.label;
    }
    // A segmented choice is discrete (for example, shape presets change which controls exist).
    button.addEventListener("click", () => change(control.key, option.value, { refresh: true }));
    group.append(button);
  }
  return group;
}

function selectControl(control, change) {
  const select = el("select", "sd-select", { "aria-label": control.label, title: control.label });
  for (const option of control.options) {
    const node = el("option", "", { value: option.value });
    node.textContent = option.label;
    node.selected = option.value === control.value;
    select.append(node);
  }
  select.addEventListener("change", () => change(control.key, select.value));
  return select;
}

function actionControl(control, onAction, toolId) {
  const classes = ["sd-btn"];
  if (control.primary) classes.push("sd-btn--primary");
  if (control.destructive) classes.push("sd-btn--destructive");
  if (control.icon) classes.push("sd-btn--icon");
  const button = el("button", classes.join(" "), { type: "button", title: control.label, "aria-label": control.label });
  if (control.icon) {
    button.innerHTML = icon(control.icon);
  } else {
    button.textContent = control.label;
  }
  button.addEventListener("click", () => onAction(toolId, control.action));
  return button;
}

function buildControl(control, toolId, handlers) {
  const node = buildControlBody(control, toolId, handlers);
  if (!node || !control.caption) return node;
  const field = el("div", "sd-field");
  field.append(captionNode(control.caption), node);
  return field;
}

function captionNode(text) {
  const span = el("span", "sd-field__caption");
  span.textContent = text;
  return span;
}

function buildControlBody(control, toolId, { onOption, onAction }) {
  const change = (key, value, meta) => onOption(toolId, key, value, meta);
  switch (control.type) {
    case "text":
      return textControl(control.text);
    case "label":
      return labelControl(control.text);
    case "divider":
      return el("span", "sd-context__divider", { "aria-hidden": "true" });
    case "icon": {
      const span = el("span", "sd-context__icon", { "aria-hidden": "true" });
      span.innerHTML = icon(control.name);
      return span;
    }
    case "swatches":
      return swatchesControl(control, change);
    case "colorchip":
      return colorChipControl(control, change);
    case "color":
      return colorControl(control, change);
    case "range":
      return rangeControl(control, change);
    case "toggle":
      return toggleControl(control, change);
    case "number":
      return numberControl(control, change);
    case "segmented":
      return segmentedControl(control, change);
    case "select":
      return selectControl(control, change);
    case "action":
      return actionControl(control, onAction, toolId);
    default:
      return null;
  }
}

export function createContextToolbar(root, handlers) {
  function render(descriptor) {
    // The reference design shows only controls; the tool name is the row's accessible name.
    const row = el("div", "sd-context__section", { role: "group", "aria-label": descriptor.title || "Opções" });
    for (const control of descriptor.controls) {
      const node = buildControl(control, descriptor.toolId, handlers);
      if (node) row.append(node);
    }
    root.replaceChildren(row);
  }
  return { render };
}
