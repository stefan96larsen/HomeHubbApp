import { describe, expect, it } from 'vitest'
import { detectPaper, enhance, homography, rectangular, warpGray, type Pixels, type Point, type Quad } from './scan'

/** A w×h photo: background colour, and a light "paper" quad with a few dark text rows. */
function photo(w: number, h: number, paper: Quad | null, bg: [number, number, number] = [70, 90, 120]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  const inside = (x: number, y: number) => {
    if (!paper) return false
    let s = 0
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = paper[i]
      const [x2, y2] = paper[(i + 1) % 4]
      const c = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)
      if (c !== 0) {
        if (s && Math.sign(c) !== s) return false
        s = Math.sign(c)
      }
    }
    return true
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const on = inside(x + 0.5, y + 0.5)
      const text = on && y % 12 < 3 && x % 9 < 6
      const v: [number, number, number] = on ? (text ? [30, 30, 30] : [240, 236, 228]) : bg
      data.set([...v, 255], i)
    }
  }
  return { width: w, height: h, data }
}

const near = (a: Point, b: Point, tol: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol

describe('detectPaper', () => {
  it('finds a tilted receipt on a darker table', () => {
    const q: Quad = [
      [80, 30],
      [200, 42],
      [186, 300],
      [64, 290],
    ]
    const found = detectPaper(photo(240, 320, q))
    expect(found).not.toBeNull()
    // Corners within a few px (the detector adds a 2 % margin).
    for (let i = 0; i < 4; i++) expect(near(found![i], q[i], 6)).toBe(true)
  })

  it('finds a long receipt that runs off the top and bottom of the photo', () => {
    const q: Quad = [
      [60, 0],
      [180, 0],
      [184, 319],
      [56, 319],
    ]
    const found = detectPaper(photo(240, 320, q))
    expect(found).not.toBeNull()
    expect(found![0][1]).toBeLessThan(4)
    expect(found![2][1]).toBeGreaterThan(315)
  })

  it('keeps the shaded end when a hard shadow lies over the receipt (never cuts the total off)', () => {
    const q: Quad = [
      [60, 20],
      [180, 20],
      [180, 300],
      [60, 300],
    ]
    const img = photo(240, 320, q, [90, 90, 90])
    for (let i = 200 * 240 * 4; i < img.data.length; i += 4) {
      img.data[i] /= 2
      img.data[i + 1] /= 2
      img.data[i + 2] /= 2
    }
    const found = detectPaper(img)
    if (found) expect(Math.min(found[2][1], found[3][1])).toBeGreaterThan(295)
  })

  it('never cuts the end off a receipt that fills the width when a shadow lies over it', () => {
    const q: Quad = [
      [2, 20],
      [237, 20],
      [237, 300],
      [2, 300],
    ]
    const img = photo(240, 320, q, [90, 90, 90])
    for (let i = 200 * 240 * 4; i < img.data.length; i += 4) {
      img.data[i] /= 2
      img.data[i + 1] /= 2
      img.data[i + 2] /= 2
    }
    const found = detectPaper(img)
    // Either the whole receipt (shaded part included) or no crop at all.
    if (found) expect(Math.min(found[2][1], found[3][1])).toBeGreaterThan(295)
  })

  it('still finds a receipt on a grey table with uneven light', () => {
    const q: Quad = [
      [70, 30],
      [190, 36],
      [184, 296],
      [64, 290],
    ]
    const img = photo(240, 320, q, [110, 110, 110])
    for (let y = 0; y < 320; y++)
      for (let x = 0; x < 240; x++) {
        const f = 1 - 0.3 * (x / 240)
        for (let c = 0; c < 3; c++) img.data[(y * 240 + x) * 4 + c] *= f
      }
    expect(detectPaper(img)).not.toBeNull()
  })

  it('gives up when there is no paper', () => {
    expect(detectPaper(photo(240, 320, null))).toBeNull()
  })

  it('gives up on a scrap too small to be the receipt', () => {
    const q: Quad = [
      [100, 100],
      [130, 100],
      [130, 130],
      [100, 130],
    ]
    expect(detectPaper(photo(240, 320, q))).toBeNull()
  })
})

describe('rectangular', () => {
  it('accepts a receipt seen at a slight angle', () => {
    expect(
      rectangular([
        [10, 10],
        [110, 14],
        [106, 300],
        [8, 296],
      ]),
    ).toBe(true)
  })

  it('rejects a shape with one corner cut off (a shadow bit into the paper)', () => {
    expect(
      rectangular([
        [10, 10],
        [110, 90],
        [106, 300],
        [8, 296],
      ]),
    ).toBe(false)
  })
})

describe('homography / warpGray', () => {
  it('maps the output rectangle onto the quad', () => {
    const q: Quad = [
      [12, 7],
      [93, 15],
      [88, 140],
      [5, 131],
    ]
    const [a, b, c, d, e, f, g, h] = homography(50, 100, q)
    const map = (x: number, y: number): Point => {
      const z = g * x + h * y + 1
      return [(a * x + b * y + c) / z, (d * x + e * y + f) / z]
    }
    expect(near(map(0, 0), q[0], 1e-6)).toBe(true)
    expect(near(map(50, 0), q[1], 1e-6)).toBe(true)
    expect(near(map(50, 100), q[2], 1e-6)).toBe(true)
    expect(near(map(0, 100), q[3], 1e-6)).toBe(true)
  })

  it('copies an upright crop unchanged', () => {
    const w = 40
    const h = 30
    const data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) data.set([i % 251, i % 251, i % 251, 255], i * 4)
    const out = warpGray(
      { width: w, height: h, data },
      [
        [10, 5],
        [30, 5],
        [30, 25],
        [10, 25],
      ],
      20,
      20,
    )
    expect(out.data[0]).toBeCloseTo((5 * w + 10) % 251, 3)
    expect(out.data[19 * 20 + 19]).toBeCloseTo((24 * w + 29) % 251, 3)
  })
})

describe('enhance', () => {
  it('evens out a shadow and keeps the text dark', () => {
    const w = 160
    const h = 160
    const data = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const light = x < 80 ? 1 : 0.5 // right half in shadow
        const text = y % 16 < 3 && x % 10 < 6
        data[y * w + x] = (text ? 60 : 230) * light
      }
    }
    const out = enhance({ width: w, height: h, data })
    const paperLeft = out[8 * w + 30]
    const paperRight = out[8 * w + 130]
    expect(Math.abs(paperLeft - paperRight)).toBeLessThan(15) // shadow gone
    expect(paperRight).toBeGreaterThan(220)
    expect(out[0 * w + 132]).toBeLessThan(90) // text in the shadow still dark
  })
})
