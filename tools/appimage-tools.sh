#!/usr/bin/env bash
# Puts the programs that pack the AppImage where Tauri looks for them, each at a
# fixed version and checked against a known fingerprint. Without this Tauri
# downloads them itself, unchecked, and one from a release that keeps changing.
#
# When Tauri is updated, compare the names and addresses with its
# crates/tauri-bundler/src/bundle/linux/appimage/linuxdeploy.rs.
set -euo pipefail

cache="${XDG_CACHE_HOME:-$HOME/.cache}/tauri"
github=https://github.com

get() { # where it goes, fingerprint, address
  mkdir -p "$(dirname "$1")"
  curl --proto '=https' --tlsv1.2 -sSfL --retry 3 -o "$1.part" "$3"
  echo "$2  $1.part" | sha256sum --check --quiet
  chmod +x "$1.part"
  mv "$1.part" "$1"
}

get "$cache/AppRun-x86_64" \
  f30140a43a0a59e46db21bdefdf749b9e9f2c6946e92afabbacf98b8ae73fb4f \
  "$github/tauri-apps/binary-releases/releases/download/apprun-old/AppRun-x86_64"
get "$cache/linuxdeploy-07333c6-x86_64/linuxdeploy-07333c6-x86_64.AppImage" \
  36a2d7e274d12e1050d0e9ecfe11d339ed54720b2bec464c286d53f8b07f5c62 \
  "$github/tauri-apps/binary-releases/releases/download/linuxdeploy-07333c6/linuxdeploy-x86_64.AppImage"
get "$cache/linuxdeploy-plugin-appimage-x86_64/linuxdeploy-plugin-appimage.AppImage" \
  992d502a248e14ab185448ddf6f6e7d25558cb84d4623c354c3af350c25fccb3 \
  "$github/linuxdeploy/linuxdeploy-plugin-appimage/releases/download/1-alpha-20250213-1/linuxdeploy-plugin-appimage-x86_64.AppImage"
# The first code of the finished AppImage. The plugin takes it from LDAI_RUNTIME_FILE.
get "$cache/runtime-x86_64" \
  2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d \
  "$github/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64"
echo "$cache/runtime-x86_64"
