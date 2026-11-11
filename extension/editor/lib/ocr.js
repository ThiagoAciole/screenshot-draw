import GLib from "gi://GLib";
import Gio from "gi://Gio";
import { runProcess } from "./process.js";
import { writeBytes } from "./fs.js";

/** Languages used when installed, in order of preference. Nothing is downloaded. */
const PREFERRED_LANGUAGES = ["por", "eng"];

export class OcrError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Parses `tesseract --list-langs` output, skipping its header line. */
export function parseLanguageList(output) {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of available"))
    .filter((line) => /^[A-Za-z0-9_@-]+$/.test(line));
}

/** Chooses the Tesseract language string from what is installed, or null if none. */
export function pickLanguageString(available) {
  const preferred = PREFERRED_LANGUAGES.filter((lang) => available.includes(lang));
  if (preferred.length > 0) return preferred.join("+");

  const others = available.filter((lang) => lang !== "osd");
  return others.length > 0 ? others[0] : null;
}

async function installedLanguages() {
  const result = await runProcess(["tesseract", "--list-langs"]);
  if (!result.ok) {
    throw new OcrError("no-language", "Não foi possível listar os idiomas do Tesseract.");
  }
  return parseLanguageList(`${result.stdout}\n${result.stderr}`);
}

/**
 * Runs OCR locally on PNG bytes. The temporary file is always removed,
 * including when Tesseract fails.
 */
export async function recognizeText(pngBytes) {
  if (!GLib.find_program_in_path("tesseract")) {
    throw new OcrError(
      "no-binary",
      "O Tesseract não está instalado. Instale o pacote tesseract-ocr.",
    );
  }

  const language = pickLanguageString(await installedLanguages());
  if (!language) {
    throw new OcrError(
      "no-language",
      "Nenhum idioma do Tesseract foi encontrado. Instale tesseract-ocr-por ou tesseract-ocr-eng.",
    );
  }

  const [tmpFile, tmpStream] = Gio.File.new_tmp("screenshot-draw-ocr-XXXXXX.png");
  tmpStream.close(null);
  try {
    await writeBytes(tmpFile.get_path(), pngBytes);
    const result = await runProcess(["tesseract", tmpFile.get_path(), "stdout", "-l", language]);
    if (!result.ok) {
      throw new OcrError("failed", result.stderr.trim() || "O Tesseract falhou ao processar a imagem.");
    }
    const text = result.stdout.trim();
    if (!text) throw new OcrError("empty", "Nenhum texto foi encontrado na imagem.");
    return { text, language };
  } finally {
    try {
      tmpFile.delete(null);
    } catch (_e) {
      // Already removed or never created: nothing else to clean up.
    }
  }
}
