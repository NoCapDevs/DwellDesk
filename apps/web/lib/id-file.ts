import { sanitizeIdFile, type SanitizeResult } from '@dwelldesk/core';

/** ID photo checks shared by the joining link and the residents' link (roadmap 1.8). */
const FILE_ERRORS: Record<Exclude<SanitizeResult, { ok: true }>['reason'], string> = {
  empty: 'Add a photo of your ID.',
  too_large: 'The file is over 5 MB. Take a photo instead.',
  unsupported: 'Use a photo (JPG or PNG) or a PDF.',
  damaged: 'That file could not be read. Take a new photo.',
};

export type CleanIdFile = Extract<SanitizeResult, { ok: true }>;

/** Reads `idFile` from the form, re-encodes it and strips metadata. */
export async function readIdFile(
  form: FormData,
): Promise<{ ok: true; file: CleanIdFile } | { ok: false; message: string }> {
  const file = form.get('idFile');
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, message: FILE_ERRORS.empty };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: FILE_ERRORS.too_large };
  const result = sanitizeIdFile(new Uint8Array(await file.arrayBuffer()));
  return result.ok
    ? { ok: true, file: result }
    : { ok: false, message: FILE_ERRORS[result.reason] };
}
