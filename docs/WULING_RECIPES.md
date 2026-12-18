# Wuling recipe comparison (game data v1.7)

On 2026-12-15, the [Wuling pack](../data/packs/wuling.json) at `7a160ae` had 468 rows. Excluding 21 event rows left 447. Of those, **340 matched 339 source formulas**. A reverse comparison found **eight missing recipes** for four gas canisters (#38). After the additions, **348 rows match 347 formulas**. The remaining 107 non-event rows are not verified as ordinary machine crafts.

This is a comparison with Warfarin Wiki, a community mirror of game data independent of the planner import. It is not a live game test or a claim that every facility, unlock, mode, port or special system is modeled.

## Correction

The Filling Unit and Separating Unit records below and the associated `fullGasJarTable` list twelve Cuprium Canister fills. The original pack had eight. The [Wuling overrides](../data/overrides/wuling.json) add the following belt items and both directions for each. Gas remains a pipe input/output.

| Gas                   | Filled item ID                                |
| --------------------- | --------------------------------------------- |
| Clean Lucidolite Gas  | `item_gasjar_copper_gas_copper_bright_clear`  |
| Turbid Lucidolite Gas | `item_gasjar_copper_gas_copper_bright_turbid` |
| Equprium Gas          | `item_gasjar_copper_gas_copper_enr_heng`      |
| Equiragen             | `item_gasjar_copper_gas_xiranite_enr_heng`    |

Each cycle takes 2 s. The fluid/gas filling mode takes one empty canister and one unit of gas; separation returns both. The Equiragen separation ID is `dismantler_copperjar_xiranite_enr_heng_1` (no extra `gas_`). Parenthetical contents distinguish the [pack labels](../data/names/README.md#filled-container-provenance); they are not claimed as exact in-game item titles. If a later import supplies those IDs, remove the redundant additions after comparing values. Duplicate IDs fail validation.

## Comparison by machine family

The linked v1.7 facility records expose `FactoryMachineCraftTable.json`. Counts exclude event and formation rows. The last column counts matching **planner rows after the correction**. The breakdown reflects Workbench modes, not an independent check of physical ports.

| Facility record                                                                | Source formulas | Planner rows                     |
| ------------------------------------------------------------------------------ | --------------: | -------------------------------- |
| [Fitting Unit](https://warfarin.wiki/en/facilities/component_mc_1)             |              10 | 10                               |
| [Separating Unit](https://warfarin.wiki/en/facilities/dismantler_1)            |              78 | 66 liquid + 12 gas               |
| [Filling Unit](https://warfarin.wiki/en/facilities/filling_powder_mc_1)        |              88 | 10 belt + 78 fluid/gas           |
| [Refining Unit](https://warfarin.wiki/en/facilities/furnance_1)                |              26 | 25 standard + 1 liquid           |
| [Gas Reactor Globe](https://warfarin.wiki/en/facilities/gas_reactor_1)         |               2 | 1 fixed + 2 alternative outcomes |
| [Shredding Unit](https://warfarin.wiki/en/facilities/grinder_1)                |              18 | 18                               |
| [Purification Unit](https://warfarin.wiki/en/facilities/liquid_purifier_1)     |               7 | 2 liquid + 5 gas                 |
| [Forge of Equilibrium](https://warfarin.wiki/en/facilities/magic_balancer_1)   |               3 | 3 ordinary crafts                |
| [Reactor Crucible](https://warfarin.wiki/en/facilities/mix_pool_1)             |              11 | 11                               |
| [Expanded Crucible](https://warfarin.wiki/en/facilities/mix_pool_2)            |              11 | 11                               |
| [Planting Unit](https://warfarin.wiki/en/facilities/planter_1)                 |               6 | 4 standard + 2 liquid            |
| [Seed-Picking Unit](https://warfarin.wiki/en/facilities/seedcollector_1)       |              19 | 19                               |
| [Moulding Unit](https://warfarin.wiki/en/facilities/shaper_1)                  |               7 | 6 standard + 1 gas               |
| [Grinding Unit](https://warfarin.wiki/en/facilities/thickener_1)               |               7 | 7                                |
| [Packaging Unit](https://warfarin.wiki/en/facilities/tools_assebling_mc_1)     |              15 | 15                               |
| [Fluid-Gas Transmuting Unit](https://warfarin.wiki/en/facilities/transmuter_1) |              12 | 6 gas + 6 liquid output          |
| [Solid-Gas Transmuting Unit](https://warfarin.wiki/en/facilities/transmuter_2) |              16 | 8 gas + 8 solid output           |
| [Gearing Unit](https://warfarin.wiki/en/facilities/winder_1)                   |               7 | 7                                |
| [Forge of the Sky](https://warfarin.wiki/en/facilities/xiranite_oven_1)        |               4 | 4                                |

### How to repeat the comparison

1. Exclude planner tags starting with `activity:` and source formulas with activity IDs or ingredients (including the experimental bottle). Use the [facility aliases](../data/names/README.md#production-facilities), comparing modes under the same physical machine. Check the resulting splits against `formulaGroupId`, not against translated names.
2. Compare sorted (item ID, count) pairs for all ingredients and outcomes, preserving quantities and co-products. Match all 66 regular filled liquid bottles by empty bottle and liquid IDs using `fullBottleTable`; synthesized planner IDs differ from the source's `item_fbottle_*` IDs. Gas canisters use the source IDs directly.
3. Compare cycle seconds (`progressRound`, also `totalProgress / 6000` in these records), gas requirement (`gasEnv`: 0 none, 1 Inergen, 3 Acridgen) and outcome probability. The Lucidolite recipe has one 50% alternate outcome, **not** two simultaneous products: compare the two planner rows with the same input against the two branches of one formula.
4. Compare in both directions. A matching machine family does not independently establish which mode is unlocked or which port is active in the game. Run `bun run test apps/web/tests/wuling-pack.test.ts packages/engine/sim/wulingCanisters.test.ts` and `bun run e2e e2e/wuling-machines.spec.ts` to check the correction in the planner, not to re-fetch external evidence.

### Still separate from ordinary crafts

- The 107 other pack rows comprise 72 state-controlled crop rows, 8 resource extraction rows, 7 fuels, 6 internal consumption channels, 4 dispenser channels, 6 disposal rows, 2 purification-node rows, 1 sprinkler and 1 storage submission. These are not 107 confirmed errors or a count of selectable recipes.
- On the source side, the Forge of Equilibrium also lists 20 `formation_magic_*` variants with six distinct input/output pairs. Their conditions and mapping to the planner need separate verification. Adding them as unconditional crafts could bypass the formation mechanic.
- Event content, Valley IV, unlock requirements and world extraction are outside this comparison.
