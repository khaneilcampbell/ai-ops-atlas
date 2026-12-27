-- Undo 0026: drop the heartbeat history. Each worker's latest heartbeat (atlas.runtime_workers) stays.
DROP TABLE IF EXISTS atlas.runtime_heartbeats;
