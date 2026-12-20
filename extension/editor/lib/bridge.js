import GLib from "gi://GLib";
import { decodeDataUrl } from "./image-format.js";
import { writeBytes } from "./fs.js";

/** Every action the webview may request. Anything else is rejected. */
export const ACTIONS = Object.freeze(["ready", "save", "copy-image", "close"]);
const MAX_MESSAGE_CHARS = 90_000_000;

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

/** Default file name for a saved copy: "Screenshot.png" becomes "Screenshot-anotada.png". */
export function suggestedName(imagePath) {
  const base = GLib.path_get_basename(imagePath).replace(/\.(png|jpe?g)$/i, "");
  return `${base}-anotada.png`;
}

/**
 * Bridge logic. The original capture is never overwritten: saving always goes through
 * a file dialog (GTK asks before replacing an existing file).
 */
export function createBridge({ imagePath, host, onReady = () => {} }) {
  const reply = (payload) => host.send(payload);

  async function save(data) {
    let bytes;
    try {
      bytes = decodeDataUrl(data.dataUrl);
    } catch (e) {
      reply({ type: "saved", ok: false, error: e.message });
      return;
    }

    let path = await host.chooseSavePath({
      folder: GLib.path_get_dirname(imagePath),
      name: suggestedName(imagePath),
    });
    if (!path) {
      reply({ type: "saved", ok: false, cancelled: true });
      return;
    }
    if (!/\.png$/i.test(path)) path = `${path}.png`;

    try {
      await writeBytes(path, bytes);
    } catch (e) {
      reply({ type: "saved", ok: false, error: `Não foi possível salvar: ${e.message}` });
      return;
    }
    host.reportSaved(path);
    reply({ type: "saved", ok: true, path });
    // The work is done: close the editor window (and with it the process).
    host.close();
  }

  function copyImage(data) {
    try {
      host.setClipboardTexture(decodeDataUrl(data.dataUrl));
      reply({ type: "copied", ok: true });
    } catch (e) {
      console.error(`[Screenshot Draw] Clipboard image error: ${e.message}`);
      reply({ type: "copied", ok: false, error: e.message });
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
        case "copy-image":
          return copyImage(message.data);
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
