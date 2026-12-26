import { describe, expect, it } from 'vitest';
import { parseInbound, parseStatuses } from './payload';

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
  it("reads a tap on a template's button", () => {
    expect(
      parseInbound(
        wrap([
          {
            id: 'w4',
            from: '919800000001',
            type: 'button',
            button: { payload: 'confirm:1', text: 'OK' },
          },
        ]),
      ),
    ).toEqual([{ id: 'w4', from: '919800000001', kind: 'button', body: 'confirm:1' }]);
  });
  it('reads delivery statuses, with our own id when Meta returns it', () => {
    const statuses = [
      { id: 'a', status: 'sent', biz_opaque_callback_data: 'ours' },
      { id: 'a', status: 'deleted' },
      { id: 'a', status: 'delivered' },
      { id: 'b', status: 'failed', errors: [{ code: 131049, title: 'x' }] },
      { status: 'read' },
    ];
    expect(parseStatuses({ entry: [{ changes: [{ value: { statuses } }] }] })).toEqual([
      { id: 'a', ref: 'ours', status: 'sent', error: '' },
      { id: 'a', ref: '', status: 'delivered', error: '' },
      { id: 'b', ref: '', status: 'failed', error: '131049' },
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
