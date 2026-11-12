#!/bin/bash
# Installs the extension for the current user from the package built by package.sh.
set -euo pipefail
cd "$(dirname "$0")"

UUID=$(python3 -c 'import json; print(json.load(open("extension/metadata.json"))["uuid"])')
VERSION=$(python3 -c 'import json; print(json.load(open("extension/metadata.json")).get("version-name", "unknown"))')
ZIP="$UUID.shell-extension.zip"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

echo "Installing $UUID version $VERSION"
./package.sh

if [ -d "$DEST" ]; then
    echo "Removing previous installation at $DEST"
    rm -rf "$DEST"
fi
mkdir -p "$DEST"
unzip -q "$ZIP" -d "$DEST"
glib-compile-schemas "$DEST/schemas/"
rm -f "$ZIP"

# The editor is a separate app: its window and dock icon come from a desktop entry
# whose name matches the editor's application id, plus the icon in the icon theme.
EDITOR_APP_ID="org.gnome.shell.extensions.screenshotDraw.editor"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
ICON_DIR="$DATA_HOME/icons/hicolor/512x512/apps"
APPS_DIR="$DATA_HOME/applications"
mkdir -p "$ICON_DIR" "$APPS_DIR"
cp screenshot-draw-icon.png "$ICON_DIR/$EDITOR_APP_ID.png"
cat > "$APPS_DIR/$EDITOR_APP_ID.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Screenshot Draw
Comment=Annotate screenshots
Icon=$EDITOR_APP_ID
StartupWMClass=$EDITOR_APP_ID
NoDisplay=true
Categories=Graphics;
EOF
gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
update-desktop-database "$APPS_DIR" 2>/dev/null || true

echo "Installed to $DEST"
echo "Restart GNOME Shell (Wayland: log out and back in; X11: Alt+F2, r)."
gnome-extensions enable "$UUID" 2>/dev/null || echo "Enable it with: gnome-extensions enable $UUID"
