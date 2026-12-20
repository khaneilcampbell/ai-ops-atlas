# Atlas CrewAI runtime

CrewAI 1.15.54 as a task executor for Atlas missions (ATLAS-INTEL-001). Atlas owns agents, missions,
grants, budgets and approvals; this package only runs one job with what Atlas sends and reports back.
First job: `research.product_intelligence`, Leila's Operation Product Intelligence.

Design, contract, threat model, matrix and rollout: [docs/intelligence/crewai-runtime.md](../../docs/intelligence/crewai-runtime.md).

```bash
python3 -m unittest discover -s ops/crew-runtime/tests -t ops/crew-runtime      # no CrewAI needed (crew tests skip)
python3 -m venv v && v/bin/pip install -r ops/crew-runtime/requirements.txt
cd ops/crew-runtime && ../../v/bin/python -m atlas_crew.runner --shadow --profile fixtures/leila-profile.json < fixtures/shadow-mission.json
```

`fixtures/shadow-mission.json` is invented test data (pages and answers) to exercise the runtime. It is
not research and its output must never be used as a product decision.
