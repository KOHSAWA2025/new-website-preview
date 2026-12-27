import type { MetadataRoute } from 'next'
import { locales, SITE_URL } from '@/lib/i18n'
import { products } from '@/lib/products'
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ['', '/drug-discovery', '/cloud-lab', '/cloud-lab/instrument-atlas', '/cloud-lab/request', '/security', '/precision-health', '/precision-health/membership', '/precision-health/apply', '/engine', '/products', ...products('en').items.map((p) => `/products/${p.slug}`), '/company', '/contact', '/privacy', '/legal', '/commercial-transactions']
  return paths.flatMap((p) => locales.map((l) => ({ url: `${SITE_URL}/${l}${p}`, alternates: { languages: Object.fromEntries(locales.map((x) => [x, `${SITE_URL}/${x}${p}`])) } })))
}
