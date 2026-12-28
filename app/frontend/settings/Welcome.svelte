<script>
  import { onMount, tick } from 'svelte';
  import { api } from '../api.js';
  import { navigate, refreshSession, appState } from '../state.svelte.js';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Feedback from './Feedback.svelte';
  import { settingsAction } from './actions.svelte.js';

  let draft = $state();
  let step = $state(1);
  let spaces = $state([]);
  let names = $state({ personal: '', work: '' });
  let selected = $state({ personal: [], work: [] });
  let custom = $state({ personal: false, work: false });
  let heading = $state();
  let complete = $state(false);
  let chase = $state();
  let completeMessage = $state();
  const { status, run } = settingsAction();
  const options = {
    personal: {
      title: 'Personal',
      description: 'Home, errands, and everyday plans',
      icon: 'home',
    },
    work: {
      title: 'Work',
      description: 'Projects, priorities, and follow-ups',
      icon: 'briefcase',
    },
  };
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
  const previewSpaces = $derived(spaces.length ? spaces : Object.keys(options));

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
    window.scrollTo(0, 0);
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
      await refreshSession();
      complete = true;
      await tick();
      await chase?.finish();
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

{#snippet mark()}
  <span class="welcome-choice-mark" aria-hidden="true">
    <Icon name="check" size={14} />
  </span>
{/snippet}

<div
  class="welcome-shell"
  data-welcome
  data-ready={complete}
  data-theme={appState.session?.prefs.theme}
  data-font={appState.session?.prefs.font}
>
  <header class="welcome-top">
    <a class="brand" href="/" aria-label="Todoer Pro">todoer<sup>pro</sup></a>
    <ol class="welcome-progress" aria-label="Setup progress">
      {#each ['Spaces', 'Lists'] as label, index (label)}
        <li aria-current={step === index + 1 ? 'step' : undefined}>
          <span
            class="welcome-step-number"
            class:finished={step > index + 1}
            aria-hidden="true"
          >
            {#if step > index + 1}<Icon name="check" size={14} />{:else}{index + 1}{/if}
          </span>
          {label}
        </li>
      {/each}
    </ol>
  </header>
  <div class="welcome-content" inert={complete}>
    <section class="welcome-form" aria-labelledby="welcome-heading">
      <header class="welcome-intro">
        <h1 id="welcome-heading" tabindex="-1" bind:this={heading}>
          {step === 1 ? 'Choose your spaces' : 'Add your first lists'}
        </h1>
        <p>
          {step === 1
            ? 'A space keeps related lists together. Start with Personal, Work, or both.'
            : 'Pick the lists you’d use, or create one of your own. You can always add more later.'}
        </p>
      </header>
      {#if draft}
        {#if step === 1}
          <form onsubmit={setup} aria-busy={status.busy}>
            <fieldset class="welcome-space-choices" disabled={status.busy}>
              <legend class="sr-only">Spaces</legend>
              {#each Object.entries(options) as [id, { title, description, icon }] (id)}
                <label class="welcome-choice welcome-space-choice">
                  <input
                    type="checkbox"
                    name="space"
                    value={id}
                    bind:group={spaces}
                    aria-labelledby={'welcome-space-' + id}
                    aria-describedby={'welcome-description-' + id}
                  />
                  <span class="welcome-space-icon"><Icon name={icon} size={22} /></span>
                  <span class="welcome-space-copy">
                    <strong id={'welcome-space-' + id}>{title}</strong>
                    <small id={'welcome-description-' + id}>{description}</small>
                  </span>
                  {@render mark()}
                </label>
              {/each}
            </fieldset>
            <div class="welcome-actions">
              <button
                class="primary welcome-continue"
                disabled={status.busy || !spaces.length}
              >
                {status.busy ? 'Saving…' : 'Continue'}
                <Icon name="back" size={17} class="welcome-forward" />
              </button>
            </div>
          </form>
        {:else}
          <form
            aria-busy={status.busy}
            onsubmit={(event) => {
              event.preventDefault();
              finish(choices);
            }}
          >
            <div class="welcome-list-groups">
              {#each spaces as space (space)}
                {@const collapsedName = !custom[space] && names[space].trim()}
                <fieldset class="welcome-list-group" disabled={status.busy}>
                  <legend>
                    <Icon name={options[space].icon} size={18} />
                    {options[space].title}
                  </legend>
                  {#each suggestions[space] as [id, title, color] (id)}
                    <label class="welcome-choice welcome-list-choice">
                      <input
                        type="checkbox"
                        checked={selected[space].includes(id)}
                        onchange={(event) => pick(space, id, event.currentTarget.checked)}
                      />
                      <i class={'welcome-list-dot list-color-' + color}></i>
                      <span>{title}</span>
                      {@render mark()}
                    </label>
                  {/each}
                  <details class="welcome-custom" bind:open={custom[space]}>
                    <summary>
                      <Icon
                        name={custom[space] ? 'minus' : collapsedName ? 'edit' : 'plus'}
                        size={17}
                      />
                      <span>{collapsedName || 'Add a custom list'}</span>
                    </summary>
                    <label>
                      <span class="sr-only">List name in {options[space].title}</span>
                      <input
                        placeholder="List name"
                        maxlength="64"
                        autocomplete="off"
                        bind:value={names[space]}
                      />
                    </label>
                  </details>
                </fieldset>
              {/each}
            </div>
            <div class="welcome-actions">
              <button
                type="button"
                class="welcome-back"
                disabled={status.busy}
                onclick={() => go(1)}
              >
                <Icon name="back" size={17} /> Back
              </button>
              <button
                type="button"
                class="welcome-skip"
                disabled={status.busy}
                onclick={() => finish([])}
              >
                Skip lists
              </button>
              <button
                class="primary welcome-continue"
                disabled={status.busy || !choices.length}
              >
                {status.busy ? 'Finishing…' : 'Open Todoer'}
                <Icon name="back" size={17} class="welcome-forward" />
              </button>
            </div>
          </form>
        {/if}
      {:else if !status.error}
        <Loading compact label="Loading setup" />
      {/if}
      {#if status.error}
        <div class="welcome-error">
          <Feedback {status} />
          <button type="button" onclick={load}>Reload saved progress</button>
          <a href="/inbox">Open Inbox</a>
        </div>
      {/if}
    </section>

    <section class="welcome-preview" aria-labelledby="welcome-preview-title">
      <div class="welcome-preview-pane">
        <header class="welcome-preview-header">
          <Icon name="spaces" size={19} />
          <h2 id="welcome-preview-title">Workspace preview</h2>
        </header>
        <div class="welcome-preview-body">
          <div class="welcome-preview-inbox">
            <Icon name="inbox" size={21} />
            <div><strong>Inbox</strong><small>Capture tasks as they come up</small></div>
          </div>
          {#each previewSpaces as space (space)}
            {@const lists =
              step === 1
                ? [suggestions[space][0]]
                : choices
                    .filter((choice) => choice.space === space)
                    .map(
                      ({ title }) =>
                        suggestions[space].find(([id]) => id === title) ?? [
                          title,
                          title,
                          space === 'work' ? 'violet' : 'blue',
                        ],
                    )}
            <div class="welcome-preview-space">
              <h3>
                <Icon name={options[space].icon} size={17} />
                {options[space].title}
              </h3>
              <ul>
                {#each lists as [id, title, color] (id)}
                  <li><i class={'welcome-list-dot list-color-' + color}></i>{title}</li>
                {:else}
                  <li class="welcome-preview-empty">
                    <Icon name="list" size={15} /> No lists selected
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
        </div>
        {#if step === 1}
          <p class="welcome-preview-note">Example lists appear under each space.</p>
        {/if}
      </div>
    </section>
  </div>
  {#if complete}
    <div class="welcome-complete" role="status" bind:this={completeMessage}>
      <span class="welcome-complete-icon"><Icon name="check" size={26} /></span>
      <strong>Your setup is ready.</strong>
    </div>
  {/if}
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
