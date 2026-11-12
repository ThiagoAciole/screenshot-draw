# Screenshot Draw

**Annotate a screenshot in seconds, then paste it into an AI chat.**

Screenshot Draw is a GNOME Shell extension. When GNOME saves a new screenshot, it opens a small editor so you can point at the error, hide anything sensitive, and copy the result to the clipboard. Nothing leaves your machine.

It is deliberately not an image editor. There are no layers, filters or text styling: just the few tools you need to explain a screenshot.

![Editor with a fresh capture](docs/assets/editor-overview.png)

## Workflow

1. Take a screenshot with GNOME, as usual (for example `Print Screen`).
2. The editor opens with the capture.
3. Mark it: arrow, box, text or a freehand pen stroke. Hide what should not be shared.
4. Press **Copiar** (`Ctrl+Shift+C`) and paste it in your AI chat with `Ctrl+V`.

**Salvar** (`Ctrl+S`) opens a save dialog that suggests `…-anotada.png` in the capture's folder. The original file is never overwritten unless you pick its name in the dialog.

![Arrow, box, text and pen annotations](docs/assets/annotations.png)

## Tools

| Tool | Key | What it does |
| --- | :--: | --- |
| Move | `V` | Select, move, resize and delete annotations (`Delete`). |
| Pen | `P` | Freehand stroke. |
| Arrow | `A` | Drag to draw an arrow. |
| Rectangle | `R` | Drag to draw a box. |
| Text | `T` | Click and type. `Esc` or click away to finish. |
| Hide | `H` | Drag over a region: **Pixelar** blurs it into blocks, **Preto** covers it in black. Applied to the image immediately. |
| Crop | `C` | Move and resize the frame, then **Aplicar** (`Enter`) or **Cancelar** (`Esc`). |

![Hide tool with the Pixelar and Preto modes](docs/assets/hide.png)

Hide and crop change the pixels, so the hidden content is gone from the copy and the saved file, not just covered.

![Crop frame with apply and cancel](docs/assets/crop.png)

### Colour and thickness

The colour dropdown opens a palette of 15 colours. The thickness dropdown holds a slider from 2 to 24 px that shows its value. Text size follows the slider. Both apply to the selected annotation, and to new ones.

![Colour palette open](docs/assets/colors.png)

### Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) | Undo / redo |
| `Ctrl+Shift+C` | Copy image |
| `Ctrl+S` | Save as |
| `Ctrl+0` / `Ctrl+1` / `Ctrl++` / `Ctrl+-` | Fit / 100% / zoom in / zoom out |
| `Esc` (with the palette open) | Close the palette only |
| Mouse wheel | Pan. `Ctrl` + wheel zooms. Middle button or `Space` + drag also pans. |

## Requirements

- GNOME Shell 45 to 51.
- `gjs` (the editor runs in its own process).
- GTK 4.10 or newer and WebKitGTK 6.0.
- For the install script: `python3`, `glib-compile-schemas` (from `glib2`), `unzip`.

## Installation

```bash
git clone https://github.com/ThiagoAciole/screenshot-draw.git
cd screenshot-draw
./install.sh
gnome-extensions enable screenshot-draw@thiagoac.io
```

Then reload GNOME Shell (Wayland: log out and back in; X11: `Alt+F2`, `r`).

`install.sh` builds the package with `package.sh`, copies it to `~/.local/share/gnome-shell/extensions/` and registers the editor's desktop entry and icon.

To build the package without installing, run `./package.sh`. It writes `screenshot-draw@thiagoac.io.shell-extension.zip`.

### Choosing the screenshots folder

Open the extension's preferences to pick the folder to watch. If none is set, the extension looks for `Pictures/Screenshots` (or `Capturas de pantalla` / `Capturas`) and then falls back to `Pictures`.

## Privacy

- The editor page has no network access: its Content Security Policy sets `connect-src 'none'`, and it loads no remote code.
- Everything the extension reads or writes is a local file in the folder you chose.
- Fabric.js 5.3 (MIT) is bundled in `extension/editor/ui/assets/`, so nothing is fetched at runtime.

## How it works

Two processes: the extension runs inside GNOME Shell and only watches the screenshots folder. The editor runs in its own `gjs` process, because GTK and WebKit must stay out of the Shell.

```text
extension/
  extension.js            watches the screenshots folder, starts one editor per capture
  prefs.js                folder setting (libadwaita preferences page)
  schemas/                GSettings schema
  editor/main.js          GTK 4 window + WebKit view, navigation policy
  editor/lib/
    bridge.js             validates messages from the page; save, copy, close
    host.js               clipboard, save dialog, window
    image-format.js       PNG/JPEG detection, data-URL validation
    fs.js                 atomic file write
  editor/ui/
    index.html            the page loaded in WebKit
    styles/               design tokens and app styles
    js/editor.js          Fabric.js canvas, zoom and pan, tools, crop, export
    js/toolbar.js         renders the toolbar and reports actions
    js/history.js         undo/redo over document snapshots
    js/image-ops.js       crop and hide on the pixels
    js/options.js         colours, thicknesses, hide modes
    js/components/        icons (Adwaita, Lucide and hand-made)
    assets/               Fabric.js and icon files, see assets/icons/ATTRIBUTION.md
```

Key rules:

- Annotations are stored in **image pixels**. Zoom and pan change only the view, so copies and saves are always at the capture's native resolution.
- Hide and crop write into the base image. Undo keeps earlier versions of the image in memory only while the editor is open.
- The editor reports each file it saves, so the watcher never reopens the editor's own output.

## Development

Icons are generated, so regenerate instead of editing them by hand:

- `tools/build-icons.js` builds `components/icon-set.js` from the Adwaita and Lucide icons.
- `tools/build-custom-icons.js` builds `components/icon-custom.js` from the SVGs in `docs/icones/`.

## Tests

```bash
tests/run-all.sh
```

- `tests/check-syntax.sh`: syntax of every JavaScript module and the GSettings schema.
- `tests/native/native-tests.js`: bridge validation, save and copy with a fake host, real file writes.
- `tests/extension/monitor-tests.js`: the folder watcher with the real `extension.js`.
- `tests/ui/e2e.js`: the editor page in Chromium with real mouse and keyboard events. It checks the exported pixels, not only the state. Needs `PLAYWRIGHT_CORE` (path to `playwright-core`) and `CHROME_PATH` (default `/usr/bin/google-chrome`); without them this step is skipped.

The tests do not start GNOME Shell or the GTK window. Check a real session by hand before a release: take a screenshot, confirm the editor opens, then try copy, save and the hide tool.

The screenshots in `docs/assets/` were generated from the editor page in Chromium with a neutral sample capture.

## Version history

The previous full editor (with OCR, contextual toolbars, a GTK 3 fallback and more shapes) is kept on the `versao-full` branch.

## Known limitations

- Tested on GTK 4 + WebKitGTK 6. The GTK window has not been checked on every GNOME version.
- Hide with *Pixelar* is not a guarantee of secrecy for passwords or tokens. Use *Preto* for those.
- No OCR in this version.

## Credits

- Icons: Adwaita (LGPL-3.0 / CC-BY-SA-3.0) and Lucide (ISC). See `extension/editor/ui/assets/icons/ATTRIBUTION.md`.
- Fabric.js 5.3 (MIT).

## License

No license has been specified yet. Add a `LICENSE` file and update this section when one is chosen.
