'use client';

import { useEffect } from 'react';

/**
 * Opens a button's code with a full page load. After signing in, the app would otherwise show the
 * right page while the address stayed at `/w/<code>`, where its forms have nowhere to go.
 */
export function OpenCode({ code }: { code: string }) {
  const href = `/w/${code}`;
  useEffect(() => window.location.replace(href), [href]);
  return (
    <a href={href} className="inline-flex min-h-tap items-center font-semibold text-primary">
      Open it
    </a>
  );
}
