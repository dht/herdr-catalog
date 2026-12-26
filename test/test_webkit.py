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
            mods = {p.parent.name for p in (ROOT / "shared/mods").glob("*/mod.json")}
            self.assertEqual(mods, {p.name for p in (app / "mods").iterdir()})
            for mod in mods:
                self.assertTrue((app / "mods" / mod / "main.js").is_file())
                self.assertTrue((app / "mods" / mod / "mod.json").is_file())
            self.assertTrue((app / "mods/local-markdown/markdown.js").is_file())
