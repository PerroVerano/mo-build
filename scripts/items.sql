-- One source snapshot. All floor dimensions are in MoBuild floor squares.
PRAGMA user_version = 2;
CREATE TABLE sources (
  revision INTEGER PRIMARY KEY, branch TEXT NOT NULL, build INTEGER NOT NULL,
  entities_url TEXT NOT NULL, wiki_url TEXT NOT NULL,
  units TEXT NOT NULL, scope TEXT NOT NULL
) STRICT;

-- A plane configuration is shared by multiple entities. Plane numbers are
-- one-based, excluded-cell coordinates are zero-based in the source axes.
CREATE TABLE planes (plane_id INTEGER PRIMARY KEY) STRICT;
CREATE TABLE surfaces (
  plane_id INTEGER REFERENCES planes, plane_no INTEGER CHECK (plane_no > 0),
  width INTEGER NOT NULL CHECK (width > 0), height INTEGER NOT NULL CHECK (height > 0),
  PRIMARY KEY (plane_id, plane_no)
) STRICT;
CREATE TABLE excluded_cells (
  plane_id INTEGER, plane_no INTEGER, x INTEGER CHECK (x >= 0), y INTEGER CHECK (y >= 0),
  PRIMARY KEY (plane_id, plane_no, x, y),
  FOREIGN KEY (plane_id, plane_no) REFERENCES surfaces
) STRICT;

CREATE TABLE items (
  id TEXT PRIMARY KEY, entity_type INTEGER NOT NULL, entity_id INTEGER NOT NULL,
  name TEXT NOT NULL, category TEXT NOT NULL, series TEXT, owner TEXT, level INTEGER,
  half_w INTEGER NOT NULL CHECK (half_w BETWEEN 1 AND 64),
  half_d INTEGER NOT NULL CHECK (half_d BETWEEN 1 AND 64),
  w REAL GENERATED ALWAYS AS (half_w * 0.5) STORED,
  d REAL GENERATED ALWAYS AS (half_d * 0.5) STORED,
  wiki TEXT, wiki_match INTEGER, restriction TEXT NOT NULL,
  can_plan INTEGER GENERATED ALWAYS AS (restriction = '') STORED,
  variant_of INTEGER, plane_type INTEGER, place_id INTEGER, plane_id INTEGER REFERENCES planes,
  fine_x INTEGER, fine_z INTEGER, collide_check INTEGER, client_size INTEGER NOT NULL,
  water INTEGER NOT NULL, load_value INTEGER CHECK (load_value BETWEEN 0 AND 10000),
  UNIQUE (entity_type, entity_id),
  FOREIGN KEY (entity_type, variant_of) REFERENCES items (entity_type, entity_id)
) STRICT;
CREATE INDEX by_number ON items (entity_id);
CREATE INDEX by_name ON items (name);
CREATE INDEX by_dimensions ON items (w, d);
CREATE INDEX by_group ON items (category, can_plan);

CREATE VIEW orientations AS
  WITH turns(turn) AS (VALUES(0),(1),(2),(3))
  SELECT id, entity_type, entity_id, name, can_plan, load_value, turn,
    CASE WHEN turn%2 THEN d ELSE w END AS w,
    CASE WHEN turn%2 THEN w ELSE d END AS d,
    CASE WHEN turn%2 THEN half_d ELSE half_w END AS half_w,
    CASE WHEN turn%2 THEN half_w ELSE half_d END AS half_d
  FROM items CROSS JOIN turns;

-- Derived, filled rectangles for the planner. The south-west half-cell is
-- (0,0). No attachment slots or dynamic shapes are projected onto the ground.
CREATE VIEW ground_cells AS
  WITH RECURSIVE cells(id, entity_type, entity_id, turn, cols, rows, n) AS (
    SELECT id, entity_type, entity_id, turn, half_w, half_d, 0 FROM orientations WHERE can_plan
    UNION ALL
    SELECT id, entity_type, entity_id, turn, cols, rows, n + 1 FROM cells WHERE n + 1 < cols * rows
  )
  SELECT id, entity_type, entity_id, turn, n % cols AS col, n / cols AS row FROM cells;
