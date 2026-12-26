import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './templates';
import { undeliveredAlert, type UndeliveredRow } from './undelivered';

const row = (over: Partial<UndeliveredRow>): UndeliveredRow => ({
  id: 'm',
  template: 'cash_approval',
  about_id: 'r1',
  params: { name: 'Asha Rao', room: '204' },
  reason: 'trying',
  ...over,
});

describe('undeliveredAlert', () => {
  it('names what waits and links to it', () => {
    expect(undeliveredAlert(row({}), 'owner')).toMatchObject({
      title: 'Payment from Asha Rao to check',
      href: '/owner/rent#p-r1',
    });
    expect(undeliveredAlert(row({ params: { count: 1 } }), 'owner').title).toBe(
      'Cash handover to check: 1 resident',
    );
  });
  it('sends a warden to their own pages', () => {
    expect(undeliveredAlert(row({ template: 'complaint_new' }), 'warden')).toMatchObject({
      title: 'New complaint from Asha Rao',
      href: '/warden/complaints?open=r1',
    });
    expect(undeliveredAlert(row({ template: 'cash_sent_back' }), 'warden').href).toBe(
      '/warden/cash#p-r1',
    );
  });
  it('knows every message for owners and wardens', () => {
    const residents = ['rent_due', 'payment_approved', 'payment_sent_back', 'complaint_fixed'];
    for (const template of Object.keys(TEMPLATES).filter((t) => !residents.includes(t)))
      expect(undeliveredAlert(row({ template }), 'owner').title).not.toBe('Something needs you');
  });
});
