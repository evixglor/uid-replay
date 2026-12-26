# Optional statistics for UID Replay

The public site asks before sharing usage data. Declining keeps every feature available. Use **Usage stats** to change your choice. The [no-stats link](https://evixglor.github.io/uid-replay/?stats=off) disables reporting for that page even if you previously accepted. It does not change your saved choice.

## What leaves the browser

Only the hosted explorer at `https://evixglor.github.io/uid-replay/` or its `index.html` path can report. No collection in frames, on localhost, on other paths, with Global Privacy Control or Do Not Track enabled, or in a saved file. The CLI, standalone [offline viewer](https://evixglor.github.io/uid-replay/offline.html) and generated HTML reports contain no analytics client.

After permission, [usage.js](usage.js) sends a minimal page view and selected events to [Chirio](https://docs.chirio.dev/features/site-analytics). The client posts directly without loading third-party JavaScript. Requests use a public site ID, the fixed path `/uid-replay/`, a random per-page visit code and an event type. A page view can include a recognized referring domain from a fixed list. An event can include a public subnet number. We omit full referrer paths, queries, URL fragments, UIDs, block numbers, fingerprints, wallet data and scores. No click coordinates or recordings are collected.

Chirio receives normal connection metadata, including IP address and browser headers. [Its privacy policy](https://www.chirio.dev/privacy-policy) describes the daily visitor code, processing of IP addresses and retention. Chirio reports approximate visitors counted once per day. The dashboard belongs to the project owner. No API secret is embedded in the site.

Your browser remembers the choice and, if enabled, up to two UTC dates in local storage. No persistent user identifier is created by UID Replay. Turning statistics off removes the dates. When storage is unavailable, the choice and dates only last until reload. Selecting a snapshot or checkpoint stops all reporting before reading the file, including for invalid files. This pause lasts until reload. The application does not send the file or a file-open event.

## Reading the counters

| Counter | When it increments |
| --- | --- |
| Visitors / Page views | Chirio's daily visitor estimate and visible page loads with permission. Changing a hash or opening the default subnet does not generate another page view. |
| `active_day` | First deliberate subnet selection, public map inspection, completed archive analysis or public export request per browser profile per UTC day. |
| `analysis_day` | First completed live analysis per browser profile per UTC day. This is a subset of active days. |
| `analysis_ok` | Each successful archive read after the response is checked and the result is displayed. Cancellations, invalid inputs, timeouts and rejected replies are excluded. |
| `live_sn79`, `saved_sn13`, etc. | Successful live analyses or manual selections of saved reports by public subnet. Opening a deep link alone is excluded. |
| `inspect_public` | First interaction with the public map, filter, trace or UID lookup in that page load. |
| `study_open` | Opening the comparison table with the button. This alone does not count as an active day. |
| `export_csv`, `export_pair`, `export_study` | A request for a public CSV, snapshot pair or comparison table. The browser may still cancel a download. Private plan exports are never counted. |

**Example.** One consenting browser that runs three successful analyses today normally adds one active day, one analysis day and three completed analyses. Do not add these together. Over a week the daily counters represent browser-days, not distinct people.

These figures are indicative. Opt-outs, blockers, network errors, multiple devices, shared browsers, storage resets and concurrent tabs can all affect counts. Public events can be imitated. The collector does not verify identities. There is no backfill of earlier usage. If the event allowance is exhausted, reporting may pause but analyses keep working.
