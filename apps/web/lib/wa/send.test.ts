import { describe, expect, it, vi } from 'vitest';
import { selectWaSender } from './send';

describe('selectWaSender', () => {
  it('log mode outside production only', () => {
    expect(selectWaSender({ WA_SEND_MODE: 'log', VERCEL_ENV: 'preview' }).name).toBe('log');
    expect(() => selectWaSender({ WA_SEND_MODE: 'log', VERCEL_ENV: 'production' })).toThrow(
      /not allowed in production/,
    );
  });
  it('graph mode needs the number id and token', () => {
    expect(() => selectWaSender({ WA_SEND_MODE: 'graph' })).toThrow(/WA_PHONE_NUMBER_ID/);
    expect(
      selectWaSender({ WA_SEND_MODE: 'graph', WA_PHONE_NUMBER_ID: '1', WA_ACCESS_TOKEN: 't' }).name,
    ).toBe('graph');
  });
  it('a stand-in for Meta is refused in production', () => {
    const env = { WA_SEND_MODE: 'graph', WA_PHONE_NUMBER_ID: '1', WA_ACCESS_TOKEN: 't' };
    const other = { ...env, WA_GRAPH_URL: 'http://127.0.0.1:4010' };
    expect(selectWaSender({ ...other, VERCEL_ENV: 'preview' }).name).toBe('graph');
    expect(() => selectWaSender({ ...other, VERCEL_ENV: 'production' })).toThrow(/not allowed/);
  });
  it('refuses a missing or unknown mode', () => {
    expect(() => selectWaSender({})).toThrow(/not set/);
    expect(() => selectWaSender({ WA_SEND_MODE: 'sms' })).toThrow(/Unknown/);
  });
});

describe('graph sender', () => {
  const graph = selectWaSender({
    WA_SEND_MODE: 'graph',
    WA_PHONE_NUMBER_ID: '1',
    WA_ACCESS_TOKEN: 't',
  });
  const reply = (status: number, body: object) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(body, { status }));

  it('sends a template with its values and buttons', async () => {
    const f = reply(200, { messages: [{ id: 'wamid.1' }] });
    const message = {
      template: 'proof_approval' as const,
      values: ['A', 'B', 'C', 'D'],
      buttons: ['approve:x', 'back:x', 'c0de'],
    };
    expect(await graph.sendTemplate('919800000001', message, 'ref-1')).toEqual({
      ok: true,
      id: 'wamid.1',
    });
    const tap = (index: string, payload: string) => ({
      ...{ type: 'button', sub_type: 'quick_reply', index },
      parameters: [{ type: 'payload', payload }],
    });
    expect(JSON.parse(f.mock.calls[0]![1]!.body as string)).toMatchObject({
      biz_opaque_callback_data: 'ref-1',
      type: 'template',
      template: {
        name: 'proof_approval',
        language: { code: 'en' },
        components: [
          {
            type: 'body',
            parameters: ['A', 'B', 'C', 'D'].map((text) => ({ type: 'text', text })),
          },
          tap('0', 'approve:x'),
          tap('1', 'back:x'),
          {
            ...{ type: 'button', sub_type: 'url', index: '2' },
            parameters: [{ type: 'text', text: 'c0de' }],
          },
        ],
      },
    });
  });
  it('sends text, buttons and lists the way Meta wants them', async () => {
    const sent = async (r: Parameters<typeof graph.send>[1]) => {
      const f = reply(200, { messages: [{ id: 'wamid.1' }] });
      await graph.send('919800000001', r, 'ref-1');
      return JSON.parse(f.mock.lastCall![1]!.body as string) as unknown;
    };
    expect(await sent({ text: 'x' })).toMatchObject({
      type: 'text',
      text: { preview_url: false, body: 'x' },
    });
    expect(await sent({ text: 'x', buttons: [{ id: 'a', title: 'A' }] })).toMatchObject({
      biz_opaque_callback_data: 'ref-1',
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'x' },
        action: { buttons: [{ type: 'reply', reply: { id: 'a', title: 'A' } }] },
      },
    });
    const rows = [{ id: 'a', title: 'A', description: 'more' }];
    expect(await sent({ text: 'x', list: { button: 'Menu', rows } })).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: 'x' },
        action: { button: 'Menu', sections: [{ rows }] },
      },
    });
  });
  it('an outage is tried again; a missing answer is not', async () => {
    const fail = (error: Error) => vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(error);
    fail(Object.assign(new TypeError('x'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }));
    expect(await graph.send('919800000001', { text: 'x' }, 'ref-1')).toMatchObject({
      error: 'network',
      retry: true,
    });
    fail(Object.assign(new TypeError('x'), { cause: { code: 'UND_ERR_SOCKET' } }));
    expect(await graph.send('919800000001', { text: 'x' }, 'ref-1')).toMatchObject({
      unsure: true,
      retry: false,
    });
  });
  it('retries only what can get better', async () => {
    reply(400, { error: { code: 132001 } }); // template not approved
    expect(await graph.send('919800000001', { text: 'x' }, 'ref-1')).toMatchObject({
      ok: false,
      error: '132001',
      retry: false,
    });
    reply(400, { error: { code: 130429 } }); // too fast
    expect(await graph.send('919800000001', { text: 'x' }, 'ref-1')).toMatchObject({ retry: true });
    reply(503, {});
    expect(await graph.send('919800000001', { text: 'x' }, 'ref-1')).toMatchObject({
      error: '503',
      retry: true,
    });
  });
});
