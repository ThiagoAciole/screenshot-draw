/**
 * Toolbar icons. The SVG data comes from icon-set.js, which tools/build-icons.js generates
 * from Adwaita (GNOME symbolic) and Lucide sources. Colour is always currentColor.
 */
import { ICONS } from "./icon-set.js";

export function icon(name, extraClass = "") {
  const entry = ICONS[name];
  if (!entry) return "";
  const cls = extraClass ? ` class="${extraClass}"` : "";
  const common = `viewBox="${entry.viewBox}" width="16" height="16" aria-hidden="true" focusable="false"`;
  if (entry.mode === "fill") {
    return `<svg${cls} ${common} fill="currentColor">${entry.body}</svg>`;
  }
  return `<svg${cls} ${common} fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${entry.body}</svg>`;
}
