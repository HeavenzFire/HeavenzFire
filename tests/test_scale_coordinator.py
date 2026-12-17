import unittest

from tools.scale_coordinator import (
    MAX_CONCURRENCY,
    QUOTA_CEILING_EXCLUSIVE,
    dispatch,
    finish,
    initial_state,
    record_quota,
    validate_state,
)


class ScaleCoordinatorTests(unittest.TestCase):
    def test_wave_dispatch_is_capped_at_five(self):
        state = initial_state()
        assigned = dispatch(state)
        self.assertEqual(len(assigned), MAX_CONCURRENCY)
        self.assertEqual(len(state["slots"]), 5)
        self.assertEqual(sum(t["status"] == "queued" for t in state["tasks"]), 4)
        validate_state(state)

    def test_completion_releases_and_refills_slot_without_collision(self):
        state = initial_state()
        first_wave = dispatch(state)
        first_task = first_wave[0]["task_id"]
        task = next(t for t in state["tasks"] if t["id"] == first_task)
        finish(
            state,
            first_task,
            "blocked",
            {
                "repo": task["repo"],
                "branch": task["branch"],
                "head_sha": task["head_sha"],
                "counts": {"source_bytes_acquired": 0},
                "status": "blocked",
                "blocker": "Fixture blocker",
                "evidence_refs": ["test://fixture"],
                "updated_at_utc": "2026-12-17T00:00:00Z",
            },
        )
        refill = dispatch(state)
        self.assertEqual(len(refill), 1)
        self.assertEqual(refill[0]["slot"], "slot-1")
        self.assertEqual(len(state["slots"]), 5)
        validate_state(state)

    def test_quota_cannot_reach_or_exceed_hard_ceiling(self):
        state = initial_state()
        dispatch(state)
        with self.assertRaises(ValueError):
            record_quota(state, QUOTA_CEILING_EXCLUSIVE - 16.0, "slot-1")
        self.assertEqual(state["policy"]["quota_used_pct"], 16.0)

    def test_quota_requires_active_slot_and_per_slot_budget(self):
        state = initial_state()
        dispatch(state)
        with self.assertRaises(ValueError):
            record_quota(state, 0.6, "slot-1")
        with self.assertRaises(ValueError):
            record_quota(state, 0.1, "slot-99")
        record_quota(state, 0.25, "slot-1")
        self.assertEqual(state["policy"]["quota_used_pct"], 16.25)

    def test_global_quota_ceiling_rejects_last_quarter_point(self):
        state = initial_state()
        dispatch(state)
        state["policy"]["quota_used_pct"] = 19.75
        with self.assertRaises(ValueError):
            record_quota(state, 0.25, "slot-1")
        self.assertEqual(state["policy"]["quota_used_pct"], 19.75)

    def test_quota_budget_is_cumulative_per_task(self):
        state = initial_state()
        dispatch(state)
        record_quota(state, 0.3, "slot-1")
        with self.assertRaises(ValueError):
            record_quota(state, 0.3, "slot-1")

    def test_non_finite_quota_is_rejected(self):
        state = initial_state()
        dispatch(state)
        with self.assertRaises(ValueError):
            record_quota(state, float("nan"), "slot-1")

    def test_done_requires_counts_and_evidence_references(self):
        state = initial_state()
        dispatch(state)
        task = state["tasks"][0]
        with self.assertRaises(ValueError):
            finish(
                state,
                task["id"],
                "done",
                {
                    "repo": task["repo"],
                    "branch": task["branch"],
                    "head_sha": task["head_sha"],
                    "counts": {},
                    "status": "done",
                    "blocker": None,
                    "evidence_refs": [],
                    "updated_at_utc": "2026-12-17T00:00:00Z",
                },
            )

    def test_evidence_must_match_registered_branch_and_head(self):
        state = initial_state()
        dispatch(state)
        task = state["tasks"][0]
        with self.assertRaises(ValueError):
            finish(
                state,
                task["id"],
                "blocked",
                {
                    "repo": task["repo"],
                    "branch": task["branch"],
                    "head_sha": "0" * 40,
                    "counts": {"checks": 0},
                    "status": "blocked",
                    "blocker": "Mismatch",
                    "evidence_refs": ["test://fixture"],
                    "updated_at_utc": "2026-12-17T00:00:00Z",
                },
            )


if __name__ == "__main__":
    unittest.main()
