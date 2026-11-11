#!/usr/bin/env gjs
// Screenshot Draw editor process. Started by extension.js as: gjs -m main.js <image>
// Runs GTK + WebKitGTK in its own process, outside GNOME Shell.

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";

import { loadToolkit } from "./lib/toolkit.js";
import { readImageFile } from "./lib/image-format.js";
import { createBridge } from "./lib/bridge.js";
import { createGtk4Host } from "./lib/host-gtk4.js";
import { createGtk3Host } from "./lib/host-gtk3.js";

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

/** Only the bundled UI and inert schemes may load inside the webview. */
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
}

function attachSecurityPolicy(WebKit, webView) {
  webView.connect("decide-policy", (view, decision, type) => {
    if (type === WebKit.PolicyDecisionType.NAVIGATION_ACTION) {
      const uri = decision.get_navigation_action().get_request().get_uri();
      if (!isAllowedNavigation(uri)) {
        console.error(`[Screenshot Draw Editor] Blocked navigation to ${uri}`);
        decision.ignore();
        return true;
      }
    }
    return false;
  });
  webView.connect("create", () => null); // No popups or new windows.
  webView.connect("permission-request", (view, request) => {
    request.deny();
    return true;
  });
}

let initSent = false;

/** Sends the capture once, after the page reports it is ready. */
function sendInit(host, image) {
  if (initSent) return;
  initSent = true;
  host.send({
    type: "init",
    imageDataUrl: image.dataUrl,
    mime: image.mime,
    fileName: GLib.path_get_basename(imagePath),
  });
}

async function main() {
  let image;
  try {
    image = readImageFile(imagePath);
  } catch (e) {
    printerr(`[Screenshot Draw Editor] ${e.message}`);
    system.exit(2);
  }

  const toolkit = await loadToolkit();
  console.log(`[Screenshot Draw Editor] Using ${toolkit.kind === "gtk4" ? "GTK4 and WebKit 6.0" : "GTK3 and WebKit2 4.1"}`);

  if (toolkit.kind === "gtk4") {
    runGtk4(toolkit, image);
  } else {
    runGtk3(toolkit, image);
  }
}

function runGtk4({ Gtk, Gdk, WebKit }, image) {
  const app = new Gtk.Application({
    application_id: APP_ID,
    flags: Gio.ApplicationFlags.NON_UNIQUE,
  });

  app.connect("activate", () => {
    const window = new Gtk.ApplicationWindow({
      application: app,
      title: "Screenshot Editor",
      default_width: 1100,
      default_height: 850,
      width_request: 900,
      height_request: 650,
    });

    const contentManager = new WebKit.UserContentManager();
    const webView = new WebKit.WebView({ user_content_manager: contentManager });
    configureWebView(WebKit, webView);
    attachSecurityPolicy(WebKit, webView);
    webView.set_background_color(new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 1 }));

    const host = createGtk4Host({ Gtk, Gdk, window, webView });
    const bridge = createBridge({ imagePath, host, onReady: () => sendInit(host, image) });

    contentManager.register_script_message_handler("app", null);
    contentManager.connect("script-message-received::app", (_manager, value) => {
      bridge.handle(value.to_string());
    });

    window.set_child(webView);
    webView.load_uri(uiUri);
    window.present();
  });

  const exitCode = app.run([system.programInvocationName]);
  system.exit(exitCode);
}

function runGtk3({ Gtk, Gdk, GdkPixbuf, WebKit }, image) {
  Gtk.init(null);
  GLib.set_prgname(APP_ID);
  Gdk.set_program_class(APP_ID);

  const window = new Gtk.Window({
    type: Gtk.WindowType.TOPLEVEL,
    title: "Screenshot Editor",
    default_width: 1100,
    default_height: 850,
  });
  window.set_position(Gtk.WindowPosition.CENTER);
  window.set_wmclass(APP_ID, APP_ID);

  const contentManager = new WebKit.UserContentManager();
  const webView = new WebKit.WebView({ user_content_manager: contentManager });
  configureWebView(WebKit, webView);
  attachSecurityPolicy(WebKit, webView);
  webView.set_background_color(new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 1 }));

  const host = createGtk3Host({ Gtk, Gdk, GdkPixbuf, window, webView });
  const bridge = createBridge({ imagePath, host, onReady: () => sendInit(host, image) });

  // WebKit2 4.1 takes only the handler name and passes a JavascriptResult.
  contentManager.register_script_message_handler("app");
  contentManager.connect("script-message-received::app", (_manager, result) => {
    bridge.handle(result.get_js_value().to_string());
  });

  window.add(webView);
  webView.load_uri(uiUri);

  window.connect("destroy", () => Gtk.main_quit());
  window.show_all();
  Gtk.main();
}

main();
