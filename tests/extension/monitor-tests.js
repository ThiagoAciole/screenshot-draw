// Tests the screenshot watcher in extension.js with GNOME Shell's Extension base class stubbed.
// The real extension.js is loaded from a temporary copy; only the import line is rewritten.
// Editor launches are recorded by a subclass instead of starting GTK. Run: gjs -m tests/extension/monitor-tests.js
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";

const here = Gio.File.new_for_uri(import.meta.url).get_parent().get_path();
const repo = Gio.File.new_for_path(`${here}/../..`).get_path();
const work = GLib.dir_make_tmp("sd-monitor-XXXXXX");

// Stand-in for resource:///org/gnome/shell/extensions/extension.js
const stubPath = `${work}/extension-base.js`;
Gio.File.new_for_path(stubPath).replace_contents(new TextEncoder().encode(`
export class Extension {
  constructor(path) { this.path = path; this._values = {}; }
  getSettings() {
    const values = this._values;
    const handlers = new Map();
    return {
      get_string: (key) => values[key] ?? "",
      set_string: (key, value) => { values[key] = value; (handlers.get("changed::" + key) ?? []).forEach((fn) => fn()); },
      connect: (signal, fn) => { handlers.set(signal, [...(handlers.get(signal) ?? []), fn]); return 1; },
      disconnect: () => {},
    };
  }
}`), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);

const emptyStub = `${work}/empty.js`;
Gio.File.new_for_path(emptyStub).replace_contents(new TextEncoder().encode("export const messageTray = {}; export const PACKAGE_VERSION = '48.0';"), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);

// Real extension source with only its GNOME Shell import redirected to the stub.
const real = new TextDecoder().decode(Gio.File.new_for_path(`${repo}/extension/extension.js`).load_contents(null)[1]);
const rewritten = real.replace(
  'import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";',
  `import { Extension } from "file://${stubPath}";`,
);
const rewrittenAll = rewritten.replace(/"resource:\/\/\/org\/gnome\/shell\/(ui|misc)\/[^"]+"/g, `"file://${emptyStub}"`);
if (rewritten === real) throw new Error("Import line not found in extension.js");
const copyPath = `${work}/extension.js`;
Gio.File.new_for_path(copyPath).replace_contents(new TextEncoder().encode(rewrittenAll), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
const { default: ScreenshotDrawExtension } = await import(`file://${copyPath}`);

class RecordingExtension extends ScreenshotDrawExtension {
  constructor(p) { super(p); this.launches = []; }
  _notifyCapture(imagePath) {
    this.launches.push(imagePath);
    this._markHandled(imagePath);
  }
}

// A valid 1×1 PNG, so the watcher's signature check accepts it.
const png = GLib.base64_decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  print(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const sleep = (ms) => new Promise((resolve) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return GLib.SOURCE_REMOVE; }));
const write = (dir, name, bytes) => Gio.File.new_for_path(`${dir}/${name}`).replace_contents(bytes, null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
const names = (ext) => ext.launches.map((p) => p.split("/").pop());

const dir = GLib.dir_make_tmp("sd-shots-XXXXXX");
const ext = new RecordingExtension(repo + "/extension");
ext._values["screenshot-directory"] = dir;
ext.enable();
await sleep(200);

write(dir, "Screenshot A.png", png);
write(dir, "Screenshot B.png", png);
await sleep(1500);
check("two quick captures each open the editor once", names(ext).sort().join() === "Screenshot A.png,Screenshot B.png", names(ext).join());

write(dir, "Screenshot A.png", png);
await sleep(800);
check("rewriting a handled capture does not reopen it (no loop)", ext.launches.length === 2, `count=${ext.launches.length}`);

write(dir, "Partial.png", new Uint8Array([1, 2, 3]));
await sleep(1200);
check("bytes without an image signature are never opened", !names(ext).includes("Partial.png"));

write(dir, "notes.txt", new TextEncoder().encode("x"));
write(dir, ".hidden.png", png);
await sleep(600);
check("non-screenshot files and dotfiles are ignored", !names(ext).some((n) => n.endsWith(".txt") || n.startsWith(".")));

ext._markHandled(`${dir}/Saved.png`);
write(dir, "Saved.png", png);
await sleep(800);
check("a path the editor reports as saved is not reopened", !names(ext).includes("Saved.png"));

const dir2 = GLib.dir_make_tmp("sd-shots2-XXXXXX");
ext._values["screenshot-directory"] = dir2;
ext._setupMonitor();
write(dir2, "New.png", png);
await sleep(1200);
check("changing the folder setting re-targets the monitor", names(ext).includes("New.png"));

ext._values["screenshot-directory"] = "/nonexistent-sd-folder";
let threw = false;
try { ext._setupMonitor(); } catch (_e) { threw = true; }
check("a missing configured folder falls back without throwing", !threw);

ext.disable();
GLib.spawn_command_line_sync(`rm -rf "${work}" "${dir}" "${dir2}"`);
print(failed === 0 ? "MONITOR_ALL_PASSED" : `MONITOR_FAILURES=${failed}`);
system.exit(failed === 0 ? 0 : 1);
