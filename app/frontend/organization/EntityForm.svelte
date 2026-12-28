<script>
  import { onMount, untrack } from 'svelte';
  import { api } from '../api.js';
  import { refresh, refreshSession, navigate, toast } from '../state.svelte.js';
  import FormActions from '../FormActions.svelte';
  import Icon from '../Icon.svelte';
  import { formKeys } from '../forms.js';
  import { listColor } from './appearance.js';

  let { kind, item = null, defaultSpace = '', spaces = [], onclose } = $props();
  const initial = untrack(() => ({ item, defaultSpace, spaces }));
  const original = initial.item;
  const creatingList = $derived(kind === 'list' && !item);
  let title = $state(original?.title || '');
  let description = $state(original?.description || '');
  let workspace = $state(initial.defaultSpace || initial.spaces[0]?.id || '');
  let color = $state(listColor(original?.color));
  let emoji = $state(original?.emoji || '');
  let restricted = $state(false);
  let colorPicked = $state(false);
  let busy = $state(false);
  let error = $state('');
  let titleField;
  const id = $props.id();
  const palette = [
    ['Blue', '#4e89f7'],
    ['Teal', '#14b8a6'],
    ['Green', '#78b500'],
    ['Yellow', '#fbd919'],
    ['Red', '#ff1818'],
    ['Purple', '#8b67f7'],
    ['Pink', '#ec4899'],
    ['Gray', '#e2e8f0'],
  ];
  const suggestedEmoji = [
    ['📌', 'Pin'],
    ['💼', 'Briefcase'],
    ['🏠', 'Home'],
    ['🛒', 'Shopping cart'],
    ['📚', 'Books'],
    ['🎯', 'Target'],
  ];
  let canRestrict = $derived(
    spaces.some((space) => space.id === workspace && space.owner),
  );

  onMount(() => titleField.focus({ preventScroll: true }));

  $effect(() => {
    if (!creatingList || !workspace || colorPicked) return;
    const controller = new AbortController();
    api(
      '/workspaces/' + encodeURIComponent(workspace) + '/list-color-suggestion',
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted && !colorPicked) color = listColor(result.color);
      })
      .catch(() => {});
    return () => controller.abort();
  });

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    const input = { title: title.trim(), description };
    try {
      let destination = '';
      if (item) {
        const collection = kind === 'list' ? 'lists' : 'workspaces';
        await api('/' + collection + '/' + encodeURIComponent(item.id), 'PATCH', {
          revision: original.revision,
          ...input,
          ...(kind === 'list' ? { color, emoji } : {}),
        });
      } else if (kind === 'space') {
        const { space } = await api('/organization/spaces', 'POST', input);
        destination = '/space/' + space.reference;
      } else {
        const list = await api('/lists', 'POST', {
          ...input,
          workspace_id: workspace,
          color,
          emoji,
          restricted: canRestrict && restricted,
        });
        destination = '/lists/' + list.reference;
      }
      onclose();
      refresh();
      if (destination) navigate(destination);
      toast(
        item ? 'Changes saved.' : kind === 'list' ? 'List created.' : 'Space created.',
      );
      void refreshSession().catch(() => {});
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the current form handles its submit shortcut) -->
<form class="entry-form entity-form" onsubmit={save} onkeydown={formKeys}>
  <div class="entity-basics">
    <div class="field">
      <label for={id + '-title'}>{kind === 'list' ? 'List name' : 'Space name'}</label>
      <input
        id={id + '-title'}
        name="title"
        bind:this={titleField}
        value={title}
        oninput={(event) => {
          const cleaned = event.currentTarget.value.replace(
            kind === 'list' ? /^#+/ : /^@+/,
            '',
          );
          title = event.currentTarget.value = cleaned;
        }}
        placeholder={kind === 'list' ? 'e.g. Weekly planning' : 'e.g. Product team'}
        required
        maxlength="500"
        autocomplete="off"
        disabled={busy}
      />
    </div>
    {#if creatingList && spaces.length > 1}
      <div class="field">
        <label for={id + '-space'}>Space</label>
        <select
          id={id + '-space'}
          name="workspace_id"
          bind:value={workspace}
          required
          disabled={busy}
        >
          {#each spaces as space (space.id)}
            <option value={space.id}>{space.title}</option>
          {/each}
        </select>
      </div>
    {/if}
  </div>
  {#if creatingList}
    {#if spaces.length === 1}
      <p class="entity-destination">
        <Icon name="spaces" size={16} />
        <span>Space</span>
        <strong>{spaces[0].title}</strong>
      </p>
    {/if}
    <details class="entity-list-options">
      <summary>
        <span class="space-list-mark" style:--mark-color={color} aria-hidden="true">
          {emoji || '#'}
        </span>
        <span>
          <strong>Customize list</strong>
          <small>Description, appearance{canRestrict ? ', and access' : ''}</small>
        </span>
        <Icon name="chevron-down" size={18} />
      </summary>
      <div class="entity-options-fields">
        {@render optionalFields()}
      </div>
    </details>
  {:else}
    {@render optionalFields()}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <FormActions
    submitLabel={item ? 'Save' : kind === 'list' ? 'Create list' : 'Create space'}
    {busy}
    disabled={!title.trim() || (creatingList && !workspace)}
    oncancel={onclose}
  />
</form>

{#snippet optionalFields()}
  <div class="field">
    <label for={id + '-description'}>
      Description <span class="field-help">(optional)</span>
    </label>
    <textarea
      id={id + '-description'}
      name="description"
      bind:value={description}
      rows="2"
      maxlength="100000"
      disabled={busy}></textarea>
  </div>
  {#if kind === 'list'}
    <fieldset class="entity-appearance">
      <legend>Appearance</legend>
      {#if !creatingList}
        <div class="entity-appearance-preview">
          <span class="space-list-mark" style:--mark-color={color} aria-hidden="true">
            {emoji || '#'}
          </span>
          <span>{title.trim() || 'List preview'}</span>
        </div>
      {/if}
      <div class="field">
        <span id={id + '-palette'}>List color</span>
        <div class="entity-choices" role="group" aria-labelledby={id + '-palette'}>
          {#each palette as [name, swatch] (swatch)}
            <button
              type="button"
              class="entity-color-choice"
              style:--swatch={swatch}
              aria-label={name}
              title={name}
              aria-pressed={color.toLowerCase() === swatch}
              onclick={() => {
                colorPicked = true;
                color = swatch;
              }}
              disabled={busy}
            >
              {#if color.toLowerCase() === swatch}<Icon name="check" size={15} />{/if}
            </button>
          {/each}
          <label class="entity-custom-color" title="Custom color">
            <Icon name="plus" size={17} />
            <input
              aria-label="Color"
              type="color"
              bind:value={color}
              oninput={() => (colorPicked = true)}
              disabled={busy}
            />
          </label>
        </div>
      </div>
      <div class="field">
        <label for={id + '-emoji'}>
          Emoji <span class="field-help">(optional)</span>
        </label>
        <div class="entity-choices">
          {#each suggestedEmoji as [symbol, name] (symbol)}
            <button
              type="button"
              class="entity-emoji-choice"
              aria-label={name}
              title={name}
              aria-pressed={emoji === symbol}
              onclick={() => (emoji = emoji === symbol ? '' : symbol)}
              disabled={busy}
            >
              {symbol}
            </button>
          {/each}
          <input
            id={id + '-emoji'}
            class="entity-emoji-input"
            bind:value={emoji}
            placeholder="Other"
            maxlength="32"
            disabled={busy}
          />
        </div>
      </div>
    </fieldset>
    {#if creatingList && canRestrict}
      <label class="entity-restriction">
        <input type="checkbox" class="toggle" bind:checked={restricted} disabled={busy} />
        <span>
          Restrict this list <small class="field-help">
            Only space owners and people you share it with can access it.
          </small>
        </span>
      </label>
    {/if}
  {/if}
{/snippet}
