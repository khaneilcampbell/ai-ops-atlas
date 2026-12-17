-- Business data counts (Khaneil, 2026-12-07: "Applications, products, orders and inquiries live in n8n tables
-- that Atlas can't see. Mirror their counts into the Atlas database.")
--
-- One row per n8n table per counting run: the row total, a count per status, and a few fixed figures
-- (submitted, published, paid, revenue, received). Counts only: no names, emails, messages or links ever
-- cross. Written by the daily n8n count (catalog business-counts) with the "business-counts" key.
-- Append-only: the latest row per table wins and history stays for trends. A retry of the same run writes
-- nothing (idempotency key = table + run).
-- 0008/0009 are claimed by run provenance and knowledge sharing, 0011 by social intelligence.
-- Undo: 0013_business_counts.down.sql.

CREATE TABLE atlas.business_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('career_applications', 'commerce_products', 'shop_orders', 'flow_inquiries')),
  total integer NOT NULL CHECK (total >= 0),
  by_status jsonb NOT NULL CHECK (jsonb_typeof(by_status) = 'object' AND pg_column_size(by_status) <= 2048),
  figures jsonb NOT NULL CHECK (jsonb_typeof(figures) = 'object' AND pg_column_size(figures) <= 1024),
  counted_at timestamptz NOT NULL,
  run_ref text NOT NULL CHECK (char_length(run_ref) BETWEEN 1 AND 200),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 260),
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_counts_latest ON atlas.business_counts (source, counted_at DESC, created_at DESC);

CREATE FUNCTION atlas.business_counts_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'atlas.business_counts is append-only';
END $$;
CREATE TRIGGER business_counts_append_only BEFORE UPDATE OR DELETE ON atlas.business_counts
  FOR EACH ROW EXECUTE FUNCTION atlas.business_counts_append_only();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.business_counts TO atlas_app;
  END IF;
END $$;
