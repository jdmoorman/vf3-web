/// <reference lib="webworker" />
import type { VF3WasmModule } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

let modulePromise: Promise<VF3WasmModule> | null = null

async function getVF3Module(): Promise<VF3WasmModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const base = new URL(import.meta.env.BASE_URL, self.location.origin)
      const scriptUrl = new URL('wasm/vf3.mjs', base).href
      const imported = (await import(/* @vite-ignore */ scriptUrl)) as {
        default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
      }
      return imported.default({
        locateFile: (path: string) => new URL(`wasm/${path}`, base).href,
      })
    })()
  }
  return modulePromise
}

// Pre-warm the WASM runtime as soon as the worker boots
getVF3Module()
  .then(() => {
    const msg: WorkerResponse = { id: 0, type: 'ready' }
    self.postMessage(msg)
  })
  .catch((err) => {
    const msg: WorkerResponse = {
      id: 0,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(msg)
  })

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  if (req.type !== 'solve') return
  try {
    const vf3 = await getVF3Module()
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
