import type { ReactNode, Ref } from 'react'
import { describeFall, type SinkGeometry } from '../lib/sinkGeometry'
import { AxonometricView, FrontView, PaletteContext, sectionShownHeight, SideView, SvgDefs, TopView, topViewFrame, type DrawingPalette } from './TechnicalSvg'

/** A4 drawing insert for the quotation. Units are twice PDF points. */
export const SHEET_WIDTH = 1190
export const SHEET_HEIGHT = 1684
const PAGE = '#f4efe8'
const INK = '#26231e'
const RULE = '#d8cdc1'
const LEFT = 64
const RIGHT = SHEET_WIDTH - LEFT
const quotePalette: DrawingPalette = {
  ink: INK, mid: '#8a8377', pale: RULE, cut: '#f7f3ed', paper: PAGE, slab: '#fbf9f5', basin: '#e9e1d6',
  faceFront: '#e9e1d6', faceRight: '#d3c6b6', opening: '#e9e1d6', rim: '#fbf9f5', soft: '#8a8377', lw: .7,
}

function Heading({ x = LEFT, y, title }: { x?: number; y: number; title: string }) {
  return <text x={x} y={y} className="qs-section">{title}</text>
}

/** Crop each view to its geometry and dimensions before fitting it. */
function Placed({ box, slot, children }: { box: { x: number; y: number; w: number; h: number }; slot: { x: number; y: number; w: number; h: number }; children: ReactNode }) {
  const s = Math.min(slot.w / box.w, slot.h / box.h)
  const tx = slot.x + (slot.w - box.w * s) / 2 - box.x * s
  const ty = slot.y + (slot.h - box.h * s) / 2 - box.y * s
  return <g transform={`translate(${tx} ${ty}) scale(${s})`}>{children}</g>
}

export function ClientPreview({ g, svgRef }: { g: SinkGeometry; svgRef?: Ref<SVGSVGElement> }) {
  const d = g.design
  const { fall, to } = describeFall(g)
  const upstand = d.upstandEnabled ? d.backUpstandHeight : 0
  const plan = topViewFrame(d, true)
  const wallTop = d.mountingType === 'Wall Mounted' || d.tapType === 'Wall Mounted' ? 12 : 4
  const planBox = { x: plan.ox - 38, y: plan.oy - wallTop, w: plan.w + 56, h: plan.h + wallTop + 42 }

  const sectionH = sectionShownHeight(g, true).shown + Math.min(upstand, 35)
  const sideScale = Math.min(330 / d.overallDepth, 165 / sectionH)
  const sectionBox = { x: 24, y: 66, w: d.overallDepth * sideScale + 100, h: sectionH * sideScale + 76 }

  const drawerHeights = d.drawersEnabled ? d.drawerHeights.slice(0, d.drawerCount) : []
  const drawerHeight = drawerHeights.length ? d.drawerTopGap + drawerHeights.reduce((a, b) => a + b, 0) + Math.max(0, drawerHeights.length - 1) * d.drawerGap : 0
  const frontHeight = d.overallHeight + upstand + drawerHeight
  const frontWidth = Math.max(d.overallWidth, d.drawersEnabled && !d.drawerAutoWidth ? d.drawerWidth : 0)
  const frontScale = Math.min(360 / frontWidth, 185 / frontHeight)
  const frontBox = { x: 235 - frontWidth * frontScale / 2 - 42, y: 48, w: frontWidth * frontScale + 94, h: frontHeight * frontScale + 72 }

  const rows: [string, string][] = [
    ['OVERALL SIZE', `${d.overallWidth} × ${d.overallDepth} × ${d.overallHeight} mm`],
    ['BASIN OPENING', `${d.basinCount > 1 ? `${d.basinCount} × ` : ''}${Math.round(g.basins[0].width)} × ${Math.round(g.basinDepth)} mm`],
    ['RIMS  LEFT / RIGHT / FRONT / REAR', `${g.edgeLeft} / ${g.edgeRight} / ${g.edgeFront} / ${g.edgeBack} mm`],
    [g.fallToDrain ? 'DEPTH BELOW TOP  WALLS / DRAIN' : 'DEPTH BELOW TOP  FRONT / REAR', `${Math.round(g.fallToDrain ? g.bowlDepthRear : g.bowlDepthFront)} / ${Math.round(g.fallToDrain ? g.bowlDepthDrain : g.bowlDepthRear)} mm`],
    ['BASE', to === 'level' ? 'Flat' : `${fall} mm fall to ${to}`],
    ['MOUNTING', `${d.mountingType}${d.wallToWall ? ' / wall to wall' : ''}`],
    ['UPSTANDS', d.upstandEnabled ? `${upstand} mm / ${d.sideUpstandsEnabled ? 'rear & both sides' : 'rear'}` : 'None'],
    ['PORCELAIN', d.material || 'Selection to be confirmed'],
    [d.slabConfirmed ? 'FINISH / THICKNESS' : 'FINISH', `${d.finish}${d.slabConfirmed ? ` / ${d.porcelainThickness} mm` : ''}`],
    ['DRAIN', d.drainType === 'Concealed Linear' ? `Concealed / ${d.coverPlateDepth} mm cover` : `${d.drainType} / ${d.drainPosition.toLowerCase()}`],
    ['TAPS / OVERFLOW', `${d.tapType === 'Deck Mounted' ? `${g.tapHoles.length} deck tap holes` : d.tapType === 'Wall Mounted' ? 'Wall-mounted tap' : 'No tap'} / ${d.overflow ? 'overflow' : 'no overflow'}`],
  ]
  if (d.drawersEnabled || d.vanityCladding || d.shelfCount) rows.push(['VANITY', [d.drawersEnabled && `${d.drawerCount} drawers`, d.vanityCladding && 'porcelain clad', d.shelfCount > 0 && `${d.shelfCount} shelves`].filter(Boolean).join(' / ')])

  return <svg ref={svgRef} className="technical-svg client-sheet quote-sheet drawing-insert" viewBox={`0 0 ${SHEET_WIDTH} ${SHEET_HEIGHT}`} role="img" aria-label="Client design sheet">
    <PaletteContext.Provider value={quotePalette}>
      <SvgDefs />
      <rect width={SHEET_WIDTH} height={SHEET_HEIGHT} fill={PAGE} />
      <text x={LEFT} y="44" className="qs-running">{d.reference}</text>
      <text x={RIGHT} y="44" textAnchor="end" className="qs-running">Dimensions in mm · Not to scale</text>

      <Heading y={88} title="TOP VIEW" />
      <Placed box={planBox} slot={{ x: LEFT, y: 108, w: RIGHT - LEFT, h: 384 }}>
        <TopView g={g} compact showDimensions />
      </Placed>

      <Heading y={536} title="SECTION · FRONT TO BACK" />
      <Placed box={sectionBox} slot={{ x: LEFT - 12, y: 568, w: 620, h: 390 }}>
        <SideView g={g} compact showDimensions detail />
      </Placed>
      <text x={LEFT} y={560} className="qs-running">Enlarged basin detail · Upstand and apron interrupted where shown</text>
      <Heading x={744} y={536} title="FRONT ELEVATION" />
      <Placed box={frontBox} slot={{ x: 720, y: 568, w: 406, h: 390 }}>
        <FrontView g={g} compact showDimensions />
      </Placed>

      <Heading y={1030} title="AXONOMETRIC" />
      <AxonometricView g={g} sheet={{ x: LEFT - 12, y: 1054, width: 630, height: 540 }} />
      <Heading x={744} y={1030} title="DESIGN DETAILS" />
      {rows.map(([label, value], i) => <g key={label} transform={`translate(744 ${1068 + i * 47})`}>
        <text className="qs-key-label">{label}</text>
        <text y="21" className="qs-key-value" textLength={value.length > 39 ? RIGHT - 744 : undefined} lengthAdjust="spacingAndGlyphs">{value}</text>
      </g>)}
    </PaletteContext.Provider>
  </svg>
}
