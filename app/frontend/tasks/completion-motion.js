const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = 'cubic-bezier(.16, 1, .3, 1)';
const active = new WeakMap();

function play(node, complete) {
  if (reducedMotion()) return;
  for (const animation of active.get(node) || []) animation.cancel();
  const animations = [];
  const control = node.querySelector('[data-completion-control]');
  const sparks = control?.querySelector('.completion-sparks');
  const title = node.querySelector('[data-completion-title]');
  const color = complete ? 'var(--completion-done)' : 'var(--accent)';

  if (control) {
    animations.push(
      control.animate(
        complete
          ? [{ scale: 0.78 }, { scale: 1.16, offset: 0.48 }, { scale: 1 }]
          : [{ scale: 1.12 }, { scale: 0.84, offset: 0.38 }, { scale: 1 }],
        { duration: 330, easing: ease },
      ),
      sparks.animate(
        complete
          ? [
              { opacity: 0, scale: 0.45 },
              { opacity: 1, scale: 0.85, offset: 0.25 },
              { opacity: 0, scale: 1.35 },
            ]
          : [
              { opacity: 0.72, scale: 1.08, rotate: '0deg' },
              { opacity: 0, scale: 0.55, rotate: '-32deg' },
            ],
        { duration: complete ? 470 : 290, easing: 'ease-out' },
      ),
    );
  }
  if (title) {
    animations.push(
      title.animate(
        [
          { color, textDecorationColor: 'transparent' },
          { color, textDecorationColor: color, offset: 0.3 },
          { offset: 1 },
        ],
        { duration: 440, easing: ease },
      ),
    );
  }
  active.set(node, animations);
}

export function completionMotion(node, task) {
  let { id, complete } = task;
  let pending = 0;
  return {
    update(next) {
      const changed = id === next.id && complete !== next.complete;
      id = next.id;
      complete = next.complete;
      const version = ++pending;
      if (changed) {
        queueMicrotask(() => {
          if (version === pending && node.isConnected) play(node, complete);
        });
      }
    },
    destroy() {
      pending++;
    },
  };
}

export function completionExit(node, isComplete) {
  const control = node.querySelector('[data-completion-control]');
  if (
    reducedMotion() ||
    !isComplete() ||
    node.classList.contains('is-complete') ||
    control?.getAttribute('aria-pressed') === 'true'
  )
    return { duration: 0 };

  node.dataset.completionExit = '';
  play(node, true);
  return {
    duration: 380,
    css: (t) => `opacity: ${Math.min(1, t * 1.9)}`,
    tick: (t) => {
      if (t === 1) delete node.dataset.completionExit;
    },
  };
}

export function completionEnter(node, wasComplete) {
  if (!wasComplete || reducedMotion()) return { duration: 0 };
  play(node, false);
  return {
    duration: 250,
    css: (t) => `opacity: ${0.35 + t * 0.65}`,
  };
}
