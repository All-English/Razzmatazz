#!/bin/sh
set -e

# Replace __RAZZIA_APP_DOMAIN__ placeholders if APP_DOMAIN environment variable is set
if [ -n "$APP_DOMAIN" ]; then
  # Strip trailing slashes if present
  CLEAN_URL=$(printf '%s' "$APP_DOMAIN" | sed 's|/*$||')
  # Extract scheme (e.g. http or https) without failing under set -e when omitted
  case "$CLEAN_URL" in
    *://*)
      SCHEME=${CLEAN_URL%%://*}
      ;;
    *)
      SCHEME="https"
      CLEAN_URL="https://${CLEAN_URL}"
      ;;
  esac
  # Extract host (without scheme or path) for wildcard matching
  HOST=${CLEAN_URL#*://}
  HOST=${HOST%%/*}

  echo "🔧 Configuring PWA for APP_DOMAIN: ${CLEAN_URL} (Host: ${HOST}, Scheme: ${SCHEME})"

  # Replace main origin
  if [ -f /app/web/manifest.webmanifest ]; then
    sed -i "s|https://__RAZZIA_APP_DOMAIN__|${CLEAN_URL}|g" /app/web/manifest.webmanifest
    sed -i "s|https://\*.__RAZZIA_APP_DOMAIN__|${SCHEME}://\*.${HOST}|g" /app/web/manifest.webmanifest
  fi

  # Replace in origin association file
  if [ -f /app/web/.well-known/web-app-origin-association ]; then
    sed -i "s|https://__RAZZIA_APP_DOMAIN__|${CLEAN_URL}|g" /app/web/.well-known/web-app-origin-association
  fi
else
  echo "⚠️ APP_DOMAIN environment variable not set. PWA deep-linking will default to placeholders."
fi

# Run the CMD
exec "$@"
