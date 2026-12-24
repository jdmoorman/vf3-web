import { MultiDirectedGraph } from 'graphology'
import { circular } from 'graphology-layout'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import type { GraphSpec } from '../types/graph'
import { neutralLabelColor, patternColor, shapeForNodeLabel } from './palette'

export interface GraphNodeAttrs {
  nodeId: number
  nodeLabel: number
  nodeTypeName: string
  baseName: string
  displayLabel: string
  shape: string
  baseColor: string
  size: number
  x: number
  y: number
}

export interface GraphEdgeAttrs {
  src: number
  dst: number
  edgeLabel: number
  edgeLabelText: string
  isSelfLoop: boolean
  size: number
}

export type AppGraph = MultiDirectedGraph<GraphNodeAttrs, GraphEdgeAttrs>

// Deterministic Mulberry32 PRNG so initial layouts are reproducible across loads
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildGraphologyGraph(
  spec: GraphSpec,
  kind: 'pattern' | 'target',
  seed = 1337,
): AppGraph {
  const graph = new MultiDirectedGraph<GraphNodeAttrs, GraphEdgeAttrs>()
  const hasExplicitCoords = spec.nodes.every(
    (n) => typeof n.x === 'number' && typeof n.y === 'number',
  )

  for (const node of spec.nodes) {
    const typeName = spec.nodeLabelNames?.[node.label] ?? `L${node.label}`
    const baseName = node.name ?? (kind === 'pattern' ? `P${node.id}` : `T${node.id}`)
    const displayLabel =
      Object.keys(spec.nodeLabelNames ?? {}).length > 1 && baseName !== typeName
        ? `${baseName} (${typeName})`
        : baseName

    graph.addNode(String(node.id), {
      nodeId: node.id,
      nodeLabel: node.label,
      nodeTypeName: typeName,
      baseName,
      displayLabel,
      shape: shapeForNodeLabel(node.label),
      baseColor: kind === 'pattern' ? patternColor(node.id) : neutralLabelColor(node.label),
      size: kind === 'pattern' ? 14 : 10,
      x: node.x ?? 0,
      y: node.y ?? 0,
    })
  }

  spec.edges.forEach((edge, idx) => {
    const labelText = spec.edgeLabelNames?.[edge.label] ?? String(edge.label)
    graph.addEdgeWithKey(`e${idx}`, String(edge.src), String(edge.dst), {
      src: edge.src,
      dst: edge.dst,
      edgeLabel: edge.label,
      edgeLabelText: labelText,
      isSelfLoop: edge.src === edge.dst,
      size: kind === 'pattern' ? 2.4 : 1.7,
    })
  })

  if (!hasExplicitCoords && graph.order > 0) {
    applyForceLayout(graph, seed)
  }

  return graph
}

export function applyForceLayout(graph: AppGraph, seed = 1337) {
  if (graph.order === 0) return
  if (graph.order === 1) {
    graph.setNodeAttribute(graph.nodes()[0], 'x', 0)
    graph.setNodeAttribute(graph.nodes()[0], 'y', 0)
    return
  }

  const rand = mulberry32(seed)
  circular.assign(graph, { scale: Math.max(4, Math.sqrt(graph.order) * 2.2) })
  graph.forEachNode((key, attrs) => {
    graph.setNodeAttribute(key, 'x', attrs.x + (rand() - 0.5) * 0.6)
    graph.setNodeAttribute(key, 'y', attrs.y + (rand() - 0.5) * 0.6)
  })

  const iterations = graph.order <= 80 ? 220 : graph.order <= 400 ? 150 : 90
  forceAtlas2.assign(graph, {
    iterations,
    settings: {
      gravity: 0.55,
      scalingRatio: graph.order <= 60 ? 6.5 : 4.5,
      strongGravityMode: false,
      barnesHutOptimize: graph.order > 150,
      adjustSizes: true,
      slowDown: 2,
    },
  })
}
