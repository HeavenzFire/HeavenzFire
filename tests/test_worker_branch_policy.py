import unittest

from scripts.verify_worker_branch import verify_branch


class WorkerBranchPolicyTests(unittest.TestCase):
    def test_accepts_worker_feature_branch(self):
        verify_branch("feat/w7-2-ci", "push")

    def test_rejects_main(self):
        with self.assertRaises(ValueError):
            verify_branch("main", "push")

    def test_rejects_unclassified_branch(self):
        with self.assertRaises(ValueError):
            verify_branch("experiment", "push")

    def test_pull_request_must_target_main(self):
        with self.assertRaises(ValueError):
            verify_branch("worker/w7-2", "pull_request", "develop")

    def test_accepts_semver_release_tag(self):
        verify_branch("v1.2.3", "release", allow_tag=True)

    def test_rejects_non_semver_release_tag(self):
        with self.assertRaises(ValueError):
            verify_branch("latest", "release", allow_tag=True)


if __name__ == "__main__":
    unittest.main()
