// Native (GJS) tests for the editor's bridge and image helpers. Run: gjs -m tests/native/native-tests.js
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";

const here = Gio.File.new_for_uri(import.meta.url).get_parent().get_path();
const LIB = Gio.File.new_for_path(`${here}/../../extension/editor/lib`).get_uri() + "/";
const { detectMimeType, decodeDataUrl, MAX_IMAGE_BYTES } = await import(LIB + "image-format.js");
const { ACTIONS, parseBridgeMessage, createBridge, suggestedName } = await import(LIB + "bridge.js");
const { writeBytes } = await import(LIB + "fs.js");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  print(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const throwsError = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e.message;
  }
};

const TMP = GLib.dir_make_tmp("sd-native-XXXXXX");
// 1×1 PNG
const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const pngBytes = GLib.base64_decode(PNG_1x1);
const pngDataUrl = `data:image/png;base64,${PNG_1x1}`;

// ---- image format ----
check("mime: PNG signature", detectMimeType(pngBytes) === "image/png");
check("mime: JPEG signature", detectMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])) === "image/jpeg");
check("mime: unknown bytes rejected", detectMimeType(new Uint8Array([1, 2, 3, 4])) === null);
check("decode: valid PNG data URL", decodeDataUrl(pngDataUrl).length === pngBytes.length);
check("decode: declared JPEG with PNG content rejected",
  throwsError(() => decodeDataUrl(`data:image/jpeg;base64,${PNG_1x1}`)) !== null);
check("decode: non-image MIME rejected", throwsError(() => decodeDataUrl("data:text/html;base64,PGgxPg==")) !== null);
check("decode: non-string rejected", throwsError(() => decodeDataUrl(42)) !== null);
check("decode: malformed base64 rejected", throwsError(() => decodeDataUrl("data:image/png;base64,@@@")) !== null);
check("decode: oversized input rejected",
  throwsError(() => decodeDataUrl(`data:image/png;base64,${"A".repeat(MAX_IMAGE_BYTES * 2)}`)) !== null);

// ---- message validation ----
check("actions: only the known action set is accepted",
  JSON.stringify(ACTIONS) === JSON.stringify(["ready", "save", "copy-image", "close"]));
for (const removed of ["ocr", "copy-text", "save-as", "eval"]) {
  check(`bridge: removed action "${removed}" rejected`,
    throwsError(() => parseBridgeMessage(JSON.stringify({ action: removed }))) !== null);
}
check("bridge: non-JSON rejected", throwsError(() => parseBridgeMessage("not json")) !== null);
check("bridge: valid message parsed",
  parseBridgeMessage(JSON.stringify({ action: "copy-image", data: { dataUrl: pngDataUrl } })).data.dataUrl === pngDataUrl);
check("suggested name keeps the capture name",
  suggestedName("/x/Screenshot from 2026.png") === "Screenshot from 2026-anotada.png");

// ---- bridge behaviour with a fake host ----
function fakeHost({ chosenPath = null } = {}) {
  const host = {
    replies: [],
    clipboard: [],
    dialogs: [],
    saved: [],
    closed: 0,
    send(payload) {
      this.replies.push(payload);
    },
    setClipboardTexture(bytes) {
      this.clipboard.push(bytes);
    },
    async chooseSavePath(options) {
      this.dialogs.push(options);
      return chosenPath;
    },
    reportSaved(path) {
      this.saved.push(path);
    },
    close() {
      this.closed++;
    },
  };
  return host;
}

const imagePath = `${TMP}/Screenshot.png`;

{
  const host = fakeHost();
  let ready = 0;
  const bridge = createBridge({ imagePath, host, onReady: () => ready++ });
  await bridge.handle(JSON.stringify({ action: "ready" }));
  check("ready: onReady called once", ready === 1);

  await bridge.handle(JSON.stringify({ action: "copy-image", data: { dataUrl: pngDataUrl } }));
  check("copy: texture reaches the clipboard host", host.clipboard.length === 1 && host.clipboard[0].length === pngBytes.length);
  check("copy: reply confirms", host.replies.at(-1)?.type === "copied" && host.replies.at(-1)?.ok === true);

  await bridge.handle(JSON.stringify({ action: "copy-image", data: { dataUrl: "data:text/html;base64,AAAA" } }));
  check("copy: invalid image rejected with reply", host.replies.at(-1)?.ok === false && host.clipboard.length === 1);

  await bridge.handle(JSON.stringify({ action: "close" }));
  check("close: host closes the window", host.closed === 1);
}

{
  const host = fakeHost({ chosenPath: null });
  const bridge = createBridge({ imagePath, host });
  await bridge.handle(JSON.stringify({ action: "save", data: { dataUrl: pngDataUrl } }));
  check("save: dialog opens in the capture folder with the suggested name",
    host.dialogs.length === 1 && host.dialogs[0].name === "Screenshot-anotada.png"
      && host.dialogs[0].folder === GLib.path_get_dirname(imagePath));
  check("save: cancel is reported as cancelled", host.replies.at(-1)?.cancelled === true);
  check("save: cancel writes nothing", host.saved.length === 0);
  check("save: cancel keeps the window open", host.closed === 0);
}

{
  const target = `${TMP}/saved-copy`;
  const host = fakeHost({ chosenPath: target });
  const bridge = createBridge({ imagePath, host });
  await bridge.handle(JSON.stringify({ action: "save", data: { dataUrl: pngDataUrl } }));
  const written = Gio.File.new_for_path(`${target}.png`);
  const [, contents] = written.load_contents(null);
  check("save: a name without .png gets the extension", written.query_exists(null));
  check("save: written bytes are the PNG sent", contents.length === pngBytes.length);
  check("save: the editor reports the saved path", host.saved.length === 1 && host.saved[0] === `${target}.png`);
  check("save: window closes after a successful save", host.closed === 1);
  check("save: reply confirms with the path", host.replies.at(-1)?.ok === true && host.replies.at(-1)?.path === `${target}.png`);
}

{
  const host = fakeHost({ chosenPath: `${TMP}/never.png` });
  const bridge = createBridge({ imagePath, host });
  await bridge.handle(JSON.stringify({ action: "save", data: { dataUrl: "data:image/png;base64,@@@" } }));
  check("save: bad image reports an error and opens no dialog",
    host.replies.at(-1)?.ok === false && host.dialogs.length === 0);
}

{
  const host = fakeHost({ chosenPath: "/nonexistent-sd-dir/out.png" });
  const bridge = createBridge({ imagePath, host });
  await bridge.handle(JSON.stringify({ action: "save", data: { dataUrl: pngDataUrl } }));
  check("save: write failure is reported, not reported as saved",
    host.replies.at(-1)?.ok === false && host.saved.length === 0);
}

// ---- file writes replace the destination ----
{
  const path = `${TMP}/replace.bin`;
  await writeBytes(path, new TextEncoder().encode("first"));
  await writeBytes(path, new TextEncoder().encode("second"));
  const [, contents] = Gio.File.new_for_path(path).load_contents(null);
  check("writeBytes: second write replaces the first", new TextDecoder().decode(contents) === "second");
}

print(failed === 0 ? "NATIVE_ALL_PASSED" : `NATIVE_FAILED: ${failed}`);
system.exit(failed === 0 ? 0 : 1);
