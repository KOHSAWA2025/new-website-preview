import 'server-only'
import { content } from './content'
import type { Locale } from './i18n'

type Raw = { usdToJpy: number; consumptionTaxPercent: number; applicationFeeUsd: number; tiers: { id: string; annualUsd: number; initiationUsd: number }[] }
/** "incl" includes consumption tax and is always the main price shown to consumers. */
export type Price = { incl: string; excl: string }

/** Membership prices in the page's currency. The only source is content/pricing.yaml. */
export function pricing(locale: Locale) {
  const raw = content<Raw>('pricing', locale)
  const format = (x: number) => (locale === 'ja' ? `${x.toLocaleString('ja-JP')}円` : `USD ${x.toLocaleString('en-US')}`)
  const price = (usd: number): Price => {
    const net = locale === 'ja' ? Math.round(usd * raw.usdToJpy) : usd
    return { incl: format(Math.round((net * (100 + raw.consumptionTaxPercent)) / 100)), excl: format(net) }
  }
  const applicationFee = price(raw.applicationFeeUsd)
  return {
    rate: raw.usdToJpy,
    taxPercent: raw.consumptionTaxPercent,
    applicationFee,
    /** Replaces {fee} and {feeExcl} in a text. */
    fill: (text: string) => text.replace('{fee}', applicationFee.incl).replace('{feeExcl}', applicationFee.excl),
    tiers: raw.tiers.map((t) => ({
      id: t.id,
      annual: price(t.annualUsd),
      initiation: price(t.initiationUsd),
      application: applicationFee,
      firstYear: price(t.annualUsd + t.initiationUsd + raw.applicationFeeUsd),
    })),
  }
}
