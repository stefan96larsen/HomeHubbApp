/**
 * Shrinks a camera photo before upload: ≤ 1600 px on the long side, JPEG.
 * Receipts stay readable, the upload stays small (≈ 0.3–1 MB) even on mobile data.
 * Uses the browser's image decoder, which also applies the photo's EXIF rotation.
 * Receipts go through `scanReceipt` (crop, straighten, even light) instead.
 */
import { detectPaper, enhance, quadSize, warpGray, type Pixels, type Quad } from './scan'

const MAX_SIDE = 1600
const QUALITY = 0.8

type Decoded = CanvasImageSource & { width: number; height: number }

async function decode(file: Blob): Promise<Decoded> {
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

function drawImage(image: Decoded, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Kunne ikke behandle billedet.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function draw(file: Blob, maxSide: number): Promise<HTMLCanvasElement> {
  return drawImage(await decode(file), maxSide)
}

function pixels(canvas: HTMLCanvasElement): Pixels {
  const data = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data
  return { width: canvas.width, height: canvas.height, data }
}

/** Safari refuses canvases above ~16.7 M pixels; stay well below. */
const MAX_CANVAS_SIDE = 4096

/**
 * A receipt photo as a "scan": the paper found, straightened, cropped, shadows removed and contrast
 * raised (see core/scan.ts for what was measured). When the paper can't be found with confidence the
 * photo is only shrunk, exactly as before, so it is never worse than an ordinary photo.
 */
export async function scanReceipt(file: Blob): Promise<string> {
  const image = await decode(file)
  try {
    try {
      const scanned = scanImage(image)
      if (scanned) return scanned
    } catch {
      // Fall back to the plain photo below.
    }
    return drawImage(image, MAX_SIDE).toDataURL('image/jpeg', QUALITY)
  } finally {
    if (image instanceof ImageBitmap) image.close()
  }
}

function scanImage(image: Decoded): string | null {
  const thumb = drawImage(image, 320)
  const quad = detectPaper(pixels(thumb))
  if (!quad) return null
  // Corners in full-photo pixels, and the size of the straightened paper (≤ MAX_SIDE on its long side).
  const k = image.width / thumb.width
  const full = quad.map(([x, y]) => [x * k, y * k]) as Quad
  const size = quadSize(full)
  const s = Math.min(1, MAX_SIDE / Math.max(size.width, size.height))
  const outW = Math.max(1, Math.round(size.width * s))
  const outH = Math.max(1, Math.round(size.height * s))
  // Draw the photo at about the output scale so the warp samples ~1:1 (the browser does the big shrink well).
  const srcSide = Math.min(MAX_CANVAS_SIDE, Math.max(image.width, image.height) * Math.min(1, s * 1.25))
  const src = drawImage(image, srcSide)
  const ks = src.width / image.width
  const gray = enhance(warpGray(pixels(src), full.map(([x, y]) => [x * ks, y * ks]) as Quad, outW, outH))
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const ctx = out.getContext('2d')
  if (!ctx) return null
  const rgba = ctx.createImageData(outW, outH)
  for (let i = 0; i < gray.length; i++) {
    rgba.data[i * 4] = rgba.data[i * 4 + 1] = rgba.data[i * 4 + 2] = gray[i]
    rgba.data[i * 4 + 3] = 255
  }
  ctx.putImageData(rgba, 0, 0)
  return out.toDataURL('image/jpeg', QUALITY)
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
