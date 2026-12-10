import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

/** Form fields: 16px+ text, 48px tall, label always visible, error tied to the input. */
const inputClass =
  'min-h-12 w-full rounded-xl border bg-surface px-3 text-lg outline-none focus:border-brand-700';

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  name: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  leading?: ReactNode;
}

export function TextField({ label, hint, error, leading, ...input }: FieldProps) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-base font-semibold">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mb-1 text-sm text-ink-muted">
          {hint}
        </p>
      )}
      <div className="flex items-center gap-2">
        {leading && <span className="text-lg text-ink-muted">{leading}</span>}
        <input
          id={id}
          {...input}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`${inputClass} ${error ? 'border-danger' : 'border-line'}`}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-base text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export interface Choice {
  value: string;
  label: string;
  hint?: string;
}

/** Big tappable radio cards; used instead of <select> for short choices. */
export function ChoiceGroup({
  name,
  legend,
  choices,
  defaultValue,
  error,
  multiple = false,
  defaultValues,
}: {
  name: string;
  legend: string;
  choices: readonly Choice[];
  defaultValue?: string | null | undefined;
  defaultValues?: readonly string[];
  error?: string | undefined;
  multiple?: boolean;
}) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-2 text-base font-semibold">{legend}</legend>
      <div className="space-y-2">
        {choices.map((c) => (
          <label
            key={c.value}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-3 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-100"
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={multiple ? `${name}[]` : name}
              value={c.value}
              defaultChecked={
                multiple ? defaultValues?.includes(c.value) : defaultValue === c.value
              }
              className="mt-1 h-5 w-5 accent-brand-700"
            />
            <span>
              <span className="block text-base font-semibold">{c.label}</span>
              {c.hint && <span className="block text-sm text-ink-muted">{c.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-base text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-danger">
      {message}
    </p>
  );
}
