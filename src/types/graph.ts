import type { GraphInput, SolveOptions, SolveResult } from '../types/vf3'

export interface NodeSpec {
  id: number
  label: number
  name?: string
  x?: number
  y?: number
}

export interface EdgeSpec {
  src: number
  dst: number
  label: number
}

export interface GraphSpec {
  nodes: NodeSpec[]
  edges: EdgeSpec[]
  nodeLabelNames?: Record<number, string>
  edgeLabelNames?: Record<number, string>
}

export interface PresetScenario {
  id: string
  name: string
  tagline: string
  description: string
  defaultOptions: Partial<SolverControls>
  pattern: GraphSpec
  target: GraphSpec
}

export interface SolverControls {
  induced: boolean
  undirected: boolean
  useNodeLabels: boolean
  useEdgeLabels: boolean
  allowSelfLoops: boolean
}

export type RuntimeBackend = 'wasm' | 'js'

export interface ExtendedSolveResult extends SolveResult {
  /** Non-trivial automorphism vertex orbits of G1 (each orbit has size >= 2). */
  autOrbits: number[][]
  runtime: RuntimeBackend
}

export function graphSpecToWasmInput(spec: GraphSpec, useNodeLabels = true): GraphInput {
  const numNodes = spec.nodes.length
  const nodeLabels = new Int32Array(numNodes)
  if (useNodeLabels) {
    for (let i = 0; i < numNodes; i++) {
      nodeLabels[i] = spec.nodes[i].label
    }
  }
  const numEdges = spec.edges.length
  const edgeSrc = new Uint32Array(numEdges)
  const edgeDst = new Uint32Array(numEdges)
  const edgeLabels = new Int32Array(numEdges)
  for (let i = 0; i < numEdges; i++) {
    edgeSrc[i] = spec.edges[i].src
    edgeDst[i] = spec.edges[i].dst
    edgeLabels[i] = spec.edges[i].label
  }
  return { numNodes, nodeLabels, edgeSrc, edgeDst, edgeLabels }
}

export interface WasmAssetUrls {
  mjsUrl: string
  wasmUrl: string
  jsFallbackUrl: string
}

export type WorkerRequest =
  | {
      id: number
      type: 'init'
      urls: WasmAssetUrls
    }
  | {
      id: number
      type: 'solve'
      urls: WasmAssetUrls
      pattern: GraphInput
      target: GraphInput
      options: SolveOptions
    }

export type WorkerResponse =
  | { id: number; type: 'ready'; runtime: RuntimeBackend }
  | { id: number; type: 'result'; result: ExtendedSolveResult }
  | { id: number; type: 'error'; message: string }
