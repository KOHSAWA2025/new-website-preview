import { Fragment } from 'react'

const KANA = /^[ぁ-ゖー]+$/, KATA = /^[ァ-ヺー]+$/, KANJI = /^[一-龠々]+$/, END = /^[、。・！？：」』）]+$/
const last = (s: string) => s.slice(-1)

/** Groups Japanese words with the particles that follow them. */
export function phrases(text: string): string[] {
  const out: string[] = []
  for (const part of text.split(/(\u200b|\s+)/)) {
    if (!part) continue
    if (/^[\s\u200b]+$/.test(part)) { out.push(part); continue }
    let fresh = true
    for (const { segment: w } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(part)) {
      const p = out[out.length - 1] ?? '', tail = /[^ァ-ヺー]?([ァ-ヺー]*)$/.exec(p)![1], kanji = /([一-龠々]*)$/.exec(p)![1]
      const joins = !fresh && (END.test(w) || /[「『（]$/.test(p) || (!END.test(last(p)) && (KANA.test(w) || (KATA.test(w) && tail) || (KANJI.test(w) && (w.length === 1 || (kanji && kanji.length + w.length <= 6))))))
      if (joins) out[out.length - 1] += w; else out.push(w)
      fresh = false
    }
  }
  return out
}

/** Japanese headlines: on phones each phrase stays on one line (see .ph). Safari has no automatic phrase breaking. */
export function Phrases({ text }: { text: string }) {
  if (!/[ぁ-ヺ一-龠]/.test(text)) return <>{text}</>
  return <>{phrases(text).map((p, i) => /^[\s\u200b]+$/.test(p) ? <Fragment key={i}>{p}</Fragment> : <span className="ph" key={i}>{p}</span>)}</>
}
