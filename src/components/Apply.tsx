import { Phrases } from '@/components/Phrases'
import { breaks } from '@/lib/i18n'
import type { ReactNode } from 'react'
import type { FormCopy } from '@/inquiry/copy'

/** Layout shared by the Cloud Lab and membership applications. */
export function Apply({ copy, children }: { copy: FormCopy; children: ReactNode }) {
  return (
    <div className="apply">
      <section className="apply-intro dark"><div>
        <h1><Phrases text={breaks(copy.title)} /></h1><p className="lead">{copy.lead}</p><p>{copy.intro}</p>
        <h2>{copy.reviewTitle}</h2><ol className="rv">{copy.review.map((r) => <li key={r.title}><strong style={{ fontWeight: 500 }}>{r.title}</strong><span>{r.text}</span></li>)}</ol>
        <h2>{copy.privacyTitle}</h2><p className="pv">{copy.privacy}</p>
      </div></section>
      <section className="apply-form">{children}</section>
    </div>
  )
}
