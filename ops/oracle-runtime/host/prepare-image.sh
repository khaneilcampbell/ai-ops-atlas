#!/bin/sh
# Gets the worker image ready before the service starts (ATLAS-RUNTIME-002, Khaneil 2026-12-30: faster rebuilds).
# First choice: the ready-made image GitHub built from the same files (.github/workflows/worker-image.yml), checked
# against its label so a wrong image is never run. Otherwise, as before: build it here from the clone. A missing,
# private or unreachable image only costs time; the worker never runs anything but this checkout's code.
# Reads ATLAS_WORKER_DOCKERFILE from /etc/atlas/runtime.conf (the service's EnvironmentFile).
set -u
src=/opt/atlas/src
here="$src/ops/oracle-runtime"
image="${ATLAS_WORKER_IMAGE_REPO:-ghcr.io/khaneilcampbell/atlas-runtime-worker}"
dockerfile="${ATLAS_WORKER_DOCKERFILE:-ops/oracle-runtime/worker/Dockerfile}"
export ATLAS_BUILD_COMMIT="$(git -C "$src" rev-parse HEAD)"
export ATLAS_BUILD_TIME="$(date -u +%Y%m%dT%H%MZ)"
cd "$here" || exit 1
install -d -m 0755 /run/atlas
printf 'ATLAS_BUILD_COMMIT=%s\nATLAS_BUILD_TIME=%s\n' "$ATLAS_BUILD_COMMIT" "$ATLAS_BUILD_TIME" > /run/atlas/build.env

if tag="$(sh "$here/host/image-key.sh" "$src" "$dockerfile")"; then
  if timeout 600 docker pull --quiet "$image:$tag" >/dev/null 2>&1; then
    label="$(docker image inspect --format '{{ index .Config.Labels "org.atlas.worker-inputs" }}' "$image:$tag" 2>/dev/null)"
    if [ "$label" = "$tag" ]; then
      docker tag "$image:$tag" atlas-runtime-worker:local
      echo "atlas-runtime: using ready-made image $image:$tag"
      exit 0
    fi
    echo "atlas-runtime: $image:$tag has label '$label', not '$tag'; building here instead" >&2
    docker image rm "$image:$tag" >/dev/null 2>&1 || true
  else
    echo "atlas-runtime: no ready-made image $image:$tag; building here" >&2
  fi
fi
exec /usr/bin/docker compose -f compose.yaml build --pull
