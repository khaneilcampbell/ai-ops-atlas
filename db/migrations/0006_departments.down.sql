-- Undo 0006_departments.sql. Fails (and changes nothing) while any task is in Personal & Career or
-- Financial Intelligence: cancel or delete those missions first.
ALTER TABLE atlas.mission_tasks DROP CONSTRAINT IF EXISTS mission_tasks_department_check;
ALTER TABLE atlas.mission_tasks ADD CONSTRAINT mission_tasks_department_check CHECK (department IN (
  'agent_operations', 'command_center', 'business_operations', 'ai_engineering', 'product_growth',
  'security_infrastructure'));
