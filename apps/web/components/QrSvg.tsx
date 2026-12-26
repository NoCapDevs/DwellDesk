import { useMemo } from 'react';
import { encodeQr, qrSvgPath } from '@dwelldesk/core';

/** A QR code drawn in the app; the text goes to no outside service. */
export function QrSvg({ text, label }: { text: string; label: string }) {
  const code = useMemo(() => encodeQr(text), [text]);
  return (
    <svg
      viewBox={`0 0 ${code.size + 8} ${code.size + 8}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="h-full w-full"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={qrSvgPath(code)} fill="#16181D" />
    </svg>
  );
}
