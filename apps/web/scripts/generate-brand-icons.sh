#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUBLIC="$ROOT/public"
SOURCE="$PUBLIC/images/logo-khoroshovo-1.png"
command -v convert >/dev/null 2>&1 || { echo "ImageMagick (convert) is required to generate SPK brand icons" >&2; exit 1; }
test -s "$SOURCE" || { echo "Official source logo is missing: $SOURCE" >&2; exit 1; }
# Generate optimized WebP variants and guaranteed PNG fallbacks before the web build.
bash "$ROOT/../../scripts/generate-public-webp.sh"
cp "$SOURCE" "$PUBLIC/logo.png"
for size in 16 32 48 180 192 512; do
  convert "$SOURCE" -auto-orient -resize "${size}x${size}" -gravity center -background none -extent "${size}x${size}" -strip "PNG32:$PUBLIC/.spk-icon-${size}.png"
done
mv "$PUBLIC/.spk-icon-16.png" "$PUBLIC/favicon-16x16.png"
mv "$PUBLIC/.spk-icon-32.png" "$PUBLIC/favicon-32x32.png"
mv "$PUBLIC/.spk-icon-48.png" "$PUBLIC/favicon-48x48.png"
mv "$PUBLIC/.spk-icon-180.png" "$PUBLIC/apple-touch-icon.png"
mv "$PUBLIC/.spk-icon-192.png" "$PUBLIC/android-chrome-192x192.png"
mv "$PUBLIC/.spk-icon-512.png" "$PUBLIC/android-chrome-512x512.png"
cp "$PUBLIC/android-chrome-512x512.png" "$PUBLIC/favicon.png"
convert "$PUBLIC/favicon-16x16.png" "$PUBLIC/favicon-32x32.png" "$PUBLIC/favicon-48x48.png" "$PUBLIC/favicon.ico"
cat > "$PUBLIC/favicon.svg" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <circle cx="32" cy="32" r="30" fill="#0A3D42" stroke="#D4A03C" stroke-width="3"/>
  <image href="images/logo-khoroshovo-1.png" x="5" y="5" width="54" height="54" preserveAspectRatio="xMidYMid meet"/>
</svg>
SVG
test -s "$PUBLIC/og-cover.svg" || { echo "Open Graph source image is missing" >&2; exit 1; }
command -v rsvg-convert >/dev/null 2>&1 || { echo "librsvg2-bin (rsvg-convert) is required for the Open Graph PNG" >&2; exit 1; }
rsvg-convert -w 1200 -h 630 -o "$PUBLIC/og-cover.png" "$PUBLIC/og-cover.svg"
echo "SPK_BRAND_ICONS_GENERATED from $SOURCE"
