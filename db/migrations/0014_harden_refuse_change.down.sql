-- Undo 0014: let atlas.refuse_change() use the caller's search_path again.
ALTER FUNCTION atlas.refuse_change() RESET search_path;
