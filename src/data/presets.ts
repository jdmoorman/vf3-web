import type { EdgeSpec, NodeSpec, PresetScenario } from '../types/graph'

function makeFeedForwardPreset(): PresetScenario {
  const nodeLabelNames: Record<number, string> = {
    0: 'Sensor',
    1: 'Relay',
    2: 'Hub',
  }
  const edgeLabelNames: Record<number, string> = {
    1: 'act',
    2: 'inh',
    3: 'fb',
  }

  // Pattern: 4-node dual-pathway feed-forward motif
  // 0 (Sensor) --act--> 1 (Relay) --act--> 2 (Hub)
  // 0 (Sensor) --inh--> 3 (Relay) --fb---> 2 (Hub)
  const patternNodes: NodeSpec[] = [
    { id: 0, label: 0, name: 'S', x: -1.3, y: 0.0 },
    { id: 1, label: 1, name: 'R₁', x: 0.0, y: 0.95 },
    { id: 2, label: 2, name: 'H', x: 1.3, y: 0.0 },
    { id: 3, label: 1, name: 'R₂', x: 0.0, y: -0.95 },
  ]
  const patternEdges: EdgeSpec[] = [
    { src: 0, dst: 1, label: 1 },
    { src: 1, dst: 2, label: 1 },
    { src: 0, dst: 3, label: 2 },
    { src: 3, dst: 2, label: 3 },
  ]

  // Target: 28-node attributed signaling network with:
  // - 3 clean induced matches (groups A, B, C)
  // - 2 chorded matches (groups D, E — match only under Monomorphism!)
  // - 1 decoy motif with wrong edge label (group F)
  // - Cross-links & bidirectional feedback edges between modules
  const labels = [
    // Module A (clean induced match: 0,1,2,3)
    0, 1, 2, 1,
    // Module B (clean induced match: 4,5,6,7)
    0, 1, 2, 1,
    // Module C (clean induced match: 8,9,10,11)
    0, 1, 2, 1,
    // Module D (has extra chord 12->14: monomorphism only!)
    0, 1, 2, 1,
    // Module E (has bidirectional relay 17<->19: monomorphism only!)
    0, 1, 2, 1,
    // Module F (decoy: wrong edge label on 23->22)
    0, 1, 2, 1,
    // Context peripheral nodes 24..27
    0, 1, 2, 1,
  ]

  const targetNodes: NodeSpec[] = labels.map((label, id) => ({
    id,
    label,
    name: `${nodeLabelNames[label][0]}${id}`,
  }))

  const targetEdges: EdgeSpec[] = [
    // Module A (induced match)
    { src: 0, dst: 1, label: 1 },
    { src: 1, dst: 2, label: 1 },
    { src: 0, dst: 3, label: 2 },
    { src: 3, dst: 2, label: 3 },
    // Module B (induced match)
    { src: 4, dst: 5, label: 1 },
    { src: 5, dst: 6, label: 1 },
    { src: 4, dst: 7, label: 2 },
    { src: 7, dst: 6, label: 3 },
    // Module C (induced match)
    { src: 8, dst: 9, label: 1 },
    { src: 9, dst: 10, label: 1 },
    { src: 8, dst: 11, label: 2 },
    { src: 11, dst: 10, label: 3 },
    // Module D (chord 12->14 breaks induced, passes monomorphism)
    { src: 12, dst: 13, label: 1 },
    { src: 13, dst: 14, label: 1 },
    { src: 12, dst: 15, label: 2 },
    { src: 15, dst: 14, label: 3 },
    { src: 12, dst: 14, label: 1 },
    // Module E (extra edge 17<->19 breaks induced, passes monomorphism)
    { src: 16, dst: 17, label: 1 },
    { src: 17, dst: 18, label: 1 },
    { src: 16, dst: 19, label: 2 },
    { src: 19, dst: 18, label: 3 },
    { src: 17, dst: 19, label: 2 },
    { src: 19, dst: 17, label: 3 },
    // Module F (decoy: 23->22 has label 1 instead of 3; matches only if Edge Labels off)
    { src: 20, dst: 21, label: 1 },
    { src: 21, dst: 22, label: 1 },
    { src: 20, dst: 23, label: 2 },
    { src: 23, dst: 22, label: 1 },
    // Inter-module highway & bidirectional feedback edges
    { src: 2, dst: 4, label: 1 },
    { src: 6, dst: 8, label: 1 },
    { src: 10, dst: 12, label: 1 },
    { src: 14, dst: 16, label: 1 },
    { src: 18, dst: 20, label: 1 },
    { src: 22, dst: 0, label: 3 },
    { src: 2, dst: 6, label: 3 },
    { src: 6, dst: 2, label: 2 },
    { src: 10, dst: 18, label: 3 },
    { src: 18, dst: 10, label: 1 },
    { src: 14, dst: 26, label: 1 },
    { src: 26, dst: 2, label: 3 },
    // Peripheral context nodes 24..27
    { src: 24, dst: 1, label: 2 },
    { src: 24, dst: 25, label: 1 },
    { src: 25, dst: 26, label: 1 },
    { src: 26, dst: 27, label: 2 },
    { src: 27, dst: 9, label: 3 },
    { src: 27, dst: 24, label: 3 },
    { src: 25, dst: 5, label: 2 },
    { src: 7, dst: 25, label: 1 },
    { src: 11, dst: 27, label: 1 },
    { src: 15, dst: 21, label: 2 },
  ]

  return {
    id: 'feed-forward',
    name: 'Attributed Feed-Forward Network',
    tagline: '28 nodes · 49 edges · 3 node classes · 3 edge types',
    description:
      'Dual-pathway signaling motif with clean induced matches, chorded monomorphism-only matches, and a label-mismatched decoy.',
    defaultOptions: {
      algorithm: 'vf3l',
      induced: true,
      undirected: false,
      useEdgeLabels: true,
      allowSelfLoops: false,
      symmetryBreaking: false,
    },
    pattern: {
      nodes: patternNodes,
      edges: patternEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
    target: {
      nodes: targetNodes,
      edges: targetEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
  }
}

function makeSymmetricDiamondPreset(): PresetScenario {
  const nodeLabelNames: Record<number, string> = { 0: 'Node' }
  const edgeLabelNames: Record<number, string> = { 0: 'link' }

  // Symmetric 4-node directed diamond: 0 -> 1, 0 -> 2, 1 -> 3, 2 -> 3 (|Aut| = 2)
  const patternNodes: NodeSpec[] = [
    { id: 0, label: 0, name: 'u0', x: 0.0, y: 1.2 },
    { id: 1, label: 0, name: 'u1', x: -1.1, y: 0.0 },
    { id: 2, label: 0, name: 'u2', x: 1.1, y: 0.0 },
    { id: 3, label: 0, name: 'u3', x: 0.0, y: -1.2 },
  ]
  const patternEdges: EdgeSpec[] = [
    { src: 0, dst: 1, label: 0 },
    { src: 0, dst: 2, label: 0 },
    { src: 1, dst: 3, label: 0 },
    { src: 2, dst: 3, label: 0 },
  ]

  // 36-node layered community DAG + some reciprocal edges
  const targetNodes: NodeSpec[] = Array.from({ length: 36 }, (_, id) => ({
    id,
    label: 0,
    name: `v${id}`,
  }))

  const edgeSet = new Set<string>()
  const targetEdges: EdgeSpec[] = []
  const addEdge = (src: number, dst: number) => {
    if (src === dst) return
    const key = `${src}->${dst}`
    if (edgeSet.has(key)) return
    edgeSet.add(key)
    targetEdges.push({ src, dst, label: 0 })
  }

  // 4 diamond clusters (9 nodes each) with bridges
  for (let c = 0; c < 4; c++) {
    const b = c * 9
    // Upper diamond
    addEdge(b + 0, b + 1)
    addEdge(b + 0, b + 2)
    addEdge(b + 1, b + 3)
    addEdge(b + 2, b + 3)
    // Lower diamond sharing vertex b+3
    addEdge(b + 3, b + 4)
    addEdge(b + 3, b + 5)
    addEdge(b + 4, b + 6)
    addEdge(b + 5, b + 6)
    // Side fan + chord in clusters 1 and 3
    addEdge(b + 0, b + 7)
    addEdge(b + 7, b + 4)
    addEdge(b + 2, b + 8)
    addEdge(b + 8, b + 6)
    if (c % 2 === 1) {
      addEdge(b + 1, b + 2) // chord breaks inducedness on upper diamond
    }
    // Bridge to next cluster (bidirectional)
    const nextB = ((c + 1) % 4) * 9
    addEdge(b + 6, nextB + 0)
    addEdge(nextB + 0, b + 6)
    addEdge(b + 8, nextB + 7)
  }

  return {
    id: 'symmetric-diamond',
    name: 'Symmetric Diamond Communities',
    tagline: '36 nodes · 62 edges · |Aut(G₁)| = 2',
    description:
      'Unlabeled community network with a symmetric diamond motif. Toggle "Unique" to collapse automorphism duplicates via symmetry breaking.',
    defaultOptions: {
      algorithm: 'vf3l',
      induced: true,
      undirected: false,
      useEdgeLabels: false,
      allowSelfLoops: false,
      symmetryBreaking: true,
    },
    pattern: {
      nodes: patternNodes,
      edges: patternEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
    target: {
      nodes: targetNodes,
      edges: targetEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
  }
}

function makeStateMachinePreset(): PresetScenario {
  const nodeLabelNames: Record<number, string> = {
    0: 'Idle',
    1: 'Active',
    2: 'Verify',
  }
  const edgeLabelNames: Record<number, string> = {
    1: 'req',
    2: 'ack',
    3: 'retry',
    4: 'reset',
  }

  // Pattern: 3-node retry-loop protocol motif
  // 0 (Idle) --req--> 1 (Active), 1 --ack--> 0 (bidirectional), 1 --retry--> 1 (self-loop), 1 --req--> 2 (Verify)
  const patternNodes: NodeSpec[] = [
    { id: 0, label: 0, name: 'Idle', x: -1.2, y: 0.0 },
    { id: 1, label: 1, name: 'Active', x: 0.1, y: 0.1 },
    { id: 2, label: 2, name: 'Verify', x: 1.35, y: 0.0 },
  ]
  const patternEdges: EdgeSpec[] = [
    { src: 0, dst: 1, label: 1 },
    { src: 1, dst: 0, label: 2 },
    { src: 1, dst: 1, label: 3 },
    { src: 1, dst: 2, label: 1 },
  ]

  // 21-node state transition graph with 3 retry loops, bidirectional links, and non-retrying decoys
  const labels = [
    0, 1, 2, // service A (full match)
    0, 1, 2, // service B (full match)
    0, 1, 2, // service C (full match + extra reset 8->6)
    0, 1, 2, // service D (decoy: no self-loop on 10!)
    0, 1, 2, // service E (decoy: wrong loop label 4 on 13!)
    0, 1, 2, // service F (full match)
    0, 1, 2, // orchestrator cluster
  ]
  const targetNodes: NodeSpec[] = labels.map((label, id) => ({
    id,
    label,
    name: `${nodeLabelNames[label][0]}${id}`,
  }))

  const targetEdges: EdgeSpec[] = [
    // Service A (induced match)
    { src: 0, dst: 1, label: 1 },
    { src: 1, dst: 0, label: 2 },
    { src: 1, dst: 1, label: 3 },
    { src: 1, dst: 2, label: 1 },
    // Service B (induced match)
    { src: 3, dst: 4, label: 1 },
    { src: 4, dst: 3, label: 2 },
    { src: 4, dst: 4, label: 3 },
    { src: 4, dst: 5, label: 1 },
    // Service C (extra reset edge 8->6 -> monomorphism only)
    { src: 6, dst: 7, label: 1 },
    { src: 7, dst: 6, label: 2 },
    { src: 7, dst: 7, label: 3 },
    { src: 7, dst: 8, label: 1 },
    { src: 8, dst: 6, label: 4 },
    // Service D (missing self-loop on 10 -> matches only if self-loops disabled)
    { src: 9, dst: 10, label: 1 },
    { src: 10, dst: 9, label: 2 },
    { src: 10, dst: 11, label: 1 },
    // Service E (self-loop has label 'reset' instead of 'retry')
    { src: 12, dst: 13, label: 1 },
    { src: 13, dst: 12, label: 2 },
    { src: 13, dst: 13, label: 4 },
    { src: 13, dst: 14, label: 1 },
    // Service F (induced match)
    { src: 15, dst: 16, label: 1 },
    { src: 16, dst: 15, label: 2 },
    { src: 16, dst: 16, label: 3 },
    { src: 16, dst: 17, label: 1 },
    // Orchestrator / inter-service links
    { src: 2, dst: 18, label: 2 },
    { src: 5, dst: 18, label: 2 },
    { src: 8, dst: 19, label: 1 },
    { src: 11, dst: 19, label: 2 },
    { src: 14, dst: 20, label: 4 },
    { src: 17, dst: 20, label: 2 },
    { src: 18, dst: 19, label: 1 },
    { src: 19, dst: 20, label: 1 },
    { src: 20, dst: 18, label: 4 },
    { src: 18, dst: 3, label: 1 },
    { src: 19, dst: 15, label: 1 },
    { src: 20, dst: 0, label: 4 },
  ]

  return {
    id: 'state-machine',
    name: 'Retry-Loop State Machine',
    tagline: '21 nodes · 36 edges · self-loops & bidirectional arcs',
    description:
      'Protocol state machine featuring typed self-loops and bidirectional req/ack pairs rendered natively in Sigma.js v4.',
    defaultOptions: {
      algorithm: 'vf3l',
      induced: true,
      undirected: false,
      useEdgeLabels: true,
      allowSelfLoops: true,
      symmetryBreaking: false,
    },
    pattern: {
      nodes: patternNodes,
      edges: patternEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
    target: {
      nodes: targetNodes,
      edges: targetEdges,
      nodeLabelNames,
      edgeLabelNames,
    },
  }
}

export const PRESETS: PresetScenario[] = [
  makeFeedForwardPreset(),
  makeSymmetricDiamondPreset(),
  makeStateMachinePreset(),
]
