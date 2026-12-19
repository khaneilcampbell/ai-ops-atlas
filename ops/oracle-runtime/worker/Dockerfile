# Atlas cloud runtime worker. node:22-alpine is multi-arch, so it builds natively on the Ampere (ARM64) or the AMD Micro (x86) VM.
# No npm dependencies: only Node's own modules.
FROM node:22-alpine
WORKDIR /app
COPY ops/oracle-runtime/worker/ ./
USER node
ENV NODE_ENV=production
CMD ["node", "worker.mjs"]
