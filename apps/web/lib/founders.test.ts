import { describe, expect, it } from 'vitest';
import {
  figureNames,
  foundersHref,
  founderQuery,
  MESSAGE_TYPES,
  reasonText,
  waited,
} from './founders';
import { TEMPLATES } from './wa/templates';

describe('the founder page', () => {
  it('has words for every message we send', () => {
    for (const name of Object.keys(TEMPLATES)) expect(MESSAGE_TYPES[name]).toBeTruthy();
  });

  it('says why in plain words', () => {
    expect(reasonText('131026')).toBe('This number can’t get WhatsApp messages');
    expect(reasonText('503')).toBe('Meta had a problem');
    expect(reasonText('999999')).toBe('Meta refused it (code 999999)');
    expect(reasonText('constructor')).toBe('Meta refused it (code constructor)');
  });

  it('names the figures that differ, each once', () => {
    expect(figureNames(['each', 'rates', 'residents', 'odd'])).toBe(
      'What a resident owes, New residents to approve, odd',
    );
  });

  it('ignores odd filters', () => {
    expect(
      founderQuery({ tab: 'x', day: '2026-02-31', type: 'toString', page: '-1', pg: [' a ', 'b'] }),
    ).toEqual({ tab: 'failed', pg: 'a', day: '', type: '', page: 1 });
    expect(founderQuery({ tab: 'pgs', day: '2026-12-26', type: 'rent_due', page: '3' })).toEqual({
      ...{ tab: 'pgs', pg: '', day: '2026-12-26', type: 'rent_due', page: 3 },
    });
  });

  it('keeps the filters in links', () => {
    expect(foundersHref({ tab: 'failed', page: 1 })).toBe('/founders');
    expect(foundersHref({ pg: 'A & B', type: 'rent_due', page: 2 })).toBe(
      '/founders?pg=A+%26+B&type=rent_due&page=2',
    );
  });

  it('says how long something has waited', () => {
    const at = Date.parse('2026-12-26T10:00:00Z');
    expect(waited('2026-12-26T09:57:30Z', at)).toBe('2 min');
    expect(waited('2026-12-25T11:00:00Z', at)).toBe('23 h');
    expect(waited('2026-12-22T10:00:00Z', at)).toBe('4 days');
    expect(waited('2026-12-26T10:00:05Z', at)).toBe('0 min');
  });
});
