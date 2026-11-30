import { defineExtension, MachineRunError, machineRun } from '@buzzni/saycode-extension-sdk'

export default defineExtension({
  activate(context) {
    const key = 'workspace'
    context.commands.register('buzzni.seima.open', () => null)
    context.commands.register('buzzni.seima.read', () => context.invokeCapability('storage.read', 'read', { key }))
    context.commands.register('buzzni.seima.render-short', async (id) => {
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new Error('INVALID_RUN_ID')
      try {
        return await machineRun(context, { action: 'start', profileId: 'buzzni.seima.auto-review', parameters: { runId: id } })
      } catch (error) {
        if (error instanceof MachineRunError) return { code: error.code }
        throw error
      }
    })
    context.commands.register('buzzni.seima.campaign-start', async (id, goal, direction) => {
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)
        || typeof goal !== 'string' || !goal.trim() || goal.length > 400 || /[\r\n\0]/.test(goal)
        || typeof direction !== 'string' || direction.length > 400 || /[\r\n\0]/.test(direction)) {
        throw new Error('INVALID_CAMPAIGN_BRIEF')
      }
      const bytes = new TextEncoder().encode(JSON.stringify({ goal, direction }))
      const brief = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      try {
        return await machineRun(context, { action: 'start', profileId: 'buzzni.seima.web-campaign-review', parameters: { runId: id, brief } })
      } catch (error) {
        if (error instanceof MachineRunError) return { code: error.code }
        throw error
      }
    })
    context.commands.register('buzzni.seima.render-status', async (id) => {
      if (typeof id !== 'string' || !id || id.length > 128) throw new Error('INVALID_OPERATION_ID')
      try {
        return await machineRun(context, { action: 'status', operationId: id })
      } catch (error) {
        if (error instanceof MachineRunError) return { code: error.code }
        throw error
      }
    })
    context.commands.register('buzzni.seima.save', (revision, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)
        || value.version !== 1 || !Array.isArray(value.tasks)) throw new Error('INVALID_WORKSPACE')
      return context.invokeCapability('storage.write', 'write', { key, revision, value }).catch(error => {
        if (error instanceof Error && error.message === 'STORAGE_CONFLICT') return { conflict: true }
        throw error
      })
    })
  },
})
