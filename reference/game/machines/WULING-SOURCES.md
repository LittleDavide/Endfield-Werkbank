# Wuling machine artwork (private build)

Wuling uses the game-model overhead renders from the same IndustrialPlanner
asset family as our existing refinery, moulding, planter and filler artwork.
The additions come from commit
[`6920cd6`](https://github.com/hsyhhssyy/IndustrialPlanner/tree/6920cd6a2518ebb6cd59e28a50287712dbcaa025/public/3d-top-view/sprites).
Only the artwork source is updated; the game-data source and port rules remain
unchanged.

The renders are trimmed of transparent margins and centred within the matching
footprint, without stretching. The two Solid-Gas Transmuter modes and the two
Purification Unit modes use their specific source images. When modes share a
chassis, the same image is used and the selected mode still determines the
interactive port markers. The Fluid-Gas Transmuter uses the same chassis in
both modes, matching the source's body alias.

| Local asset | Source sprite |
| --- | --- |
| `wuling-dismantler_1.webp` | `item_port_dismantler_1.webp` |
| `filler.webp` | `item_port_filling_pd_mc_1.webp` |
| `refiner.webp` | `item_port_furnance_1.webp` |
| `wuling-gas_pump_1.webp` | `gas_pump_1.webp` |
| `wuling-gas_reactor_1.webp` | `item_port_gas_reactor_1.webp` |
| `wuling-gas_storager_1.webp` | `gas_storager_1.webp` |
| `wuling-liquid_cleaner_1.webp` | `item_liquid_cleaner_1.webp` |
| `wuling-liquid_storager_1.webp` | `item_port_liquid_storager_1.webp` |
| `wuling-magic_balancer_1.webp` | `item_port_magic_balancer_1.webp` |
| `wuling-magic_spawner_1.webp` | `item_port_magic_spawner_1.webp` |
| `wuling-magic_spawner_2.webp` | `item_port_magic_spawner_2.webp` |
| `wuling-mix_pool_1.webp` | `item_port_mix_pool_1.webp` |
| `wuling-mix_pool_2.webp` | `item_port_mix_pool_2.webp` |
| `planter.webp` | `item_port_planter_1.webp` |
| `wuling-pump_1.webp` | `item_port_water_pump_1.webp` |
| `wuling-purifier-gas.webp` | `liquid_purifier_1_gas.webp` |
| `wuling-purifier-liquid.webp` | `item_port_liquid_purifier_1.webp` |
| `moulder.webp` | `item_port_shaper_1.webp` |
| `wuling-storager_1.webp` | `item_port_storager_1.webp` |
| `wuling-transmuter_1.webp` | `transmuter_1_gastrans.webp` |
| `wuling-transmuter_2.webp` | `transmuter_2_gastrans.webp` |
| `wuling-transmuter_2_solidtrans.webp` | `transmuter_2_solidtrans.webp` |
| `wuling-udpipe_loader_1.webp` | `item_port_udpipe_loader_1.webp` |
| `wuling-udpipe_loader_2.webp` | `item_port_udpipe_loader_2.webp` |
| `wuling-udpipe_unloader_1.webp` | `item_port_udpipe_unloader_1.webp` |
| `wuling-udpipe_unloader_2.webp` | `item_port_udpipe_unloader_2.webp` |
| `wuling-vaporizer_1.webp` | `vaporizer_1.webp` |
| `wuling-wonder_supply_port_1.webp` | `item_port_wonder_supply_port_1.webp` |
| `wuling-xiranite_oven_1.webp` | `item_port_xiranite_oven_1.webp` |

New artwork is under `reference/game/top/wuling/`. The older angled renders
in this directory are archived references and not bundled by the planner.

Artwork © GRYPHLINE / HYPERGRYPH. These assets are used only for the owner's
private environment. Do not redistribute or publish them under the app's
source license. Verify publication rights or replace them before releasing
the project publicly.
