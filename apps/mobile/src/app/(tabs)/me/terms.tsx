import { TERMS } from '@graduates/shared'

import { LegalScreen } from '@/features/legal/legal-screen'

export default function TermsRoute() {
  return <LegalScreen doc={TERMS} />
}
