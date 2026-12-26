/**
 * A stand-in for Meta's Cloud API, for the load test: answers like Meta, slow or failing when told to,
 * reports each message as sent, delivered and (half of them) read, and remembers every send. Nothing
 * leaves this computer.
 */
import { createServer } from 'node:http';

/** Most sends take 100 to 600 ms; one in 50 takes 2 seconds. */
const usual = () => (Math.random() < 0.02 ? 2000 : 100 + Math.random() * 500);

export async function startMeta(port) {
  /** @type {{ at: number, to: string, ref: string, id: string, ok: boolean, type: string, body: any, told: string }[]} */
  const sends = [];
  const meta = {
    ...{ mode: 'usual', sends, close: () => {}, open: () => {} },
    onSend: (_s) => {},
    /** @type {(s: any, status: string) => Promise<void>} */
    onStatus: () => Promise.resolve(),
  };
  let n = 0;
  async function reports(s) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const last = Math.random() < 0.5 ? 'read' : 'delivered';
    await wait(100 + Math.random() * 400);
    await meta.onStatus(s, 'sent');
    await wait(500 + Math.random() * 2500);
    await meta.onStatus(s, 'delivered');
    if (last === 'delivered') return;
    await wait(3000 + Math.random() * 20_000);
    await meta.onStatus(s, 'read');
  }
  const server = createServer((req, res) => {
    const at = Date.now();
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', async () => {
      const body = JSON.parse(raw);
      const failing = meta.mode === 'failing' || Math.random() < 0.005;
      const wait = meta.mode === 'slow' ? 2000 + Math.random() * 3000 : usual();
      const s = {
        ...{ at, to: body.to, ref: body.biz_opaque_callback_data, ok: !failing },
        ...{ type: body.type, body, id: `wamid.load-out-${process.pid}-${++n}`, told: '' },
      };
      sends.push(s);
      await new Promise((r) => setTimeout(r, wait));
      res.setHeader('content-type', 'application/json');
      if (failing) {
        res.statusCode = 503;
        res.end(JSON.stringify({ error: { code: 131016 } }));
        return;
      }
      res.end(JSON.stringify({ messages: [{ id: s.id }] }));
      meta.onSend(s);
      void reports(s);
    });
  });
  // Not closed between sends, as Meta doesn't within seconds.
  server.keepAliveTimeout = 120_000;
  // Unreachable: connections are refused, as when Meta or the network is down.
  meta.close = () =>
    new Promise((r) => {
      server.close(r);
      server.closeAllConnections();
    });
  meta.open = () => new Promise((r) => server.listen(port, '127.0.0.1', r));
  await meta.open();
  return meta;
}
