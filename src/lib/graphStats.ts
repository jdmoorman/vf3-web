import type { GraphSpec } from '../types/graph'

export interface LabelCount {
  label: number
  name: string
  count: number
}

export interface GraphStats {
  numNodes: number
  numEdges: number
  isUndirected: boolean
  selfLoops: number
  density: number
  avgDegree: number
  minDegree: number
  maxDegree: number
  minInDegree: number
  maxInDegree: number
  minOutDegree: number
  maxOutDegree: number
  components: number
  nodeLabels: LabelCount[]
  edgeLabels: LabelCount[]
}

export function computeGraphStats(spec: GraphSpec, isUndirected: boolean): GraphStats {
  const numNodes = spec.nodes.length
  const numEdges = spec.edges.length

  const inDeg = new Int32Array(numNodes)
  const outDeg = new Int32Array(numNodes)
  const undirDeg = new Int32Array(numNodes)
  const adj: number[][] = Array.from({ length: numNodes }, () => [])
  const uniqueNonLoopPairs = new Set<string>()
  let selfLoops = 0

  for (const e of spec.edges) {
    if (e.src < 0 || e.src >= numNodes || e.dst < 0 || e.dst >= numNodes) continue
    if (e.src === e.dst) {
      selfLoops++
      inDeg[e.src]++
      outDeg[e.src]++
      undirDeg[e.src] += 2
      continue
    }
    outDeg[e.src]++
    inDeg[e.dst]++
    undirDeg[e.src]++
    undirDeg[e.dst]++
    adj[e.src].push(e.dst)
    adj[e.dst].push(e.src)

    if (isUndirected) {
      const a = Math.min(e.src, e.dst)
      const b = Math.max(e.src, e.dst)
      uniqueNonLoopPairs.add(`${a}:${b}`)
    } else {
      uniqueNonLoopPairs.add(`${e.src}->${e.dst}`)
    }
  }

  const maxPossibleEdges =
    numNodes <= 1 ? 0 : isUndirected ? (numNodes * (numNodes - 1)) / 2 : numNodes * (numNodes - 1)
  const density = maxPossibleEdges > 0 ? uniqueNonLoopPairs.size / maxPossibleEdges : 0

  let minDegree = numNodes > 0 ? Infinity : 0
  let maxDegree = 0
  let minInDegree = numNodes > 0 ? Infinity : 0
  let maxInDegree = 0
  let minOutDegree = numNodes > 0 ? Infinity : 0
  let maxOutDegree = 0
  let totalUndirDeg = 0

  for (let i = 0; i < numNodes; i++) {
    const d = undirDeg[i]
    totalUndirDeg += d
    if (d < minDegree) minDegree = d
    if (d > maxDegree) maxDegree = d
    if (inDeg[i] < minInDegree) minInDegree = inDeg[i]
    if (inDeg[i] > maxInDegree) maxInDegree = inDeg[i]
    if (outDeg[i] < minOutDegree) minOutDegree = outDeg[i]
    if (outDeg[i] > maxOutDegree) maxOutDegree = outDeg[i]
  }

  const avgDegree =
    numNodes === 0 ? 0 : isUndirected ? totalUndirDeg / numNodes : numEdges / numNodes

  // Connected components (weakly connected when directed)
  const visited = new Uint8Array(numNodes)
  let components = 0
  const queue: number[] = []
  for (let i = 0; i < numNodes; i++) {
    if (visited[i]) continue
    components++
    visited[i] = 1
    queue.push(i)
    while (queue.length > 0) {
      const u = queue.pop()!
      for (const v of adj[u]) {
        if (!visited[v]) {
          visited[v] = 1
          queue.push(v)
        }
      }
    }
  }

  const nodeLabelMap = new Map<number, number>()
  for (const n of spec.nodes) {
    nodeLabelMap.set(n.label, (nodeLabelMap.get(n.label) ?? 0) + 1)
  }
  const nodeLabels: LabelCount[] = Array.from(nodeLabelMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([label, count]) => ({
      label,
      name: spec.nodeLabelNames?.[label] ?? String(label),
      count,
    }))

  const edgeLabelMap = new Map<number, number>()
  for (const e of spec.edges) {
    edgeLabelMap.set(e.label, (edgeLabelMap.get(e.label) ?? 0) + 1)
  }
  const edgeLabels: LabelCount[] = Array.from(edgeLabelMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([label, count]) => ({
      label,
      name: spec.edgeLabelNames?.[label] ?? String(label),
      count,
    }))

  return {
    numNodes,
    numEdges,
    isUndirected,
    selfLoops,
    density,
    avgDegree,
    minDegree,
    maxDegree,
    minInDegree,
    maxInDegree,
    minOutDegree,
    maxOutDegree,
    components,
    nodeLabels,
    edgeLabels,
  }
}
