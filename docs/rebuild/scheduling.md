# Scheduling domain

`Store::set_schedule(actor, task_id, expected_task_revision, Schedule)` writes
metadata, bumps the common task revision, appends history and replaces reminder
intents in one transaction. Planning is a date without a time or zone. Due values
are either a date, or an explicit local datetime and IANA timezone. Priorities are
1–3. Reminders require an explicit timed value and email or push channel. User
input in a DST gap or overlap is rejected, so it cannot silently shift the time.
Dates use `YYYY-MM-DD`, local datetimes `YYYY-MM-DDTHH:MM:SS`.

## Recurrence

`start_series` supports unfinished root tasks and their bounded nested checklists. It binds the first
occurrence to the existing task. `Daily { interval_days }`, `Weekdays { days }`
(Monday=1), and `CompletionRelative { days }` retain the chosen local wall time.
Choose whether to set each occurrence's planned date, due date, or both.
`schedule_on` accepts `planned`, `due` (the default), or `both`. A planned
date is always date-only. Use a local date in `start_local` for a date-only
cadence or a local datetime for a timed cadence. Set `timezone` in either case.
Completion relative means calendar days in the selected timezone, not elapsed
24-hour periods. End dates are inclusive. Counts include emitted occurrences,
including explicit skips; calendar dates missed while a task remains outstanding
do not consume the count. Rules are bounded to a 100-year next-date search.

There is at most one outstanding occurrence per series, enforced by SQLite.
Completing or skipping it creates one successor. Calendar catchup selects the
latest eligible past date, otherwise the next future date. It does not create a
backlog. Generated recurrence dates skip nonexistent DST times; overlaps select
the earlier instant. The local time and timezone remain stored explicitly.

Pause prevents successors; completing the outstanding task while paused records
its completion. Resume emits one successor if none is outstanding. Stop is final
and leaves the outstanding task as an ordinary task to finish. History remains
attached to stable series IDs and ordinal occurrence IDs. Reopening a historical occurrence records its status as reopened while preserving
the successor. Completing it again never creates another successor, and does not
replay reminders unless its schedule is explicitly edited.

Choose **Repeat** in a task’s Schedule section, or **Repeat this task** under
**Task details** → **Planning**. Choose **Due** to set a deadline, **Planned**
to add each occurrence to your plan, or **Both** to plan each occurrence on
its due date. The task schedule and Planning tab show the
recurrence cadence, state and date mode. Past occurrences show the date mode
that applied to them.

On the Recurring screen, **Edit dates** changes which fields the cadence sets
for the outstanding task and its successors. Turning a field off clears its
generated value and preserves a date you had moved manually. Completed
occurrences keep their recorded schedules. The occurrences API reports the
cadence anchor in its existing `due_local` field for every scheduling mode.

A series starts on an unfinished root task and supports a live checklist of up
to 500 tasks, including arbitrary nesting within that bound. Completing a
recurring checklist requires explicit `complete_subtree=true`, even when its
children were individually completed already. The normal completion command
never silently completes a recurring checklist. Skip explicitly skips the entire
occurrence: live descendants become complete with `recurrence-skip` history,
then one successor is generated. Skips do not become ordinary completion events.

Each successor gets fresh task UUIDs and collision-checked short references,
new parent links, and preserved sibling order, titles, descriptions, tags and
section placement. All copied tasks start unfinished. Priority and schedules
are retained. Independent date-only planned and due values advance by the
occurrence's local calendar-day offset. Independent timed due dates and
reminders retain their elapsed offset from the previous cadence anchor,
converted back into each value's own IANA timezone. For a due-based series,
this offset uses the previous root due instant if it was timed. For a
date-only cadence, the anchor uses local noon. This keeps
reminders predictable across DST without inventing nonexistent local times.
Generated overlaps use the earlier instant. A child clock time can therefore
change when preserving its elapsed offset across a DST boundary.

Comments, attachments and edit history are not cloned. They remain on the old
occurrence's stable task IDs. New tasks get creation history linked through the
new occurrence root and stable series ID. References in descriptions retain
their original text and targets. Trashed descendants are not copied. Adding
children while a series is active changes its future checklist template; the
500-task bound is checked again before generation. Reparenting an active or
paused occurrence under another task is rejected; stop that series first. Normal
authorized cross-list subtree moves remain supported, and future occurrences
are created in the moved list with its current tag and section metadata.

Reopening a historical descendant also reopens its ancestors without generating
another occurrence or replaying old reminders. Explicit schedule edits can
reschedule historical tasks. Completing the historical checklist again never
advances the series a second time. Every copy, scheduling intent, occurrence link
and history event is part of the original SQLite transaction: an invalid or
oversized checklist rolls the operation back.

Core completion transitions must call `after_task_update` inside their existing
transaction, including cascades. Duplicate hook calls cannot advance a completed
occurrence twice. Direct SQL completion outside this hook is unsupported.

## Reminder outbox

Reminder intent uniqueness is `(task, schedule revision, channel, instant)`.
Schedule changes cancel pending and leased intents. Claims use an immediate
transaction, unique lease token, owner and a 60-second lease. A crashed worker's
lease can be reclaimed. Acknowledgements and retries require the current token
and unexpired lease. Attempts are counted at claim, including crashes, and stop
after five attempts; retry delays increase up to one hour.

Workers must call `reminder_eligible` immediately before transport delivery. This
checks the current schedule revision, incomplete/untrashed task, active list and
recipient's current access. Expired or stale intents are never newly claimed.
This module stores channel and recipient identity, not delivery destinations or
provider secrets. No email or push transport is implemented here. External sends
cannot be made exactly once by SQLite alone; transports need an idempotency key
(the reminder job ID), and delivery may repeat if the process crashes after the
provider accepts a message but before local acknowledgement.
