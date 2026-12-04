-- Khaneil's seven departments (2026-12-04): Personal & Career and Financial Intelligence join the
-- six mission departments. Widens one CHECK; no data changes, no new table. Existing tasks keep
-- their department. See docs/organizational-intelligence/plan.md (step 3).
ALTER TABLE atlas.mission_tasks DROP CONSTRAINT IF EXISTS mission_tasks_department_check;
ALTER TABLE atlas.mission_tasks ADD CONSTRAINT mission_tasks_department_check CHECK (department IN (
  'agent_operations', 'command_center', 'business_operations', 'ai_engineering', 'product_growth',
  'security_infrastructure', 'personal_career', 'financial_intelligence'));
