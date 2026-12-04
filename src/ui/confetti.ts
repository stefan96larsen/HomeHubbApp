import { MEMBER_COLORS } from './palette'

/**
 * The small puff's canvas, in CSS pixels, centred on its origin. Its pieces (speed ≤ 6, ≤ 0.4π from straight up,
 * 650 ms) travel at most ~185 px sideways and ~150 px down, so they fade out before they reach the edge.
 */
const BOX = 400

/** How much: `small` = a little puff from one spot (one task done), `normal` = one burst, `big` = three bursts. */
export type ConfettiSize = 'small' | 'normal' | 'big'

/**
 * Confetti in the family's colours, drawn on a short-lived canvas over everything (about 1 s; `big` a little longer).
 * No library. Does nothing when the phone asks for reduced motion.
 */
export function celebrate(familyColors: readonly string[] = [], origin?: { x: number; y: number }, size: ConfettiSize = 'normal'): void {
  if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  if (size === 'big') {
    // Left, right, then the middle: a bigger party than a single burst.
    const w = window.innerWidth
    const h = window.innerHeight
    burst(familyColors, { x: w * 0.2, y: h * 0.45 }, 'normal')
    window.setTimeout(() => burst(familyColors, { x: w * 0.8, y: h * 0.45 }, 'normal'), 180)
    window.setTimeout(() => burst(familyColors, { x: w / 2, y: h * 0.35 }, 'big'), 380)
    return
  }
  burst(familyColors, origin, size)
}

function burst(familyColors: readonly string[], origin: { x: number; y: number } | undefined, size: ConfettiSize): void {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  // A small puff gets a small canvas around its origin (cheap enough for every tick); the others cover the screen.
  const box = size === 'small' && origin ? { x: origin.x - BOX / 2, y: origin.y - BOX / 2, w: BOX, h: BOX } : null
  const w = box?.w ?? window.innerWidth
  const h = box?.h ?? window.innerHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  canvas.className = 'ui-confetti'
  canvas.setAttribute('aria-hidden', 'true')
  if (box) Object.assign(canvas.style, { inset: 'auto', left: `${box.x}px`, top: `${box.y}px`, width: `${w}px`, height: `${h}px` })
  document.body.appendChild(canvas)
  ctx.scale(dpr, dpr)

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  const family = familyColors.filter(Boolean)
  const colors = [...(family.length ? family : MEMBER_COLORS.slice(0, 6)), ...(accent ? [accent] : [])]
  const ox = box ? w / 2 : (origin?.x ?? w / 2)
  const oy = box ? h / 2 : (origin?.y ?? h * 0.35)
  const count = size === 'small' ? 22 : size === 'big' ? 110 : 70
  const pieces = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * (size === 'small' ? 0.8 : 0.9)
    const speed = size === 'small' ? 2.5 + Math.random() * 3.5 : 7 + Math.random() * (size === 'big' ? 11 : 9)
    return {
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      rot: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      w: (i % 3 === 2 ? 4 : 8) * (size === 'small' ? 0.75 : 1),
      h: (i % 3 === 0 ? 8 : 12) * (size === 'small' ? 0.75 : 1),
      round: i % 3 === 0,
      color: colors[i % colors.length],
    }
  })

  const start = performance.now()
  const DURATION = size === 'small' ? 650 : size === 'big' ? 1300 : 950
  const frame = (now: number) => {
    const t = now - start
    ctx.clearRect(0, 0, w, h)
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - DURATION * 0.55) / (DURATION * 0.45))
    for (const p of pieces) {
      p.vy += 0.5
      p.vx *= 0.985
      p.x += p.vx
      p.y += p.vy
      p.rot += p.spin
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      if (p.round) {
        ctx.beginPath()
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2)
        ctx.fill()
      } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
    if (t < DURATION) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
