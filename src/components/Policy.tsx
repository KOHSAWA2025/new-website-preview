import Link from 'next/link'

export type PolicyCopy = Record<'title' | 'lead' | 'rule' | 'whateverTitle' | 'today' | 'contract' | 'disclosureLink', string> & { whatever: string[] }
/** Application fee and refund policy. Always shown in full, never in small print. */
export function Policy({ copy, fill, locale, heading = 'h2' }: { copy: PolicyCopy; fill: (text: string) => string; locale: string; heading?: 'h2' | 'h3' }) {
  const H = heading, Sub = heading === 'h2' ? 'h3' : 'h4'
  return (
    <div className="policy" id="policy">
      <H style={{ fontSize: '1.5rem', marginBottom: 16 }}>{copy.title}</H>
      <p className="big">{fill(copy.lead)}</p><p className="big rule">{copy.rule}</p>
      <Sub className="sub">{copy.whateverTitle}</Sub><ul className="tags">{copy.whatever.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="terms">{copy.today}</p><p className="terms">{copy.contract}</p>
      <p className="terms"><Link href={`/${locale}/commercial-transactions`} target="_blank">{copy.disclosureLink}</Link></p>
    </div>
  )
}
