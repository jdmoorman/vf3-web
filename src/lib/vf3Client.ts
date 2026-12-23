import type { GraphInput, SolveOptions, SolveResult } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

export class VF3WorkerClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<
    number,
    { resolve: (res: SolveResult) => void; reject: (err: Error) => void }
  >()
  private onReadyCb?: () => void
  private onErrorCb?: (msg: string) => void

  constructor(callbacks?: { onReady?: () => void; onError?: (msg: string) => void }) {
    this.onReadyCb = callbacks?.onReady
    this.onErrorCb = callbacks?.onError
    this.spawn()
  }

  private spawn() {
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
    this.worker.onerror = (ev) => {
      const err = new Error(ev.message || 'VF3 worker crashed')
      this.onErrorCb?.(err.message)
      for (const [, p] of this.pending) p.reject(err)
      this.pending.clear()
    }
  }

  solve(pattern: GraphInput, target: GraphInput, options: SolveOptions): Promise<SolveResult> {
    if (!this.worker) this.spawn()
    const id = this.nextId++
    return new Promise<SolveResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const req: WorkerRequest = { id, type: 'solve', pattern, target, options }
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
