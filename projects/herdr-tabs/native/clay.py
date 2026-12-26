"""Install a new Clay layout in the private WebKit profile. Keep the two cores separate."""
import json
from pathlib import Path
import shutil
import argparse

SOURCE = Path.home() / ".config/herdr-app"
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
    layout = read(CATALOG / "layouts/clay/webkit.json")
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
    keys["layout:clay"] = read(SOURCE / "keys.json")["layout:clay"]

    for folder in ("layouts/.state", "themes", "mods", "clay-data"):
        (target / folder).mkdir(parents=True, exist_ok=True)
    for file in ("slack-purple.json", "dark-2026.json"):
        (target / "themes" / file).symlink_to((SOURCE / "themes" / file).resolve())
    for file in ("scenes.py", "state.json", "inbox"):
        (target / "clay-data" / file).symlink_to((SOURCE / "clay-data" / file).resolve())
    (target / "clay-data/company.py").symlink_to(CATALOG / "herdr/data/company.py")
    write(target / "clay-data/workspace.local.json", {})
    for name in names:
        src = CATALOG / "shared/mods" / name
        dest = target / "mods" / name
        dest.mkdir()
        for file in src.iterdir():
            if file.suffix not in (".js", ".json", ".svg", ".py") or file.name.startswith("test_") or file.name == "jsconfig.json":
                continue
            output = dest / file.name
            if name == "clay-tabs" and file.name == "mod.json":
                # The native client supplies both palette commands.
                write(output, {"place": "none", "title": "Clay tabs"})
            elif name == "clay-board" and file.name == "mod.json":
                board = read(file)
                board["palette"] = [item for item in board["palette"] if item["title"] != "Gantt"]
                write(output, board)
            elif name == "clay-agents" and file.suffix == ".py":
                # Python resolves symlinks before imports. Keep all helpers together.
                text = file.read_text()
                if file.name == "children.py":
                    registry = root / "state/herdr-core" / root.name.removeprefix("herdr-") / "terminals.json"
                    text = text.replace('home / ".local/state/herdr-core/default/terminals.json"', f"Path({str(registry)!r})")
                    assert str(registry) in text
                output.write_text(text)
            else:
                shutil.copyfile(file, output)
    install_panes(root)
    shutil.copyfile(SOURCE / "layouts/.state/clay.json", target / "layouts/.state/clay.json")
    shutil.copyfile(target / "keys.json", root / "keys.before-clay.json")
    write(target / "keys.json", keys)
    write(target / "layouts/clay.json", layout)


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
