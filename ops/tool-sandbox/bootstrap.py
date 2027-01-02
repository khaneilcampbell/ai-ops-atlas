"""Runs inside the sandboxed child process. Not imported by anything else.

It installs an audit hook before loading the tool. Audit hooks can't be removed from Python code, so
even a tool that slipped past the static check can't open sockets, start processes, load C libraries,
import outside the allowlist or write files. Then it calls run(data) on stdin's JSON and prints JSON.
"""

import json
import sys

BLOCKED_PREFIXES = ("socket.", "subprocess.", "os.exec", "os.spawn", "os.posix_spawn", "os.fork", "os.system", "os.kill",
                    "ctypes.", "urllib.", "http.", "ftplib.", "smtplib.", "shutil.", "os.remove", "os.rename", "os.mkdir",
                    "os.rmdir", "os.chmod", "os.chown", "os.symlink", "os.link", "os.truncate", "os.putenv", "os.unsetenv",
                    "os.listdir", "os.scandir", "os.chdir", "os.chroot", "os.startfile", "gc.", "sys._current_frames",
                    "sys.setprofile", "sys.settrace", "sys._getframe", "object.__getattr__", "object.__setattr__",
                    "object.__delattr__", "code.__new__", "function.__new__", "marshal.", "pickle.")


def make_hook(allowed: frozenset, blocked: tuple):
    """The audit hook. Its rules live only in this closure, as a frozenset and a tuple: nothing the tool can
    reach (module globals, sys.modules) changes what it blocks. PR #915's first version read module globals,
    which a tool could rebind through dataclasses.sys.modules["__main__"] (code scanning, 2027-01-02)."""

    def hook(event: str, args: tuple) -> None:
        if event == "import":
            # Every allowed module was loaded before the hook; a new import is allowed only for those names
            # (served from sys.modules). No other module, C builtins such as posix or gc included.
            if str(args[0]).split(".")[0] not in allowed:
                raise PermissionError(f"import {args[0]} is blocked")
        elif event == "open":
            raise PermissionError("opening files is blocked")
        elif event.startswith(blocked):
            raise PermissionError(f"{event} is blocked")

    return hook


def main() -> None:
    allowed = frozenset(sys.argv[2].split(","))
    tool = sys.argv[1]
    data = json.loads(sys.stdin.read() or "null")
    with open(tool, encoding="utf-8") as f:
        source = f.read()
    code = compile(source, "tool.py", "exec")
    # Load every allowed module first, so the tool's own imports are served from sys.modules and their
    # internal imports happen before the hook, not under it.
    import importlib
    for name in sorted(allowed):
        if name != "__future__":
            importlib.import_module(name)
    # The bootstrap itself is not the tool's to find: take it out of sys.modules before the tool runs.
    sys.modules.pop("__main__", None)
    sys.addaudithook(make_hook(allowed, BLOCKED_PREFIXES))
    namespace: dict = {"__name__": "atlas_tool"}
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
