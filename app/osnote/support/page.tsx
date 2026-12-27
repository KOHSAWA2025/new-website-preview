/* eslint-disable react-refresh/only-export-components */

import type { Metadata } from 'next'
import { osnoteCopy } from '../../../src/content/osnote'
import { OsNotePage } from '../../../src/views/OsNote'

export const metadata: Metadata = { title: `${osnoteCopy.en.supportTitle} | Os‘Note` }

export default function Page() {
  return <OsNotePage kind="support" />
}
