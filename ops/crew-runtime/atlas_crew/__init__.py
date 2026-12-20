"""Atlas CrewAI runtime (ATLAS-INTEL-001).

CrewAI is used here as a task executor only. Atlas stays the record of agents, missions, permissions,
budgets and approvals: every agent is built from the profile Atlas sends with the job, every model call
goes through an Atlas transport that Atlas can refuse, and nothing in this package can publish, pay,
send or write outside the job's own result.
"""

RUNTIME_VERSION = "atlas-crew-runtime/1"
CREWAI_VERSION = "1.15.54"

import os as _os

# CrewAI sends anonymous usage telemetry and traces by default. Atlas data never leaves through it.
for _k, _v in (("CREWAI_DISABLE_TELEMETRY", "true"), ("CREWAI_DISABLE_TRACKING", "true"), ("OTEL_SDK_DISABLED", "true"), ("CREWAI_TRACING_ENABLED", "false")):
    _os.environ.setdefault(_k, _v)
