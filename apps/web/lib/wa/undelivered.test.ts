import { describe, expect, it } from 'vitest';
import { undeliveredAlert, type UndeliveredRow } from './undelivered';

const row = (over: Partial<UndeliveredRow>): UndeliveredRow => ({
  id: 'm',
  template: 'dd_payment_waiting',
  about_id: 'r1',
  params: { name: 'Asha Rao' },
  reason: 'trying',
  ...over,
});

describe('undeliveredAlert', () => {
  it('names what waits and links to it', () => {
    expect(undeliveredAlert(row({}), 'owner')).toMatchObject({
      title: 'Payment from Asha Rao to check',
      href: '/owner/rent',
    });
    expect(
      undeliveredAlert(row({ template: 'dd_cash_handover', params: { count: 1 } }), 'owner').title,
    ).toBe('Cash handover to check: 1 payment');
    expect(
      undeliveredAlert(
        row({ template: 'dd_notice_waiting', params: { name: 'Asha', date: '2027-01-31' } }),
        'owner',
      ),
    ).toMatchObject({
      title: 'Asha wants to leave on 31 Jan 2027',
      href: '/owner/beds/move-out/r1',
    });
  });
  it('sends a warden to their own pages', () => {
    const a = row({ template: 'dd_complaint_new', params: { name: 'Asha', category: 'wifi' } });
    expect(undeliveredAlert(a, 'warden')).toMatchObject({
      title: 'New complaint from Asha: Wi-Fi',
      href: '/warden/complaints',
    });
  });
});
