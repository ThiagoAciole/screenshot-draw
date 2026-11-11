// Native (GJS) tests for the editor's bridge helpers. Run: gjs -m tests/native/native-tests.js
// Optional OCR test: set SD_OCR_PNG to an image that contains the text "HELLO WORLD".
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";

const here = Gio.File.new_for_uri(import.meta.url).get_parent().get_path();
const LIB = Gio.File.new_for_path(`${here}/../../extension/editor/lib`).get_uri() + "/";
const { detectMimeType, decodeDataUrl, MAX_IMAGE_BYTES } = await import(LIB + "image-format.js");
const { parseBridgeMessage, createBridge } = await import(LIB + "bridge.js");
const { pickLanguageString, parseLanguageList, recognizeText, OcrError } = await import(LIB + "ocr.js");
const { writeBytes } = await import(LIB + "fs.js");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  print(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const throwsMessage = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };

const TMP = GLib.dir_make_tmp("sd-native-XXXXXX");
// 1×1 PNG
const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const pngBytes = GLib.base64_decode(PNG_1x1);

check("mime: PNG signature", detectMimeType(pngBytes) === "image/png");
check("mime: JPEG signature", detectMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])) === "image/jpeg");
check("mime: unknown bytes rejected", detectMimeType(new Uint8Array([1, 2, 3, 4])) === null);

check("decode: valid PNG data URL", decodeDataUrl("data:image/png;base64," + PNG_1x1).length === pngBytes.length);
check("decode: declared JPEG with PNG content rejected", throwsMessage(() => decodeDataUrl("data:image/jpeg;base64," + PNG_1x1)) !== null);
check("decode: non-image MIME rejected", throwsMessage(() => decodeDataUrl("data:text/html;base64,PGgxPg==")) !== null);
check("decode: non-string rejected", throwsMessage(() => decodeDataUrl(42)) !== null);
check("decode: malformed base64 rejected", throwsMessage(() => decodeDataUrl("data:image/png;base64,@@@")) !== null);
check("decode: oversized input rejected", throwsMessage(() => decodeDataUrl("data:image/png;base64," + "A".repeat(MAX_IMAGE_BYTES * 2))) !== null);

check("bridge: unknown action rejected", throwsMessage(() => parseBridgeMessage(JSON.stringify({ action: "shell" }))) !== null);
check("bridge: non-JSON rejected", throwsMessage(() => parseBridgeMessage("not json")) !== null);
check("bridge: valid message parsed", parseBridgeMessage(JSON.stringify({ action: "copy-text", data: { text: "x" } })).data.text === "x");

check("lang: prefers por+eng when both installed", pickLanguageString(["eng", "por", "osd"]) === "por+eng");
check("lang: uses eng alone when por is missing", pickLanguageString(["eng", "osd"]) === "eng");
check("lang: falls back to another installed language", pickLanguageString(["deu", "osd"]) === "deu");
check("lang: none installed gives null", pickLanguageString(["osd"]) === null);
check("lang: list parser skips the header", parseLanguageList("List of available languages (2):\neng\nosd\n").join() === "eng,osd");

const target = `${TMP}/out.bin`;
await writeBytes(target, new Uint8Array([1, 2, 3]));
const [, back] = Gio.File.new_for_path(target).load_contents(null);
check("fs: write then read back", back.length === 3 && back[2] === 3);
let writeError = null;
try { await writeBytes("/proc/sd-cannot-write/x.png", pngBytes); } catch (e) { writeError = e; }
check("fs: unwritable path rejects", writeError !== null);

const savedPath = GLib.getenv("PATH");
GLib.setenv("PATH", "/nonexistent-dir", true);
let noBinary = null;
try { await recognizeText(pngBytes); } catch (e) { noBinary = e; }
GLib.setenv("PATH", savedPath, true);
check("ocr: missing binary gives code no-binary", noBinary instanceof OcrError && noBinary.code === "no-binary", noBinary && noBinary.code);

const ocrSample = GLib.getenv("SD_OCR_PNG");
if (ocrSample) {
  const bytes = Gio.File.new_for_path(ocrSample).load_contents(null)[1];
  const result = await recognizeText(bytes);
  check("ocr: Tesseract reads the sample text", /HELLO/i.test(result.text), JSON.stringify(result.text));
} else {
  print("SKIP ocr: set SD_OCR_PNG to a PNG containing HELLO WORLD to run the real Tesseract test");
}

function fakeHost(overrides = {}) {
  const calls = { replies: [], errors: [], saved: [], closed: 0, clipboardText: null, suggested: null };
  const host = {
    send(payload) { calls.replies.push(payload); },
    setClipboardTexture() {},
    setClipboardText(t) { calls.clipboardText = t; },
    async chooseSavePath(name) { calls.suggested = name; return overrides.savePath ?? null; },
    async showError(title, detail) { calls.errors.push([title, detail]); },
    reportSaved(path) { calls.saved.push(path); },
    close() { calls.closed++; },
  };
  return { host, calls };
}
const dataUrl = "data:image/png;base64," + PNG_1x1;
const sizeOf = (path) => Gio.File.new_for_path(path).query_info("standard::size", 0, null).get_size();

const TINY_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const tinyBytes = GLib.base64_decode(TINY_B64);
const tinyUrl = "data:image/png;base64," + TINY_B64;
const readBytes = (path) => Gio.File.new_for_path(path).load_contents(null)[1];

{
  // The page confirmed "Sobrescrever": the original is replaced by the new content, not just touched.
  const path = `${TMP}/capture.png`;
  await writeBytes(path, pngBytes);
  const { host, calls } = fakeHost();
  await createBridge({ imagePath: path, host }).handle(JSON.stringify({ action: "save", data: { dataUrl: tinyUrl, confirmed: true } }));
  const content = readBytes(path);
  check("save: confirmed overwrite replaces the file content", content.length === tinyBytes.length && content.every((b, i) => b === tinyBytes[i]));
  check("save: confirmed overwrite reports success and closes", calls.closed === 1 && calls.saved[0] === path && calls.replies.at(-1).ok === true);
}
{
  // Without the page's confirmation the native side never writes.
  const path = `${TMP}/keep.png`;
  await writeBytes(path, pngBytes);
  const before = sizeOf(path);
  const { host, calls } = fakeHost();
  await createBridge({ imagePath: path, host }).handle(JSON.stringify({ action: "save", data: { dataUrl: tinyUrl } }));
  check("save: unconfirmed request never touches the original", sizeOf(path) === before && calls.closed === 0 && calls.replies.at(-1).ok === false);
}
{
  const path = `${TMP}/original.png`;
  await writeBytes(path, pngBytes);
  const savePath = `${TMP}/saved-as`;
  const { host, calls } = fakeHost({ savePath });
  await createBridge({ imagePath: path, host }).handle(JSON.stringify({ action: "save-as", data: { dataUrl: tinyUrl } }));
  check("save-as: suggests a copy name and writes elsewhere", calls.suggested === "original-anotada.png" && calls.saved[0] === savePath + ".png");
  check("save-as: original stays unchanged", sizeOf(path) === pngBytes.length);
}
{
  const { host, calls } = fakeHost();
  await createBridge({ imagePath: "/proc/sd-nope/capture.png", host }).handle(JSON.stringify({ action: "save", data: { dataUrl, confirmed: true } }));
  check("save failure: error shown and window kept open", calls.errors.length === 1 && calls.closed === 0 && calls.replies.at(-1).ok === false);
}
{
  const { host, calls } = fakeHost();
  const bridge = createBridge({ imagePath: "/x.png", host, onReady: () => calls.replies.push({ type: "ready-handled" }) });
  await bridge.handle(JSON.stringify({ action: "ready" }));
  check("handshake: ready triggers onReady", calls.replies.at(-1).type === "ready-handled");
  await bridge.handle(JSON.stringify({ action: "copy-text", data: { text: "olá" } }));
  check("copy-text: text reaches the clipboard and is confirmed", calls.clipboardText === "olá" && calls.replies.at(-1).ok === true);
  await bridge.handle(JSON.stringify({ action: "copy-text", data: { text: 42 } }));
  check("copy-text: non-string rejected", calls.replies.at(-1).ok === false);
  const before = calls.replies.length;
  await bridge.handle('{"action":"eval"}');
  check("bridge: unknown action has no reply and no effect", calls.replies.length === before);
}

GLib.spawn_command_line_sync(`rm -rf "${TMP}"`);
print(failed === 0 ? "NATIVE_ALL_PASSED" : `NATIVE_FAILURES=${failed}`);
system.exit(failed === 0 ? 0 : 1);
