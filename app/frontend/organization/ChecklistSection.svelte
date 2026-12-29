<script>
  import { tick } from 'svelte';
  import Icon from '../Icon.svelte';
  import ChecklistChoice from './ChecklistChoice.svelte';

  let { sections, section = $bindable(), busy } = $props();
  let titleField;

  async function create() {
    section = { title: '' };
    await tick();
    titleField?.focus();
  }
</script>

<ChecklistChoice
  label="Destination section"
  value={section ? (section.id ? section.title : 'New section') : 'No section'}
  disabled={busy}
>
  <button type="button" aria-pressed={!section} onclick={() => (section = null)}>
    No section
    {#if !section}<Icon name="check" size={16} class="ml-auto" />{/if}
  </button>
  <button type="button" onclick={create}>
    <Icon name="plus" size={16} /> New section…
  </button>
  {#each sections as option (option.id)}
    <button
      type="button"
      aria-pressed={section?.id === option.id}
      onclick={() => (section = option)}
    >
      {option.title}
      {#if section?.id === option.id}<Icon name="check" size={16} class="ml-auto" />{/if}
    </button>
  {/each}
</ChecklistChoice>
{#if section && !section.id}
  <label class="field">
    New section name
    <input bind:this={titleField} bind:value={section.title} required disabled={busy} />
  </label>
{/if}
