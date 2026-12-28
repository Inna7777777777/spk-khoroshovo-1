#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE_DIR="$ROOT/apps/web/public/images"
command -v cwebp >/dev/null 2>&1 || { echo "WebP generation requires cwebp (Debian/Ubuntu package: webp)." >&2; exit 1; }
convert() {
  local source="$1" target="$2" width="${3:-0}"
  test -s "$IMAGE_DIR/$source" || { echo "Missing WebP source: $source" >&2; exit 1; }
  if [[ "$width" == 0 ]]; then cwebp -quiet -q 84 -m 6 "$IMAGE_DIR/$source" -o "$IMAGE_DIR/$target"
  else cwebp -quiet -q 84 -m 6 -resize "$width" 0 "$IMAGE_DIR/$source" -o "$IMAGE_DIR/$target"; fi
  test -s "$IMAGE_DIR/$target" || { echo "WebP conversion failed: $target" >&2; exit 1; }
  echo "WEBP_GENERATED $target"
}
# The original PNG/WebP sources are not modified; PNG files remain fallbacks.
# Keep the full-size web logo under 100 KB; PNG remains the compatibility fallback.
cwebp -quiet -q 82 -m 6 -size 100000 "$IMAGE_DIR/logo-khoroshovo-1.png" -o "$IMAGE_DIR/logo-khoroshovo-1.webp"
test -s "$IMAGE_DIR/logo-khoroshovo-1.webp" || { echo "Logo WebP conversion failed." >&2; exit 1; }
logo_bytes="$(wc -c < "$IMAGE_DIR/logo-khoroshovo-1.webp")"
test "$logo_bytes" -le 102400 || { echo "Logo WebP exceeds 100 KiB: $logo_bytes bytes" >&2; exit 1; }
echo "WEBP_GENERATED logo-khoroshovo-1.webp ($logo_bytes bytes)"
convert logo-khoroshovo-1.png logo-khoroshovo-1-256.webp 256
convert territory-plan.png territory-plan.webp
convert territory-plan.png territory-plan-800.webp 800
convert topo-plan.png topo-plan.webp
convert topo-plan.png topo-plan-800.webp 800
convert Cartina.png Cartina.webp
convert Cartina.png Cartina-800.webp 800
convert meadow-bright.webp meadow-bright-800.webp 800
convert meadow-bright.webp meadow-bright-480.webp 480

# Keep a browser-safe PNG fallback for the original WebP-only landscape asset.
command -v dwebp >/dev/null 2>&1 || { echo "PNG fallback generation requires dwebp (provided by the webp package)." >&2; exit 1; }
dwebp -quiet "$IMAGE_DIR/meadow-bright.webp" -o "$IMAGE_DIR/meadow-bright.png"
test -s "$IMAGE_DIR/meadow-bright.png" || { echo "Meadow PNG fallback generation failed." >&2; exit 1; }
echo "PNG_FALLBACK_GENERATED meadow-bright.png"
