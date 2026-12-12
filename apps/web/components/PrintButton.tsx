'use client';

import { SecondaryButton } from '@dwelldesk/ui';

export function PrintButton() {
  return (
    <div className="print:hidden">
      <SecondaryButton className="w-full" onClick={() => window.print()}>
        Print or save as PDF
      </SecondaryButton>
    </div>
  );
}
