"""Preview a trusted Unity Web build over loopback until the tab closes."""
import http.server
import io
import mimetypes
import os
from pathlib import Path
import re
import secrets
import select
import stat
import sys
from urllib.parse import unquote


# Default, Minimal and PWA templates capture unityInstance in a promise callback.
# Add the meter to the response only. Other templates retain the host's fallback.
READY = re.compile(rb"\.then\s*\(\s*(?:\(\s*unityInstance\s*\)|unityInstance)\s*=>\s*\{")
METER = b"""
  if (typeof unityInstance.GetMetricsInfo === 'function') {
    const herdrMeter = setInterval(() => {
      try {
        const stats = unityInstance.GetMetricsInfo();
        const fps = stats.movingAverageFps || stats.fps;
        window.__herdrGameFPS = Number.isFinite(fps) && fps > 0 ? fps : undefined;
      } catch (_) {
        window.__herdrGameFPS = undefined;
        clearInterval(herdrMeter);
      }
    }, 500);
  }
"""


def preview(html):
    if b"createUnityInstance(" not in html or b"__herdrGameFPS" in html:
        return html
    return READY.sub(lambda match: match[0] + METER, html, count=1)


def build_root(index):
    if not index.is_absolute() or index.name != "index.html" or index.is_symlink() or not index.is_file():
        raise ValueError("Choose index.html from a trusted Unity Web build.")
    build = index.parent / "Build"
    if not build.is_symlink() and build.is_dir():
        names = [p.name for p in build.iterdir() if not p.is_symlink() and p.is_file()]
        if (any(n.endswith(".js") for n in names) and
                any(n.endswith((".wasm", ".wasm.gz", ".wasm.br", ".wasm.unityweb")) for n in names)):
            return index.parent.resolve()
    raise ValueError("Unity Web build missing. Choose the index.html beside Build with JavaScript and WebAssembly.")


def asset(root, name):
    parts = name.split("/")
    if (any(not p or p.startswith(".") or "\\" in p for p in parts) or
            (name not in {"index.html", "manifest.webmanifest", "ServiceWorker.js"} and
             parts[0] not in {"Build", "TemplateData", "StreamingAssets"})):
        raise ValueError
    flags = os.O_RDONLY | os.O_NOFOLLOW
    folder = os.open(root, flags | os.O_DIRECTORY)
    try:
        for part in parts[:-1]:
            child = os.open(part, flags | os.O_DIRECTORY, dir_fd=folder)
            os.close(folder)
            folder = child
        fd = os.open(parts[-1], flags | os.O_NONBLOCK, dir_fd=folder)
    finally:
        os.close(folder)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError
    return os.fdopen(fd, "rb")


class Game(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path = self.path.partition("?")[0]
        if self.headers.get("Host") != self.server.host or not path.startswith(self.server.prefix):
            return self.send_error(404)
        try:
            name = unquote(path[len(self.server.prefix):], errors="strict")
            file = asset(self.directory, name)
        except (OSError, ValueError):
            return self.send_error(404)
        try:
            size = os.fstat(file.fileno()).st_size
            if name == "index.html" and size <= 4 * 1024 * 1024:
                with file:
                    data = preview(file.read())
                file = io.BytesIO(data)
                size = len(data)
            # .unityweb uses the loader's own decompressor, without Content-Encoding.
            encoding = {".br": "br", ".gz": "gzip"}.get(Path(name).suffix)
            plain = name.rsplit(".", 1)[0] if encoding else name
            mime = {".wasm": "application/wasm", ".js": "text/javascript",
                    ".unityweb": "application/octet-stream"}.get(Path(plain).suffix)
            self.send_response(200)
            self.send_header("Content-Type", mime or mimetypes.guess_type(plain)[0] or "application/octet-stream")
            if encoding:
                self.send_header("Content-Encoding", encoding)
            self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
            self.end_headers()
            return file
        except Exception:
            file.close()
            raise

    def log_message(self, *args):
        pass


def serve(root):
    from functools import partial
    handler = partial(Game, directory=str(root))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.host = "127.0.0.1:%d" % server.server_port
        server.prefix = "/" + secrets.token_urlsafe(24) + "/"
        server.timeout = 0.25
        print("http://" + server.host + server.prefix + "index.html", flush=True)
        while not select.select([sys.stdin], [], [], 0)[0] or os.read(0, 1):
            server.handle_request()


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("Choose a Unity Web build's index.html.")
        serve(build_root(Path(sys.argv[1])))
    except (OSError, ValueError) as error:
        print(" ".join(str(error).split())[:320], flush=True)
        sys.exit(1)
