-- A pack ID is its v2 dataVersion, including the region and source metadata.
-- Keep the other v2 fields intact until their relational migrations land.
CREATE TABLE region_pack (
  id TEXT PRIMARY KEY CHECK (length(id) = 64),
  region TEXT NOT NULL,
  metadata TEXT NOT NULL CHECK (json_valid(metadata)),
  UNIQUE (id, region)
) STRICT;

CREATE TABLE item (
  pack_id TEXT NOT NULL REFERENCES region_pack(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  transport TEXT NOT NULL CHECK (transport IN ('belt', 'pipe')),
  fluid_domain TEXT CHECK (fluid_domain IN ('liquid', 'gas')),
  PRIMARY KEY (pack_id, id)
) STRICT;

CREATE TABLE building_variant (
  pack_id TEXT NOT NULL REFERENCES region_pack(id),
  id TEXT NOT NULL,
  definition TEXT NOT NULL CHECK (json_valid(definition)),
  PRIMARY KEY (pack_id, id)
) STRICT;

CREATE TABLE recipe (
  pack_id TEXT NOT NULL,
  id TEXT NOT NULL,
  building_id TEXT NOT NULL,
  duration REAL NOT NULL CHECK (duration > 0),
  probability REAL CHECK (probability > 0 AND probability < 1),
  environment_item_id TEXT,
  power_fuel INTEGER NOT NULL CHECK (power_fuel IN (0, 1)),
  PRIMARY KEY (pack_id, id),
  FOREIGN KEY (pack_id, building_id) REFERENCES building_variant(pack_id, id),
  FOREIGN KEY (pack_id, environment_item_id) REFERENCES item(pack_id, id)
) STRICT;

CREATE TABLE recipe_line (
  pack_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inputs', 'outputs')),
  position INTEGER NOT NULL CHECK (position >= 0),
  item_id TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (pack_id, recipe_id, direction, position),
  FOREIGN KEY (pack_id, recipe_id) REFERENCES recipe(pack_id, id),
  FOREIGN KEY (pack_id, item_id) REFERENCES item(pack_id, id)
) STRICT;

CREATE TABLE recipe_tag (
  pack_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  tag TEXT NOT NULL,
  PRIMARY KEY (pack_id, recipe_id, position),
  FOREIGN KEY (pack_id, recipe_id) REFERENCES recipe(pack_id, id)
) STRICT;

-- Only verified exports are reachable through the API.
CREATE TABLE catalog_release (
  id TEXT PRIMARY KEY CHECK (length(id) = 64),
  manifest TEXT NOT NULL CHECK (json_valid(manifest))
) STRICT;

CREATE TABLE release_pack (
  release_id TEXT NOT NULL REFERENCES catalog_release(id),
  region TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  PRIMARY KEY (release_id, region),
  FOREIGN KEY (pack_id, region) REFERENCES region_pack(id, region)
) STRICT;

CREATE TABLE catalog_current (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  release_id TEXT NOT NULL REFERENCES catalog_release(id)
) STRICT;
