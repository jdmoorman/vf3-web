import type { GraphInput, SolveOptions, VF3WasmModule } from '../types/vf3'
import type {
  ExtendedSolveResult,
  RuntimeBackend,
  WasmAssetUrls,
  WorkerRequest,
  WorkerResponse,
} from '../types/graph'

interface LoadedRuntime {
  vf3: VF3WasmModule
  runtime: RuntimeBackend
}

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

function resolveWasmAssetUrls(): WasmAssetUrls {
  if (typeof document !== 'undefined') {
    const mjsLink = document.getElementById('vf3-mjs-asset') as HTMLLinkElement | null
    const wasmLink = document.getElementById('vf3-wasm-asset') as HTMLLinkElement | null
    const jsLink = document.getElementById('vf3-js-asset') as HTMLLinkElement | null
    const rawMjs = mjsLink?.getAttribute('href')
    const rawWasm = wasmLink?.getAttribute('href')
    const rawJs = jsLink?.getAttribute('href')
    if (
      rawMjs &&
      rawWasm &&
      rawJs &&
      (rawMjs.startsWith('http') || rawMjs.startsWith('blob:') || rawMjs.startsWith('data:'))
    ) {
      return { mjsUrl: rawMjs, wasmUrl: rawWasm, jsFallbackUrl: rawJs }
    }
  }

  const metaUrl = typeof import.meta !== 'undefined' ? import.meta.url : null
  if (metaUrl && /^https?:\/\//i.test(metaUrl)) {
    const rel = metaUrl.includes('/src/') ? '../../wasm/' : '../wasm/'
    const base = tryResolveUrl(rel, metaUrl)
    if (base) {
      return {
        mjsUrl: new URL('vf3.mjs', base).href,
        wasmUrl: new URL('vf3.wasm', base).href,
        jsFallbackUrl: new URL('vf3_js.mjs', base).href,
      }
    }
  }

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
        jsFallbackUrl: new URL('vf3_js.mjs', base).href,
      }
    }
  }

  return {
    mjsUrl: './wasm/vf3.mjs',
    wasmUrl: './wasm/vf3.wasm',
    jsFallbackUrl: './wasm/vf3_js.mjs',
  }
}

async function importViaFetchBlob(
  url: string,
  fallbackRelative: string,
): Promise<(arg?: Record<string, unknown>) => Promise<VF3WasmModule>> {
  let res: Response
  try {
    res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch {
    res = await fetch(fallbackRelative)
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${fallbackRelative}`)
  }
  const code = await res.text()
  const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    const imported = (await import(/* @vite-ignore */ blobUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    return imported.default
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}

async function fetchBinary(url: string, fallbackRelative: string): Promise<ArrayBuffer> {
  try {
    const res = await fetch(url)
    if (res.ok) return await res.arrayBuffer()
  } catch {
    // try relative
  }
  const res = await fetch(fallbackRelative)
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${fallbackRelative}`)
  return await res.arrayBuffer()
}

function isWasmAllowed(): boolean {
  try {
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.Module !== 'function') return false
    new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]))
    return true
  } catch {
    return false
  }
}

async function loadMainThreadRuntime(urls: WasmAssetUrls): Promise<LoadedRuntime> {
  // 1. Try native WebAssembly only if host CSP allows WASM compilation
  if (isWasmAllowed()) {
    try {
      try {
        const imported = (await import(/* @vite-ignore */ urls.mjsUrl)) as {
          default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
        }
        const vf3 = await imported.default({ locateFile: () => urls.wasmUrl })
        return { vf3, runtime: 'wasm' }
      } catch {
        const [createMod, wasmBuf] = await Promise.all([
          importViaFetchBlob(urls.mjsUrl, './wasm/vf3.mjs'),
          fetchBinary(urls.wasmUrl, './wasm/vf3.wasm'),
        ])
        const vf3 = await createMod({
          wasmBinary: new Uint8Array(wasmBuf),
          locateFile: (p: string) => p,
        })
        return { vf3, runtime: 'wasm' }
      }
    } catch {
      // Fall through to pure-JS build
    }
  }

  // 2. Pure-JS WASM2JS build when WebAssembly.instantiate is blocked by strict CSP
  try {
    const imported = (await import(/* @vite-ignore */ urls.jsFallbackUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    const vf3 = await imported.default({ locateFile: (p: string) => p })
    return { vf3, runtime: 'js' }
  } catch {
    const createMod = await importViaFetchBlob(urls.jsFallbackUrl, './wasm/vf3_js.mjs')
    const vf3 = await createMod({ locateFile: (p: string) => p })
    return { vf3, runtime: 'js' }
  }
}

function computeAutOrbits(
  vf3: VF3WasmModule,
  pattern: GraphInput,
  options: SolveOptions,
  autSize: number,
): number[][] {
  if (autSize <= 1 || autSize > 256 || pattern.numNodes > 32) return []
  const selfRes = vf3.solveSubgraph(pattern, pattern, {
    algorithm: 'vf3l',
    induced: true,
    undirected: options.undirected,
    useEdgeLabels: options.useEdgeLabels,
    allowSelfLoops: options.allowSelfLoops,
    symmetryBreaking: false,
    maxSolutions: 256,
    timeoutMs: 200,
  })
  const n = pattern.numNodes
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const unite = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra
      else parent[ra] = rb
    }
  }
  for (const perm of selfRes.solutions) {
    for (let u = 0; u < n; u++) {
      if (perm[u] !== u) unite(u, perm[u])
    }
  }
  const groups = new Map<number, number[]>()
  for (let u = 0; u < n; u++) {
    const r = find(u)
    const list = groups.get(r)
    if (list) list.push(u)
    else groups.set(r, [u])
  }
  return Array.from(groups.values()).filter((g) => g.length > 1)
}

function runMainThreadSolve(
  loaded: LoadedRuntime,
  pattern: GraphInput,
  target: GraphInput,
  options: SolveOptions,
): ExtendedSolveResult {
  const solveOpts: SolveOptions = {
    ...options,
    algorithm: 'vf3l',
    symmetryBreaking: true,
  }
  const base = loaded.vf3.solveSubgraph(pattern, target, solveOpts)
  const autOrbits = computeAutOrbits(loaded.vf3, pattern, solveOpts, base.autSize)
  return { ...base, autOrbits, runtime: loaded.runtime }
}

export class VF3WorkerClient {
  private worker: Worker | null = null
  private fallbackRuntimePromise: Promise<LoadedRuntime> | null = null
  private useMainThreadFallback = false
  private nextId = 1
  private urls: WasmAssetUrls
  private pending = new Map<
    number,
    {
      pattern: GraphInput
      target: GraphInput
      options: SolveOptions
      resolve: (res: ExtendedSolveResult) => void
      reject: (err: Error) => void
    }
  >()
  private onReadyCb?: (runtime: RuntimeBackend) => void
  private onErrorCb?: (msg: string) => void

  constructor(callbacks?: {
    onReady?: (runtime: RuntimeBackend) => void
    onError?: (msg: string) => void
  }) {
    this.onReadyCb = callbacks?.onReady
    this.onErrorCb = callbacks?.onError
    this.urls = resolveWasmAssetUrls()
    this.spawn()
  }

  private getMainThreadRuntime(): Promise<LoadedRuntime> {
    if (!this.fallbackRuntimePromise) {
      this.fallbackRuntimePromise = loadMainThreadRuntime(this.urls)
        .then((loaded) => {
          this.onReadyCb?.(loaded.runtime)
          return loaded
        })
        .catch((err) => {
          this.fallbackRuntimePromise = null
          throw err
        })
    }
    return this.fallbackRuntimePromise
  }

  private switchToFallback(reason?: string) {
    this.worker?.terminate()
    this.worker = null
    this.useMainThreadFallback = true
    const queued = Array.from(this.pending.values())
    this.pending.clear()
    void this.getMainThreadRuntime()
      .then((loaded) => {
        for (const q of queued) {
          try {
            q.resolve(runMainThreadSolve(loaded, q.pattern, q.target, q.options))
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
          this.onReadyCb?.(msg.runtime)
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
        urls: this.urls,
      }
      this.worker.postMessage(initReq)
    } catch {
      this.switchToFallback()
    }
  }

  solve(
    pattern: GraphInput,
    target: GraphInput,
    options: SolveOptions,
  ): Promise<ExtendedSolveResult> {
    if (this.useMainThreadFallback) {
      return this.getMainThreadRuntime().then((loaded) =>
        runMainThreadSolve(loaded, pattern, target, options),
      )
    }
    if (!this.worker) this.spawn()
    if (this.useMainThreadFallback || !this.worker) {
      return this.getMainThreadRuntime().then((loaded) =>
        runMainThreadSolve(loaded, pattern, target, options),
      )
    }
    const id = this.nextId++
    return new Promise<ExtendedSolveResult>((resolve, reject) => {
      this.pending.set(id, { pattern, target, options, resolve, reject })
      const req: WorkerRequest = {
        id,
        type: 'solve',
        urls: this.urls,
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
