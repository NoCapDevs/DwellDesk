import type { PostgrestError } from '@supabase/supabase-js';
import type { z } from 'zod';

/** Typed result for every server action: `{ code, message }` errors in plain English. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string }; fieldErrors?: Record<string, string> };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });

export function fail(
  code: string,
  message: string,
  fieldErrors?: Record<string, string>,
): ActionResult<never> {
  return fieldErrors
    ? { ok: false, error: { code, message }, fieldErrors }
    : { ok: false, error: { code, message } };
}

export function fromZod(error: z.ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    fieldErrors[key] ??= issue.message;
  }
  return fail('invalid_input', 'Please check the highlighted fields.', fieldErrors);
}

/**
 * Database errors → plain words. Our SQL functions raise user-facing messages with codes
 * 22023 / P0002 / 23505 / 23P01; everything else gets a safe generic message (no internals leak).
 */
export function fromDb(error: PostgrestError): ActionResult<never> {
  switch (error.code) {
    case '22023':
    case 'P0002':
    case '55000': // not allowed in this state, e.g. changing the layout of a live PG
    case '23P01': // overlapping bed stays; our functions raise a plain message
      return fail(error.code, error.message);
    case '23505':
      return fail(
        'duplicate',
        error.message.startsWith('duplicate key') ? 'That already exists.' : error.message,
      );
    case '42501':
      return fail('forbidden', "You don't have access to do that.");
    case '23514':
      return fail('invalid_input', 'Please check the details and try again.');
    default:
      console.error(JSON.stringify({ msg: 'db.error', code: error.code }));
      return fail('server_error', 'Something went wrong. Please try again.');
  }
}

/** Read a FormData into a plain object for Zod. */
export function formObject(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (key.endsWith('[]')) {
      const k = key.slice(0, -2);
      out[k] = [...((out[k] as unknown[] | undefined) ?? []), value];
    } else {
      out[key] = value;
    }
  }
  return out;
}
