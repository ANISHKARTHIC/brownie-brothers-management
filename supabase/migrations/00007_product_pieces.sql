-- Per-product pieces: every recipe marked "sold in pieces" has its own pieces stock and its own price.
-- Customers can have their own price per product. Run after 00006.

ALTER TABLE stock_recipes ADD COLUMN IF NOT EXISTS track_pieces BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE stock_recipes ADD COLUMN IF NOT EXISTS pieces_per_batch INT NOT NULL DEFAULT 9 CHECK (pieces_per_batch > 0);
ALTER TABLE stock_recipes ADD COLUMN IF NOT EXISTS piece_price DECIMAL(10,2) CHECK (piece_price IS NULL OR piece_price >= 0);
UPDATE stock_recipes SET track_pieces = TRUE WHERE yield_label ~* '^\s*tray' AND NOT track_pieces;

-- Link pieces history to a product
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'tray_batches_recipe_id_fkey') THEN
    ALTER TABLE tray_batches ADD CONSTRAINT tray_batches_recipe_id_fkey FOREIGN KEY (recipe_id) REFERENCES stock_recipes(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE tray_allocations ADD COLUMN IF NOT EXISTS recipe_id UUID REFERENCES stock_recipes(id) ON DELETE SET NULL;
ALTER TABLE tray_allocations ADD COLUMN IF NOT EXISTS group_id UUID;
UPDATE tray_allocations SET group_id = id WHERE group_id IS NULL;
ALTER TABLE tray_allocations ALTER COLUMN group_id SET DEFAULT uuid_generate_v4();
ALTER TABLE tray_allocations ALTER COLUMN group_id SET NOT NULL;

-- Pieces recorded before this migration have no product: give them to the first "pieces" recipe.
UPDATE tray_batches SET recipe_id = (SELECT id FROM stock_recipes WHERE track_pieces ORDER BY created_at LIMIT 1) WHERE recipe_id IS NULL;
UPDATE tray_allocations SET recipe_id = (SELECT id FROM stock_recipes WHERE track_pieces ORDER BY created_at LIMIT 1) WHERE recipe_id IS NULL;

-- Customer-specific price per product (overrides the product's default price)
CREATE TABLE IF NOT EXISTS customer_piece_prices (
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  recipe_id   UUID NOT NULL REFERENCES stock_recipes(id) ON DELETE CASCADE,
  price       DECIMAL(10,2) NOT NULL CHECK (price >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (customer_id, recipe_id)
);
ALTER TABLE customer_piece_prices ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='customer_piece_prices' AND policyname='auth_only') THEN
    CREATE POLICY "auth_only" ON customer_piece_prices FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pieces_in_hand(p_recipe UUID) RETURNS BIGINT LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT SUM(pieces) FROM tray_batches WHERE recipe_id = p_recipe), 0)
       - COALESCE((SELECT SUM(pieces) FROM tray_allocations WHERE recipe_id = p_recipe), 0);
$$;

CREATE OR REPLACE FUNCTION piece_stock() RETURNS TABLE(recipe_id UUID, in_hand BIGINT) LANGUAGE sql STABLE AS $$
  SELECT r.id, pieces_in_hand(r.id) FROM stock_recipes r WHERE r.track_pieces;
$$;

DROP FUNCTION IF EXISTS add_pieces(INT, TEXT);
DROP FUNCTION IF EXISTS give_pieces(UUID, INT, DECIMAL, BOOLEAN, BOOLEAN, TEXT);

-- Manual add (+) / remove (−) for one product.
CREATE OR REPLACE FUNCTION add_pieces(p_recipe UUID, p_delta INT, p_notes TEXT DEFAULT NULL) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE v_id UUID; v_track BOOLEAN;
BEGIN
  IF p_delta IS NULL OR p_delta = 0 THEN RAISE EXCEPTION 'Enter a number of pieces'; END IF;
  SELECT track_pieces INTO v_track FROM stock_recipes WHERE id = p_recipe;
  IF v_track IS NOT TRUE THEN RAISE EXCEPTION 'This product is not tracked in pieces'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF p_delta < 0 AND pieces_in_hand(p_recipe) + p_delta < 0 THEN
    RAISE EXCEPTION 'Only % pieces available', pieces_in_hand(p_recipe);
  END IF;
  INSERT INTO tray_batches(trays, pieces_per_tray, pieces, recipe_id, notes, created_by)
  VALUES (0, 9, p_delta, p_recipe, COALESCE(NULLIF(trim(p_notes), ''), CASE WHEN p_delta > 0 THEN 'Added manually' ELSE 'Removed' END), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Make a recipe N times: deduct ingredients; pieces products also gain N × pieces_per_batch pieces.
CREATE OR REPLACE FUNCTION make_recipe(p_recipe UUID, p_batches INT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE v_name TEXT; v_track BOOLEAN; v_per INT;
BEGIN
  IF p_batches IS NULL OR p_batches <= 0 THEN RAISE EXCEPTION 'Enter at least 1'; END IF;
  SELECT name, track_pieces, pieces_per_batch INTO v_name, v_track, v_per FROM stock_recipes WHERE id = p_recipe;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  PERFORM use_recipe(p_recipe, p_batches);
  IF v_track THEN
    INSERT INTO tray_batches(trays, pieces_per_tray, pieces, recipe_id, notes, created_by)
    VALUES (p_batches, v_per, p_batches * v_per, p_recipe, 'Made ' || p_batches || ' × ' || v_name, auth.uid());
  END IF;
END $$;

CREATE OR REPLACE FUNCTION undo_recipe(p_recipe UUID, p_batches INT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE r RECORD; v_name TEXT; v_track BOOLEAN; v_per INT;
BEGIN
  IF p_batches IS NULL OR p_batches <= 0 THEN RAISE EXCEPTION 'Enter at least 1'; END IF;
  SELECT name, track_pieces, pieces_per_batch INTO v_name, v_track, v_per FROM stock_recipes WHERE id = p_recipe;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF v_track THEN
    IF pieces_in_hand(p_recipe) < p_batches * v_per THEN
      RAISE EXCEPTION 'Those pieces were already given to customers';
    END IF;
    INSERT INTO tray_batches(trays, pieces_per_tray, pieces, recipe_id, notes, created_by)
    VALUES (-p_batches, v_per, -p_batches * v_per, p_recipe, 'Undo: ' || v_name, auth.uid());
  END IF;
  FOR r IN SELECT inventory_item_id, quantity FROM stock_recipe_items WHERE recipe_id = p_recipe LOOP
    PERFORM adjust_stock(r.inventory_item_id, r.quantity * p_batches, 'IN', 'Undo: ' || v_name || ' × ' || p_batches, p_recipe);
  END LOOP;
END $$;

-- Hand pieces of one or more products to a customer.
-- p_items: [{"recipe_id": "...", "pieces": 18, "price": 30, "save": true}]
-- One owed entry is created for the whole hand-over (when p_add_to_owed). "save" remembers the price for that customer.
CREATE OR REPLACE FUNCTION give_pieces(
  p_customer UUID, p_items JSONB, p_add_to_owed BOOLEAN DEFAULT TRUE, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  it RECORD; v_group UUID := uuid_generate_v4(); v_out UUID; v_name TEXT; v_total DECIMAL(10,2) := 0;
  v_amt DECIMAL(10,2); v_parts TEXT[] := '{}'; v_count INT := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  FOR it IN SELECT * FROM jsonb_to_recordset(p_items) AS x(recipe_id UUID, pieces INT, price DECIMAL, save BOOLEAN) LOOP
    CONTINUE WHEN COALESCE(it.pieces, 0) = 0;
    IF it.pieces < 0 THEN RAISE EXCEPTION 'Pieces cannot be negative'; END IF;
    IF it.price IS NULL OR it.price < 0 THEN RAISE EXCEPTION 'Enter a price for every product'; END IF;
    SELECT name INTO v_name FROM stock_recipes WHERE id = it.recipe_id AND track_pieces;
    IF v_name IS NULL THEN RAISE EXCEPTION 'Unknown product'; END IF;
    IF pieces_in_hand(it.recipe_id) < it.pieces THEN
      RAISE EXCEPTION 'Only % pcs of % available', pieces_in_hand(it.recipe_id), v_name;
    END IF;
    v_amt := round(it.pieces * it.price, 2);
    v_total := v_total + v_amt;
    v_count := v_count + 1;
    v_parts := v_parts || (v_name || ': ' || it.pieces || ' pcs @ ₹' || trim(trailing '.' from trim(trailing '0' from round(it.price, 2)::TEXT)));
    INSERT INTO tray_allocations(group_id, customer_id, recipe_id, pieces, pieces_per_tray, price_per_tray, price_per_piece, amount, notes, created_by)
    VALUES (v_group, p_customer, it.recipe_id, it.pieces, 9, round(it.price * 9, 2), it.price, v_amt, NULLIF(trim(p_notes), ''), auth.uid());
    IF it.save THEN
      INSERT INTO customer_piece_prices(customer_id, recipe_id, price) VALUES (p_customer, it.recipe_id, it.price)
      ON CONFLICT (customer_id, recipe_id) DO UPDATE SET price = EXCLUDED.price, updated_at = NOW();
    END IF;
  END LOOP;
  IF v_count = 0 THEN RAISE EXCEPTION 'Choose at least 1 piece'; END IF;

  IF p_add_to_owed AND v_total > 0 THEN
    INSERT INTO customer_outstanding(customer_id, amount, description, created_by)
    VALUES (p_customer, v_total, array_to_string(v_parts, ', ') || COALESCE(' — ' || NULLIF(trim(p_notes), ''), ''), auth.uid())
    RETURNING id INTO v_out;
    UPDATE tray_allocations SET outstanding_id = v_out WHERE group_id = v_group;
  END IF;
  RETURN v_group;
END $$;

-- Undo a whole hand-over (all products in it) and its owed entry, unless already settled.
CREATE OR REPLACE FUNCTION undo_tray_allocation(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_group UUID; v_out UUID; v_settled BOOLEAN;
BEGIN
  SELECT group_id, outstanding_id INTO v_group, v_out FROM tray_allocations WHERE id = p_id OR group_id = p_id LIMIT 1;
  IF v_group IS NULL THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF v_out IS NOT NULL THEN
    SELECT is_settled INTO v_settled FROM customer_outstanding WHERE id = v_out;
    IF v_settled THEN RAISE EXCEPTION 'The owed amount was already settled — reverse that first'; END IF;
    DELETE FROM customer_outstanding WHERE id = v_out;
  END IF;
  DELETE FROM tray_allocations WHERE group_id = v_group;
END $$;

CREATE OR REPLACE FUNCTION delete_tray_batch(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_pieces INT; v_recipe UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  SELECT pieces, recipe_id INTO v_pieces, v_recipe FROM tray_batches WHERE id = p_id;
  IF v_pieces IS NULL THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF v_recipe IS NOT NULL AND pieces_in_hand(v_recipe) - v_pieces < 0 THEN
    RAISE EXCEPTION 'Those pieces were already given to customers — undo those first';
  END IF;
  DELETE FROM tray_batches WHERE id = p_id;
END $$;
