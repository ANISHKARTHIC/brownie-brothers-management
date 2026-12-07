-- Tray production tracking (1 tray = 9 pieces) + hand-over to customers with a per-customer price.
-- Run once in the Supabase SQL editor (after 00001 and 00002).

ALTER TABLE customers ADD COLUMN IF NOT EXISTS tray_price DECIMAL(10,2)
  CHECK (tray_price IS NULL OR tray_price >= 0);

CREATE TABLE IF NOT EXISTS tray_batches (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trays           INT  NOT NULL CHECK (trays > 0),
  pieces_per_tray INT  NOT NULL DEFAULT 9 CHECK (pieces_per_tray > 0),
  recipe_id       UUID REFERENCES stock_recipes(id) ON DELETE SET NULL,
  notes           TEXT,
  created_by      UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tray_allocations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  pieces          INT  NOT NULL CHECK (pieces > 0),
  pieces_per_tray INT  NOT NULL DEFAULT 9 CHECK (pieces_per_tray > 0),
  price_per_tray  DECIMAL(10,2) NOT NULL CHECK (price_per_tray >= 0),
  amount          DECIMAL(10,2) NOT NULL CHECK (amount >= 0),
  outstanding_id  UUID REFERENCES customer_outstanding(id) ON DELETE SET NULL,
  notes           TEXT,
  created_by      UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tray_alloc_customer ON tray_allocations(customer_id, created_at DESC);

ALTER TABLE tray_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE tray_allocations ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tray_batches' AND policyname='auth_only') THEN
    CREATE POLICY "auth_only" ON tray_batches FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tray_allocations' AND policyname='auth_only') THEN
    CREATE POLICY "auth_only" ON tray_allocations FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Pieces made minus pieces handed to customers
CREATE OR REPLACE FUNCTION tray_pieces_in_hand() RETURNS BIGINT
LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT SUM(trays * pieces_per_tray) FROM tray_batches), 0)
       - COALESCE((SELECT SUM(pieces) FROM tray_allocations), 0);
$$;

-- Log trays made; optionally deduct ingredients with an existing recipe (1 batch = 1 tray).
CREATE OR REPLACE FUNCTION log_tray_batch(p_trays INT, p_recipe UUID DEFAULT NULL, p_notes TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_id UUID;
BEGIN
  IF p_trays IS NULL OR p_trays <= 0 THEN RAISE EXCEPTION 'Trays must be at least 1'; END IF;
  IF p_recipe IS NOT NULL THEN PERFORM use_recipe(p_recipe, p_trays); END IF;
  INSERT INTO tray_batches(trays, recipe_id, notes, created_by)
  VALUES (p_trays, p_recipe, NULLIF(trim(p_notes), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Hand pieces to a customer at a tray price; optionally add the amount to what they owe.
CREATE OR REPLACE FUNCTION give_trays(
  p_customer UUID, p_pieces INT, p_price_per_tray DECIMAL,
  p_add_to_owed BOOLEAN DEFAULT TRUE, p_save_rate BOOLEAN DEFAULT FALSE, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  v_ppt CONSTANT INT := 9;
  v_amount DECIMAL(10,2);
  v_out UUID;
  v_id UUID;
  v_trays INT := p_pieces / v_ppt;
  v_extra INT := p_pieces % v_ppt;
  v_desc TEXT;
BEGIN
  IF p_pieces IS NULL OR p_pieces <= 0 THEN RAISE EXCEPTION 'Quantity must be at least 1 piece'; END IF;
  IF p_price_per_tray IS NULL OR p_price_per_tray < 0 THEN RAISE EXCEPTION 'Enter a valid price'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  IF tray_pieces_in_hand() < p_pieces THEN
    RAISE EXCEPTION 'Only % pieces in hand — log the trays made first', tray_pieces_in_hand();
  END IF;

  v_amount := round(p_pieces::DECIMAL / v_ppt * p_price_per_tray, 2);
  v_desc := 'Brownies: ' || CASE WHEN v_trays > 0 THEN v_trays || ' tray' || CASE WHEN v_trays > 1 THEN 's' ELSE '' END ELSE '' END
         || CASE WHEN v_trays > 0 AND v_extra > 0 THEN ' + ' ELSE '' END
         || CASE WHEN v_extra > 0 THEN v_extra || ' pcs' ELSE '' END
         || ' @ ₹' || trim(trailing '.' from trim(trailing '0' from round(p_price_per_tray, 2)::TEXT)) || '/tray';

  IF p_add_to_owed AND v_amount > 0 THEN
    INSERT INTO customer_outstanding(customer_id, amount, description, created_by)
    VALUES (p_customer, v_amount, v_desc, auth.uid()) RETURNING id INTO v_out;
  END IF;

  INSERT INTO tray_allocations(customer_id, pieces, pieces_per_tray, price_per_tray, amount, outstanding_id, notes, created_by)
  VALUES (p_customer, p_pieces, v_ppt, p_price_per_tray, v_amount, v_out, NULLIF(trim(p_notes), ''), auth.uid())
  RETURNING id INTO v_id;

  IF p_save_rate THEN UPDATE customers SET tray_price = p_price_per_tray WHERE id = p_customer; END IF;
  RETURN v_id;
END $$;

-- Undo a hand-over (also removes the owed entry, unless it was already settled).
CREATE OR REPLACE FUNCTION undo_tray_allocation(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_out UUID; v_settled BOOLEAN;
BEGIN
  SELECT outstanding_id INTO v_out FROM tray_allocations WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF v_out IS NOT NULL THEN
    SELECT is_settled INTO v_settled FROM customer_outstanding WHERE id = v_out;
    IF v_settled THEN RAISE EXCEPTION 'The owed amount was already settled — reverse that first'; END IF;
    DELETE FROM customer_outstanding WHERE id = v_out;
  END IF;
  DELETE FROM tray_allocations WHERE id = p_id;
END $$;

-- Delete a batch logged by mistake (ingredients are NOT restored — adjust stock if needed).
CREATE OR REPLACE FUNCTION delete_tray_batch(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_pieces INT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('tray_stock'));
  SELECT trays * pieces_per_tray INTO v_pieces FROM tray_batches WHERE id = p_id;
  IF v_pieces IS NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
  IF tray_pieces_in_hand() - v_pieces < 0 THEN
    RAISE EXCEPTION 'Those pieces were already given to customers — undo those first';
  END IF;
  DELETE FROM tray_batches WHERE id = p_id;
END $$;
