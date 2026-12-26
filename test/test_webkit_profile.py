from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
import importlib.util

CATALOG = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("webkit", CATALOG / "projects/herdr-tabs/native/webkit_profile.py")
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)


class ProfileTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / 'herdr-webkit-lab'
        self.app = self.root / 'app'
        for name, data in profile.files(self.root, overrides=False).items():
            dst = self.app / name
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)
        self.legacy = self.root.parent / 'stock'
        self.legacy.mkdir()
        self.original = self.app / 'mods/clay-spaces/main.js'

    def update(self, apply=True):
        with redirect_stdout(StringIO()):
            return profile.update(self.root, apply)

    def test_version_tracks_content_and_ignores_its_own_module(self):
        files = profile.files(self.root)
        key = 'mods/clay-spaces/version.js'
        version = profile.ui_version(files)
        self.assertRegex(version, '^v[0-9a-f]{6}$')
        self.assertIn(version.encode(), files[key])
        self.assertEqual(version, profile.ui_version({**files, key: b'placeholder'}))
        for name in ['mods/clay-library/main.js', 'mods/clay-library/audio-tools.html',
                     'mods/clay-library/avatar-builder.png', 'layouts/clay.json']:
            self.assertNotEqual(version, profile.ui_version({**files, name: b'change'}))

    def test_version_moves_from_tabs_to_sidebar_without_broken_imports(self):
        previous = 'mods/clay-tabs/version.js'
        current = 'mods/clay-spaces/version.js'
        self.update()
        old = profile.files(self.root)
        old[previous] = old.pop(current)
        old['mods/clay-tabs/main.js'] = b'import {version} from "./version.js";'
        old['mods/clay-spaces/main.js'] = b'// previous sidebar'
        with mock.patch.object(profile, 'files', return_value=old):
            self.update()

        put = profile.put
        def check_imports(path, data):
            if path == self.original:
                self.assertTrue((self.app / current).is_file())
            if path == self.app / 'mods/clay-tabs/main.js':
                self.assertTrue((self.app / previous).is_file())
            put(path, data)

        with mock.patch.object(profile, 'put', check_imports):
            self.update()
        self.assertFalse((self.app / previous).exists())
        self.assertTrue(self.update(False))

    def test_webkit_only_and_repeatable(self):
        self.assertFalse(self.update(False))
        self.assertFalse((self.root / 'catalog-files.json').exists())
        with mock.patch.dict('os.environ', {'HERDR_APP_HOME': str(self.legacy)}):
            self.assertTrue(self.update())
        self.assertTrue(self.update(False))
        self.assertTrue(self.update())
        self.assertEqual(list(self.legacy.iterdir()), [])
        self.assertEqual(len(list(self.root.glob('before-webkit-*'))), 1)
        self.assertIn('clay.orchestrator.pin', self.original.read_text())
        self.assertEqual(len(list((self.app / 'mods/clay-library').glob('avatar-*.svg'))), 12)
        self.assertTrue((self.app / 'mods/local-sqlite/main.js').is_file())
        with self.assertRaises(ValueError):
            profile.update(self.legacy, True)

    def test_reject_redirects_and_local_edits_before_writing(self):
        self.original.write_text('personal edits')
        with self.assertRaisesRegex(ValueError, 'Preserving local changes'):
            self.update()
        self.assertEqual(self.original.read_text(), 'personal edits')
        self.original.unlink()
        self.original.symlink_to(self.legacy / 'main.js')
        with self.assertRaisesRegex(ValueError, 'redirected'):
            self.update()
        self.assertFalse((self.legacy / 'main.js').exists())

    def test_rollback_on_partial_install(self):
        before = {p:p.read_bytes() for p in self.app.rglob('*') if p.is_file()}
        put = profile.put
        def fail(dest, data):
            if dest == self.original:
                raise OSError('paused')
            put(dest, data)
        with mock.patch.object(profile, 'put', fail), self.assertRaises(OSError):
            self.update()
        self.assertEqual(before, {p:p.read_bytes() for p in self.app.rglob('*') if p.is_file()})

    def test_changed_asset_removal_is_backed_up_and_local_edits_survive(self):
        self.update()
        current = profile.files(self.root)
        relative = 'mods/clay-library/temporary.svg'
        target = self.app / relative
        asset = b'<svg/>'
        with mock.patch.object(profile, 'files', return_value={**current, relative: asset}):
            self.assertTrue(self.update())
        self.assertEqual(target.read_bytes(), asset)
        target.write_text('personal changes')
        with self.assertRaisesRegex(ValueError, 'Preserving local changes'):
            self.update()
        self.assertEqual(target.read_text(), 'personal changes')
        target.write_bytes(asset)
        self.assertTrue(self.update())
        self.assertFalse(target.exists())
        self.assertTrue(any(p.read_bytes()==asset for p in self.root.glob('before-webkit-ui-*/'+relative)))
