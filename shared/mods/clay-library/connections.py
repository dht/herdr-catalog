"""Read-only MCP inventory for the default personal profiles. Only --verify contacts providers."""
import json
import os
from pathlib import Path
import re
import selectors
import stat
import subprocess
import sys
import time

PROVIDERS = ("codex", "claude", "omp")
SERVICES = {"whatsapp": "WhatsApp", "google-calendar": "Google Calendar", "gmail": "Gmail",
            "slack": "Slack", "atlassian": "Atlassian"}
GOOGLE = ("google-calendar", "gmail")
ENDPOINTS = {"slack": "https://mcp.slack.com/mcp", "atlassian": "https://mcp.atlassian.com/v2/mcp"}
ALIASES = {"google_calendar": "google-calendar", "gcal": "google-calendar",
           "whatsapp-business": "whatsapp", "whatsapp_business": "whatsapp"}
LIMIT = 1024 * 1024


def read_config(path, limit=LIMIT):
    # Skip links, devices, named pipes and oversized profiles. Never include input in errors.
    if path.parent.resolve() != path.parent:
        raise ValueError()
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_size > limit:
            raise ValueError()
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError()
    return data.decode("utf-8")


def codex_servers(text):
    # The bundled macOS Python predates tomllib. Recognize only the simple tables
    # written by 'codex mcp add'. Ignore nested headers, environment and auth fields.
    result = {}
    active = None
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("["):
            active = None
            if "]" not in line:
                raise ValueError()
            match = re.fullmatch(r"""\[mcp_servers\.(["']?)([\w-]+)\1\]\s*(?:#.*)?""", line)
            if match and match[2] in (*SERVICES, *ALIASES, "chatgpt"):
                if match[2] in result:
                    raise ValueError()
                active = result[match[2]] = {}
        elif active is not None:
            key, _, value = line.partition("=")
            if key.strip() in ("command", "args", "url", "enabled"):
                parsed, end = json.JSONDecoder().raw_decode(value.strip())
                tail = value.strip()[end:].strip()
                if tail and not tail.startswith("#"):
                    raise ValueError()
                active[key.strip()] = parsed
    return result


def servers(home, provider):
    paths = {"omp": (".omp/agent/.mcp.json", ".omp/agent/mcp.json"),
             "codex": (".codex/config.toml",), "claude": (".claude.json",)}
    rows = {}
    for rel in paths[provider]:
        try:
            text = read_config(home / rel)
            if provider == "codex":
                return codex_servers(text)
            root = json.loads(text)
            if not isinstance(root, dict) or not isinstance(root.get("mcpServers", {}), dict):
                return None
            rows.update(root.get("mcpServers", {}))
        except FileNotFoundError:
            continue
        except (OSError, ValueError, RecursionError, RuntimeError):
            return None
    return rows


def cached_apps(home):
    # A single cached catalog gives a configuration hint. It never proves live access.
    folder = home / ".codex/cache/codex_apps_tools"
    try:
        if folder.resolve() != folder:
            return set()
        with os.scandir(folder) as files:
            first = next(files, None)
            if first is None or next(files, None) is not None or not first.name.endswith(".json"):
                return set()
        cache = json.loads(read_config(Path(first.path), 6 * LIMIT))
        names = {item["tool"]["name"].partition(".")[0] for item in cache["tools"]}
        return {key for key in GOOGLE if key.replace("-", "_") in names}
    except (OSError, ValueError, RecursionError, RuntimeError, TypeError, KeyError, AttributeError):
        return set()


def executable(home, name):
    dirs = (home / ".local/bin", Path("/opt/homebrew/bin"), Path("/usr/local/bin"),
            home / ".local/share/fnm/aliases/default/bin",
            home / "Library/Application Support/fnm/aliases/default/bin")
    return next((str(d / name) for d in dirs if (d / name).is_file() and os.access(d / name, os.X_OK)), None)


def default_profile(home, provider):
    if provider == "omp" and (os.environ.get("OMP_PROFILE") or os.environ.get("PI_PROFILE")):
        return False
    expected = {"codex": {"CODEX_HOME": ".codex"}, "claude": {"CLAUDE_CONFIG_DIR": ".claude"},
                "omp": {"PI_CONFIG_DIR": ".omp", "PI_CODING_AGENT_DIR": ".omp/agent"}}
    return all(not os.environ.get(k) or Path(os.environ[k]) == home / v for k,v in expected[provider].items())


def configured(row):
    return (isinstance(row, dict) and row.get("enabled", True) is True and row.get("disabled", False) is False
            and any(isinstance(row.get(key), str) and row[key] for key in ("url", "command")))


def bridge(row, path):
    args = row.get("args") if isinstance(row, dict) else None
    return bool(configured(row) and isinstance(args, list) and args and args[0] == str(path)
                and isinstance(row.get("command"), str) and row["command"].split("/")[-1] == "node"
                and path.is_file() and not path.is_symlink())


def app_status(request):
    # app/list is independent of threads. Never create one, dispatch tools or accept elicitations.
    request("initialize", {"clientInfo": {"name": "clay_inventory", "version": "1.0.0"},
                           "capabilities": {"experimentalApi": True}})
    request("initialized", {}, notify=True)
    result = {}
    cursor = None
    for _ in range(4):
        page = request("app/list", {"forceRefetch": True, "limit": 100, "cursor": cursor})
        for app in page["data"]:
            for key in GOOGLE:
                if app.get("name") != SERVICES[key]:
                    continue
                if app.get("isEnabled", True) is False:
                    result[key] = "missing"
                elif app.get("isAccessible") is True:
                    result[key] = "connected"
                elif app.get("isAccessible") is False:
                    result[key] = "needs_auth"
        cursor = page.get("nextCursor")
        if not cursor or len(result) == len(GOOGLE) or not isinstance(cursor, str) or len(cursor) > 4096:
            break
    return result


def google_probe(home, codex):
    deadline = time.monotonic() + 6
    child = subprocess.Popen([codex, "app-server", "--stdio"], cwd=home, stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             env={"HOME": str(home), "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"})
    with child, selectors.DefaultSelector() as poll:
        try:
            poll.register(child.stdout, selectors.EVENT_READ)
            seq = 0
            total = 0
            buffer = bytearray()

            def request(method, params, notify=False):
                nonlocal seq, total
                seq += 1
                message = {"method": method, "params": params}
                if not notify:
                    message["id"] = seq
                child.stdin.write(json.dumps(message).encode() + b"\n")
                child.stdin.flush()
                if notify:
                    return
                while time.monotonic() < deadline:
                    eol = buffer.find(b"\n")
                    if eol < 0:
                        if not poll.select(max(0, deadline-time.monotonic())):
                            break
                        chunk = os.read(child.stdout.fileno(), 65536)
                        total += len(chunk)
                        if not chunk or total > 6 * LIMIT:
                            break
                        buffer.extend(chunk)
                        continue
                    response = json.loads(buffer[:eol])
                    del buffer[:eol+1]
                    if response.get("id") == seq and "method" not in response:
                        return response["result"]
                raise TimeoutError()

            return app_status(request)
        finally:
            try:
                child.stdin.close()
                child.wait(timeout=.2)
            except (OSError, subprocess.TimeoutExpired):
                child.kill()


def phone_probe(home, scripts):
    # Delegate only to the fixed, existing read-only status script. No .env or token handling here.
    node = executable(home, "node")
    script = scripts / "whatsapp-check.mjs"
    if not node or script.resolve() != script or not script.is_file() or script.stat().st_uid != os.getuid():
        return "configured"
    code = subprocess.run([node, str(script)], cwd=home, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          timeout=5, env={"HOME": str(home)}).returncode
    return {0: "connected", 2: "needs_auth"}.get(code, "configured")


def inventory(home, verify=False, selected=PROVIDERS):
    scripts = home / "projects/scratchpad/scripts"
    providers, apps, phones = [], [], []
    for provider in PROVIDERS:
        if provider not in selected:
            continue
        binary = executable(home, provider)
        rows = servers(home, provider) if default_profile(home, provider) else None
        hints = cached_apps(home) if provider == "codex" and rows is not None else set()
        services = []
        providers.append({"id": provider, "available": bool(binary), "services": services})
        for key, name in SERVICES.items():
            server = next((k for k in (rows or {}) if ALIASES.get(k, k) == key), None)
            row = (rows or {}).get(server)
            if key in ENDPOINTS and not server:
                continue
            status = "unknown" if rows is None else "missing"
            if server:
                status = "configured" if configured(row) else "missing"
            entry = {"id": key, "name": name, "status": status, "oauth": False}
            services.append(entry)
            if key in ENDPOINTS and configured(row) and isinstance(row.get("url"), str) and (
                    row["url"].rstrip("/") == ENDPOINTS[key]):
                entry["oauth"] = True
                if provider == "codex":
                    entry["server"] = key
            if key in GOOGLE and rows is not None and not server:
                if provider == "codex":
                    entry["status"] = "configured" if key in hints else "unknown"
                    if binary:
                        apps.append(entry)
                elif provider == "omp" and bridge(rows.get("chatgpt"), scripts / "chatgpt-mcp.mjs"):
                    entry["status"] = "configured"
                    if binary:
                        apps.append(entry)
            if binary and key == "whatsapp" and bridge(row, scripts / "whatsapp-mcp.mjs"):
                phones.append(entry)
    if verify and apps and default_profile(home, "codex") and (codex := executable(home, "codex")):
        try:
            status = google_probe(home, codex)
            for entry in apps:
                entry["status"] = status.get(entry["id"], entry["status"])
        except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
            pass
    if verify and phones:
        try:
            phone = phone_probe(home, scripts)
            for entry in phones:
                entry["status"] = phone
        except (OSError, subprocess.TimeoutExpired, RuntimeError):
            pass
    return {"providers": providers}


def main(args):
    verify = "--verify" in args
    rest = [arg for arg in args if arg != "--verify"]
    if not rest:
        return inventory(Path.home(), verify)
    if len(rest) != 2 or rest[0] != "--providers":
        raise SystemExit(2)
    selected = rest[1].split(",")
    if not 1 <= len(selected) <= len(PROVIDERS) or not set(selected) <= set(PROVIDERS):
        raise SystemExit(2)
    return inventory(Path.home(), verify, selected)


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1:])))
