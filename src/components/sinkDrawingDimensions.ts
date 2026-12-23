import type { SinkGeometry } from '../lib/sinkGeometry'
import type { Point } from './sinkDrawingLines'

type Span = [Point, Point]
type Measure = { name: string; mm: number; spans: Span[] }

export function sinkDrawingDimensions(g: SinkGeometry): Measure[] {
  const d = g.design
  const l = -d.overallWidth / 2, r = -l
  const b = -d.overallDepth / 2, f = -b
  const upstand = d.upstandEnabled ? d.backUpstandHeight : 0
  const drawerHeights = d.drawersEnabled ? d.drawerHeights.slice(0, d.drawerCount) : []
  const cabinet = drawerHeights.length
    ? d.drawerTopGap + drawerHeights.reduce((sum, height) => sum + height, 0) + (drawerHeights.length - 1) * d.drawerGap
    : 0
  const lower = -d.overallHeight - cabinet
  const heightDepths = upstand > 0 && !d.sideUpstandsEnabled ? [b] : [b, f]
  const width = g.basins[0]?.width
  const rear = b + g.edgeBack, front = f - g.edgeFront
  const measures: Measure[] = [
    { name: 'Overall width', mm: d.overallWidth, spans: [b, f].map(z => [[l, 0, z], [r, 0, z]]) },
    { name: 'Overall depth', mm: d.overallDepth, spans: [l, r].map(x => [[x, 0, b], [x, 0, f]]) },
    { name: 'Overall height', mm: upstand - lower, spans: heightDepths.flatMap(z => {
      const halfWidth = cabinet ? g.drawerWidth / 2 : r
      return [-halfWidth, halfWidth].map(x => [[x, upstand, z], [x, lower, z]] as Span)
    }) },
  ]

  if (width) {
    measures.push({
      name: 'Basin opening width', mm: width,
      spans: g.basins.flatMap(basin => [rear, front].map(z => [
        [l + basin.x, 0, z], [l + basin.x + basin.width, 0, z],
      ] as Span)),
    }, {
      name: 'Basin opening depth', mm: g.basinDepth,
      spans: [l + g.basins[0].x, r - g.edgeRight].map(x => [[x, 0, rear], [x, 0, front]]),
    })
  }
  return measures
}
