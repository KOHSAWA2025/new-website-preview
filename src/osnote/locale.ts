import { cookies } from 'next/headers'
/** /osnote/privacy and /osnote/support without a language follow the site's saved language. */
export const cookieLocale = async () => ((await cookies()).get('oslab.locale')?.value === 'ja' ? 'ja' : 'en') as 'en' | 'ja'
