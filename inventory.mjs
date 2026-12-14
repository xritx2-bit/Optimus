// Only retain the current bridge session's metadata. No player or configuration data.
export function inventory(onComplete = () => {}, onClear = () => {}) {
  let pages = [],
    total = 0,
    due = 0;
  const reset = () => {
    onClear();
    pages = [];
    total = 0;
    due = 0;
  };
  function request(now = Date.now()) {
    if (due && now >= due) reset();
    return due ? -1 : pages.length;
  }
  function accept(value, now = Date.now()) {
    if (value == null) return;
    const { page, count, rows } = value;
    if (
      !Number.isInteger(page) ||
      page !== pages.length ||
      due ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 12000 ||
      !Array.isArray(rows) ||
      rows.length !== Math.min(12, count - page * 12) ||
      rows.some((row) => typeof row !== 'string' || !/^[A-Za-z0-9_ .+():,~-]{1,128}$/.test(row))
    ) {
      reset();
      return;
    }
    if (page && count !== total) {
      reset();
      return;
    }
    total = count;
    pages.push(rows);
    if (pages.length * 12 >= total) {
      due = now + 300000;
      onComplete(pages.flat());
    }
  }
  function show(value) {
    if (!pages.length) return 'Waiting for the Paper plugin inventory.';
    if (value === 'export') {
      if (!due) return 'Inventory still loading.';
      return {
        files: [{ name: 'paper-plugins.txt', attachment: Buffer.from(pages.flat().join('\n') + '\n') }],
      };
    }
    const index = Number(value || 1) - 1;
    if (!Number.isInteger(index) || !pages[index])
      return 'Page unavailable. Loaded ' + pages.length + ' of ' + Math.ceil(total / 12) + '.';
    return [
      'Paper plugins · ' + total + ' · page ' + (index + 1) + '/' + Math.ceil(total / 12),
      ...pages[index],
    ].join('\n');
  }
  return { reset, request, accept, show };
}
