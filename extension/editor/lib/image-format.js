import GLib from "gi://GLib";
import Gio from "gi://Gio";

/** Largest image accepted from disk or from the webview (bytes). */
export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_DATA_URL_CHARS = Math.ceil(MAX_IMAGE_BYTES * 1.4) + 64;
const DATA_URL_PATTERN = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Detects PNG or JPEG from the file signature, not from the extension. */
export function detectMimeType(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

/** Reads a capture from disk and returns its MIME type and a data URL. */
export function readImageFile(path) {
  const file = Gio.File.new_for_path(path);
  const [ok, contents] = file.load_contents(null);
  if (!ok) throw new Error(`Não foi possível ler ${path}`);
  if (contents.length > MAX_IMAGE_BYTES) throw new Error("A imagem é grande demais para o editor.");

  const mime = detectMimeType(contents);
  if (!mime) throw new Error("Formato não suportado. Use PNG ou JPEG.");

  return { mime, dataUrl: `data:${mime};base64,${GLib.base64_encode(contents)}` };
}

/** Validates a data URL coming from the webview and returns its raw bytes. */
export function decodeDataUrl(dataUrl) {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_DATA_URL_CHARS) {
    throw new Error("Imagem inválida recebida do editor.");
  }
  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match) throw new Error("Formato de imagem inválido recebido do editor.");

  const bytes = GLib.base64_decode(match[2]);
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Tamanho de imagem inválido.");
  }
  if (detectMimeType(bytes) !== match[1]) {
    throw new Error("O conteúdo da imagem não corresponde ao tipo declarado.");
  }
  return bytes;
}
