import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultDesign } from '../types/sink'
import { executeCommand, type DesignerState } from './controller'
import { priceDesign } from '../pricing/fromDesign'

let state: DesignerState
beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value) })
  state = { design: createDefaultDesign(), saved: [], baseline: null, showStart: true, revision: 'initial' }
})

describe('MCP live design operations', () => {
  it('uses the app pricing engine and does not mutate while evaluating', () => {
    const result = executeCommand('sink_evaluate', { patch: { overallWidth: 1200 } }, state)
    expect(result.changed).toBe(false)
    expect(result.state).toBe(state)
    expect(result.value).toMatchObject({ design: { overallWidth: 1200 }, price: priceDesign({ ...state.design, overallWidth: 1200 }) })
    expect(state.design.overallWidth).toBe(800)
  })
  it('rejects a stale revision without writing a draft', () => {
    expect(() => executeCommand('sink_update', { expectedRevision: 'stale', patch: { overallWidth: 1000 } }, state)).toThrow('REVISION_CONFLICT')
    expect(localStorage.getItem('artiling-sink-draft-v1')).toBeNull()
  })
  it('creates, patches and saves the same design with new revisions', () => {
    state = executeCommand('sink_create', { expectedRevision: state.revision, patch: { clientName: 'Test client' } }, state).state
    expect(state.revision).not.toBe('initial')
    const id = state.design.id
    state = executeCommand('sink_update', { expectedRevision: state.revision, patch: { overallWidth: 1100 } }, state).state
    expect(JSON.parse(localStorage.getItem('artiling-sink-draft-v1')!).overallWidth).toBe(1100)
    state = executeCommand('sink_save', { expectedRevision: state.revision }, state).state
    expect(state.saved).toHaveLength(1)
    expect(state.saved[0]).toMatchObject({ id, overallWidth: 1100, clientName: 'Test client' })
    expect(state.baseline).toEqual(state.design)
  })
  it('protects unsaved changes when opening or creating a design', () => {
    state.showStart = false
    expect(() => executeCommand('sink_create', { expectedRevision: state.revision }, state)).toThrow('UNSAVED_CHANGES')
    expect(() => executeCommand('sink_open', { expectedRevision: state.revision, id: 'another' }, state)).toThrow('UNSAVED_CHANGES')
    expect(executeCommand('sink_create', { expectedRevision: state.revision, discardUnsaved: true }, state).state.design.id).not.toBe(state.design.id)
  })
  it('opens the requested saved design and reports missing IDs', () => {
    const saved = createDefaultDesign('AS-SINK-002')
    state.saved = [saved]
    expect(executeCommand('sink_open', { expectedRevision: state.revision, id: saved.id }, state).state.design).toBe(saved)
    expect(() => executeCommand('sink_open', { expectedRevision: state.revision, id: 'missing' }, state)).toThrow('NOT_FOUND')
  })
  it.each([{ basinCount: 100000 }, { overallWidth: Infinity }, { drainType: 'Invented' }, { id: 'replacement' }, { updatedAt: 'replacement' }, { rate: 1 }, { drawerHeights: Array(7).fill(200) }])('rejects unsafe or unknown fields %j', patch => {
    expect(() => executeCommand('sink_update', { expectedRevision: state.revision, patch }, state)).toThrow()
  })
  it('applies circular drain and drawer rules consistently', () => {
    const result = executeCommand('sink_update', { expectedRevision: state.revision, patch: { drainType: 'Circular', drawerCount: 4 } }, state)
    expect(result.state.design.drainPosition).toBe('Centre')
    expect(result.state.design.drawerHeights).toEqual([240, 240, 240, 240])
  })
  it('reports geometry errors rather than presenting an invalid design as approved', () => {
    expect(executeCommand('sink_evaluate', { patch: { overallWidth: 1 } }, state).value).toHaveProperty('errors.overallWidth')
  })
  it('does not acknowledge a failed draft write', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('Disk full') } })
    expect(() => executeCommand('sink_update', { expectedRevision: state.revision, patch: { overallWidth: 1000 } }, state)).toThrow('STORAGE_ERROR')
    expect(state.design.overallWidth).toBe(800)
  })
})
