/**
 * Composition root: wires state, canvas, history, viewport, tools, toolbars and actions.
 * Logic lives in the modules; this file only connects them.
 */
import { createStore, createInitialState } from "./state/editor-state.js";
import { createFabricCanvas, loadBaseImage, setBase, getBase, annotationsOf } from "./core/canvas.js";
import { createHistory } from "./core/history.js";
import { createViewport } from "./core/viewport.js";
import { renderComposition } from "./core/export.js";
import { createToolController } from "./core/tool-controller.js";
import { selectTool } from "./tools/select.js";
import { penTool } from "./tools/pen.js";
import { textTool } from "./tools/text.js";
import { shapeTool } from "./tools/shapes.js";
import { cropTool } from "./tools/crop.js";
import { redactTool } from "./tools/redact.js";
import { createMainToolbar } from "./components/main-toolbar.js";
import { createContextToolbar } from "./components/context-toolbar.js";
import { createNotifier } from "./components/notifications.js";
import { createOcrPanel } from "./components/ocr-panel.js";
import { confirmDialog } from "./components/dialogs.js";
import { icon } from "./components/icons.js";

const TOOL_SHORTCUTS = Object.freeze({
  v: "select",
  p: "pen",
  t: "text",
  r: "shape",
  c: "crop",
  b: "redact",
});

const TOOLS = [selectTool, penTool, textTool, shapeTool, cropTool, redactTool];

export function createEditorApp({ bridge }) {
  const stage = document.getElementById("stage");
  const canvasElement = document.getElementById("editor-canvas");
  const store = createStore(createInitialState());
  const notifier = createNotifier(document.getElementById("toast"));
  const status = document.getElementById("stage-status");

  let canvas = null;
  let history = null;
  let viewport = null;
  let controller = null;
  let pendingCoalesceKey = null;
  let panning = null;
  let spaceHeld = false;
  let busy = null;

  const imageSize = () => {
    const base = canvas && getBase(canvas);
    return base ? { width: base.width, height: base.height } : { width: 0, height: 0 };
  };

  const context = {
    get canvas() {
      return canvas;
    },
    store,
    imageSize,
    options: (toolId) => store.get().tool.options[toolId],
    setOptions(toolId, options) {
      const state = store.get();
      store.update({ tool: { ...state.tool, options: { ...state.tool.options, [toolId]: options } } });
    },
    commit: () => history?.commit({ coalesceKey: pendingCoalesceKey }),
    requestTool: (id) => controller?.setActive(id),
    refreshPanel: () => renderPanel(),
    onDocumentResized() {
      store.update({ document: { ...store.get().document, width: imageSize().width, height: imageSize().height } });
      viewport?.fit();
    },
  };

  const contextbar = createContextToolbar(document.getElementById("context"), {
    onOption(toolId, key, value, meta) {
      pendingCoalesceKey = meta?.coalesceKey ?? null;
      try {
        controller?.setOption(toolId, key, value);
      } finally {
        pendingCoalesceKey = null;
      }
      // Discrete controls redraw the panel now. Continuous ones (sliders, number fields)
      // do not, because replacing them mid-drag would drop the pointer.
      if (meta?.refresh) renderPanel();
    },
    onAction(toolId, action) {
      controller?.action(toolId, action);
    },
  });

  const toolbar = createMainToolbar(document.getElementById("topbar"), {
    onAction: (action) => runAction(action),
  });

  const ocrPanel = createOcrPanel({
    onCopy: (text) => copyText(text),
  });

  function renderPanel() {
    if (!controller) return;
    contextbar.render(controller.describe());
  }

  function updateHistoryButtons() {
    const state = { canUndo: history.canUndo, canRedo: history.canRedo };
    store.update({ ui: { ...store.get().ui, canUndo: state.canUndo, canRedo: state.canRedo } });
    toolbar.setHistory(state);
  }

  function hasPendingPreview() {
    return cropTool.isActive() || redactTool.hasPendingRegion();
  }

  function setBusy(name, value) {
    busy = value ? name : null;
    toolbar.setDisabled("done", busy !== null);
    toolbar.setDisabled("ocr", busy !== null);
    toolbar.setDisabled("copy-image", busy !== null);
  }

  function selectedAnnotations() {
    return canvas.getActiveObjects().filter((obj) => obj.sdTool && !obj.sdOverlay && !obj.sdBase);
  }

  function deleteSelection() {
    if (hasPendingPreview()) return;
    const targets = selectedAnnotations();
    if (targets.length === 0) return;
    canvas.discardActiveObject();
    for (const target of targets) canvas.remove(target);
    canvas.requestRenderAll();
    history.commit();
    renderPanel();
  }

  async function clearAll() {
    if (hasPendingPreview()) return;
    if (annotationsOf(canvas).length === 0) {
      notifier.show("Não há anotações para remover.");
      return;
    }
    const choice = await confirmDialog({
      title: "Remover todas as anotações?",
      text: "A imagem original não muda. Você pode desfazer com Ctrl+Z.",
      confirmLabel: "Remover tudo",
      destructive: true,
    });
    if (choice !== "ok") return;
    canvas.discardActiveObject();
    for (const obj of annotationsOf(canvas)) canvas.remove(obj);
    canvas.requestRenderAll();
    history.commit();
    renderPanel();
  }

  function composition(format = "png") {
    const { width, height } = imageSize();
    return renderComposition(canvas, { width, height, format });
  }

  async function done() {
    if (busy || hasPendingPreview()) {
      if (hasPendingPreview()) notifier.show("Aplique ou cancele o recorte ou a ocultação antes de salvar.", { type: "error" });
      return;
    }
    setBusy("save", true);
    try {
      // Overwriting the original is confirmed here, in the page. The native side writes only after this answer.
      const { fileName } = store.get().document;
      const choice = await confirmDialog({
        title: "Sobrescrever a captura original?",
        text: `${fileName || "A captura"} será substituída pela versão anotada. Use “Salvar como…” para manter a original intacta.`,
        confirmLabel: "Sobrescrever",
        altLabel: "Salvar como…",
      });
      if (choice === "alt") {
        // saveAs() takes the busy flag itself, so release it here first.
        setBusy("save", false);
        await saveAs();
        return;
      }
      if (choice !== "ok") {
        notifier.show("Salvamento cancelado. Suas anotações continuam abertas.");
        return;
      }

      const payload = { dataUrl: composition("png"), confirmed: true };
      if (store.get().document.mime === "image/jpeg") {
        payload.jpegDataUrl = composition("jpeg");
      }
      const reply = await bridge.request("save", payload, "save");
      if (reply.ok) {
        notifier.show("Imagem salva.", { type: "success", timeout: 0 });
      } else if (reply.cancelled) {
        notifier.show("Salvamento cancelado. Suas anotações continuam abertas.");
      } else {
        notifier.show(reply.error || "Não foi possível salvar.", { type: "error", timeout: 0 });
      }
    } catch (error) {
      notifier.show(error.message, { type: "error", timeout: 0 });
    } finally {
      setBusy("save", false);
    }
  }

  async function saveAs() {
    if (busy || hasPendingPreview()) return;
    setBusy("save", true);
    try {
      const reply = await bridge.request("save-as", { dataUrl: composition("png") }, "save");
      if (reply.ok) notifier.show("Imagem salva.", { type: "success", timeout: 0 });
      else if (!reply.cancelled) notifier.show(reply.error || "Não foi possível salvar.", { type: "error", timeout: 0 });
    } catch (error) {
      notifier.show(error.message, { type: "error", timeout: 0 });
    } finally {
      setBusy("save", false);
    }
  }

  async function copyImage() {
    if (busy) return;
    const button = document.getElementById("btn-copy");
    setBusy("copy", true);
    try {
      const reply = await bridge.request("copy-image", { dataUrl: composition("png") }, "copy-image");
      if (reply.ok) {
        flashButton(button, "Copiado", true);
      } else {
        notifier.show(`Não foi possível copiar: ${reply.error}`, { type: "error" });
      }
    } catch (error) {
      notifier.show(error.message, { type: "error" });
    } finally {
      setBusy("copy", false);
    }
  }

  async function copyText(text) {
    try {
      const reply = await bridge.request("copy-text", { text }, "copy-text");
      if (reply.ok) notifier.show("Texto copiado.", { type: "success" });
      else notifier.show(reply.error || "Não foi possível copiar o texto.", { type: "error" });
    } catch (error) {
      notifier.show(error.message, { type: "error" });
    }
  }

  async function extractText() {
    if (busy) return;
    const button = document.getElementById("btn-ocr");
    setBusy("ocr", true);
    toolbar.setLabel("ocr", "Lendo…");
    try {
      const reply = await bridge.request("ocr", { dataUrl: composition("png") }, "ocr", 120_000);
      if (reply.ok) {
        ocrPanel.show(reply.text, reply.language);
        notifier.show("Texto reconhecido.", { type: "success" });
      } else {
        notifier.show(reply.error || "Falha no OCR.", { type: "error", timeout: 6000 });
      }
    } catch (error) {
      notifier.show(error.message, { type: "error", timeout: 6000 });
    } finally {
      toolbar.setLabel("ocr", "Reconhecer texto (OCR)");
      setBusy("ocr", false);
      button?.blur();
    }
  }

  /** Briefly shows a check mark; the text goes to the tooltip, since the button is icon-only. */
  function flashButton(button, text, success) {
    if (!button) return;
    const original = button.innerHTML;
    const originalTitle = button.title;
    button.innerHTML = icon("check");
    button.title = text;
    button.classList.toggle("sd-btn--success", success);
    setTimeout(() => {
      button.innerHTML = original;
      button.title = originalTitle;
      button.classList.remove("sd-btn--success");
    }, 1600);
  }

  function runAction(action) {
    if (action.startsWith("tool:")) return controller.setActive(action.slice(5));
    switch (action) {
      case "undo":
        return history.undo() && renderPanel();
      case "redo":
        return history.redo() && renderPanel();
      case "zoom-in":
        return viewport.zoomBy(1.2);
      case "zoom-out":
        return viewport.zoomBy(1 / 1.2);
      case "zoom-fit":
        return viewport.fit();
      case "zoom-reset":
        return viewport.resetTo100();
      case "ocr":
        return extractText();
      case "copy-image":
        return copyImage();
      case "save-as":
        return saveAs();
      case "clear-all":
        return clearAll();
      case "done":
        return done();
      default:
        return undefined;
    }
  }

  function isTypingInPage(event) {
    const tag = event.target?.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  function onKeyDown(event) {
    if (document.getElementById("confirm-dialog").open) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const active = canvas?.getActiveObject();
    const editing = Boolean(active?.isEditing);

    if (event.code === "Space" && !editing && !isTypingInPage(event)) {
      if (!event.repeat) spaceHeld = true;
      event.preventDefault();
      return;
    }
    if (editing) {
      if (mod && key === "s") {
        event.preventDefault();
        done();
      }
      return; // Text editing keeps its own keys (including Escape, handled by Fabric).
    }
    if (isTypingInPage(event)) return;

    if (mod && key === "s") {
      event.preventDefault();
      if (event.shiftKey) saveAs();
      else done();
      return;
    }
    if (mod && key === "z" && !event.shiftKey) {
      event.preventDefault();
      runAction("undo");
      return;
    }
    if (mod && (key === "y" || (key === "z" && event.shiftKey))) {
      event.preventDefault();
      runAction("redo");
      return;
    }
    if (mod && event.shiftKey && key === "c") {
      event.preventDefault();
      copyImage();
      return;
    }
    if (mod && (key === "=" || key === "+")) {
      event.preventDefault();
      runAction("zoom-in");
      return;
    }
    if (mod && key === "-") {
      event.preventDefault();
      runAction("zoom-out");
      return;
    }
    if (mod && key === "0") {
      event.preventDefault();
      runAction("zoom-fit");
      return;
    }
    if (mod && key === "1") {
      event.preventDefault();
      runAction("zoom-reset");
      return;
    }
    if (mod) return;

    if (controller.handleKey(event)) {
      event.preventDefault();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !hasPendingPreview()) {
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (event.key === "Escape") {
      if (controller.activeId !== "select") controller.setActive("select");
      else canvas.discardActiveObject();
      canvas.requestRenderAll();
      renderPanel();
      return;
    }
    if (TOOL_SHORTCUTS[key] && !event.altKey) {
      controller.setActive(TOOL_SHORTCUTS[key]);
    }
  }

  function onKeyUp(event) {
    if (event.code === "Space") spaceHeld = false;
  }

  function attachCanvasEvents() {
    canvas.on("mouse:down", (event) => {
      const isPanGesture = event.e.button === 1 || spaceHeld || event.e.altKey;
      if (isPanGesture) {
        panning = { x: event.e.clientX, y: event.e.clientY, savedSelection: canvas.selection };
        canvas.selection = false;
        canvas.skipTargetFind = true;
        canvas.defaultCursor = "grabbing";
        return;
      }
      controller.dispatch("onMouseDown", event);
    });

    canvas.on("mouse:move", (event) => {
      if (panning) {
        viewport.panBy(event.e.clientX - panning.x, event.e.clientY - panning.y);
        panning.x = event.e.clientX;
        panning.y = event.e.clientY;
        return;
      }
      controller.dispatch("onMouseMove", event);
    });

    canvas.on("mouse:up", (event) => {
      if (panning) {
        canvas.selection = panning.savedSelection;
        canvas.skipTargetFind = false;
        canvas.defaultCursor = spaceHeld ? "grab" : canvas.defaultCursor;
        panning = null;
        return;
      }
      controller.dispatch("onMouseUp", event);
    });

    canvas.on("mouse:wheel", (event) => {
      const e = event.e;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey) {
        viewport.zoomBy(Math.exp(-e.deltaY * 0.0015), { x: e.offsetX, y: e.offsetY });
      } else {
        viewport.panBy(-e.deltaX, -e.deltaY);
      }
    });

    canvas.on("path:created", (event) => controller.dispatch("onPathCreated", event.path));
    canvas.on("text:editing:exited", (event) => controller.dispatch("onEditingExited", event.target));
    canvas.on("object:moving", (event) => controller.dispatch("onObjectMoving", event.target));
    canvas.on("object:scaling", (event) => controller.dispatch("onObjectScaling", event.target));
    canvas.on("object:modified", (event) => {
      if (cropTool.isActive()) return;
      if (event.target?.sdOverlay) return;
      history.commit();
    });
    for (const type of ["selection:created", "selection:updated", "selection:cleared"]) {
      canvas.on(type, () => renderPanel());
    }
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

  return {
    async init({ dataUrl, mime, fileName }) {
      configureFabricDefaults();
      canvas = createFabricCanvas(canvasElement, Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight));
      const base = await loadBaseImage(dataUrl);
      setBase(canvas, base);
      store.update({ document: { loaded: true, width: base.width, height: base.height, fileName, mime, path: fileName } });

      history = createHistory({
        canvas,
        onChange: updateHistoryButtons,
        onRestored: () => {
          const { width, height } = imageSize();
          const doc = store.get().document;
          renderPanel();
          if (doc.width !== width || doc.height !== height) context.onDocumentResized();
        },
      });
      viewport = createViewport({
        canvas,
        stage,
        getImageSize: imageSize,
        onChange: (zoom) => toolbar.setZoom(zoom),
      });
      controller = createToolController({
        canvas,
        store,
        tools: TOOLS,
        context,
        render: renderPanel,
      });

      attachCanvasEvents();
      history.reset();
      viewport.fit();
      new ResizeObserver(() => viewport.syncSize()).observe(stage);
      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("keyup", onKeyUp);

      if (new URLSearchParams(window.location.search).has("sd-test")) {
        // Test hook for automated UI checks. Only active when the URL asks for it.
        window.__screenshotDraw = { canvas, history, store, viewport, controller, tools: { crop: cropTool, redact: redactTool } };
      }

      status.hidden = true;
      controller.setActive("select");
      toolbar.setActiveTool("select");
      renderPanel();
      store.subscribe((state) => toolbar.setActiveTool(state.tool.active));
      canvasElement.focus({ preventScroll: true });
    },

    showError(message) {
      status.textContent = message;
      status.hidden = false;
    },
  };
}
