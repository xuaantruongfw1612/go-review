import errno
import json
import shlex
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

import server
from backend import config, jobs, storage


def new_job(jid="test1234"):
    return {"id": jid, "state": "queued", "res": {}, "error": None, "save_error": None,
            "total": 2, "created": 0}


def request_data():
    return jobs.validate({"size": 5, "komi": 6.5, "moves": [["W", "C3"]]})


ENGINE = """import json, sys, time
query = json.load(sys.stdin)
def emit(turn, **fields):
    data = {"id": query["id"], "rootInfo": {"winrate": 0.5, "scoreLead": 1.25},
            "turnNumber": turn, "moveInfos": [{"move": "pass"}]}
    data.update(fields)
    print(json.dumps(data), flush=True)
"""


class JobTests(unittest.TestCase):
    def test_save_failure_is_exposed_after_analysis_completes(self):
        job = new_job()
        jid = job["id"]
        with patch.dict(jobs._JOBS, {jid: job}), \
                patch.object(jobs, "_analyze"), \
                patch.object(jobs.storage, "save", side_effect=OSError("disk full")):
            jobs._run(job, {})
            result = jobs.status(jid)

        self.assertEqual(result["state"], "done")
        self.assertEqual(result["saveError"], "không lưu được ván đã phân tích.")

    def test_cancel_marks_a_queued_job_cancelled(self):
        job = new_job()
        jid = job["id"]
        with patch.dict(jobs._JOBS, {jid: job}):
            self.assertEqual(jobs.cancel(jid), "cancelled")
            self.assertEqual(jobs.status(jid)["state"], "cancelled")

    def test_cancel_during_engine_execution_skips_save(self):
        job = new_job()

        def analyze(job, req):
            self.assertEqual(jobs.cancel(job["id"]), "cancelling")

        with patch.dict(jobs._JOBS, {job["id"]: job}), \
                patch.object(jobs, "_analyze", side_effect=analyze), \
                patch.object(jobs.storage, "save") as save:
            jobs._run(job, request_data())
            self.assertEqual(jobs.status(job["id"])["state"], "cancelled")
            save.assert_not_called()

    def test_cancel_after_save_begins_does_not_change_completion(self):
        job = new_job()
        entered, release = threading.Event(), threading.Event()

        def save(*_args):
            entered.set()
            release.wait(3)

        with patch.dict(jobs._JOBS, {job["id"]: job}), \
                patch.object(jobs, "_analyze"), \
                patch.object(jobs.storage, "save", side_effect=save):
            worker = threading.Thread(target=jobs._run, args=(job, request_data()))
            worker.start()
            try:
                self.assertTrue(entered.wait(3))
                self.assertEqual(jobs.cancel(job["id"]), "saving")
            finally:
                release.set()
                worker.join(3)
            self.assertEqual(jobs.status(job["id"])["state"], "done")

    def test_worker_processes_queue_in_order_and_skips_cancelled_jobs(self):
        started, release = threading.Event(), threading.Event()
        processed = []

        def analyze(job, req):
            processed.append(req["name"])
            started.set()
            release.wait(3)

        with patch.dict(jobs._JOBS, clear=True), patch.dict(jobs._QUEUE, clear=True), \
                patch.object(jobs.storage, "exists", return_value=False), \
                patch.object(jobs.storage, "save"), patch.object(jobs, "_analyze", side_effect=analyze):
            first = jobs.submit({**request_data(), "name": "first"})
            worker = jobs._WORKER
            try:
                self.assertTrue(started.wait(3))
                for _ in range(10):
                    queued = jobs.submit({**request_data(), "name": "cancelled"})
                    self.assertEqual(jobs.cancel(queued), "cancelled")
                second = jobs.submit({**request_data(), "name": "second"})
                third = jobs.submit({**request_data(), "name": "third"})
                self.assertEqual(list(jobs._QUEUE), [second, third])
                self.assertIs(worker, jobs._WORKER)
            finally:
                release.set()
                worker.join(3)
            self.assertEqual(processed, ["first", "second", "third"])
            self.assertTrue(all(jobs.status(jid)["state"] == "done" for jid in (first, second, third)))

    def test_validate_checks_board_setup_and_turn_order(self):
        self.assertEqual(request_data()["komi"], 6.5)
        base = {"size": 5, "moves": [["B", "A5"]]}
        for change in (
            {"size": 5.5}, {"rules": "aga"}, {"komi": 6.75}, {"moves": [["B", "F2"]]},
            {"moves": [["B", "A6"]]}, {"moves": [["B", "pass"], ["B", "A5"]]},
            {"initialStones": [["B", "pass"]]}, {"initialStones": [["B", "A2"], ["W", "A2"]]},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                jobs.validate({**base, **change})

    def test_engine_results_are_checked_and_sorted_before_save(self):
        job = new_job()
        script = 'assert query["initialPlayer"] == "W"\nemit(1, ownership=[0.15] * 25)\nemit(0)\n'
        with patch.object(jobs.config, "KATAGO", shlex.join([sys.executable, "-u", "-c", ENGINE + script])), \
                patch.object(jobs.storage, "save") as save:
            jobs._run(job, request_data())
        result = save.call_args.args[2]
        self.assertEqual(job["state"], "done")
        self.assertNotIn("own", result[0])
        self.assertEqual(result[1]["own"], [15] * 25)

    def test_bad_engine_results_fail_without_saving(self):
        for script in (
            "emit(0)\n",
            "emit(0)\nemit(0)\n",
            "emit(0)\nemit(2)\n",
            'emit(0, rootInfo={"scoreLead": float("inf"), "winrate": 0.5})\n',
            "emit(0, ownership=[0])\n",
            'emit(0)\nemit(1)\nprint("PRIVATE DIAGNOSTIC", file=sys.stderr)\nsys.exit(1)\n',
        ):
            job = new_job()
            with self.subTest(script=script), \
                    patch.object(jobs.config, "KATAGO", shlex.join([sys.executable, "-u", "-c", ENGINE + script])), \
                    patch.object(jobs.storage, "save") as save, patch("builtins.print") as log:
                jobs._run(job, request_data())
                self.assertEqual(job["state"], "error")
                self.assertNotIn("PRIVATE DIAGNOSTIC", job["error"])
                save.assert_not_called()
                log.assert_called()

    def test_position_asks_for_just_one_turn_and_keeps_candidate_line(self):
        job = new_job()
        req = {**request_data(), "position": 1, "source_id": "acbd1234", "source_key": ("game", 50),
               "visits": config.VISITS_MAX}
        script = ('assert query["analyzeTurns"] == [1]\n'
                  'emit(1, moveInfos=[{"move": "A1", "winrate": 0.4, "scoreLead": -2, "pv": ["A1", "B1"]}])\n')
        with patch.object(jobs.config, "KATAGO", shlex.join([sys.executable, "-u", "-c", ENGINE + script])), \
                patch.object(jobs.storage, "save_position", return_value=True) as save:
            jobs._run(job, req)
        self.assertEqual(job["state"], "done")
        self.assertEqual(job["saved_id"], req["source_id"])
        self.assertEqual(save.call_args.args[2]["candidates"][0]["line"], ["A1", "B1"])
        self.assertEqual(save.call_args.args[2]["analysisVisits"], config.VISITS_MAX)

    def test_trial_hints_use_four_search_threads_and_are_not_archived(self):
        req = jobs.validate({"size": 5, "moves": [], "initialStones": [["B", "C3"]], "nextPlayer": "W"},
                            trial=True)
        job = new_job()
        script = (
            'assert query["initialPlayer"] == "W" and query["analyzeTurns"] == [0]\n'
            'assert query["maxVisits"] == 24 and query["overrideSettings"]["numSearchThreads"] == 4\n'
            'assert not query["includeOwnership"]\n'
            'emit(0, moveInfos=[{"move": "A1", "winrate": 0.4, "scoreLead": -2},'
            '{"move": "B1", "winrate": 0.4, "scoreLead": -3}])\n'
        )
        with patch.object(config, "KATAGO", shlex.join([sys.executable, "-u", "-c", ENGINE + script])), \
                patch.object(storage, "save") as save, patch.object(storage, "save_position") as save_position:
            jobs._run(job, req)
            save.assert_not_called()
            save_position.assert_not_called()
        self.assertEqual(job["state"], "done")
        self.assertEqual(job["result"][0]["best"], "B1")
        self.assertEqual(job["result"][0]["comparisonLead"], -3)

    def test_trial_can_return_both_estimates_in_one_engine_process(self):
        req = jobs.validate({"size": 9, "moves": [["B", "A9"]], "nextPlayer": "W",
                             "comparePrevious": True}, trial=True)
        self.assertEqual(jobs._analysis_turns(req), [0, 1])
        job = new_job()
        script = (
            "import json, sys\n"
            "for turn, line in enumerate(sys.stdin):\n"
            "    q = json.loads(line)\n"
            "    assert q['analyzeTurns'] == [turn] and q['overrideSettings']['numSearchThreads'] == 4\n"
            "    assert q['id'] == ('test1234-before' if turn == 0 else 'test1234')\n"
            "    print(json.dumps({'id': q['id'], 'turnNumber': turn, 'moveInfos': [],\n"
            "                     'rootInfo': {'winrate': 0.5, 'scoreLead': 1.25 + turn}}), flush=True)\n"
        )
        with patch.object(config, "KATAGO", shlex.join([sys.executable, "-u", "-c", script])), \
                patch.object(storage, "save") as save:
            jobs._run(job, req)
            save.assert_not_called()
        self.assertEqual(job["state"], "done")
        self.assertEqual([r["lead"] for r in job["result"]], [1.25, 2.25])
        self.assertEqual(job["result"][-1]["analysisVisits"], 24)

    def test_extra_candidates_keeps_played_score_from_full_katago_result(self):
        options = [("A5", -2), ("A4", -1), ("A3", 2), ("B4", 3), ("D4", 10), ("E5", 9), ("C5", 4)]
        response = {"rootInfo": {"winrate": .5, "scoreLead": 0},
                    "moveInfos": [{"move": m, "scoreLead": pts, "winrate": .5} for m, pts in options]}
        result = jobs._entry(response, 5, "W", "B4", False)
        self.assertEqual(result["playedLead"], 3)
        self.assertEqual([c["move"] for c in result["candidates"]], ["A5", "A4", "A3", "D4", "E5"])
        self.assertTrue(all(c["extra"] for c in result["candidates"][3:]))

    def test_timeouts_are_independent_of_engine_messages(self):
        script = "while True:\n print('engine heartbeat', flush=True)\n time.sleep(0.02)\n"
        command = shlex.join([sys.executable, "-u", "-c", ENGINE + script])
        for idle, total, message in ((0.2, 2, "không trả kết quả"), (2, 0.2, "tối đa")):
            job = new_job()
            with self.subTest(message=message), \
                    patch.object(config, "KATAGO", command), \
                    patch.object(config, "IDLE_TIMEOUT", idle), patch.object(config, "JOB_TIMEOUT", total), \
                    patch.object(storage, "save") as save, patch("builtins.print"):
                jobs._run(job, request_data())
                self.assertEqual(job["state"], "error")
                self.assertIn(message, job["error"])
                save.assert_not_called()

    def test_saved_game_can_be_reopened_and_updated_in_restored_directory(self):
        with tempfile.TemporaryDirectory() as source, tempfile.TemporaryDirectory() as backup, \
                patch.object(config, "SAVE_DIR", source):
            gid = "a1b2c3d4"
            req = request_data()
            storage.save(gid, req, [{"wr": 0.5, "lead": 0.0}, {"wr": 0.5, "lead": 1.0}])
            copy = storage.load_raw(gid)
            with open(f"{backup}/{gid}.json", "wb") as f:
                f.write(copy)
            with patch.object(config, "SAVE_DIR", backup):
                self.assertEqual(storage.list_games()[0]["id"], gid)
                self.assertTrue(storage.rename(gid, "Ván cũ"))
                storage.save("a1b2c3d5", req, [])
                self.assertEqual(json.loads(storage.load_raw(gid))["name"], "Ván cũ")
                self.assertEqual(len(storage.list_games()), 1)

    def test_occupied_port_does_not_fall_back_to_another_port(self):
        with patch.object(server, "ThreadingHTTPServer", side_effect=OSError(errno.EADDRINUSE, "busy")) as start:
            with self.assertRaisesRegex(SystemExit, "GOREVIEW_PORT"):
                server.open_server()
            start.assert_called_once()


if __name__ == "__main__":
    unittest.main()
