import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

export function attachPaperBridge(server, secret, ops, previous) {
  const hub = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  const mac = (text, key = secret) => createHmac('sha256', key).update(text).digest();
  let paper;
  let send;
  let isAlive;
  const heartbeat = setInterval(() => {
    if (paper?.readyState !== WebSocket.OPEN) return;
    if (!isAlive) {
      paper.terminate();
      return;
    }
    isAlive = false;
    paper.ping();
  }, 10_000);
  heartbeat.unref();
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    for (const connection of hub.clients) connection.terminate();
    hub.close();
  }
  server.on('close', stop);
  server.on('upgrade', (request, socket, head) => {
    if (closed || hub.clients.size >= 12 || request.url !== '/paper') {
      socket.destroy();
      return;
    }
    hub.handleUpgrade(request, socket, head, (connection) => hub.emit('connection', connection));
  });
  hub.on('connection', (connection) => {
    const nonce = randomBytes(32).toString('hex');
    const timer = setTimeout(() => connection.terminate(), 5000);
    let sequence = 0;
    connection.on('pong', () => {
      if (paper === connection) isAlive = true;
    });
    connection.on('error', () => connection.terminate());
    connection.on('close', () => {
      clearTimeout(timer);
      if (paper === connection) {
        paper = undefined;
        ops?.disconnect();
      }
    });
    connection.once('message', (message, binary) => {
      const proof = message.toString();
      const key = [secret, previous].find(
        (k) =>
          k &&
          /^[a-f0-9]{64}$/i.test(k) &&
          /^[a-f0-9]{64}$/.test(proof) &&
          timingSafeEqual(mac('paper:' + nonce, k), Buffer.from(proof, 'hex')),
      );
      if (
        !key ||
        binary ||
        !/^[a-f0-9]{64}$/.test(proof) ||
        !timingSafeEqual(mac('paper:' + nonce, key), Buffer.from(proof, 'hex'))
      ) {
        connection.close(1008);
        return;
      }
      clearTimeout(timer);
      if (paper) {
        paper.terminate();
        ops?.disconnect();
      }
      paper = connection;
      isAlive = true;
      send = (restartAt) => {
        const packet = 'restart:' + nonce + ':' + ++sequence + ':' + restartAt;
        connection.send(packet + ':' + mac(packet, key).toString('hex'));
      };
      let received = 0,
        last = 0;
      ops?.connect();
      connection.on('message', (raw, binary) => {
        const [kind, n, id, data, sig, ...extra] = raw.toString().split(':');
        const now = Date.now();
        if (
          binary ||
          paper !== connection ||
          kind !== 'sample' ||
          n !== nonce ||
          id !== String(received + 1) ||
          extra.length ||
          now - last < 1000 ||
          !/^[a-f0-9]{64}$/.test(sig) ||
          !timingSafeEqual(mac([kind, n, id, data].join(':'), key), Buffer.from(sig, 'hex'))
        )
          return connection.terminate();
        received++;
        last = now;
        try {
          const report = JSON.parse(Buffer.from(data, 'base64').toString());
          ops?.accept(report);
          const policy = Buffer.from(JSON.stringify(ops?.policy() ?? {})).toString('base64');
          const packet = ['policy', nonce, ++sequence, policy].join(':');
          connection.send(packet + ':' + mac(packet, key).toString('hex'));
        } catch {
          connection.terminate();
        }
      });
      console.log('Paper countdown bridge connected.');
    });
    connection.send(nonce);
  });
  const countdown = (restartAt) => {
    if (paper?.readyState !== WebSocket.OPEN) return false;
    send(restartAt);
    return true;
  };
  countdown.stop = stop;
  return countdown;
}
