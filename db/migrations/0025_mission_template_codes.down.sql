-- Undo 0025: back to one-word template codes. Refused while a two-word template mission exists
-- (cancel or re-file it first), so no row is left breaking the constraint.
ALTER TABLE atlas.missions DROP CONSTRAINT missions_template_check;
ALTER TABLE atlas.missions
  ADD CONSTRAINT missions_template_check CHECK (template ~ '^[A-Z]+-[0-9]{3}$');
