import { fork } from 'node:child_process';

// A native canvas failure must not terminate the Discord client. Send only numeric samples.
export function renderChart(input, renderer = new URL('./chart.mjs', import.meta.url), timeout = 30000) {
  const env = {};
  for (const k of [
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'FONTCONFIG_FILE',
    'FONTCONFIG_PATH',
  ]) {
    if (process.env[k]) env[k] = process.env[k];
  }
  return new Promise((resolve, reject) => {
    const child = fork(renderer, [], {
      env,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: ['--max-old-space-size=128'],
      serialization: 'advanced',
    });
    let finished = false;
    function finish(error, png) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      if (error) reject(error);
      else resolve(png);
    }
    const timer = setTimeout(() => finish(Error('Chart timed out')), timeout);
    child.once('error', () => finish(Error('Chart process unavailable')));
    child.once('exit', () => finish(Error('Chart exited before completing')));
    child.once('message', (png) => {
      if (
        !Buffer.isBuffer(png) ||
        png.length > 4 * 1024 * 1024 ||
        png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      ) {
        finish(Error('Invalid chart output'));
        return;
      }
      finish(null, png);
    });
    try {
      child.send(input, (error) => {
        if (error) finish(Error('Chart input failed'));
      });
    } catch {
      finish(Error('Chart input failed'));
    }
  });
}
