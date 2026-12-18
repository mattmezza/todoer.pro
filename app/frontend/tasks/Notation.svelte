<script>
  import Icon from '../Icon.svelte';
  import { spanLabel } from './structured-edit.js';

  let { id, parsed, input, literal = $bindable(), busy, overrides = {} } = $props();
  const icons = {
    planned: 'calendar',
    due: 'clock',
    priority: 'flag',
    duration: 'clock',
    space: 'spaces',
    list: 'list',
    section: 'list',
  };
  let toggle = $derived(literal ? 'Interpret notation' : 'Use literal text');
  let spans = $derived(parsed?.spans?.filter(({ kind }) => !overrides[kind]) || []);
  function select({ start, end }) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(start, end);
  }
</script>

<div class="notation" {id} aria-live="polite">
  {#if literal || parsed?.spans?.length || parsed?.warnings?.length}
    <div class="notation-values">
      {#if literal}
        <span>Plain text</span>
      {:else}
        {#each parsed.warnings as warning}
          <span class="notation-warning"><Icon name="info" size={15} />{warning}</span>
        {/each}
        {#each spans as span (span.start)}
          <button
            type="button"
            class="notation-token"
            data-kind={span.kind}
            data-priority={span.kind === 'priority' ? span.value : undefined}
            title={'Edit ' + span.text}
            disabled={busy}
            onclick={() => select(span)}
          >
            {#if icons[span.kind]}<Icon name={icons[span.kind]} size={14} />{/if}
            {spanLabel(span)}
          </button>
        {/each}
        {#if !spans.length && !parsed.warnings.length}<span>
            Using manual settings
          </span>{/if}
      {/if}
    </div>
    <button
      type="button"
      class="notation-toggle"
      title={toggle}
      aria-label={toggle}
      disabled={busy}
      onclick={() => {
        literal = !literal;
        input.focus({ preventScroll: true });
      }}
    >
      <Icon name={literal ? 'sparkles' : 'arrow-uturn-left'} size={15} />
      <span>{literal ? 'Use shortcuts' : 'Keep as text'}</span>
    </button>
  {/if}
</div>
