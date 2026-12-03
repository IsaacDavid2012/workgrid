#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-$(node -p "require('$ROOT_DIR/package.json').version")}"
BUILD_DIR="$ROOT_DIR/dist/deb-build"
APT_DIR="$ROOT_DIR/dist/apt"
POOL_DIR="$APT_DIR/pool/main"
DEB_NAME="workgrid_${VERSION}_all.deb"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR" "$POOL_DIR"

cp -a "$ROOT_DIR/packaging/deb/." "$BUILD_DIR/"

# Inject version into control file
sed -i "s/__VERSION__/${VERSION}/g" "$BUILD_DIR/DEBIAN/control"

# Enforce Debian-required file permissions
chmod 0755 "$BUILD_DIR/DEBIAN/postinst" "$BUILD_DIR/DEBIAN/prerm" "$BUILD_DIR/DEBIAN/postrm"
chmod 0755 "$BUILD_DIR/usr/bin/workgrid"
chmod 0644 "$BUILD_DIR/DEBIAN/control" "$BUILD_DIR/etc/systemd/system/workgrid.service"

dpkg-deb --build --root-owner-group "$BUILD_DIR" "$POOL_DIR/$DEB_NAME"

# Build flat APT repository metadata (Packages, Packages.gz, Release)
(
  cd "$APT_DIR"
  dpkg-scanpackages --multiversion pool/main > Packages
  gzip -9c Packages > Packages.gz
  cat > Release <<EOF
Origin: WorkGrid Private APT
Label: WorkGrid
Suite: stable
Codename: stable
Architectures: all amd64 arm64
Components: main
Description: Private locked APT repository for WorkGrid
Date: $(date -Ru)
MD5Sum:
 $(md5sum Packages | awk '{print $1}') $(wc -c < Packages) Packages
 $(md5sum Packages.gz | awk '{print $1}') $(wc -c < Packages.gz) Packages.gz
SHA256:
 $(sha256sum Packages | awk '{print $1}') $(wc -c < Packages) Packages
 $(sha256sum Packages.gz | awk '{print $1}') $(wc -c < Packages.gz) Packages.gz
EOF
)

echo ""
echo "Built Debian package: $POOL_DIR/$DEB_NAME"
echo "APT repository ready: $APT_DIR"
