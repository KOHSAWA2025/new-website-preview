import { Instrument_Sans, Noto_Sans_JP } from 'next/font/google'
// Downloaded at build time and served from our own domain.
const sans = Instrument_Sans({ subsets: ['latin', 'latin-ext'], variable: '--sans', display: 'swap' })
const jp = Noto_Sans_JP({ weight: ['400', '500', '600'], variable: '--jp', display: 'swap', preload: false })
export const fontClass = `${sans.variable} ${jp.variable}`
