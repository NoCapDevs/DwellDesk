'use client';

import { useActionState, useRef, useState } from 'react';
import { Card, PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { IdFields, send } from '@/components/JoinForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { WHATSAPP_BOX } from '@/lib/privacy-notice';
import { RELATIONS, type LinkView } from '@/lib/residents';
import { submitClaim } from '@/lib/residents-actions';

type State = ActionResult | null;

const STEPS = ['Your room', 'About you', 'Family', 'ID', 'Rules'] as const;
/** Which step each field lives on, to jump back to an error. */
const FIELD_STEP: Record<string, number> = {
  bedId: 0,
  name: 1,
  phone: 1,
  work: 1,
  homeTown: 1,
  familyName: 2,
  relation: 2,
  familyPhone: 2,
  docType: 3,
  idFile: 3,
  agree: 4,
  consent: 4,
};

type Action = (prev: State, form: FormData) => Promise<State>;

/**
 * The links' form, one short step at a time (V4 prototype). The residents' link starts with
 * "Your room"; a bed link's room is fixed, so it starts at "About you".
 */
export function ResidentForm({
  token,
  view,
  notice,
  defaultName,
  defaultPhone = '',
  action = submitClaim,
  submitLabel = 'Send to my warden',
}: {
  token: string;
  view: Pick<LinkView, 'pg_name' | 'house_rules' | 'notice_days'> & { floors?: LinkView['floors'] };
  notice: readonly string[];
  defaultName: string;
  defaultPhone?: string;
  action?: Action;
  submitLabel?: string;
}) {
  const [state, dispatch, pending] = useActionState<State, FormData>(action, null);
  const firstStep = view.floors ? 0 : 1;
  const shown = STEPS.slice(firstStep);
  const [step, setStep] = useState(firstStep);
  const [floor, setFloor] = useState(0);
  const [bed, setBed] = useState<{ id: string; label: string } | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  // A server error sends them to the step where it can be fixed.
  const [seen, setSeen] = useState<State>(null);
  if (state !== seen) {
    setSeen(state);
    const first = fe && Object.keys(fe).find((k) => k in FIELD_STEP);
    if (first) setStep(FIELD_STEP[first]!);
  }

  const next = () => {
    const data = new FormData(formRef.current!);
    const text = (k: string) => String(data.get(k) ?? '').trim();
    const digits = (k: string) => text(k).replace(/\D/g, '');
    if (step === 0 && !bed) return setStepError('Pick your room, then your bed.');
    if (step === 1 && (!text('name') || digits('phone').length < 10))
      return setStepError('Enter your name and 10-digit mobile number.');
    if (step === 2 && (!text('familyName') || digits('familyPhone').length < 10))
      return setStepError('Enter their name and 10-digit mobile number.');
    if (
      step === 3 &&
      !(data.get('idFile') instanceof File && (data.get('idFile') as File).size > 0)
    )
      return setStepError('Add a photo of your ID.');
    setStepError(null);
    setStep((s) => s + 1);
    window.scrollTo(0, 0);
  };

  const f = view.floors?.[floor];
  return (
    <form
      ref={formRef}
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (step < STEPS.length - 1) return next();
        void send(e.currentTarget, dispatch);
      }}
    >
      <input type="hidden" name="token" value={token} />
      {view.floors && <input type="hidden" name="bedId" value={bed?.id ?? ''} />}
      <ol
        className="flex gap-1.5"
        aria-label={`Step ${step - firstStep + 1} of ${shown.length}: ${STEPS[step]}`}
      >
        {shown.map((s, j) => {
          const i = j + firstStep;
          return (
            <li key={s} className="flex-1">
              <span
                className={`block h-1.5 rounded-full ${i <= step ? 'bg-primary' : 'bg-line'}`}
              />
              <span
                className={`mt-1 block truncate text-xs ${i === step ? 'font-semibold text-ink' : 'text-ink-muted'}`}
              >
                {s}
              </span>
            </li>
          );
        })}
      </ol>

      {view.floors && (
        <section hidden={step !== 0} className="space-y-4">
          <h1 className="text-[1.75rem] font-bold leading-tight">Where do you stay?</h1>
          <p className="text-base text-ink-muted">
            Pick your room, then your bed. Ask your roommate if you’re not sure which bed is A or B.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Floor">
            {view.floors.map((fl, i) => (
              <button
                key={fl.name}
                type="button"
                aria-pressed={i === floor}
                onClick={() => setFloor(i)}
                className="min-h-11 rounded-full border border-line-strong bg-surface px-4 text-base font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
              >
                {fl.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3">
            {f?.rooms.map((r) => (
              <div key={r.name} className="rounded-card border border-line bg-surface p-3">
                <b className="block font-display text-lg">{r.name}</b>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(r.beds ?? []).map((b) => {
                    const on = bed?.id === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={b.taken}
                        aria-pressed={b.taken ? undefined : on}
                        aria-label={`Room ${r.name}, bed ${b.label}${b.taken ? ', taken' : ''}`}
                        onClick={() => setBed({ id: b.id, label: `${r.name}-${b.label}` })}
                        className="flex min-h-11 min-w-11 flex-col items-center justify-center rounded-md border border-line-strong bg-surface px-2 text-base font-bold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white disabled:border-dashed disabled:bg-surface-2 disabled:text-ink-faint"
                      >
                        {b.label}
                        {b.taken && <small className="text-[0.65rem] font-normal">taken</small>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {bed && (
            <p className="rounded-card bg-ok-tint p-3 text-base font-semibold text-ok">
              ✓ Room {bed.label}
            </p>
          )}
          <FormError message={fe?.bedId} />
        </section>
      )}

      <section hidden={step !== 1} className="space-y-4">
        <h1 className="text-[1.75rem] font-bold leading-tight">About you</h1>
        <TextField
          name="name"
          label="Full name"
          autoComplete="name"
          defaultValue={defaultName}
          error={fe?.name}
        />
        <TextField
          name="phone"
          label="Mobile number"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          leading="+91"
          placeholder="98765 43210"
          defaultValue={defaultPhone.replace(/^\+91/, '')}
          error={fe?.phone}
        />
        <TextField
          name="work"
          label="College or company"
          placeholder="e.g. Infosys, Hinjewadi"
          error={fe?.work}
        />
        <TextField
          name="homeTown"
          label="Home town"
          hint="Optional"
          placeholder="e.g. Nagpur"
          error={fe?.homeTown}
        />
      </section>

      <section hidden={step !== 2} className="space-y-4">
        <h1 className="text-[1.75rem] font-bold leading-tight">Someone we can call</h1>
        <p className="text-base text-ink-muted">
          Only for emergencies. Your PG sees this, nobody else.
        </p>
        <TextField name="familyName" label="Their name" error={fe?.familyName} />
        <fieldset>
          <legend className="mb-2 text-base font-semibold">They are your</legend>
          <div className="flex flex-wrap gap-2">
            {RELATIONS.map((r, i) => (
              <label
                key={r}
                className="flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-4 text-base font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white"
              >
                <input
                  type="radio"
                  name="relation"
                  value={r}
                  defaultChecked={i === 0}
                  className="sr-only"
                />
                {r}
              </label>
            ))}
          </div>
        </fieldset>
        <TextField
          name="familyPhone"
          label="Their mobile"
          type="tel"
          inputMode="numeric"
          leading="+91"
          error={fe?.familyPhone}
        />
      </section>

      <section hidden={step !== 3} className="space-y-4">
        <h1 className="text-[1.75rem] font-bold leading-tight">Your ID</h1>
        <p className="text-base text-ink-muted">
          A clear photo of the front. We keep the photo only, never the number.
        </p>
        <IdFields error={fe?.idFile} />
      </section>

      <section hidden={step !== 4} className="space-y-4">
        <h1 className="text-[1.75rem] font-bold leading-tight">House rules</h1>
        <Card className="space-y-2">
          {view.house_rules && <p className="whitespace-pre-line text-base">{view.house_rules}</p>}
          <p className="text-base">{view.notice_days} days’ notice before moving out.</p>
        </Card>
        <details className="rounded-card bg-surface-2 p-3 text-base">
          <summary className="min-h-tap cursor-pointer font-semibold">
            How your details are kept
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-muted">
            {notice.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
        <label className="flex items-start gap-3 text-base">
          <input
            type="checkbox"
            name="agree"
            value="yes"
            className="mt-1 h-5 w-5 shrink-0 accent-ink"
          />
          <span>I agree to {view.pg_name}’s house rules.</span>
        </label>
        <label className="flex items-start gap-3 text-base">
          <input
            type="checkbox"
            name="consent"
            value="yes"
            className="mt-1 h-5 w-5 shrink-0 accent-ink"
          />
          <span>
            {view.pg_name} can keep my details and ID photo while I stay, as described above.
            They’re never shared with another PG.
          </span>
        </label>
        <FormError message={fe?.agree ?? fe?.consent} />
        <label className="flex items-start gap-3 border-t border-line pt-4 text-base">
          <input
            type="checkbox"
            name="whatsapp"
            value="yes"
            className="mt-1 h-5 w-5 shrink-0 accent-ink"
          />
          <span>
            {WHATSAPP_BOX}.{' '}
            <span className="text-ink-muted">Optional. You can stop them any time.</span>
          </span>
        </label>
      </section>

      <FormError message={stepError ?? (state && !state.ok && !fe ? state.error.message : null)} />
      <div className="flex gap-2">
        {step > firstStep && (
          <SecondaryButton
            type="button"
            onClick={() => setStep((s) => s - 1)}
            className="min-h-12 px-5"
          >
            Back
          </SecondaryButton>
        )}
        <PrimaryButton type="submit" disabled={pending} className="flex-1">
          {step < STEPS.length - 1 ? 'Continue' : pending ? 'Sending…' : submitLabel}
        </PrimaryButton>
      </div>
    </form>
  );
}
