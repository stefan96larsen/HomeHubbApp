import { MEMBER_COLORS } from './palette'

/**
 * Confetti in the family's colours, drawn on a short-lived canvas over everything (under 1 s).
 * No library. Does nothing when the phone asks for reduced motion.
 */
export function celebrate(familyColors: readonly string[] = [], origin?: { x: number; y: number }): void {
  if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  canvas.className = 'ui-confetti'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  ctx.scale(dpr, dpr)

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  const family = familyColors.filter(Boolean)
  const colors = [...(family.length ? family : MEMBER_COLORS.slice(0, 6)), ...(accent ? [accent] : [])]
  const ox = origin?.x ?? w / 2
  const oy = origin?.y ?? h * 0.35
  const pieces = Array.from({ length: 70 }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9
    const speed = 7 + Math.random() * 9
    return {
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      rot: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      w: i % 3 === 2 ? 4 : 8,
      h: i % 3 === 0 ? 8 : 12,
      round: i % 3 === 0,
      color: colors[i % colors.length],
    }
  })

  const start = performance.now()
  const DURATION = 950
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
