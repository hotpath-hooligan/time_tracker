-- Routines, and the day plans that recorded where one was applied, were removed from the app,
-- and the server no longer accepts them.
DELETE FROM records WHERE kind IN ('routine', 'routineTask', 'dayPlan');
