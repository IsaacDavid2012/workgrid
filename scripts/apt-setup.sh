#!/usr/bin/env bash
set -euo pipefail

# Configures APT on Ubuntu/Debian to authenticate against your locked private WorkGrid APT repo
# and installs `workgrid` (including Docker auto-install).
#
# Usage:
#   sudo WG_APT_URL="http://127.0.0.1:8787" WG_APT_TOKEN="wgapt_..." ./scripts/apt-setup.sh

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run with sudo." >&2
  exit 1
fi

APT_URL="${WG_APT_URL:-http://127.0.0.1:8787}"
APT_TOKEN="${WG_APT_TOKEN:-}"

if [ -z "$APT_TOKEN" ]; then
  echo "ERROR: WG_APT_TOKEN is required (this APT repo is locked)." >&2
  exit 1
fi

# Enforce HTTPS for non-loopback APT servers unless explicitly opted-in for LAN testing
if [[ "$APT_URL" == http://* ]] && [[ "$APT_URL" != http://127.0.0.1* ]] && [[ "$APT_URL" != http://localhost* ]]; then
  if [ "${WG_ALLOW_INSECURE_HTTP:-0}" != "1" ]; then
    echo "ERROR: Refusing plaintext HTTP for non-loopback APT repo ($APT_URL). Use https:// or set WG_ALLOW_INSECURE_HTTP=1 for local LAN testing." >&2
    exit 1
  fi
fi

# Extract host[:port] for /etc/apt/auth.conf.d/
MACHINE="$(echo "$APT_URL" | sed -E 's|^https?://||; s|/.*$||')"

mkdir -p /etc/apt/auth.conf.d /etc/apt/sources.list.d
cat > /etc/apt/auth.conf.d/workgrid.conf <<EOF
machine ${MACHINE}
login workgrid
password ${APT_TOKEN}
EOF
chmod 600 /etc/apt/auth.conf.d/workgrid.conf

cat > /etc/apt/sources.list.d/workgrid.list <<EOF
deb [trusted=yes] ${APT_URL} ./
EOF
chmod 644 /etc/apt/sources.list.d/workgrid.list

apt-get update -o Dir::Etc::sourcelist="sources.list.d/workgrid.list" -o Dir::Etc::sourceparts="-" -o APT::Get::List-Cleanup="0"
apt-get install -y workgrid
