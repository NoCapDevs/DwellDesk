'use client';

import { startTransition, type FormHTMLAttributes, type ReactNode } from 'react';

/**
 * A form that runs a `useActionState` action WITHOUT React's automatic reset, so a failed
 * submit keeps everything the user typed (important on slow phones and long forms).
 */
export function ActionForm({
  action,
  children,
  ...rest
}: Omit<FormHTMLAttributes<HTMLFormElement>, 'action' | 'onSubmit'> & {
  action: (data: FormData) => void;
  children: ReactNode;
}) {
  return (
    <form
      {...rest}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
    >
      {children}
    </form>
  );
}
