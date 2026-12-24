/// <reference lib="webworker" />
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

let runtimePromise: Promise<LoadedRuntime> | null = null

async function importScriptViaBlob(url: string): Promise<(arg?: Record<string, unknown>) => Promise<VF3WasmModule>> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`)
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

async function loadWasmModule(mjsUrl: string, wasmUrl: string): Promise<VF3WasmModule> {
  try {
    const imported = (await import(/* @vite-ignore */ mjsUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    return await imported.default({ locateFile: () => wasmUrl })
  } catch {
    const [createMod, wasmRes] = await Promise.all([importScriptViaBlob(mjsUrl), fetch(wasmUrl)])
    if (!wasmRes.ok) throw new Error(`HTTP ${wasmRes.status} fetching ${wasmUrl}`)
    const wasmBuf = await wasmRes.arrayBuffer()
    return await createMod({
      wasmBinary: new Uint8Array(wasmBuf),
      locateFile: (p: string) => p,
    })
  }
}

async function loadPureJsModule(jsFallbackUrl: string): Promise<VF3WasmModule> {
  try {
    const imported = (await import(/* @vite-ignore */ jsFallbackUrl)) as {
      default: (arg?: Record<string, unknown>) => Promise<VF3WasmModule>
    }
    return await imported.default({ locateFile: (p: string) => p })
  } catch {
    const createMod = await importScriptViaBlob(jsFallbackUrl)
    return await createMod({ locateFile: (p: string) => p })
  }
}

function isWasmAllowed(): boolean {
  try {
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.Module !== 'function') return false
    // Minimal 8-byte valid WASM header; fails synchronously in <0.1ms if CSP blocks WASM
    new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]))
    return true
  } catch {
    return false
  }
}

async function getRuntime(urls: WasmAssetUrls): Promise<LoadedRuntime> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      if (isWasmAllowed()) {
        try {
          const vf3 = await loadWasmModule(urls.mjsUrl, urls.wasmUrl)
          return { vf3, runtime: 'wasm' as const }
        } catch {
          // Fall through to pure-JS fallback
        }
      }
      const vf3 = await loadPureJsModule(urls.jsFallbackUrl)
      return { vf3, runtime: 'js' as const }
    })().catch((err) => {
      runtimePromise = null
      throw err
    })
  }
  return runtimePromise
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

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  if (req.type === 'init') {
    try {
      const { runtime } = await getRuntime(req.urls)
      const msg: WorkerResponse = { id: 0, type: 'ready', runtime }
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
    const { vf3, runtime } = await getRuntime(req.urls)
    const solveOpts: SolveOptions = {
      ...req.options,
      algorithm: 'vf3l',
      symmetryBreaking: true,
    }
    const base = vf3.solveSubgraph(req.pattern, req.target, solveOpts)
    const autOrbits = computeAutOrbits(vf3, req.pattern, solveOpts, base.autSize)
    const result: ExtendedSolveResult = { ...base, autOrbits, runtime }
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
