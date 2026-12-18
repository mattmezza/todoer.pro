<script>
  import Modal from '../Dialog.svelte';

  let { kind, id, onclose } = $props();
  const formats = ['pdf', 'txt', 'csv', 'tsv', 'json'];
  const archives = ['json', 'zip'];
</script>

<Modal title="Export" {onclose}>
  {#if kind !== 'account'}
    <p>Task report</p>
    <div class="export-formats my-3 flex flex-wrap gap-2">
      {#each formats as format (format)}
        <a
          class="nav-link min-h-11"
          href={'/api/v1/reports/export?' + new URLSearchParams({ kind, id, format })}
          download
        >
          {format.toUpperCase()}
        </a>
      {/each}
    </div>
  {/if}
  <p>Restorable backup</p>
  <div class="export-formats my-3 flex flex-wrap gap-2">
    {#each archives as format (format)}
      <a
        class="nav-link min-h-11"
        href={'/api/v1/export?' +
          new URLSearchParams({
            format,
            ...(kind === 'list'
              ? { list: id }
              : kind === 'space'
                ? { workspace: id }
                : {}),
          })}
        download
      >
        {format === 'zip' ? 'ZIP with attachments' : 'JSON'}
      </a>
    {/each}
  </div>
</Modal>
