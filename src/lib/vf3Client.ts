import type { GraphInput, SolveOptions, SolveResult, VF3WasmModule } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

function resolveWasmBaseUrl(): string {
  return new URL('./wasm/', window.location.href).href
}

export class VF3WorkerClient {
  private worker: Worker | null = null
  private fallbackModulePromise: Promise<VF3WasmModule> | null = null
  private useMainThreadFallback = false
  private nextId = 1
  private wasmBaseUrl: string
  private pending = new Map<
    number,
    { resolve: (res: SolveResult) => void; reject: (err: Error) => void }
  >()
  private onReadyCb?: () => void
  private onErrorCb?: (msg: string) => void

  constructor(callbacks?: { onReady?: () => void; onError?: (msg: string) => void }) {
    this.onReadyCb = callbacks?.onReady
    this.onErrorCb = callbacks?.onError
    this.wasmBaseUrl = resolveWasmBaseUrl()
    this.spawn()
  }

  private getMainThreadModule(): Promise<VF3WasmModule> {
    if (!this.fallbackModulePromise) {
      const baseUrl = this.wasmBaseUrl
      this.fallbackModulePromise = (async () => {
        const scriptUrl = new URL('vf3.mjs', baseUrl).href
        const imported = (await import(/* @vite-ignore */ scriptUrl)) as {
          default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
        }
        const mod = await imported.default({
          locateFile: (path: string) => new URL(path, baseUrl).href,
        })
        this.onReadyCb?.()
        return mod
      })()
    }
    return this.fallbackModulePromise
  }

  private spawn() {
    try {
      this.worker = new Worker(new URL('../workers/vf3.worker.ts', import.meta.url), {
        type: 'module',
      })
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data
        if (msg.type === 'ready') {
          this.onReadyCb?.()
          return
        }
        if (msg.id === 0 && msg.type === 'error') {
          this.onErrorCb?.(msg.message)
          return
        }
        const entry = this.pending.get(msg.id)
        if (!entry) return
        this.pending.delete(msg.id)
        if (msg.type === 'result') {
          entry.resolve(msg.result)
        } else {
          entry.reject(new Error(msg.message))
        }
      }
      this.worker.onerror = () => {
        // Gracefully fall back to main-thread WASM if Worker loading is restricted by iframe/proxy
        this.worker?.terminate()
        this.worker = null
        this.useMainThreadFallback = true
        void this.getMainThreadModule().catch((e) => {
          this.onErrorCb?.(e instanceof Error ? e.message : String(e))
        })
      }
      const initReq: WorkerRequest = {
        id: 0,
        type: 'init',
        wasmBaseUrl: this.wasmBaseUrl,
      }
      this.worker.postMessage(initReq)
    } catch {
      this.worker = null
      this.useMainThreadFallback = true
      void this.getMainThreadModule().catch((e) => {
        this.onErrorCb?.(e instanceof Error ? e.message : String(e))
      })
    }
  }

  solve(pattern: GraphInput, target: GraphInput, options: SolveOptions): Promise<SolveResult> {
    if (this.useMainThreadFallback) {
      return this.getMainThreadModule().then((vf3) => vf3.solveSubgraph(pattern, target, options))
    }
    if (!this.worker) this.spawn()
    if (this.useMainThreadFallback || !this.worker) {
      return this.getMainThreadModule().then((vf3) => vf3.solveSubgraph(pattern, target, options))
    }
    const id = this.nextId++
    return new Promise<SolveResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const req: WorkerRequest = {
        id,
        type: 'solve',
        wasmBaseUrl: this.wasmBaseUrl,
        pattern,
        target,
        options,
      }
      this.worker!.postMessage(req)
    })
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    for (const [, p] of this.pending) {
      p.reject(new Error('Solver cancelled'))
    }
    this.pending.clear()
  }
}
