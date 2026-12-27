import { NotFoundText } from '@/components/NotFoundText'
import { site } from '@/lib/content'
export default function NotFound() {
  const t = (l: 'en' | 'ja') => { const u = site(l).ui; return { title: u.notFoundTitle, text: u.notFoundText, link: u.backHome } }
  return <NotFoundText en={t('en')} ja={t('ja')} />
}
