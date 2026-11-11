<div align="center">

<!-- Replace this path if your project icon lives elsewhere. -->
<img src="screenshot-draw-icon.png" width="112" height="112" alt="Screenshot Draw icon" />

<h1>Screenshot Draw</h1>

<p><strong>A better way to annotate screenshots on GNOME.</strong></p>

<p>Capture, draw, highlight, extract text, and share — without interrupting your desktop workflow.</p>

<p>
  <img alt="GNOME Shell" src="https://img.shields.io/badge/GNOME-Shell-3584E4?style=for-the-badge&logo=gnome&logoColor=white" />
  <img alt="Linux" src="https://img.shields.io/badge/Platform-Linux-2E3436?style=for-the-badge&logo=linux&logoColor=white" />
  <img alt="GJS" src="https://img.shields.io/badge/Built%20with-GJS-9141AC?style=for-the-badge&logo=javascript&logoColor=white" />
  <img alt="Local-first" src="https://img.shields.io/badge/Privacy-Local--first-26A269?style=for-the-badge" />
</p>

<p>
  <a href="#-features">Features</a> ·
  <a href="#-preview">Preview</a> ·
  <a href="#-installation">Installation</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

<img src="docs/assets/ui-overview.png" width="920" alt="Screenshot Draw UI concepts: pen, text, shapes, and crop" />

<sub>Four interface concepts illustrating the planned contextual editing experience. These are design mockups, not a live application recording.</sub>

</div>

---

## ✨ Overview

**Screenshot Draw** is a GNOME Shell extension that detects new screenshots in a configured folder and opens them in an annotation editor. It combines practical drawing tools, text recognition, and quick export actions in a workflow designed to feel at home on Linux.

> **Design philosophy:** Keep the primary toolbar simple. Reveal advanced controls only when they are relevant to the selected tool.

## 🧰 Features

| | Capability | What it does |
| :--: | --- | --- |
| 📸 | **Automatic capture detection** | Watch a configured screenshot folder and open new screenshots for editing. |
| ✏️ | **Freehand drawing** | Draw directly over your screenshot. |
| ◻️ | **Shapes & arrows** | Mark important areas with rectangles, circles, and arrows. |
| 🔤 | **Text annotations** | Add explanatory text to an image. |
| 🧩 | **Pixelation** | Visually obscure selected regions before sharing. |
| 🔎 | **OCR** | Extract text locally using Tesseract, when installed. |
| 📋 | **Quick copy** | Copy your result to the clipboard. |
| 💾 | **Save to disk** | Export an annotated image without a separate editing app. |

**Private by design.** Screenshot editing and OCR are intended to run locally; no cloud service is required for the described workflow.

> **Privacy note:** Pixelation and blur are forms of visual obscuring, not guaranteed secure redaction. For passwords, tokens, and other highly sensitive data, use a fully opaque cover or remove the information before sharing.

## 🖼️ Preview

<div align="center">

<img src="docs/assets/editor-preview.png" width="920" alt="Current Screenshot Draw editor interface" />

<sub>Current editor screenshot supplied for this project.</sub>

</div>

### Contextual toolbars — design direction

The proposed interface uses **two coordinated toolbars**:

1. **Primary toolbar:** Persistent navigation, editing tools, undo/redo, zoom, OCR, copy, and finish actions.
2. **Contextual toolbar:** Changes according to the active tool, so you only see relevant settings.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/pen-mode.png" alt="Pen mode UI concept" width="440" />
      <br /><strong>✏️ Pen</strong><br />Color · Stroke width · Tip presets
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/text-mode.png" alt="Text mode UI concept" width="440" />
      <br /><strong>🔤 Text</strong><br />Font · Size · Color · Formatting
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/assets/shapes-mode.png" alt="Shapes mode UI concept" width="440" />
      <br /><strong>▢ Shapes</strong><br />Shape · Fill · Outline · Thickness
    </td>
    <td align="center">
      <img src="docs/assets/crop-mode.png" alt="Crop mode UI concept" width="440" />
      <br /><strong>✂️ Crop</strong><br />Handles · Aspect ratio · Confirm / Cancel
    </td>
  </tr>
</table>

> These four modes represent the **UI direction**, not a guarantee that every illustrated control is already implemented. See the [roadmap](#-roadmap) for planned work.

### Animated walkthrough

A real recorded demo will be added when the contextual editing workflow is ready. To include it later, save your screen recording as `docs/assets/demo.gif` and replace the comment below with an image tag.

<!-- Once recorded, uncomment the following line:
<p align="center"><img src="docs/assets/demo.gif" width="920" alt="Screenshot Draw workflow demonstration" /></p>
-->

## ⚡ How it works

```text
GNOME screenshot
      │
      ▼
Configured screenshots folder
      │
      ▼
Screenshot Draw detects a new image
      │
      ▼
Open annotation editor
      │
      ├── Draw / Annotate / Pixelate
      ├── Recognize text (Tesseract OCR)
      └── Save / Copy
```

**First-time setup:** Open the extension's preferences and choose the folder where GNOME saves your screenshots. Detection relies on this configured folder.

## 📦 Installation

### Requirements

- Linux desktop running **GNOME Shell 45 or newer** (metadata declares 45–51; only versions you have tested should be published).
- `gjs`, `gnome-extensions`, `glib-compile-schemas` (usually provided by `glib2` / `gjs` / `gnome-shell` packages).
- **Editor window:** GTK 4.10+ with WebKitGTK 6.0 (preferred). If unavailable, the editor falls back to GTK 3 with WebKit2GTK 4.1 (see [Limitations](#known-limitations)).
- **Optional OCR:** the `tesseract` command and at least one language pack (see below).

No network access is used at runtime, and no images or text leave your machine.

### 1. Clone the project

```bash
git clone https://github.com/ThiagoAciole/screenshot-draw.git
cd screenshot-draw
```

### 2. Install locally

```bash
chmod +x install.sh
./install.sh
```

The installation script builds the extension package and installs it for your user. If GNOME does not immediately recognize the new version, reload your desktop session.

### 3. Reload GNOME Shell

| Session | What to do |
| --- | --- |
| **Wayland** | Log out and log back in. |
| **X11** | Press `Alt` + `F2`, enter `r`, then press `Enter`. |

### 4. Enable the extension

Use the **Extensions** app or run:

```bash
gnome-extensions enable screenshot-draw@thiagoac.io
```

Open the extension preferences to configure your screenshots directory.

### Optional: install OCR support

OCR runs the system `tesseract` program on the image currently shown in the editor (with annotations and redactions applied). Nothing is downloaded.

Language selection: the editor uses **Portuguese (`por`)** and **English (`eng`)** when installed, combining them when both exist. If neither is installed, it uses the first other installed language. If no language pack is found, the editor says so instead of failing silently.

<details>
<summary><strong>Ubuntu / Debian</strong></summary>

```bash
sudo apt install tesseract-ocr tesseract-ocr-por tesseract-ocr-eng
```

</details>

<details>
<summary><strong>Fedora</strong></summary>

```bash
sudo dnf install tesseract tesseract-langpack-por tesseract-langpack-eng
```

</details>

<details>
<summary><strong>Arch Linux</strong></summary>

```bash
sudo pacman -S tesseract tesseract-data-por tesseract-data-eng
```

</details>

Check what is installed with `tesseract --list-langs`.

## 🏗️ Architecture

Three processes cooperate. Only the first one runs inside GNOME Shell.

| Process | Entry point | Responsibility |
| --- | --- | --- |
| GNOME Shell extension | `extension/extension.js` | Watches the screenshots folder and starts one editor per new capture. |
| Preferences | `extension/prefs.js` | GTK/Adwaita window for choosing the folder. Runs outside GNOME Shell. |
| Editor | `extension/editor/main.js` | Separate `gjs` process with GTK and WebKitGTK. Owns the window, file writes, clipboard and OCR. |

Inside the editor, the webview renders `editor/ui/` (plain ES modules, no bundler, no network):

```text
extension/editor/
  main.js                   GTK window, WebKit security policy, bridge wiring
  lib/
    toolkit.js              GTK4/WebKit 6 or GTK3/WebKit2 4.1 loader
    bridge.js               validated message handling shared by both toolkits
    host-gtk4.js            dialogs, clipboard and saving for GTK4
    host-gtk3.js            the same for GTK3
    image-format.js         PNG/JPEG detection and data-URL validation
    ocr.js                  Tesseract discovery, language choice, temporary files
  ui/
    index.html, styles/     layout and design tokens (Adwaita-inspired, own values)
    js/
      app.js                composition root
      core/                 canvas, history (undo/redo), viewport, export, bridge, tool controller
      state/                tool state, document state, UI state (kept separate)
      tools/                select, pen, text, shapes, crop, redact
      components/           toolbars (emit actions only), notifications, dialogs, OCR panel, icons
    assets/fabric.min.js    Fabric.js 5.3.0 (MIT), bundled locally
```

Key rules:

- Annotations are stored in **image pixels**. Zoom and pan change only the view, so exports always use the native resolution.
- Toolbars emit actions and never call tool internals. The tool controller decides which tool handles an event and which options panel to show.
- Every change to annotations or the base image is recorded for undo/redo. Reset (“Remove all annotations”) is a separate, confirmed command and is also undoable.
- The editor starts only after the page reports `ready`, so the capture is never sent before the page can receive it.

### Design principles

- **Contextual by default** — one main toolbar, plus controls for the selected tool.
- **Local-first** — screenshots and OCR stay on the device.
- **Lightweight** — no framework, no bundler, no remote assets.
- **GNOME-friendly** — follows GNOME interaction patterns. The editor is a WebKit page styled in an Adwaita-like way; it is **not** Libadwaita.

### Privacy and redaction

- **Pixelate** and **Hide (solid)** are applied to the image when you confirm them. Annotations that touch the area are merged into it first, so moving or deleting them cannot reveal the original pixels in the saved file.
- Pixelation makes text hard to read. It is **not** a guarantee of secrecy for passwords or tokens. Use *Hide (solid)* for those.
- Undo keeps the previous pixels in memory while the editor is open. They are never written to disk unless you save an earlier state.

## 🗺️ Roadmap

Status of the items below in the current editor. "Implemented" means covered by the automated tests listed under Development; manual checks on other desktops are still pending.

- [x] Contextual toolbar: main toolbar on top, options for the active tool at the bottom.
- [x] Pen with a 1–40 px thickness slider, colour swatches and a live tip preview.
- [x] Text: installed font family, size, colour, bold, italic, underline and alignment, applied to the selected object.
- [x] Shapes: rectangle, rounded rectangle, ellipse/circle, arrow and line; drag in any direction; border, fill and no-fill options.
- [x] Crop with a preview, eight handles, rule of thirds, 1:1 / 4:3 / 16:9 ratios; Apply, Cancel and undo.
- [x] Pixelate and solid cover with a block-size control and an explicit Apply.
- [x] Undo/redo for drawing, styling, moving, deleting, cropping and redaction; separate confirmed reset.
- [x] Export at native resolution after zoom, pan, and crop.
- [ ] Keyboard-only editing of object positions.
- [ ] Libadwaita window shell (the editor is still a WebKit page).
- [ ] Animated demo recording.
- [ ] Verified runs on GNOME Shell versions other than the one used for development.

## 🛠️ Development

```bash
# Build the extension package (checks the schema and that every required file exists)
./package.sh

# Build and install for the current user
./install.sh

# Run the editor on an image without installing the extension
gjs -m extension/editor/main.js ~/Pictures/Screenshots/example.png

# Force the GTK3 fallback (for testing)
SCREENSHOT_DRAW_TOOLKIT=gtk3 gjs -m extension/editor/main.js example.png

# Show editor logs (page console and bridge messages)
SCREENSHOT_DRAW_DEBUG=1 gjs -m extension/editor/main.js example.png

# Validate the GSettings schema
glib-compile-schemas --strict --dry-run extension/schemas/

# Inspect extension information
gnome-extensions info screenshot-draw@thiagoac.io
```

### Tests

```bash
tests/run-all.sh                 # syntax, schema, native bridge, screenshot watcher
PLAYWRIGHT_CORE=/path/to/playwright-core CHROME_PATH=/usr/bin/google-chrome node tests/ui/e2e.js
SD_OCR_PNG=/path/to/hello.png gjs -m tests/native/native-tests.js   # also runs real Tesseract
```

- `tests/native/` checks the bridge (message validation, save/overwrite/save-as, failure handling) and OCR with the real `tesseract` when `SD_OCR_PNG` is set.
- `tests/extension/` loads the real `extension.js` with only GNOME Shell's base class replaced, and checks watcher behaviour (rapid captures, no loops, partial files, folder changes).
- `tests/ui/` drives the real editor page in Chromium with mouse and keyboard events, and checks the state and exported pixels.

These tests do **not** start GNOME Shell. Checking the extension inside a real session is still manual (see below).

For changes to an installed extension, you may need to log out and back in on Wayland before the updated code loads.

## ⚠️ Known limitations

- The extension itself has not been loaded inside a running GNOME Shell in this development cycle. The watcher logic is tested with the real code, but the GNOME integration needs a manual check before release.
- The editor was tested on GTK4 + WebKitGTK 6.0 (Wayland) and the GTK3 + WebKit2GTK 4.1 fallback with an automated probe. X11, HiDPI scaling and other GPU drivers have not been checked.
- The editor window is a WebKit page with Adwaita-inspired styling. It is not a Libadwaita widget tree.
- OCR depends on the Tesseract version and the installed language packs. Results are only as good as the image.
- Saving over the original capture asks for confirmation. *Save as…* never overwrites silently.
- Editor preferences are unchanged: a previous configuration under an older, mismatched schema id was never valid, so no migration is performed.

## 🤝 Contributing

Issues, feedback, bug reports, and pull requests are welcome. For a substantial change, open an issue first to discuss behavior, compatibility, and UI consistency.

- [Browse issues](https://github.com/ThiagoAciole/screenshot-draw/issues)
- [Open a pull request](https://github.com/ThiagoAciole/screenshot-draw/pulls)

## 📄 License

A license has not been specified in the provided project information. Add a `LICENSE` file and update this section when a license is selected.

---

<div align="center">

<p><strong>Built for a faster, cleaner GNOME screenshot workflow.</strong></p>

<p>Made by <a href="https://github.com/ThiagoAciole"><strong>Thiago Aciole</strong></a> · <a href="https://github.com/ThiagoAciole/screenshot-draw">GitHub repository</a></p>

</div>
