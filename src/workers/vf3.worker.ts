/// <reference lib="webworker" />
import type { VF3WasmModule } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

let modulePromise: Promise<VF3WasmModule> | null = null

async function loadViaFetchBlob(mjsUrl: string, wasmUrl: string): Promise<VF3WasmModule> {
  const [mjsRes, wasmRes] = await Promise.all([fetch(mjsUrl), fetch(wasmUrl)])
  if (!mjsRes.ok) throw new Error(`HTTP ${mjsRes.status} fetching ${mjsUrl}`)
  if (!wasmRes.ok) throw new Error(`HTTP ${wasmRes.status} fetching ${wasmUrl}`)
  const [mjsCode, wasmBuf] = await Promise.all([mjsRes.text(), wasmRes.arrayBuffer()])
  const blobUrl = URL.createObjectURL(new Blob([mjsCode], { type: 'text/javascript' }))
  try {
    const imported = (await import(/* @vite-ignore */ blobUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    return await imported.default({
      wasmBinary: new Uint8Array(wasmBuf),
      locateFile: (p: string) => p,
    })
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}

async function getVF3Module(mjsUrl: string, wasmUrl: string): Promise<VF3WasmModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      try {
        const imported = (await import(/* @vite-ignore */ mjsUrl)) as {
          default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
        }
        return await imported.default({
          locateFile: () => wasmUrl,
        })
      } catch {
        return loadViaFetchBlob(mjsUrl, wasmUrl)
      }
    })().catch((err) => {
      modulePromise = null
      throw err
    })
  }
  return modulePromise
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  if (req.type === 'init') {
    try {
      await getVF3Module(req.mjsUrl, req.wasmUrl)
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
    const vf3 = await getVF3Module(req.mjsUrl, req.wasmUrl)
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
