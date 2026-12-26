"""Compare or update the custom WebKit profile. Never follow a link into stock Herdr."""
import argparse
import json
from hashlib import sha256
from pathlib import Path
import tempfile

CATALOG = Path(__file__).resolve().parents[3]
ROOT = Path.home() / ".local/share/herdr-webkit-lab"
VERSION_MODULE = "mods/clay-spaces/version.js"
# Known clean copies shipped before Main, Toolbox and avatar support.
PREVIOUS = {
    "mods/clay-spaces/spaces.js": "c7c4c007cdcc11cf8572bc8bc4c81627e8a8423bf38fd03fd4eea4fc1a35d310",
    "mods/clay-spaces/main.js": "a280d654ad431b4851111678f7b7edba39175b36190680c9b0582cb3ec8eece6",
    "mods/clay-status/main.js": "c1a76882cd6f3c4421fe5b268a3bf79953f93fba784f32ed022dde6bcd972b2f",
    "mods/clay-library/main.js": "3bdc726c33af99816d3af92ed72c1962f28e5971a31b5fdc334833c77d94b068",
}


def encoded(data):
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode()


def files(root, catalog=CATALOG, overrides=True):
    """The linked desktop sources are a read-only baseline. WebKit files win."""
    result = {"layouts/clay.json": (catalog / "layouts/clay/webkit.json").read_bytes()}
    for base in [catalog / "shared", catalog / "webkit"] if overrides else [catalog / "shared"]:
        for file in sorted((base / "mods").glob("*/*")):
            if file.name.startswith(".") or file.suffix not in {".js", ".json", ".svg", ".png", ".html", ".py"} or file.name.startswith("test_") or file.name == "jsconfig.json":
                continue
            if file.resolve() != file or not file.is_file():
                raise ValueError("Unexpected mod source: " + file.name)
            key = file.relative_to(base).as_posix()
            if not file.parent.name.startswith(("clay-", "local-")):
                raise ValueError("Unexpected mod: " + key)
            data = file.read_bytes()
            if key == "mods/local-todo/main.js":
                path = catalog.parent / "scratchpad/TODO"
                data = data.replace(b'"__SCRATCHPAD_TODO__"', json.dumps(str(path)).encode())
            elif key == "mods/clay-tabs/mod.json":
                data = encoded({"place": "none", "title": "Clay tabs"})
            elif key == "mods/clay-board/mod.json":
                board = json.loads(data)
                board["palette"] = [item for item in board["palette"] if item["title"] != "Gantt"]
                data = encoded(board)
            elif key == "mods/clay-agents/children.py" and base.name == "shared":
                registry = root / "state/herdr-core" / root.name.removeprefix("herdr-") / "terminals.json"
                data = data.replace(b'home / ".local/state/herdr-core/default/terminals.json"', f"Path({str(registry)!r})".encode())
                if str(registry).encode() not in data:
                    raise ValueError("WebKit agent registry is missing")
            result[key] = data
    result.setdefault("mods/local-markdown/markdown.js", result["mods/clay-tabs/markdown.js"])
    if overrides:
        main = "mods/clay-library/main.js"
        catalog_text = result["mods/clay-library/catalog.json"].decode("utf-8")
        # Serialize as a string only. The renderer validates it with parseCatalog.
        result[main] = result[main].replace(b'"__WEBKIT_AGENT_CATALOG__"', json.dumps(catalog_text).encode())
        result[VERSION_MODULE] = ('export const version = "' + ui_version(result, catalog) + '";\n').encode()
    return result


def ui_version(files, catalog=CATALOG):
    # Use the deployed contents, so an unchanged save or a repeated sync is a no-op.
    fingerprint = sha256()
    for name in sorted(files):
        if name != VERSION_MODULE:
            fingerprint.update(name.encode() + b"\0" + sha256(files[name]).digest())
    # Command Center and the assistant run directly from these Vite sources.
    # Their edits need to invalidate the badge even when no mod was copied.
    for source in ("projects/scene/src", "projects/scene/server", "packages/company-three/src",
                   "packages/company-three/src/atoms", "packages/company-three/src/molecules"):
        for file in sorted((catalog / source).glob("*")):
            if file.suffix in {".js", ".mjs", ".ts", ".tsx", ".css", ".json", ".py"} and not file.name.startswith("."):
                if file.resolve() != file or not file.is_file():
                    raise ValueError("Unexpected scene source: " + file.name)
                fingerprint.update(file.relative_to(catalog).as_posix().encode() + b"\0" + sha256(file.read_bytes()).digest())
    return "v" + fingerprint.hexdigest()[:6]


def put(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        out.write(data)
    tmp = Path(out.name)
    try:
        tmp.chmod(0o644)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def digest(data):
    return sha256(data).hexdigest()


def update(root=ROOT, apply=False, catalog=CATALOG):
    app = root / "app"
    if root.name != "herdr-webkit-lab" or app.resolve() != app or not (app / "layouts/clay.json").is_file():
        raise ValueError("Expected the initialized Herdr WebKit profile")
    manifest = root / "catalog-files.json"
    if manifest.is_symlink():
        raise ValueError("Redirected WebKit manifest")
    known = json.loads(manifest.read_text()) if manifest.exists() else PREVIOUS
    wanted = files(root, catalog)
    baseline = files(root, catalog, overrides=False)
    changes, conflicts = {}, []
    # Only retire files previously installed verbatim by this updater.
    retired = set(known) - set(wanted) if manifest.exists() else set()
    for name in retired:
        path = Path(name)
        if (len(path.parts) != 3 or path.parts[0] != "mods" or not path.parts[1].startswith(("clay-", "local-"))
                or path.name.startswith(".") or path.suffix not in {".js", ".py", ".svg", ".json", ".html", ".png"}
                or path.name in {"main.js", "mod.json", "jsconfig.json"}):
            raise ValueError("Review removed WebKit mod or manifest before updating: " + name)
        dest = app / name
        if dest.resolve() != dest:
            raise ValueError("Redirected WebKit file: " + name)
        if dest.exists():
            old = dest.read_bytes()
            if digest(old) != known[name]:
                conflicts.append(name)
            changes[name] = old
    new_dirs = {d for d in (app / "mods/local-todo", app / "mods/local-studio")
                if not d.exists() and not d.is_symlink() and d.parent.is_dir()}
    for name, data in wanted.items():
        dest = app / name
        if dest.resolve() != dest or not (dest.parent.is_dir() or dest.parent in new_dirs):
            raise ValueError("Missing or redirected WebKit directory or file: " + name)
        old = dest.read_bytes() if dest.exists() else None
        if old == data:
            continue
        if old is not None and digest(old) != known.get(name) and old != baseline.get(name):
            conflicts.append(name)
        changes[name] = old
    if conflicts:
        raise ValueError("Preserving local changes. Review " + ", ".join(conflicts))
    print(f"WebKit {ui_version(wanted, catalog)}: {len(wanted)-len(changes.keys() & wanted.keys())}/{len(wanted)} files match. {len(changes)} pending.")
    for mod in sorted({Path(name).parent.name for name in changes}):
        print("  ", mod, sum(Path(name).parent.name == mod for name in changes))
    if not apply:
        return not changes
    hashes = {name: digest(data) for name, data in wanted.items()}
    if not changes and manifest.exists() and hashes == known:
        return True
    backup = Path(tempfile.mkdtemp(dir=root, prefix="before-webkit-ui-"))
    for name, old in changes.items():
        if old is not None:
            (backup / name).parent.mkdir(parents=True, exist_ok=True)
            (backup / name).write_bytes(old)
    print("WebKit backup:", backup)
    written = []
    try:
        for folder in sorted(new_dirs):
            folder.mkdir()
        # Install imported assets and modules before entry points and layout.
        # During migration the version import must exist before the new entry
        # point loads. On later refreshes publish its new value last.
        def install_order(name):
            publish = name == VERSION_MODULE and changes[name] is not None
            return publish, name in retired, name.startswith("layouts/"), name.endswith("/main.js"), name

        for name in sorted(changes, key=install_order):
            dest = app / name
            if dest.resolve() != dest or (dest.read_bytes() if dest.exists() else None) != changes[name]:
                raise RuntimeError("Profile changed during update: " + name)
            if name in retired:
                dest.unlink()
            else:
                put(dest, wanted[name])
            written.append(name)
        for name, data in wanted.items():
            if (app / name).read_bytes() != data:
                raise RuntimeError("WebKit verification failed: " + name)
        put(manifest, encoded(hashes))
    except BaseException:
        for name in reversed(written):
            dest = app / name
            if dest.resolve() == dest and (dest.read_bytes() if dest.is_file() else None) == wanted.get(name):
                if changes[name] is None:
                    dest.unlink()
                else:
                    put(dest, changes[name])
        for folder in new_dirs:
            if folder.is_dir() and not folder.is_symlink() and not any(folder.iterdir()):
                folder.rmdir()
        raise
    print("Verified all WebKit files.")
    return True


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--apply", action="store_true", help="Back up and refresh the WebKit UI")
    try:
        raise SystemExit(0 if update(apply=args.parse_args().apply) else 1)
    except (OSError, ValueError, RuntimeError) as error:
        raise SystemExit(str(error))
