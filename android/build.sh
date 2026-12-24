#!/bin/bash
# Builds the Android app with the Android SDK's own tools, on Linux or in Git Bash: build.sh <out.apk> <version code> <keystore> <alias> [debug]
# The keystore's password is in KEY_PASSWORD. "debug" lets the tests look inside the page.
set -euo pipefail
win=; command -v cygpath > /dev/null && win=1; p() { if [ $win ]; then cygpath -m "$1"; else echo "$1"; fi; }
out=$(p "$(realpath -m "$1")") code=$2 store=$(p "$(realpath "$3")") alias=$4 bat=${win:+.bat}
cd "$(dirname "$0")"
sdk=$(p "$ANDROID_HOME"); tools=$(ls -d "$sdk"/build-tools/3[5-9]* | grep -v -- -rc | sort -V | tail -1)
jar=$(ls "$sdk"/platforms/android-3[5-9]*/android.jar | sort -V | head -1)
work=$(p "$(mktemp -d)"); trap 'rm -rf "$work"' EXIT; mkdir "$work/gen" "$work/classes"
"$tools/aapt2" compile --dir res -o "$work/res.zip"
"$tools/aapt2" link -o "$work/app.apk" -I "$jar" --manifest AndroidManifest.xml --java "$work/gen" --min-sdk-version 26 --target-sdk-version 35 \
  --version-code "$code" --version-name "1.$code" ${5:+--debug-mode} "$work/res.zip"
javac -Xlint:-options -Xlint:-deprecation --release 17 -cp "$jar" -d "$work/classes" $(find src "$work/gen" -name '*.java')
(cd "$work/classes" && jar cf ../own.jar .)
java -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$jar" --output "$work" "$work/own.jar"
(cd "$work" && jar uf app.apk classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
"$tools/apksigner$bat" sign --ks "$store" --ks-key-alias "$alias" --ks-pass env:KEY_PASSWORD --out "$out" "$work/aligned.apk"
"$tools/apksigner$bat" verify --print-certs "$out"
