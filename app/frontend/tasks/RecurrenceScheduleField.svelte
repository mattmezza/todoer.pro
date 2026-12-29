<script>
  let { value = $bindable(), disabled = false } = $props();
  const choices = [
    { id: 'due', label: 'Due', hint: 'Use each repeat date as a deadline.' },
    {
      id: 'planned',
      label: 'Planned',
      hint: 'Add each repeat to your plan for that day.',
    },
    { id: 'both', label: 'Both', hint: 'Plan each occurrence for the day it’s due.' },
  ];
</script>

<fieldset class="repeat-dates" {disabled}>
  <legend>On each repeat</legend>
  <div>
    {#each choices as choice (choice.id)}
      <label>
        <input type="radio" name="schedule-on" value={choice.id} bind:group={value} />
        {choice.label}
      </label>
    {/each}
  </div>
  <p class="field-help" aria-live="polite">
    {choices.find((choice) => choice.id === value)?.hint}
  </p>
</fieldset>
