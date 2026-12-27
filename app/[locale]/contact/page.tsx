import Link from 'next/link'
import { InquiryForm } from '@/components/InquiryForm'
import { PageHero, Split } from '@/components/ui'
import type { FormsContent } from '@/inquiry/copy'
import { content, site, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type S = { title: string; text: string; link: string }
type C = { meta: Meta; hero: { title: string; lead: string }; direct: string; phoneLabel: string; emailLabel: string; addressLabel: string; separate: { title: string; cloudLab: S; membership: S } }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/contact', content<C>('contact', l).meta) }
export default async function Page({ params, searchParams }: PageProps & { searchParams: Promise<{ subject?: string }> }) {
  const l = await getLocale(params), c = content<C>('contact', l), f = content<FormsContent>('forms', l), s = site(l), subject = (await searchParams).subject
  const card = (x: S, href: string) => <li key={href}><Link href={`/${l}${href}`}><h3>{x.title}</h3><p>{x.text}</p><span className="go">{x.link}</span></Link></li>
  return (
    <>
      <PageHero {...c.hero} art="engine" artLabel="" />
      <section className="sec"><div className="wrap split">
        <header><h2 style={{ fontSize: '1.5rem' }}>{c.direct}</h2>
          <dl className="fees contact"><div><dt>{c.phoneLabel}</dt><dd><a href={`tel:${s.phone}`}>{s.phone}</a></dd></div><div><dt>{c.emailLabel}</dt><dd><a href={`mailto:${s.email}`}>{s.email}</a></dd></div><div><dt>{c.addressLabel}</dt><dd style={{ whiteSpace: 'normal' }}>{s.address}</dd></div></dl></header>
        <InquiryForm key={subject} kind="contact" locale={l} copy={f.contact} common={f.common} initial={subject ? { category: subject } : {}} />
      </div></section>
      <Split title={c.separate.title} tone="off"><ul className="divs plain">{card(c.separate.cloudLab, '/cloud-lab/request')}{card(c.separate.membership, '/precision-health/apply')}</ul></Split>
    </>
  )
}
