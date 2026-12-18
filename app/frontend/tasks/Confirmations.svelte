<script>
  import Dialog from '../Dialog.svelte';
  import { answerQuestion, questions } from './confirmation.svelte.js';
  let question = $derived(questions.queue[0]);
</script>

{#if question}
  {#key question}
    <Dialog
      title={question.title}
      variant="quick-dialog confirmation-dialog"
      data-confirmation-dialog
      aria-describedby="confirmation-message"
      onclose={() => answerQuestion(false)}
    >
      <p id="confirmation-message">{question.message}</p>
      <div class="confirmation-actions">
        <button type="button" onclick={() => answerQuestion(false)}>Cancel</button>
        <button type="button" class="primary" onclick={() => answerQuestion(true)}>
          {question.acceptLabel}
        </button>
      </div>
    </Dialog>
  {/key}
{/if}
