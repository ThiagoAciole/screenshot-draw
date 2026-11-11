import Adw from "gi://Adw";
import Gtk from "gi://Gtk";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

const KEY = "screenshot-directory";

export default class ScreenshotDrawPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings();

    const page = new Adw.PreferencesPage();
    const group = new Adw.PreferencesGroup({
      title: "Pasta de capturas",
      description:
        "Novas capturas nesta pasta são abertas automaticamente no editor. " +
        "Se estiver vazia, a extensão procura Imagens/Capturas de tela.",
    });
    page.add(group);

    const row = new Adw.ActionRow({
      title: "Pasta monitorada",
      subtitle: this._subtitleFor(settings),
    });
    group.add(row);

    const chooseButton = new Gtk.Button({
      icon_name: "folder-open-symbolic",
      tooltip_text: "Escolher pasta",
      valign: Gtk.Align.CENTER,
    });
    chooseButton.add_css_class("flat");
    row.add_suffix(chooseButton);

    const resetButton = new Gtk.Button({
      icon_name: "edit-clear-symbolic",
      tooltip_text: "Usar detecção automática",
      valign: Gtk.Align.CENTER,
      sensitive: settings.get_string(KEY) !== "",
    });
    resetButton.add_css_class("flat");
    row.add_suffix(resetButton);

    chooseButton.connect("clicked", () => {
      const chooser = new Gtk.FileChooserNative({
        title: "Escolher pasta de capturas",
        action: Gtk.FileChooserAction.SELECT_FOLDER,
        transient_for: window,
        modal: true,
      });

      chooser.connect("response", (self, response) => {
        if (response === Gtk.ResponseType.ACCEPT) {
          const path = self.get_file().get_path();
          settings.set_string(KEY, path);
          row.subtitle = path;
          resetButton.sensitive = true;
        }
        self.destroy();
      });

      chooser.show();
    });

    resetButton.connect("clicked", () => {
      settings.set_string(KEY, "");
      row.subtitle = this._subtitleFor(settings);
      resetButton.sensitive = false;
    });

    window.add(page);
  }

  _subtitleFor(settings) {
    return settings.get_string(KEY) || "Detecção automática";
  }
}
