"""Offline contract tests. Run with python -m unittest -v."""

import contextlib
import csv
import io
import json
import random
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import uid_replay as u


def key(n):
    return u.fingerprint("0x" + f"{n:064x}")


def pair():
    def snap(h):
        return {
            "genesis": u.FINNEY,
            "netuid": 1,
            "height": h,
            "block_hash": "0x" + f"{h:064x}",
            "network_registered_at": 1,
            "incarnation": None,
            "size": 3,
            "members": [[i, key(i + 1), i + 10] for i in range(3)],
        }

    return snap(100), snap(200)


class DecisionTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b = pair()

    def plan(self):
        return u.plan_scores(self.a, self.b, [0.2, 0.3, 0.5])

    def test_exact(self):
        self.assertEqual(self.plan(), [0.2, 0.3, 0.5])

    def test_key_change_same_time(self):
        self.b["members"][1][1] = key(9)
        self.assertEqual(self.plan(), [0.2, 0, 0.5])

    def test_same_key_re_registered(self):
        self.b["members"][0][2] = 170
        self.assertEqual(self.plan(), [0, 0.3, 0.5])
        self.assertEqual(u.audit(self.a, self.b)["decisions"][0]["reason"], "registration_changed")

    def test_reused_netuid(self):
        self.b["network_registered_at"] = 150
        self.assertEqual(self.plan(), [0, 0, 0])

    def test_incarnation_change(self):
        self.a["incarnation"], self.b["incarnation"] = 2, 3
        self.assertEqual(self.plan(), [0, 0, 0])

    def test_one_missing_counter(self):
        self.b["incarnation"] = 1
        self.assertEqual(u.audit(self.a, self.b)["counts"]["hold"], 3)

    def test_no_subnet_identity(self):
        self.a.pop("network_registered_at")
        self.b.pop("network_registered_at")
        self.assertEqual(self.plan(), [0, 0, 0])

    def test_missing_registration(self):
        for unknown in [None, 0]:
            self.a["members"][1][2] = self.b["members"][1][2] = unknown
            self.assertEqual(self.plan(), [0.2, 0, 0.5])
            self.assertEqual(u.audit(self.a, self.b)["counts"]["hold"], 1)

    def test_change_never_migrates_scores(self):
        m = self.b["members"]
        m[0][1], m[2][1] = m[2][1], m[0][1]
        r = u.audit(self.a, self.b)
        self.assertEqual(r["moved_keys"], 2)
        self.assertEqual(r["decisions"][2]["prior_uid_of_new_key"], 0)
        self.assertEqual(self.plan(), [0, 0.3, 0])

    def test_grow_and_shrink(self):
        self.b["members"].append([3, key(17), 180])
        self.b["size"] = 4
        self.assertEqual(self.plan(), [0.2, 0.3, 0.5, 0])
        del self.b["members"][2:]
        self.b["size"] = 2
        self.assertEqual(self.plan(), [0.2, 0.3])
        self.assertEqual(u.audit(self.a, self.b)["counts"]["drop"], 1)

    def test_truncated_snapshot_is_not_a_shrink(self):
        self.b["members"].pop()
        with self.assertRaisesRegex(ValueError, "Member count"):
            self.plan()

    def test_uid_order_and_uniqueness(self):
        for row in [
            [2, key(5), 10],
            [1, key(1), 10],
            [True, key(5), 10],
            [1, key(5), 201],
            [1, "x", 10],
            [1, key(5)],
        ]:
            self.b["members"][1] = row
            with self.assertRaises(ValueError):
                self.plan()

    def test_reject_incomparable(self):
        for field, value in [
            ("genesis", "0x" + "b" * 64),
            ("netuid", 2),
            ("block_hash", self.a["block_hash"]),
            ("height", 98),
        ]:
            with self.assertRaises(ValueError):
                u.audit(self.a, dict(self.b, **{field: value}))

    def test_score_validation(self):
        for bad in ([1, 2], [1, 2, float("nan")], [1, True, 2], [1, 2, "3"]):
            with self.assertRaises(ValueError):
                u.plan_scores(self.a, self.b, bad)

    def test_random_permutations(self):
        rng = random.Random(7)
        for _ in range(150):
            x, y = pair()
            rows = x["members"]
            rows2 = rng.sample(rows, len(rows))
            y["members"] = [
                [i, m[1], m[2] if rng.randrange(2) else 112] for i, m in enumerate(rows2)
            ]
            old = [1, 2, 3]
            expected = [n if a == b else 0 for a, b, n in zip(rows, y["members"], old)]
            self.assertEqual(u.plan_scores(x, y, old), expected)
            self.assertEqual(old, [1, 2, 3])


class InterfaceTests(unittest.TestCase):
    def test_ss58(self):
        # Standard Substrate development address, format 42.
        alice = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
        raw = "0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d"
        self.assertEqual(u.fingerprint(alice), u.fingerprint(raw))
        with self.assertRaises(ValueError):
            u.fingerprint(alice[:-1] + "W")

    def test_sdk_shaped_input(self):
        g = SimpleNamespace(
            block=100, netuid=1, uids=[0], n=1, hotkeys=["0x" + "0a" * 32], network_registered_at=1
        )
        snap = u.from_metagraph(g, block_hash="0x" + "ab" * 32)
        self.assertIsNone(snap["members"][0][2])
        g.block_at_registration = [4]
        self.assertEqual(u.from_metagraph(g, block_hash=snap["block_hash"])["members"][0][2], 4)
        g.n = 2
        with self.assertRaises(ValueError):
            u.from_metagraph(g, block_hash=snap["block_hash"])

    def test_sample(self):
        a, b = u.load_pair(u.HERE / "sample.json")
        report = u.audit(a, b)
        self.assertEqual(report["counts"]["keep"], 155)
        self.assertEqual(report["blocked_carries"], 101)
        self.assertEqual(report["moved_keys"], 16)
        self.assertEqual(a["members"][121][1], b["members"][11][1])
        self.assertNotEqual(a["members"][11][1], b["members"][11][1])

    def test_export_and_exit_codes(self):
        a, b = pair()
        with (
            tempfile.TemporaryDirectory() as td,
            contextlib.redirect_stdout(io.StringIO()),
            contextlib.redirect_stderr(io.StringIO()),
        ):
            folder = Path(td)
            bundle, report, view, table = [
                folder / p for p in ("in.json", "out.json", "report.html", "table.csv")
            ]
            bundle.write_text(
                json.dumps({"format": u.FORMAT, "before": a, "after": b}), encoding="utf-8"
            )
            self.assertEqual(u.main([str(bundle), "--check"]), 0)
            self.assertEqual(u.main([str(bundle), "--html", str(bundle)]), 2)
            self.assertEqual(
                u.main(
                    ["--html", str(view), "--json", str(report), "--csv", str(table), "--check"]
                ),
                1,
            )
            self.assertEqual(json.loads(report.read_text())["counts"]["reset"], 101)
            self.assertNotIn("/*REPORT*/null", view.read_text(encoding="utf-8"))
            with table.open(encoding="utf-8") as f:
                self.assertEqual(len(list(csv.DictReader(f))), 256)
            bundle.write_text('{"format":"uid-replay/1","format":"uid-replay/1"}', encoding="utf-8")
            self.assertEqual(u.main([str(bundle)]), 2)

    def test_report_does_not_copy_unrelated_fields(self):
        a, b = pair()
        a["labels"] = ["private annotation"]
        self.assertNotIn("private annotation", json.dumps(u.audit(a, b)))

    def test_bundled_page_matches_frozen_data(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "report.html"
            u.export_html(u.audit(*u.load_pair(u.HERE / "sample.json")), out)
            self.assertEqual(
                out.read_text(encoding="utf-8"),
                (u.HERE / "offline.html").read_text(encoding="utf-8"),
            )
            self.assertNotIn("WebSocket", out.read_text(encoding="utf-8"))
            self.assertNotIn("chirio.dev", out.read_text(encoding="utf-8"))
            self.assertNotIn("localStorage", out.read_text(encoding="utf-8"))

    def test_published_study_is_reproducible(self):
        import publish

        pages = publish.build()
        for name, body in pages.items():
            self.assertEqual((u.HERE / name).read_text(encoding="utf-8"), body, name)
        pairs = json.loads((u.HERE / "study.json").read_bytes())
        self.assertEqual(len(pairs), 15)
        reports = [u.audit(p["before"], p["after"]) for p in pairs]
        self.assertEqual(sum(r["overlap"] for r in reports), 4741)
        self.assertEqual(sum(r["moved_keys"] for r in reports), 79)
        self.assertEqual(sum(r["counts"]["reset"] for r in reports), 190)
        self.assertEqual(sum(r["counts"]["initialize"] for r in reports), 10)
        for field in ("height", "block_hash", "genesis"):
            altered = json.loads(json.dumps(pairs))
            altered[0]["after"][field] = 9000000 if field == "height" else "0x" + "0" * 64
            with self.assertRaises(ValueError):
                publish.verify(altered)
        with self.assertRaises(ValueError):
            publish.verify(pairs[:-1] + pairs[:1])


if __name__ == "__main__":
    unittest.main()
