<script>
  let { value = $bindable(), disabled = false } = $props();
</script>

<label>
  Schedule each occurrence on
  <select bind:value {disabled}>
    <option value="due">Due date</option>
    <option value="planned">Planned date</option>
    <option value="both">Planned and due dates</option>
  </select>
</label>
