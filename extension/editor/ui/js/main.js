/**
 * Entry point of the editor page. The native side sends { type: "init" } with the capture
 * after this page reports "ready".
 */
import { createBridge } from "./bridge.js";
import { createEditor } from "./editor.js";
import { createToolbar } from "./toolbar.js";
import { createToast } from "./toast.js";

const statusEl = document.getElementById("status");
const showToast = createToast(document.getElementById("toast"));
const bridge = createBridge();

let editor = null;
// The toolbar reports actions to the editor, which exists only after the capture arrives.
const toolbar = createToolbar(document.getElementById("toolbar"), {
  onAction: (action, value) => editor?.handleAction(action, value),
});

bridge.on("init", async (message) => {
  if (editor) return;
  if (typeof message.imageDataUrl !== "string" || !message.imageDataUrl.startsWith("data:image/")) {
    statusEl.textContent = "Não foi possível abrir esta imagem.";
    return;
  }
  try {
    editor = createEditor({
      bridge,
      canvasEl: document.getElementById("canvas"),
      stageEl: document.getElementById("stage"),
      statusEl,
      toolbar,
      showToast,
    });
    await editor.open(message.imageDataUrl);
  } catch (error) {
    console.error("[Screenshot Draw] Failed to start the editor:", error);
    editor = null;
    statusEl.textContent = `Erro ao iniciar o editor: ${error.message}`;
  }
});

bridge.post("ready");
