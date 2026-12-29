<script>
  import { daySpan } from './dates.js';

  let { range, onapply } = $props();
  let rangeError = $state('');

  function applyCustom(event) {
    event.preventDefault();
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget));
    const span = daySpan(from, to);
    if (!(span >= 0 && span <= 366)) {
      rangeError =
        'Choose an end date on or after the start date and a range of up to one year.';
      return;
    }
    rangeError = '';
    onapply(from, to);
  }
</script>

<form class="calendar-range-form" onsubmit={applyCustom}>
  <label class="field">
    From<input
      type="date"
      name="from"
      aria-label="Start date"
      value={range.from}
      required
    />
  </label>
  <label class="field">
    Through<input type="date" name="to" aria-label="End date" value={range.to} required />
  </label>
  <button type="submit" class="secondary">Apply</button>
</form>
{#if rangeError}<p role="alert">{rangeError}</p>{/if}
