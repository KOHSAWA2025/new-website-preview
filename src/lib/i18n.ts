export const locales = ['en', 'ja'] as const
/** Lets long Japanese titles break between words. */
export const breaks = (s: string) => s.replace('プライベートメンバーシップ', 'プライベート\u200bメンバーシップ')

export type Locale = (typeof locales)[number]
export const isLocale = (v: string): v is Locale => v === 'en' || v === 'ja'
export const SITE_URL = 'https://www.oslab.co.jp'
export const divisionKeys = ['drug-discovery', 'cloud-lab', 'security', 'precision-health'] as const
export type DivisionKey = (typeof divisionKeys)[number]
