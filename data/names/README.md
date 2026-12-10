# Display-name sources

German facility names below are matched by game ID against Warfarin Wiki's
German v1.7 facility records, which cite the game's `FactoryBuildingTable.json`.
Warfarin Wiki mirrors game data; it is not an official publisher site.

- `furnance_1`: [Veredelungseinheit](https://warfarin.wiki/de/facilities/furnance_1)
- `grinder_1`: [Zerkleinerungseinheit](https://warfarin.wiki/de/facilities/grinder_1)

These are facility names only, not evidence for map or site-selection labels.
The override layer is for display and does not change plan, CSV, or CLI data.

## Materials

The Warfarin Wiki v1.7 item records cite `ItemTable.json`. Match the
individual German and English entries by ID, not by translated prose:

- `item_iron_nugget`: [DE](https://warfarin.wiki/de/items/item_iron_nugget) · [EN](https://warfarin.wiki/en/items/item_iron_nugget)
- `item_iron_ore`: [DE](https://warfarin.wiki/de/items/item_iron_ore) · [EN](https://warfarin.wiki/en/items/item_iron_ore)
- `item_iron_powder`: [DE](https://warfarin.wiki/de/items/item_iron_powder) · [EN](https://warfarin.wiki/en/items/item_iron_powder)
- `item_iron_bottle`: [DE](https://warfarin.wiki/de/items/item_iron_bottle) · [EN](https://warfarin.wiki/en/items/item_iron_bottle)
- `item_iron_cmpt`: [DE](https://warfarin.wiki/de/items/item_iron_cmpt) · [EN](https://warfarin.wiki/en/items/item_iron_cmpt)
- `item_iron_enr_powder`: [DE](https://warfarin.wiki/de/items/item_iron_enr_powder) · [EN](https://warfarin.wiki/en/items/item_iron_enr_powder)
- `item_liquid_water`: [DE](https://warfarin.wiki/de/items/item_liquid_water) · [EN](https://warfarin.wiki/en/items/item_liquid_water)
- `item_originium_ore`: [DE](https://warfarin.wiki/de/items/item_originium_ore) · [EN](https://warfarin.wiki/en/items/item_originium_ore)
- `item_originium_powder`: [DE](https://warfarin.wiki/de/items/item_originium_powder) · [EN](https://warfarin.wiki/en/items/item_originium_powder)
- `item_iron_enr`: [DE](https://warfarin.wiki/de/items/item_iron_enr) · [EN](https://warfarin.wiki/en/items/item_iron_enr)
- `item_iron_enr_cmpt`: [DE](https://warfarin.wiki/de/items/item_iron_enr_cmpt) · [EN](https://warfarin.wiki/en/items/item_iron_enr_cmpt)
- `item_liquid_sewage`: [DE](https://warfarin.wiki/de/items/item_liquid_sewage) · [EN](https://warfarin.wiki/en/items/item_liquid_sewage)
- `item_liquid_copper`: [DE](https://warfarin.wiki/de/items/item_liquid_copper) · [EN](https://warfarin.wiki/en/items/item_liquid_copper)

### Coverage

The current packs contain 266 distinct item IDs. The 13 verified entries
above are wired into the depot, transfer form and list, recipe previews,
calculator item and recipe choices, and report rows that carry an item ID.
Unmapped items keep their pack label. Calculator diagnostics and the report's
legacy ingredient strings do not carry consistently structured item IDs;
do not infer IDs from name substrings. Map and factory-site names are a separate
verification task and are not inferred from item, mission, or outpost names.
