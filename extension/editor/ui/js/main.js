/**
 * Entry point of the editor UI. The native side calls window.screenshotDrawReceive({type:"init", ...})
 * once the page has loaded. The app starts after that message arrives.
 */
import { createBridge } from "./core/bridge.js";
import { createEditorApp } from "./app.js";

const bridge = createBridge();
let app = null;
let starting = false;

bridge.on("init", async (message) => {
  if (app || starting) return;
  starting = true;
  if (typeof message.imageDataUrl !== "string" || !message.imageDataUrl.startsWith("data:image/")) {
    document.getElementById("stage-status").textContent = "Não foi possível abrir esta imagem.";
    return;
  }
  try {
    app = createEditorApp({ bridge });
    await app.init({ dataUrl: message.imageDataUrl, mime: message.mime, fileName: message.fileName ?? "" });
  } catch (error) {
    console.error("[Screenshot Draw] Failed to start the editor:", error);
    app?.showError?.(`Erro ao iniciar o editor: ${error.message}`);
    document.getElementById("stage-status").textContent = `Erro ao iniciar o editor: ${error.message}`;
  }
});

// Handshake: the native side sends the capture only after this message.
// WebKit can run module scripts after the page's load event, so timing alone is not reliable.
bridge.post("ready");
