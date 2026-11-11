import GLib from "gi://GLib";
import Gio from "gi://Gio";

/** GTK3 fallback implementation of the bridge host. Dialogs run synchronously. */
export function createGtk3Host({ Gtk, Gdk, GdkPixbuf, window, webView }) {
  const clipboard = () => Gtk.Clipboard.get(Gdk.Atom.intern("CLIPBOARD", false));

  const message = (type, title, detail, buttons) => {
    const dialog = new Gtk.MessageDialog({
      transient_for: window,
      modal: true,
      message_type: type,
      text: title,
      secondary_text: detail,
    });
    buttons.forEach((label, index) => dialog.add_button(label, index));
    const response = dialog.run();
    dialog.destroy();
    return response;
  };

  return {
    send(payload) {
      const script = `window.screenshotDrawReceive && window.screenshotDrawReceive(${JSON.stringify(payload)});`;
      webView.run_javascript(script, null, null);
    },

    setClipboardTexture(bytes) {
      const stream = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(bytes));
      const pixbuf = GdkPixbuf.Pixbuf.new_from_stream(stream, null);
      clipboard().set_image(pixbuf);
    },

    setClipboardText(text) {
      clipboard().set_text(text, -1);
    },

    async chooseSavePath(suggestedName) {
      const dialog = new Gtk.FileChooserDialog({
        title: "Salvar imagem anotada",
        action: Gtk.FileChooserAction.SAVE,
        transient_for: window,
        modal: true,
      });
      dialog.add_button("Cancelar", Gtk.ResponseType.CANCEL);
      dialog.add_button("Salvar", Gtk.ResponseType.ACCEPT);
      dialog.set_current_name(suggestedName);
      const response = dialog.run();
      const path = response === Gtk.ResponseType.ACCEPT ? dialog.get_filename() : null;
      dialog.destroy();
      return path;
    },

    async showError(title, detail) {
      message(Gtk.MessageType.ERROR, title, detail, ["OK"]);
    },

    reportSaved(path) {
      print(`SD_SAVED:${path}`);
    },

    close() {
      window.destroy();
    },
  };
}
