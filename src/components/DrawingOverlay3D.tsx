import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector2, Vector3 } from 'three'
import type { SinkGeometry } from '../lib/sinkGeometry'
import { sinkDrawingDimensions } from './sinkDrawingDimensions'
import { sinkDrawingLines } from './sinkDrawingLines'

type Box = { x: number; y: number; w: number; h: number }
type Segment = [Vector2, Vector2]
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

function crowds([a, b]: Segment, [c, d]: Segment) {
  const ab = b.clone().sub(a), cd = d.clone().sub(c)
  const ac = c.clone().sub(a), ad = d.clone().sub(a)
  if (ab.cross(ac) * ab.cross(ad) < 0 && cd.cross(a.clone().sub(c)) * cd.cross(b.clone().sub(c)) < 0) return true
  const length = ab.length()
  const axis = ab.divideScalar(length)
  if (Math.abs(axis.dot(cd.normalize())) < .94) return false
  const cAlong = axis.dot(ac), dAlong = axis.dot(ad)
  const first = Math.max(0, Math.min(cAlong, dAlong))
  const last = Math.min(length, Math.max(cAlong, dAlong))
  if (first >= last) return false
  const cAcross = axis.cross(ac), dAcross = axis.cross(ad)
  const across = (along: number) => cAcross + (dAcross - cAcross) * (along - cAlong) / (dAlong - cAlong)
  return Math.min(Math.abs(across(first)), Math.abs(across(last))) < 16
}

export function DrawingOverlay3D({ g, scale, linesOnly, labels }: {
  g: SinkGeometry; scale: number; linesOnly: boolean; labels?: RefObject<SVGGElement | null>
}) {
  const drawing = useMemo(() => {
    const toWorld = (point: [number, number, number]) => new Vector3(...point).multiplyScalar(scale)
    const { lines, faces } = sinkDrawingLines(g)
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(faces.flat().map(value => value * scale), 3))
    return {
      geometry,
      lines: lines.map(toWorld),
      measures: sinkDrawingDimensions(g).map(({ name, mm, spans }) => {
        const projectedSpans = spans.map(([a, b]) => [toWorld(a), toWorld(b)] as const)
        const [a, b] = projectedSpans[0]
        return { name, label: String(Math.round(mm * 10) / 10) + ' mm',
          spans: projectedSpans, axis: b.clone().sub(a).normalize() }
      }),
    }
  }, [g, scale])
  const depthMaterial = useMemo(() => new MeshBasicMaterial({
    side: DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  }), [])
  const depth = useMemo(() => new Mesh(drawing.geometry, depthMaterial), [drawing.geometry, depthMaterial])
  useEffect(() => () => drawing.geometry.dispose(), [drawing.geometry])
  useEffect(() => () => depthMaterial.dispose(), [depthMaterial])
  const drawnFrame = useRef('')

  useFrame(({ camera, size }) => {
    const layer = labels?.current
    if (!layer) return
    camera.updateMatrixWorld()
    const { width, height } = size
    const frame = [width, height, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].join(',')
    if (drawnFrame.current === frame) return
    drawnFrame.current = frame

    const ns = 'http://www.w3.org/2000/svg'
    const content = document.createDocumentFragment()
    const project = (point: Vector3) => {
      const p = point.clone().project(camera)
      return { position: new Vector2((p.x + 1) * width / 2, (1 - p.y) * height / 2), depth: p.z }
    }
    const outline = drawing.lines.map(project)
    if (!outline.length || outline.some(point => point.depth < -1 || point.depth > 1)) {
      layer.replaceChildren()
      return
    }

    const used: Box[] = []
    const usedLines: Segment[] = []
    const viewport = layer.ownerSVGElement?.getBoundingClientRect()
    if (viewport) {
      for (const item of layer.closest('.preview-3d')?.querySelectorAll('.view-3d-toolbar, .view-3d-help, .fall-3d-indicator, .photo-3d-status:not([hidden])') ?? []) {
        const r = item.getBoundingClientRect()
        used.push({ x: r.left - viewport.left - 4, y: r.top - viewport.top - 4, w: r.width + 8, h: r.height + 8 })
      }
    }
    const inside = (p: Vector2) => p.x >= 5 && p.x <= width - 5 && p.y >= 5 && p.y <= height - 5
    const point = ({ x, y }: Vector2) => x.toFixed(1) + ',' + y.toFixed(1)
    const line = (a: Vector2, b: Vector2) => 'M' + point(a) + 'L' + point(b)

    const viewDirection = camera.getWorldDirection(new Vector3())
    for (const { name, label, spans, axis: measureAxis } of drawing.measures) {
      if (Math.abs(viewDirection.dot(measureAxis)) > .985) continue
      const halfText = label.length * 3.65 + 5
      const candidates = spans.flatMap(([a, b]) => {
        const p = project(a).position, q = project(b).position
        const axis = q.clone().sub(p)
        const length = axis.length()
        if (!Number.isFinite(length) || length < 18) return []
        const u = axis.divideScalar(length)
        const normal = new Vector2(-u.y, u.x)
        const angle = Math.atan2(u.y, u.x) * 180 / Math.PI
        const rotation = angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle
        return [1, -1].flatMap(sign => {
          const n = normal.clone().multiplyScalar(sign)
          const offset = outline.reduce((max, vertex) => Math.max(max, n.dot(vertex.position)), -Infinity) - n.dot(p)
          return [18, 40, 62, 84].map(gap => {
            const start = p.clone().addScaledVector(n, offset + gap)
            const end = q.clone().addScaledVector(n, offset + gap)
            const midpoint = start.clone().lerp(end, .5)
            const split = length > halfText * 2 + 18
            const centre = midpoint.clone().addScaledVector(n, split ? 0 : 11)
            const w = Math.abs(u.x) * halfText + Math.abs(u.y) * 8
            const h = Math.abs(u.y) * halfText + Math.abs(u.x) * 8
            const box = { x: centre.x - w, y: centre.y - h, w: w * 2, h: h * 2 }
            return { p, q, n, u, start, end, midpoint, centre, box, split, rotation, score: offset + gap }
          })
        })
      }).sort((a, b) => a.score - b.score)
      const placement = candidates.find(({ start, end, box }) =>
        inside(start) && inside(end) && inside(new Vector2(box.x, box.y)) && inside(new Vector2(box.x + box.w, box.y + box.h))
        && !used.some(other => overlaps(box, other))
        && !usedLines.some(other => crowds([start, end], other)))
      if (!placement) continue
      const { p, q, n, u, start, end, midpoint, centre, box, split, rotation } = placement
      used.push(box)
      usedLines.push([start, end])

      const group = document.createElementNS(ns, 'g')
      group.setAttribute('data-dimension', name)
      const extensions = document.createElementNS(ns, 'path')
      extensions.setAttribute('class', 'dimension-extension')
      extensions.setAttribute('d', line(p.clone().addScaledVector(n, 3), start.clone().addScaledVector(n, 4))
        + line(q.clone().addScaledVector(n, 3), end.clone().addScaledVector(n, 4)))

      const arrows = document.createElementNS(ns, 'path')
      const arrow = (tip: Vector2, sign: number) => {
        const tail = tip.clone().addScaledVector(u, sign * 6)
        return line(tail.clone().addScaledVector(n, 2.5), tip) + 'L' + point(tail.clone().addScaledVector(n, -2.5))
      }
      const span = split
        ? line(start, midpoint.clone().addScaledVector(u, -halfText)) + line(midpoint.clone().addScaledVector(u, halfText), end)
        : line(start, end)
      arrows.setAttribute('d', span + arrow(start, 1) + arrow(end, -1))

      const text = document.createElementNS(ns, 'text')
      text.setAttribute('transform', 'translate(' + point(centre) + ') rotate(' + rotation.toFixed(1) + ')')
      text.textContent = label
      group.append(extensions, arrows, text)
      content.append(group)
    }
    layer.replaceChildren(content)
  })

  useEffect(() => {
    drawnFrame.current = ''
    const layer = labels?.current
    return () => layer?.replaceChildren()
  }, [drawing, labels, linesOnly])

  return linesOnly ? <>
    <primitive object={depth} renderOrder={-1} />
    {drawing.lines.length > 0 && <Line segments points={drawing.lines} color="#292b2a" lineWidth={1.4} />}
  </> : null
}
