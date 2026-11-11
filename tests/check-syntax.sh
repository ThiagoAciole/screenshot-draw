#!/bin/bash
# Parses every JavaScript module in the extension. Syntax only: GNOME and GI imports are not loaded here.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
status=0
while IFS= read -r -d '' file; do
    copy="$TMP/$(echo "$file" | tr '/' '_').mjs"
    cp "$file" "$copy"
    if node --check "$copy" 2>/dev/null; then
        echo "ok    $file"
    else
        echo "FAIL  $file"
        status=1
    fi
done < <(find extension -name '*.js' -not -path '*/assets/*' -print0)
glib-compile-schemas --strict --dry-run extension/schemas/ && echo "ok    schema"
exit $status
