import 'server-only'
import { content, type Item, type Meta } from './content'
import type { DivisionKey, Locale } from './i18n'
export type Product = { slug: string; name: string; division: DivisionKey; icon: string; tagline: string; platform: string; status?: string; description: string; overview: string[]; functions: Item[]; technical: Item[]; applications: string[]; limits: string[]; shots: { file: string; alt: string }[]; privacyPath?: string; supportPath?: string }
export type Products = { meta: Meta; hero: { title: string; lead: string }; labels: Record<'overview' | 'functions' | 'technical' | 'applications' | 'limits' | 'division' | 'view' | 'privacy' | 'support' | 'inquiry', string>; items: Product[] }
export const products = (l: Locale) => content<Products>('products', l)
