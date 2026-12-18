ALTER TABLE push_preferences ADD COLUMN show_task_details INTEGER NOT NULL DEFAULT 0 CHECK(show_task_details IN (0,1));
