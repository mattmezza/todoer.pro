export const questions = $state({ queue: [] });

export function confirmAction(
  message,
  { title = 'Confirm action', acceptLabel = 'Confirm', onAccept } = {},
) {
  return new Promise((resolve) => {
    questions.queue.push({ message, title, acceptLabel, onAccept, resolve });
  });
}

export function answerQuestion(accepted) {
  const question = questions.queue.shift();
  if (accepted) question?.onAccept?.();
  question?.resolve(accepted);
}
