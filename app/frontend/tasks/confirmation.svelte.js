export const questions = $state({ queue: [] });

export function confirmAction(
  message,
  { title = 'Confirm action', acceptLabel = 'Confirm' } = {},
) {
  return new Promise((resolve) => {
    questions.queue.push({ message, title, acceptLabel, resolve });
  });
}

export function answerQuestion(accepted) {
  questions.queue.shift()?.resolve(accepted);
}
