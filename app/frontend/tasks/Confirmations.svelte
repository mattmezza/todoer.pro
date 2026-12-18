<script>
  import { answerQuestion, questions } from './confirmation.svelte.js';

  let dialog = $state();
  let question = $derived(questions.queue[0]);
  $effect(() => {
    if (dialog && question && !dialog.open) dialog.showModal();
  });

  function answer(accepted) {
    dialog.close();
    answerQuestion(accepted);
  }
</script>

{#if question}
  <dialog
    bind:this={dialog}
    class="quick-dialog confirmation-dialog"
    data-confirmation-dialog
    aria-labelledby="confirmation-heading"
    oncancel={(event) => {
      event.preventDefault();
      answer(false);
    }}
  >
    <h2 id="confirmation-heading">{question.title}</h2>
    <p id="confirmation-message">{question.message}</p>
    <div class="confirmation-actions">
      <button type="button" onclick={() => answer(false)}>Cancel</button>
      <button type="button" class="primary" onclick={() => answer(true)}>
        {question.acceptLabel}
      </button>
    </div>
  </dialog>
{/if}
