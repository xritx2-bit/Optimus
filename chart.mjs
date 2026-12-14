import { createCanvas } from '@napi-rs/canvas';
process.once('message', ({ rows, range, now, span }) => {
  const canvas = createCanvas(1000, 740),
    c = canvas.getContext('2d');
  function box(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function label(s, x, y, size = 16, color = '#bfd0df') {
    c.font = size + 'px sans-serif';
    c.fillStyle = color;
    c.fillText(String(s), x, y);
  }
  box(0, 0, 1000, 740, '#101828');
  label(
    'EVERFALL   /   ' + range + '   •   ' + new Date(now).toISOString().slice(0, 16) + ' UTC',
    28,
    42,
    22,
    '#94f0cc',
  );
  Object.entries({
    cpu: 'Container CPU % of quota',
    ram: 'Container RAM % of limit',
    tps: 'TPS',
    mspt: 'MSPT',
    players: 'Players',
    ping: 'Mean ping (ms)',
  }).forEach(([k, title], i) => {
    const x = 24 + (i % 2) * 484,
      y = 68 + Math.floor(i / 2) * 220;
    box(x, y, 468, 204, '#1b293e');
    const max = rows.reduce(
      (m, r) => Math.max(m, r[k] ?? 0),
      k === 'tps' ? 20 : ['ram', 'cpu'].includes(k) ? 100 : 1,
    );
    label(title, x + 18, y + 28, 19, '#fff');
    label(Math.ceil(max), x + 8, y + 62, 13);
    label('0', x + 20, y + 171, 13);
    label('-' + range, x + 54, y + 192, 13);
    label('now', x + 409, y + 192, 13);
    for (let j = 0; j < 3; j++) box(x + 54, y + 56 + j * 55, 390, 1, '#40516a');
    let prev;
    c.strokeStyle = i % 2 ? '#ffc49a' : '#79e5cd';
    c.lineWidth = 2;
    for (const r of rows) {
      if (r[k] == null) {
        prev = null;
        continue;
      }
      const a = x + 54 + 390 * (1 - (now - r.at) / span),
        b = y + 166 - (110 * r[k]) / Math.ceil(max);
      if (prev && r.at - prev.at < 95000) {
        c.beginPath();
        c.moveTo(prev.a, prev.b);
        c.lineTo(a, b);
        c.stroke();
      }
      box(a - 1, b - 1, 2, 2, c.strokeStyle);
      prev = { a, b, at: r.at };
    }
    if (!prev && !rows.some((r) => r[k] != null)) label('No samples', x + 180, y + 104);
  });
  process.send(canvas.toBuffer('image/png'), () => process.disconnect());
});
