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
  algorithm: 'vf3l' | 'vf3'
  induced: boolean
  undirected: boolean
  useEdgeLabels: boolean
  allowSelfLoops: boolean
  symmetryBreaking: boolean
}

export function graphSpecToWasmInput(spec: GraphSpec): GraphInput {
  const numNodes = spec.nodes.length
  const nodeLabels = new Int32Array(numNodes)
  for (let i = 0; i < numNodes; i++) {
    nodeLabels[i] = spec.nodes[i].label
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

export type WorkerRequest =
  | {
      id: number
      type: 'init'
      mjsUrl: string
      wasmUrl: string
    }
  | {
      id: number
      type: 'solve'
      mjsUrl: string
      wasmUrl: string
      pattern: GraphInput
      target: GraphInput
      options: SolveOptions
    }

export type WorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'result'; result: SolveResult }
  | { id: number; type: 'error'; message: string }
