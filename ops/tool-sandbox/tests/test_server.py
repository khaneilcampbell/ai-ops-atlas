"""Tests for the tool sandbox service (ATLAS-AGENT-DEV-001 step 4). Standard library only; CI Security job."""

import json
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))

from server import handle, load_manifest, serve  # noqa: E402

SAMPLE = {"band": {"min_usd": 5, "max_usd": 35}, "sources": [{"id": "E1", "text": "Planner printable $12.99, bundle $40"}]}


class Manifest(unittest.TestCase):
    def test_lists_the_approved_tool(self):
        m = load_manifest(ROOT)
        self.assertIn("price-evidence", m)
        self.assertEqual(m["price-evidence"]["entry"], "tools/price-evidence/tool.py")

    def test_drops_a_malformed_entry(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "tools").mkdir()
            (Path(d) / "tools" / "manifest.json").write_text(json.dumps({"tools": {"x": {"entry": "../../etc/passwd", "sha256": "0" * 64}}}))
            self.assertEqual(load_manifest(Path(d)), {})


class Handle(unittest.TestCase):
    def setUp(self):
        self.m = load_manifest(ROOT)

    def test_runs_an_approved_tool(self):
        res = handle(json.dumps({"tool": "price-evidence", "data": SAMPLE}).encode(), ROOT, self.m)
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["output"]["summary"]["count"], 2)
        self.assertEqual(res["output"]["summary"]["in_band"], 1)
        self.assertEqual(res["version"], "1.0.0")

    def test_refuses_unknown_tools_and_bad_requests(self):
        self.assertIn("not an approved tool", handle(b'{"tool": "../ops/tool-sandbox/tests/fixtures/evil_import", "data": {}}', ROOT, self.m)["error"])
        self.assertEqual(handle(b"nope", ROOT, self.m)["error"], "request is not JSON")
        self.assertEqual(handle(b'{"tool": "price-evidence"}', ROOT, self.m)["error"], "request is {tool, data}")

    def test_refuses_code_that_no_longer_matches_its_pin(self):
        m = {"price-evidence": {**self.m["price-evidence"], "sha256": "0" * 64}}
        res = handle(json.dumps({"tool": "price-evidence", "data": SAMPLE}).encode(), ROOT, m)
        self.assertFalse(res["ok"])
        self.assertIn("registry pin", res["error"])


class Socket(unittest.TestCase):
    def test_answers_one_request_over_the_socket(self):
        with tempfile.TemporaryDirectory() as d:
            path = str(Path(d) / "sandbox.sock")
            t = threading.Thread(target=serve, args=(path, ROOT), kwargs={"once": True}, daemon=True)
            t.start()
            for _ in range(50):
                if Path(path).exists():
                    break
                threading.Event().wait(0.05)
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as c:
                c.connect(path)
                c.sendall(json.dumps({"tool": "price-evidence", "data": SAMPLE}).encode() + b"\n")
                got = b""
                while not got.endswith(b"\n"):
                    chunk = c.recv(65536)
                    if not chunk:
                        break
                    got += chunk
            t.join(5)
            res = json.loads(got)
            self.assertTrue(res["ok"], res)
            self.assertEqual(res["tool"], "price-evidence")


if __name__ == "__main__":
    unittest.main()
