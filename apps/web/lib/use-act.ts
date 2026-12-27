'use client';

import { useState, useTransition } from 'react';
import { useToast } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';

/** Runs a server action from a button: busy while it runs, a toast when done, the error in place. */
export function useAct() {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const act = <T>(run: () => Promise<ActionResult<T>>, done: string, then?: (data: T) => void) =>
    start(async () => {
      setError(null);
      let r: ActionResult<T>;
      try {
        r = await run();
      } catch {
        return setError('That didn’t go through. Check your internet and try again.');
      }
      if (!r.ok) return setError(r.error.message);
      toast(done);
      then?.(r.data);
    });
  return { busy, error, setError, act };
}
