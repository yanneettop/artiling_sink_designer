import { z } from 'zod'
import * as types from '../types/sink'

const enums: Record<string, readonly [string, ...string[]]> = {
  drainType: types.DRAIN_TYPES, tapType: types.TAP_TYPES, baseType: types.BASE_TYPES,
  fallControl: types.FALL_CONTROLS, fallLowPoint: types.FALL_LOW_POINTS, finish: types.FINISHES,
  mountingType: types.MOUNTING_TYPES, shapeType: types.SHAPE_TYPES, concealedDetail: types.CONCEALED_DETAILS,
  materialSupply: types.MATERIAL_SUPPLY, deliveryType: types.DELIVERY_TYPES,
  installationType: types.INSTALLATION_TYPES, templating: types.TEMPLATING_TYPES,
  pricingMode: types.PRICING_MODES, drainPosition: ['Centre', 'Rear'], tapPosition: ['Centre', 'Custom'],
}
const fields: Record<string, z.ZodType> = {}
for (const [key, value] of Object.entries(types.createDefaultDesign())) {
  if (key === 'id' || key === 'updatedAt') continue
  fields[key] = (enums[key] ? z.enum(enums[key])
    : key === 'reviewFlags' ? z.array(z.enum(types.REVIEW_FLAGS)).max(types.REVIEW_FLAGS.length)
    : key === 'drawerHeights' ? z.array(z.number().finite().min(1).max(5000)).min(1).max(6)
    : typeof value === 'boolean' ? z.boolean()
    : typeof value === 'number' ? z.number().finite().min(0).max(1000000)
    : z.string().max(8000)).optional()
}
fields.basinCount = z.number().int().min(1).max(3).optional()
fields.drawerCount = z.number().int().min(1).max(6).optional()
fields.shelfCount = z.number().int().min(0).max(6).optional()
fields.tapHoleCount = z.number().int().min(0).max(6).optional()
export const designPatchSchema = z.object(fields).strict()
const revision = z.string().min(1).max(100).describe('Revision from sink_get_current. A stale revision is rejected; read the design again before retrying.')
export const commandSchemas = {
  sink_get_current: z.object({}).strict(),
  sink_list_saved: z.object({}).strict(),
  sink_evaluate: z.object({ patch: designPatchSchema.default({}) }).strict(),
  sink_create: z.object({ expectedRevision: revision, patch: designPatchSchema.default({}), discardUnsaved: z.boolean().default(false) }).strict(),
  sink_update: z.object({ expectedRevision: revision, patch: designPatchSchema }).strict(),
  sink_open: z.object({ expectedRevision: revision, id: z.string().min(1).max(200), discardUnsaved: z.boolean().default(false) }).strict(),
  sink_save: z.object({ expectedRevision: revision }).strict(),
}
export type CommandName = keyof typeof commandSchemas
export interface McpRequest { id: string; name: CommandName; args: Record<string, unknown> }
export interface McpReply { id: string; value?: unknown; error?: string }
export interface SinkDesktopBridge {
  onRequest: (handler: (request: McpRequest) => void) => () => void
  respond: (reply: McpReply) => void
}
declare global { interface Window { sinkMcp?: SinkDesktopBridge } }
