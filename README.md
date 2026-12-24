# Endfield Werkbank

**Factory Planner** is the first module of Endfield Werkbank, a free, unofficial fan project for **Arknights: Endfield**. Plan an AIC factory in **Valley IV** or **Wuling** and check whether it runs on your available resources.

- **Build a factory.** Place and rotate machines, select recipes and route belts and pipes. Inspect ports, capacity and cycle times.
- **Simulate production.** Set depot inflows, measure throughput and review bottlenecks.
- **Use the factory calculator.** Analyze production, consumption and machine utilization for the factory you built, without advancing live simulation.
- **Keep your plans.** Local plans stay in your browser profile. An access-restricted hosted build can share a plan list in D1. Export JSON as a backup or to move plans between modes.

## Plan on a phone

Open the same planner link. On a touch-only phone, use **Plan** to open or create a plan and choose the region and site at the top. The plan name and save status stay above the board.

- Swipe to pan, even over a building. Use **+**, **−** and **Fit to view** to zoom. Tap a building to inspect its recipe and ports, rotate, move, copy or delete it.
- Open **Tools**, choose a category and machine, tap the destination and confirm the preview with **Place**. For belts and pipes, tap the start, any corners and the destination port, then **Done**.
- Use **Group** to toggle individual buildings or drag a rectangle. Tap **Done** to edit the selection. After copying, use **Paste** on the board and confirm the destination.
- Open **Actions** for simulation, the calculator, depot, transfers, power coverage, site statistics and language.

## Start locally with Docker

From a clean checkout or extracted source archive, open a terminal in the directory containing [compose.yaml](compose.yaml). **Docker with Compose v2 is the only prerequisite.** Start Docker and run

```sh
docker compose up
```

The first build needs internet access to download the base images and locked dependencies. Once the container prints `Planner and catalog`, open [Endfield Werkbank](http://127.0.0.1:8787/). The port is bound to this computer only. One non-root container serves the planner and the [read-only catalog API](http://127.0.0.1:8787/api/catalog/current). It applies migrations and initializes the complete Valley IV and Wuling catalog automatically. No host Node.js or Bun installation, login, keys, environment file or separate import command is required.

- **Stop and keep data.** Press Ctrl+C or run `docker compose down`. Start again with `docker compose up`. Compose reuses the named `catalog` volume and the active release. After updating the checkout, use `docker compose up --build` to rebuild against the same volume. This also upgrades the original 13-recipe pilot in place. Keep the same project directory and Compose project name. No manual import is needed.
- **Reset the local catalog.** Only if you intend to permanently delete the Compose volume, run `docker compose down --volumes`. The next start creates a new database.
- **Keep your plans.** Plans stay in browser storage at the address above. The volume holds local D1 data only. Use the same browser profile and address to reopen plans. Export v2 JSON before changing browser, host or port.

The served planner reads both complete regional packs from the API and checks their release and exact bytes before opening browser plans. If loading fails, check the container logs with `docker compose logs werkbank`, then retry in the planner. Unknown active releases are left untouched. The offline ZIP and CLI still use the same versioned data directly, without a server database.

![A production line in Wuling](docs/screenshots/factory-planner-wuling.webp)

The Tianwangping example produces **2 Jincao Teas and 3 Hetonite parts per minute** with the specified depot inflows.

## Static offline planner

The planner works without an account, API, database or internet connection once you have the files. Download the web ZIP and SHA-256 checksum from [GitHub Releases](https://github.com/LittleDavide/Endfield-Werkbank/releases), verify the archive and extract it. From the directory containing `index.html`, serve the files over local HTTP with Python 3.

```sh
python -m http.server 4173 --bind 127.0.0.1
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). On Windows the Python launcher also accepts `py` in place of `python`. Direct `file://` navigation is unsupported.

## Repository layout

| Path                                      | Responsibility                                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [apps/web](apps/web/)                     | The [SPA entry](apps/web/index.html), editor, React UI, PixiJS renderer, browser workers and IndexedDB plan storage                     |
| [apps/api](apps/api/)                     | The read-only catalog Worker, [D1 migrations](apps/api/migrations/), [data importer](apps/api/import/), local server and recovery tools |
| [packages/engine](packages/engine/)       | Shared pack and v2 plan schemas, game rules, simulation and factory calculator                                                          |
| [data](data/) and [reference](reference/) | Versioned packs, overrides, names, game assets and source notes                                                                         |
| [scripts](scripts/) and [e2e](e2e/)       | The [JSON CLI](scripts/factory-proposal.ts), release and CI helpers, and Chromium tests                                                 |

## Develop from source without Docker

Install [Git](https://git-scm.com/), [Node.js 24](https://nodejs.org/) (CI and the container use the version in [.node-version](.node-version)) and [Bun 1.3.14](https://bun.sh/). pnpm installs the dependencies, and Bun still runs the project scripts. [Corepack](https://github.com/nodejs/corepack), which ships with Node.js 24, fetches the pnpm version pinned in `package.json`.

```sh
git clone https://github.com/LittleDavide/Endfield-Werkbank.git
cd Endfield-Werkbank
corepack pnpm install --frozen-lockfile
```

For frontend development, run `bun run dev` from the repository root and open the printed URL, usually `http://localhost:5173`. `bun run e2e:offline` builds the static package and checks it in Chromium (install it once with `bunx playwright install chromium`). For a static offline build, run the following commands from the same directory.

```sh
bun run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [the static planner](http://127.0.0.1:4173/). Only the contents of `dist/` are needed for offline use. Browser storage is scoped to the origin. To use a plan on another host or port, export it as v2 JSON and import it there.

### Run the API-backed planner

Stop Compose first to free port 8787. From the repository root run

```sh
bun run dev:full
```

This builds the served planner with `bun run build:catalog`, prepares a separate persistent SQLite-backed D1 store in `.cache/catalog-db/` and serves the [planner](http://127.0.0.1:8787/) and [manifest](http://127.0.0.1:8787/api/catalog/current) together. Stop with Ctrl+C. No Cloudflare account, keys or remote database are needed. Run `bun run catalog:import` with the server stopped to prepare the same store and export the active snapshots to `.cache/catalog-snapshots/<release-id>/`.

The [v2 packs](data/packs/) already include the reviewed overrides. The importer preserves regional IDs, data versions, building modes and ports, site metadata, logistics, tags and event variants. Images stay in the web assets. Counts include event recipes in the recipe total.

| Region    | Items | Building variants | Ports | Sites | Recipes | Event recipes | Input/output lines | Tag entries |
| --------- | ----: | ----------------: | ----: | ----: | ------: | ------------: | -----------------: | ----------: |
| Valley IV |   251 |                33 |   187 |     4 |     231 |            17 |                567 |         154 |
| Wuling    |   270 |                95 |   343 |     7 |     476 |            21 |               1064 |         456 |

Both packs are reconstructed from D1 and compared byte for byte before one transaction publishes their immutable snapshots and switches the active release. An interrupted upgrade keeps the old release active. Restart to resume. Existing pilot URLs stay readable.

- `GET /api/catalog/current` returns the release ID and per-region hashes. An empty catalog returns 503.
- `GET /api/catalog/releases/<release-id>/packs/<region>` returns the immutable v2 JSON for `tal-iv` or `wuling`. Compare its bytes to the corresponding file above using the manifest's `sha256`. The separate `dataVersion` hashes the canonical pack with that field omitted.
- `bun run test apps/api` covers migration, recovery, interruption, restart, API and data parity on disposable local stores. `bun run e2e e2e/catalog.spec.ts` checks the production API client in Chromium, including failure, retry and a v2 simulation round trip.

For hosting, pair the `build:catalog` assets with the [read-only Worker](apps/api/worker.ts) and D1 binding `DB` on the same HTTPS origin. A release mismatch stops loading and offers a retry. There is no fallback to bundled packs in this build. Use `bun run build` for the standalone offline ZIP.

### Shared plans on private hosting

Use `bun run build:hosted` for an **access-restricted** Sites deployment. Bundle
[the hosted Worker](apps/api/hosted.ts) via [the build entry](apps/api/hosted-build.ts),
retain the `DB` binding, and apply migration `0003_shared_plans.sql`. The host's
access policy protects both the page and `/api/plans`; do not publish this
shared-plan build to a public audience. All people admitted by that policy can
view, edit, and delete all shared plans. The API uses conditional writes to
prevent one browser from silently replacing newer edits. Existing browser plans
are never uploaded on startup and are still available for JSON export in the
Plan menu. Offline and local Docker builds retain browser storage.

Run `bun run e2e:hosted` for a two-browser-context test using a disposable D1
store. No actual hosted data is touched.

### Rehearse catalog recovery

Run `bun run catalog:acceptance` to build and verify an isolated [hosting acceptance package](docs/CATALOG_ACCEPTANCE.md). This uses two fresh local D1 stores, leaves your development database alone and makes no deployment. Pass the generated `backup.json` as the only argument to recover the active release into a new local directory. A verified original pilot backup is also accepted.

### Managed catalog updates

Apply reviewed schema-only migrations first. A separately approved [operator command](docs/CATALOG_OPERATOR.md) can then initialize an empty managed catalog or upgrade the exact pilot. It requires explicit runtime configuration, a signed request and approval of the HTTPS target and release. The normal hosted reader, Docker and browser builds expose no import API. A deployment or page load never triggers the managed import.

## First steps

Pick a region and site. Set available materials per minute in the depot, build a line, then use the factory calculator or start live simulation to review throughput.

Export important plans as JSON before switching browser, profile, hostname or port. Browsers keep IndexedDB separate for each origin, including the three local URLs above. Opening the app never uploads an existing browser plan.

## Beta limitations

- Planning uses depot inflows. Resource mining and construction outside AIC areas are outside its scope.
- Some game rules are still unverified. Direct conduit manifold links are incomplete, and the CLI proposal tool may miss feasible layouts.
- Import accepts native v2 plan JSON. Old v1 plans are unsupported and are never automatically deleted.

## Local tools and development

The separate proposal tool accepts [JSON on the command line](docs/DEVELOPMENT.md#fabrikrechner-für-lokale-tools-und-llms). See the [development guide](docs/DEVELOPMENT.md) for tests, GitHub checks and releases.

## License and sources

Original code is covered by the [MIT license](LICENSE). Game artwork, logos and trademarks belong to their respective owners. See the [third-party notices](THIRD_PARTY_NOTICES.md) and [data references](reference/README.md). This project is unaffiliated with and has no endorsement from GRYPHLINE or HYPERGRYPH.
