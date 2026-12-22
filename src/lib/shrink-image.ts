// Turns any photo the browser can open into a JPG that suits an email: at most 1200 px wide (sharp on phones, quick to load).
// WebP and very large photos would otherwise fail or load slowly in some mail apps.
export const EMAIL_IMAGE_WIDTH = 1200;

export function fitWidth(width: number, height: number, max = EMAIL_IMAGE_WIDTH) {
  const scale = Math.min(1, max / width);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function shrinkForEmail(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const size = fitWidth(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width; canvas.height = size.height;
  const context = canvas.getContext('2d')!;
  // JPG has no transparency; without this, see-through logos would turn black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('image')), 'image/jpeg', 0.85));
}
