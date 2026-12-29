<script module>
  export function draftTask(item = '') {
    const task = typeof item === 'string' ? { title: item } : item;
    return {
      id: 'checklist-task-' + crypto.randomUUID(),
      legacy: typeof item === 'string',
      title: task.title,
      description: task.description ?? '',
      tags: [...(task.tags ?? [])],
      tagInput: '',
      subtasks: task.subtasks?.map(draftTask) ?? [],
      open: false,
    };
  }

  function taskTags(item) {
    const tag = item.tagInput.trim();
    return tag && !item.tags.includes(tag) ? [...item.tags, tag] : [...item.tags];
  }

  export function serializeTask(item) {
    const title = item.title.trim();
    const description = item.description;
    const tags = taskTags(item);
    const subtasks = item.subtasks.map(serializeTask);
    if (item.legacy && !description && !tags.length && !subtasks.length) return title;
    return {
      title,
      ...(description && { description }),
      ...(tags.length && { tags }),
      ...(subtasks.length && { subtasks }),
    };
  }

  export function revealUntitled(items) {
    for (const item of items) {
      if (!item.title.trim()) return item.id;
      const missing = revealUntitled(item.subtasks);
      if (missing) {
        item.open = true;
        return missing;
      }
    }
  }
</script>

<script>
  import { tick } from 'svelte';
  import { autosize } from '../forms.js';
  import Icon from '../Icon.svelte';
  import ChecklistTasks from './ChecklistTasks.svelte';

  let { items = $bindable(), busy, canAdd, announce, depth = 1, parent } = $props();
  let addButton;
  let noun = $derived(depth === 1 ? 'Task' : 'Subtask');

  async function add(index = items.length) {
    const item = draftTask();
    items.splice(index, 0, item);
    await tick();
    document.getElementById(item.id)?.focus();
  }

  async function move(index, offset, event) {
    const item = items[index];
    const target = index + offset;
    const button = event.currentTarget;
    [items[index], items[target]] = [items[target], item];
    announce(`Moved ${item.title || noun} to position ${target + 1}.`);
    await tick();
    (button.disabled ? document.getElementById(item.id) : button)?.focus();
  }

  async function remove(index) {
    const [item] = items.splice(index, 1);
    const nearby = items[index] ?? items[index - 1];
    announce(`Removed ${item.title || noun}.`);
    await tick();
    (nearby ? document.getElementById(nearby.id) : addButton)?.focus();
  }

  function addTag(item) {
    item.tags = taskTags(item);
    item.tagInput = '';
    document.getElementById(item.id + '-tag')?.focus();
  }

  async function removeTag(item, index) {
    item.tags.splice(index, 1);
    await tick();
    document.getElementById(item.id + '-tag')?.focus();
  }
</script>

{#if items.length}
  <ol
    class="checklist-task-list"
    role="list"
    aria-label={parent ? 'Subtasks of ' + parent : 'Tasks'}
  >
    {#each items as item, index (item.id)}
      {@const label = item.title.trim() || noun + ' ' + (index + 1)}
      <li class="checklist-task-row">
        <div class="checklist-task-line">
          <span class="checklist-item-mark" aria-hidden="true"></span>
          <textarea
            rows="1"
            use:autosize={item.title}
            id={item.id}
            class="checklist-task-title"
            aria-label={noun + ' ' + (index + 1) + ' title'}
            aria-required="true"
            placeholder={noun + ' title'}
            maxlength="500"
            bind:value={
              () => item.title, (value) => (item.title = value.replace(/[\r\n]+/g, ' '))
            }
            disabled={busy}
            onkeydown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.isComposing ||
                event.ctrlKey ||
                event.metaKey
              )
                return;
              event.preventDefault();
              if (!event.repeat && item.title.trim() && canAdd) void add(index + 1);
            }}></textarea>
          <button
            type="button"
            class="quiet"
            disabled={busy || index === 0}
            aria-label={`Move ${label} up`}
            title="Move up"
            onclick={(event) => move(index, -1, event)}
          >
            <Icon name="arrow-up" size={16} />
          </button>
          <button
            type="button"
            class="quiet"
            disabled={busy || index === items.length - 1}
            aria-label={`Move ${label} down`}
            title="Move down"
            onclick={(event) => move(index, 1, event)}
          >
            <Icon name="arrow-down" size={16} />
          </button>
          <button
            type="button"
            class="quiet"
            disabled={busy}
            aria-expanded={item.open}
            aria-controls={item.id + '-details'}
            aria-label={'Details for ' + label}
            title="Task details"
            onclick={() => (item.open = !item.open)}
          >
            <Icon name="chevron-down" size={16} />
          </button>
          <button
            type="button"
            class="quiet"
            disabled={busy}
            aria-label={'Remove ' + label}
            title={'Remove ' + noun.toLowerCase()}
            onclick={() => remove(index)}
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
        <div id={item.id + '-details'} hidden={!item.open}>
          {#if item.open}
            <div class="checklist-task-details" class:checklist-task-nested={depth > 2}>
              <label class="field">
                Description
                <textarea
                  rows="2"
                  maxlength="100000"
                  bind:value={item.description}
                  disabled={busy}></textarea>
              </label>
              <div class="field">
                <label for={item.id + '-tag'}>Tags</label>
                {#if item.tags.length}
                  <ul class="checklist-tags" role="list" aria-label="Assigned tags">
                    {#each item.tags as tag, index}
                      <li>
                        <button
                          type="button"
                          class="checklist-tag"
                          disabled={busy}
                          aria-label={'Remove tag ' + tag}
                          onclick={() => removeTag(item, index)}
                        >
                          {tag}
                          <Icon name="close" size={14} />
                        </button>
                      </li>
                    {/each}
                  </ul>
                {/if}
                <div class="flex gap-2">
                  <input
                    id={item.id + '-tag'}
                    bind:value={item.tagInput}
                    placeholder="Tag name"
                    maxlength="100"
                    disabled={busy || item.tags.length >= 50}
                    onkeydown={(event) => {
                      if (
                        event.key === 'Enter' &&
                        !event.isComposing &&
                        !event.ctrlKey &&
                        !event.metaKey
                      ) {
                        event.preventDefault();
                        addTag(item);
                      }
                    }}
                  />
                  <button
                    type="button"
                    class="secondary shrink-0"
                    disabled={busy || !item.tagInput.trim() || item.tags.length >= 50}
                    onclick={() => addTag(item)}
                  >
                    Add tag
                  </button>
                </div>
              </div>
              {#if depth < 20}
                <ChecklistTasks
                  bind:items={item.subtasks}
                  {busy}
                  {canAdd}
                  {announce}
                  depth={depth + 1}
                  parent={label}
                />
              {/if}
            </div>
          {/if}
        </div>
      </li>
    {/each}
  </ol>
{/if}
<button
  type="button"
  class="secondary justify-self-start"
  bind:this={addButton}
  disabled={busy || !canAdd}
  onclick={() => add()}
>
  <Icon name="plus" size={17} /> Add {noun.toLowerCase()}
</button>
