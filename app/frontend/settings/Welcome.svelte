<script>
  import { onMount, tick } from 'svelte';
  import { api } from '../api.js';
  import { navigate, refreshSession, appState } from '../state.svelte.js';
  import Icon from '../Icon.svelte';
  import Feedback from './Feedback.svelte';
  import { settingsAction } from './actions.svelte.js';

  let draft = $state();
  let step = $state(1);
  let spaces = $state([]);
  let names = $state({ personal: '', work: '' });
  let selected = $state({ personal: [], work: [] });
  let heading = $state();
  let complete = $state(false);
  let chase = $state();
  let completeMessage = $state();
  const { status, run } = settingsAction();
  const options = [
    ['personal', 'Personal', 'Everyday life, plans, and things to remember.', 'home'],
    ['work', 'Work', 'Projects, priorities, and things to deliver.', 'briefcase'],
  ];
  const suggestions = {
    personal: [
      ['weekly-tasks', 'Weekly tasks', 'blue'],
      ['groceries', 'Groceries', 'green'],
      ['home-chores', 'Home chores', 'amber'],
      ['personal-goals', 'Personal goals', 'pink'],
    ],
    work: [
      ['weekly-priorities', 'Weekly priorities', 'violet'],
      ['project', 'A project', 'violet'],
      ['follow-ups', 'Follow-ups', 'amber'],
      ['ideas', 'Ideas', 'green'],
    ],
  };
  const choices = $derived(
    spaces.flatMap((space) => {
      const title = names[space].trim();
      return [...new Set([...selected[space], ...(title ? [title] : [])])].map(
        (title) => ({ space, title }),
      );
    }),
  );

  function load() {
    return run(async () => {
      draft = await api('/onboarding');
      spaces = draft.status === 'pending' ? [...draft.spaces] : [];
      step = draft.status === 'pending' && draft.step === 1 && spaces.length ? 2 : 1;
    });
  }
  onMount(() => {
    load();
  });

  async function go(next) {
    step = next;
    await tick();
    heading?.focus({ preventScroll: true });
  }
  function setup(event) {
    event.preventDefault();
    run(async () => {
      draft = await api('/onboarding/setup', 'POST', {
        revision: draft.revision,
        spaces: [...spaces],
      });
      await go(2);
    });
  }
  function finish(lists) {
    run(async () => {
      const result = await api('/onboarding/finish', 'POST', {
        revision: draft.revision,
        lists,
      });
      const target = appState.url.searchParams.get('next');
      const safe =
        target?.startsWith('/') &&
        !target.startsWith('//') &&
        !/[\\\x00-\x1f\x7f]/.test(target) &&
        target.length <= 2048;
      complete = true;
      await tick();
      await chase?.finish();
      await refreshSession();
      await navigate(
        safe &&
          !['/', '/inbox', '/today', '/welcome'].includes(
            new URL(target, location.origin).pathname,
          )
          ? target
          : result.redirect,
      );
    });
  }
  function pick(space, title, checked) {
    selected[space] = checked
      ? [...selected[space], title]
      : selected[space].filter((value) => value !== title);
  }
</script>

<div class="welcome-page">
  <div class="welcome-shell" data-welcome data-step={step}>
    <header class="welcome-top">
      <a class="brand" href="/">todoer<span>.pro</span></a>
    </header>
    <section class="welcome-content" aria-labelledby="welcome-heading" inert={complete}>
      <div class="welcome-progress" aria-label="Welcome progress">
        <span>Step {step} of 2</span><i class="active"></i><i class:active={step === 2}
        ></i>
      </div>
      <h1 id="welcome-heading" tabindex="-1" bind:this={heading}>
        {step === 1
          ? 'Where would a little more order help?'
          : 'What would you like to get organized?'}
      </h1>
      <p class="welcome-intro">
        {step === 1
          ? 'A space keeps the lists for one part of your life together.'
          : 'A list brings related tasks together, so you know where things belong.'}
      </p>
      {#if draft && step === 1}
        <form onsubmit={setup}>
          <fieldset class="welcome-choices" disabled={status.busy}>
            <legend class="sr-only">Choose one or both areas of your life</legend>
            {#each options as [id, title, description, icon] (id)}
              <label class="welcome-choice">
                <input type="checkbox" name="space" value={id} bind:group={spaces} /><span
                  class="welcome-choice-mark"
                  aria-hidden="true"
                >
                  ✓
                </span><strong><Icon name={icon} size={22} />{title}</strong><small>
                  {description}
                </small><span class="welcome-destination">@{id}</span>
              </label>
            {/each}
          </fieldset>
          <p class="welcome-hint">Choose one or both. You can always add more.</p>
          <button
            class="primary welcome-continue"
            disabled={status.busy || !spaces.length}
          >
            Continue <span aria-hidden="true">→</span>
          </button>
        </form>
      {:else if draft}
        <form
          onsubmit={(event) => {
            event.preventDefault();
            finish(choices);
          }}
        >
          {#each spaces as space (space)}
            <fieldset class="welcome-list-group" disabled={status.busy}>
              <legend>@{space}</legend>
              <div class="welcome-choices welcome-list-choices">
                {#each suggestions[space] as [id, title, color] (id)}
                  <label class="welcome-choice">
                    <input
                      type="checkbox"
                      checked={selected[space].includes(id)}
                      onchange={(event) => pick(space, id, event.currentTarget.checked)}
                    /><span class="welcome-choice-mark" aria-hidden="true">
                      ✓
                    </span><strong>
                      <i class={'welcome-list-dot swatch-' + color}></i>{title}
                    </strong><span class="welcome-destination">@{space} / #{id}</span>
                  </label>
                {/each}
              </div>
              <details class="welcome-custom">
                <summary>Add your own…</summary><label>
                  List name in @{space}<input
                    maxlength="64"
                    autocomplete="off"
                    bind:value={names[space]}
                  />
                </label>
              </details>
            </fieldset>
          {/each}
          <button
            class="primary welcome-continue"
            disabled={status.busy || !choices.length}
          >
            Start organizing <span aria-hidden="true">→</span>
          </button>
          <button
            type="button"
            class="welcome-later"
            disabled={status.busy}
            onclick={() => finish([])}
          >
            I’ll decide on lists later
          </button>
          <button
            type="button"
            class="welcome-back"
            disabled={status.busy}
            onclick={() => go(1)}
          >
            ← Back
          </button>
        </form>
      {/if}
      <Feedback {status} />
      {#if status.error}<button onclick={load}>Reload saved progress</button>
        <a href="/inbox">Open the app instead →</a>{/if}
    </section>
    {#if complete}<p class="welcome-complete" role="status" bind:this={completeMessage}>
        Your setup is ready.
      </p>{/if}
  </div>
</div>

{#if appState.session?.prefs.fun_animations}
  {#await import('./PlayfulChase.svelte') then module}
    <module.default
      bind:this={chase}
      messageTop={() => completeMessage?.getBoundingClientRect().top}
    />
  {:catch}
    <!-- A loading failure cannot delay onboarding. -->
  {/await}
{/if}
