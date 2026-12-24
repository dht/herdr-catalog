from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from scripts.sync import git, plan


class Export(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.src = Path(tmp.name).resolve() / 'source'
        self.dst = self.src.with_name('catalog')
        for repo in (self.src, self.dst):
            repo.mkdir()
            git(repo, 'init', '-q')
        self.name = 'herdr/mods/demo/main.js'
        self.source = self.src / self.name
        self.target = self.dst / 'shared/mods/demo/main.js'
        self.source.parent.mkdir(parents=True)
        self.source.write_text('herdr/mods/demo/')
        (self.src / 'link').symlink_to(self.source)
        self.commit(self.src)

    def commit(self, repo):
        git(repo, 'add', '.')
        git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Fixture')

    def test_preview_uses_committed_content_only(self):
        self.source.write_text('local edit')
        self.assertEqual(plan(self.src, self.dst, [self.name]), [(self.target, 'shared/mods/demo/', 0o644)])
        self.assertFalse(self.target.exists())

    def test_private_files_and_symlinks(self):
        for name in ('.env', 'herdr/data/state.json', 'dir/records/item', 'workspace.local.json', '../outside'):
            with self.assertRaisesRegex(ValueError, 'Excluded'):
                plan(self.src, self.dst, [name])
        with self.assertRaisesRegex(ValueError, 'regular file'):
            plan(self.src, self.dst, ['link'])
        (self.dst / 'shared').symlink_to(self.src)
        with self.assertRaisesRegex(ValueError, 'redirected'):
            plan(self.src, self.dst, [self.name])

    def test_preserves_local_edits_and_deletions(self):
        self.target.parent.mkdir(parents=True)
        self.target.write_text('old')
        self.commit(self.dst)
        self.assertEqual(len(plan(self.src, self.dst, [self.name])), 1)
        self.target.write_text('local')
        for action in (lambda: None, lambda: git(self.dst, 'add', '.'), self.target.unlink):
            action()
            with self.assertRaisesRegex(ValueError, 'local changes'):
                plan(self.src, self.dst, [self.name])
