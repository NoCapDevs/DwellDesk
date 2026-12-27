/**
 * Shrinks a photo on the phone (max 1600 px, JPEG) so it sends fast on slow networks. Drawing to a
 * canvas also turns it upright and drops its metadata; the server strips it again either way.
 * A long screenshot keeps its width, so the amount stays readable.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const img = await createImageBitmap(file);
    const long = Math.max(img.width, img.height) > 2.5 * Math.min(img.width, img.height);
    const scale = Math.min(1, long ? 1080 / img.width : 1600 / Math.max(img.width, img.height));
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
