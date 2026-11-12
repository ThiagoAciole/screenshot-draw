/**
 * The editor. One Fabric canvas holds the base image (object without selection, tagged sdBase)
 * and the annotations (objects tagged sdTool). Annotations are stored in image pixels:
 * zoom and pan change only the viewport, so exports always use the native resolution.
 */
import { createHistory } from "./history.js";
import { cropSource, redactSource, sizeOf } from "./image-ops.js";
import { DEFAULT_OPTIONS, textSizeFor } from "./options.js";

const TOOL_KEYS = Object.freeze({ v: "select", p: "pen", a: "arrow", r: "rect", t: "text", h: "hide", c: "crop" });
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
// Space around the image, so the floating toolbar never covers it at fit.
const PAD = Object.freeze({ top: 80, right: 24, bottom: 24, left: 24 });
const FONT = '"Adwaita Sans", "Cantarell", "Ubuntu", system-ui, sans-serif';
const SAVE_TIMEOUT_MS = 10 * 60_000; // The save dialog waits for the user.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Rectangle from two corners, in any drag direction. */
function normalize(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

function toPixelRect(rect, size) {
  const x0 = clamp(Math.round(rect.x), 0, size.width);
  const y0 = clamp(Math.round(rect.y), 0, size.height);
  const x1 = clamp(Math.round(rect.x + rect.width), 0, size.width);
  const y1 = clamp(Math.round(rect.y + rect.height), 0, size.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function makeRect(a, b, color, width) {
  const r = normalize(a, b);
  return new fabric.Rect({
    left: r.x,
    top: r.y,
    width: r.width,
    height: r.height,
    fill: null,
    stroke: color,
    strokeWidth: width,
    strokeUniform: true,
    sdTool: "rect",
  });
}

/** One path: the shaft plus a two-stroke head, so it moves and scales as a single object. */
function makeArrow(a, b, color, width) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const head = Math.max(16, width * 3.5);
  const spread = Math.PI / 6;
  const left = { x: b.x - head * Math.cos(angle - spread), y: b.y - head * Math.sin(angle - spread) };
  const right = { x: b.x - head * Math.cos(angle + spread), y: b.y - head * Math.sin(angle + spread) };
  const d = `M ${a.x} ${a.y} L ${b.x} ${b.y} M ${left.x} ${left.y} L ${b.x} ${b.y} L ${right.x} ${right.y}`;
  return new fabric.Path(d, {
    fill: null,
    stroke: color,
    strokeWidth: width,
    strokeUniform: true,
    strokeLineCap: "round",
    strokeLineJoin: "round",
    sdTool: "arrow",
  });
}

function configureFabricDefaults() {
  fabric.Object.prototype.set({
    borderColor: "#3584e4",
    cornerColor: "#ffffff",
    cornerStrokeColor: "#3584e4",
    cornerStyle: "circle",
    cornerSize: 10,
    transparentCorners: false,
    borderScaleFactor: 1.5,
    padding: 2,
  });
}

export function createEditor({ bridge, canvasEl, stageEl, statusEl, toolbar, showToast }) {
  let canvas = null;
  let history = null;
  let size = { width: 0, height: 0 };
  let source = null; // Base image element: HTMLImageElement, or a canvas after an edit.
  let base = null; // Fabric object showing `source`.
  let tool = "select";
  let options = { ...DEFAULT_OPTIONS };
  let view = { zoom: 1, panX: 0, panY: 0 };
  let drag = null; // { start, draft } while a shape or hide region is being dragged.
  let panning = null; // Last pointer position while panning.
  let cropRect = null;
  let spaceHeld = false;
  let saving = false;

  const annotations = () => canvas.getObjects().filter((obj) => obj.sdTool);

  // ---- Document state (base image + annotations), used by history ----

  function capture() {
    const objects = annotations().map((obj) => obj.toObject(["sdTool"]));
    return { source, objects, signature: JSON.stringify(objects) };
  }

  function enliven(objects) {
    return new Promise((resolve) => {
      fabric.util.enlivenObjects(objects, (created) => resolve(created), "");
    });
  }

  async function restore(snapshot) {
    setSource(snapshot.source);
    for (const obj of annotations()) canvas.remove(obj);
    for (const obj of await enliven(snapshot.objects)) canvas.add(obj);
    applyInteractivity();
    canvas.requestRenderAll();
    refreshOptions();
  }

  function setSource(next) {
    const previous = base;
    source = next;
    size = sizeOf(next);
    base = new fabric.Image(next, {
      left: 0,
      top: 0,
      selectable: false,
      evented: false,
      hasControls: false,
      objectCaching: false,
      sdBase: true,
    });
    canvas.add(base);
    canvas.sendToBack(base);
    if (previous) canvas.remove(previous);
  }

  // ---- View: zoom and pan only change the viewport transform ----

  function applyView() {
    canvas.setViewportTransform([view.zoom, 0, 0, view.zoom, view.panX, view.panY]);
    toolbar.setZoom(Math.round(view.zoom * 100));
    canvas.requestRenderAll();
  }

  function fit() {
    const availW = canvas.getWidth() - PAD.left - PAD.right;
    const availH = canvas.getHeight() - PAD.top - PAD.bottom;
    const zoom = clamp(Math.min(availW / size.width, availH / size.height, 1), MIN_ZOOM, MAX_ZOOM);
    view = {
      zoom,
      panX: PAD.left + (availW - size.width * zoom) / 2,
      panY: PAD.top + (availH - size.height * zoom) / 2,
    };
    applyView();
  }

  function zoomAt(factor, point) {
    const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const ratio = zoom / view.zoom;
    view = {
      zoom,
      panX: point.x - (point.x - view.panX) * ratio,
      panY: point.y - (point.y - view.panY) * ratio,
    };
    applyView();
  }

  function zoomCenter(factor) {
    zoomAt(factor, { x: canvas.getWidth() / 2, y: canvas.getHeight() / 2 });
  }

  function zoomTo100() {
    zoomAt(1 / view.zoom, { x: canvas.getWidth() / 2, y: canvas.getHeight() / 2 });
  }

  // ---- Tools ----

  function optionKindFor(id) {
    if (id === "pen" || id === "arrow" || id === "rect" || id === "text") return "draw";
    if (id === "hide") return "hide";
    if (id === "crop") return "crop";
    if (id === "select" && canvas.getActiveObjects().some((obj) => obj.sdTool)) return "draw";
    return null;
  }

  function refreshOptions() {
    toolbar.setOptions(optionKindFor(tool), options);
  }

  function applyInteractivity() {
    const interactive = tool === "select";
    for (const obj of annotations()) obj.set({ selectable: interactive, evented: interactive });
    canvas.selection = interactive;
  }

  function prepareBrush() {
    const brush = new fabric.PencilBrush(canvas);
    brush.color = options.color;
    brush.width = options.size;
    canvas.freeDrawingBrush = brush;
  }

  function setTool(id) {
    if (cropRect && id !== "crop") cancelCrop();
    canvas.discardActiveObject();
    tool = id;
    canvas.isDrawingMode = id === "pen";
    if (id === "pen") prepareBrush();
    applyInteractivity();
    canvas.defaultCursor = id === "text" ? "text" : id === "select" ? "default" : "crosshair";
    canvas.hoverCursor = canvas.defaultCursor;
    if (id === "crop") startCrop();
    toolbar.setTool(id);
    refreshOptions();
    canvas.requestRenderAll();
  }

  function beginDrag(point) {
    drag = { start: point, draft: null };
    canvas.selection = false;
    if (tool === "arrow") drag.draft = makeArrow(point, point, options.color, options.size);
    if (tool === "rect") drag.draft = makeRect(point, point, options.color, options.size);
    if (tool === "hide") {
      drag.draft = new fabric.Rect({
        left: point.x,
        top: point.y,
        width: 0,
        height: 0,
        fill: "rgba(255,255,255,0.12)",
        stroke: "#ffffff",
        strokeWidth: 2,
        strokeUniform: true,
        strokeDashArray: [6, 4],
        selectable: false,
        evented: false,
        sdOverlay: true,
      });
    }
    if (drag.draft) canvas.add(drag.draft);
  }

  function updateDrag(point) {
    const { start, draft } = drag;
    if (!draft) return;
    if (tool === "arrow") {
      canvas.remove(draft);
      drag.draft = makeArrow(start, point, options.color, options.size);
      canvas.add(drag.draft);
    } else {
      draft.set(normalize(start, point));
      draft.setCoords();
    }
    canvas.requestRenderAll();
  }

  function endDrag(point) {
    const { start, draft } = drag;
    drag = null;
    canvas.selection = tool === "select";
    if (draft) canvas.remove(draft);
    if (!draft) return;

    const moved = Math.hypot(point.x - start.x, point.y - start.y);
    if (tool === "hide") {
      const rect = toPixelRect(normalize(start, point), size);
      if (rect.width >= 3 && rect.height >= 3) hideRegion(rect);
      return;
    }
    if (moved < 4) return; // A click without a drag draws nothing.

    const obj = tool === "arrow"
      ? makeArrow(start, point, options.color, options.size)
      : makeRect(start, point, options.color, options.size);
    canvas.add(obj);
    history.commit();
  }

  function placeText(point) {
    const text = new fabric.IText("", {
      left: point.x,
      top: point.y,
      fontFamily: FONT,
      fontWeight: "bold",
      fontSize: textSizeFor(options.size),
      fill: options.color,
      sdTool: "text",
    });
    canvas.add(text);
    canvas.setActiveObject(text);
    text.enterEditing();
  }

  function hideRegion(rect) {
    setSource(redactSource(source, rect, options.hideMode));
    history.commit();
  }

  // ---- Crop: a movable rectangle, applied to the pixels on confirm ----

  function startCrop() {
    cropRect = new fabric.Rect({
      left: 0,
      top: 0,
      width: size.width,
      height: size.height,
      fill: null,
      stroke: "#ffffff",
      strokeWidth: 2,
      strokeUniform: true,
      strokeDashArray: [8, 6],
      lockRotation: true, // The crop must stay axis-aligned, so its size is width × scale.
      sdOverlay: true,
    });
    canvas.add(cropRect);
    canvas.setActiveObject(cropRect);
    canvas.requestRenderAll();
  }

  function cancelCrop() {
    if (!cropRect) return;
    canvas.remove(cropRect);
    cropRect = null;
    canvas.requestRenderAll();
  }

  function applyCrop() {
    if (!cropRect) return;
    // The geometry, not the bounding box: the bounding box would add half the frame stroke on each side.
    const rect = toPixelRect(
      {
        x: cropRect.left,
        y: cropRect.top,
        width: cropRect.width * cropRect.scaleX,
        height: cropRect.height * cropRect.scaleY,
      },
      size,
    );
    if (rect.width < 8 || rect.height < 8) {
      showToast("O recorte é pequeno demais.", { type: "error" });
      return;
    }
    canvas.remove(cropRect);
    cropRect = null;
    for (const obj of annotations()) {
      obj.set({ left: obj.left - rect.x, top: obj.top - rect.y });
      obj.setCoords();
    }
    setSource(cropSource(source, rect));
    setTool("select");
    history.commit();
    fit();
  }

  // ---- Editing actions ----

  function deleteSelection() {
    const targets = canvas.getActiveObjects().filter((obj) => obj.sdTool);
    if (targets.length === 0) return;
    canvas.discardActiveObject();
    for (const obj of targets) canvas.remove(obj);
    canvas.requestRenderAll();
    history.commit();
    refreshOptions();
  }

  /** Colour and size changes apply to the selected annotations, and become the default for new ones. */
  function applyStyleToSelection() {
    const targets = canvas.getActiveObjects().filter((obj) => obj.sdTool);
    if (targets.length === 0) return;
    for (const obj of targets) {
      if (obj.sdTool === "text") {
        obj.set({ fill: options.color, fontSize: textSizeFor(options.size) });
      } else {
        obj.set({ stroke: options.color, strokeWidth: options.size });
      }
      obj.setCoords();
    }
    canvas.requestRenderAll();
    history.commit();
  }

  function setStyle(patch) {
    options = { ...options, ...patch };
    if (tool === "pen") prepareBrush();
    applyStyleToSelection();
    refreshOptions();
  }

  function undo() {
    if (cropRect) return showToast("Aplique ou cancele o recorte primeiro.", { type: "error" });
    return history.undo();
  }

  function redo() {
    if (cropRect) return showToast("Aplique ou cancele o recorte primeiro.", { type: "error" });
    return history.redo();
  }

  /** The composition at native resolution. Zoom and selection handles are not part of the output. */
  function exportDataUrl() {
    canvas.discardActiveObject();
    const saved = { vpt: canvas.viewportTransform.slice(), width: canvas.getWidth(), height: canvas.getHeight() };
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    canvas.setDimensions({ width: size.width, height: size.height });
    try {
      return canvas.toDataURL({ format: "png" });
    } finally {
      canvas.setDimensions({ width: saved.width, height: saved.height });
      canvas.setViewportTransform(saved.vpt);
      canvas.requestRenderAll();
    }
  }

  function canExport() {
    if (cropRect) {
      showToast("Aplique ou cancele o recorte antes de salvar ou copiar.", { type: "error" });
      return false;
    }
    return !saving;
  }

  async function copy() {
    if (!canExport()) return;
    const reply = await bridge.request("copy-image", { dataUrl: exportDataUrl() }, "copied").catch((e) => ({ ok: false, error: e.message }));
    if (reply.ok) showToast("Imagem copiada. Cole onde quiser com Ctrl+V.", { type: "success" });
    else showToast(`Não foi possível copiar: ${reply.error}`, { type: "error", timeout: 0 });
  }

  async function save() {
    if (!canExport()) return;
    saving = true;
    try {
      const reply = await bridge.request("save", { dataUrl: exportDataUrl() }, "saved", SAVE_TIMEOUT_MS);
      if (reply.ok) showToast("Imagem salva.", { type: "success" });
      else if (!reply.cancelled) showToast(reply.error || "Não foi possível salvar.", { type: "error", timeout: 0 });
    } catch (error) {
      showToast(error.message, { type: "error", timeout: 0 });
    } finally {
      saving = false;
    }
  }

  function handleAction(action, value) {
    switch (action) {
      case "tool":
        return setTool(value);
      case "color":
        return setStyle({ color: value });
      case "size":
        return setStyle({ size: value });
      case "hide-mode":
        options = { ...options, hideMode: value };
        return refreshOptions();
      case "crop-apply":
        return applyCrop();
      case "crop-cancel":
        return setTool("select");
      case "undo":
        return undo();
      case "redo":
        return redo();
      case "zoom-in":
        return zoomCenter(1.25);
      case "zoom-out":
        return zoomCenter(1 / 1.25);
      case "zoom-100":
        return zoomTo100();
      case "copy":
        return copy();
      case "save":
        return save();
      default:
        return undefined;
    }
  }

  // ---- Input ----

  function onKeyDown(event) {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const editingText = Boolean(canvas.getActiveObject()?.isEditing);

    if (editingText) {
      // Text editing keeps its keys. Only the save shortcut goes through.
      if (mod && key === "s") {
        event.preventDefault();
        save();
      }
      return;
    }
    if (event.code === "Space") {
      spaceHeld = true;
      event.preventDefault();
      return;
    }
    if (mod) {
      const shortcuts = {
        z: () => (event.shiftKey ? redo() : undo()),
        y: () => redo(),
        s: () => save(),
        "=": () => zoomCenter(1.25),
        "+": () => zoomCenter(1.25),
        "-": () => zoomCenter(1 / 1.25),
        0: () => fit(),
        1: () => zoomTo100(),
      };
      if (key === "c" && event.shiftKey) copy();
      else if (shortcuts[key]) shortcuts[key]();
      else return;
      event.preventDefault();
      return;
    }
    if (key === "delete" || key === "backspace") {
      if (cropRect) return;
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (key === "escape") {
      if (cropRect) cancelCrop();
      else if (tool !== "select") setTool("select");
      else canvas.discardActiveObject();
      canvas.requestRenderAll();
      refreshOptions();
      return;
    }
    if (key === "enter" && cropRect) {
      event.preventDefault();
      applyCrop();
      return;
    }
    if (TOOL_KEYS[key] && !event.altKey) setTool(TOOL_KEYS[key]);
  }

  function onKeyUp(event) {
    if (event.code === "Space") spaceHeld = false;
  }

  function attachCanvasEvents() {
    canvas.on("mouse:down", (event) => {
      if (spaceHeld || event.e.button === 1) {
        panning = { x: event.e.clientX, y: event.e.clientY };
        canvas.selection = false;
        canvas.defaultCursor = "grabbing";
        return;
      }
      if (tool === "arrow" || tool === "rect" || tool === "hide") beginDrag(canvas.getPointer(event.e));
      else if (tool === "text" && !event.target) placeText(canvas.getPointer(event.e));
    });

    canvas.on("mouse:move", (event) => {
      if (panning) {
        view.panX += event.e.clientX - panning.x;
        view.panY += event.e.clientY - panning.y;
        panning = { x: event.e.clientX, y: event.e.clientY };
        applyView();
        return;
      }
      if (drag) updateDrag(canvas.getPointer(event.e));
    });

    canvas.on("mouse:up", (event) => {
      if (panning) {
        panning = null;
        canvas.selection = tool === "select";
        canvas.defaultCursor = tool === "select" ? "default" : canvas.defaultCursor;
        return;
      }
      if (drag) endDrag(canvas.getPointer(event.e));
    });

    canvas.on("mouse:wheel", (event) => {
      const e = event.e;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey) zoomAt(Math.exp(-e.deltaY * 0.0015), { x: e.offsetX, y: e.offsetY });
      else {
        view.panX -= e.deltaX;
        view.panY -= e.deltaY;
        applyView();
      }
    });

    canvas.on("path:created", (event) => {
      event.path.set({ sdTool: "pen" });
      history.commit();
    });
    canvas.on("text:editing:exited", (event) => {
      const text = event.target;
      if (text?.sdTool === "text" && text.text.trim() === "") canvas.remove(text);
      history.commit();
    });
    canvas.on("object:modified", (event) => {
      if (!event.target?.sdOverlay) history.commit();
    });
    for (const type of ["selection:created", "selection:updated", "selection:cleared"]) {
      canvas.on(type, refreshOptions);
    }
  }

  return {
    async open(dataUrl) {
      configureFabricDefaults();
      const image = new Image();
      image.src = dataUrl;
      await image.decode();

      canvas = new fabric.Canvas(canvasEl, {
        width: Math.max(1, stageEl.clientWidth),
        height: Math.max(1, stageEl.clientHeight),
        preserveObjectStacking: true,
        stopContextMenu: true,
        fireRightClick: false,
      });
      setSource(image);
      history = createHistory({ capture, restore, onChange: (state) => toolbar.setHistory(state) });
      history.start();
      attachCanvasEvents();
      fit();

      new ResizeObserver(() => {
        if (!canvas) return;
        canvas.setDimensions({ width: Math.max(1, stageEl.clientWidth), height: Math.max(1, stageEl.clientHeight) });
        applyView();
      }).observe(stageEl);

      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("keyup", onKeyUp);
      if (new URLSearchParams(window.location.search).has("sd-test")) {
        // Test hook for the automated UI checks. It exists only when the page URL asks for it.
        window.__sdTest = { canvas: () => canvas, handleAction, exportDataUrl };
      }
      statusEl.hidden = true;
      setTool("select");
      canvasEl.focus({ preventScroll: true });
    },

    handleAction,
  };
}
