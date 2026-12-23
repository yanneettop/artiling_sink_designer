import type { SinkGeometry } from '../lib/sinkGeometry'

export type Point = [number, number, number]

/** Drawing coordinates in mm, with the origin at the centre of the deck. */
export function sinkDrawingLines(g: SinkGeometry) {
  const d = g.design
  const lines: Point[] = []
  const faces: Point[] = []
  const drawn = new Set<string>()

  function edge(a: Point, b: Point) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const key = [a.join(','), b.join(',')].sort().join('/')
    if (length < .05 || drawn.has(key)) return
    drawn.add(key)
    lines.push(a, b)
  }

  function face(points: Point[], outline = true) {
    for (let i = 1; i < points.length - 1; i++) faces.push(points[0], points[i], points[i + 1])
    if (outline) points.forEach((point, i) => edge(point, points[(i + 1) % points.length]))
  }

  function deck(left: number, right: number, rear: number, front: number, y = 0): Point[] {
    return [[left, y, rear], [right, y, rear], [right, y, front], [left, y, front]]
  }

  function sides(top: Point[], bottom: Point[]) {
    top.forEach((a, i) => {
      const j = (i + 1) % top.length
      face([a, top[j], bottom[j], bottom[i]])
    })
  }

  function circle(x: number, y: number, z: number, diameter: number) {
    const r = diameter / 2
    const points: Point[] = Array.from({ length: 48 }, (_, i) => {
      const angle = i * Math.PI / 24
      return [x + r * Math.cos(angle), y, z + r * Math.sin(angle)]
    })
    points.forEach((point, i) => lines.push(point, points[(i + 1) % points.length]))
  }

  const l = -d.overallWidth / 2, r = -l
  const b = -d.overallDepth / 2, f = -b
  const bottomY = -d.overallHeight
  const rear = b + g.edgeBack, front = f - g.edgeFront
  const shellTop = deck(l, r, b, f)
  const shellBottom = deck(l, r, b, f, bottomY)
  sides(shellTop, shellBottom)
  face(shellBottom, false)
  face(deck(l, r, b, rear), false)
  face(deck(l, r, front, f), false)
  let rimLeft = l
  g.basins.forEach((basin, i) => {
    const left = l + basin.x, right = left + basin.width
    const drain = g.drains[i]
    const x = l + drain.x, z = b + drain.y
    const rearY = -g.bowlDepthRear, frontY = -g.bowlDepthFront
    const floorStart = front - g.slopeRun
    const opening = deck(left, right, rear, front)
    const floor: Point[] = [[left, rearY, rear], [right, rearY, rear], [right, frontY, front], [left, frontY, front]]
    face(deck(rimLeft, left, rear, front), false)
    rimLeft = right
    if (g.fallToDrain) {
      sides(opening, floor)
      const centre: Point = [x, -g.bowlDepthDrain, z]
      floor.forEach((point, j) => face([point, floor[(j + 1) % floor.length], centre]))
    } else if (g.concealedLid) {
      const lid = g.concealedLid
      face([opening[0], opening[1], floor[1], floor[0]])
      face([opening[2], opening[3], floor[3], floor[2]])
      for (const [x, i, j] of [[left, 0, 3], [right, 1, 2]]) {
        const breakPoint: Point = [x, rearY, floorStart]
        face([opening[i], opening[j], floor[j], breakPoint, floor[i]])
      }
      face(deck(left, right, rear, rear + lid.depth, rearY))
      face(deck(left, right, rear + lid.depth, floorStart, -g.drainChannelBottom), false)
      face([[left, rearY, floorStart], [right, rearY, floorStart], floor[2], floor[3]])
      circle(x, rearY + .1, z, lid.valveDiameter)
    } else {
      sides(opening, floor)
      face(floor)
    }
    if (d.drainType === 'Circular') circle(x, -g.bowlDepthDrain + .1, z, d.drainDiameter)
    if (d.drainType === 'Linear') {
      const halfLength = Math.min(d.drainLength, basin.width) / 2
      const at = (depth: number) => rearY + (frontY - rearY) * (depth - floorStart) / g.slopeRun + .1
      const z0 = z - d.drainWidth / 2, z1 = z + d.drainWidth / 2
      face([[x - halfLength, at(z0), z0], [x + halfLength, at(z0), z0], [x + halfLength, at(z1), z1], [x - halfLength, at(z1), z1]])
    }
  })
  face(deck(rimLeft, r, rear, front), false)

  if (d.tapType === 'Deck Mounted') {
    for (const hole of g.tapHoles) circle(l + hole.x, .1, b + hole.y, d.tapHoleDiameter)
  }
  if (d.upstandEnabled && d.backUpstandHeight > 0) {
    const h = d.backUpstandHeight
    face([[l, 0, b], [r, 0, b], [r, h, b], [l, h, b]])
    if (d.sideUpstandsEnabled) {
      for (const x of [l, r]) {
        face([[x, 0, b], [x, 0, f], [x, h, f], [x, h, b]])
      }
    }
  }
  if (d.drawersEnabled) {
    const half = g.drawerWidth / 2
    let y = bottomY - d.drawerTopGap
    const top = y
    const heights = d.drawerHeights.slice(0, d.drawerCount)
    for (const h of heights) {
      face([[-half, y, f], [half, y, f], [half, y - h, f], [-half, y - h, f]])
      y -= h + d.drawerGap
    }
    if (heights.length) {
      const lower = y + d.drawerGap
      for (const x of [-half, half]) {
        face([[x, top, b], [x, top, f], [x, lower, f], [x, lower, b]])
      }
      face([[-half, top, b], [half, top, b], [half, lower, b], [-half, lower, b]])
      face(deck(-half, half, b, f, lower))
    }
  }
  return { lines, faces }
}
