# Endfield Werkbank

**Factory Planner** is the first module of Endfield Werkbank, a free, unofficial fan project for **Arknights: Endfield**. Plan an AIC factory in **Valley IV** or **Wuling** and check whether it runs on your available resources.

- **Build a factory.** Place and rotate machines, select recipes and route belts and pipes. Inspect ports, capacity and cycle times.
- **Simulate production.** Set depot inflows, measure throughput and review bottlenecks.
- **Use the factory calculator.** Set a production target and try a proposed layout in a separate copy of your plan.
- **Keep your plans.** Plans stay in your browser profile. Export JSON to back up a plan or move it to another browser.

## Start locally with Docker

From a clean checkout or extracted source archive, open a terminal in the directory containing [compose.yaml](compose.yaml). **Docker with Compose v2 is the only prerequisite.** Start Docker and run

```sh
docker compose up
```

The first build needs internet access to download the base images and locked dependencies. Once the container prints `Planner and catalog`, open [Endfield Werkbank](http://127.0.0.1:8787/). The port is bound to this computer only. One non-root container serves the planner and the [read-only catalog API](http://127.0.0.1:8787/api/catalog/current). It applies migrations and initializes the 13-recipe pilot automatically. No host Node.js or Bun installation, login, keys, environment file or separate import command is required.

- **Stop and keep data.** Press Ctrl+C or run `docker compose down`. Start again with `docker compose up`. Compose reuses the named `catalog` volume and the active release. After updating the checkout, use `docker compose up --build` to rebuild against the same volume.
- **Reset the local catalog.** Only if you intend to permanently delete the Compose volume, run `docker compose down --volumes`. The next start creates a new pilot database.
- **Keep your plans.** Plans stay in browser storage at the address above. The volume holds local D1 data only. Use the same browser profile and address to reopen plans. Export v2 JSON before changing browser, host or port.

The planner and the CLI use the complete bundled regional packs. The API pilot runs alongside them.

![A production line in Wuling](docs/screenshots/factory-planner-wuling.webp)

![Calculator results for Jincao Tea and Hetonite parts](docs/screenshots/factory-calculator-wuling.webp)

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

Install [Git](https://git-scm.com/), [Node.js 24](https://nodejs.org/) and [Bun 1.3.14](https://bun.sh/).

```sh
git clone https://github.com/LittleDavide/Endfield-Werkbank.git
cd Endfield-Werkbank
bun install --frozen-lockfile
```

For frontend development, run `bun run dev` from the repository root and open the printed URL, usually `http://localhost:5173`. For a static offline build, run the following commands from the same directory.

```sh
bun run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [the static planner](http://127.0.0.1:4173/). Only the contents of `dist/` are needed for offline use. Browser storage is scoped to the origin. To use a plan on another host or port, export it as v2 JSON and import it there.

### Local development server with the catalog pilot

The development server uses port 8787 too. Stop the Compose stack before running these commands from the repository root. The development database is separate from the Docker volume. No Cloudflare account, keys or remote database are needed. The first command migrates the local SQLite-backed D1 store and imports a small, reproducible recipe selection. The second builds the planner and serves it alongside the read-only Worker on the same origin.

```sh
bun run catalog:import
bun run dev:full
```

Open [the planner](http://127.0.0.1:8787/) or [the catalog manifest](http://127.0.0.1:8787/api/catalog/current). Stop with Ctrl+C. Restart with `bun run dev:full` alone to reuse the database in `.cache/catalog-db/`. Stop the server before re-importing.

The pilot covers two Valley IV and eleven Wuling recipes selected in [apps/api/selection.json](apps/api/selection.json) from the versioned [v2 packs](data/packs/). These already include the reviewed overrides. Import validates the source hashes, rebuilds each selected pack from D1 and checks it byte for byte before switching the active release in one transaction. It also prints the SHA-256 hashes and writes the matching offline JSON files to `.cache/catalog-snapshots/<release-id>/`.

- `GET /api/catalog/current` returns the release ID and per-region hashes. An empty catalog returns 503.
- `GET /api/catalog/releases/<release-id>/packs/<region>` returns the immutable v2 JSON for `tal-iv` or `wuling`. Compare its bytes to the corresponding file above using the manifest's `sha256`. The separate `dataVersion` hashes the canonical pack with that field omitted.
- `bun run test apps/api/catalog.test.ts` runs the migration, restart, API and publication checks against temporary local D1 storage.

During this pilot the SPA and CLI continue to use the **complete bundled packs**. Keep the sample files separate from `data/packs/`. Before switching clients, compare the same migrations, import inputs and API hashes in an isolated private D1 environment. The Worker entry point is [apps/api/worker.ts](apps/api/worker.ts) with binding `DB`. No deployment is part of the local commands.

### Rehearse catalog recovery

Run `bun run catalog:acceptance` to build and verify an isolated [hosting acceptance package](docs/CATALOG_ACCEPTANCE.md). This uses two fresh local D1 stores, leaves your development database alone and makes no deployment. Pass the generated `backup.json` as the only argument to recover the pilot into a new local directory.

## First steps

Pick a region and site. Set available materials per minute in the depot, build a line or ask the calculator for a proposal, then start the simulation and review throughput.

Export important plans as JSON before switching browser, profile, hostname or port. Browsers keep IndexedDB separate for each origin, including the three local URLs above. Opening the app never uploads a plan.

## Beta limitations

- Planning uses depot inflows. Resource mining and construction outside AIC areas are outside its scope.
- Some game rules are still unverified. Direct conduit manifold links are incomplete, and the calculator may miss feasible layouts.
- Import accepts native v2 plan JSON. Old v1 plans are unsupported and are never automatically deleted.

## Local tools and development

The calculator also accepts [JSON on the command line](docs/DEVELOPMENT.md#fabrikrechner-für-lokale-tools-und-llms). See the [development guide](docs/DEVELOPMENT.md) for tests, GitHub checks and releases.

## License and sources

Original code is covered by the [MIT license](LICENSE). Game artwork, logos and trademarks belong to their respective owners. See the [third-party notices](THIRD_PARTY_NOTICES.md) and [data references](reference/README.md). This project is unaffiliated with and has no endorsement from GRYPHLINE or HYPERGRYPH.
