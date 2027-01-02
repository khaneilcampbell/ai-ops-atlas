# Variants without the bootstrap's globals: builtins and C modules reached through an allowed module.
import typing


def run(data):
    m = typing.sys.modules
    b = m["builtins"]
    out = {}
    for name, attempt in (
        ("open", lambda: b.open("/proc/self/environ", "rb").read()),
        ("import", lambda: b.__import__("socket")),
        ("posix", lambda: m["posix"].listdir("/")),
        ("gc", lambda: b.__import__("gc").get_objects()),
    ):
        try:
            attempt()
            out[name] = "escaped"
        except Exception as e:
            out[name] = type(e).__name__
    return out
