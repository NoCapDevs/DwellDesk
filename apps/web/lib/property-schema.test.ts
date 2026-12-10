import { describe, expect, it } from 'vitest';
import { propertySchema, toSettingsRow } from './property-schema';

const base = {
  name: 'Sunrise Koramangala',
  city: 'Bengaluru',
  address: '',
  upiId: 'sunrisepg@okhdfc',
  payeeName: 'Sunrise PG',
  billingMode: 'calendar',
  dueDay: '5',
  noticeDays: '30',
  lockInMonths: '3',
  lateFeeKind: 'none',
  lateFeeRupees: '',
  lateFeeGraceDays: '',
  lateFeeCapRupees: '',
};

describe('propertySchema', () => {
  it('accepts a complete form and converts rupees to paise', () => {
    const v = propertySchema.parse({
      ...base,
      lateFeeKind: 'per_day',
      lateFeeRupees: '50',
      lateFeeGraceDays: '3',
      lateFeeCapRupees: '500',
    });
    expect(v.address).toBeNull();
    expect(toSettingsRow(v)).toMatchObject({
      late_fee_kind: 'per_day',
      late_fee_amount: 5000,
      late_fee_grace_days: 3,
      late_fee_cap: 50000,
    });
  });

  it('clears late-fee numbers when there is no late fee', () => {
    const v = propertySchema.parse({ ...base, lateFeeRupees: '200', lateFeeGraceDays: '3' });
    expect(toSettingsRow(v)).toMatchObject({
      late_fee_amount: 0,
      late_fee_grace_days: 0,
      late_fee_cap: null,
    });
  });

  it('drops the cap for a flat fee', () => {
    const v = propertySchema.parse({
      ...base,
      lateFeeKind: 'flat',
      lateFeeRupees: '200',
      lateFeeCapRupees: '900',
    });
    expect(toSettingsRow(v).late_fee_cap).toBeNull();
  });

  it('rejects bad UPI IDs and a missing billing mode', () => {
    const r = propertySchema.safeParse({ ...base, upiId: 'nope', billingMode: undefined });
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(['upiId', 'billingMode']);
  });

  it('needs an amount when a late fee is chosen', () => {
    const r = propertySchema.safeParse({ ...base, lateFeeKind: 'flat' });
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(['lateFeeRupees']);
  });

  it('rejects out-of-range days', () => {
    expect(propertySchema.safeParse({ ...base, dueDay: '32' }).success).toBe(false);
    expect(propertySchema.safeParse({ ...base, dueDay: '2.5' }).success).toBe(false);
  });
});
