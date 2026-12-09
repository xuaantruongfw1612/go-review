import copy
import tempfile
import unittest
from unittest.mock import Mock, patch

from backend import backup, config, jobs, storage
from backend.handler import Handler


class LibraryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        directory = patch.object(config, "SAVE_DIR", tmp.name)
        directory.start()
        self.addCleanup(directory.stop)
        self.body = {"size": 9, "moves": [["B", "A9"], ["W", "B9"]],
                     "komi": 6.5, "visits": 50, "name": "Ván mẫu",
                     "initialStones": [["B", "F5"], ["W", "G5"]]}
        self.req = jobs.validate(self.body)
        self.result = [{"wr": 0.5, "lead": 0.0, "best": "pass"} for _ in range(3)]
        self.gid = storage.save("abcd1234", self.req, self.result)

    def test_duplicate_is_returned_without_running_unless_forced(self):
        handler = object.__new__(Handler)
        handler._json = Mock()
        same = {**self.body, "name": "File mới", "initialStones": self.body["initialStones"][::-1]}
        with patch.object(jobs, "submit", return_value="0123abcd") as submit:
            handler._analyze(same, "")
            handler._json.assert_called_once_with(200, {"existing": {"id": self.gid, "name": "Ván mẫu"}})
            submit.assert_not_called()

            handler._analyze({**same, "force": True}, "")
            submit.assert_called_once()
            handler._json.assert_called_with(200, {"id": "0123abcd"})
        self.assertIsNone(storage.find_match({**self.req, "visits": 100}))

    def test_position_and_notes_survive_reanalysis(self):
        storage.update_review(self.gid, {"position": 2})
        storage.update_review(self.gid, {"turn": 1, "note": "  Giữ tiên thủ "})
        storage.update_review(self.gid, {"turn": 1, "marked": True})
        game = storage.read_game(self.gid)
        detail = {**self.result[0], "analysisVisits": 200}
        self.assertTrue(storage.save_position(self.gid, 1, detail, storage.game_key(game)))
        self.assertFalse(storage.save_position(self.gid, 1, detail, ("wrong game", 50)))
        self.assertEqual(storage.save("fedc1234", self.req, self.result), self.gid)
        saved = storage.read_game(self.gid)
        self.assertEqual(saved["review"], {"position": 2, "turns": {"1": {"note": "Giữ tiên thủ", "marked": True}}})
        self.assertEqual(saved["details"]["1"], detail)
        self.assertEqual(saved["res"], self.result)
        storage.update_review(self.gid, {"turn": 1, "marked": False, "note": ""})
        self.assertEqual(storage.read_game(self.gid)["review"]["turns"], {})

    def test_restore_previews_and_skips_duplicates_without_overwrite(self):
        storage.update_review(self.gid, {"position": 1, "turn": 1, "note": "Bản gốc"})
        payload = backup.export_library()
        payload["games"][0]["review"]["turns"]["1"]["note"] = "Bản cũ"
        new_game = {**copy.deepcopy(payload["games"][0]), "visits": 100, "name": "Ván sâu"}
        payload["games"].append(new_game)
        preview = backup.restore_library(payload, False)
        self.assertEqual(preview, {"added": 1, "skipped": 1, "remaining": 0})
        self.assertEqual(len(storage.list_games()), 1)
        self.assertEqual(backup.restore_library(payload, True), preview)
        self.assertEqual(storage.read_game(self.gid)["review"]["turns"]["1"]["note"], "Bản gốc")
        restored = next(game for game in storage.list_games() if game["visits"] == 100)
        self.assertNotEqual(restored["id"], self.gid)
        self.assertEqual(storage.read_game(restored["id"])["review"]["position"], 1)
        self.assertEqual(backup.restore_library(payload, True)["added"], 0)

    def test_invalid_restore_does_not_add_any_games(self):
        payload = backup.export_library()
        valid = {**payload["games"][0], "visits": 100}
        payload["games"] = [valid, {**valid, "res": []}]
        with self.assertRaisesRegex(ValueError, "ván số 2"):
            backup.restore_library(payload, True)
        self.assertEqual(len(storage.list_games()), 1)

    def test_full_analysis_cannot_overwrite_unrelated_existing_id(self):
        different = {**self.req, "visits": 30}
        allocated = storage.save(self.gid, different, self.result)
        self.assertNotEqual(allocated, self.gid)
        self.assertEqual(storage.read_game(self.gid)["visits"], 50)

    def test_position_request_keeps_saved_history_and_uses_higher_depth(self):
        handler = object.__new__(Handler)
        handler._json = Mock()
        with patch.object(jobs, "submit", return_value="0123abcd") as submit:
            handler._position({"turn": 1}, self.gid)
        req = submit.call_args.args[0]
        self.assertEqual(req["moves"], self.body["moves"])
        self.assertEqual(req["position"], 1)
        self.assertEqual(req["visits"], config.VISITS_MAX)
        self.assertEqual(req["source_id"], self.gid)
        handler._json.assert_called_once_with(200, {"id": "0123abcd"})
