'use client';

import { startTransition, useActionState, useRef, useState } from 'react';
import { Card, PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ID_TYPES } from '@/lib/joining';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

/**
 * Shrinks a photo on the phone (max 1600 px, JPEG) so it sends fast on slow networks. Drawing to a
 * canvas also drops the photo's metadata; the server strips it again either way.
 */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ?? file;
  } catch {
    return file;
  }
}

export async function send(form: HTMLFormElement, dispatch: (f: FormData) => void) {
  const data = new FormData(form);
  const file = data.get('idFile');
  if (file instanceof File && file.size > 0) data.set('idFile', await shrink(file), 'id.jpg');
  startTransition(() => dispatch(data));
}

export function IdFields({ error }: { error?: string | undefined }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-1 text-base font-semibold">Which ID?</legend>
        <div className="grid grid-cols-2 gap-2">
          {ID_TYPES.map(([value, label]) => (
            <label
              key={value}
              className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line px-2 text-center text-base font-semibold has-checked:border-ink has-checked:bg-primary-tint"
            >
              <input
                type="radio"
                name="docType"
                value={value}
                defaultChecked={value === 'aadhaar'}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="mb-1 block text-base font-semibold">Photo of your ID</span>
        <span className="mb-2 block text-sm text-ink-muted">
          One clear photo or a PDF. Don&apos;t type your ID number anywhere.
        </span>
        <input
          type="file"
          name="idFile"
          accept="image/jpeg,image/png,application/pdf"
          onChange={(e) => setPicked(e.target.files?.[0]?.name ?? null)}
          className="block w-full text-base file:mr-3 file:min-h-12 file:rounded-xl file:border-0 file:bg-primary-tint file:px-4 file:font-semibold file:text-ink"
        />
        {picked && <span className="mt-1 block text-sm text-ink-muted">Chosen: {picked}</span>}
        {error && <span className="mt-1 block text-base text-danger">{error}</span>}
      </label>
    </div>
  );
}

export function JoinForm({
  token,
  houseRules,
  notice,
  action,
}: {
  token: string;
  houseRules: string | null;
  notice: readonly string[];
  action: Action;
}) {
  const [state, dispatch, pending] = useActionState<State, FormData>(action, null);
  const [step, setStep] = useState(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  const next = () => {
    const f = formRef.current;
    if (!f) return;
    const data = new FormData(f);
    if (
      step === 1 &&
      (!String(data.get('name') ?? '').trim() ||
        String(data.get('phone') ?? '').replace(/\D/g, '').length < 10)
    )
      return setStepError('Enter your name and 10-digit mobile number.');
    if (
      step === 2 &&
      !(data.get('idFile') instanceof File && (data.get('idFile') as File).size > 0)
    )
      return setStepError('Add a photo of your ID.');
    setStepError(null);
    setStep(step + 1);
  };

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send(e.currentTarget, dispatch);
      }}
      className="space-y-4"
    >
      <input type="hidden" name="token" value={token} />
      <p className="text-base font-semibold text-ink-muted" aria-live="polite">
        Step {step} of 3
      </p>

      <div className={step === 1 ? 'space-y-4' : 'hidden'}>
        <h2 className="text-xl font-bold">Your details</h2>
        <TextField name="name" label="Full name" autoComplete="name" error={fe?.name} />
        <TextField
          name="phone"
          label="Mobile number"
          type="tel"
          inputMode="numeric"
          leading="+91"
          placeholder="98765 43210"
          autoComplete="tel-national"
          error={fe?.phone}
        />
        <TextField
          name="email"
          label="Email (optional)"
          type="email"
          autoComplete="email"
          error={fe?.email}
        />
      </div>

      <div className={step === 2 ? 'space-y-4' : 'hidden'}>
        <h2 className="text-xl font-bold">Your ID</h2>
        <IdFields error={fe?.idFile} />
      </div>

      <div className={step === 3 ? 'space-y-4' : 'hidden'}>
        <h2 className="text-xl font-bold">Agree</h2>
        <Card className="space-y-2">
          <p className="text-base font-semibold">How your details are used</p>
          <ul className="list-disc space-y-1 pl-5 text-base">
            {notice.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
        {houseRules && (
          <Card className="space-y-2">
            <p className="text-base font-semibold">House rules</p>
            <p className="whitespace-pre-line text-base">{houseRules}</p>
          </Card>
        )}
        <label className="flex min-h-12 items-start gap-3 text-base">
          <input type="checkbox" name="accepted" value="yes" className="mt-1 h-6 w-6 shrink-0" />
          <span>
            I agree to how my details are used{houseRules ? ' and to the house rules' : ''}.
          </span>
        </label>
        {fe?.accepted && <p className="text-base text-danger">{fe.accepted}</p>}
      </div>

      <FormError message={stepError ?? (state && !state.ok && !fe ? state.error.message : null)} />
      {state && !state.ok && fe && step === 3 && (fe.name || fe.phone || fe.email || fe.idFile) && (
        <p className="text-base text-danger">Please go back and check the highlighted fields.</p>
      )}

      <div className="grid grid-cols-[auto_1fr] gap-2">
        {step > 1 ? (
          <SecondaryButton onClick={() => setStep(step - 1)} disabled={pending}>
            Back
          </SecondaryButton>
        ) : (
          <span />
        )}
        {step < 3 ? (
          <PrimaryButton onClick={next}>Next</PrimaryButton>
        ) : (
          <PrimaryButton type="submit" disabled={pending}>
            {pending ? 'Sending…' : 'Send to my PG'}
          </PrimaryButton>
        )}
      </div>
    </form>
  );
}

/** After the owner asked for a new ID (or the first upload failed). */
export function ReuploadForm({
  token,
  reason,
  action,
}: {
  token: string;
  reason: string | null;
  action: Action;
}) {
  const [state, dispatch, pending] = useActionState<State, FormData>(action, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send(e.currentTarget, dispatch);
      }}
      className="space-y-4"
    >
      <input type="hidden" name="token" value={token} />
      <Card className="space-y-1">
        <p className="text-lg font-bold">Please send your ID again</p>
        {reason && <p className="text-base">Your PG says: {reason}</p>}
      </Card>
      <IdFields error={fe?.idFile} />
      <FormError message={state && !state.ok && !fe ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send ID'}
      </PrimaryButton>
    </form>
  );
}
