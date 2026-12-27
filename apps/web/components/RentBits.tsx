import type { ReactNode } from 'react';
import { StatusPill } from '@dwelldesk/ui';
import { inr, STATE, type BillState } from '@/lib/rent-words';

/** Small pieces shared by the owner's, the warden's and the resident's rent screens. */
export function BillPill({ state }: { state: BillState }) {
  return <StatusPill tone={STATE[state].tone}>{STATE[state].label}</StatusPill>;
}

export type Row = [label: string, value: string, style?: 'total' | 'struck'];
/** Label on the left, amount or time on the right. */
export function Rows({ rows, label }: { rows: Row[]; label?: string }) {
  return (
    <dl aria-label={label} className="text-base">
      {rows.map(([k, v, style], i) => (
        <div
          key={i}
          className={`flex items-baseline justify-between gap-3 py-1 ${
            style === 'total' ? 'mt-1 border-t border-line pt-2 font-bold' : ''
          } ${style === 'struck' ? 'text-ink-muted line-through' : ''}`}
        >
          <dt className="min-w-0">{k}</dt>
          <dd className="num shrink-0 text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What makes up a bill, what is already approved, and what is left. */
export function billRows(b: {
  lines: { kind?: string; description: string; amount: number; cancelled: boolean }[];
  total: number;
  paid: number;
}): Row[] {
  // A line that was cancelled and the line that cancels it say nothing new: leave both out.
  const rows = b.lines
    .filter((l) => !l.cancelled && l.amount > 0)
    .map((l): Row => [l.description, inr(l.amount)]);
  if (b.paid > 0) rows.push(['Already approved', `−${inr(b.paid)}`]);
  rows.push([b.paid > 0 ? 'Left to pay' : 'Total bill', inr(b.total - b.paid), 'total']);
  return rows;
}

const TONES = {
  good: 'bg-ok-tint text-ok',
  info: 'bg-info-tint text-info',
  warn: 'bg-notice-tint text-notice',
  bad: 'bg-danger-tint text-danger',
};
export function Notice({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <div className={`rounded-xl p-3 text-base ${TONES[tone]}`}>{children}</div>;
}

/** Steps with their times. */
export function Steps({
  steps,
}: {
  steps: { title: string; sub: string; state: 'done' | 'now' | 'bad' | 'next' }[];
}) {
  const dot = {
    done: 'bg-ok',
    now: 'bg-info',
    bad: 'bg-danger',
    next: 'border-2 border-line-strong bg-surface',
  };
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${dot[s.state]}`} />
          <span>
            <b className="block text-base">{s.title}</b>
            <span className="block text-sm text-ink-muted">{s.sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Two or three choices side by side. */
export function Segments<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-base font-semibold">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        {options.map(([v, label]) => (
          <label
            key={v}
            className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line bg-surface px-2 text-center text-base font-semibold has-checked:border-ink has-checked:bg-primary-tint has-focus-visible:outline-3 has-focus-visible:outline-primary-hi"
          >
            <input
              type="radio"
              name={name}
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** "Collected / To approve / Not paid", as one bar. The words and amounts stand next to it. */
export function MoneyBar({
  billed,
  collected,
  waiting,
}: {
  billed: number;
  collected: number;
  waiting: number;
}) {
  const share = (n: number) => `${billed ? (n / billed) * 100 : 0}%`;
  return (
    <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-due-tint">
      <span className="bg-ok" style={{ width: share(collected) }} />
      <span className="bg-mustard" style={{ width: share(waiting) }} />
    </div>
  );
}
