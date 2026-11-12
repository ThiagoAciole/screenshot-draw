#!/bin/bash
# Builds the extension package for extensions.gnome.org or local installation.
# Every runtime file is listed explicitly and checked before the archive is written,
# so a missing file fails the build instead of producing a broken package.
set -euo pipefail
cd "$(dirname "$0")"

UUID=$(python3 -c 'import json; print(json.load(open("extension/metadata.json"))["uuid"])')
OUTPUT="$UUID.shell-extension.zip"

echo "Building $OUTPUT"
glib-compile-schemas --strict --dry-run extension/schemas/

python3 - "$OUTPUT" <<'PY'
import os
import sys
import zipfile

output = sys.argv[1]
ext = "extension"
required = [
    "extension.js",
    "prefs.js",
    "metadata.json",
    "schemas/org.gnome.shell.extensions.screenshot-draw.gschema.xml",
    "editor/main.js",
    "editor/lib/bridge.js",
    "editor/lib/host.js",
    "editor/lib/image-format.js",
    "editor/lib/fs.js",
    "editor/ui/index.html",
    "editor/ui/styles/tokens.css",
    "editor/ui/styles/app.css",
    "editor/ui/js/main.js",
    "editor/ui/js/bridge.js",
    "editor/ui/js/editor.js",
    "editor/ui/js/history.js",
    "editor/ui/js/image-ops.js",
    "editor/ui/js/options.js",
    "editor/ui/js/toast.js",
    "editor/ui/js/toolbar.js",
    "editor/ui/js/components/icons.js",
    "editor/ui/js/components/icon-set.js",
    "editor/ui/assets/fabric.min.js",
]
missing = [f for f in required if not os.path.isfile(os.path.join(ext, f))]
if missing:
    sys.exit("Missing files, package not written:\n  " + "\n  ".join(missing))

files = []
for f in required:
    files.append(f)
# Every file under the UI and editor folders ships, so new modules are never left out.
for folder in ["editor", "schemas"]:
    for root, dirs, names in os.walk(os.path.join(ext, folder)):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for name in names:
            if name.endswith((".pyc", ".DS_Store")):
                continue
            rel = os.path.relpath(os.path.join(root, name), ext)
            if rel not in files:
                files.append(rel)
if os.path.isfile("LICENSE"):
    files.append("LICENSE")
else:
    print("note: no LICENSE file at the repository root; none packaged")

with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
    for rel in sorted(set(files)):
        source = "LICENSE" if rel == "LICENSE" else os.path.join(ext, rel)
        archive.write(source, rel)

with zipfile.ZipFile(output) as archive:
    names = archive.namelist()
print(f"Wrote {output} with {len(names)} files")
PY

echo "Contents:"
python3 -m zipfile -l "$OUTPUT" | awk 'NR>1 {print "  " $1}'
