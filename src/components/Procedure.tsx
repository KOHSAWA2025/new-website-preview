'use client'
import { useRef, useState } from 'react'

export type Stage = { title: string; summary: string; planned?: boolean; note?: string; groups: { title: string; planned?: boolean; items: string[] }[] }
export type Phase = { title: string; stages: Stage[] }

/** Numbered operating procedure. All text is in the page, so search and printing include closed stages. */
export function Procedure({ phases, labels }: { phases: Phase[]; labels: { openAll: string; closeAll: string; planned: string } }) {
  const box = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState(false)
  const start = (i: number) => phases.slice(0, i).reduce((n, p) => n + p.stages.length, 0)
  return (
    <div ref={box}>
      <div className="sop-tools">
        <button type="button" className="link-btn" onClick={() => { box.current!.querySelectorAll('details').forEach((d) => { d.open = !all }); setAll(!all) }}>{all ? labels.closeAll : labels.openAll}</button>
      </div>
      {phases.map((p, i) => (
        <div className="sop-phase" key={p.title}>
          <h3>{p.title}</h3>
          <div>
            {p.stages.map((s, j) => (
              <details className="stage" key={s.title} open={i === 0 && j === 0}>
                <summary>
                  <span className="n">{String(start(i) + j + 1).padStart(2, '0')}</span>
                  <div><strong>{s.title}{s.planned ? <span className="pill">{labels.planned}</span> : null}</strong><p>{s.summary}</p></div>
                  <i className="plus" aria-hidden />
                </summary>
                <div className="stage-body">
                  <div className="stage-groups">
                    {s.groups.map((g) => <div key={g.title}><h4>{g.title}{g.planned ? <span className="pill">{labels.planned}</span> : null}</h4><ul>{g.items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
                  </div>
                  {s.note ? <p className="note">{s.note}</p> : null}
                </div>
              </details>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
