import { addDays, localDate, type Paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { dueBills, type BillingFacts } from './rent';

const day = localDate;
const rupees = (n: number) => (n * 100) as Paise;
const today = day('2027-03-10');

type Person = BillingFacts['people'][number];
type LateBill = BillingFacts['late_bills'][number];
type Rules = NonNullable<BillingFacts['rules']>;

const rules: Rules = {
  billing_mode: 'calendar',
  due_day: 5,
  late_fee_kind: 'flat',
  late_fee_amount: rupees(200),
  late_fee_grace_days: 3,
  late_fee_cap: null,
};
const months = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `2027-${String(from + i).padStart(2, '0')}-01`);

const person = (id: string, more: Partial<Person> = {}): Person => ({
  id,
  status: 'active',
  name: `Resident ${id}`,
  join_date: day('2027-01-01'),
  bill_from: null,
  move_out_date: null,
  due: rupees(0),
  waiting: rupees(0),
  advance: rupees(0),
  oldest_due: null,
  terms: [{ id: `t-${id}`, from: day('2027-01-01'), rent: rupees(9000), add_ons: [] }],
  beds: [{ id: `a-${id}`, bed_id: `b-${id}`, from: day('2027-01-01'), to: null }],
  billed_from: months(1, 3),
  ...more,
});
const lateBill = (id: string, more: Partial<LateBill> = {}): LateBill => ({
  id,
  tenancy_id: `of-${id}`,
  due_date: day('2027-03-01'),
  outstanding: rupees(9000),
  fees: rupees(0),
  sent_on: null,
  ...more,
});
function due(facts: Partial<BillingFacts>, on = today) {
  const d = dueBills({ people: [], late_bills: [], rules, ...facts }, on);
  if (!d.ready) throw new Error('not ready');
  return d;
}
const bills = (facts: Partial<BillingFacts>, on = today) =>
  due(facts, on).bills.map((b) => [b.tenancyId, b.period.from, b.dueDate, b.total / 100]);
const fees = (late: LateBill[], r: Partial<Rules> = {}, on = today) =>
  due({ late_bills: late, rules: { ...rules, ...r } }, on).lateFees.map((f) => [
    f.invoiceId,
    f.amount / 100,
  ]);

describe('bills that are due', () => {
  it('none, when every month has its bill', () => {
    expect(bills({ people: [person('a'), person('b')] })).toEqual([]);
  });

  it('only the month that was missed, however long ago', () => {
    const people = [
      person('a', { billed_from: ['2027-01-01', '2027-03-01'] }),
      person('b'),
      person('c', { billed_from: months(1, 2) }),
    ];
    expect(bills({ people })).toEqual([
      ['a', '2027-02-01', '2027-02-05', 9000],
      ['c', '2027-03-01', '2027-03-05', 9000],
    ]);
  });

  it('one of over 1,000 residents', () => {
    const people = Array.from({ length: 1200 }, (_, i) =>
      person(`p${i}`, i === 1100 ? { billed_from: months(1, 2) } : {}),
    );
    expect(bills({ people })).toEqual([['p1100', '2027-03-01', '2027-03-05', 9000]]);
  });

  it('next month’s from seven days before it starts', () => {
    expect(bills({ people: [person('a')] }, day('2027-03-24'))).toEqual([]);
    expect(bills({ people: [person('a')] }, day('2027-03-25'))).toHaveLength(1);
  });

  it('a first part month, never due before the stay starts', () => {
    const joined = day('2027-03-17');
    const a = person('a', {
      join_date: joined,
      terms: [{ id: 't', from: joined, rent: rupees(9300), add_ons: [] }],
      beds: [{ id: 's', bed_id: 'b', from: joined, to: null }],
      billed_from: [],
    });
    // 15 of 31 days.
    expect(bills({ people: [a] }, joined)).toEqual([['a', '2027-03-01', '2027-03-17', 4500]]);
  });

  it('with add-ons, and the rent of that time', () => {
    const a = person('a', {
      terms: [
        { id: 't1', from: day('2027-01-01'), rent: rupees(9000), add_ons: [] },
        {
          id: 't2',
          from: day('2027-03-01'),
          rent: rupees(9500),
          add_ons: [{ code: 'food', label: 'Food', monthly_amount: rupees(3000) }],
        },
      ],
      billed_from: ['2027-01-01'],
    });
    const found = due({ people: [a] }).bills;
    expect(found.map((b) => b.total / 100)).toEqual([9000, 12500]);
    expect(found[1]!.lines.map((l) => [l.kind, l.amount / 100])).toEqual([
      ['rent', 9500],
      ['addon', 3000],
    ]);
  });

  it('not for who left, or isn’t approved yet', () => {
    const left = person('left', {
      move_out_date: day('2027-02-28'),
      beds: [{ id: 's', bed_id: 'b', from: day('2027-01-01'), to: day('2027-02-28') }],
      billed_from: months(1, 2),
    });
    expect(
      bills({ people: [left, person('new', { status: 'pending', billed_from: [] })] }),
    ).toEqual([]);
  });

  it('waits until the owner picks how rent months work', () => {
    const missing = { ready: false, reason: 'no_billing_mode' };
    const facts = { people: [person('a', { billed_from: [] })], late_bills: [lateBill('x')] };
    expect(dueBills({ ...facts, rules: { ...rules, billing_mode: null } }, today)).toEqual(missing);
    expect(dueBills({ ...facts, rules: null }, today)).toEqual(missing);
  });
});

describe('late fees that are due', () => {
  it('once for each late bill, after the grace days', () => {
    const late = [
      lateBill('a'),
      lateBill('b', { due_date: day('2027-03-07') }),
      lateBill('c', { due_date: day('2027-03-06') }),
    ];
    expect(fees(late)).toEqual([
      ['a', 200],
      ['c', 200],
    ]);
  });

  it('never one that was already charged, on a later day either', () => {
    const late = Array.from({ length: 1200 }, (_, i) =>
      lateBill(`b${i}`, { fees: rupees(i === 1150 ? 0 : 200) }),
    );
    for (const later of [0, 1, 30]) {
      expect(fees(late, {}, addDays(today, later))).toEqual([['b1150', 200]]);
    }
  });

  it('per day: only the days not charged yet', () => {
    // Due on the 1st, 3 grace days: on the 10th it is 6 days late.
    const perDay = { late_fee_kind: 'per_day', late_fee_amount: rupees(50) } as const;
    expect(fees([lateBill('a')], perDay)).toEqual([['a', 300]]);
    const charged = [lateBill('a', { fees: rupees(300) })];
    expect(fees(charged, perDay)).toEqual([]);
    expect(fees(charged, perDay, addDays(today, 1))).toEqual([['a', 50]]);
    expect(fees(charged, { ...perDay, late_fee_cap: rupees(320) }, addDays(today, 5))).toEqual([
      ['a', 20],
    ]);
  });

  it('none when the PG has no late fee', () => {
    expect(fees([lateBill('a')], { late_fee_kind: 'none', late_fee_amount: rupees(0) })).toEqual(
      [],
    );
  });
});
