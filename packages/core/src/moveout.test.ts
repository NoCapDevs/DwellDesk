import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { localDate } from './dates';
import { rupees, type Paise } from './money';
import { noticeCheck, settle, shortNoticeCharge } from './moveout';

const d = localDate;

describe('noticeCheck', () => {
  it('is fine with enough notice after lock-in', () => {
    expect(
      noticeCheck({
        joinDate: d('2026-01-10'),
        noticeDays: 30,
        lockInMonths: 6,
        givenOn: d('2026-11-01'),
        leavingOn: d('2026-12-01'),
      }),
    ).toEqual({ daysGiven: 30, shortBy: 0, lockInLastDay: d('2026-07-09'), inLockIn: false });
  });

  it('counts the days short and the lock-in', () => {
    const c = noticeCheck({
      joinDate: d('2026-03-01'),
      noticeDays: 30,
      lockInMonths: 6,
      givenOn: d('2026-05-20'),
      leavingOn: d('2026-05-31'),
    });
    expect(c.shortBy).toBe(19);
    expect(c.lockInLastDay).toBe(d('2026-08-31'));
    expect(c.inLockIn).toBe(true);
  });

  it('has no lock-in when it is 0 months, and never a negative notice', () => {
    const c = noticeCheck({
      joinDate: d('2026-03-01'),
      noticeDays: 0,
      lockInMonths: 0,
      givenOn: d('2026-05-20'),
      leavingOn: d('2026-05-10'),
    });
    expect(c).toEqual({ daysGiven: 0, shortBy: 0, lockInLastDay: null, inLockIn: false });
  });

  it('clamps the lock-in at month ends', () => {
    expect(
      noticeCheck({
        joinDate: d('2026-01-31'),
        noticeDays: 30,
        lockInMonths: 1,
        givenOn: d('2026-01-31'),
        leavingOn: d('2026-03-31'),
      }).lockInLastDay,
    ).toBe(d('2026-02-27'));
  });
});

describe('shortNoticeCharge', () => {
  it('charges days of rent at monthly ÷ 30, half-up to rupees', () => {
    expect(shortNoticeCharge(rupees(9000), 19)).toBe(rupees(5700));
    expect(shortNoticeCharge(rupees(8500), 7)).toBe(rupees(1983)); // 1983.33
    expect(shortNoticeCharge(rupees(9000), 0)).toBe(0);
  });
});

describe('settle', () => {
  it('pays dues and deductions from the deposit and refunds the rest', () => {
    expect(
      settle({ held: rupees(10000), dues: rupees(4500), deductions: [rupees(500), rupees(1000)] }),
    ).toEqual({
      deductions: rupees(1500),
      owed: rupees(6000),
      fromDeposit: rupees(6000),
      refund: rupees(4000),
      stillOwed: 0,
    });
  });

  it('leaves the rest owed when the deposit is not enough', () => {
    const s = settle({ held: rupees(2000), dues: rupees(4500), deductions: [] });
    expect(s.refund).toBe(0);
    expect(s.stillOwed).toBe(rupees(2500));
  });

  it('always balances: deposit = from deposit + refund, owed = from deposit + still owed', () => {
    const money = fc.integer({ min: 0, max: 5_000_000 }).map((n) => (n * 100) as Paise);
    fc.assert(
      fc.property(money, money, fc.array(money, { maxLength: 5 }), (held, dues, deductions) => {
        const s = settle({ held, dues, deductions });
        expect(s.fromDeposit + s.refund).toBe(held);
        expect(s.fromDeposit + s.stillOwed).toBe(s.owed);
        expect(s.refund === 0 || s.stillOwed === 0).toBe(true);
      }),
    );
  });
});
