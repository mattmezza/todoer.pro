ALTER TABLE recurrence_occurrences
  ADD COLUMN schedule_on TEXT NOT NULL DEFAULT 'due'
  CHECK(schedule_on IN ('due', 'planned', 'both'));
