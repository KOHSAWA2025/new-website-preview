import { NextResponse, type NextRequest } from 'next/server'

const COOKIE = 'oslab.locale'

/** Sends addresses without a language to /en or /ja: saved choice first, then the browser's preference. */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  if (/^\/(en|ja)(\/|$)/.test(pathname)) return NextResponse.next()
  const saved = req.cookies.get(COOKIE)?.value
  const first = (req.headers.get('accept-language') ?? '')
    .split(',')
    .map((x) => x.trim().slice(0, 2).toLowerCase())
    .find((x) => x === 'en' || x === 'ja')
  const locale = saved === 'en' || saved === 'ja' ? saved : (first ?? 'en')
  const res = NextResponse.redirect(new URL(`/${locale}${pathname === '/' ? '' : pathname}${search}`, req.url), 307)
  res.headers.set('Vary', 'Accept-Language, Cookie')
  return res
}

// Os' Note legal pages keep their published addresses, so they are excluded here.
export const config = { matcher: ['/((?!api/|_next/|osnote/|.*\\..*).*)'] }
