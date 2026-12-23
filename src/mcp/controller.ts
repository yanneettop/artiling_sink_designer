import { createDefaultDesign, createId, type SinkDesign } from '../types/sink'
import { applyOpeningRules, calculateGeometry } from '../lib/sinkGeometry'
import { validateGeometry } from '../lib/validation'
import { designAdvisories, quoteReadiness } from '../lib/review'
import { clientSummaryText } from '../lib/summary'
import { nextReference, persistDesign, sameDesign, saveDraft } from '../lib/storage'
import { priceDesign } from '../pricing/fromDesign'
import { commandSchemas, type CommandName } from './contract'

export interface DesignerState {
  design: SinkDesign; saved: SinkDesign[]; baseline: SinkDesign | null; showStart: boolean; revision: string
}

export function assess(design: SinkDesign) {
  const geometry = calculateGeometry(design)
  const errors = validateGeometry(geometry)
  const price = priceDesign(design)
  return { design, geometry, errors, price, warnings: [...price.warnings, ...designAdvisories(design)],
    readiness: quoteReadiness(design, price, errors), clientSummary: clientSummaryText(design, geometry, price),
    units: { dimensions: 'mm', currency: 'GBP' } }
}

export function patchDesign(current: SinkDesign, patch: Partial<SinkDesign>): SinkDesign {
  const next = applyOpeningRules(current, patch)
  if (patch.drainType === 'Circular' && current.drainType !== 'Circular' && patch.drainPosition === undefined) next.drainPosition = 'Centre'
  if (patch.drawerCount !== undefined) {
    const shared = current.drawerHeights[0] ?? 240
    next.drawerHeights = Array.from({ length: next.drawerCount }, (_, index) =>
      patch.drawerHeights?.[index] ?? (current.equalDrawerHeights ? shared : current.drawerHeights[index] ?? current.drawerHeights.at(-1) ?? 240))
  }
  if (next.equalDrawerHeights) next.drawerHeights = Array.from({ length: next.drawerCount }, () => next.drawerHeights[0] ?? 240)
  return next
}

export function executeCommand(name: CommandName, input: unknown, state: DesignerState): { state: DesignerState; value: unknown; changed: boolean } {
  const args = commandSchemas[name].parse(input) as Record<string, unknown>
  const dirty = state.baseline ? !sameDesign(state.baseline, state.design) : !state.showStart
  const snapshot = (current: DesignerState) => ({ ...assess(current.design), revision: current.revision,
    unsavedChanges: current.baseline ? !sameDesign(current.baseline, current.design) : !current.showStart, startScreen: current.showStart })
  if (name === 'sink_get_current') return { state, value: snapshot(state), changed: false }
  if (name === 'sink_list_saved') return { state, value: { designs: state.saved.map(({ id, reference, clientName, projectName, updatedAt, overallWidth, overallDepth, overallHeight }) => ({ id, reference, clientName, projectName, updatedAt, overallWidth, overallDepth, overallHeight })) }, changed: false }
  if (name === 'sink_evaluate') return { state, value: { ...assess(patchDesign(state.design, args.patch as Partial<SinkDesign>)), basedOnRevision: state.revision, saved: false }, changed: false }
  if (args.expectedRevision !== state.revision) throw new Error('REVISION_CONFLICT: The design changed. Call sink_get_current and review the latest design before retrying.')
  if ((name === 'sink_create' || name === 'sink_open') && dirty && !args.discardUnsaved) throw new Error('UNSAVED_CHANGES: Save the current design first, or set discardUnsaved only if the user requested discarding it.')
  const next: DesignerState = { ...state, revision: createId(), showStart: false }
  if (name === 'sink_create') { next.design = patchDesign(createDefaultDesign(nextReference(state.saved)), args.patch as Partial<SinkDesign>); next.baseline = null }
  if (name === 'sink_update') next.design = patchDesign(state.design, args.patch as Partial<SinkDesign>)
  if (name === 'sink_open') {
    const found = state.saved.find(design => design.id === args.id)
    if (!found) throw new Error('NOT_FOUND: No saved design with this id. Call sink_list_saved.')
    next.design = found; next.baseline = found
  }
  if (name === 'sink_save') {
    next.design = { ...state.design, updatedAt: new Date().toISOString() }
    const result = persistDesign(next.design)
    if (!result.ok) throw new Error('STORAGE_ERROR: The design could not be saved. Check available disk space.')
    next.saved = result.designs; next.baseline = next.design
  }
  // Persist the working draft before reporting success, including immediate app shutdowns.
  if (!saveDraft(next.design)) throw new Error('STORAGE_ERROR: The working draft could not be saved.')
  return { state: next, value: snapshot(next), changed: true }
}
