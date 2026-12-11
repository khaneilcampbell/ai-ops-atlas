-- Commerce payment ledger (Commercial Integration Hub step 3, Khaneil approved the plan 2026-12-11).
--
-- One row per Stripe payment, copied by the server from the restricted "Atlas · Sales feed" n8n workflow
-- (server/stripeSales.ts readSalesFeed). This is the Stripe-verified revenue record that missions, Andre's
-- outcome checks and the commercial dashboard read. shop_orders (n8n, delivery) and business_counts (0013,
-- daily counts) stay as they are.
--
-- No buyer details ever: no email, name, address or IP. Test-mode payments are stored with livemode false
-- and never counted as revenue. Paying customers are counted as distinct paid, not fully refunded orders:
-- a proxy, because no buyer identity is kept.
--
-- Rows are never deleted. An update may only raise refund_cents (refunds arrive later), fill a fee Stripe
-- had not settled, and refresh charge_status / verified_at. 0016 is organizational intelligence, 0017 the
-- decision/action/outcome work. Undo: 0018_commerce_payments.down.sql.

CREATE TABLE atlas.commerce_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('stripe')),
  -- The Stripe Checkout session (cs_live_/cs_test_): always present, so it is the key.
  order_ref text NOT NULL CHECK (order_ref ~ '^cs_(live|test)_[A-Za-z0-9]{1,200}$'),
  payment_ref text CHECK (payment_ref IS NULL OR char_length(payment_ref) BETWEEN 3 AND 200),
  product_ref text CHECK (product_ref IS NULL OR char_length(product_ref) BETWEEN 1 AND 200),
  -- The feed gives the payment's day (UTC), not the time.
  paid_on date NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  gross_cents integer NOT NULL CHECK (gross_cents >= 0),
  refund_cents integer NOT NULL DEFAULT 0 CHECK (refund_cents >= 0 AND refund_cents <= gross_cents),
  fee_cents integer CHECK (fee_cents IS NULL OR (fee_cents >= 0 AND fee_cents <= gross_cents)),
  charge_status text CHECK (charge_status IS NULL OR char_length(charge_status) BETWEEN 1 AND 40),
  livemode boolean NOT NULL,
  mission_code text CHECK (mission_code IS NULL OR char_length(mission_code) BETWEEN 3 AND 60),
  verified_by text NOT NULL CHECK (verified_by IN ('stripe-sales-feed')),
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, order_ref)
);
CREATE INDEX commerce_payments_paid ON atlas.commerce_payments (paid_on DESC);
COMMENT ON TABLE atlas.commerce_payments IS 'Stripe-verified payments, no buyer details. Customers = distinct paid, not fully refunded orders (a proxy).';

CREATE FUNCTION atlas.commerce_payments_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'atlas.commerce_payments rows are never deleted';
  END IF;
  IF NEW.provider IS DISTINCT FROM OLD.provider OR NEW.order_ref IS DISTINCT FROM OLD.order_ref
     OR (OLD.payment_ref IS NOT NULL AND NEW.payment_ref IS DISTINCT FROM OLD.payment_ref)
     OR (OLD.product_ref IS NOT NULL AND NEW.product_ref IS DISTINCT FROM OLD.product_ref)
     OR NEW.paid_on IS DISTINCT FROM OLD.paid_on OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.gross_cents IS DISTINCT FROM OLD.gross_cents OR NEW.livemode IS DISTINCT FROM OLD.livemode
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a verified payment''s identity and amount never change';
  END IF;
  IF NEW.refund_cents < OLD.refund_cents THEN
    RAISE EXCEPTION 'refunds only go up';
  END IF;
  IF OLD.fee_cents IS NOT NULL AND NEW.fee_cents IS DISTINCT FROM OLD.fee_cents THEN
    RAISE EXCEPTION 'a settled fee never changes';
  END IF;
  IF OLD.mission_code IS NOT NULL AND NEW.mission_code IS DISTINCT FROM OLD.mission_code THEN
    RAISE EXCEPTION 'a payment''s mission never changes once set';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commerce_payments_guard BEFORE UPDATE OR DELETE ON atlas.commerce_payments
  FOR EACH ROW EXECUTE FUNCTION atlas.commerce_payments_guard();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.commerce_payments TO atlas_app;
  END IF;
END $$;
