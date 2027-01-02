"""Static check of a tool's Python source before it may run (ATLAS-AGENT-DEV-001).

A tool is a small, pure function: it reads one JSON object and returns one. So the check is strict:
only a short list of standard-library modules, no file, process, network or introspection calls, no
dunder attribute access (the usual way out of a restricted namespace), and a top-level ``run`` function.
Passing this check is necessary, not sufficient: the sandbox also enforces limits at run time.
"""

from __future__ import annotations

import ast

MAX_SOURCE_BYTES = 64 * 1024

ALLOWED_IMPORTS = frozenset({
    "bisect", "collections", "dataclasses", "datetime", "decimal", "fractions", "functools", "heapq",
    "html", "itertools", "json", "math", "operator", "re", "statistics", "string", "typing", "unicodedata",
    "__future__",
})

FORBIDDEN_NAMES = frozenset({
    "eval", "exec", "compile", "open", "__import__", "globals", "locals", "vars", "getattr", "setattr",
    "delattr", "breakpoint", "input", "memoryview", "help", "exit", "quit", "__builtins__", "__loader__", "__spec__",
})


# Attribute names that lead out of a tool's own data: the interpreter's module table and builtins, frames and
# code objects. A tool reached __main__ through dataclasses.sys.modules on PR #915's first version (code
# scanning, 2027-01-02), so the checker refuses these names on any object, not only on a module.
FORBIDDEN_ATTRS = frozenset({
    "sys", "modules", "builtins", "os", "posix", "gc", "inspect", "importlib", "types", "io", "_io",
    "f_back", "f_globals", "f_locals", "f_builtins", "f_code", "tb_frame", "tb_next", "gi_frame", "cr_frame", "ag_frame",
    "gi_code", "cr_code", "co_code", "cell_contents", "_sys", "attrgetter", "methodcaller",
})


def _module_attrs() -> frozenset:
    """Every attribute of an allowed module that is itself a module (dataclasses.sys, typing.re, json.decoder...)."""
    import importlib
    import types

    names = set()
    for mod in ALLOWED_IMPORTS - {"__future__"}:
        m = importlib.import_module(mod)
        names |= {k for k in dir(m) if isinstance(getattr(m, k, None), types.ModuleType)}
    return frozenset(names)


MODULE_ATTRS = _module_attrs()
# Builtins a tool may not call as attributes either (b.open). compile stays allowed as an attribute: re.compile.
FORBIDDEN_CALL_ATTRS = FORBIDDEN_NAMES - {"compile"}


def check_source(source: str) -> list[str]:
    """Problems with a tool's source; an empty list means it may be offered to the sandbox."""
    problems: list[str] = []
    if len(source.encode("utf-8")) > MAX_SOURCE_BYTES:
        return [f"source is over {MAX_SOURCE_BYTES // 1024} KB"]
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return [f"does not parse: {e.msg} (line {e.lineno})"]
    # Names the tool binds to a whole module (import json, import re as r): a module's own modules are off limits.
    modules = {a.asname or a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name.split(".")[0] not in ALLOWED_IMPORTS:
                    problems.append(f"line {line}: import {a.name} is not allowed")
        elif isinstance(node, ast.ImportFrom):
            if node.level or (node.module or "").split(".")[0] not in ALLOWED_IMPORTS:
                problems.append(f"line {line}: import from {node.module or '.'} is not allowed")
            for a in node.names:
                if a.name in FORBIDDEN_ATTRS or a.name in FORBIDDEN_CALL_ATTRS or a.name in MODULE_ATTRS or a.name == "*":
                    problems.append(f"line {line}: from {node.module} import {a.name} is not allowed")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            problems.append(f"line {line}: {node.id} is not allowed")
        elif isinstance(node, ast.Attribute) and node.attr.startswith("__"):
            problems.append(f"line {line}: dunder attribute {node.attr} is not allowed")
        elif isinstance(node, ast.Attribute) and (node.attr in FORBIDDEN_ATTRS or node.attr in FORBIDDEN_CALL_ATTRS
                                                  or (isinstance(node.value, ast.Name) and node.value.id in modules and node.attr in MODULE_ATTRS)):
            problems.append(f"line {line}: attribute {node.attr} is not allowed (it leads to modules, frames or builtins)")
        elif isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.startswith("__") and node.value.endswith("__"):
            problems.append(f"line {line}: the string {node.value} is not allowed (a dunder name)")
        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            problems.append(f"line {line}: global and nonlocal are not allowed")
    runs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "run"]
    if len(runs) != 1 or len(runs[0].args.args) != 1:
        problems.append("a tool defines exactly one top-level run(data) function")
    return problems
