/**
 * Loads GTK4 + WebKitGTK 6 when available, otherwise GTK3 + WebKit2GTK 4.1.
 * Set SCREENSHOT_DRAW_TOOLKIT=gtk3 to force the fallback (useful for testing).
 * GJS locks a GI version once imported, so the GTK4 stack is tried first and
 * the fallback is only imported when GTK4 is not usable.
 */
import GLib from "gi://GLib";

export async function loadToolkit() {
  if (GLib.getenv("SCREENSHOT_DRAW_TOOLKIT") !== "gtk3") {
    try {
      const WebKit = (await import("gi://WebKit?version=6.0")).default;
      const Gtk = (await import("gi://Gtk?version=4.0")).default;
      const Gdk = (await import("gi://Gdk?version=4.0")).default;
      if (typeof Gtk.AlertDialog !== "function") {
        throw new Error("GTK 4.10 or newer is required");
      }
      return { kind: "gtk4", Gtk, Gdk, WebKit };
    } catch (e) {
      console.log(`[Screenshot Draw Editor] GTK4/WebKit 6 unavailable (${e.message}); trying GTK3`);
    }
  }

  const Gtk = (await import("gi://Gtk?version=3.0")).default;
  const Gdk = (await import("gi://Gdk?version=3.0")).default;
  const WebKit = (await import("gi://WebKit2?version=4.1")).default;
  const GdkPixbuf = (await import("gi://GdkPixbuf")).default;
  return { kind: "gtk3", Gtk, Gdk, WebKit, GdkPixbuf };
}
