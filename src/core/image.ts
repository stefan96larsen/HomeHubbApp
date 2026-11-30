/**
 * Shrinks a camera photo before upload: ≤ 1600 px on the long side, JPEG.
 * Receipts stay readable, the upload stays small (≈ 0.3–1 MB) even on mobile data.
 * Uses the browser's image decoder, which also applies the photo's EXIF rotation.
 */
const MAX_SIDE = 1600
const QUALITY = 0.8

async function decode(file: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // Older Safari: fall back to an <img>.
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

async function draw(file: Blob, maxSide: number): Promise<HTMLCanvasElement> {
  const image = await decode(file)
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Kunne ikke behandle billedet.')
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function shrinkImage(file: Blob): Promise<string> {
  return (await draw(file, MAX_SIDE)).toDataURL('image/jpeg', QUALITY)
}

/** A smaller JPEG to keep (e.g. a receipt photo for 30 days). */
export async function shrinkToBlob(file: Blob, maxSide: number, quality: number): Promise<Blob> {
  const canvas = await draw(file, maxSide)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Kunne ikke behandle billedet.'))), 'image/jpeg', quality),
  )
}

/** A data URI (as sent to the readers) back to a Blob. */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}
