# UID Replay

**Can this score carry over?** Compare two Bittensor metagraphs before restoring a validator's per-UID scores. UID Replay explains each decision, traces hotkeys across positions and builds a proposed score vector for local review.

[Analyze a subnet](https://evixglor.github.io/uid-replay/) · [Compare 15 subnets](https://evixglor.github.io/uid-replay/#compare) · [Study and methods](STUDY.md) · [Release notes](CHANGELOG.md) · [Tests](https://github.com/evixglor/uid-replay/actions/workflows/test.yml)

**Try it in a minute.** Open [SN79](https://evixglor.github.io/uid-replay/#sn79) and choose **Try example scores**. UID 7 changes from 0.8 to 0. Follow the incoming key to UID 191 in the earlier block. In [SN3](https://evixglor.github.io/uid-replay/#sn3), choose **Resize** to inspect ten new slots. The registrations come from Finney. Example scores are synthetic.

![SN79 registration map with the incoming key at UID 7 traced to UID 191](preview.png)

## Choose a subnet

1. Select any of the 15 saved reports. Each uses the same two public blocks, 9,798,390 and 9,805,590. **Copy link** shares a fixed report. **Compare 15 subnets** opens a table with a CSV export. A saved report never refreshes in the background.
2. To query current data, select a subnet or choose **Other subnet…** and enter its numeric ID. Choose 600, 7,200, 50,400 or 216,000 blocks, then **Analyze latest**. The browser requests the latest finalized block and the earlier block at that distance. The subnet must exist at both heights and have 1–4,096 members. An incomplete read leaves the previous report on screen.
3. Use **Save pair** to reproduce a public read. The JSON is compatible with the Python CLI and **Open snapshots**. The pair omits any scores. The live result does not replace the published study or create a public link.

The archive reader connects only after a click. It requests public chain data from `wss://archive.chain.opentensor.ai`. The provider can see your IP and which public records you request. The reader checks genesis, block hashes, heights and batch completeness. It trusts the archive and storage layout. File contents and scores are processed locally. No wallet, account or write access is needed.

**Optional site analytics.** The hosted explorer asks before sharing usage counts with Chirio. Choose **No thanks** or open the [explorer with stats disabled](https://evixglor.github.io/uid-replay/?stats=off). You can change your choice with **Usage stats**. Selecting a file stops analytics for the rest of that page load. [Read what is counted and how to opt out](ANALYTICS.md).

For private checkpoints, open a trusted copy of **[offline.html](https://evixglor.github.io/uid-replay/offline.html)**. It has no archive reader and its content policy blocks connections. Use [the original SN1 example](sample.json) with [example-scores.json](example-scores.json). The [44-second walkthrough](https://evixglor.github.io/uid-replay/demo.mp4) demonstrates this offline example.

**Feedback welcome.** Would you use the slot decisions during a restart, or would you need a different format? [Share your use case](https://github.com/evixglor/uid-replay/issues/new) using only public block numbers and synthetic scores.

## Try the included snapshot pair

Download the source, extract the archive and open `offline.html`. Use **Open snapshots** for a different pair and **Open checkpoint** to preview earlier scores. The sample below uses Finney subnet 1.

Python 3.10 or later. No dependencies, network access or wallet needed for the offline comparison.

```sh
python uid_replay.py
python uid_replay.py sample.json --checkpoint example-scores.json --plan private.json
python uid_replay.py sample.json --html report.html --csv slots.csv --json decisions.json
python -m unittest -v
```

Open `report.html` in a browser. Choose **Moved**, select UID **11**, then follow **Incoming key was at UID 121**. Use the arrow keys to inspect neighbours. The CSV button exports the same fields as the command line.

### What the example shows

Finney subnet 1, blocks **9,605,000 → 9,705,000**. Both snapshots had 256 slots.

| Comparison | Result |
| --- | ---: |
| Same slot, key fingerprint and registration block | 155 |
| Different key at the same UID | 101 |
| Later keys seen at another UID in the earlier snapshot | 16 |

The third row overlaps the second. These are endpoint observations across 100,000 blocks, not a population-wide churn rate. In a separate shorter sample of the same subnet (9,685,000 → 9,705,000), 21 of 256 slots had different keys and four earlier keys appeared at new UIDs.

At UID 11, the earlier fingerprint began with `956192c42d` and the later one with `5256c51c7a`. The latter was at UID 121 in the first snapshot. Its registration block also changed from 9,389,838 to 9,655,625. Neither copying score 11 by position nor automatically moving score 121 is a safe default for registration-scoped history.

No real validator scores are included. The comparison does not imply a deployed validator made an error. The same-key re-registration in the video is a synthetic regression case.

## Check a saved score vector

Save the scores at the **same sync point** as the earlier snapshot. The helper takes a detached copy. Keep the checkpoint in a private directory outside the repository.

```python
import json
from pathlib import Path
from uid_replay import load_pair, make_checkpoint, restore_plan

before, after = load_pair(Path("sample.json"))
checkpoint = make_checkpoint(before, [0.2] * before["size"])  # example only
checkpoint["synthetic"] = True
plan = restore_plan(before, after, checkpoint)
assert plan["scores"][11] == 0 and plan["scores"][0] == 0.2
assert checkpoint["scores"][11] == 0.2
print(json.dumps(plan["review_uids"]))
```

The [example checkpoint](example-scores.json) uses `uid-replay/scores/1` and one finite number per earlier UID in order, starting at UID 0. The array length, network genesis, netuid, height and block hash must match the earlier snapshot. The check compares declared identifiers. It cannot authenticate a checkpoint or detect forged identifiers. Keep an independent record of the source.

- Use `--checkpoint FILE` alone to see counts. Add `--plan NEW_FILE` or choose **Save plan** in the browser to save `uid-replay/plan/1`. The CLI refuses to replace an existing plan. Use a new filename on each run.
- **Keep the plan private.** It contains the proposed scores, source and destination metadata, decision counts and `review_uids` for holds. The audit JSON, HTML, console summary and CSV omit the supplied scores. They still contain public chain data.
- `cleared_nonzero` counts nonzero scores reset or held. `retired_nonzero` counts nonzero values removed when the subnet shrinks. Added slots start at zero. A plan cannot be read back as a checkpoint.
- A rejected browser import clears the score preview and leaves the previous pair visible. **Clear** discards the scores. **Back to original** restores the embedded pair. Neither action removes saved downloads.

Interchange scores use finite numbers with absolute value at most 9,007,199,254,740,991. Use integer JSON notation for block and UID fields. The browser caps integer fields at that same limit and JSON nesting at 64 levels. For larger chain counters use the Python JSON or CSV export.

## When to use it

The [OpenTensor validator template](https://github.com/opentensor/bittensor-subnet-template/blob/539b77c30d60dea236ab1c48a3bde7f495caf516/template/base/validator.py#L306) already clears scores on a key change. UID Replay adds a reproducible check outside the live validator process. It covers registration changes **even when the key stays the same**, missing records, subnet reuse and changes in vector size. Run it on checkpoint restores, in a staging environment or in CI. It never writes to the chain, changes a running validator or publishes weights.

| Decision | Evidence | Example score policy |
| --- | --- | --- |
| keep | Same network registration, position, key and positive registration block | Copy previous value |
| reset | Changed network registration, key or known registration block | Zero |
| hold | Insufficient evidence to confirm continuity | Zero pending review |
| initialize | New slot after growth | Zero |
| drop | Slot absent after shrink | Omit |

An observed difference in subnet registration block or incarnation counter takes priority. A counter unavailable at both heights is allowed when the two known positive subnet registration blocks match. A partially missing identity field triggers a conservative hold for otherwise matching slots. A missing or zero member registration block never proves continuity.

```sh
python uid_replay.py sample.json --check
```

With `--check`, exit 0 means every slot was kept. Exit 1 means at least one decision requires attention, including a resize. Exit 2 indicates bad input or an export failure. The included sample intentionally returns 1. Without `--check`, a successful report returns 0 even when it contains resets.

### Integrate with a Python validator

```python
from pathlib import Path
from uid_replay import audit, load_pair, plan_scores

previous, current = load_pair(Path("sample.json"))
report = audit(previous, current)
print(report["decisions"][11]["reason"])  # key_changed
scores = [0.2] * previous["size"]         # illustrative local state
candidate = plan_scores(previous, current, scores)
assert candidate[11] == 0 and candidate[0] == 0.2
assert scores[11] == 0.2                  # input stays untouched
```

The returned list is a dry run. Supply finite Python numbers in UID order. Review `hold` decisions before integrating the candidate into your own scoring policy. Apply time decay independently.

If you already use the [Bittensor Python SDK](https://github.com/opentensor/bittensor/blob/84152b5dbcc3f87d63ae0e4be25433aa22d88700/bittensor/core/metagraph.py#L916), take a copy immediately after each successful sync.

```python
from uid_replay import from_metagraph

# Supply the chain hash for graph.block, obtained from the same network.
snapshot = from_metagraph(graph, block_hash=hash_at_sync)
```

The adapter accepts contiguous UIDs and either format-42 SS58 addresses or 32-byte hex keys. It reads `graph.n`, `block`, `netuid`, `uids`, `hotkeys`, `network_registered_at` and `block_at_registration`. Provide `genesis=` explicitly for another network. Missing registration data causes holds. Do not mix arrays from different sync points. The tests exercise SDK-shaped fixtures. The live example was collected directly over the public RPC.

## Verify the public sample from scratch

This optional step needs an internet connection and the two packages in `requirements.txt`. A virtual environment is recommended.

```sh
python -m pip install -r requirements.txt
python capture.py --netuid 1 --before 9605000 --after 9705000 --out fresh.json
python -c "from pathlib import Path; import json; assert json.loads(Path('fresh.json').read_text()) == json.loads(Path('sample.json').read_text())"
python uid_replay.py fresh.json --html fresh.html
python -m unittest -v
```

The read-only capture uses the [Finney archive](https://github.com/opentensor/bittensor/blob/84152b5dbcc3f87d63ae0e4be25433aa22d88700/bittensor/core/settings.py) and checks genesis, finalized height and block hashes. It reads [SubnetworkN, NetworkRegisteredAt and RegisteredSubnetCounter](https://github.com/opentensor/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs#L2753), [Keys](https://github.com/opentensor/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs#L3239) and [BlockAtRegistration](https://github.com/opentensor/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs#L3327). See also [the registration path](https://github.com/opentensor/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/subnets/registration.rs#L244).

For the two sample heights the observed runtime spec versions were 497 and 502. The subnet registration block was 1,497,824 and the optional counter was absent. The second capture matched all 512 member records. Direct single-key reads also confirmed UIDs 0, 11 and 121 at both heights.

### Format and limitations

A bundle is a UTF-8 JSON object with `format` set to `uid-replay/1` and two snapshots under `before` and `after`. Each includes a lowercase 0x-prefixed genesis and block hash, integer netuid, height, size, network registration block, optional incarnation and a dense list of members. A member is `[uid, sha256_hex_of_raw_hotkey, registration_block_or_null]`. The full digest is used for decisions. Public key fingerprints are linkable pseudonyms and are not private keys.

- Maximum input size is 4 MB and 4,096 slots per snapshot. Duplicate keys, gaps, count mismatches, mismatched networks and reversed heights fail validation.
- Snapshots do not reveal every intervening event. A move means the same public key appears at different positions at the endpoints. It says nothing about a person's identity.
- The collector trusts the archive and the documented storage layout. It does not validate substrate state proofs. Runtime changes, a pruned endpoint or an incomplete reply may prevent reproduction. In that case the bundled sample still works offline.
- Offline tests cover the decision engine, checkpoint handling, SDK-shaped input, failure cases and CLI exports. Installing the optional dependencies enables four additional storage reader tests. See [Contributing](CONTRIBUTING.md) to compare both engines and run the Chrome or Edge tests.

## Project scope

Built for the 2026 Bittensor Global Hackathon, Developer Tools & Infrastructure. The first users are validator and subnet maintainers who keep checkpointed scores. A team can start by attaching the CSV to one restart review, then use the exit code to flag unexpected changes in CI. The next step is to collect opt-in feedback from maintainers about reset decisions, starting with missing registration metadata.

The original software is available under the [MIT license](LICENSE). Snapshot records derive from public chain state. The v0.2.0 checkpoint previews and v0.3.0 subnet explorer extend the original hackathon project.

