<script>
  import Icon from '../Icon.svelte';
  import { soundGallery } from '../tasks/completion-effects.js';
  import {
    playCompletion,
    setSoundEnabled,
    soundEnabled,
  } from '../tasks/completion-sound.js';

  let { prefs, busy, onsave } = $props();
  let complete = $state(true);
  let enabled = $state(soundEnabled());
  const field = $derived(complete ? 'completion_sound' : 'reopening_sound');
  let selected = $state();
  $effect(() => {
    selected = prefs[field];
  });
</script>

<section class="settings-preference-card">
  <h2>Task sounds</h2>
  <label class="play-preference-toggle">
    <input
      type="checkbox"
      class="toggle"
      bind:checked={enabled}
      onchange={() => setSoundEnabled(enabled)}
    />
    Play a sound when completing or reopening tasks on this device
  </label>
  <div class="sound-directions" role="group" aria-label="Task sound direction">
    <button type="button" aria-pressed={complete} onclick={() => (complete = true)}>
      Done
    </button>
    <button type="button" aria-pressed={!complete} onclick={() => (complete = false)}>
      Reopened
    </button>
  </div>
  <fieldset class="sound-gallery">
    <legend class="sr-only">{complete ? 'Done sound' : 'Reopened sound'}</legend>
    {#each soundGallery as { id, label, description } (id)}
      <div class="sound-option">
        <label>
          <input
            type="radio"
            name={field}
            value={id}
            bind:group={selected}
            disabled={busy}
            onchange={async () => {
              await onsave(field, id);
              selected = prefs[field];
            }}
          />
          <span>{label}<small>{description}</small></span>
        </label>
        <button
          type="button"
          class="sound-preview"
          aria-label={`Preview ${label} for ${complete ? 'done' : 'reopened'} tasks`}
          onclick={() => playCompletion(complete, id)}
        >
          <Icon name="play" size={16} /><span>Preview</span>
        </button>
      </div>
    {/each}
  </fieldset>
</section>
