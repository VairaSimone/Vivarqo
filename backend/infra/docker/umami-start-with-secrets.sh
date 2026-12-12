#!/bin/sh
set -eu

: "${UMAMI_DATABASE_HOST:?UMAMI_DATABASE_HOST is required}"
: "${UMAMI_DATABASE_PORT:?UMAMI_DATABASE_PORT is required}"
: "${UMAMI_DATABASE_NAME:?UMAMI_DATABASE_NAME is required}"
: "${UMAMI_DATABASE_USER:?UMAMI_DATABASE_USER is required}"
: "${UMAMI_DATABASE_PASSWORD_FILE:?UMAMI_DATABASE_PASSWORD_FILE is required}"
: "${UMAMI_APP_SECRET_FILE:?UMAMI_APP_SECRET_FILE is required}"

case "$UMAMI_DATABASE_NAME" in
  ""|*[!A-Za-z0-9_]*)
    echo "Umami database name must contain only letters, digits or underscores." >&2
    exit 2
    ;;
esac
case "$UMAMI_DATABASE_USER" in
  ""|*[!A-Za-z0-9_]*)
    echo "Umami database role must contain only letters, digits or underscores." >&2
    exit 2
    ;;
esac

[ -r "$UMAMI_DATABASE_PASSWORD_FILE" ] && [ -r "$UMAMI_APP_SECRET_FILE" ] || {
  echo "An Umami secret file is missing or unreadable." >&2
  exit 2
}

umami_database_password="$(cat "$UMAMI_DATABASE_PASSWORD_FILE")"
umami_app_secret="$(cat "$UMAMI_APP_SECRET_FILE")"
[ -n "$umami_database_password" ] && [ -n "$umami_app_secret" ] || {
  echo "An Umami secret file is empty." >&2
  exit 2
}

export DATABASE_URL="postgresql://$UMAMI_DATABASE_USER:$umami_database_password@$UMAMI_DATABASE_HOST:$UMAMI_DATABASE_PORT/$UMAMI_DATABASE_NAME"
export APP_SECRET="$umami_app_secret"
unset umami_database_password umami_app_secret

exec sh /app/scripts/start-docker.sh
