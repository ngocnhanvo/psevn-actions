#!/usr/bin/env python3
"""Unit regression for the PSE deployment provenance domain transition."""
import importlib.util
from pathlib import Path
import unittest

SOURCE = Path(__file__).resolve().parents[1] / "scripts" / "pse-published-sitemap-revision.py"
spec = importlib.util.spec_from_file_location("pse_sitemap_provenance", SOURCE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

TOKEN = "12345678-1234-1234-1234-123456789abc"
COMMIT = "a" * 40
OLD = "pse.webnvn.com"
NEW = "pse.vn"


def marker(target=NEW, branch="master", revision=TOKEN, commit=COMMIT):
    return {
        "branch": branch,
        "target": target,
        "commit": commit,
        "sitemap_revision": revision,
    }


class DeployedMarkerTest(unittest.TestCase):
    def resolve(self, value, branch="master", client=NEW, migration_from=OLD, migration_to=NEW):
        return module.previous_revision(value, branch, client, migration_from, migration_to)

    def test_current_production_marker_preserves_revision(self):
        self.assertEqual(self.resolve(marker()), TOKEN)

    def test_verified_legacy_marker_refreshes_sitemap(self):
        self.assertEqual(self.resolve(marker(target=OLD)), "missing")

    def test_legacy_development_marker_allowed_for_production_migration(self):
        self.assertEqual(self.resolve(marker(target=OLD, branch="github")), "missing")

    def test_non_migration_disallows_legacy_host(self):
        with self.assertRaisesRegex(RuntimeError, "host mismatch"):
            self.resolve(marker(target=OLD), migration_from="")

    def test_unexpected_origin_cannot_migrate(self):
        with self.assertRaisesRegex(RuntimeError, "host mismatch"):
            self.resolve(marker(target="other.example.com"))

    def test_cannot_migrate_to_unapproved_target(self):
        with self.assertRaisesRegex(RuntimeError, "host mismatch"):
            self.resolve(marker(target=OLD), client="other.example.com")

    def test_unexpected_source_branch_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "source mismatch"):
            self.resolve(marker(target=OLD, branch="untrusted"))

    def test_invalid_legacy_commit_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "host mismatch"):
            self.resolve(marker(target=OLD, commit="invalid"))

    def test_invalid_revision_is_rejected_even_in_migration(self):
        with self.assertRaisesRegex(RuntimeError, "sitemap token"):
            self.resolve(marker(target=OLD, revision="../../bad"))

    def test_non_object_metadata_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "not an object"):
            self.resolve([])

    def test_subsequent_build_uses_new_marker(self):
        self.assertEqual(self.resolve(marker(target=NEW)), TOKEN)


if __name__ == "__main__":
    unittest.main()
