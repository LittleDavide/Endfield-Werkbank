# Approved catalog import

Use this workflow only for an explicitly approved, isolated target. It does not provision a database, publish a Worker or configure credentials. The normal Worker, Docker image and browser builds have no operator endpoint. Local Compose still prepares its own volume automatically.

## Prepare and review

In a trusted checkout with Bun 1.3.14 and Node 24, run the following commands. Set `BACKUP_FILE` to the path of `backup.json` inside the transport directory printed by the first command.

```sh
bun run catalog:acceptance
bun run catalog:operator "$BACKUP_FILE"
```

The [acceptance rehearsal](CATALOG_ACCEPTANCE.md) compares both complete v2 responses on two disposable local databases. The second command accepts only the exact full backup and writes a separate `.cache/catalog-operator-*/operator.mjs`. This server-only Worker embeds the approved public data and the schema expected from this checkout. Keep it and all operator tools out of static assets. The regular reader remains available for catalog GETs. Neither Worker serves plans.

1. Record the reviewed commit, [release ID and hashes](../packages/engine/data/catalog.ts), exact HTTPS origin and expected starting state. Use `empty` for an unpublished database or the exact pilot ID for an upgrade. Capture and verify a pilot backup before changing it. Check the target binding and private audience independently. Never use production as a test target.
2. Apply only ordered, reviewed schema migrations through the host. With ChatGPT Sites, preserve the existing logical D1 name `DB` in `.openai/hosting.json`. Keep migrations in `drizzle/` and the Worker ESM build output in `dist/server/index.js` with the emitted SQL in `dist/drizzle/`. Sites applies pending migrations before the Worker upload. Check applied state even if an upload fails. Do not replay old SQL, edit applied files or rely on code rollback for data recovery.
3. Inspect the actual schema and active manifest. The operator compares the catalog objects, including immutable-snapshot triggers, against the reviewed SQL. Additional or missing columns, changed triggers or an unexpected predecessor stop the operation. This release needs no new DDL. For a future column, append a schema-only migration, review a fixed, idempotent backfill for that version and update the schema check. The [disposable test](../apps/api/operator/operator.test.ts) demonstrates a nullable column followed by a separate backfill. The HTTP API never accepts column names, SQL or records.
4. Only with separate hosting approval, install the reviewed operator Worker temporarily on the approved origin with that same D1 binding. Confirm that private dispatch and runtime secrets work there. Leave the operator disabled if the platform cannot provide them. Changing the Site audience or introducing a different Cloudflare account is unnecessary.

## Register a future fixed backfill

The only production operation today is `catalog-import-v1`. A column backfill requires a reviewed code change. No client can register jobs.

1. Append the schema-only migration, then build the operator. The build applies the ordered migrations to a disposable reference D1 to derive the final schema, including the effects of `ALTER TABLE`. Extend the catalog table allowlist if the migration introduces a new table.
2. Give the backfill a unique versioned operation ID. Implement a fixed server-side function accepting only the D1 binding and register it in the `backfills` map passed to [operator](../apps/api/operator/worker.ts) by the [build entry](../apps/api/operator/build.ts). Keep its code and any constants under review. Limit writes to missing values in active packs, guard the expected release in the write itself and verify that repeating the operation changes zero rows. Never edit published snapshots. Changes to the v2 responses require a new reviewed release.
3. Test the operation through the signed caller before and after migration. The [test-only registration](../apps/api/operator/operator.test.ts) fills a nullable label, checks a second run and verifies both current and historical snapshot bytes. No fixture column or job ships in the production registry.
4. Apply the schema separately to the approved target. For a backfill, set both predecessor and release to the pinned current full release. Select that job on the server and approve the same ID on the caller. Use the command below and verify the affected rows independently. A successful backfill leaves the manifest unchanged.

## Runtime configuration

Inject these values in a trusted execution environment. Use a fresh independent secret per target and approval window. The signing key must be 32 cryptographically random bytes encoded as 64 lowercase hexadecimal characters. Never put credentials in Git, a manifest, browser code, build settings, shell arguments, URLs, logs or CI artifacts. Do not run a credentialed job against unreviewed PR code.

| Name                                                                        | Location and purpose                                                                                        |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `CATALOG_IMPORT_OPERATION`                                                  | Server. Select exactly one registered operation. Missing or unknown IDs disable writes.                     |
| `CATALOG_APPROVE_OPERATION`                                                 | Caller only. Explicitly approve the matching versioned operation ID.                                        |
| `CATALOG_IMPORT_ORIGIN`                                                     | Server and trusted caller. Canonical HTTPS origin only, without trailing slash, credentials, path or query. |
| `CATALOG_IMPORT_FROM`                                                       | Server. Exact approved predecessor or `empty`.                                                              |
| `CATALOG_IMPORT_RELEASE`                                                    | Server. Exact pinned full ID. Removing this binding disables imports.                                       |
| `CATALOG_IMPORT_KEY`                                                        | Server runtime secret and caller secret store. HMAC key, never sent over HTTP.                              |
| `CATALOG_APPROVE_ORIGIN`, `CATALOG_APPROVE_FROM`, `CATALOG_APPROVE_RELEASE` | Caller only. Explicit approval of all three values for this run.                                            |
| `CATALOG_SITES_TOKEN`                                                       | Caller only when using authorized private Sites service access. Never reuse it as a signing key.            |

Sites exposes native production environment variable updates with `is_secret=true` for secrets. Changes apply on the next deployment. Verify delivery as server-side Worker bindings on the target before use. If available and authorized, the Site-specific service credential goes only to that Site in `OAI-Sites-Authorization`. Dispatch consumes it without supplying a visitor identity. The independent operator signature is required even for an authenticated owner. The command does not fetch or generate any platform credentials.

## Invoke and verify

Run exactly once from the reviewed checkout with the approved caller environment. Keep HTTP tracing and shell debugging disabled.

```sh
bun run catalog:approve
```

The command signs the method, exact origin and path, operation ID, predecessor, release and current timestamp. It sends a bodyless HTTPS `POST /api/operator/v1/catalog` with a 60-second signature window and refuses redirects. No data comes from the request. Missing configuration or bad proof returns 404 before body or database access. Nonempty bodies are refused. A schema or release conflict returns 409. For an import, each verified region stages atomically. One final transaction inserts the immutable snapshots and changes the pointer only from the approved predecessor. A competing or repeated publication fails. Neither startup nor a GET triggers a managed write.

After any timeout or failure, check the current manifest and the operation-specific result first. For an import, follow these recovery steps. If the full release is already active, verify both snapshots and stop. If the expected predecessor remains, inspect schema and staged data before explicitly approving a retry with the same input. Never clear a volume or force a pointer change. Restore the ordinary read-only Worker and remove the enablement values and secret through the native controls, including the required deployment for changes to take effect. Verify the operator route is gone, compare the three original UTF-8 responses and rehearse [recovery](CATALOG_ACCEPTANCE.md) on a separate empty database.

The local tests use ephemeral keys and Miniflare. They cannot establish managed D1 limits, actual secret delivery, dispatch behavior or the host's support for schema inspection. Verify these privately before any managed import.
