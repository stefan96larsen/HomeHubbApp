#!/usr/bin/env sh
# Renders the Homie app icons in public/icons/ from the sources in docs/brand/.
# Needs rsvg-convert (librsvg). Run it after changing an icon source and commit the PNGs.
set -e
cd "$(dirname "$0")/.."
B=docs/brand
O=public/icons
rsvg-convert -w 512 -h 512 "$B/homie-icon.svg" -o "$O/icon-512.png"
rsvg-convert -w 192 -h 192 "$B/homie-icon.svg" -o "$O/icon-192.png"
rsvg-convert -w 180 -h 180 "$B/homie-icon.svg" -o "$O/apple-touch-icon.png"
rsvg-convert -w 512 -h 512 "$B/homie-icon-maskable.svg" -o "$O/icon-maskable-512.png"
rsvg-convert -w 64 -h 64 "$B/homie-favicon.svg" -o "$O/favicon.png"
