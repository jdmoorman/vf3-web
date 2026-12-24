/// <reference lib="webworker" />
import type { VF3WasmModule } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

let modulePromise: Promise<VF3WasmModule> | null = null

function joinUrl(base: string, path: string): string {
  try {
    return new URL(path, base).href
  } catch {
    const cleanBase = base.endsWith('/') ? base : `${base}/`
    const cleanPath = path.startsWith('/') ? path.slice(1) : path
    return `${cleanBase}${cleanPath}`
  }
}

async function getVF3Module(wasmBaseUrl: string): Promise<VF3WasmModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const scriptUrl = joinUrl(wasmBaseUrl, 'vf3.mjs')
      const imported = (await import(/* @vite-ignore */ scriptUrl)) as {
        default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
      }
      return imported.default({
        locateFile: (path: string) => joinUrl(wasmBaseUrl, path),
      })
    })()
  }
  return modulePromise
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  if (req.type === 'init') {
    try {
      await getVF3Module(req.wasmBaseUrl)
      const msg: WorkerResponse = { id: 0, type: 'ready' }
      self.postMessage(msg)
    } catch (err) {
      const msg: WorkerResponse = {
        id: 0,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      }
      self.postMessage(msg)
    }
    return
  }

  if (req.type !== 'solve') return
  try {
    const vf3 = await getVF3Module(req.wasmBaseUrl)
    const result = vf3.solveSubgraph(req.pattern, req.target, req.options)
    const msg: WorkerResponse = { id: req.id, type: 'result', result }
    self.postMessage(msg)
  } catch (err) {
    const msg: WorkerResponse = {
      id: req.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(msg)
  }
}
