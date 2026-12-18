<script>
  import { onDestroy, tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Menu from '../Menu.svelte';
  import { appState } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { taskPath } from './task-actions.js';

  let { taskId, onchanged } = $props();
  const uid = $props.id();
  const base = untrack(() => taskPath(taskId));
  const draftKey = untrack(
    () => `todoer:${appState.session?.account_id}:comment:${taskId}`,
  );
  let board = $state(null);
  let loading = $state(true);
  let error = $state('');
  let composing = $state(false);
  let commentInput = $state();
  let commentTrigger = $state();
  let draft = $state('');
  let prepared = $state([]);
  let submission = $state(null);
  let editing = $state(null);
  let editText = $state('');
  let busy = $state(false);
  let fileInput = $state();
  let uploadLabel = $state('');
  let upload = null;
  let commentTarget = null;
  const commentMenus = {};
  let loadController;

  try {
    draft = localStorage.getItem(draftKey) || '';
    composing = Boolean(draft);
  } catch {
    /* Storage may be disabled. */
  }
  onDestroy(() => loadController?.abort());

  $effect(() => {
    load();
  });
  $effect(() => {
    try {
      if (draft) localStorage.setItem(draftKey, draft);
      else localStorage.removeItem(draftKey);
    } catch {
      /* Storage may be disabled. */
    }
  });

  async function load(after) {
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    loading = true;
    try {
      const value = await api(
        `${base}/discussion${after ? `?after_seq=${after}` : ''}`,
        'GET',
        undefined,
        {},
        controller.signal,
      );
      if (!controller.signal.aborted)
        board = after
          ? { ...value, comments: [...board.comments, ...value.comments] }
          : value;
    } catch (failure) {
      if (!controller.signal.aborted) error = failure.message;
    } finally {
      if (!controller.signal.aborted) loading = false;
    }
  }

  async function run(callback, reload = true) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await callback();
      if (reload) {
        await load();
        onchanged?.();
      }
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }

  function submitComment(event) {
    event.preventDefault();
    run(async () => {
      const body = { body: draft, attachment_ids: prepared.map(({ id }) => id) };
      const signature = JSON.stringify(body);
      if (submission && submission.signature !== signature)
        throw Error(
          'Retry the original submitted text before posting a different draft.',
        );
      submission ||= { key: crypto.randomUUID(), signature, body };
      try {
        await api(`${base}/comments`, 'POST', submission.body, {
          'Idempotency-Key': submission.key,
        });
      } catch (failure) {
        if (failure.status && failure.status < 500) submission = null;
        throw failure;
      }
      submission = null;
      draft = '';
      prepared = [];
      closeComposer();
    });
  }

  async function closeComposer() {
    composing = false;
    await tick();
    commentTrigger?.focus();
  }

  async function openComposer(event) {
    event.preventDefault();
    if (composing) return closeComposer();
    composing = true;
    await tick();
    commentInput?.focus();
  }

  function commentShortcut(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeComposer();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }

  function editComment(event, view) {
    event.preventDefault();
    run(async () => {
      await api(`/comments/${encodeURIComponent(view.record.id)}`, 'PATCH', {
        revision: editing.revision,
        body: editText,
      });
      editing = null;
    });
  }

  async function removeComment(comment) {
    if (
      !(await confirmAction('Delete this comment?', {
        title: 'Delete comment?',
        acceptLabel: 'Delete',
      }))
    )
      return;
    run(() =>
      api(`/comments/${encodeURIComponent(comment.id)}/delete`, 'POST', {
        revision: comment.revision,
      }),
    );
  }

  async function removeFile(file, staged = false) {
    if (
      !(await confirmAction(`Delete ${file.filename}?`, {
        title: 'Delete attachment?',
        acceptLabel: 'Delete',
      }))
    )
      return;
    run(async () => {
      await api(`/attachments/${encodeURIComponent(file.id)}/delete`, 'POST', {
        revision: file.revision,
      });
      if (staged) prepared = prepared.filter(({ id }) => id !== file.id);
    }, !staged);
  }

  function chooseFile(target) {
    if (busy || upload) return;
    commentTarget = target;
    fileInput.click();
  }

  function selected(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.size || file.size > 25 * 1024 * 1024) {
      error = 'Choose a non-empty file of up to 25 MiB.';
      return;
    }
    upload = { file, target: commentTarget, intent: null, uploaded: false };
    uploadLabel = file.name;
    sendFile();
  }

  function sendFile() {
    if (!upload) return;
    const draftAttachment = upload.target === 'draft';
    run(async () => {
      const current = upload;
      if (!current.intent) {
        const bytes = await crypto.subtle.digest(
          'SHA-256',
          await current.file.arrayBuffer(),
        );
        const sha256 = Array.from(new Uint8Array(bytes), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        const result = await api(`${base}/uploads`, 'POST', {
          filename: current.file.name,
          size: current.file.size,
          sha256,
          comment_draft: draftAttachment,
          comment_id: draftAttachment ? null : current.target,
        });
        current.intent = result.intent;
      }
      const intent = `/uploads/${encodeURIComponent(current.intent.id)}`;
      if (!current.uploaded) {
        await api(
          `${intent}/content?revision=${current.intent.revision}`,
          'PUT',
          current.file,
        );
        current.uploaded = true;
      }
      const file = await api(`${intent}/finalize`, 'POST', {
        revision: current.intent.revision,
      });
      if (draftAttachment) prepared.push(file);
      upload = null;
      uploadLabel = '';
    }, !draftAttachment);
  }
</script>

{#snippet fileCard(view)}
  {@const file = view.record}
  <article class="attachment-card" data-attachment-id={file.id}>
    <Icon name="upload" size={16} />
    <div class="attachment-copy">
      <strong>{file.filename}</strong><small>{Math.ceil(file.size / 1024)} KiB</small>
    </div>
    <a
      class="min-h-11"
      href={`/api/v1/attachments/${encodeURIComponent(file.id)}/download`}
    >
      Download
    </a>
    <a
      class="min-h-11"
      href={`/api/v1/attachments/${encodeURIComponent(file.id)}/preview`}
      target="_blank"
      rel="noreferrer"
    >
      Preview
    </a>
    {#if view.can_delete}<button
        type="button"
        class="min-h-11"
        onclick={() => removeFile(file)}
        aria-label={`Delete ${file.filename}`}
      >
        <Icon name="trash" />
      </button>{/if}
  </article>
{/snippet}

<section
  data-discussion-fragment
  aria-label="Discussion and attachments"
  aria-busy={loading}
>
  {#if !board && loading}
    <Loading label="Loading discussion" />
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if board}
    <section class="task-files" aria-label="Task files">
      {#if board.files.length}
        <h3 class="task-files-heading"><Icon name="upload" /> Files</h3>
      {/if}
      <div class="attachment-grid">
        {#each board.files as view (view.record.id)}{@render fileCard(view)}{/each}
      </div>
      {#if board.can_write && board.storage_enabled}
        <input
          type="file"
          bind:this={fileInput}
          hidden
          aria-label="Choose a file to attach"
          onchange={selected}
        />
        <button
          type="button"
          class="add-action"
          data-file-choose
          disabled={busy || uploadLabel}
          onclick={() => chooseFile(null)}
        >
          <Icon name="plus" /> Attach file
        </button>
      {/if}
      {#if uploadLabel}
        <p role="status">{busy ? `Uploading ${uploadLabel}…` : uploadLabel}</p>
        {#if !busy}
          <button type="button" onclick={sendFile}>Retry upload</button>
          <button
            type="button"
            onclick={() => {
              uploadLabel = '';
              upload = null;
            }}
          >
            Discard unfinished upload
          </button>
        {/if}
      {/if}
    </section>
  {/if}
  {#if error}
    <button
      type="button"
      class="min-h-11"
      onclick={() => {
        error = '';
        load();
      }}
      disabled={loading}
    >
      Refresh discussion
    </button>
  {/if}
  {#if board}
    <div data-comment-items>
      {#each board.comments as view (view.record.id)}
        {@const comment = view.record}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the actions button exposes the same menu) -->
        <article
          data-comment-id={comment.id}
          class="border-b border-[var(--line)] py-4"
          oncontextmenu={(event) => {
            if (
              !event.target.closest('a, form, [data-attachment-id]') &&
              !window.getSelection()?.toString()
            )
              commentMenus[comment.id]?.showAt(event);
          }}
          onkeydown={(event) => commentMenus[comment.id]?.shortcut(event)}
        >
          <div class="comment-header">
            <span class="comment-avatar" aria-hidden="true">
              {#if view.avatar_url}<img
                  src={view.avatar_url}
                  alt=""
                  width="28"
                  height="28"
                  referrerpolicy="no-referrer"
                  loading="lazy"
                />
              {:else}<span>{view.author_initial}</span>{/if}
            </span>
            <span class="comment-author">{view.author_name}</span>
            <time
              class="comment-time"
              datetime={new Date(comment.created_at * 1000).toISOString()}
            >
              {new Date(comment.created_at * 1000).toLocaleString()}
            </time>
            {#if comment.updated_at}<span class="comment-edited">edited</span>{/if}
            {#if view.can_edit}
              <Menu
                bind:this={commentMenus[comment.id]}
                class="entity-menu comment-actions"
                label={`Actions for comment ${comment.seq}`}
              >
                <button
                  type="button"
                  onclick={() => {
                    editing = { id: comment.id, revision: comment.revision };
                    editText = comment.body;
                  }}
                >
                  <Icon name="edit" /> Edit comment
                </button>
                {#if board.storage_enabled}<button
                    type="button"
                    onclick={() => chooseFile(comment.id)}
                  >
                    <Icon name="upload" /> Attach file to comment
                  </button>{/if}
                <button type="button" onclick={() => removeComment(comment)}>
                  <Icon name="trash" /> Delete comment…
                </button>
              </Menu>
            {/if}
          </div>
          {#if editing?.id === comment.id}
            <form
              class="entry-form"
              data-comment-form
              onsubmit={(event) => editComment(event, view)}
            >
              <textarea
                aria-label="Edit comment"
                bind:value={editText}
                required
                rows="4"
                maxlength="100000"></textarea>
              <div class="composer-actions">
                <button
                  type="button"
                  onclick={() => {
                    editing = null;
                  }}
                >
                  Cancel
                </button>
                <button type="submit" class="primary" disabled={busy}>Edit</button>
              </div>
            </form>
          {:else}
            <div data-comment-rendered class="markdown">
              {#if view.body_html}{@html view.body_html}{:else}{comment.body}{/if}
            </div>
          {/if}
          {#each view.files as file (file.record.id)}{@render fileCard(file)}{/each}
        </article>
      {/each}
      {#if board.next_cursor}<button
          type="button"
          class="min-h-11"
          disabled={loading}
          onclick={() => load(board.next_cursor)}
        >
          Load more comments
        </button>{/if}
    </div>
    {#if board.can_write}
      <details class="comment-composer" data-comment-composer open={composing}>
        <summary class="add-action" bind:this={commentTrigger} onclick={openComposer}>
          <Icon name="plus" /> Add comment
        </summary>
        <form
          class="entry-form"
          data-new-comment
          onsubmit={submitComment}
          onkeydown={commentShortcut}
        >
          <label class="sr-only" for={`${uid}-comment`}>Add a comment</label>
          <textarea
            id={`${uid}-comment`}
            bind:value={draft}
            bind:this={commentInput}
            required
            rows="1"
            maxlength="100000"
            placeholder="Add context… Markdown supported"></textarea>
          {#each prepared as file (file.id)}
            <div>
              {file.filename}
              <button
                type="button"
                class="min-h-11"
                onclick={() => removeFile(file, true)}
              >
                Remove
              </button>
            </div>
          {/each}
          <div class="composer-actions">
            <button type="submit" class="primary" disabled={busy}>Post</button>
            <button type="button" onclick={closeComposer}>Cancel</button>
            {#if submission && draft !== submission.body.body}<button
                type="button"
                onclick={() => {
                  draft = submission.body.body;
                }}
              >
                Restore original submitted text
              </button>{/if}
            {#if board.storage_enabled}<button
                type="button"
                class="comment-attach-icon"
                aria-label="Attach file"
                disabled={busy || uploadLabel}
                onclick={() => chooseFile('draft')}
              >
                <Icon name="upload" />
              </button>{/if}
          </div>
          {#if board.storage_enabled}<p class="comment-upload-limit">
              Up to 25 MiB per file.
            </p>{/if}
        </form>
      </details>
    {/if}
  {/if}
</section>
