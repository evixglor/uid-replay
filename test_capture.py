"""Storage reader fixtures. These tests are skipped if capture extras are absent."""

import unittest

import uid_replay

try:
    import capture
except ModuleNotFoundError as e:
    if e.name not in ("websockets", "xxhash"):
        raise
    capture = None


@unittest.skipUnless(capture, "optional capture dependencies not installed")
class StorageTests(unittest.TestCase):
    def test_subtensor_prefix(self):
        self.assertEqual(
            capture.key("Keys", 1, 0),
            "0x658faa385070e074c85bf6b568cf05559f99a2ce711f3a31b2fc05604c93f17901000000",
        )

    def test_scale_width(self):
        self.assertEqual(capture.number("0x0001", 2), 256)
        self.assertIsNone(capture.number(None, 8))
        with self.assertRaises(ValueError):
            capture.number("0x010000", 2)

    def test_reader_reorders_and_checks_completeness(self):
        reader = capture.Reader(None)
        reader.rpc = lambda *_: [{"block": "B", "changes": [["y", 2], ["x", 1]]}]
        self.assertEqual(reader.values(["x", "y"], "B"), [1, 2])
        with self.assertRaises(RuntimeError):
            reader.values(["x", "y", "z"], "B")
        with self.assertRaises(RuntimeError):
            reader.values(["x", "y"], "A")

    def test_reads_pinned_snapshot(self):
        calls = []
        h = "0x" + "ac" * 32

        def read(method, *args):
            calls.append((method, args))
            if method == "chain_getBlockHash":
                return h
            if method == "chain_getHeader":
                return {"number": "0x64"}
            self.assertEqual(method, "state_queryStorageAt")
            self.assertEqual(args[1], h)
            batch = args[0]
            vals = (
                ["0x0100", "0x0100000000000000", None]
                if len(batch) == 3
                else ["0x" + "ab" * 32, "0x4200000000000000"]
            )
            return [{"block": h, "changes": list(zip(batch, vals, strict=True))}]

        reader = capture.Reader(None)
        reader.rpc = read
        snap = reader.snapshot(1, 100)
        self.assertEqual(snap["members"], [[0, uid_replay.fingerprint("0x" + "ab" * 32), 66]])
        self.assertEqual(len(calls), 4)


if __name__ == "__main__":
    unittest.main()
