# Catalog pilot acceptance

This rehearsal covers the 13 recipes from [the pilot](../apps/api/selection.json). It leaves the planner, CLI, local plans and normal development database untouched. The operator tools have no remote target, project ID or credentials. No command here creates a Site, deploys code or contacts a hosted database.

## Reproduce and recover locally

Use Node 24 and Bun 1.3.14 in a reviewed checkout with `bun install --frozen-lockfile`. Run from the repository root.

```sh
bun run catalog:acceptance
```

The command imports the checked-in selection into a fresh Miniflare D1 database. It reads the current manifest and both region endpoints from the local Worker. It then applies the transport SQL to a second empty database, runs the packaged seed and checks the packaged Worker responses. Success prints the pilot ID and a new `.cache/catalog-acceptance-*/transport` directory. Temporary databases are discarded.

| File inside transport                  | Purpose                                                                                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dist/server/index.js`                 | The same read-only Worker ES module used locally. It requires the D1 binding `DB`.                                                                                                  |
| `dist/drizzle/*.sql`                   | The original [ordered migrations](../apps/api/migrations/) with Sites statement separators. Trigger bodies stay intact. The local migration ledger is specific to the local runner. |
| `seed.mjs`                             | Standalone operator function `await seed(db, backupText)` for an empty, migrated pilot catalog. Requires a D1 binding supplied by a trusted runner.                                 |
| `capture.mjs`                          | Operator function `await capture(get)` returning the backup text. Pass an origin-bound Fetch implementation or use the browser's same-origin default.                               |
| `backup.json`                          | Logical backup of the three exact UTF-8 response bodies. Only the pinned pilot is accepted. No SQL, executable code, response headers or account data are needed for recovery.      |
| `SHA256SUMS`, `LICENSE`, `ZOD-LICENSE` | File checksums and code licenses. Compare the checksum list with a trusted local build before transferring executable files.                                                        |

To keep a recovered database, run the same command with the printed path to `backup.json` as its only argument. Recovery rebuilds code and SQL from the checkout. It reads only the specified JSON file, refuses altered bytes or extra fields and always creates a new sibling `restored/` next to the new transport. It never executes code supplied with a backup. This recovers the active pilot and its relational rows. Other releases, uploaded files and managed database history are outside this backup.

## Compare a disposable private preview later

The available Sites Cloudflare capability declares `"d1": "DB"` in the Site's own `.openai/hosting.json`. Sites provisions the binding. The ordered schema-only SQL belongs under `drizzle/` in that separate source checkout and in its build output. Use one statement per file or the emitted `--> statement-breakpoint` delimiters. Keep the seed separate. No Site manifest or identity is included here.

1. With separate approval, confirm a disposable owner-private project and a fresh D1 binding isolated from all live data. Establish whether the preview uses managed D1 or local emulation. Record a local preview as local evidence only.
2. Confirm Sites accepts the Worker ESM, discovers both migration files and permits the immutable-snapshot triggers. Verify migration status before retrying a failed publish. [Site code rollback leaves database changes in place](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites).
3. **Stop if there is no supported privileged seed runner.** The available Sites database tools expose inspection of published tables and paged rows. No standalone hosted seed, SQL execution or restore interface was verified. Do not assume Wrangler access to a Sites-owned database. Never expose the seed through a route, run it on the first request, put data writes in schema migrations or serve the transport directory. A partially seeded catalog is refused. For another rehearsal start with a fresh disposable database.
4. If an isolated runner is confirmed, provide only its empty migrated D1 binding and the exact backup text to the separately reviewed seed module. It uses bound statements, rebuilds regional rows and validates v2 snapshots before inserting the active pointer. Check that only the read-only Worker is served.
5. Run the capture module through an authorized same-origin test harness. Save its return value verbatim as UTF-8 without a BOM or extra newline. It requests three fixed paths, rejects redirects and verifies the independent [pilot hashes](../apps/api/backup.ts). Compare the entire file with the local `backup.json` using `cmp` and run the local recovery command on that capture. Recheck after a restart. Repeat on a second disposable managed database before claiming hosted recovery. Preserve only hashes, versions and redacted results in review notes.

## Full-pack sizing before any switch

The [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/) apply per statement inside a [transactional batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch). One batch counts as one invocation query. The whole batch must finish within 30 seconds. The documented per-invocation allowance is 50 queries on Free and 1,000 on Paid. The applicable Sites tier and any tighter host policy remain unverified.

At `ba9d1695`, staging uses one pack row plus one statement per item, variant, recipe, recipe line and tag. The maximum is seven bound parameters per statement. Snapshot bodies are bound values, so their bytes count toward the 2,000,000-byte string and row limit rather than the 100,000-byte SQL text limit. Each query may bind up to 100 parameters.

| Full pack | Staging statements in one batch | Snapshot bytes | Snapshot row field bytes before SQLite overhead |
| --------- | ------------------------------: | -------------: | ----------------------------------------------: |
| Valley IV |                           1,237 |        178,165 |                                         178,299 |
| Wuling    |                           2,362 |        346,070 |                                         346,204 |

These are sizing measurements from isolated local D1. The acceptance package seeds only the pilot. Measure latency, result sizes and execution headroom on managed D1 before expanding. If batching needs to change, partition staging into resumable steps with an explicit completion check. Retain a single atomic publication step and keep clients on their bundled data until parity is proven.
