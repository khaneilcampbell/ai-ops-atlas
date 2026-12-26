# Atlas cloud runtime worker. node:22-alpine is multi-arch, so it builds natively on the Ampere (ARM64) or the AMD Micro (x86) VM.
# No npm dependencies: only Node's own modules.
FROM node:22-alpine
WORKDIR /app
COPY ops/oracle-runtime/worker/ ./
USER node
ENV NODE_ENV=production
# Build identity (ATLAS-RUNTIME-001): the commit and UTC time this image was built from, passed in by the VM's
# service (host/atlas-runtime.service). Declared last so a new commit never rebuilds the layers above.
ARG ATLAS_BUILD_COMMIT=unknown
ARG ATLAS_BUILD_TIME=unknown
ENV ATLAS_BUILD_COMMIT=$ATLAS_BUILD_COMMIT \
    ATLAS_BUILD_TIME=$ATLAS_BUILD_TIME
CMD ["node", "worker.mjs"]
