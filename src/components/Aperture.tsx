'use client'
import { useEffect, useRef } from 'react'

export type ApertureKind = 'drug-discovery' | 'cloud-lab' | 'security' | 'precision-health' | 'engine'

/*
 * The ring is the visual signature of the site: one instrument, four subjects.
 * Every graphic is computed here and is an illustration, not data.
 */
const WHITE = '255,255,255', MUTED = '143,179,163', EMERALD = '44,148,110', TAU = Math.PI * 2
const rgba = (c: string, a: number) => `rgba(${c},${Math.max(0, Math.min(1, a)).toFixed(3)})`
const smooth = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u) }

type P3 = [number, number, number]
/** A bundle of four helices joined by loops, 3.6 residues per turn. */
const backbone: P3[] = (() => {
  const out: P3[] = [], at: [number, number][] = [[-0.27, -0.2], [0.24, -0.28], [0.3, 0.24], [-0.22, 0.28]], n = 26
  at.forEach(([x, z], h) => {
    for (let i = 0; i < n; i++) {
      const a = (i / 3.6) * TAU + h, y = (i / (n - 1) - 0.5) * 1.12 * (h % 2 ? -1 : 1), tilt = 0.1 * (h - 1.5) * y
      out.push([x + tilt + 0.115 * Math.cos(a), y, z - tilt + 0.115 * Math.sin(a)])
    }
    const next = at[h + 1]
    if (!next) return
    const s = out[out.length - 1], side = h % 2 ? -1 : 1
    for (let i = 1; i < 7; i++) {
      const u = i / 7
      out.push([s[0] + (next[0] - s[0]) * u, s[1] + side * 0.17 * Math.sin(Math.PI * u), s[2] + (next[1] - s[2]) * u])
    }
  })
  return out
})()
const contacts: [number, number][] = []
backbone.forEach((p, i) => { for (let j = i + 8; j < backbone.length; j++) { const q = backbone[j]; if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.225) contacts.push([i, j]) } })

type Draw = (g: CanvasRenderingContext2D, r: number, t: number) => void

const protein: Draw = (g, r, t) => {
  const a = t * 0.22, ca = Math.cos(a), sa = Math.sin(a), b = 0.32, cb = Math.cos(b), sb = Math.sin(b)
  const p = backbone.map(([x, y, z]) => { const X = x * ca + z * sa, Z = z * ca - x * sa; return [X * r * 1.08, (y * cb - Z * sb) * r * 1.08, y * sb + Z * cb] as P3 })
  g.lineWidth = Math.max(0.6, r * 0.004)
  contacts.forEach(([i, j]) => { g.strokeStyle = rgba(MUTED, 0.16 + 0.2 * (p[i][2] + 0.5)); g.beginPath(); g.moveTo(p[i][0], p[i][1]); g.lineTo(p[j][0], p[j][1]); g.stroke() })
  const order = p.slice(1).map((_, i) => i).sort((i, j) => p[i][2] + p[i + 1][2] - p[j][2] - p[j + 1][2])
  g.lineCap = 'round'
  order.forEach((i) => {
    const d = (p[i][2] + 0.62) / 1.24
    g.lineWidth = r * (0.016 + 0.022 * d); g.strokeStyle = d > 0.55 ? rgba(WHITE, 0.35 + d * 0.65) : rgba(EMERALD, 0.55 + d * 0.6)
    g.beginPath(); g.moveTo(p[i][0], p[i][1]); g.lineTo(p[i + 1][0], p[i + 1][1]); g.stroke()
  })
}

const plate: Draw = (g, r, t) => {
  const cols = 12, rows = 12, s = (r * 2) / 10.2, phase = (t * 0.75) % (cols + 6), head = phase - 1
  for (let c = 0; c < cols; c++) for (let q = 0; q < rows; q++) {
    const x = (c - (cols - 1) / 2) * s, y = (q - (rows - 1) / 2) * s
    if (Math.hypot(x, y) > r * 1.05) continue
    const dose = 1 / (1 + Math.exp(-(q - 5.5 + Math.sin(c * 1.7) * 1.4) * 0.8)), fill = smooth((head - c) * 1.2) * (phase > cols + 3 ? 1 - smooth((phase - cols - 3) / 3) : 1)
    g.beginPath(); g.arc(x, y, s * 0.37, 0, TAU); g.strokeStyle = rgba(MUTED, 0.5); g.lineWidth = Math.max(0.6, r * 0.005); g.stroke()
    if (fill > 0.01) { g.beginPath(); g.arc(x, y, s * 0.37 * (0.35 + 0.65 * fill), 0, TAU); g.fillStyle = dose > 0.6 ? rgba(WHITE, fill * (0.25 + 0.75 * dose)) : rgba(EMERALD, fill * (0.35 + dose)); g.fill() }
  }
  if (head < cols + 0.5) { const x = (head - (cols - 1) / 2) * s; g.strokeStyle = rgba(WHITE, 0.9); g.lineWidth = Math.max(1, r * 0.01); g.beginPath(); g.moveTo(x, -r); g.lineTo(x, r); g.stroke() }
}

const walls: [number, number, number, number][] = [[-0.62, -0.5, 0.62, -0.5], [0.62, -0.5, 0.62, 0.55], [0.62, 0.55, -0.62, 0.55], [-0.62, 0.55, -0.62, -0.5], [-0.62, 0.05, -0.32, 0.05], [-0.12, 0.05, 0.62, 0.05], [0.1, -0.5, 0.1, -0.26], [0.1, -0.08, 0.1, 0.05], [0.02, 0.05, 0.02, 0.2], [0.02, 0.38, 0.02, 0.55]]
const sensors: [number, number, number][] = [[-0.62, -0.5, 0.78], [0.62, -0.5, 2.36], [0.62, 0.55, 3.93], [-0.62, 0.55, -0.78], [0.1, 0.05, -2.3]]
const route: [number, number][] = [[-0.36, -0.24], [-0.22, -0.05], [-0.22, 0.29], [0.02, 0.29], [0.34, 0.3], [0.02, 0.29], [-0.22, 0.29], [-0.22, -0.05], [-0.05, -0.17], [0.1, -0.17], [0.38, -0.22], [0.1, -0.17], [-0.05, -0.17], [-0.36, -0.24]]
const field: Draw = (g, r, t) => {
  sensors.forEach(([x, y, a], i) => {
    const sweep = a + Math.sin(t * 0.5 + i * 1.3) * 0.32
    for (let k = 1; k <= 7; k++) {
      const u = (k + ((t * 0.7 + i * 0.3) % 1)) / 8
      g.beginPath(); g.arc(x * r, y * r, r * 0.82 * u, sweep - 0.5, sweep + 0.5); g.strokeStyle = rgba(i % 2 ? MUTED : EMERALD, (1 - u) * 0.95); g.lineWidth = Math.max(0.7, r * 0.007); g.stroke()
    }
  })
  g.strokeStyle = rgba(WHITE, 0.92); g.lineWidth = Math.max(1, r * 0.013); g.lineCap = 'square'
  walls.forEach(([a, b, c, d]) => { g.beginPath(); g.moveTo(a * r, b * r); g.lineTo(c * r, d * r); g.stroke() })
  sensors.forEach(([x, y]) => { g.beginPath(); g.arc(x * r, y * r, r * 0.03, 0, TAU); g.fillStyle = rgba(WHITE, 1); g.fill() })
  const at = (s: number) => { const u = ((s % (route.length - 1)) + route.length - 1) % (route.length - 1), i = Math.floor(u), f = smooth(u - i); return [route[i][0] + (route[i + 1][0] - route[i][0]) * f, route[i][1] + (route[i + 1][1] - route[i][1]) * f] }
  for (let k = 16; k >= 0; k--) { const [x, y] = at(t * 0.45 - k * 0.05); g.beginPath(); g.arc(x * r, y * r, r * (k ? 0.012 : 0.034), 0, TAU); g.fillStyle = rgba(WHITE, k ? 0.5 * (1 - k / 17) : 1); g.fill() }
}

const traces: Draw = (g, r, t) => {
  const hand = -Math.PI / 2 + t * 0.16, n = 11, steps = 132
  for (let k = 0; k < n; k++) {
    const base = 0.2 + k * 0.068, amp = 0.018 + 0.012 * ((k * 7) % 3)
    const f = (a: number) => base + amp * (Math.sin(a * (2 + (k % 4)) + k) + 0.6 * Math.sin(a * (5 + k) + k * 2.1) + 0.35 * Math.sin(a * (13 + k) + k))
    for (let i = 0; i < steps; i++) {
      const u = i / steps, a = hand - u * TAU, b = hand - ((i + 1.1) / steps) * TAU
      g.beginPath(); g.moveTo(Math.cos(a) * f(a) * r, Math.sin(a) * f(a) * r); g.lineTo(Math.cos(b) * f(b) * r, Math.sin(b) * f(b) * r)
      g.strokeStyle = rgba(k % 3 === 0 ? WHITE : k % 3 === 1 ? MUTED : EMERALD, (k % 3 === 2 ? 1.1 : 0.95) * Math.pow(1 - u, 1.15) + 0.1); g.lineWidth = Math.max(0.8, r * 0.009); g.stroke()
    }
    const h = f(hand); g.beginPath(); g.arc(Math.cos(hand) * h * r, Math.sin(hand) * h * r, r * 0.014, 0, TAU); g.fillStyle = rgba(WHITE, 1); g.fill()
  }
  g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(hand) * r, Math.sin(hand) * r); g.strokeStyle = rgba(WHITE, 0.55); g.lineWidth = Math.max(0.6, r * 0.005); g.stroke()
}

const draws: Record<Exclude<ApertureKind, 'engine'>, Draw> = { 'drug-discovery': protein, 'cloud-lab': plate, security: (g, r, t) => field(g, r * 1.14, t), 'precision-health': traces }

function ring(g: CanvasRenderingContext2D, R: number, t: number) {
  g.strokeStyle = rgba(WHITE, 0.95); g.lineWidth = Math.max(1.2, R * 0.011); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke()
  const n = 120, turn = t * 0.015
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + turn, l = i % 10 ? 0.022 : 0.045
    g.beginPath(); g.moveTo(Math.cos(a) * R * 0.985, Math.sin(a) * R * 0.985); g.lineTo(Math.cos(a) * R * (0.985 - l), Math.sin(a) * R * (0.985 - l))
    g.strokeStyle = rgba(MUTED, i % 10 ? 0.5 : 0.95); g.lineWidth = Math.max(0.6, R * 0.0045); g.stroke()
  }
}

function paint(g: CanvasRenderingContext2D, size: number, kind: ApertureKind, t: number) {
  g.clearRect(0, 0, size, size)
  const one = (k: Exclude<ApertureKind, 'engine'>, cx: number, cy: number, R: number) => {
    g.save(); g.translate(cx, cy)
    g.save(); g.beginPath(); g.arc(0, 0, R * 0.93, 0, TAU); g.clip(); draws[k](g, R * 0.93, t); g.restore()
    ring(g, R, t); g.restore()
  }
  if (kind !== 'engine') return one(kind, size / 2, size / 2, size / 2 - 2)
  // The engine page shows all four subjects joined.
  const R = size / 4 - 1
  one('drug-discovery', R + 1, R + 1, R); one('cloud-lab', size - R - 1, R + 1, R); one('security', R + 1, size - R - 1, R); one('precision-health', size - R - 1, size - R - 1, R)
}

export function Aperture({ kind, label }: { kind: ApertureKind; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let size = 0, raf = 0, last = 0, t = 9.5, visible = false
    const fit = () => {
      const d = Math.min(devicePixelRatio || 1, 2)
      size = c.clientWidth; c.width = c.height = Math.round(size * d); g.setTransform(d, 0, 0, d, 0, 0); if (size) paint(g, size, kind, t)
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 32) return
      t += Math.min(0.1, (now - last) / 1000); last = now
      if (size) paint(g, size, kind, t)
    }
    const run = () => { cancelAnimationFrame(raf); if (visible && !still && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop) } }
    const ro = new ResizeObserver(fit), io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; run() })
    ro.observe(c); io.observe(c); document.addEventListener('visibilitychange', run)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', run) }
  }, [kind])
  return <canvas ref={ref} role="img" aria-label={label} />
}
