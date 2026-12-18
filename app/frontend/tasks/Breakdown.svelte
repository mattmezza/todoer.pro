<script>
  import { formKeys } from '../forms.js';
  import FormActions from '../FormActions.svelte';
  import { api } from '../api.js';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import { refresh } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';

  let { taskId, onclose } = $props();
  let suggestions = $state([]);
  let review = $state(null);
  let reviewed = $state(null);
  let busy = $state(false);
  let error = $state('');
  let key = $state(null);

  async function generate() {
    if (busy) return;
    busy = true;
    error = '';
    const input = {
      idempotency_key: crypto.randomUUID(),
      brief: 'Task breakdown',
      target: { kind: 'existing_task', task_id: taskId },
    };
    try {
      let response = await api('/assist/drafts', 'POST', input);
      if (response.status === 'quote') {
        const { quote } = response;
        const maxPrice =
          quote.funding === 'byok'
            ? quote.provider_estimated_max_micro_usd == null
              ? 'Your OpenRouter key will be charged at the model’s rates.'
              : `Estimated OpenRouter maximum charge USD ${(quote.provider_estimated_max_micro_usd / 1000000).toFixed(6)}.`
            : `Maximum Todoer charge EUR ${(quote.max_micro / 1000000).toFixed(6)}.`;
        if (
          !(await confirmAction(
            `Send this task to OpenRouter using ${quote.model_id}? ${maxPrice}`,
            { title: 'Confirm AI request', acceptLabel: 'Run AI' },
          ))
        )
          return;
        response = await api('/assist/drafts', 'POST', input, {
          'X-Todoer-AI-Quote': quote.id,
        });
      }
      if (response.status !== 'draft')
        throw Error(
          'AI assistance is unavailable. You can still add sub-tasks manually.',
        );
      review = response.preview;
      suggestions = review.payload.tasks.map(({ title, description }) => ({
        id: crypto.randomUUID(),
        title,
        description,
        included: true,
      }));
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }

  async function apply(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (!reviewed) {
        const tasks = suggestions
          .filter(({ included }) => included)
          .map(({ title, description }) => ({
            title: title.trim(),
            description,
            parent_index: null,
          }));
        if (!tasks.length || tasks.some(({ title }) => !title))
          throw Error('Select at least one sub-task and give each a title.');
        reviewed = await api(
          `/assist/drafts/${encodeURIComponent(review.id)}/review`,
          'POST',
          {
            revision: review.revision,
            payload: { target: review.payload.target, tasks },
          },
        );
        key = crypto.randomUUID();
      }
      await api('/assist/apply', 'POST', {
        preview_id: reviewed.id,
        revision: reviewed.revision,
        expected_hash: reviewed.expected_hash,
        idempotency_key: key,
      });
      refresh();
      onclose();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog
  title="Break down task"
  variant="breakdown-dialog"
  customHeader
  onclose={() => {
    if (!busy) onclose();
  }}
>
  <div class="section-heading">
    <h2><Icon name="sparkles" /> Break down task</h2>
    <button type="button" aria-label="Close breakdown" onclick={onclose} disabled={busy}>
      <Icon name="close" />
    </button>
  </div>
  {#if !suggestions.length}
    <p class="muted">
      Generate suggestions using the saved task and your AI instructions. Review
      suggestions before adding them.
    </p>
    <button type="button" class="primary" onclick={generate} disabled={busy}>
      {busy ? 'Generating…' : 'Generate suggestions'}
    </button>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
    <form onkeydown={formKeys} class="entry-form" onsubmit={apply}>
      {#each suggestions as item, index (item.id)}
        <fieldset class="breakdown-row" disabled={!!reviewed || busy}>
          <legend>Suggestion {index + 1}</legend>
          <label>
            <input type="checkbox" bind:checked={item.included} /> Include sub-task
          </label>
          <label>Title<input bind:value={item.title} maxlength="500" /></label>
          <label>
            Description<textarea bind:value={item.description} maxlength="2000" rows="2"
            ></textarea>
          </label>
        </fieldset>
      {/each}
      <FormActions
        {busy}
        oncancel={onclose}
        submitLabel="Add selected sub-tasks"
        busyLabel="Adding…"
      />
    </form>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</Dialog>
