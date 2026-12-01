/**
 * Shrinks a camera photo before upload: ≤ 1600 px on the long side, JPEG.
 * Receipts stay readable, the upload stays small (≈ 0.3–1 MB) even on mobile data.
 * Uses the browser's image decoder, which also applies the photo's EXIF rotation.
 * Receipts go through `scanReceipt` (crop, straighten, even light) instead.
 */
import { detectPaper, enhance, quadSize, warpGray, type Quad } from './scan'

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
    const plain = drawImage(image, MAX_SIDE)
    const url = plain.toDataURL('image/jpeg', QUALITY)
    plain.width = plain.height = 0
    return url
  } finally {
    // Not `instanceof ImageBitmap`: that global is missing in the old Safari the <img> fallback is for.
    if ('close' in image && typeof image.close === 'function') image.close()
  }
}

function scanImage(image: Decoded): string | null {
  const canvases: HTMLCanvasElement[] = []
  const canvas = (w: number, h: number) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    canvases.push(c)
    return c
  }
  try {
    const thumbScale = Math.min(1, 320 / Math.max(image.width, image.height))
    const thumb = canvas(Math.max(1, Math.round(image.width * thumbScale)), Math.max(1, Math.round(image.height * thumbScale)))
    const tctx = thumb.getContext('2d', { willReadFrequently: true })
    if (!tctx) return null
    tctx.imageSmoothingQuality = 'high'
    tctx.drawImage(image, 0, 0, thumb.width, thumb.height)
    const quad = detectPaper(tctx.getImageData(0, 0, thumb.width, thumb.height))
    if (!quad) return null

    // Corners in photo pixels, and the size of the straightened paper (≤ MAX_SIDE on its long side).
    const k = image.width / thumb.width
    const full = quad.map(([x, y]) => [x * k, y * k]) as Quad
    const size = quadSize(full)
    const s = Math.min(1, MAX_SIDE / Math.max(size.width, size.height))
    const outW = Math.max(1, Math.round(size.width * s))
    const outH = Math.max(1, Math.round(size.height * s))

    // Only the paper's bounding box is drawn, at about the output scale, so the warp samples ~1:1 and
    // memory stays small (the browser does the big shrink well).
    const x0 = Math.max(0, Math.floor(Math.min(...full.map((p) => p[0]))))
    const y0 = Math.max(0, Math.floor(Math.min(...full.map((p) => p[1]))))
    const x1 = Math.min(image.width, Math.ceil(Math.max(...full.map((p) => p[0]))) + 1)
    const y1 = Math.min(image.height, Math.ceil(Math.max(...full.map((p) => p[1]))) + 1)
    const ks = Math.min(1.25 * s, 1, MAX_CANVAS_SIDE / Math.max(x1 - x0, y1 - y0))
    const src = canvas(Math.max(1, Math.round((x1 - x0) * ks)), Math.max(1, Math.round((y1 - y0) * ks)))
    const sctx = src.getContext('2d', { willReadFrequently: true })
    if (!sctx) return null
    sctx.imageSmoothingQuality = 'high'
    sctx.drawImage(image, x0, y0, x1 - x0, y1 - y0, 0, 0, src.width, src.height)
    const local = full.map(([x, y]) => [(x - x0) * (src.width / (x1 - x0)), (y - y0) * (src.height / (y1 - y0))]) as Quad
    const gray = enhance(warpGray(sctx.getImageData(0, 0, src.width, src.height), local, outW, outH))

    const out = canvas(outW, outH)
    const octx = out.getContext('2d')
    if (!octx) return null
    const rgba = octx.createImageData(outW, outH)
    for (let i = 0; i < gray.length; i++) {
      rgba.data[i * 4] = rgba.data[i * 4 + 1] = rgba.data[i * 4 + 2] = gray[i]
      rgba.data[i * 4 + 3] = 255
    }
    octx.putImageData(rgba, 0, 0)
    return out.toDataURL('image/jpeg', QUALITY)
  } finally {
    // Safari counts canvas memory until garbage collection; give it back now.
    for (const c of canvases) c.width = c.height = 0
  }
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
