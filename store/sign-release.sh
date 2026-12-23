#!/bin/sh
# Signs a waiting release with Tilly's permanent key and publishes it. For when the signing secrets aren't on GitHub:
# the key stays on this computer. The Android workflow leaves such a release as a draft holding tilly-unsigned.apk.
#
#   sh store/sign-release.sh v3.0.0 path/to/tilly-release.jks path/to/password-file
#
# Needs gh (signed in), curl, and apksigner and zipalign (from the Android SDK, or: apt install apksigner zipalign).
set -eu
TAG=$1 KEY=$2 PASS=$3
REPO=TANISHQ-IS-AWESOME/family-spending
# the certificate of Tilly's permanent key. Anything else must never go out as Tilly.
CERT=9ded9bc5f28089302ea4c96b380faea90a4f490ac9c866c5d36464efe5cebb17
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

ID=$(gh api "repos/$REPO/releases" --jq "map(select(.tag_name == \"$TAG\"))[0].id // empty")
[ -n "$ID" ] || { echo "There's no release or draft called $TAG."; exit 1; }
ASSET=$(gh api "repos/$REPO/releases/$ID" --jq '.assets | map(select(.name == "tilly-unsigned.apk"))[0].id // empty')
[ -n "$ASSET" ] || { echo "$TAG has no tilly-unsigned.apk to sign."; exit 1; }
gh api -H 'Accept: application/octet-stream' "repos/$REPO/releases/assets/$ASSET" > "$WORK/unsigned.apk"

# Android needs the files inside lined up a certain way. The build does it already, so this is only a safety net.
if zipalign -c -p 4 "$WORK/unsigned.apk"; then cp "$WORK/unsigned.apk" "$WORK/aligned.apk"; else zipalign -p 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"; fi
apksigner sign --ks "$KEY" --ks-key-alias tilly --ks-pass "file:$PASS" --out "$WORK/tilly.apk" "$WORK/aligned.apk"
apksigner verify --print-certs "$WORK/tilly.apk" > "$WORK/certs"
grep -qi "SHA-256 digest: $CERT" "$WORK/certs" || { echo "That isn't Tilly's key, so nothing was published."; exit 1; }
echo "Signed with Tilly's key."

UPLOAD=$(gh api "repos/$REPO/releases/$ID" --jq '.upload_url | sub("\\{.*"; "")')
gh api -X POST -H 'Content-Type: application/vnd.android.package-archive' --input "$WORK/tilly.apk" "$UPLOAD?name=tilly.apk" --jq '"Uploaded " + .name + ", " + (.size | tostring) + " bytes"'
gh api -X DELETE "repos/$REPO/releases/assets/$ASSET"
gh api -X PATCH "repos/$REPO/releases/$ID" -F draft=false -f make_latest=true --jq '"Published " + .html_url'
