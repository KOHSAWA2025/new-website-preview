'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Station = { spec: { twin_id: string }; x: number; z: number; ry: number; dock?: [number, number, number]; mover: boolean }
type Flow = { key: string; view: { az: number; el: number; pad: number }; stations: Station[]; steps: { station: number; seconds: number; plate: boolean }[] }
type FlowCopy = { title: string; text: string; stations: string[]; steps: { title: string; param: string }[] }
export type AtlasCopy = { ui: Record<string, string>; workflows: Record<string, FlowCopy> }

const loadScript = (src: string) => new Promise<void>((ok, no) => {
  const found = document.querySelector<HTMLScriptElement>(`script[data-atlas="${src}"]`)
  if (found) { if (found.dataset.ready) ok(); else { found.addEventListener('load', () => ok()); found.addEventListener('error', no) } return }
  const s = document.createElement('script'); s.src = src; s.dataset.atlas = src
  s.onload = () => { s.dataset.ready = '1'; ok() }; s.onerror = no
  document.head.append(s)
})
const smooth = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u) }
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`

/** Public demonstration of Instrument Atlas. Scripted steps on representative models; no instrument is connected. */
export function AtlasDemo({ copy, flows }: { copy: AtlasCopy; flows: Flow[] }) {
  const u = copy.ui
  const [key, setKey] = useState(flows[0].key)
  const flow = flows.find((f) => f.key === key)!, text = copy.workflows[key]
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading')
  const [near, setNear] = useState(false)
  const stage = useRef<HTMLDivElement>(null), bar = useRef<HTMLElement>(null)
  const scene = useRef<{ pose: (step: number, p: number) => void; mark: (i: number | null) => void; reset: () => void } | null>(null)
  const clockRef = useRef({ step: 0, p: 0.5 })

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: '400px' })
    io.observe(stage.current!)
    return () => io.disconnect()
  }, [])

  // Build the 3D scene of the selected workflow.
  useEffect(() => {
    if (!near) return
    let gone = false, viewer: any
    const box = stage.current!, canvas = document.createElement('canvas')
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', u.viewLabel)
    ;(async () => {
      try { await loadScript('/atlas/three.min.js'); await loadScript('/atlas/models.js') } catch { if (!gone) setState('none'); return }
      if (gone) return
      const { THREE, TW } = window as any
      box.prepend(canvas)
      try { viewer = new TW.Viewer(canvas, { grid: 0.5, scrollSafe: true, background: '#123a2e', shadows: false }) } catch { canvas.remove(); setState('none'); return }
      viewer._gridMat = new THREE.LineBasicMaterial({ color: 0x245646 })
      const roots = flow.stations.map((s) => {
        const r = TW.build(s.spec)
        if (s.mover) for (const n of ['stations', 'item']) r.userData.parts?.[n]?.traverse((o: any) => { if (!o.userData?.home) o.visible = false })
        viewer.add(r, s.x, s.z, s.ry); r.updateMatrixWorld(true)
        const b = r.userData.bounds, m = 0.05
        const g = new THREE.BufferGeometry().setFromPoints([[b.min[0] - m, b.min[2] - m], [b.max[0] + m, b.min[2] - m], [b.max[0] + m, b.max[2] + m], [b.min[0] - m, b.max[2] + m]].map(([x, z]) => new THREE.Vector3(x, 0.004, z)))
        const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: 0xffffff }))
        line.position.copy(r.position); line.rotation.y = s.ry; line.visible = false; viewer.scene.add(line)
        const d = s.dock ?? [0, 0, b.max[2] + 0.12]
        return { r, line, dock: r.localToWorld(new THREE.Vector3(...d)) }
      })
      // The route of the plate, drawn on the floor from station to station.
      const route = flow.steps.map((x) => x.station).filter((x, i, l) => x !== l[i - 1]).map((i) => new THREE.Vector3(flow.stations[i].x, 0.006, flow.stations[i].z))
      const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(route), new THREE.LineDashedMaterial({ color: 0x8fb3a3, dashSize: 0.05, gapSize: 0.035 }))
      path.computeLineDistances(); viewer.scene.add(path)
      const k = TW.begin({ twin_id: 'plate', dims_mm: { w: 130, d: 88, h: 16 } }, 'plate')
      k.box(0.13, 0.016, 0.088, 0, 0, 0, '#ffffff', { edge: '#0f5a42' }); TW.grid(k, 0.108, 0.072, 0, 0.0162, 0, 12, 8, '#1b7f5c')
      const plate = k.done({}); plate.scale.setScalar(1.25); viewer.scene.add(plate)
      let current = -1, chosen: number | null = null
      const marks = () => { roots.forEach((x, i) => { x.line.visible = i === current || i === chosen; x.line.material.color.set(i === current ? 0xffffff : 0x8fb3a3) }); viewer.dirty = true }
      const reset = () => { const narrow = box.clientWidth < 620; viewer.frame(null, { az: (flow.view.az * Math.PI) / 180, el: (flow.view.el * Math.PI) / 180, pad: narrow ? 1.02 : 1.08, fit: 'rest', glide: false }) }
      const pose = (i: number, p: number) => {
        const st = flow.steps[i], prev = flow.steps[i - 1], here = roots[st.station], same = prev?.station === st.station
        roots.forEach((x, j) => {
          const a = x.r.userData.animate
          if (!a) return
          if (j === st.station) a(same ? 6 + p * 12 : p * 6)
          else if (prev && j === prev.station) a(6 + smooth(p / 0.34) * 6)
          else a(0)
        })
        const to = here.dock, from = prev && prev.plate ? roots[prev.station].dock : new THREE.Vector3(to.x, to.y, to.z + 0.8), m = same ? 1 : smooth(p / 0.4)
        plate.visible = st.plate
        plate.position.set(from.x + (to.x - from.x) * m, from.y + (to.y - from.y) * m + Math.sin(Math.PI * m) * 0.28, from.z + (to.z - from.z) * m)
        if (current !== st.station) { current = st.station; marks() }
        viewer.dirty = true
      }
      canvas.addEventListener('pointerup', (e) => { if (viewer.lastDragDistance > 6) return; const i = roots.findIndex((x) => x.r === viewer.pick(e.clientX, e.clientY)); if (i >= 0) setPicked(i) })
      scene.current = { pose, mark: (i) => { chosen = i; marks() }, reset }
      reset(); pose(clockRef.current.step, clockRef.current.p); viewer.start(); setState('ready')
    })()
    return () => { gone = true; scene.current = null; viewer?.dispose(); canvas.remove() }
  }, [near, flow, u.viewLabel])

  useEffect(() => { scene.current?.mark(picked) }, [picked, state])

  const total = flow.steps.length
  const show = useCallback((i: number, p: number) => {
    clockRef.current = { step: i, p }
    scene.current?.pose(i, p)
    if (bar.current) bar.current.style.width = `${((i + p) / total) * 100}%`
    setStep(i)
  }, [total])

  // The demonstration clock.
  useEffect(() => {
    if (!playing) return
    let raf = 0, last = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      let { step: i, p } = clockRef.current
      p += Math.min(0.1, (now - last) / 1000) / flow.steps[i].seconds; last = now
      if (p >= 1) { if (i + 1 >= total) { show(i, 1); setPlaying(false); return } i += 1; p = 0 }
      show(i, p)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, flow, total, show])

  const choose = (k: string) => { clockRef.current = { step: 0, p: 0.5 }; setPlaying(false); setPicked(null); setStep(0); setState('loading'); setKey(k); if (bar.current) bar.current.style.width = '0%' }
  const go = (i: number) => { setPlaying(false); show(i, 0.5) }
  const play = () => { if (playing) return setPlaying(false); if (clockRef.current.step === total - 1 && clockRef.current.p >= 1) show(0, 0); setPlaying(true) }

  const events = useMemo(() => {
    const out: { at: number; text: string }[] = []; let at = 0
    flow.steps.forEach((s, i) => { if (i <= step) out.push({ at, text: `${text.steps[i].title}: ${u.started}` }); at += s.seconds; if (i < step) out.push({ at, text: `${text.steps[i].title}: ${u.finished}` }) })
    return out.reverse()
  }, [flow, step, text, u])

  const active = flow.steps[step].station, shown = picked ?? active, param = text.steps[step].param
  return (
    <div className="atlas dark">
      <div className="atlas-bar"><span className="demo">{u.demo}</span><p>{u.demoText}</p></div>
      <div className="atlas-tabs" role="group" aria-label={u.workflow}>
        {flows.map((f) => <button key={f.key} type="button" aria-pressed={f.key === key} onClick={() => f.key !== key && choose(f.key)}>{copy.workflows[f.key].title}</button>)}
      </div>
      <div className="atlas-main">
        <div>
          <div className="atlas-stage" ref={stage}>
            <div className="atlas-now"><strong>{text.steps[step].title}</strong><span>{text.stations[active]}{param ? `, ${param}` : ''}</span></div>
            {state === 'ready' ? <p className="atlas-hint">{u.hint}</p> : <p className="msg" role="status">{state === 'none' ? u.noWebgl : u.loading}</p>}
          </div>
          <div className="atlas-ctl">
            <button type="button" onClick={play}>{playing ? u.pause : u.play}</button>
            <button type="button" disabled={step === 0} onClick={() => go(step - 1)}>{u.prev}</button>
            <button type="button" disabled={step === total - 1} onClick={() => go(step + 1)}>{u.next}</button>
            <button type="button" onClick={() => scene.current?.reset()}>{u.reset}</button>
            <span className="bar" aria-hidden><i ref={bar} style={{ width: 0 }} /></span>
            <span className="pc num">{u.progress} {step + 1} / {total}</span>
          </div>
        </div>
        <div className="atlas-side">
          <section className="atlas-steps">
            <h2>{u.steps}</h2>
            <ol>{text.steps.map((s, i) => { const c = i < step ? 'completed' : i === step ? 'ongoing' : 'pending'; return <li key={s.title}><button type="button" className={c} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}><i aria-hidden /><span>{s.title}</span><span>{u[c]}</span></button></li> })}</ol>
          </section>
          <section>
            <h2>{u.equipment}</h2>
            <dl>
              <dt>{u.role}</dt><dd>{text.stations[shown]}</dd>
              <dt>{u.state}</dt><dd>{shown === active ? u.active : u.idle}</dd>
              {shown === active && param ? <><dt>{u.parameters}</dt><dd>{param}</dd></> : null}
              <dt>{u.source}</dt><dd>{u.sourceValue}</dd>
            </dl>
          </section>
          <section>
            <h2>{u.events}</h2>
            <ul className="atlas-log" tabIndex={0} aria-label={u.events}>{events.map((e, i) => <li key={events.length - i}><span>{clock(e.at)}</span><span>{e.text}</span></li>)}</ul>
          </section>
        </div>
      </div>
    </div>
  )
}
