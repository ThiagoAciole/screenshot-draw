#!/usr/bin/env gjs
// Screenshot Draw editor process. Started by extension.js as: gjs -m main.js <image>
// Runs GTK 4 + WebKitGTK 6 in its own process, outside GNOME Shell.

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";

import { readImageFile } from "./lib/image-format.js";
import { createBridge } from "./lib/bridge.js";
import { createHost } from "./lib/host.js";

const APP_ID = "org.gnome.shell.extensions.screenshotDraw.editor";
const DEBUG = GLib.getenv("SCREENSHOT_DRAW_DEBUG") === "1";

const args = system.programArgs;
if (args.length === 0) {
  printerr("Usage: gjs -m main.js <image.png|image.jpg>");
  system.exit(1);
}
const imagePath = args[0];

const uiFile = Gio.File.new_for_uri(import.meta.url).get_parent().get_child("ui").get_child("index.html");
const uiUri = uiFile.get_uri();
const uiDirUri = uiFile.get_parent().get_uri();

/** Only the bundled UI may load inside the webview. */
function isAllowedNavigation(uri) {
  return uri.startsWith(`${uiDirUri}/`) || uri === uiUri || uri === "about:blank";
}

function configureWebView(WebKit, webView) {
  const settings = webView.get_settings();
  // ES modules loaded from file:// need file access. Universal access is NOT granted.
  settings.set_allow_file_access_from_file_urls(true);
  settings.set_allow_universal_access_from_file_urls(false);
  settings.set_javascript_can_open_windows_automatically(false);
  settings.set_enable_developer_extras(DEBUG);
  settings.set_enable_write_console_messages_to_stdout(DEBUG);

  webView.connect("decide-policy", (view, decision, type) => {
    if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION) return false;
    const uri = decision.get_navigation_action().get_request().get_uri();
    if (isAllowedNavigation(uri)) return false;
    console.error(`[Screenshot Draw Editor] Blocked navigation to ${uri}`);
    decision.ignore();
    return true;
  });
  webView.connect("create", () => null); // No popups or new windows.
  webView.connect("permission-request", (view, request) => {
    request.deny();
    return true;
  });
}

async function loadGtk() {
  try {
    const WebKit = (await import("gi://WebKit?version=6.0")).default;
    const Gtk = (await import("gi://Gtk?version=4.0")).default;
    const Gdk = (await import("gi://Gdk?version=4.0")).default;
    if (typeof Gtk.FileDialog !== "function") throw new Error("GTK 4.10 ou mais novo é necessário");
    return { Gtk, Gdk, WebKit };
  } catch (e) {
    printerr(`[Screenshot Draw Editor] GTK 4 e WebKitGTK 6 são necessários: ${e.message}`);
    system.exit(3);
    return null;
  }
}

async function main() {
  let image;
  try {
    image = readImageFile(imagePath);
  } catch (e) {
    printerr(`[Screenshot Draw Editor] ${e.message}`);
    system.exit(2);
  }

  const { Gtk, Gdk, WebKit } = await loadGtk();

  const app = new Gtk.Application({
    application_id: APP_ID,
    flags: Gio.ApplicationFlags.NON_UNIQUE,
  });

  app.connect("activate", () => {
    const window = new Gtk.ApplicationWindow({
      application: app,
      title: "Screenshot Draw",
      default_width: 1100,
      default_height: 800,
      width_request: 640,
      height_request: 480,
    });

    const contentManager = new WebKit.UserContentManager();
    const webView = new WebKit.WebView({ user_content_manager: contentManager });
    configureWebView(WebKit, webView);
    webView.set_background_color(new Gdk.RGBA({ red: 0.11, green: 0.11, blue: 0.11, alpha: 1 }));

    const host = createHost({ Gtk, Gdk, window, webView });
    let initSent = false;
    const bridge = createBridge({
      imagePath,
      host,
      // The capture is sent only after the page reports it is ready.
      onReady: () => {
        if (initSent) return;
        initSent = true;
        host.send({
          type: "init",
          imageDataUrl: image.dataUrl,
          mime: image.mime,
          fileName: GLib.path_get_basename(imagePath),
        });
      },
    });

    contentManager.register_script_message_handler("app", null);
    contentManager.connect("script-message-received::app", (_manager, value) => {
      bridge.handle(value.to_string());
    });

    window.set_child(webView);
    webView.load_uri(uiUri);
    window.present();
  });

  system.exit(app.run([system.programInvocationName]));
}

main();
