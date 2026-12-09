// The privacy policy or the terms, from the same text the API serves at /privacy and /terms.

import { LEGAL_CONTACT_URL, type LegalDoc } from '@graduates/shared'
import { Linking, Pressable, ScrollView } from 'react-native'

import { Body, Display, Muted, Strong } from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

export function LegalScreen({ doc }: { doc: LegalDoc }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.ink }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
      <Display>{doc.title}</Display>
      <Muted>Last updated {doc.updated}</Muted>
      <Body>{doc.intro}</Body>
      {doc.sections.map((s) => (
        <ScrollSection key={s.heading} heading={s.heading} paragraphs={s.paragraphs} />
      ))}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(LEGAL_CONTACT_URL)} style={{ paddingVertical: 10 }}>
        <Strong color={colors.royalLight}>Contact us on GitHub</Strong>
      </Pressable>
    </ScrollView>
  )
}

function ScrollSection({ heading, paragraphs }: { heading: string; paragraphs: string[] }) {
  return (
    <>
      <Strong size={17} style={{ marginTop: 14 }}>
        {heading}
      </Strong>
      {paragraphs.map((p) => (
        <Body key={p} color={colors.mutedDark}>
          {p}
        </Body>
      ))}
    </>
  )
}
