-- Undo 0023: drop the cloud runtime hand-off. Mission tasks and their history are untouched.
DROP TABLE IF EXISTS atlas.runtime_workers;
DROP TABLE IF EXISTS atlas.runtime_jobs;
