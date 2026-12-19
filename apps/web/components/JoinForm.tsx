'use client';

import { startTransition, useActionState, useState } from 'react';
import { Card, PrimaryButton } from '@dwelldesk/ui';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ID_TYPES } from '@/lib/joining';

type State = ActionResult | null;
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

/** When the first ID upload did not arrive. */
export function ReuploadForm({
  token,
  reason,
  action,
}: {
  token: string;
  reason: string;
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
        <p className="text-base">{reason}</p>
      </Card>
      <IdFields error={fe?.idFile} />
      <FormError message={state && !state.ok && !fe ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send ID'}
      </PrimaryButton>
    </form>
  );
}
