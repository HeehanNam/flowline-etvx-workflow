import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("flowline_ai_state", Path(__file__).resolve().parents[1] / "app.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DemonstrationStorageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.paths = patch.multiple(module, DATA_DIR=Path(self.temp.name), DB_PATH=Path(self.temp.name) / "test.db")
        self.paths.start()
        self.client = module.app.test_client()
        self.state = {"workflows": [], "instances": [{"id": "run", "tasks": [], "governance": {
            "mode": "demonstration", "simulation": True, "attempts": [{"attemptId": "attempt"}],
            "artifacts": [{"artifactId": "evidence", "sha256": "example"}], "definitionRevisions": []
        }}]}

    def tearDown(self):
        self.paths.stop()
        self.temp.cleanup()

    def test_demo_ledger_round_trip(self):
        self.assertEqual(self.client.put("/api/state", json={"state": self.state}).status_code, 200)
        self.assertEqual(self.client.get("/api/state").json["state"], self.state)

    def test_enforced_or_unknown_mode_never_overwrites_demo(self):
        self.client.put("/api/state", json={"state": self.state})
        for mode, simulation in [("enforced", False), ("future-mode", True), ("demonstration", False)]:
            incoming = copy.deepcopy(self.state)
            incoming["instances"][0]["governance"].update(mode=mode, simulation=simulation)
            self.assertEqual(self.client.put("/api/state", json={"state": incoming}).status_code, 422)
            self.assertEqual(self.client.get("/api/state").json["state"], self.state)

    def test_existing_enforced_state_cannot_be_downgraded_or_deleted(self):
        previous = copy.deepcopy(self.state)
        previous["instances"][0]["governance"].update(mode="enforced", simulation=False)
        with module.connection() as db:
            db.execute("INSERT INTO app_state(id,payload) VALUES(1,?)", (json.dumps(previous),))
        for incoming in [self.state, {"workflows": [], "instances": []}]:
            self.assertEqual(self.client.put("/api/state", json={"state": incoming}).status_code, 422)
        self.assertEqual(self.client.get("/api/state").json["state"], previous)

    def test_malformed_instances_return_actionable_bad_request(self):
        for instances in [{}, [None], ["bad"]]:
            self.assertEqual(self.client.put("/api/state", json={"state": {"workflows": [], "instances": instances}}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
