#!/bin/sh
# Prints the ready-made worker image's tag for a checkout: <variant>-<key>, where the key hashes exactly the
# files the worker image is built from (git's own blob ids), so the same code always has the same tag, whichever
# commit it is on. Used by both sides, so they can't disagree: .github/workflows/worker-image.yml (building) and
# host/prepare-image.sh on the VM (pulling). Usage: image-key.sh <repo dir> <Dockerfile path>
set -eu
repo="$1"
dockerfile="$2"
case "$dockerfile" in
  ops/oracle-runtime/worker/Dockerfile) variant=base ;;
  ops/oracle-runtime/worker/Dockerfile.crew) variant=crew ;;
  *) echo "image-key: no ready-made image for $dockerfile" >&2; exit 2 ;;
esac
key="$(git -C "$repo" ls-tree -r HEAD -- ops/oracle-runtime/worker ops/crew-runtime/requirements.txt ops/crew-runtime/atlas_crew | sha256sum | cut -c1-32)"
echo "$variant-$key"
