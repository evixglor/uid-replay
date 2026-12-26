"""Reproduce the v0.3.0 study or build the two standalone HTML artifacts."""

import argparse
import json
from pathlib import Path

import uid_replay as u

ROOT = Path(__file__).resolve().parent
SUBNETS = (1, 3, 4, 8, 9, 13, 16, 19, 32, 41, 44, 51, 64, 66, 79)
BLOCKS = (
    (9798390, "0x109ca24992e6102550a07b712a10cfb10a000b1d960b242cac00a3230ac5b392"),
    (9805590, "0xcb8ad405babfa0caadf7f30c076e4588e18f1c56dee17775325480641f8cc09e"),
)


def verify(pairs):
    """Reject any mixed window, duplicate subnet or unrecognized public field."""
    if len(pairs) != len(SUBNETS):
        raise ValueError("Unexpected study size")
    reports = []
    for sn, pair in zip(SUBNETS, pairs, strict=True):
        if set(pair) != {"before", "after", "format"} or pair["format"] != u.FORMAT:
            raise ValueError("Unexpected archive envelope")
        for key, (height, block) in zip(("before", "after"), BLOCKS, strict=True):
            s = pair[key]
            if set(s) != {*u.METADATA, "members"} or (
                s["genesis"],
                s["netuid"],
                s["height"],
                s["block_hash"],
            ) != (u.FINNEY, sn, height, block):
                raise ValueError(f"Unexpected snapshot identity for SN{sn}")
        reports.append(u.audit(pair["before"], pair["after"]))
    return reports


def collect():
    """Only invoked with --verify-archive. Never runs as part of a build or test."""
    import time

    from capture import ARCHIVE, Reader, connect

    with connect(ARCHIVE, open_timeout=15, close_timeout=3) as sock:
        reader = Reader(sock)
        if reader.rpc("chain_getBlockHash", 0) != u.FINNEY:
            raise ValueError("Wrong genesis")
        head = reader.rpc("chain_getFinalizedHead")
        if int(reader.rpc("chain_getHeader", head)["number"], 16) < BLOCKS[1][0]:
            raise ValueError("The study end is not finalized")
        pairs = []
        for sn in SUBNETS:
            a, b = [reader.snapshot(sn, height) for height, _ in BLOCKS]
            pairs.append({"format": u.FORMAT, "before": a, "after": b})
            print(f"Captured SN{sn}", flush=True)
            time.sleep(0.35)
    verify(pairs)
    return pairs


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def replace(text, marker, value):
    if text.count(marker) != 1:
        raise ValueError(f"Missing or ambiguous template marker {marker}")
    return text.replace(marker, value)


def build():
    pairs = u._read_json(ROOT / "study.json")
    reports = verify(pairs)
    offline = u._render(u.audit(*u.load_pair(ROOT / "sample.json")))
    # Keep optional telemetry and the archive reader out of all standalone reports.
    site = replace(
        offline,
        "default-src 'none';",
        "default-src 'none'; connect-src wss://archive.chain.opentensor.ai "
        "https://www.chirio.dev/api/analytics/collect;",
    )
    site = replace(site, "Local only", "Read only")
    site = replace(site, "/*SITE_CSS*/", read("explorer.css"))
    site = replace(site, "<!--SITE_CONTROLS-->", read("controls.html"))
    encoded = json.dumps(pairs, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    js = "\n".join(read(name) for name in ("finney.js", "explorer.js", "usage.js"))
    if "</script" in js.lower() or "<" in encoded:
        raise ValueError("Unexpected script markup")
    site = replace(site, "/*SITE_INIT*/view(original)", "const study=" + encoded + "\n" + js)
    return {"offline.html": offline, "index.html": site, "STUDY.md": study_text(reports)}


def study_text(reports):
    totals = {k: sum(r[k] for r in reports) for k in ("overlap", "moved_keys")}
    changed = sum(row["reason"] == "key_changed" for r in reports for row in r["decisions"])
    growth = sum(r["counts"]["initialize"] for r in reports)
    rows = []
    for r in reports:
        sn = r["netuid"]
        n = sum(row["reason"] == "key_changed" for row in r["decisions"])
        rows.append(
            f"| [SN{sn}](https://evixglor.github.io/uid-replay/#sn{sn}) | "
            f"{r['old_size']:,} → {r['new_size']:,} | {r['counts']['keep']:,} | {n} | "
            f"{n / r['overlap']:.1%} | {r['moved_keys']} |"
        )
    table = "\n".join(rows)
    return f"""# What changed in 7,200 Finney blocks?

[Explore all 15 subnets](https://evixglor.github.io/uid-replay/#compare) · [Download the public pairs](study.json)

Across **{totals["overlap"]:,}** positions present at both blocks, **{changed}** had a different key ({changed / totals["overlap"]:.2%}). We also found **{totals["moved_keys"]}** keys at different UIDs and **{growth}** new slots. Moved keys can overlap with changed positions. The three counts must not be added.

| Report | Size | Keep | Key changed | Share of shared slots | Keys moved |
| --- | ---: | ---: | ---: | ---: | ---: |
{table}

## Three cases worth replaying

- [SN79](https://evixglor.github.io/uid-replay/#sn79) has 60 changed positions. The incoming key at UID 7 was at UID 191. Both registrations and positions differ.
- [SN13](https://evixglor.github.io/uid-replay/#sn13) has 57 changed positions and 33 relocated keys. Start at UID 2 and trace its incoming key back to UID 168.
- [SN3](https://evixglor.github.io/uid-replay/#sn3) grew from 1,329 to 1,339. Every existing registration matched. A longer score vector still needs initialization for the ten additions.

## How to reproduce

These are two finalized public snapshots per subnet from the Finney archive, captured on 26 December 2026. The selected subnets include the original demo network, two pilot cases and networks of different sizes. This is a convenience sample. Results describe these endpoints only. No private scores were read. These observations cannot establish validator mistakes, losses, every intervening event or a network-wide rate.

- Earlier block {BLOCKS[0][0]:,} · `{BLOCKS[0][1]}`
- Later block {BLOCKS[1][0]:,} · `{BLOCKS[1][1]}`

The denominator is the smaller size in each pair. A moved key appears in both snapshots of the same subnet at different UIDs. It counts once per subnet. The comparison uses full fingerprints, even when the interface shortens them. For the public snapshot schema and trust model see [README](README.md).

Run `python publish.py` offline to rebuild this page and both HTML files. To independently re-read the fixed blocks, install the capture dependencies from requirements.txt and run `python publish.py --verify-archive`. This checks the recorded hashes and every member against the archive without updating the study. The archive is a trusted data source, and historical availability can change.

[Share a reproduction or a missing use case](https://github.com/evixglor/uid-replay/issues/new). Please use public block numbers and synthetic scores only.
"""


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--verify-archive", action="store_true")
    if cli.parse_args().verify_archive:
        if collect() != u._read_json(ROOT / "study.json"):
            raise SystemExit("Archive result differs from the published study")
        print("All 30 snapshots matched the archive")
    else:
        for name, body in build().items():
            (ROOT / name).write_text(body, encoding="utf-8", newline="\n")
            print("Built", name)
