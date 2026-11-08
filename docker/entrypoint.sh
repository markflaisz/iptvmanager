#!/bin/sh
# ---------------------------------------------------------------------------
# Entrypoint: rootként elvégzi a /data jogosultság-beállítását (ha szükséges),
# majd az alkalmazást nem-root "app" felhasználóként indítja.
# Ez megoldja a hosztról mountolt (bind) adatkönyvtár jogosultság-problémáját.
# ---------------------------------------------------------------------------
set -e

DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"

TEMPLATE_DIR="${DATA_TEMPLATE_DIR:-/app/data-template}"
HAS_DATA="$(find "$DATA_DIR" -mindepth 1 -maxdepth 1 ! -name 'lost+found' -print -quit 2>/dev/null || true)"
HAS_TEMPLATE="$(find "$TEMPLATE_DIR" -mindepth 1 -maxdepth 1 ! -name '.keep' -print -quit 2>/dev/null || true)"
if [ -z "$HAS_DATA" ] && [ -n "$HAS_TEMPLATE" ]; then
  cp -a "$TEMPLATE_DIR"/. "$DATA_DIR"/
fi

CURRENT_OWNER="$(stat -c '%u' "$DATA_DIR" 2>/dev/null || echo -1)"
APP_UID="$(id -u app)"
if [ "$CURRENT_OWNER" != "$APP_UID" ]; then
  chown -R "$APP_UID:$(id -g app)" "$DATA_DIR" 2>/dev/null || true
fi

exec su-exec "${APP_UID}:$(id -g app)" "$@"
