import { LegalDoc, type LegalContent } from '@/components/LegalDoc'
import { content } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/commercial-transactions', content<LegalContent>('legal', l).commerce.meta) }
export default async function Page({ params }: PageProps) { return <LegalDoc locale={await getLocale(params)} name="commerce" /> }
