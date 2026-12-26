# What changed in 7,200 Finney blocks?

[Explore all 15 subnets](https://evixglor.github.io/uid-replay/#compare) · [Download the public pairs](study.json)

Across **4,741** positions present at both blocks, **190** had a different key (4.01%). We also found **79** keys at different UIDs and **10** new slots. Moved keys can overlap with changed positions. The three counts must not be added.

| Report | Size | Keep | Key changed | Share of shared slots | Keys moved |
| --- | ---: | ---: | ---: | ---: | ---: |
| [SN1](https://evixglor.github.io/uid-replay/#sn1) | 256 → 256 | 253 | 3 | 1.2% | 0 |
| [SN3](https://evixglor.github.io/uid-replay/#sn3) | 1,329 → 1,339 | 1,329 | 0 | 0.0% | 0 |
| [SN4](https://evixglor.github.io/uid-replay/#sn4) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN8](https://evixglor.github.io/uid-replay/#sn8) | 256 → 256 | 255 | 1 | 0.4% | 0 |
| [SN9](https://evixglor.github.io/uid-replay/#sn9) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN13](https://evixglor.github.io/uid-replay/#sn13) | 256 → 256 | 199 | 57 | 22.3% | 33 |
| [SN16](https://evixglor.github.io/uid-replay/#sn16) | 84 → 84 | 84 | 0 | 0.0% | 0 |
| [SN19](https://evixglor.github.io/uid-replay/#sn19) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN32](https://evixglor.github.io/uid-replay/#sn32) | 256 → 256 | 192 | 64 | 25.0% | 41 |
| [SN41](https://evixglor.github.io/uid-replay/#sn41) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN44](https://evixglor.github.io/uid-replay/#sn44) | 256 → 256 | 252 | 4 | 1.6% | 0 |
| [SN51](https://evixglor.github.io/uid-replay/#sn51) | 256 → 256 | 255 | 1 | 0.4% | 0 |
| [SN64](https://evixglor.github.io/uid-replay/#sn64) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN66](https://evixglor.github.io/uid-replay/#sn66) | 256 → 256 | 256 | 0 | 0.0% | 0 |
| [SN79](https://evixglor.github.io/uid-replay/#sn79) | 256 → 256 | 196 | 60 | 23.4% | 5 |

## Three cases worth replaying

- [SN79](https://evixglor.github.io/uid-replay/#sn79) has 60 changed positions. The incoming key at UID 7 was at UID 191. Both registrations and positions differ.
- [SN13](https://evixglor.github.io/uid-replay/#sn13) has 57 changed positions and 33 relocated keys. Start at UID 2 and trace its incoming key back to UID 168.
- [SN3](https://evixglor.github.io/uid-replay/#sn3) grew from 1,329 to 1,339. Every existing registration matched. A longer score vector still needs initialization for the ten additions.

## How to reproduce

These are two finalized public snapshots per subnet from the Finney archive, captured on 26 December 2026. The selected subnets include the original demo network, two pilot cases and networks of different sizes. This is a convenience sample. Results describe these endpoints only. No private scores were read. These observations cannot establish validator mistakes, losses, every intervening event or a network-wide rate.

- Earlier block 9,798,390 · `0x109ca24992e6102550a07b712a10cfb10a000b1d960b242cac00a3230ac5b392`
- Later block 9,805,590 · `0xcb8ad405babfa0caadf7f30c076e4588e18f1c56dee17775325480641f8cc09e`

The denominator is the smaller size in each pair. A moved key appears in both snapshots of the same subnet at different UIDs. It counts once per subnet. The comparison uses full fingerprints, even when the interface shortens them. For the public snapshot schema and trust model see [README](README.md).

Run `python publish.py` offline to rebuild this page and both HTML files. To independently re-read the fixed blocks, install the capture dependencies from requirements.txt and run `python publish.py --verify-archive`. This checks the recorded hashes and every member against the archive without updating the study. The archive is a trusted data source, and historical availability can change.

[Share a reproduction or a missing use case](https://github.com/evixglor/uid-replay/issues/new). Please use public block numbers and synthetic scores only.
