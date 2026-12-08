-- Life Strategy Center, Phase 4: the decision journal (docs/life-strategy/plan.md).
--
-- atlas.decisions (0001) records what Khaneil decided and why. A strategic decision also keeps the
-- options he weighed (each with its cost, risk and evidence), the recommendation he was given
-- (labelled as a recommendation, never as a fact), what he expects to happen, a date to look back,
-- and later what actually happened and what he learned. Existing decisions keep working: every new
-- column is optional. 0008 and 0009 are taken by the run provenance and knowledge sharing work.
-- Undo: 0010_decision_journal.down.sql.

ALTER TABLE atlas.decisions
  -- [{label, cost_usd?, risk?, evidence?}], two to six options.
  ADD COLUMN options jsonb CHECK (options IS NULL OR (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 6)),
  ADD COLUMN chosen_option text CHECK (char_length(chosen_option) <= 200),
  ADD COLUMN recommendation text CHECK (char_length(recommendation) <= 2000),
  ADD COLUMN expected_outcome text CHECK (char_length(expected_outcome) <= 2000),
  ADD COLUMN review_on date,
  ADD COLUMN outcome text CHECK (char_length(outcome) <= 4000),
  ADD COLUMN lessons text CHECK (char_length(lessons) <= 4000),
  ADD COLUMN outcome_recorded_at timestamptz,
  ADD CONSTRAINT decisions_outcome_dated CHECK ((outcome IS NULL) = (outcome_recorded_at IS NULL));

CREATE INDEX decisions_review ON atlas.decisions (review_on) WHERE review_on IS NOT NULL AND outcome IS NULL;
