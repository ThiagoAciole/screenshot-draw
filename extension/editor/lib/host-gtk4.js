import GLib from "gi://GLib";
import Gio from "gi://Gio";
import GObject from "gi://GObject";

/** GTK4 implementation of the bridge host (dialogs, clipboard, JS evaluation). */
export function createGtk4Host({ Gtk, Gdk, window, webView }) {
  const clipboard = () => Gdk.Display.get_default().get_clipboard();

  /** GTK 4 clipboards take a content provider; a texture is wrapped as a GValue. */
  const textureProvider = (texture) => {
    const value = new GObject.Value();
    value.init(Gdk.Texture.$gtype);
    value.set_object(texture);
    return Gdk.ContentProvider.new_for_value(value);
  };

  const choose = (dialog, parent) =>
    new Promise((resolve) => {
      dialog.choose(parent, null, (d, res) => {
        try {
          resolve(d.choose_finish(res));
        } catch (_e) {
          resolve(-1); // Dismissed: treated as the cancel button.
        }
      });
    });

  return {
    send(payload) {
      const script = `window.screenshotDrawReceive && window.screenshotDrawReceive(${JSON.stringify(payload)});`;
      webView.evaluate_javascript(script, -1, null, null, null, null);
    },

    setClipboardTexture(bytes) {
      const texture = Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes));
      clipboard().set_content(textureProvider(texture));
    },

    setClipboardText(text) {
      clipboard().set_text(text);
    },

    async chooseSavePath(suggestedName) {
      const dialog = new Gtk.FileDialog({ title: "Salvar imagem anotada", modal: true });
      dialog.set_initial_name(suggestedName);
      const dir = Gio.File.new_for_path(GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ?? GLib.get_home_dir());
      dialog.set_initial_folder(dir);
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

    async showError(title, detail) {
      const dialog = new Gtk.AlertDialog({ modal: true, message: title, detail, buttons: ["OK"] });
      await choose(dialog, window);
    },

    reportSaved(path) {
      print(`SD_SAVED:${path}`);
    },

    close() {
      window.destroy();
    },
  };
}
