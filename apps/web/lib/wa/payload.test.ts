import { describe, expect, it } from 'vitest';
import { parseInbound } from './payload';

const wrap = (messages: unknown[]) => ({
  entry: [{ changes: [{ value: { messaging_product: 'whatsapp', messages } }] }],
});

describe('parseInbound', () => {
  it('reads text, button taps and other kinds', () => {
    expect(
      parseInbound(
        wrap([
          { id: 'w1', from: '919800000001', type: 'text', text: { body: 'LINK 123456' } },
          {
            id: 'w2',
            from: '919800000001',
            type: 'interactive',
            interactive: { button_reply: { id: 'confirm:abc', title: 'Confirm' } },
          },
          { id: 'w3', from: '919800000001', type: 'audio', audio: { id: 'x' } },
        ]),
      ),
    ).toEqual([
      { id: 'w1', from: '919800000001', kind: 'text', body: 'LINK 123456' },
      { id: 'w2', from: '919800000001', kind: 'button', body: 'confirm:abc' },
      { id: 'w3', from: '919800000001', kind: 'other', body: null },
    ]);
  });
  it('skips statuses, malformed messages and junk without losing the rest', () => {
    expect(
      parseInbound({ entry: [{ changes: [{ value: { statuses: [{ id: 's' }] } }] }] }),
    ).toEqual([]);
    expect(parseInbound('nope')).toEqual([]);
    expect(
      parseInbound(
        wrap([
          { id: 'w1', from: '+91 98', type: 'text', text: { body: 'x' } },
          { id: 'w2', from: '919800000002', type: 'text', text: { body: 'hi' } },
        ]),
      ),
    ).toEqual([{ id: 'w2', from: '919800000002', kind: 'text', body: 'hi' }]);
  });
});
