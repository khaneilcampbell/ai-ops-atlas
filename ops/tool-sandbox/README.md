# Tool sandbox (ATLAS-AGENT-DEV-001, step 2)

Runs one approved Python tool (`tools/<id>/tool.py`, a `kind: tool` skill) on one JSON input. In CI and
tests, and on the Oracle worker as the `tool-sandbox` container (step 4, `server.py`): no network, no env
file, answering the crew worker over a Unix socket. It runs only tools in `tools/manifest.json`.

Layers, each enough on its own for its threat:
1. **Registry pin**: `tool.py`'s sha256 must equal the pinned value, or nothing runs.
2. **Static check** (`checker.py`): stdlib allowlist only, no `open`/`eval`/`exec`/`getattr`/dunder access,
   no attribute paths to the module table, builtins or frames (`x.sys`, `x.modules`, `typing.re`, `tb_frame`),
   no dunder strings, exactly one `run(data)`.
3. **Child process**: `python -I -S -B`, empty environment, fresh temporary folder, and limits on CPU time,
   address space (tool memory + 64 MB base), file size 0, 16 open files, no new processes, own session.
4. **Audit hook** (`bootstrap.py`): installed before the tool loads and can't be removed. Its rules live
   only in a closure (a frozenset and a tuple), and the bootstrap leaves `sys.modules` before the tool runs,
   so nothing the tool can reach changes them. Blocks sockets, processes, C libraries, every file open,
   directory listing, `gc`, frame access and any import outside the allowlist, C builtins included. (The
   first version read module globals a tool could rebind through `dataclasses.sys.modules`; fixed Jan 2,
   with the escape kept as fixtures `main_escape` and `builtins_escape`.)
5. **On Oracle (step 4)**: `network_mode: none`, no `env_file`, read-only root, the checkout's `tools/` and
   this folder mounted read-only, 192 MB, 0.5 CPU, 32 pids, one run at a time.

Ceilings: 10 s, 96 MB, 1 MB output, 1 MB input. They must match `src/skills/types.ts` `TOOL_LIMITS`
(`src/skills/toolLimits.test.ts` fails if they drift).

```
python3 -I ops/tool-sandbox/sandbox.py tools/<id> <sha256> < input.json
python3 -m unittest discover -s ops/tool-sandbox/tests -t ops/tool-sandbox
python3 -I ops/tool-sandbox/server.py /run/atlas-tools/sandbox.sock .   # the service, as on Oracle
```
