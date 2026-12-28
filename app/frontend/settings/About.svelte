<script>
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import { api } from '../api.js';

  let { onclose } = $props();
</script>

<Dialog title="About Todoer" variant="about-dialog" closeLabel="Close About" {onclose}>
  <div class="about-product">
    <span class="about-mark">
      <img src="/assets/icon192-v2.png" width="72" height="72" alt="" />
    </span>
    <div class="about-product-id">
      <strong>Todoer <span>Pro</span></strong>
      <span class="about-version">
        <span aria-hidden="true">·</span>
        {#await api('/capabilities')}
          <span role="status">Loading version…</span>
        {:then data}
          <span>{data.version}</span>
        {:catch}
          <span>Version unavailable</span>
        {/await}
      </span>
    </div>
  </div>
  <a class="about-docs" href="https://docs.todoer.pro" target="_blank" rel="noreferrer">
    <span class="about-docs-icon"><Icon name="list" /></span>
    <span>
      <strong>Documentation</strong>
      <small>Guides for Todoer, the CLI, and connected agents</small>
    </span>
    <Icon name="open" size={17} />
  </a>
</Dialog>
