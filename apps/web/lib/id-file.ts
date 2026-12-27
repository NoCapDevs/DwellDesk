import { sanitizeIdFile, type IdFileType, type SanitizeResult } from '@dwelldesk/core';

/** Checks for ID photos (roadmap 1.8) and payment screenshots, in one place. */
type Problem = Exclude<SanitizeResult, { ok: true }>['reason'];
const ERRORS: Record<'idFile' | 'proof', Record<Problem, string>> = {
  idFile: {
    empty: 'Add a photo of your ID.',
    too_large: 'The file is over 5 MB. Take a photo instead.',
    unsupported: 'Use a photo (JPG or PNG) or a PDF.',
    damaged: 'That file could not be read. Take a new photo.',
  },
  proof: {
    empty: 'Attach the screenshot of your payment.',
    too_large: 'The picture is over 5 MB. Take a new screenshot.',
    unsupported: 'Use a screenshot (JPG or PNG).',
    damaged: 'That picture could not be read. Take a new screenshot.',
  },
};
const TYPES: Record<'idFile' | 'proof', readonly IdFileType[]> = {
  idFile: ['jpeg', 'png', 'pdf'],
  proof: ['jpeg', 'png'],
};

export type CleanIdFile = Extract<SanitizeResult, { ok: true }>;

/** Reads the file from the form, checks it and strips its metadata. */
export async function readIdFile(
  form: FormData,
  field: 'idFile' | 'proof' = 'idFile',
): Promise<{ ok: true; file: CleanIdFile } | { ok: false; message: string }> {
  const errors = ERRORS[field];
  const file = form.get(field);
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, message: errors.empty };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: errors.too_large };
  const result = sanitizeIdFile(new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return { ok: false, message: errors[result.reason] };
  if (!TYPES[field].includes(result.type)) return { ok: false, message: errors.unsupported };
  return { ok: true, file: result };
}
