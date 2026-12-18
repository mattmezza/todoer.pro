<script>
  import Icon from './Icon.svelte';
  import Dropdown from './Dropdown.svelte';
  let { choices, busy, onpick, oncustom } = $props();
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  let open = $state(false);
  let panel;
  let above = $state(false),
    left = $state(false),
    height = $state();
  function position() {
    const trigger = panel.parentElement.getBoundingClientRect();
    const toolbar = document
      .querySelector('[data-workbench-toolbar]')
      ?.getBoundingClientRect();
    const nav = document.querySelector('.reference-mobile-bar')?.getBoundingClientRect();
    const top = Math.max(0, toolbar?.bottom || 0);
    const bottom = nav?.height && nav.top > 0 ? nav.top : innerHeight;
    const scale = trigger.height / panel.parentElement.offsetHeight || 1;
    const below = (bottom - trigger.bottom) / scale;
    const spaceAbove = (trigger.top - top) / scale;
    const fullHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
    above = below < fullHeight && spaceAbove > below;
    left = trigger.right - panel.offsetWidth < 8;
    height = Math.max(0, Math.floor(above ? spaceAbove : below)) + 'px';
  }
  $effect(() => {
    if (!open) return;
    const events = new AbortController();
    window.addEventListener('scroll', position, { passive: true, signal: events.signal });
    window.addEventListener('resize', position, { signal: events.signal });
    return () => events.abort();
  });
</script>

<Dropdown
  class="inbox-plan-menu"
  name="inbox-plan"
  bind:open
  ontoggle={(e) => {
    if (e.currentTarget.open) position();
  }}
>
  {#snippet trigger()}<Icon name="calendar" size={15} />Plan…{/snippet}
  {#snippet children(close)}
    <div
      class="inbox-plan-choices"
      bind:this={panel}
      class:is-above={above}
      class:align-left={left}
      style:--inbox-plan-max-height={height}
    >
      {#each choices as [label, date]}
        {@const dateText = dateFormat.format(new Date(date + 'T12:00:00Z'))}
        <button
          type="button"
          disabled={busy}
          aria-description={dateText}
          onclick={() => {
            close();
            onpick(date);
          }}
        >
          <span>{label}</span>
          <time datetime={date} aria-hidden="true">{dateText}</time>
        </button>
      {/each}
      <button
        type="button"
        onclick={() => {
          close();
          oncustom();
        }}
      >
        Choose date…
      </button>
    </div>
  {/snippet}
</Dropdown>
