# Full catalog acceptance and recovery

Use Node 24 and Bun 1.3.14 in a reviewed checkout with `corepack pnpm install --frozen-lockfile`. These commands use disposable local D1 databases and public pack data. They do not contact a hosted database or deploy a Site.

## Reproduce and recover locally

```sh
bun run catalog:acceptance
```

The command imports both [effective v2 packs](../data/packs/) into a new local database, reads all three UTF-8 responses through the Worker, builds a transport in a new `.cache/catalog-acceptance-*/transport/` directory and restores it on a second empty local D1. It compares exact response bytes, including the final newline. The scratch databases are discarded. From the printed transport directory run `sha256sum -c SHA256SUMS`.

| File inside transport                  | Purpose                                                                                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dist/server/index.js`                 | Read-only Worker ESM using D1 binding `DB`.                                                                                                                                                                          |
| `dist/drizzle/*.sql`                   | Both unchanged [schema migrations](../apps/api/migrations/) with Sites statement separators. Trigger bodies stay intact.                                                                                             |
| `seed.mjs`                             | Privileged operator function `await seed(db, backupText)` on a migrated empty D1 or `await seed(db, backupText, 'upgrade')` on the exact published pilot.                                                            |
| `capture.mjs`                          | Operator function `await capture(get)` returning the complete logical backup. Use `await capture(get, pilot)` with its exported `pilot` pins before an upgrade. Pass an authorized same-origin fetch implementation. |
| `backup.json`                          | The active manifest and both packs as exact strings. No executable code, SQL, plans, credentials or headers.                                                                                                         |
| `SHA256SUMS`, `LICENSE`, `ZOD-LICENSE` | Compare with an independent reviewed build before transferring code.                                                                                                                                                 |

To retain a recovered store, run `bun run catalog:acceptance <path-to-backup.json>` from the repository root. This uses only the local JSON file, rebuilds executable modules and SQL from the checkout and creates a new sibling `restored/` alongside the new transport. The recovered database includes the local migration ledger. Recovery accepts the exact published pilot or full release and rejects mixed or modified data. Each backup restores one active release. Keep the pre-upgrade backup if historical URLs or rollback matter. To recreate both releases on a clean migrated database, seed the pilot first, then upgrade with the full backup.

## Release and capacity checks

The [reviewed pins](../packages/engine/data/catalog.ts) identify the full release `e62b4a58bbda129fcdbfb00740d83fb80fcf0c590b63575eb097e6ac1e6a87bc`. Review the three byte digests and release ID together whenever the effective packs change. A future release also needs an explicit upgrade path from the previous one.

| Response |  Bytes | SHA-256                                                            |
| -------- | -----: | ------------------------------------------------------------------ |
| current  |    455 | `794f45ae66a3ead75d61cc87e46fa16f8d24c6557da0200552848af1aa80b2d7` |
| tal-iv   | 178165 | `1ced111e5411c1b08e00255586126e2b02a7024c06c77b3d409eda049f1b956c` |
| wuling   | 346070 | `e0c8023446cf896d409ac0cc3e002febbea18708648384213a0808fc96d4842a` |

The existing schema covers both regions. Sites and logistics remain in pack metadata, ports in the regional building definitions. Recipe lines and tags retain their positions. IDs are scoped to each pack. The importer validates references and compares every reconstructed byte. It binds at most 200 rows per JSON array to SQLite `json_each`. Each regional transaction commits everything or rolls back. A retry rechecks a committed pack before reusing it. The checked releases take 10 and 16 statements for staging, then four for atomic publication. Staging rejects a region needing over 20 statements. The largest snapshot row has 346204 field bytes before SQLite overhead. Each statement binds at most four parameters.

Check the applicable [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and host policy. Bound data is separate from the 100000-byte SQL text limit. The row limit is 2000000 bytes and each statement may bind up to 100 parameters. Measure actual transaction time, query counts and Worker CPU and memory on the approved managed tier. Local D1 results cannot establish hosted capacity.

## Separate owner-only managed rehearsal

1. Confirm the approved isolated binding and private access. Verify both migration names and digests before proceeding. Apply the emitted ordered schema only on a new database. Keep the existing migration history on an upgraded pilot. The local ledger is specific to the local runner.
2. Before upgrading a pilot, run `capture(get, pilot)` through a trusted operator harness and save the exact UTF-8 result without BOM or extra newline. Verify it locally. Keep the original application artifact and this backup together. [Code rollback does not undo database changes](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites).
3. Use the separately approved [protected operator workflow](CATALOG_OPERATOR.md) or provide the D1 binding and verified full backup to an authorized privileged runner. Keep the ordinary reader unchanged. Never serve the transport directory. A completed seed refuses a second initialization. If the outcome is uncertain, inspect the current manifest before retrying. Only the same input can resume an interrupted empty-store restore.
4. Build the matching client with `bun run build:catalog` from the repository root. Serve only its `dist/index.html` and `dist/assets/` as static files, with `/api/*` handled by the transport Worker on the same HTTPS origin. Keep operators and backups outside the web root. Confirm the actual host supports this routing and D1 binding before publishing privately.
5. Capture all three responses, compare with the full backup byte for byte, check POST refusal and confirm unchanged pilot URLs after an upgrade. Restart and repeat. In a clean browser profile verify one current request followed by both immutable URLs of that release. Import the [v2 Wuling fixture](../packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json), reload, select Wuling and its aid site, simulate ten minutes and compare the exported Wuling region. A failed or mismatched pack must offer retry before plan storage opens.
6. On a separately approved second empty D1, apply the same schema, restore the captured full backup and repeat the comparisons. Keep both targets isolated from real plans and live databases. Record only redacted counts, hashes and test results.
