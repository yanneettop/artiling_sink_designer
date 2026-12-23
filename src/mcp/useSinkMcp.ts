import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { createId } from '../types/sink'
import { executeCommand, type DesignerState } from './controller'

export function useSinkMcp(input: Omit<DesignerState, 'revision'>, apply: (next: DesignerState) => void) {
  const state = useRef<DesignerState>({ ...input, revision: createId() })
  const callback = useRef(apply)
  callback.current = apply
  if (state.current.design !== input.design || state.current.saved !== input.saved || state.current.baseline !== input.baseline || state.current.showStart !== input.showStart) {
    state.current = { ...input, revision: createId() }
  }
  useEffect(() => window.sinkMcp?.onRequest(request => {
    try {
      const result = executeCommand(request.name, request.args, state.current)
      if (result.changed) {
        state.current = result.state
        flushSync(() => callback.current(result.state))
      }
      window.sinkMcp?.respond({ id: request.id, value: result.value })
    } catch (error) {
      window.sinkMcp?.respond({ id: request.id, error: error instanceof Error ? error.message : 'MCP request failed' })
    }
  }), [])
}
