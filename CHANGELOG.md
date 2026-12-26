# UID Replay releases

## 0.2.0 · Checkpoint previews

- Open a snapshot pair in the offline explorer. Compare synthetic scores or a local checkpoint with the proposed vector, one UID at a time.
- Use `--checkpoint` for a summary. Add `--plan` to create a private JSON file with candidate scores, counts and the UIDs that need review. The file must have a new name.
- Validate the source genesis, subnet, block height, block hash, vector length and numeric values. A failed import clears any previously loaded scores.
- Test the Python and browser implementations against the same cases. Exercise imports, downloads, invalid inputs and small screens in a real browser.
- Reject repeated paths including hard links. Check destinations before writing and reject non-standard JSON constants.

The public sample, decision rules, CSV columns, `--check` exit codes and `plan_scores` interface are unchanged. Existing HTML reports remain standalone. Regenerate a report to get the new controls. The new browser features require a modern browser with BigInt support.

## Initial hackathon prototype · 12 December 2026

Compared two Finney snapshots, tracked key moves, and exported per-UID decisions in Python, JSON, CSV and HTML. The original 44-second walkthrough covers this version.
