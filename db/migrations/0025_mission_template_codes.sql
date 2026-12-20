-- ATLAS-CONT-001 (2026-12-20): mission template codes with more than one word.
--
-- 0005 allowed only codes like ATLAS-001 ('^[A-Z]+-[0-9]{3}$'). PRODUCT-INTEL-001 and OPS-CREW-001
-- (ATLAS-INTEL-001, PR #775) are two words, so the database refused to file either mission:
-- "violates check constraint missions_template_check" (found by the programs e2e test against every
-- migration; checked on production 2026-12-20, same constraint). This widens the pattern to
-- WORD(-WORD)*-NNN. Every existing value still matches; nothing else changes.

ALTER TABLE atlas.missions DROP CONSTRAINT missions_template_check;
ALTER TABLE atlas.missions
  ADD CONSTRAINT missions_template_check CHECK (template ~ '^[A-Z]+(-[A-Z]+)*-[0-9]{3}$');
