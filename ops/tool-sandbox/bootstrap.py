"""Runs inside the sandboxed child process. Not imported by anything else.

It installs an audit hook before loading the tool. Audit hooks can't be removed from Python code, so
even a tool that slipped past the static check can't open sockets, start processes, load C libraries,
import outside the allowlist or write files. Then it calls run(data) on stdin's JSON and prints JSON.
"""

import json
import sys

ALLOWED = frozenset(sys.argv[2].split(","))
TOOL = sys.argv[1]
_loading = [True]

BLOCKED_PREFIXES = ("socket.", "subprocess.", "os.exec", "os.spawn", "os.posix_spawn", "os.fork", "os.system", "os.kill",
                    "ctypes.", "urllib.", "http.", "ftplib.", "smtplib.", "shutil.", "os.remove", "os.rename", "os.mkdir",
                    "os.rmdir", "os.chmod", "os.chown", "os.symlink", "os.link", "os.truncate", "os.putenv", "os.unsetenv",
                    "sys.setprofile", "sys.settrace", "sys._getframe", "object.__getattr__", "code.__new__", "marshal.", "pickle.")


def _hook(event: str, args: tuple) -> None:
    if event == "import" and not _loading[0]:
        top = str(args[0]).split(".")[0]
        if top not in ALLOWED and top not in sys.builtin_module_names:
            raise PermissionError(f"import {args[0]} is blocked")
    elif event == "open" and not _loading[0]:
        mode = args[1] if len(args) > 1 and isinstance(args[1], str) else "r"
        if any(c in mode for c in "wax+"):
            raise PermissionError("writing files is blocked")
        raise PermissionError("reading files is blocked")
    elif event.startswith(BLOCKED_PREFIXES):
        raise PermissionError(f"{event} is blocked")


def main() -> None:
    data = json.loads(sys.stdin.read() or "null")
    with open(TOOL, encoding="utf-8") as f:
        source = f.read()
    code = compile(source, "tool.py", "exec")
    # Load every allowed module first, so the tool's own imports are served from sys.modules and their
    # internal imports happen before the hook, not under it.
    import importlib
    for name in sorted(ALLOWED):
        if name != "__future__":
            importlib.import_module(name)
    sys.addaudithook(_hook)
    namespace: dict = {"__name__": "atlas_tool"}
    _loading[0] = False
    exec(code, namespace)  # noqa: S102 - the point of the sandbox; source passed the static check and hash pin
    result = namespace["run"](data)
    sys.stdout.write(json.dumps(result, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except PermissionError as e:
        sys.stderr.write(f"blocked: {e}")
        sys.exit(3)
    except Exception as e:  # noqa: BLE001 - reported, never raised past the sandbox
        sys.stderr.write(f"tool error: {type(e).__name__}: {e}")
        sys.exit(2)
