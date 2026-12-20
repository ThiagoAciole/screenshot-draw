import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as MessageTray from "resource:///org/gnome/shell/ui/messageTray.js";
import * as Config from "resource:///org/gnome/shell/misc/config.js";

/**
 * Screenshot Draw
 *
 * Watches the screenshots folder and shows a notification for each new capture.
 * Clicking the notification (or its "Annotate" action) opens the editor.
 * The editor runs in a separate GJS process (editor/main.js) because GTK and
 * WebKitGTK must not be loaded inside the GNOME Shell process.
 */

const SCREENSHOT_PATTERN = /\.(png|jpe?g)$/i;
// A capture is only opened once its size stops changing for this long.
const STABLE_INTERVAL_MS = 250;
const STABLE_MAX_ATTEMPTS = 40;
// Paths handled recently (opened, or written by the editor) are ignored for this long.
const HANDLED_TTL_MS = 60_000;

export default class ScreenshotDrawExtension extends Extension {
  enable() {
    this._monitor = null;
    this._monitorHandler = 0;
    this._handled = new Map(); // path -> expiry timestamp (ms)
    this._running = new Set(); // paths with an editor process alive
    this._sources = new Set(); // GLib source ids to remove on disable()
    this._traySource = null; // notification source, created on first capture

    this._settings = this.getSettings();
    this._settingsId = this._settings.connect(
      "changed::screenshot-directory",
      () => this._setupMonitor(),
    );

    this._setupMonitor();
  }

  disable() {
    if (this._monitor) {
      if (this._monitorHandler) this._monitor.disconnect(this._monitorHandler);
      this._monitor.cancel();
      this._monitor = null;
      this._monitorHandler = 0;
    }
    if (this._settingsId) {
      this._settings.disconnect(this._settingsId);
      this._settingsId = 0;
    }
    for (const source of this._sources) GLib.source_remove(source);
    this._sources.clear();
    if (this._traySource) {
      this._traySource.destroy();
      this._traySource = null;
    }

    this._settings = null;
    this._handled.clear();
    this._running.clear();
  }

  _resolveScreenshotDirectory() {
    const savedPath = this._settings.get_string("screenshot-directory").trim();
    if (savedPath) {
      const dir = Gio.File.new_for_path(savedPath);
      if (dir.query_file_type(Gio.FileQueryInfoFlags.NONE, null) ===
          Gio.FileType.DIRECTORY) {
        return dir;
      }
      console.error(
        `[Screenshot Draw] Configured folder does not exist: ${savedPath}`,
      );
    }

    const picturesPath = GLib.get_user_special_dir(
      GLib.UserDirectory.DIRECTORY_PICTURES,
    );
    if (!picturesPath) return null;

    for (const name of ["Screenshots", "Capturas de pantalla", "Capturas"]) {
      const candidate = Gio.File.new_for_path(
        GLib.build_filenamev([picturesPath, name]),
      );
      if (candidate.query_exists(null)) return candidate;
    }
    return Gio.File.new_for_path(picturesPath);
  }

  _setupMonitor() {
    if (this._monitor) {
      this._monitor.cancel();
      this._monitor = null;
    }

    const dir = this._resolveScreenshotDirectory();
    if (!dir) return;

    console.log(`[Screenshot Draw] Monitoring ${dir.get_path()}`);

    try {
      this._monitor = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
    } catch (e) {
      console.error(`[Screenshot Draw] Cannot monitor folder: ${e.message}`);
      return;
    }

    this._monitorHandler = this._monitor.connect(
      "changed",
      (_monitor, file, _otherFile, eventType) => {
        // CREATED: the file appeared. MOVED_IN: it was renamed into place.
        // CHANGES_DONE_HINT: writing finished. All three may be the first signal.
        if (
          eventType !== Gio.FileMonitorEvent.CREATED &&
          eventType !== Gio.FileMonitorEvent.MOVED_IN &&
          eventType !== Gio.FileMonitorEvent.CHANGES_DONE_HINT
        ) {
          return;
        }
        const path = file.get_path();
        if (!path || !SCREENSHOT_PATTERN.test(file.get_basename())) return;
        if (file.get_basename().startsWith(".")) return;
        this._queueCapture(path);
      },
    );
  }

  _isIgnored(path) {
    if (this._running.has(path)) return true;
    const expiry = this._handled.get(path);
    if (expiry === undefined) return false;
    if (Date.now() < expiry) return true;
    this._handled.delete(path);
    return false;
  }

  _markHandled(path) {
    this._handled.set(path, Date.now() + HANDLED_TTL_MS);
  }

  _queueCapture(path) {
    if (this._isIgnored(path)) return;
    // Mark immediately so repeated events for the same file do not queue twice.
    this._markHandled(path);
    this._waitUntilStable(path, null, 0);
  }

  /**
   * Polls the file size until it is non-zero and unchanged across two checks,
   * then checks the image signature, so the editor never opens a half-written file.
   */
  _waitUntilStable(path, lastSize, attempt) {
    const file = Gio.File.new_for_path(path);
    let size = -1;
    try {
      size = file.query_info("standard::size", Gio.FileQueryInfoFlags.NONE, null)
        .get_size();
    } catch (_e) {
      size = -1; // Removed or not yet visible: keep waiting briefly.
    }

    if (size > 0 && size === lastSize && this._hasImageSignature(file)) {
      this._notifyCapture(path);
      return;
    }
    if (attempt >= STABLE_MAX_ATTEMPTS) {
      console.error(`[Screenshot Draw] Gave up waiting for ${path}`);
      return;
    }

    const source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STABLE_INTERVAL_MS, () => {
      this._sources.delete(source);
      this._waitUntilStable(path, size, attempt + 1);
      return GLib.SOURCE_REMOVE;
    });
    this._sources.add(source);
  }

  _hasImageSignature(file) {
    try {
      const stream = file.read(null);
      const bytes = stream.read_bytes(8, null).toArray();
      stream.close(null);
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      return isPng || isJpeg;
    } catch (_e) {
      return false;
    }
  }

  _getTraySource() {
    if (this._traySource) return this._traySource;
    const legacy = Number.parseInt(Config.PACKAGE_VERSION, 10) < 46;
    const source = legacy
      ? new MessageTray.Source("Screenshot Draw", "applets-screenshooter-symbolic")
      : new MessageTray.Source({
        title: "Screenshot Draw",
        iconName: "applets-screenshooter-symbolic",
      });
    source.connect("destroy", () => {
      if (this._traySource === source) this._traySource = null;
    });
    Main.messageTray.add(source);
    this._traySource = source;
    return source;
  }

  /**
   * Shows a notification with the capture thumbnail. It stays in the notification
   * list until dismissed; clicking it opens the editor.
   */
  _notifyCapture(path) {
    try {
      const source = this._getTraySource();
      const title = "Captura de tela salva";
      const body = "Clique para anotar a imagem.";
      const legacy = Number.parseInt(Config.PACKAGE_VERSION, 10) < 46;
      const notification = legacy
        ? new MessageTray.Notification(source, title, body)
        : new MessageTray.Notification({ source, title, body });
      notification.gicon = new Gio.FileIcon({ file: Gio.File.new_for_path(path) });
      notification.addAction("Anotar", () => this._launchEditor(path));
      notification.connect("activated", () => this._launchEditor(path));
      if (legacy) source.showNotification(notification);
      else source.addNotification(notification);
    } catch (e) {
      console.error(`[Screenshot Draw] Could not show notification: ${e.message}`);
    }
  }

  _launchEditor(imagePath) {
    if (this._running.has(imagePath)) return;
    const editorPath = GLib.build_filenamev([this.path, "editor", "main.js"]);
    if (!Gio.File.new_for_path(editorPath).query_exists(null)) {
      console.error(`[Screenshot Draw] Editor not found: ${editorPath}`);
      return;
    }

    this._running.add(imagePath);

    let proc;
    try {
      proc = Gio.Subprocess.new(
        ["gjs", "-m", editorPath, imagePath],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
      );
    } catch (e) {
      this._running.delete(imagePath);
      console.error(`[Screenshot Draw] Could not start the editor: ${e.message}`);
      return;
    }

    proc.communicate_utf8_async(null, null, (p, res) => {
      this._running.delete(imagePath);
      try {
        const [, stdout, stderr] = p.communicate_utf8_finish(res);
        // The editor reports every file it wrote, so the monitor never reopens its own output.
        for (const line of (stdout ?? "").split("\n")) {
          if (line.startsWith("SD_SAVED:")) this._markHandled(line.slice(9).trim());
        }
        if (stderr && stderr.trim()) {
          console.error(`[Screenshot Draw] Editor stderr: ${stderr.trim()}`);
        }
        if (!p.get_successful()) {
          console.error(`[Screenshot Draw] Editor exited with an error for ${imagePath}`);
        }
      } catch (e) {
        console.error(`[Screenshot Draw] Editor failed: ${e.message}`);
      } finally {
        this._markHandled(imagePath);
      }
    });
  }
}
