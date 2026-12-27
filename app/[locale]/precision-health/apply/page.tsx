import { Apply } from '@/components/Apply'
import { InquiryForm } from '@/components/InquiryForm'
import { Policy, type PolicyCopy } from '@/components/Policy'
import type { FormsContent } from '@/inquiry/copy'
import { content } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'
import { pricing } from '@/lib/pricing'

type M = { membership: { labels: { annual: string; incl: string }; tiers: Record<string, { name: string }>; policy: PolicyCopy } }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/precision-health/apply', content<FormsContent>('forms', l).membership.meta!) }
export default async function Page({ params, searchParams }: PageProps & { searchParams: Promise<{ tier?: string }> }) {
  const l = await getLocale(params), f = content<FormsContent>('forms', l), p = pricing(l), m = content<M>('precision-health', l).membership
  const copy = structuredClone(f.membership)
  copy.fields.ackFee.label = p.fill(copy.fields.ackFee.label)
  const tier = (await searchParams).tier
  return (
    <Apply copy={copy}>
      <InquiryForm kind="membership" locale={l} copy={copy} common={f.common} initial={tier ? { tier } : {}}
        tiers={p.tiers.map((t) => ({ id: t.id, name: m.tiers[t.id].name, fee: `${m.labels.annual} ${t.annual.incl} (${m.labels.incl})` }))}
        policy={<Policy copy={m.policy} fill={p.fill} locale={l} />} />
    </Apply>
  )
}
