-- Pieces become the unit of truth (1 tray = 9 pieces). Run after 00005.
-- * Making a tray from a recipe automatically adds 9 pieces.
-- * Customers get a saved price PER PIECE; handing over pieces can add the amount to what they owe.

ALTER TABLE tray_batches ADD COLUMN IF NOT EXISTS pieces INT;
UPDATE tray_batches SET pieces = trays * pieces_per_tray WHERE pieces IS NULL;
ALTER TABLE tray_batches ALTER COLUMN pieces SET NOT NULL;
ALTER TABLE tray_batches ALTER COLUMN trays DROP NOT NULL;
ALTER TABLE tray_batches ALTER COLUMN trays SET DEFAULT 0;
ALTER TABLE tray_batches DROP CONSTRAINT IF EXISTS tray_batches_trays_check;
ALTER TABLE tray_batches DROP CONSTRAINT IF EXISTS tray_batches_pieces_nonzero;
ALTER TABLE tray_batches ADD CONSTRAINT tray_batches_pieces_nonzero CHECK (pieces <> 0); -- negative = removal/correction

ALTER TABLE customers ADD COLUMN IF NOT EXISTS piece_price DECIMAL(10,2) CHECK (piece_price IS NULL OR piece_price >= 0);
UPDATE customers SET piece_price = round(tray_price / 9, 2) WHERE piece_price IS NULL AND tray_price IS NOT NULL;

ALTER TABLE tray_allocations ADD COLUMN IF NOT EXISTS price_per_piece DECIMAL(10,2) CHECK (price_per_piece >= 0);
UPDATE tray_allocations SET price_per_piece = round(price_per_tray / pieces_per_tray, 2) WHERE price_per_piece IS NULL;
ALTER TABLE tray_allocations ALTER COLUMN price_per_piece SET NOT NULL;
ALTER TABLE tray_allocations ALTER COLUMN price_per_tray DROP NOT NULL;

DROP FUNCTION IF EXISTS log_tray_batch(INT, UUID, TEXT);
DROP FUNCTION IF EXISTS give_trays(UUID, INT, DECIMAL, BOOLEAN, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION tray_pieces_in_hand() RETURNS BIGINT
LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT SUM(pieces) FROM tray_batches), 0)
       - COALESCE((SELECT SUM(pieces) FROM tray_allocations), 0);
$$;

-- Manual add (+) or remove (−) of pieces: baked by hand, dropped, eaten, counted again…
CREATE OR REPLACE FUNCTION add_pieces(p_delta INT, p_notes TEXT DEFAULT NULL) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE v_id UUID;
BEGIN
  IF p_delta IS NULL OR p_delta = 0 THEN RAISE EXCEPTION 'Enter a number of pieces'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF p_delta < 0 AND tray_pieces_in_hand() + p_delta < 0 THEN
    RAISE EXCEPTION 'Only % pieces available', tray_pieces_in_hand();
  END IF;
  INSERT INTO tray_batches(trays, pieces_per_tray, pieces, notes, created_by)
  VALUES (0, 9, p_delta, COALESCE(NULLIF(trim(p_notes), ''), CASE WHEN p_delta > 0 THEN 'Added manually' ELSE 'Removed' END), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Use a recipe N times (deducts ingredients). Tray recipes also add 9 pieces per tray.
CREATE OR REPLACE FUNCTION make_recipe(p_recipe UUID, p_batches INT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE v_name TEXT; v_yield TEXT;
BEGIN
  IF p_batches IS NULL OR p_batches <= 0 THEN RAISE EXCEPTION 'Enter at least 1'; END IF;
  SELECT name, yield_label INTO v_name, v_yield FROM stock_recipes WHERE id = p_recipe;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  PERFORM use_recipe(p_recipe, p_batches);
  IF v_yield ~* '^\s*tray' THEN
    INSERT INTO tray_batches(trays, pieces_per_tray, pieces, recipe_id, notes, created_by)
    VALUES (p_batches, 9, p_batches * 9, p_recipe, v_name, auth.uid());
  END IF;
END $$;

-- Reverse make_recipe: ingredients go back, pieces come out (blocked if already given away).
CREATE OR REPLACE FUNCTION undo_recipe(p_recipe UUID, p_batches INT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE r RECORD; v_name TEXT; v_yield TEXT;
BEGIN
  IF p_batches IS NULL OR p_batches <= 0 THEN RAISE EXCEPTION 'Enter at least 1'; END IF;
  SELECT name, yield_label INTO v_name, v_yield FROM stock_recipes WHERE id = p_recipe;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF v_yield ~* '^\s*tray' THEN
    IF tray_pieces_in_hand() < p_batches * 9 THEN
      RAISE EXCEPTION 'Those pieces were already given to customers';
    END IF;
    INSERT INTO tray_batches(trays, pieces_per_tray, pieces, recipe_id, notes, created_by)
    VALUES (-p_batches, 9, -p_batches * 9, p_recipe, 'Undo: ' || v_name, auth.uid());
  END IF;
  FOR r IN SELECT inventory_item_id, quantity FROM stock_recipe_items WHERE recipe_id = p_recipe LOOP
    PERFORM adjust_stock(r.inventory_item_id, r.quantity * p_batches, 'IN', 'Undo: ' || v_name || ' × ' || p_batches, p_recipe);
  END LOOP;
END $$;

-- Give pieces to a customer at a per-piece price; optionally add the amount to what they owe.
CREATE OR REPLACE FUNCTION give_pieces(
  p_customer UUID, p_pieces INT, p_price DECIMAL,
  p_add_to_owed BOOLEAN DEFAULT TRUE, p_save_price BOOLEAN DEFAULT FALSE, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  v_amount DECIMAL(10,2); v_out UUID; v_id UUID; v_desc TEXT;
  v_trays INT := p_pieces / 9; v_extra INT := p_pieces % 9;
BEGIN
  IF p_pieces IS NULL OR p_pieces <= 0 THEN RAISE EXCEPTION 'Enter how many pieces'; END IF;
  IF p_price IS NULL OR p_price < 0 THEN RAISE EXCEPTION 'Enter a valid price'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF tray_pieces_in_hand() < p_pieces THEN
    RAISE EXCEPTION 'Only % pieces available', tray_pieces_in_hand();
  END IF;

  v_amount := round(p_pieces * p_price, 2);
  v_desc := 'Brownies: ' || p_pieces || ' pcs'
         || CASE WHEN v_trays > 0 THEN ' (' || v_trays || ' tray' || CASE WHEN v_trays > 1 THEN 's' ELSE '' END
                 || CASE WHEN v_extra > 0 THEN ' + ' || v_extra || ' pcs' ELSE '' END || ')' ELSE '' END
         || ' @ ₹' || trim(trailing '.' from trim(trailing '0' from round(p_price, 2)::TEXT)) || '/pc';

  IF p_add_to_owed AND v_amount > 0 THEN
    INSERT INTO customer_outstanding(customer_id, amount, description, created_by)
    VALUES (p_customer, v_amount, v_desc, auth.uid()) RETURNING id INTO v_out;
  END IF;

  INSERT INTO tray_allocations(customer_id, pieces, pieces_per_tray, price_per_tray, price_per_piece, amount, outstanding_id, notes, created_by)
  VALUES (p_customer, p_pieces, 9, round(p_price * 9, 2), p_price, v_amount, v_out, NULLIF(trim(p_notes), ''), auth.uid())
  RETURNING id INTO v_id;

  IF p_save_price THEN UPDATE customers SET piece_price = p_price WHERE id = p_customer; END IF;
  RETURN v_id;
END $$;

-- Delete a manual/recipe entry. Additions can't be removed if those pieces are already given away.
CREATE OR REPLACE FUNCTION delete_tray_batch(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_pieces INT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  SELECT pieces INTO v_pieces FROM tray_batches WHERE id = p_id;
  IF v_pieces IS NULL THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF tray_pieces_in_hand() - v_pieces < 0 THEN
    RAISE EXCEPTION 'Those pieces were already given to customers — undo those first';
  END IF;
  DELETE FROM tray_batches WHERE id = p_id;
END $$;
