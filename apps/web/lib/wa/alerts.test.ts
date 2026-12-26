import { describe, expect, it } from 'vitest';
import { alertMessage } from './alerts';
import { renderTemplate, TEMPLATES, type TemplateName } from './templates';

const read = (t: string, p: object) => {
  const m = alertMessage(t, p);
  return m && renderTemplate(m.template, m.values);
};

describe('alertMessage', () => {
  it('reads as a plain sentence for every template', () => {
    const pg = 'Sunrise';
    const name = 'Asha Rao';
    expect(read('dd_payment_waiting', { pg, name, amount: 12_345_600 })).toBe(
      'Payment to check at Sunrise: ₹1,23,456 from Asha Rao. Open DwellDesk to confirm or reject it.',
    );
    expect(read('dd_cash_handover', { pg, count: 1, amount: 900_000 })).toContain(
      '1 payment, ₹9,000 in all',
    );
    expect(read('dd_rate_waiting', { pg, name, amount: 850_000 })).toContain(
      'joined at ₹8,500 a month',
    );
    expect(read('dd_notice_waiting', { pg, name, date: '2027-01-31' })).toMatch(
      /leave on 31 Jan 2027/,
    );
    expect(read('dd_complaint_new', { pg, name, category: 'plumbing' })).toContain(
      'Water / plumbing, from Asha Rao',
    );
  });
  it('removes line breaks, which Meta refuses', () => {
    expect(
      alertMessage('dd_payment_waiting', { pg: 'A\n B', name: 'C\t D', amount: 100 })?.values,
    ).toEqual(['A B', '₹1', 'C D']);
  });
  it('is null for missing values or an unknown template', () => {
    expect(alertMessage('dd_payment_waiting', { pg: 'A', amount: 100 })).toBeNull();
    expect(alertMessage('hello_world', { pg: 'A' })).toBeNull();
  });
});

describe('TEMPLATES', () => {
  it.each(Object.keys(TEMPLATES) as TemplateName[])('%s meets Meta’s rules', (name) => {
    const { body, example } = TEMPLATES[name];
    const used = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    expect(used).toEqual(example.map((_, i) => i + 1));
    expect(body).not.toMatch(/^\{\{|\}\}$/);
    expect(body.length).toBeLessThanOrEqual(1024);
  });
});
