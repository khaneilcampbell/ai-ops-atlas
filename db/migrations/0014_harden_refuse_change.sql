-- Production audit (Dec 7), Supabase security advisor 0011: atlas.refuse_change() ran with the
-- caller's search_path. It only raises an error, but a function with a mutable search_path can be
-- steered to a look-alike object, so pin it to an empty path. No data or behaviour changes: the six
-- append-only triggers keep refusing UPDATE and DELETE exactly as before.
-- 0011 to 0013 are taken by Social Intelligence, outcome evaluations and business counts (#653).
-- Undo: 0014_harden_refuse_change.down.sql.

ALTER FUNCTION atlas.refuse_change() SET search_path = '';
