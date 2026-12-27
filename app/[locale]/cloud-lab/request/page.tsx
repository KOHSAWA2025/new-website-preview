import { Apply } from '@/components/Apply'
import { InquiryForm } from '@/components/InquiryForm'
import type { FormsContent } from '@/inquiry/copy'
import { content } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/cloud-lab/request', content<FormsContent>('forms', l).cloudLab.meta!) }
export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), f = content<FormsContent>('forms', l)
  return <Apply copy={f.cloudLab}><InquiryForm kind="cloudLab" locale={l} copy={f.cloudLab} common={f.common} /></Apply>
}
