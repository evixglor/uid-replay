"""The restore contract is checked independently of the HTML viewer."""

import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path

import uid_replay as u
from test_replay import key, pair


class RestoreTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b = pair()
        self.a["members"][1][2] = None
        self.b["members"][2][2] = 155
        self.scores = [0.125, -0.75, 4]
        self.checkpoint = {
            "format": "uid-replay/scores/1",
            "netuid": 1,
            "genesis": u.FINNEY,
            "height": 100,
            "block_hash": self.a["block_hash"],
            "scores": list(self.scores),
        }

    def test_build_checkpoint_takes_a_detached_copy(self):
        saved = u.make_checkpoint(self.a, self.scores)
        self.scores.clear()
        self.assertEqual(saved, self.checkpoint)

    def test_hold_and_reset_both_clear_nonzero_scores(self):
        p = u.restore_plan(self.a, self.b, self.checkpoint)
        self.assertEqual(p["scores"], [0.125, 0, 0])
        self.assertEqual(p["review_uids"], [1])
        self.assertEqual(p["cleared_nonzero"], 2)
        self.assertEqual(p["retired_nonzero"], 0)
        self.assertEqual(p["before"]["height"], 100)
        self.assertEqual(p["after"]["height"], 200)
        self.assertEqual(self.checkpoint["scores"], self.scores)
        self.assertRaises(ValueError, u.restore_plan, self.a, self.b, p)

    def test_shrink_separates_retired_slots_from_cleared_slots(self):
        self.b["size"] = 2
        self.b["members"].pop()
        self.checkpoint["scores"][1] = 0
        p = u.restore_plan(self.a, self.b, self.checkpoint)
        self.assertEqual(p["scores"], [0.125, 0])
        self.assertEqual((p["cleared_nonzero"], p["retired_nonzero"]), (0, 1))

    def test_synthetic_checkpoint_keeps_label_in_private_plan(self):
        marked = {**self.checkpoint, "synthetic": True, "note": "local"}
        plan = u.restore_plan(self.a, self.b, marked)
        self.assertTrue(plan.get("synthetic"))
        self.assertNotIn("note", plan)
        with self.assertRaises(ValueError):
            u.restore_plan(self.a, self.b, {**marked, "synthetic": "false"})

    def test_sample_checkpoint_and_report_match(self):
        file = u.HERE / "example-scores.json"
        self.assertTrue(file.is_file())
        saved = json.loads(file.read_bytes())
        p = u.restore_plan(*u.load_pair(u.HERE / "sample.json"), saved)
        self.assertTrue(p.get("synthetic"))
        self.assertEqual(p["cleared_nonzero"], 101)
        self.assertEqual(p["scores"][0], 0.1)
        self.assertEqual(p["scores"][11], 0)

    def test_growth_does_not_read_past_checkpoint(self):
        self.b["size"] = 4
        self.b["members"].append([3, key(4), 170])
        self.assertEqual(
            u.restore_plan(self.a, self.b, self.checkpoint)["scores"], [0.125, 0, 0, 0]
        )

    def test_wrong_checkpoint_never_applied_even_at_same_size(self):
        for field, value in [
            ("format", "uid-replay/1"),
            ("netuid", True),
            ("netuid", 2),
            ("height", 101),
            ("height", 100.0),
            ("block_hash", self.b["block_hash"]),
            ("genesis", "0x" + "a" * 64),
            ("scores", [1]),
            ("scores", [0, False, 2]),
            ("scores", [0, 2, float("inf")]),
            ("scores", [0, 1, 2**53]),
        ]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                u.restore_plan(self.a, self.b, {**self.checkpoint, field: value})
        for item in [None, [], {}, {"format": "uid-replay/scores/1"}]:
            with self.assertRaises(ValueError):
                u.restore_plan(self.a, self.b, item)


class CommandTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.a, b = pair()
        b["members"][1][2] = 130
        self.bundle = self.root / "pair.json"
        self.checkpoint = self.root / "checkpoint.json"
        self.plan = self.root / "plan.json"
        self.bundle.write_text(json.dumps({"format": u.FORMAT, "before": self.a, "after": b}))
        self.saved = {
            "format": "uid-replay/scores/1",
            "genesis": u.FINNEY,
            "netuid": 1,
            "height": 100,
            "block_hash": self.a["block_hash"],
            "scores": [0.57382, 2, 1],
        }
        self.checkpoint.write_text(json.dumps(self.saved))

    def cli(self, *args):
        buf = io.StringIO()
        with contextlib.redirect_stderr(buf), contextlib.redirect_stdout(buf):
            try:
                code = u.main([str(self.bundle), *map(str, args)])
            except SystemExit as exc:
                code = exc.code
        return code, buf.getvalue()

    def test_no_scores_in_public_exports(self):
        files = [self.root / name for name in ("audit.json", "rows.csv", "view.html")]
        code, log = self.cli(
            "--checkpoint",
            self.checkpoint,
            "--plan",
            self.plan,
            "--json",
            files[0],
            "--csv",
            files[1],
            "--html",
            files[2],
            "--check",
        )
        self.assertEqual(code, 1, log)
        self.assertEqual(json.loads(self.plan.read_bytes())["scores"], [0.57382, 0, 1])
        self.assertNotIn("0.57382", log)
        for f in files:
            self.assertNotIn("0.57382", f.read_text(encoding="utf-8"))

    def test_plan_must_be_new_even_on_rerun(self):
        self.plan.write_text("existing")
        code, log = self.cli("--checkpoint", self.checkpoint, "--plan", self.plan)
        self.assertEqual(code, 2)
        self.assertIn("exist", log.lower())
        self.assertEqual(self.plan.read_text(), "existing")

    def test_bad_checkpoint_fails_before_any_export(self):
        audit = self.root / "report.json"
        for raw in [
            '{"height":100,"height":101}',
            json.dumps({**self.saved, "height": 200}),
            json.dumps({**self.saved, "scores": [0, 1, float("nan")]}),
        ]:
            self.checkpoint.write_text(raw)
            code, log = self.cli(
                "--checkpoint", self.checkpoint, "--plan", self.plan, "--json", audit
            )
            self.assertEqual(code, 2)
            self.assertNotIn("unrecognized arguments", log)
            self.assertFalse(audit.exists() or self.plan.exists())

    def test_alias_via_hard_link_does_not_clobber_input(self):
        target = self.root / "alias"
        try:
            os.link(self.bundle, target)
        except OSError:
            self.skipTest("volume does not support hard links")
        original = self.bundle.read_bytes()
        self.assertEqual(self.cli("--json", target)[0], 2)
        self.assertEqual(self.bundle.read_bytes(), original)

    def test_invalid_export_destination_precedes_other_writes(self):
        report = self.root / "report.json"
        self.assertEqual(self.cli("--json", report, "--csv", self.root)[0], 2)
        self.assertFalse(report.exists())

    def test_pair_rejects_nonstandard_json_numbers_even_in_metadata(self):
        self.bundle.write_text('{"extra":NaN,' + self.bundle.read_text()[1:])
        self.assertEqual(self.cli()[0], 2)

    def test_version(self):
        code, log = self.cli("--version")
        self.assertEqual(code, 0)
        self.assertIn("0.3.0", log)

    def test_html_refuses_unsafe_browser_integer_but_json_retains_it(self):
        pair_data = json.loads(self.bundle.read_bytes())
        pair_data["after"]["height"] = 2**53 + 1
        self.bundle.write_text(json.dumps(pair_data))
        html, output = self.root / "page.html", self.root / "result.json"
        self.assertEqual(self.cli("--html", html)[0], 2)
        self.assertFalse(html.exists())
        self.assertEqual(self.cli("--json", output)[0], 0)
        self.assertEqual(json.loads(output.read_bytes())["after"]["height"], 2**53 + 1)

    def test_summary_needs_no_plan_and_plan_requires_checkpoint(self):
        code, log = self.cli("--checkpoint", self.checkpoint)
        self.assertEqual(code, 0)
        self.assertIn("1 nonzero cleared", log)
        self.assertEqual(self.cli("--plan", self.plan)[0], 2)
        self.assertFalse(self.plan.exists())
