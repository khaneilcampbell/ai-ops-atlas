#!/usr/bin/env bash
# Reads ATLAS_RUNTIME_TOKEN from Oracle Vault with the VM's own identity and writes it to a root-only file in
# /run (memory, gone at reboot). Refuses the placeholder the stack created, so the worker never starts
# without a real key. Run by atlas-runtime.service before every start.
set -euo pipefail
. /etc/atlas/runtime.conf

out=/run/atlas/worker.env
install -d -m 0700 /run/atlas

value="$(oci secrets secret-bundle get --auth instance_principal --secret-id "$ATLAS_RUNTIME_SECRET_ID" \
  --query 'data."secret-bundle-content".content' --raw-output | base64 -d)"

if [ "${#value}" -lt 32 ] || [ "$value" = "replace-me-in-the-oracle-console" ]; then
  echo "ATLAS_RUNTIME_TOKEN in Oracle Vault is still the placeholder or shorter than 32 characters. Put the real value in as a new secret version." >&2
  exit 1
fi

umask 077
{
  echo "ATLAS_RUNTIME_TOKEN=$value"
  echo "ATLAS_SITE_URL=$ATLAS_SITE_URL"
  echo "ATLAS_WORKER_ID=$ATLAS_WORKER_ID"
  echo "ATLAS_WORKER_CONCURRENCY=$ATLAS_WORKER_CONCURRENCY"
  # ATLAS-INTEL-001: the CrewAI job runs only when runtime.conf sets this to "on" (default off).
  echo "ATLAS_CREW_RUNTIME=${ATLAS_CREW_RUNTIME:-off}"
} > "$out"
