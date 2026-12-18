<script>
  import { api } from '../api.js';
  import { refresh, refreshSession, toast } from '../state.svelte.js';
  import Export from './Export.svelte';

  let exporting = $state(false);
  let file = $state(null);
  let report = $state(null);
  let busy = $state(false);
  let error = $state('');

  function select(event) {
    file = event.currentTarget.files[0] || null;
    report = null;
    error = '';
  }

  async function upload(apply) {
    if (!file || busy || (apply && (!report || report.conflicts || report.applied)))
      return;
    busy = true;
    error = '';
    try {
      const type = file.name.toLowerCase().endsWith('.zip')
        ? 'application/zip'
        : 'application/json';
      report = await api('/import' + (apply ? '?apply=true' : ''), 'POST', file, {
        'Content-Type': type,
      });
      if (report.applied) {
        toast('Backup imported.');
        refresh();
        void refreshSession().catch(() => {});
      }
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }
</script>

<h1>Import and export</h1>
<section class="workspace-section">
  <h2>Export account data</h2>
  <button
    type="button"
    class="primary"
    onclick={() => {
      exporting = true;
    }}
  >
    Export backup…
  </button>
</section>
<section class="workspace-section" aria-labelledby="restore-heading">
  <h2 id="restore-heading">Import a backup</h2>
  <form
    class="entry-form grid gap-3"
    onsubmit={(event) => {
      event.preventDefault();
      upload(false);
    }}
  >
    <label for="import-file">Todoer JSON or ZIP backup</label>
    <input
      id="import-file"
      type="file"
      accept=".zip,.json,application/json,application/zip"
      onchange={select}
      required
      disabled={busy}
    />
    <button class="primary justify-self-start" disabled={busy || !file}>
      Preview import
    </button>
  </form>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if report}
    <h3>{report.applied ? 'Import complete' : 'Import preview'}</h3>
    <dl class="grid grid-cols-[1fr_auto] gap-2">
      {#each Object.entries(report.counts) as [key, count] (key)}
        <dt>{key.replaceAll('_', ' ')}</dt>
        <dd>{count}</dd>
      {/each}
      <dt>Unchanged</dt>
      <dd>{report.unchanged}</dd>
      <dt>Conflicts</dt>
      <dd>{report.conflicts}</dd>
    </dl>
    {#if report.unsupported.length}
      <ul>
        {#each report.unsupported as message (message)}<li>{message}</li>{/each}
      </ul>
    {/if}
    {#if !report.applied}
      <button
        type="button"
        class="primary"
        disabled={busy || report.conflicts > 0}
        onclick={() => upload(true)}
      >
        Apply import
      </button>
    {/if}
  {/if}
</section>
{#if exporting}<Export
    kind="account"
    onclose={() => {
      exporting = false;
    }}
  />{/if}
