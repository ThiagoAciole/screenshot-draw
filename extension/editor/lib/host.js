import GLib from "gi://GLib";
import Gio from "gi://Gio";
import GObject from "gi://GObject";

/** GTK 4 implementation of the host used by bridge.js: clipboard, save dialog, window. */
export function createHost({ Gtk, Gdk, window, webView }) {
  const clipboard = () => Gdk.Display.get_default().get_clipboard();

  return {
    send(payload) {
      const script = `window.screenshotDrawReceive && window.screenshotDrawReceive(${JSON.stringify(payload)});`;
      webView.evaluate_javascript(script, -1, null, null, null, null);
    },

    setClipboardTexture(bytes) {
      const texture = Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes));
      // GTK 4 clipboards take a content provider; the texture is wrapped as a GValue.
      const value = new GObject.Value();
      value.init(Gdk.Texture.$gtype);
      value.set_object(texture);
      clipboard().set_content(Gdk.ContentProvider.new_for_value(value));
    },

    /** Resolves with the chosen path, or null when the dialog is dismissed. */
    chooseSavePath({ folder, name }) {
      const dialog = new Gtk.FileDialog({ title: "Salvar imagem anotada", modal: true });
      dialog.set_initial_name(name);
      dialog.set_initial_folder(Gio.File.new_for_path(folder));
      return new Promise((resolve) => {
        dialog.save(window, null, (d, res) => {
          try {
            resolve(d.save_finish(res).get_path());
          } catch (_e) {
            resolve(null);
          }
        });
      });
    },

    // The extension reads this line to avoid reopening a file the editor wrote.
    reportSaved(path) {
      print(`SD_SAVED:${path}`);
    },

    close() {
      window.destroy();
    },
  };
}
