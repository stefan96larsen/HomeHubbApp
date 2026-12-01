/**
 * Receipt "scanner" for photos: find the paper, straighten and crop it, remove shadows, raise contrast.
 * Pure pixel code (no DOM) so it can be tested; `core/image.ts` feeds it canvas pixels.
 *
 * Measured on 60 synthetic Netto/Rema/Meny photos (shadows, faded print, blur, tables, long receipts in
 * parts), read through the model's own 1540 px resize: lines read correctly 61 % → 83 %. Cropping alone
 * gave +9 points; shadow removal + contrast on the crop the rest. Contrast on the uncropped photo,
 * black-and-white, sharpening and darker gamma did not help, so they are not here.
 */

export interface Pixels {
  width: number
  height: number
  /** RGBA, as from `getImageData`. */
  data: Uint8ClampedArray
}

export interface Gray {
  width: number
  height: number
  data: Float32Array
}

export type Point = [number, number]
/** Corners in the order top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point]

/** Otsu's threshold on 0–255 values: pixels above it are "paper". */
export function otsu(values: ArrayLike<number>): number {
  const hist = new Float64Array(256)
  for (let i = 0; i < values.length; i++) hist[Math.min(255, Math.max(0, Math.floor(values[i])))]++
  const total = values.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]
  let w = 0
  let mu = 0
  let best = -1
  let at = 0
  for (let t = 0; t < 256; t++) {
    w += hist[t] / total
    mu += (t * hist[t]) / total
    const between = (sumAll / total) * w - mu
    const v = (between * between) / Math.max(w * (1 - w), 1e-9)
    if (v > best) {
      best = v
      at = t
    }
  }
  return at
}

/** Square min (erode) or max (dilate) filter on a 0/1 mask, separable, edges clamped. */
function morph(mask: Uint8Array, w: number, h: number, size: number, dilate: boolean): Uint8Array {
  const r = size >> 1
  const pass = (src: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(src.length)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = dilate ? 0 : 1
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + k)) : x
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + k))
          const s = src[yy * w + xx]
          if (dilate ? s : !s) {
            v = dilate ? 1 : 0
            break
          }
        }
        out[y * w + x] = v
      }
    }
    return out
  }
  return pass(pass(mask, true), false)
}

/** Convex hull (monotone chain), counter-clockwise in image coordinates. */
export function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Point[] = []
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: Point[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop()
    upper.push(q)
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

export function polygonArea(p: Point[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i]
    const [x2, y2] = p[(i + 1) % p.length]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}

const tri = (a: Point, b: Point, c: Point) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2

/** The largest-area quadrilateral with its corners on the hull (hull thinned to ≤ 40 points). */
export function maxQuad(h: Point[]): { quad: Point[]; area: number } | null {
  let pts = h
  if (pts.length > 40) pts = Array.from({ length: 40 }, (_, i) => h[Math.round((i * (h.length - 1)) / 39)])
  const n = pts.length
  if (n < 4) return null
  let best = -1
  let bq: Point[] = []
  for (let a = 0; a < n; a++) {
    for (let c = a + 2; c < n; c++) {
      let t1 = -1
      let b = -1
      for (let i = a + 1; i < c; i++) {
        const t = tri(pts[a], pts[i], pts[c])
        if (t > t1) [t1, b] = [t, i]
      }
      let t2 = -1
      let d = -1
      for (let k = 1; k < n - (c - a); k++) {
        const i = (c + k) % n
        const t = tri(pts[c], pts[i], pts[a])
        if (t > t2) [t2, d] = [t, i]
      }
      if (b < 0 || d < 0) continue
      if (t1 + t2 > best) {
        best = t1 + t2
        bq = [pts[a], pts[b], pts[c], pts[d]]
      }
    }
  }
  return best < 0 ? null : { quad: bq, area: best }
}

/** Corners as top-left, top-right, bottom-right, bottom-left (a receipt within ±45° of upright). */
export function orderCorners(q: Point[]): Quad {
  const by = (f: (p: Point) => number, max: boolean) => q.reduce((m, p) => ((max ? f(p) > f(m) : f(p) < f(m)) ? p : m))
  const sum = (p: Point) => p[0] + p[1]
  const dif = (p: Point) => p[0] - p[1]
  return [by(sum, false), by(dif, true), by(sum, true), by(dif, false)]
}

/** Does it look like a receipt seen by a phone: corners 65–115°, opposite edges within 15° of parallel? */
export function rectangular(q: Quad): boolean {
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4]
    const b = q[i]
    const c = q[(i + 1) % 4]
    const u = [a[0] - b[0], a[1] - b[1]]
    const v = [c[0] - b[0], c[1] - b[1]]
    const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) + 1e-9)
    const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
    if (deg < 65 || deg > 115) return false
  }
  const dir = (a: Point, b: Point) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
  const diff = (x: number, y: number) => {
    const d = Math.abs(x - y) % 180
    return Math.min(d, 180 - d)
  }
  const [tl, tr, br, bl] = q
  return diff(dir(tl, tr), dir(bl, br)) < 15 && diff(dir(tl, bl), dir(tr, br)) < 15
}

/**
 * The paper's corners in a small thumbnail (~320 px), or null when unsure (then the photo is used as is).
 * Paper = bright and grey/white (the darkest colour channel is high), split from the background with Otsu.
 * Pieces of paper cut apart by a shadow are joined; the corners are the largest quadrilateral on their hull.
 */
export function detectPaper(img: Pixels): Quad | null {
  const { width: w, height: h, data } = img
  const n = w * h
  const score = new Float32Array(n)
  for (let i = 0; i < n; i++) score[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
  const t = otsu(score)
  let mask: Uint8Array = new Uint8Array(n)
  for (let i = 0; i < n; i++) mask[i] = score[i] > t ? 1 : 0
  mask = morph(morph(mask, w, h, 3, false), w, h, 3, true) // open: drop specks
  mask = morph(morph(mask, w, h, 5, true), w, h, 5, false) // close: fill text holes

  // Connected pieces (4-neighbours).
  const label = new Int32Array(n)
  const sizes: number[] = [0]
  const stack: number[] = []
  for (let s = 0; s < n; s++) {
    if (!mask[s] || label[s]) continue
    const id = sizes.length
    let size = 0
    label[s] = id
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()!
      size++
      const x = i % w
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]
      for (const j of nb) {
        if (j >= 0 && j < n && mask[j] && !label[j]) {
          label[j] = id
          stack.push(j)
        }
      }
    }
    sizes.push(size)
  }
  if (sizes.length < 2) return null
  const biggest = Math.max(...sizes)
  const keep = sizes.map((s) => s >= 0.25 * biggest && s > 0)
  const pts: Point[] = []
  for (let i = 0; i < n; i++) if (label[i] && keep[label[i]]) pts.push([i % w, Math.floor(i / w)])
  const area = pts.length
  if (area < 0.06 * n) return null

  const hl = hull(pts)
  const mq = maxQuad(hl)
  if (!mq) return null
  const ha = polygonArea(hl)
  if (mq.area < 0.08 * n || mq.area > 0.97 * n || mq.area < 0.9 * ha || area < 0.55 * ha) return null
  const q = orderCorners(mq.quad)
  if (!rectangular(q)) return null
  const unsure = unsureEdges(q, score, w, h, t)
  const kept = unsure.some(Boolean) ? extendToFrame(q, unsure, w, h) : q
  // A small margin so text at the edge isn't clipped.
  const cx = (kept[0][0] + kept[1][0] + kept[2][0] + kept[3][0]) / 4
  const cy = (kept[0][1] + kept[1][1] + kept[2][1] + kept[3][1]) / 4
  const grow = (p: Point): Point => [
    Math.min(w - 1, Math.max(0, cx + (p[0] - cx) * 1.02)),
    Math.min(h - 1, Math.max(0, cy + (p[1] - cy) * 1.02)),
  ]
  return [grow(kept[0]), grow(kept[1]), grow(kept[2]), grow(kept[3])]
}

/**
 * Which edges might have dimmed paper beyond them? A hard shadow over part of the receipt (the phone, a
 * hand) pushes that part below the threshold; the lit part is still a clean rectangle, so cropping to it
 * would cut off the end of the receipt (usually the total). Just past each edge we compare with the table
 * right beside the paper at the same distance (same light); when the paper fills the photo that way and
 * there is no table beside it, with what lies past the opposite edge. Clearly brighter = shaded paper.
 * Flagged edges are not cropped (see `extendToFrame`). Each sample is the
 * brightest of a few pixels outwards, so a line of text in the shaded part doesn't hide it.
 */
export function unsureEdges(q: Quad, score: Float32Array, w: number, h: number, t: number): boolean[] {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
  const sides = [0, 1, 2, 3].map((e) => {
    const a = q[e]
    const b = q[(e + 1) % 4]
    let nx = b[1] - a[1]
    let ny = a[0] - b[0]
    const len = Math.hypot(nx, ny) || 1
    nx /= len
    ny /= len
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) {
      nx = -nx
      ny = -ny
    }
    const at = (f: number): number | null => {
      const x0 = a[0] + (b[0] - a[0]) * f
      const y0 = a[1] + (b[1] - a[1]) * f
      let best = -1
      for (let d = 4; d <= 12; d += 2) {
        const x = Math.round(x0 + nx * d)
        const y = Math.round(y0 + ny * d)
        if (x < 0 || y < 0 || x >= w || y >= h) return null
        best = Math.max(best, score[y * w + x])
      }
      return best
    }
    const beyond = [0.2, 0.35, 0.5, 0.65, 0.8].map(at).filter((v): v is number => v !== null)
    const beside = [-0.25, -0.15, -0.08, 1.08, 1.15, 1.25].map(at).filter((v): v is number => v !== null)
    // The brightest table beside it: the light may change along the edge (a shadow further down).
    return { beyond: beyond.length >= 3 ? median(beyond) : null, beside: beside.length ? Math.max(...beside) : null }
  })
  return sides.map((side, e) => {
    if (side.beyond === null) return false // the edge is the photo's edge: nothing beyond it
    const ref = side.beside ?? sides[(e + 2) % 4].beyond
    // No reference at all (paper touches the frame on the other sides): too rare to give up the crop for.
    if (ref === null) return false
    return side.beyond > ref + Math.max(12, 0.25 * (t - ref))
  })
}

/**
 * Push the given edges out to the photo's border, each corner along its neighbouring edge, so nothing
 * past them is cropped away. The other edges keep their crop and the paper is still straightened.
 */
export function extendToFrame(q: Quad, edges: boolean[], w: number, h: number): Quad {
  const out = q.map((p) => [...p]) as Quad
  const toBorder = (p: Point, from: Point): Point => {
    const dx = p[0] - from[0]
    const dy = p[1] - from[1]
    let t = Infinity
    if (dx > 1e-9) t = Math.min(t, (w - 1 - p[0]) / dx)
    if (dx < -1e-9) t = Math.min(t, -p[0] / dx)
    if (dy > 1e-9) t = Math.min(t, (h - 1 - p[1]) / dy)
    if (dy < -1e-9) t = Math.min(t, -p[1] / dy)
    if (!Number.isFinite(t) || t < 0) return p
    return [p[0] + dx * t, p[1] + dy * t]
  }
  for (let e = 0; e < 4; e++) {
    if (!edges[e]) continue
    const a = e
    const b = (e + 1) % 4
    // Each corner of the edge moves away from the far end of its other edge.
    out[a] = toBorder(out[a], q[(e + 3) % 4])
    out[b] = toBorder(out[b], q[(e + 2) % 4])
  }
  return out
}

/** Width and height of the straightened paper (average of opposite edges). */
export function quadSize(q: Quad): { width: number; height: number } {
  const d = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
  return { width: (d(q[0], q[1]) + d(q[3], q[2])) / 2, height: (d(q[0], q[3]) + d(q[1], q[2])) / 2 }
}

/** Homography taking the rectangle (0,0)–(w,h) onto the quad: [a..h] with x' = (ax+by+c)/(gx+hy+1). */
export function homography(w: number, h: number, q: Quad): number[] {
  const src: Point[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ]
  const A: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]
    const [u, v] = q[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  // Gaussian elimination with partial pivoting on the 8×9 augmented matrix.
  for (let col = 0; col < 8; col++) {
    let piv = col
    for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    ;[A[col], A[piv]] = [A[piv], A[col]]
    for (let r = 0; r < 8; r++) {
      if (r === col) continue
      const f = A[r][col] / A[col][col]
      for (let k = col; k < 9; k++) A[r][k] -= f * A[col][k]
    }
  }
  return A.map((row, i) => row[8] / row[i])
}

/** Straighten the quad out of `src` into a grey image of `outW`×`outH` (bilinear sampling). */
export function warpGray(src: Pixels, q: Quad, outW: number, outH: number): Gray {
  const [a, b, c, d, e, f, g, hh] = homography(outW, outH, q)
  const { width: w, height: h, data } = src
  const out = new Float32Array(outW * outH)
  const lum = (x: number, y: number) => {
    const i = (y * w + x) * 4
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  }
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const px = x + 0.5
      const py = y + 0.5
      const z = g * px + hh * py + 1
      const sx = Math.min(w - 1.001, Math.max(0, (a * px + b * py + c) / z - 0.5))
      const sy = Math.min(h - 1.001, Math.max(0, (d * px + e * py + f) / z - 0.5))
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      out[y * outW + x] =
        (lum(x0, y0) * (1 - fx) + lum(x0 + 1, y0) * fx) * (1 - fy) + (lum(x0, y0 + 1) * (1 - fx) + lum(x0 + 1, y0 + 1) * fx) * fy
    }
  }
  return { width: outW, height: outH, data: out }
}

/**
 * Even out the light and stretch the contrast: the paper's brightness is estimated per 16 px block
 * (the block's brightest pixel, so text doesn't count), smoothed and divided out, which removes
 * shadows and gradients; then the darkest 1 % become black and the paper white.
 */
export function enhance(g: Gray): Uint8ClampedArray {
  const { width: w, height: h, data } = g
  const B = 16
  const bw = Math.ceil(w / B)
  const bh = Math.ceil(h / B)
  let bg: Float32Array = new Float32Array(bw * bh)
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / B) * bw
    for (let x = 0; x < w; x++) {
      const k = row + Math.floor(x / B)
      const v = data[y * w + x]
      if (v > bg[k]) bg[k] = v
    }
  }
  bg = blurSmall(bg, bw, bh)
  const flat = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(bh - 1, Math.max(0, (y + 0.5) / B - 0.5))
    const y0 = Math.floor(gy)
    const y1 = Math.min(bh - 1, y0 + 1)
    const fy = gy - y0
    for (let x = 0; x < w; x++) {
      const gx = Math.min(bw - 1, Math.max(0, (x + 0.5) / B - 0.5))
      const x0 = Math.floor(gx)
      const x1 = Math.min(bw - 1, x0 + 1)
      const fx = gx - x0
      const b =
        (bg[y0 * bw + x0] * (1 - fx) + bg[y0 * bw + x1] * fx) * (1 - fy) + (bg[y1 * bw + x0] * (1 - fx) + bg[y1 * bw + x1] * fx) * fy
      flat[y * w + x] = Math.min(255, (data[y * w + x] / Math.max(b, 1)) * 255)
    }
  }
  const lo = percentile(flat, 0.01)
  const hi = percentile(flat, 0.92)
  const span = Math.max(hi - lo, 1)
  const out = new Uint8ClampedArray(w * h)
  for (let i = 0; i < w * h; i++) out[i] = ((flat[i] - lo) / span) * 255
  return out
}

/** Gaussian blur (σ 1.5) on the small block grid. */
function blurSmall(src: Float32Array, w: number, h: number): Float32Array {
  const k7 = [0.0702, 0.1311, 0.1907, 0.2161, 0.1907, 0.1311, 0.0702] // σ 1.5
  const pass = (s: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(s.length)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 0
        for (let i = -3; i <= 3; i++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + i)) : x
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + i))
          v += k7[i + 3] * s[yy * w + xx]
        }
        out[y * w + x] = v
      }
    }
    return out
  }
  return pass(pass(src, true), false)
}

function percentile(v: Float32Array, p: number): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < v.length; i++) hist[Math.min(255, Math.max(0, Math.floor(v[i])))]++
  const target = p * v.length
  let acc = 0
  for (let i = 0; i < 256; i++) {
    acc += hist[i]
    if (acc >= target) return i
  }
  return 255
}
