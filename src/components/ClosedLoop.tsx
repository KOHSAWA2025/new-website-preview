/** Nine steps on one ring, colored by where they happen. */
export function ClosedLoop({ steps, labels }: { steps: { side: 'digital' | 'physical' | 'human'; title: string; text: string }[]; labels: Record<'digital' | 'physical' | 'human', string> }) {
  const R = 210, c = 300, n = steps.length
  const at = (i: number, r = R) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return [+(c + Math.cos(a) * r).toFixed(1), +(c + Math.sin(a) * r).toFixed(1)] }
  return (
    <div className="loop">
      <div>
        <svg viewBox="0 0 600 600" aria-hidden>
          <circle cx={c} cy={c} r={R} fill="none" stroke="#5c8475" strokeWidth="1.5" />
          {Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return <line key={i} x1={(c + Math.cos(a) * (R - 40)).toFixed(1)} y1={(c + Math.sin(a) * (R - 40)).toFixed(1)} x2={(c + Math.cos(a) * (R - (i % 8 ? 46 : 54))).toFixed(1)} y2={(c + Math.sin(a) * (R - (i % 8 ? 46 : 54))).toFixed(1)} stroke="#5c8475" /> })}
          <circle r="6" fill="#fff" className="pulse"><animateMotion dur="24s" repeatCount="indefinite" path={`M${c},${c - R} a${R},${R} 0 1 1 -0.1,0`} /></circle>
          {steps.map((s, i) => { const [x, y] = at(i); return (
            <g key={s.title}>
              <circle cx={x} cy={y} r="27" fill={s.side === 'physical' ? '#8fb3a3' : s.side === 'human' ? '#fff' : '#0b2b22'} stroke={s.side === 'human' ? '#fff' : '#8fb3a3'} strokeWidth="1.5" />
              <text x={x} y={y + 7} textAnchor="middle" fontSize="20" fill={s.side === 'digital' ? '#fff' : '#0b2b22'}>{i + 1}</text>
            </g>) })}
        </svg>
        <div className="legend">{(['digital', 'physical', 'human'] as const).map((k) => <span key={k}><i className={k} />{labels[k]}</span>)}</div>
      </div>
      <ol>{steps.map((s) => <li key={s.title}><div><strong>{s.title}</strong> <span>{s.text}</span></div></li>)}</ol>
    </div>
  )
}
