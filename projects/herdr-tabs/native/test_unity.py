import io
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import unity


class Request:
    def __init__(self, path, host, method):
        self.input = io.BytesIO(f"{method} {path} HTTP/1.0\r\nHost: {host}\r\n\r\n".encode())
        self.output = io.BytesIO()

    def makefile(self, *args):
        return self.input

    def sendall(self, data):
        self.output.write(data)


class UnityPane(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.build = self.root / "Build"
        self.build.mkdir()
        self.index = self.root / "index.html"
        self.html = b"createUnityInstance(canvas, config).then((unityInstance) => {loaded = true;});"
        self.index.write_bytes(self.html)
        (self.build / "Test.loader.js").write_bytes(b"loader")
        (self.build / "Test.wasm").write_bytes(b"wasm")

    def request(self, path, host="127.0.0.1:1234", method="GET"):
        server = SimpleNamespace(host="127.0.0.1:1234", prefix="/preview/")
        req = Request(path, host, method)
        unity.Game(req, ("127.0.0.1", 1235), server, directory=str(self.root))
        return req.output.getvalue()

    def test_build(self):
        self.assertEqual(unity.build_root(self.index), self.root.resolve())
        with self.assertRaises(ValueError):
            unity.build_root(Path("index.html"))
        (self.build / "Test.wasm").unlink()
        with self.assertRaisesRegex(ValueError, "missing"):
            unity.build_root(self.index)
        (self.build / "Test.wasm.br").write_bytes(b"brotli")
        self.assertEqual(unity.build_root(self.index), self.root.resolve())

    def test_content_types(self):
        for name, mime, encoding in [
                ("game.wasm", "application/wasm", None),
                ("game.wasm.br", "application/wasm", "br"),
                ("game.framework.js.gz", "text/javascript", "gzip"),
                ("game.data.unityweb", "application/octet-stream", None)]:
            (self.build / name).write_bytes(b"sample")
            out = self.request("/preview/Build/" + name + "?abc")
            self.assertIn(b"200 OK", out)
            self.assertIn(mime.encode(), out)
            if encoding:
                self.assertIn(b"Content-Encoding: " + encoding.encode(), out)
            else:
                self.assertNotIn(b"Content-Encoding:", out)
            self.assertTrue(out.endswith(b"sample"))
            self.assertIn(b"Cross-Origin-Embedder-Policy: require-corp", out)
        self.assertFalse(self.request("/preview/Build/game.wasm", method="HEAD").endswith(b"sample"))

    def test_streaming_assets(self):
        textures = self.root / "StreamingAssets" / "textures"
        textures.mkdir(parents=True)
        (textures / "map 2.png").write_bytes(b"image")
        self.assertTrue(self.request("/preview/StreamingAssets/textures/map%202.png").endswith(b"image"))

    def test_only_build_files(self):
        (self.root / "private.txt").write_text("no")
        (self.build / ".hidden").write_text("no")
        (self.build / "link").symlink_to(self.root / "private.txt")
        (self.root / "TemplateData").symlink_to(self.root)
        for path in ("/index.html", "/preview/Build", "/preview/private.txt", "/preview/Build/../private.txt",
                     "/preview/Build/%2E%2E/private.txt", "/preview/Build/link", "/preview/Build/.hidden",
                     "/preview/Build/%00", "/preview/TemplateData/private.txt", "/preview/Build//Test.wasm"):
            self.assertIn(b"404", self.request(path), path)
        self.assertIn(b"404", self.request("/preview/index.html", "example.test"))

    def test_unmodified_source_and_engine_meter(self):
        headers, script = self.request("/preview/index.html").split(b"\r\n\r\n", 1)
        self.assertIn(f"Content-Length: {len(script)}".encode(), headers)
        self.assertEqual(self.index.read_bytes(), self.html)
        self.assertEqual(unity.preview(script), script)
        self.assertEqual(unity.preview(b"custom HTML"), b"custom HTML")
        self.assertIn(b"GetMetricsInfo", script)
        harness = """
        const assert = require('node:assert/strict');
        const window = {}, canvas = {}, config = {};
        let update, loaded = false, stats = {movingAverageFps: 42, fps: 60};
        const setInterval = fn => update = fn;
        const createUnityInstance = () => ({then: fn => fn({GetMetricsInfo: () => stats})});
        """ + script.decode() + """
        assert(loaded);
        update();
        assert.equal(window.__herdrGameFPS, 42);
        stats = {fps: 30};
        update();
        assert.equal(window.__herdrGameFPS, 30);
        stats = {fps: Infinity};
        update();
        assert.equal(window.__herdrGameFPS, undefined);
        """
        subprocess.run(["node", "-e", harness], check=True)

    def test_server_closes_on_eof(self):
        with patch.object(unity.http.server, "ThreadingHTTPServer") as factory, \
                patch.object(unity.select, "select", side_effect=[([], [], []), ([1], [], [])]), \
                patch.object(unity.os, "read", return_value=b""), patch("sys.stdout", new=io.StringIO()) as output:
            server = factory.return_value.__enter__.return_value
            server.server_port = 4321
            unity.serve(self.root)
            self.assertEqual(factory.call_args[0][0], ("127.0.0.1", 0))
            server.handle_request.assert_called_once()
            factory.return_value.__exit__.assert_called_once()
            self.assertRegex(output.getvalue(), r"^http://127\.0\.0\.1:4321/[-A-Za-z0-9_]+/index\.html\n$")


if __name__ == "__main__":
    unittest.main()
