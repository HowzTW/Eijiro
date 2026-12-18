#!/bin/sh
set -eu
cd "$(dirname "$0")"
out="$PWD/build"
app="$out/NeoMeter.app"
mkdir -p "$app/Contents/MacOS"
plutil -lint Info.plist
cp Info.plist "$app/Contents/Info.plist"
xcrun clang -Os -c Sources/Meter.c -o "$out/Meter.o"
xcrun swiftc -Osize -module-cache-path "$out/cache" \
  -import-objc-header Sources/Meter.h Sources/Meter.swift "$out/Meter.o" \
  -o "$app/Contents/MacOS/NeoMeter"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
printf '已完成編譯與本機簽章 %s\n' "$app"
