<script>
  import { takeBrowserCapture } from '../assets/browser-capture.js';
  import Capture from './tasks/Capture.svelte';
  import { appState, navigate, refresh, toast } from './state.svelte.js';
  const draft = takeBrowserCapture();
  const target = appState.url.searchParams.get('list');
  const list = appState.session.lists.find((item) => item.reference === target);
  let sent = false;
  function saved({ listId }) {
    sent = true;
    refresh();
    toast('Task added.');
    navigate(
      listId && listId !== appState.session.inbox_id
        ? '/lists/' +
            encodeURIComponent(
              appState.session.lists.find((item) => item.id === listId)?.reference ||
                listId,
            )
        : '/inbox',
    );
  }
</script>

<header class="planning-welcome"><h1>Add a task</h1></header>
<section class="max-w-2xl">
  <Capture
    listId={list?.id || target || ''}
    initialTitle={draft?.title}
    initialDescription={draft?.description}
    literalTitle={!!draft}
    onsaved={saved}
    onclose={() => {
      if (!sent) navigate('/inbox');
    }}
  />
</section>
