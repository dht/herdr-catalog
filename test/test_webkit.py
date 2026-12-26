"""Validate both Clay layouts and an isolated native profile without launching Herdr."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("profile_setup", ROOT / "projects/herdr-tabs/native/clay.py")
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)


class WebKit(unittest.TestCase):
    def test_layout_variants(self):
        folder = ROOT / "layouts/clay"
        layout = profile.read(folder / "layout.json")

        def enable(node):
            if node["id"] in ("tabs", "clay-space-buttons"):
                node["content"]["props"]["nativePreview"] = True
            for child in node.get("children", []):
                enable(child)

        enable(layout)
        self.assertEqual(layout, profile.read(folder / "webkit.json"))

    def test_clean_profile_has_all_catalog_mods(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "herdr-test"
            source = Path(temp) / "standard"
            app = root / "app"
            app.mkdir(parents=True)
            (app / "keys.json").write_text("{}")
            for name in ("layouts/.state/clay.json", "themes/dark-2026.json",
                         "themes/slack-purple.json", "clay-data/state.json", "clay-data/scenes.py"):
                path = source / name
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_text("{}")
            (source / "clay-data/inbox").mkdir()
            (source / "keys.json").write_text(json.dumps({"layout:clay": {}}))
            with patch.object(profile, "SOURCE", source):
                profile.install(root)
                with self.assertRaises(FileExistsError):
                    profile.install(root)
            self.assertEqual(profile.read(app / "layouts/clay.json"), profile.read(ROOT / "layouts/clay/webkit.json"))
            self.assertTrue((app / "clay-data/company.py").is_file())
            self.assertNotIn("Gantt", [row["title"] for row in profile.read(app / "mods/clay-board/mod.json")["palette"]])
            mods = {p.parent.name for base in ("shared", "webkit") for p in (ROOT / base / "mods").glob("*/mod.json")}
            self.assertIn(str(ROOT.parent / "scratchpad/TODO"), (app / "mods/local-todo/main.js").read_text())
            self.assertTrue((app / "mods/clay-library/image-tools.html").is_file())
            self.assertTrue((app / "mods/clay-library/audio-tools.html").is_file())
            self.assertEqual(mods, {p.name for p in (app / "mods").iterdir()})
            for mod in mods:
                self.assertTrue((app / "mods" / mod / "main.js").is_file())
                self.assertTrue((app / "mods" / mod / "mod.json").is_file())
            self.assertTrue((app / "mods/local-markdown/markdown.js").is_file())

    def test_catalog_takes_ownership_before_upgrade_and_keeps_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            app = root / "app"
            pane = app / "mods/local-company"
            pane.mkdir(parents=True)
            (pane / "main.js").write_text("// user customizations")
            old = {"local-company": {}, "local-markdown": {}, "tabs": {}, "layout:main": {}}
            profile.write(app / "installed.json", old)
            for _ in range(2):
                profile.install_panes(root)
            self.assertEqual(profile.read(root / "installed.before-catalog-panes.json"), old)
            self.assertEqual(profile.read(app / "installed.json"), {"tabs": {}, "layout:main": {}})
            self.assertEqual((pane / "main.js").read_text(), "// user customizations")
            self.assertTrue((pane / "mod.json").is_file())
            self.assertTrue((app / "clay-data/settings.mjs").is_file())
            self.assertNotIn("defaults/mods", (ROOT / "projects/herdr-tabs/native/build.sh").read_text())
