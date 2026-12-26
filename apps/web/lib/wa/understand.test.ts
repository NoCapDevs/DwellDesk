import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import type { HandleDeps, QueuedMessage } from './handle';
import type { InboundResult } from './replies';
import { answerFor } from './understand';

const known = {
  result: 'known',
  pg_name: 'Sunrise',
  role: 'owner',
  identity_id: 'i',
  property_id: 'p',
  pgs: 1,
} as const;
const msg = (body: string | null, over: Partial<QueuedMessage> = {}) => ({
  ...{ id: 'm1', attempt: 1, from: '919800000001', kind: 'text' as const, body, ...over },
  outcome: known as InboundResult,
});
const people = {
  people: [
    { id: 'a', name: 'Rahul Verma', room: '204' },
    { id: 'b', name: 'Rahul Mehta', room: '311' },
  ],
  rooms: ['204', '311'],
  warden: null,
};
const head = { pg: 'Sunrise', role: 'owner', today: '2026-12-26' };
const row = { name: 'Rahul Verma', room: '204', due: 950000, oldest_due: '2026-12-14' };
const rentDue = { ...head, data: { count: 1, total: 950000, rows: [row] } };
const stay = {
  ...{ name: 'Rahul Verma', room: '204', bed: 'B', status: 'staying', since: '2026-08-01' },
  ...{ joining_on: null, leaving_on: null, due: null, oldest_due: null, complaints: 0 },
};

const pgs = [
  { id: 'p', name: 'Sunrise', area: null, city: 'Mumbai' },
  { id: 'q', name: 'Powai', area: 'Powai', city: 'Mumbai' },
];

function setup(answer: unknown, error: unknown = null) {
  const rpc = vi.fn((fn: string, _args: Record<string, unknown>) =>
    Promise.resolve({ data: fn === 'wa_people' ? people : fn === 'wa_pgs' ? pgs : answer, error }),
  );
  const deps = { db: { rpc } as unknown as WaDb, key: 'k', site: 'https://x.test' } as HandleDeps;
  return { rpc, deps, asked: () => rpc.mock.calls.map((c) => c[0]) };
}

describe('answerFor', () => {
  it('answers, and records only the menu item', async () => {
    const t = setup(rentDue);
    const r = await answerFor(msg('Baaki??'), t.deps);
    expect(r.matched).toBe('rent_due');
    expect(r.reply.text).toContain('₹9,500 from 1 resident');
    expect(t.rpc).toHaveBeenCalledExactlyOnceWith('wa_answer', {
      ...{ p_key: 'k', p_message_id: 'm1', p_item: 'rent_due', p_tenancy_id: null, p_room: null },
    });
  });
  it('fetches names only when they are needed', async () => {
    const t = setup({ ...head, data: { rows: [stay] } });
    expect((await answerFor(msg('verma'), t.deps)).reply.text).toContain('Rahul, room 204, bed B');
    expect(t.asked()).toEqual(['wa_people', 'wa_answer']);
    const b = setup({ ...head, data: { rows: [stay] } });
    expect((await answerFor(msg('resident:b@p', { kind: 'button' }), b.deps)).matched).toBe(
      'find_resident',
    );
    expect(b.rpc).toHaveBeenLastCalledWith(
      'wa_answer',
      expect.objectContaining({ p_tenancy_id: 'b' }),
    );
  });
  it('someone changing rooms: where they are now', async () => {
    const next = { ...stay, room: '311', bed: 'A', status: 'joining', joining_on: '2027-01-01' };
    const t = setup({ ...head, data: { rows: [next, stay] } });
    expect((await answerFor(msg('rahul 204'), t.deps)).reply.text).toContain('room 204, bed B');
  });
  it('asks which one, or helps, without any figures', async () => {
    const t = setup(null);
    expect(await answerFor(msg('rahul'), t.deps)).toMatchObject({ matched: 'choice' });
    expect(await answerFor(msg('rahul will pay today'), t.deps)).toMatchObject({ matched: '' });
    expect((await answerFor(msg(null, { kind: 'other' }), t.deps)).reply.text).toContain(
      'I didn’t get that',
    );
    expect(t.asked()).not.toContain('wa_answer');
  });
  it('an action is asked about, and only a tap saves it', async () => {
    const id = '01900000-0000-7000-8000-000000000001';
    const q = { status: 'asked', id, action: 'record_cash', name: 'Rahul Verma', room: '204' };
    const t = setup({ ...q, amount: 600000, repeated: false });
    const r = await answerFor(msg('cash 6000 verma'), t.deps);
    expect(r).toMatchObject({ matched: 'record_cash', reply: { buttons: [{}, {}] } });
    expect(t.rpc).toHaveBeenLastCalledWith(
      'wa_ask_action',
      expect.objectContaining({ p_details: { tenancy_id: 'a', amount: 600000 } }),
    );
    const s = setup({
      ...{ status: 'saved', action: 'record_cash', name: 'Rahul Verma', amount: 600000 },
      ...{ waiting: true, at: '2026-12-26T05:12:00Z' },
    });
    const tap = await answerFor(msg(`do:${id}@p`, { kind: 'button' }), s.deps);
    expect(tap).toMatchObject({ matched: 'confirm' });
    expect(tap.reply.text).toContain('Saved: ₹6,000 cash from Rahul');
    expect(s.asked()).toEqual(['wa_run_action']);
    const n = setup({ status: 'cancelled' });
    expect((await answerFor(msg(`no:${id}@p`, { kind: 'button' }), n.deps)).matched).toBe('cancel');
    expect(n.rpc).toHaveBeenCalledWith(
      'wa_run_action',
      expect.objectContaining({ p_action_id: id, p_confirm: false }),
    );
    // The same id typed as text is no tap.
    const typed = setup(null);
    await answerFor(msg(`do:${id}@p`), typed.deps);
    expect(typed.asked()).not.toContain('wa_run_action');
  });
  it('"yes" saves nothing, whether or not something waits', async () => {
    const open = setup(true);
    expect((await answerFor(msg('haan'), open.deps)).reply.text).toContain('Tap Confirm');
    expect(open.asked()).toEqual(['wa_waiting']);
    const none = setup(false);
    expect((await answerFor(msg('yes'), none.deps)).reply.text).toContain('I didn’t get that');
  });
  it('an action after losing their place: nothing', async () => {
    const r = await answerFor(msg('cash 6000 verma'), setup(null).deps);
    expect(r.reply.text).toContain('paused for Sunrise');
  });
  it('they lost their place meanwhile: no figures', async () => {
    const r = await answerFor(msg('rent due'), setup(null).deps);
    expect(r.reply.text).toContain('paused for Sunrise');
  });
  it('a missing or wrong figure is an error, never a zero', async () => {
    const bad = [
      { ...head, data: { count: 1, rows: [row] } },
      { ...head, data: { count: 1, total: null, rows: [row] } },
      { ...head, data: { count: 1, total: 9.5, rows: [row] } },
      {},
    ];
    for (const data of bad)
      await expect(answerFor(msg('rent due'), setup(data).deps)).rejects.toThrow();
    await expect(
      answerFor(msg('rent due'), setup(rentDue, { code: '500' }).deps),
    ).rejects.toThrow();
  });
  it('a total sent for a warden by mistake is dropped', async () => {
    const t = setup({ ...rentDue, role: 'warden' });
    expect((await answerFor(msg('rent due'), t.deps)).reply.text).not.toContain('from 1 resident');
  });
  it('connecting: the menu, or which PG with several', async () => {
    const linked = {
      result: 'linked',
      pg_name: 'Sunrise',
      role: 'owner',
      property_id: 'p',
    } as const;
    const one = await answerFor(
      { ...msg('LINK 1'), outcome: { ...linked, pgs: 1 } },
      setup(null).deps,
    );
    expect(one.reply.text).toContain('for Sunrise');
    expect(one.reply.list?.button).toBe('Menu');
    const two = await answerFor(
      { ...msg('LINK 1'), outcome: { ...linked, pgs: 2 } },
      setup(null).deps,
    );
    expect(two.reply.text).toMatch(/^Linked to DwellDesk\. .*\nWhich PG\?$/);
    expect(two.reply.list?.rows.map((r) => r.id)).toEqual(['pg:p', 'pg:q']);
  });
  it('no PG chosen yet: asks, and reads nothing else, but STOP works', async () => {
    const choose = { outcome: { result: 'choose' } as const };
    const t = setup(rentDue);
    const r = await answerFor({ ...msg('rent due'), ...choose }, t.deps);
    expect(r).toMatchObject({ matched: 'change_pg', reply: { list: { button: 'Choose PG' } } });
    expect(t.asked()).toEqual(['wa_pgs']);
    const stop = await answerFor({ ...msg('STOP'), ...choose }, t.deps);
    expect(stop).toMatchObject({
      matched: 'stop',
      reply: { text: expect.stringContaining('off') as string },
    });
  });
  it('changing PG', async () => {
    const several = { outcome: { ...known, pgs: 2 } };
    const list = await answerFor({ ...msg('change pg'), ...several }, setup(null).deps);
    expect(list.reply).toMatchObject({
      text: 'Now: *Sunrise*\nWhich PG?',
      list: { button: 'Choose PG' },
    });
    const done = await answerFor(
      { ...msg('pg:p', { kind: 'button' }), ...several },
      setup(null).deps,
    );
    expect(done).toMatchObject({
      matched: 'change_pg',
      reply: { text: 'You’re now on *Sunrise*' },
    });
  });
});
