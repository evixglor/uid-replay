"""UID Replay: audit the reuse of scores between two Bittensor snapshots."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import operator
import os
import re
import sys
from collections import Counter
from pathlib import Path

__version__ = "0.3.0"
FORMAT = "uid-replay/1"
SCORE_FORMAT = "uid-replay/scores/1"
IDENTITY = ("genesis", "netuid", "height", "block_hash")
MAX_BYTES = 4_000_000
MAX_SAFE = 2**53 - 1
FINNEY = "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03"
ACTIONS = ("keep", "reset", "hold", "initialize", "drop")
METADATA = (
    "genesis",
    "netuid",
    "height",
    "block_hash",
    "size",
    "network_registered_at",
    "incarnation",
)
BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
HERE = Path(__file__).resolve().parent


class InputError(ValueError):
    """An invalid field in a snapshot or checkpoint."""


def fingerprint(key: str) -> str:
    """Normalize 32-byte hex or Finney SS58 (format 42) to the same fingerprint."""
    if not isinstance(key, str):
        raise InputError("Expected a public hotkey string")
    if re.fullmatch("0x[0-9a-fA-F]{64}", key):
        raw = bytes.fromhex(key[2:])
    else:
        if len(key) != 48 or not all(c in BASE58 for c in key):
            raise ValueError("Expected SS58 format 42 or 0x plus 64 hex digits")
        number = 0
        for c in key:
            number = 58 * number + BASE58.index(c)
        encoded = number.to_bytes((number.bit_length() + 7) // 8, "big")
        if len(encoded) != 35 or encoded[0] != 42:
            raise ValueError("Unsupported SS58 address format")
        check = hashlib.blake2b(b"SS58PRE" + encoded[:-2]).digest()[:2]
        if check != encoded[-2:]:
            raise ValueError("Bad SS58 checksum")
        raw = encoded[1:-2]
    return hashlib.sha256(raw).hexdigest()


def _uint(n, field, upper=2**64 - 1):
    if type(n) is not int or not 0 <= n <= upper:
        raise ValueError(f"Invalid {field}")
    return n


def validate(s):
    """Treat a partial snapshot as an input error, never a set of departures."""
    if not isinstance(s, dict):
        raise InputError("Snapshot must be an object")
    for key in ("genesis", "block_hash"):
        if not isinstance(s.get(key), str) or not re.fullmatch("0x[0-9a-f]{64}", s[key]):
            raise ValueError(f"Invalid {key}")
    _uint(s.get("netuid"), "netuid", 65535)
    height = _uint(s.get("height"), "height")
    if s.get("network_registered_at") is not None:
        _uint(s["network_registered_at"], "network registration", height)
    if s.get("incarnation") is not None:
        _uint(s["incarnation"], "incarnation")
    rows = s.get("members")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 4096:
        raise ValueError("Expected 1 to 4096 members")
    if _uint(s.get("size"), "snapshot size", 4096) != len(rows):
        raise ValueError("Member count does not match declared snapshot size")
    seen = set()
    for expected, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 3:
            raise ValueError("Expected [uid, key fingerprint, registration block]")
        uid, digest, registered = row
        if _uint(uid, "uid") != expected:
            raise ValueError("UIDs must be contiguous, in order, starting at zero")
        if not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest):
            raise ValueError(f"Bad key fingerprint at UID {uid}")
        if digest in seen:
            raise ValueError(f"Duplicate hotkey at UID {uid}")
        seen.add(digest)
        if registered is not None:
            _uint(registered, "registration block", height)
    return s


def _index(v):
    value = v.item() if hasattr(v, "item") else v
    if isinstance(value, bool):
        raise InputError("Boolean instead of a chain integer")
    try:
        return operator.index(value)
    except TypeError as e:
        raise ValueError("Expected an integer metagraph value") from e


def from_metagraph(
    graph, *, block_hash: str, genesis: str = FINNEY, incarnation: int | None = None
) -> dict:
    """Copy SDK arrays at one sync point. Pass the hash for graph.block."""
    uids, hotkeys = list(graph.uids), list(graph.hotkeys)
    blocks = getattr(graph, "block_at_registration", None)
    if blocks is None or len(blocks) == 0:
        blocks = [None] * len(uids)
    network = getattr(graph, "network_registered_at", None)
    if _index(graph.n) != len(uids):
        raise ValueError("Metagraph size mismatch")
    rows = [
        [_index(uid), fingerprint(key), None if reg is None else _index(reg)]
        for uid, key, reg in zip(uids, hotkeys, blocks, strict=True)
    ]
    return validate(
        {
            "genesis": genesis,
            "netuid": _index(graph.netuid),
            "height": _index(graph.block),
            "block_hash": block_hash,
            "network_registered_at": None if network is None else _index(network),
            "incarnation": incarnation,
            "size": len(uids),
            "members": rows,
        }
    )


def _context(old, new):
    for k in ("genesis", "netuid"):
        if old[k] != new[k]:
            raise ValueError(f"Cannot compare different {k} values")
    if old["height"] >= new["height"] or old["block_hash"] == new["block_hash"]:
        raise ValueError("Expected two distinct block hashes at increasing heights")
    matched = False
    partial = False
    for k in ("network_registered_at", "incarnation"):
        left, right = old.get(k), new.get(k)
        if left is None or right is None:
            partial |= left != right
        elif left != right:
            return "network_changed"
        elif left > 0:
            matched = True
    return "network_unknown" if partial or not matched else "same_network"


def _classify(context, left, right):
    if left is None:
        return "initialize", "added"
    if right is None:
        return "drop", "retired"
    if context == "network_changed":
        return "reset", context
    if left[1] != right[1]:
        return "reset", "key_changed"
    if context == "network_unknown":
        return "hold", context
    if not left[2] or not right[2]:
        return "hold", "registration_unknown"
    if left[2] != right[2]:
        return "reset", "registration_changed"
    return "keep", "same_slot_key_registration"


def audit(before: dict, after: dict) -> dict:
    """Return one deterministic decision per UID, including retired slots."""
    context = _context(validate(before), validate(after))
    a, b = before["members"], after["members"]
    old_uid = {m[1]: m[0] for m in a}
    new_uid = {m[1]: m[0] for m in b}
    result = []
    for i in range(max(len(a), len(b))):
        x = a[i] if i < len(a) else None
        y = b[i] if i < len(b) else None
        action, reason = _classify(context, x, y)
        result.append(
            {
                "uid": i,
                "action": action,
                "reason": reason,
                "old_key": x[1] if x else None,
                "new_key": y[1] if y else None,
                "old_registration": x[2] if x else None,
                "new_registration": y[2] if y else None,
                "prior_uid_of_new_key": old_uid.get(y[1]) if y else None,
                "next_uid_of_old_key": new_uid.get(x[1]) if x else None,
            }
        )
    counts = Counter(row["action"] for row in result)
    return {
        "format": FORMAT,
        "genesis": before["genesis"],
        "netuid": before["netuid"],
        "before": {k: before.get(k) for k in METADATA},
        "after": {k: after.get(k) for k in METADATA},
        "context": context,
        "old_size": len(a),
        "new_size": len(b),
        "counts": {k: counts[k] for k in ACTIONS},
        "overlap": min(len(a), len(b)),
        "blocked_carries": counts["hold"] + counts["reset"],
        "moved_keys": sum(row["prior_uid_of_new_key"] not in (None, row["uid"]) for row in result),
        "decisions": result,
    }


def _scores(previous, size):
    values = list(previous)
    if len(values) != size:
        raise ValueError("Score count must match the earlier snapshot")
    if any(
        type(x) not in (int, float) or (isinstance(x, float) and not math.isfinite(x))
        for x in values
    ):
        raise ValueError("Expected finite numeric scores")
    return values


def _project(report, values):
    return [
        values[r["uid"]] if r["action"] == "keep" else 0
        for r in report["decisions"]
        if r["action"] != "drop"
    ]


def plan_scores(before, after, previous):
    """Return a fresh vector, zeroing anything other than a confirmed keep."""
    report = audit(before, after)
    return _project(report, _scores(previous, report["old_size"]))


def _portable_scores(previous, size):
    values = _scores(previous, size)
    if any(abs(x) > MAX_SAFE for x in values):
        raise ValueError("Checkpoint score exceeds the portable numeric range")
    return values


def make_checkpoint(snapshot, scores):
    """Record the source block and a copy of the scores in UID order."""
    validate(snapshot)
    return {
        "format": SCORE_FORMAT,
        **{field: snapshot[field] for field in IDENTITY},
        "scores": _portable_scores(scores, snapshot["size"]),
    }


def _restore(report, checkpoint):
    if not isinstance(checkpoint, dict) or checkpoint.get("format") != SCORE_FORMAT:
        raise ValueError(f"Expected a {SCORE_FORMAT} checkpoint")
    for field in IDENTITY:
        expected = report["before"][field]
        actual = checkpoint.get(field)
        if type(actual) is not type(expected) or actual != expected:
            raise ValueError(f"Checkpoint {field} does not match the earlier snapshot")
    if not isinstance(checkpoint.get("scores"), list):
        raise InputError("Expected a score array in UID order")
    previous = _portable_scores(checkpoint["scores"], report["old_size"])
    if type(checkpoint.get("synthetic", False)) is not bool:
        raise ValueError("Expected a boolean synthetic flag")
    rows = report["decisions"]
    return {
        "format": "uid-replay/plan/1",
        **({"synthetic": True} if checkpoint.get("synthetic") else {}),
        "before": report["before"].copy(),
        "after": report["after"].copy(),
        "counts": report["counts"].copy(),
        "scores": _project(report, previous),
        "review_uids": [r["uid"] for r in rows if r["action"] == "hold"],
        "cleared_nonzero": sum(
            r["action"] in ("hold", "reset") and previous[r["uid"]] != 0 for r in rows
        ),
        "retired_nonzero": sum(r["action"] == "drop" and previous[r["uid"]] != 0 for r in rows),
    }


def restore_plan(before, after, checkpoint):
    """Check declared block identity before planning. Never modify the checkpoint."""
    return _restore(audit(before, after), checkpoint)


def _unique(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError("Repeated JSON field")
        result[k] = v
    return result


def _bad_constant(value):
    raise ValueError(f"Invalid JSON number {value}")


def _read_json(path):
    with Path(path).open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Input exceeds 4 MB")
    return json.loads(data.decode("utf-8"), object_pairs_hook=_unique, parse_constant=_bad_constant)


def load_pair(path):
    raw = _read_json(path)
    if not isinstance(raw, dict) or raw.get("format") != FORMAT:
        raise ValueError("Expected a uid-replay/1 bundle")
    return validate(raw.get("before")), validate(raw.get("after"))


def _render(report):
    for side in ("before", "after"):
        if any(type(n) is int and n > MAX_SAFE for n in report[side].values()):
            raise ValueError(
                "Block metadata exceeds the browser integer limit. Use --json or --csv."
            )
    template = (HERE / "viewer.html").read_text(encoding="utf-8")
    engine = (HERE / "replay.js").read_text(encoding="utf-8")
    data = json.dumps(report, separators=(",", ":"), sort_keys=True, ensure_ascii=True)
    data = data.replace("<", r"\u003c").replace(">", r"\u003e").replace("&", r"\u0026")
    if template.count("/*REPORT*/null") != 1 or template.count("/*ENGINE*/") != 1:
        raise ValueError("Invalid report template")
    return template.replace("/*ENGINE*/", engine).replace("/*REPORT*/null", data)


def export_html(report, path):
    path.write_text(_render(report), encoding="utf-8", newline="\n")


def _check_paths(args):
    paths = [
        p for p in (args.bundle, args.checkpoint, args.json, args.csv, args.html, args.plan) if p
    ]
    for i, path in enumerate(paths):
        if not path.parent.is_dir() or (path.exists() and not path.is_file()):
            raise ValueError(f"Expected a file in an existing directory: {path}")
        for other in paths[:i]:
            if path.resolve() == other.resolve() or (
                path.exists() and other.exists() and path.samefile(other)
            ):
                raise ValueError("Use distinct input and output paths")
    if args.plan and (args.plan.exists() or args.plan.is_symlink()):
        raise ValueError("Plan already exists. Choose a new filename.")


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--version", action="version", version=f"UID Replay {__version__}")
    cli.add_argument("bundle", type=Path, nargs="?", default=HERE / "sample.json")
    cli.add_argument("--json", type=Path, help="Full decisions and both block hashes")
    cli.add_argument("--csv", type=Path, help="One row per UID")
    cli.add_argument("--html", type=Path, help="Write a self-contained offline explorer")
    cli.add_argument(
        "--checkpoint", type=Path, help="Validate earlier scores and preview a restore"
    )
    cli.add_argument(
        "--plan", type=Path, help="Write a new private plan JSON. Requires --checkpoint"
    )
    cli.add_argument("--check", action="store_true", help="Exit 1 unless every slot can be kept")
    args = cli.parse_args(argv)
    try:
        if args.plan and not args.checkpoint:
            raise ValueError("--plan requires --checkpoint")
        _check_paths(args)
        data = audit(*load_pair(args.bundle))
        plan = _restore(data, _read_json(args.checkpoint)) if args.checkpoint else None
        html = _render(data) if args.html else None
        if args.json:
            args.json.write_text(
                json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8"
            )
        if args.csv:
            with args.csv.open("w", encoding="utf-8", newline="") as f:
                out = csv.DictWriter(f, fieldnames=list(data["decisions"][0]))
                out.writeheader()
                out.writerows(data["decisions"])
        if args.html:
            args.html.write_text(html, encoding="utf-8", newline="\n")
        if args.plan:
            # Exclusive create protects both earlier checkpoints and previous dry runs.
            with open(
                args.plan,
                "x",
                encoding="utf-8",
                newline="\n",
                opener=lambda p, flags: os.open(p, flags, 0o600),
            ) as f:
                json.dump(plan, f, indent=2, sort_keys=True, allow_nan=False)
                f.write("\n")
    except (OSError, ValueError, RuntimeError) as e:
        print(f"UID Replay: {e}", file=sys.stderr)
        return 2
    print(f"SN{data['netuid']}  {data['before']['height']} -> {data['after']['height']}")
    print("  ".join(f"{k}={v}" for k, v in data["counts"].items()))
    print(
        f"Blocked {data['blocked_carries']}/{data['overlap']} positional carries. "
        f"Keys seen at different UIDs: {data['moved_keys']}."
    )
    if plan:
        print(
            f"Dry run: {plan['cleared_nonzero']} nonzero cleared, "
            f"{plan['retired_nonzero']} nonzero retired, {len(plan['review_uids'])} to review."
        )
    return int(args.check and data["counts"]["keep"] != len(data["decisions"]))


if __name__ == "__main__":
    sys.exit(main())
