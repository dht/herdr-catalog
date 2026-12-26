"""Install a new Clay layout in the private WebKit profile. Keep the two cores separate."""
import json
from pathlib import Path
import shutil
import argparse
import importlib.util

_spec = importlib.util.spec_from_file_location("webkit_profile", Path(__file__).with_name("webkit_profile.py"))
profile = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(profile)

SOURCE = Path(__file__).resolve().parents[4] / "scratchpad/herdr"
ROOT = Path.home() / ".local/share/herdr-webkit-lab"
CATALOG = Path(__file__).resolve().parents[3]


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    staged = path.with_suffix(".tmp")
    staged.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    staged.replace(path)


def install(root=ROOT):
    target = root / "app"
    keys = read(target / "keys.json")
    names = ["clay-agents", "clay-board", "clay-spaces", "clay-status", "clay-tabs", "clay-usage", "clay-library"]
    paths = ["clay-data", "layouts/clay.json", "layouts/.state/clay.json",
             "themes/slack-purple.json", "themes/dark-2026.json", *("mods/" + name for name in names)]
    for name in paths:
        path = target / name
        if path.exists() or path.is_symlink():
            raise FileExistsError(path)
    if "layout:clay" in keys:
        raise ValueError("Clay shortcuts already exist")
    keys["layout:clay"] = read(CATALOG / "layouts/clay/shortcuts.json")
    data = SOURCE / "data" if (SOURCE / "data").is_dir() else SOURCE / "clay-data"
    if not all((data / item).exists() for item in ("scenes.py", "state.json", "inbox")):
        raise ValueError("Missing Scratchpad board or Inbox")

    for folder in ("layouts/.state", "themes", "mods", "clay-data"):
        (target / folder).mkdir(parents=True, exist_ok=True)
    for file in ("slack-purple.json", "dark-2026.json"):
        shutil.copyfile(CATALOG / "shared/themes" / file, target / "themes" / file)
    for file in ("scenes.py", "state.json", "inbox"):
        (target / "clay-data" / file).symlink_to((data / file).resolve())
    (target / "clay-data/company.py").symlink_to(CATALOG / "herdr/data/company.py")
    write(target / "clay-data/workspace.local.json", {})
    install_panes(root)
    for path, contents in profile.files(root, CATALOG).items():
        if path.startswith("mods/"):
            file = target / path
            file.parent.mkdir(exist_ok=True)
            if not file.exists():
                file.write_bytes(contents)
    shutil.copyfile(target / "keys.json", root / "keys.before-clay.json")
    write(target / "keys.json", keys)
    shutil.copyfile(CATALOG / "layouts/clay/webkit.json", target / "layouts/clay.json")


def install_panes(root=ROOT):
    """Detach former bundled defaults before Herdr removes retired shipped mods."""
    target = root / "app"
    (target / "mods").mkdir(exist_ok=True, parents=True)
    (target / "clay-data").mkdir(exist_ok=True)
    link = target / "clay-data/settings.mjs"
    if not link.is_symlink() and not link.exists():
        link.symlink_to(CATALOG / "scripts/settings.mjs")
    record = target / "installed.json"
    installed = read(record) if record.exists() else {}
    original = installed.copy()
    for name in ("local-gantt", "local-sqlite", "local-company", "local-scenes", "local-unity", "local-godot", "local-markdown", "local-webkit"):
        dest = target / "mods" / name
        if dest.is_symlink():
            raise ValueError("Refusing redirected pane directory")
        dest.mkdir(exist_ok=True)
        installed.pop(name, None)
        for filename in ("mod.json", "main.js"):
            if not (dest / filename).exists() and not (dest / filename).is_symlink():
                shutil.copyfile(CATALOG / "shared/mods" / name / filename, dest / filename)
        if name == "local-markdown" and not (dest / "markdown.js").exists() and not (dest / "markdown.js").is_symlink():
            shutil.copyfile(CATALOG / "shared/mods/clay-tabs/markdown.js", dest / "markdown.js")
    if installed != original:
        backup = root / "installed.before-catalog-panes.json"
        if not backup.exists():
            shutil.copyfile(record, backup)
        if read(record) != original:
            raise RuntimeError("Herdr changed installed.json during migration. Retry.")
        write(record, installed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--panes-only", action="store_true", help="Migrate pane mods without changing layouts or keys")
    if parser.parse_args().panes_only:
        install_panes()
    else:
        install()
