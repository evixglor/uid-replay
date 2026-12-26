# Contributing to UID Replay

Start with the included snapshots. The offline checks never need a wallet or access to a live subnet.

```sh
python -m unittest -v
node --test test_browser.cjs
```

Install the optional capture packages with `python -m pip install -r requirements.txt` to include the four storage reader tests. Node 22 or later runs the comparison tests. To test the rendered explorer in Chrome or Edge, install `playwright-core@1.66.0` in a temporary directory, point `NODE_PATH` at that directory's node_modules and set `BROWSER_PATH` to your browser executable. Then run `node --test test_viewer.cjs`. See [the workflow](.github/workflows/test.yml) for Linux commands.

## Changing a decision

1. Reproduce the problem with a minimal synthetic pair. Include the expected action, reason and score for the relevant UID.
2. Update the Python implementation in `uid_replay.py` and the browser implementation in `replay.js`. Extend the cross-check in `test_browser.cjs`.
3. Run `python publish.py` to rebuild `index.html`, `offline.html` and `STUDY.md`. This offline build combines the shared viewer with the browser archive reader, explorer controls and the 15 pinned pairs in `study.json`. Edit the source templates and scripts rather than generated files.
4. Run the tests above. Check that the included pair still produces 155 keeps, 101 resets and 16 moved keys unless a documented policy change explains a difference.

## Reporting problems

Use the [no-stats URL](https://evixglor.github.io/uid-replay/?stats=off) for production checks. The browser test intercepts all HTTP traffic for its analytics cases. Never point automated traffic at the live collector. For instrumentation changes see [the measurement contract](ANALYTICS.md).

Include the UID Replay version, operating system, Python or browser version, steps, and the result you expected. For capture problems include public block numbers and the network name if safe. Replace all real scores with synthetic values. Do not post private keys, live checkpoints, private plans or endpoint credentials. A key fingerprint may still be linkable to a public chain record.
