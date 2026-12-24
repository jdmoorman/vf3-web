import type { GraphInput, SolveOptions, SolveResult, VF3WasmModule } from '../types/vf3'
import type { WorkerRequest, WorkerResponse } from '../types/graph'

function tryResolveUrl(rel: string, base: string | null | undefined): string | null {
  if (!base || !/^https?:\/\//i.test(base)) return null
  try {
    return new URL(rel, base).href
  } catch {
    return null
  }
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//i.test(url)
}

function resolveWasmAssetUrls(): { mjsUrl: string; wasmUrl: string } {
  // 1. Prefer HTML <link> tags if a preview proxy rewrote them to reachable proxy/data/blob URLs
  if (typeof document !== 'undefined') {
    const mjsLink = document.getElementById('vf3-mjs-asset') as HTMLLinkElement | null
    const wasmLink = document.getElementById('vf3-wasm-asset') as HTMLLinkElement | null
    const rawMjs = mjsLink?.getAttribute('href')
    const rawWasm = wasmLink?.getAttribute('href')
    if (rawMjs && rawWasm && (rawMjs.startsWith('http') || rawMjs.startsWith('blob:') || rawMjs.startsWith('data:'))) {
      return { mjsUrl: rawMjs, wasmUrl: rawWasm }
    }
  }

  // 2. Prefer import.meta.url over document.baseURI so proxied module hosts beat a synthetic localhost <base>
  const metaUrl = typeof import.meta !== 'undefined' ? import.meta.url : null
  if (metaUrl && /^https?:\/\//i.test(metaUrl)) {
    const rel = metaUrl.includes('/src/') ? '../../wasm/' : '../wasm/'
    const base = tryResolveUrl(rel, metaUrl)
    if (base) {
      return {
        mjsUrl: new URL('vf3.mjs', base).href,
        wasmUrl: new URL('vf3.wasm', base).href,
      }
    }
  }

  // 3. Try window.location.href or document.baseURI (preferring non-localhost if available)
  const candidates = [
    typeof window !== 'undefined' ? window.location.href : null,
    typeof document !== 'undefined' ? document.baseURI : null,
  ].filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))

  candidates.sort((a, b) => Number(isLocalhostUrl(a)) - Number(isLocalhostUrl(b)))

  for (const c of candidates) {
    const base = tryResolveUrl('./wasm/', c)
    if (base) {
      return {
        mjsUrl: new URL('vf3.mjs', base).href,
        wasmUrl: new URL('vf3.wasm', base).href,
      }
    }
  }

  return { mjsUrl: './wasm/vf3.mjs', wasmUrl: './wasm/vf3.wasm' }
}

async function loadMainThreadVF3(mjsUrl: string, wasmUrl: string): Promise<VF3WasmModule> {
  try {
    const imported = (await import(/* @vite-ignore */ mjsUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    return await imported.default({ locateFile: () => wasmUrl })
  } catch {
    // Fallback via fetch() + Blob URL + wasmBinary (works when window.fetch is proxied/intercepted)
    const fetchMjs = mjsUrl.startsWith('./') || isLocalhostUrl(mjsUrl) ? './wasm/vf3.mjs' : mjsUrl
    const fetchWasm = wasmUrl.startsWith('./') || isLocalhostUrl(wasmUrl) ? './wasm/vf3.wasm' : wasmUrl

    const tryFetchPair = async (m: string, w: string) => {
      const [mjsRes, wasmRes] = await Promise.all([fetch(m), fetch(w)])
      if (!mjsRes.ok) throw new Error(`HTTP ${mjsRes.status} fetching ${m}`)
      if (!wasmRes.ok) throw new Error(`HTTP ${wasmRes.status} fetching ${w}`)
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

    try {
      return await tryFetchPair(mjsUrl, wasmUrl)
    } catch {
      return await tryFetchPair(fetchMjs, fetchWasm)
    }
  }
}

export class VF3WorkerClient {
  private worker: Worker | null = null
  private fallbackModulePromise: Promise<VF3WasmModule> | null = null
  private useMainThreadFallback = false
  private nextId = 1
  private urls: { mjsUrl: string; wasmUrl: string }
  private pending = new Map<
    number,
    {
      pattern: GraphInput
      target: GraphInput
      options: SolveOptions
      resolve: (res: SolveResult) => void
      reject: (err: Error) => void
    }
  >()
  private onReadyCb?: () => void
  private onErrorCb?: (msg: string) => void

  constructor(callbacks?: { onReady?: () => void; onError?: (msg: string) => void }) {
    this.onReadyCb = callbacks?.onReady
    this.onErrorCb = callbacks?.onError
    this.urls = resolveWasmAssetUrls()
    this.spawn()
  }

  private getMainThreadModule(): Promise<VF3WasmModule> {
    if (!this.fallbackModulePromise) {
      const { mjsUrl, wasmUrl } = this.urls
      this.fallbackModulePromise = loadMainThreadVF3(mjsUrl, wasmUrl)
        .then((mod) => {
          this.onReadyCb?.()
          return mod
        })
        .catch((err) => {
          this.fallbackModulePromise = null
          throw err
        })
    }
    return this.fallbackModulePromise
  }

  private switchToFallback(reason?: string) {
    this.worker?.terminate()
    this.worker = null
    this.useMainThreadFallback = true
    const queued = Array.from(this.pending.values())
    this.pending.clear()
    void this.getMainThreadModule()
      .then((vf3) => {
        for (const q of queued) {
          try {
            q.resolve(vf3.solveSubgraph(q.pattern, q.target, q.options))
          } catch (err) {
            q.reject(err instanceof Error ? err : new Error(String(err)))
          }
        }
      })
      .catch((e) => {
        const detail = e instanceof Error ? e.message : String(e)
        const full = reason ? `${reason} (fallback failed: ${detail})` : detail
        this.onErrorCb?.(full)
        for (const q of queued) q.reject(new Error(full))
      })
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
          this.switchToFallback(msg.message)
          return
        }
        const entry = this.pending.get(msg.id)
        if (!entry) return
        if (msg.type === 'result') {
          this.pending.delete(msg.id)
          entry.resolve(msg.result)
        } else if (!this.useMainThreadFallback) {
          // If the worker failed to load WASM on a solve call, seamlessly replay on main thread
          this.switchToFallback(msg.message)
        } else {
          this.pending.delete(msg.id)
          entry.reject(new Error(msg.message))
        }
      }
      this.worker.onerror = () => {
        this.switchToFallback()
      }
      const initReq: WorkerRequest = {
        id: 0,
        type: 'init',
        mjsUrl: this.urls.mjsUrl,
        wasmUrl: this.urls.wasmUrl,
      }
      this.worker.postMessage(initReq)
    } catch {
      this.switchToFallback()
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
      this.pending.set(id, { pattern, target, options, resolve, reject })
      const req: WorkerRequest = {
        id,
        type: 'solve',
        mjsUrl: this.urls.mjsUrl,
        wasmUrl: this.urls.wasmUrl,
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
