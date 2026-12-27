import { Policy, type PolicyCopy } from '@/components/Policy'
import { Btn, Full, PageHero, Split } from '@/components/ui'
import { content, site, type Meta } from '@/lib/content'
import { breaks } from '@/lib/i18n'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'
import { pricing, type Price } from '@/lib/pricing'

type M = {
  meta: Meta; hero: Record<'title' | 'lead' | 'primary' | 'secondary', string>; tiersTitle: string; tiersText: string
  labels: Record<'annual' | 'initiation' | 'application' | 'firstYear' | 'incl' | 'excl' | 'services' | 'adds' | 'includesPrev' | 'compare' | 'included' | 'notIncluded' | 'apply' | 'showAll', string>
  taxNote: string; rateNote: string; tiers: Record<string, { name: string; line: string; services: string[] }>; policy: PolicyCopy
}
type C = { membership: M; boundaries: { title: string; text: string[] }; timeline: { title: string; value: string; approx: string; text: string; note: string } }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/precision-health/membership', content<C>('precision-health', l).membership.meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('precision-health', l), m = c.membership, p = pricing(l), L = m.labels, apply = `/${l}/precision-health/apply`
  const cost = (x: Price) => <dd>{x.incl}<small className="in">{L.incl}</small><small>{L.excl} {x.excl}</small></dd>
  return (
    <>
      <PageHero title={breaks(m.hero.title)} lead={m.hero.lead} art="precision-health" artLabel={site(l).divisions[3].graphic}><Btn href={apply}>{m.hero.primary}</Btn><Btn alt href="#policy">{m.hero.secondary}</Btn></PageHero>
      <Full title={m.tiersTitle} text={m.tiersText}>
        <div className="tiers">
          {p.tiers.map((t, i) => { const d = m.tiers[t.id], prev = p.tiers[i - 1]; return (
            <article className="tier" key={t.id}>
              <h3>{d.name}</h3><p className="line">{d.line}</p>
              <p className="fee-l">{L.annual}</p><p className="fee num">{t.annual.incl}<small>{L.incl}</small></p><p className="fee-x num">{L.excl} {t.annual.excl}</p>
              <dl className="fees num"><div><dt>{L.initiation}</dt>{cost(t.initiation)}</div><div><dt>{L.application}</dt>{cost(t.application)}</div><div className="sum"><dt>{L.firstYear}</dt>{cost(t.firstYear)}</div></dl>
              <h4>{prev ? `${L.includesPrev} ${m.tiers[prev.id].name}` : L.services}</h4>
              <ul aria-label={prev ? L.adds : L.services}>{d.services.map((x) => <li key={x}>{x}</li>)}</ul>
              <Btn alt href={`${apply}?tier=${t.id}`}>{L.apply}</Btn>
            </article>) })}
        </div>
        <p className="note">{m.rateNote.replace('{rate}', String(p.rate))} {m.taxNote.replace('{tax}', String(p.taxPercent))}</p>
        <details className="compare"><summary>{L.showAll}</summary><div className="scroll" tabIndex={0} role="region" aria-label={L.compare}><table className="table">
          <caption className="vh">{L.compare}</caption>
          <thead><tr><th scope="col">{L.services}</th>{p.tiers.map((t) => <th scope="col" className="c" key={t.id}>{m.tiers[t.id].name}</th>)}</tr></thead>
          <tbody>{p.tiers.flatMap((t, i) => m.tiers[t.id].services.map((s) => <tr key={t.id + s}><th scope="row">{s}</th>{p.tiers.map((x, j) => <td className="c" key={x.id}><i className={j >= i ? 'dot on' : 'dot'} aria-hidden /><span className="vh">{j >= i ? L.included : L.notIncluded}</span></td>)}</tr>))}</tbody>
        </table></div></details>
      </Full>
      <section className="sec off"><div className="wrap"><Policy copy={m.policy} fill={p.fill} locale={l} /></div></section>
      <Split title={c.timeline.title} text={c.timeline.text}><p className="period num">{c.timeline.value}</p><p>{c.timeline.approx}</p><p className="note">{c.timeline.note}</p></Split>
      <Split title={c.boundaries.title}><div className="letter">{c.boundaries.text.map((x) => <p key={x}>{x}</p>)}</div></Split>
      <section className="cta dark"><div className="wrap"><h2>{m.hero.title}</h2><Btn href={apply}>{m.hero.primary}</Btn></div></section>
    </>
  )
}
