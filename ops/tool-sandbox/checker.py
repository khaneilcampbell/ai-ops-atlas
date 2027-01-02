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


def check_source(source: str) -> list[str]:
    """Problems with a tool's source; an empty list means it may be offered to the sandbox."""
    problems: list[str] = []
    if len(source.encode("utf-8")) > MAX_SOURCE_BYTES:
        return [f"source is over {MAX_SOURCE_BYTES // 1024} KB"]
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return [f"does not parse: {e.msg} (line {e.lineno})"]
    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name.split(".")[0] not in ALLOWED_IMPORTS:
                    problems.append(f"line {line}: import {a.name} is not allowed")
        elif isinstance(node, ast.ImportFrom):
            if node.level or (node.module or "").split(".")[0] not in ALLOWED_IMPORTS:
                problems.append(f"line {line}: import from {node.module or '.'} is not allowed")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            problems.append(f"line {line}: {node.id} is not allowed")
        elif isinstance(node, ast.Attribute) and node.attr.startswith("__"):
            problems.append(f"line {line}: dunder attribute {node.attr} is not allowed")
        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            problems.append(f"line {line}: global and nonlocal are not allowed")
    runs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "run"]
    if len(runs) != 1 or len(runs[0].args.args) != 1:
        problems.append("a tool defines exactly one top-level run(data) function")
    return problems
