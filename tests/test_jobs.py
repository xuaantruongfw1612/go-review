import unittest
from unittest.mock import patch

from backend import jobs


class JobTests(unittest.TestCase):
    def test_save_failure_is_exposed_after_analysis_completes(self):
        jid = "test1234"
        job = {"id": jid, "state": "queued", "res": {}, "error": None,
               "save_error": None, "total": 1, "created": 0}
        with patch.dict(jobs._JOBS, {jid: job}), \
                patch.object(jobs, "_analyze"), \
                patch.object(jobs.storage, "save", side_effect=OSError("disk full")):
            jobs._run(job, {})
            result = jobs.status(jid)

        self.assertEqual(result["state"], "done")
        self.assertEqual(result["saveError"], "không lưu được ván đã phân tích.")

    def test_cancel_marks_a_queued_job_cancelled(self):
        jid = "test5678"
        job = {"id": jid, "state": "queued", "res": {}, "error": None,
               "save_error": None, "total": 1, "created": 0}
        with patch.dict(jobs._JOBS, {jid: job}):
            self.assertTrue(jobs.cancel(jid))
            self.assertEqual(jobs.status(jid)["state"], "cancelled")


if __name__ == "__main__":
    unittest.main()
