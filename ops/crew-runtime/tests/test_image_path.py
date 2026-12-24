"""The worker's exact Python start can find the crew package (ATLAS-016, 2026-12-22).

The Oracle worker runs `python -I -m atlas_crew.runner`. -I ignores PYTHONPATH and the working folder, so the first
live crew job failed with "No module named 'atlas_crew'". Dockerfile.crew now registers the package with the venv
through a .pth file. This test builds a throwaway venv the same way (stdlib only, no CrewAI) and checks both sides:
without the .pth the import fails exactly as it did live, with it the package imports.
"""

import shutil
import subprocess
import sys
import tempfile
import unittest
import venv
from pathlib import Path

PACKAGE = Path(__file__).resolve().parents[1] / "atlas_crew"


class WorkerImportPath(unittest.TestCase):
    def test_isolated_python_needs_the_pth(self):
        with tempfile.TemporaryDirectory() as tmp:
            crew = Path(tmp) / "crew"
            shutil.copytree(PACKAGE, crew / "atlas_crew", ignore=shutil.ignore_patterns("__pycache__"))
            venv.EnvBuilder(with_pip=False).create(Path(tmp) / "venv")
            py = str(Path(tmp) / "venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python"))
            env = {"PYTHONPATH": str(crew), "PATH": "/usr/bin:/bin"}
            run = lambda: subprocess.run([py, "-I", "-c", "import atlas_crew; print(atlas_crew.__file__)"], cwd=crew, env=env, capture_output=True, text=True)
            before = run()
            self.assertNotEqual(before.returncode, 0)
            self.assertIn("No module named 'atlas_crew'", before.stderr)
            purelib = subprocess.run([py, "-I", "-c", "import sysconfig; print(sysconfig.get_paths()['purelib'])"], capture_output=True, text=True, check=True).stdout.strip()
            (Path(purelib) / "atlas-crew.pth").write_text(f"{crew}\n")
            after = run()
            self.assertEqual(after.returncode, 0, after.stderr)
            self.assertTrue(after.stdout.strip().startswith(str(crew)))


if __name__ == "__main__":
    unittest.main()
