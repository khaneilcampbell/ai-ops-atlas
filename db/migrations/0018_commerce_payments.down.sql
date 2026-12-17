-- Undoes 0018_commerce_payments.sql. Stored payment rows are removed (Stripe still has every payment); nothing else changes.
DROP TABLE IF EXISTS atlas.commerce_payments;
DROP FUNCTION IF EXISTS atlas.commerce_payments_guard();
