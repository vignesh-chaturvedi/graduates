// The reveal chart: 24 hours of price as a ratio of the T0 price, on a log scale, with the
// T0 line, the 20% rug line and markers where liquidity was pulled.

import type { PricePath } from '@graduates/shared'
import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Line, Polyline } from 'react-native-svg'

import { Muted } from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

export function PricePathChart({ path, color, height = 110 }: { path: PricePath; color: string; height?: number }) {
  const [width, setWidth] = useState(0)
  const ratios = path.ratios.length > 1 ? path.ratios : [1, ...path.ratios]
  const lo = Math.log(0.05)
  const hi = Math.log(Math.max(2, ...ratios.map((r) => (r > 0 ? r : 1))))
  const y = (r: number) => {
    const v = Math.log(Math.max(0.05, r > 0 ? r : 0.05))
    return 6 + (1 - (v - lo) / (hi - lo)) * (height - 12)
  }
  const x = (i: number) => (i / (ratios.length - 1)) * width
  const span = path.stepSec * (ratios.length - 1)
  const points = ratios.map((r, i) => `${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(' ')
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`Price over 24 hours, ending at ${Math.round((ratios[ratios.length - 1] ?? 1) * 100)}% of the starting price`}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          <Line x1={0} x2={width} y1={y(1)} y2={y(1)} stroke={colors.mutedDark} strokeDasharray="4 4" strokeWidth={1} />
          <Line x1={0} x2={width} y1={y(0.2)} y2={y(0.2)} stroke={colors.rug} strokeDasharray="2 5" strokeWidth={1} />
          <Polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
          {path.removals.map(([at, usd], i) => (
            <Circle
              key={i}
              cx={(at / span) * width}
              cy={height - 5}
              r={Math.min(6, 2 + Math.log10(Math.max(10, usd)))}
              fill={colors.rug}
            />
          ))}
        </Svg>
      ) : (
        <View style={{ height }} />
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Muted size={10}>T0</Muted>
        <Muted size={10}>dashed: T0 price and the 20% rug line</Muted>
        <Muted size={10}>+24h</Muted>
      </View>
    </View>
  )
}
