#!/bin/bash
# Runs every automated check that works without a GNOME Shell session.
# UI tests need Chromium + playwright-core: set CHROME_PATH and PLAYWRIGHT_CORE (see tests/ui/e2e.js).
set -uo pipefail
cd "$(dirname "$0")/.."
status=0

echo "== Syntax and schema";        bash tests/check-syntax.sh || status=1
echo "== Native bridge (GJS)";      gjs -m tests/native/native-tests.js || status=1
echo "== Screenshot watcher";       gjs -m tests/extension/monitor-tests.js || status=1
if [ -n "${PLAYWRIGHT_CORE:-}" ] || node -e 'require.resolve("playwright-core")' 2>/dev/null; then
    echo "== Editor UI (Chromium)"; node tests/ui/e2e.js || status=1
else
    echo "== Editor UI (Chromium): SKIPPED — install playwright-core or set PLAYWRIGHT_CORE"
fi

if [ $status -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; fi
exit $status
