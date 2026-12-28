<script>
  import FormActions from '../FormActions.svelte';
  import { formKeys, autosize } from '../forms.js';
  import { untrack } from 'svelte';
  import Dialog from '../Dialog.svelte';
  import { api } from '../api.js';
  import { appState, refresh, toast } from '../state.svelte.js';
  import { priorityNames, taskPath } from '../tasks/task-actions.js';
  import { dayLabel } from './dates.js';

  let { date, initialTime, timezone, onclose } = $props();
  let title = $state('');
  let description = $state('');
  let time = $state(untrack(() => initialTime));
  let priority = $state(3);
  let busy = $state(false);
  let error = $state('');
  let captured = $state(null);
  let capturedPriority;
  const key = crypto.randomUUID();

  async function add(event) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    busy = true;
    error = '';
    try {
      if (!captured) {
        capturedPriority = priority;
        [captured] = await api(
          '/capture',
          'POST',
          {
            list_id: appState.session.inbox_id,
            tasks: [{ title: title.trim(), description: description.trim() }],
            metadata: { planned_date: date, priority },
          },
          { 'Idempotency-Key': key },
        );
        refresh();
      }
      if (time || priority !== capturedPriority) {
        await api(`${taskPath(captured.id)}/placement`, 'PUT', {
          revision: captured.revision,
          date,
          time: time || null,
          timezone,
          priority,
        });
        refresh();
      }
      toast('Task added.');
      onclose();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog
  title={`Add to ${dayLabel(date)}`}
  variant="capture-dialog"
  onclose={() => !busy && onclose()}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
  <form class="composer calendar-create" onsubmit={add} onkeydown={formKeys}>
    <div class="composer-body">
      <!-- svelte-ignore a11y_autofocus (Focus the title when the user opens the composer) -->
      <input
        class="composer-title"
        id="calendar-task-title"
        aria-label="Task title"
        bind:value={title}
        placeholder="Task name"
        autofocus
        required
        maxlength="500"
        autocorrect="on"
        spellcheck="true"
        disabled={!!captured || busy}
      />
      <textarea
        class="composer-description"
        aria-label="Description (optional)"
        placeholder="Description (optional)"
        use:autosize={description}
        rows="2"
        maxlength="100000"
        autocorrect="on"
        spellcheck="true"
        bind:value={description}
        disabled={!!captured || busy}></textarea>
      <div class="workbench-date-fields">
        <label class="field">
          Time (optional)<input type="time" bind:value={time} disabled={busy} />
        </label>
        <label class="field">
          Priority<select bind:value={priority} disabled={busy}>
            {#each priorityNames as name, rank (name)}<option value={rank}>
                P{rank} · {name}
              </option>{/each}
          </select>
        </label>
      </div>

      {#if error}
        <p role="alert">{captured ? 'Task saved. ' : ''}{error}</p>
      {/if}
    </div>
    <div class="composer-footer">
      <FormActions
        {busy}
        disabled={!title.trim()}
        oncancel={onclose}
        busyLabel={captured ? 'Saving…' : 'Adding…'}
        submitLabel={captured ? 'Save plan' : 'Add task'}
      />
    </div>
  </form>
</Dialog>
