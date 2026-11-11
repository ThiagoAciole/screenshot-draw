import GLib from "gi://GLib";
import { decodeDataUrl } from "./image-format.js";
import { recognizeText, OcrError } from "./ocr.js";
import { writeBytes } from "./fs.js";

/** Every action the webview may request. Anything else is rejected. */
export const ACTIONS = Object.freeze(["ready", "save", "save-as", "copy-image", "copy-text", "ocr", "close"]);
const MAX_MESSAGE_CHARS = 90_000_000;
const MAX_TEXT_CHARS = 200_000;

/** Parses and validates a raw message from the webview. Throws on malformed input. */
export function parseBridgeMessage(raw) {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_CHARS) {
    throw new Error("Mensagem inválida do editor.");
  }
  let message;
  try {
    message = JSON.parse(raw);
  } catch (_e) {
    throw new Error("JSON inválido recebido do editor.");
  }
  if (!message || typeof message !== "object" || !ACTIONS.includes(message.action)) {
    throw new Error(`Ação desconhecida: ${String(message?.action)}`);
  }
  const data = message.data && typeof message.data === "object" ? message.data : {};
  return { action: message.action, data };
}

function baseNameWithoutExtension(path) {
  const name = GLib.path_get_basename(path);
  return name.replace(/\.(png|jpe?g)$/i, "");
}

/**
 * Shared bridge logic for GTK4 and GTK3. The platform `host` supplies the
 * toolkit-specific pieces (dialogs, clipboard, closing, JS evaluation).
 */
export function createBridge({ imagePath, host, onReady = () => {} }) {
  const reply = (payload) => host.send(payload);

  async function writeAndFinish(path, bytes) {
    try {
      await writeBytes(path, bytes);
    } catch (e) {
      const message = `Não foi possível salvar o arquivo: ${e.message}`;
      await host.showError("Erro ao salvar", message);
      reply({ type: "save", ok: false, error: message });
      return;
    }
    host.reportSaved(path);
    reply({ type: "save", ok: true, path });
    host.close();
  }

  async function save(data) {
    let bytes;
    try {
      bytes = decodeDataUrl(data.dataUrl);
    } catch (e) {
      reply({ type: "save", ok: false, error: e.message });
      return;
    }

    // Overwriting the original needs the page's confirmation (the "Sobrescrever" choice).
    // The write starts right away, with no await before it: the page is the only place that asks.
    if (data.confirmed !== true) {
      reply({ type: "save", ok: false, error: "Confirme antes de sobrescrever a captura original." });
      return;
    }

    // Keep the original format: a JPEG capture is written back as JPEG when the webview sent one.
    const originalBytes = data.jpegDataUrl ? safeDecode(data.jpegDataUrl) : bytes;
    await writeAndFinish(imagePath, originalBytes ?? bytes);
  }

  async function saveAs(data) {
    let bytes;
    try {
      bytes = decodeDataUrl(data.dataUrl);
    } catch (e) {
      reply({ type: "save", ok: false, error: e.message });
      return;
    }
    const suggested = `${baseNameWithoutExtension(imagePath)}-anotada.png`;
    let path = await host.chooseSavePath(suggested);
    if (!path) {
      reply({ type: "save", ok: false, cancelled: true });
      return;
    }
    if (!/\.png$/i.test(path)) path = `${path}.png`;
    await writeAndFinish(path, bytes);
  }

  function safeDecode(dataUrl) {
    try {
      return decodeDataUrl(dataUrl);
    } catch (_e) {
      return null;
    }
  }

  async function copyImage(data) {
    try {
      host.setClipboardTexture(decodeDataUrl(data.dataUrl));
      reply({ type: "copy-image", ok: true });
    } catch (e) {
      console.error(`[Screenshot Draw] Clipboard image error: ${e.message}`);
      reply({ type: "copy-image", ok: false, error: e.message });
    }
  }

  function copyText(data) {
    if (typeof data.text !== "string" || data.text.length > MAX_TEXT_CHARS) {
      reply({ type: "copy-text", ok: false, error: "Texto inválido para copiar." });
      return;
    }
    host.setClipboardText(data.text);
    reply({ type: "copy-text", ok: true });
  }

  async function ocr(data) {
    try {
      const result = await recognizeText(decodeDataUrl(data.dataUrl));
      reply({ type: "ocr", ok: true, text: result.text, language: result.language });
    } catch (e) {
      const code = e instanceof OcrError ? e.code : "failed";
      const message = e instanceof OcrError ? e.message : `Falha no OCR: ${e.message}`;
      console.error(`[Screenshot Draw] OCR ${code}: ${message}`);
      reply({ type: "ocr", ok: false, code, error: message });
    }
  }

  return {
    async handle(raw) {
      let message;
      try {
        message = parseBridgeMessage(raw);
      } catch (e) {
        console.error(`[Screenshot Draw] Rejected message: ${e.message}`);
        return;
      }

      switch (message.action) {
        case "save":
          return save(message.data);
        case "save-as":
          return saveAs(message.data);
        case "copy-image":
          return copyImage(message.data);
        case "copy-text":
          return copyText(message.data);
        case "ocr":
          return ocr(message.data);
        case "ready":
          return onReady();
        case "close":
          return host.close();
        default:
          return undefined;
      }
    },
  };
}
