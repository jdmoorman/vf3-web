import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Layers,
} from 'lucide-react'
import {
  graphSpecToWasmInput,
  type ExtendedSolveResult,
  type RuntimeBackend,
  type SolverControls,
} from './types/graph'
import { PRESETS } from './data/presets'
import { computeGraphStats } from './lib/graphStats'
import { buildGraphologyGraph } from './lib/layout'
import { patternColor, patternTint, shapeForNodeLabel } from './lib/palette'
import { VF3WorkerClient } from './lib/vf3Client'
import {
  SigmaGraphPane,
  type EdgeVisualOverlay,
  type NodeVisualOverlay,
  type SigmaPaneHandle,
} from './components/SigmaGraphPane'

const EMPTY_SOLUTIONS: number[][] = []
const EMPTY_ORBITS: number[][] = []

function ShapeIcon({ shape, className = 'h-2.5 w-2.5' }: { shape: string; className?: string }) {
  switch (shape) {
    case 'square':
      return (
        <svg viewBox="0 0 10 10" className={className} fill="currentColor" aria-hidden="true">
          <rect x="1.5" y="1.5" width="7" height="7" rx="1" />
        </svg>
      )
    case 'diamond':
      return (
        <svg viewBox="0 0 10 10" className={className} fill="currentColor" aria-hidden="true">
          <polygon points="5,0.8 9.2,5 5,9.2 0.8,5" />
        </svg>
      )
    case 'triangle':
      return (
        <svg viewBox="0 0 10 10" className={className} fill="currentColor" aria-hidden="true">
          <polygon points="5,1 9.2,8.8 0.8,8.8" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 10 10" className={className} fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="5" r="3.8" />
        </svg>
      )
  }
}

export default function App() {
  const [presetId, setPresetId] = useState<string>(PRESETS[0].id)
  const preset = useMemo(
    () => PRESETS.find((p) => p.id === presetId) ?? PRESETS[0],
    [presetId],
  )

  const [controls, setControls] = useState<SolverControls>({
    induced: true,
    undirected: false,
    useNodeLabels: true,
    useEdgeLabels: true,
    allowSelfLoops: false,
    ...PRESETS[0].defaultOptions,
  })

  const [runtimeBackend, setRuntimeBackend] = useState<RuntimeBackend | null>(null)
  const [solving, setSolving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ExtendedSolveResult | null>(null)
  const [matchIndex, setMatchIndex] = useState(0)
  const [showAllMatches, setShowAllMatches] = useState(false)

  // Cross-pane hover state
  const [hoveredPatternNode, setHoveredPatternNode] = useState<number | null>(null)
  const [hoveredTargetNode, setHoveredTargetNode] = useState<number | null>(null)
  const [hoveredEquivGroup, setHoveredEquivGroup] = useState<number | null>(null)

  // Draggable & resizable unified floating inspector panel
  const [insetPos, setInsetPos] = useState({ x: 12, y: 12 })
  const [insetSize, setInsetSize] = useState({ width: 392, patternHeight: 205 })
  const [patternInfoOpen, setPatternInfoOpen] = useState(false)
  const [targetInfoOpen, setTargetInfoOpen] = useState(false)
  const [searchParamsOpen, setSearchParamsOpen] = useState(true)
  const workspaceRef = useRef<HTMLElement | null>(null)

  const workerRef = useRef<VF3WorkerClient | null>(null)
  const latestReqRef = useRef(0)
  const targetPaneRef = useRef<SigmaPaneHandle | null>(null)

  const startInsetDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    e.stopPropagation()

    const handleEl = e.currentTarget
    const panelEl = handleEl.closest('[data-floating-panel]') as HTMLElement | null
    const wsBounds = workspaceRef.current?.getBoundingClientRect()
    const panelBounds = panelEl?.getBoundingClientRect()
    if (!wsBounds || !panelBounds) return

    handleEl.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startY = e.clientY
    const origX = Math.round(panelBounds.left - wsBounds.left)
    const origY = Math.round(panelBounds.top - wsBounds.top)
    const maxX = Math.max(8, Math.floor(wsBounds.width - panelBounds.width - 8))
    const maxY = Math.max(8, Math.floor(wsBounds.height - panelBounds.height - 8))

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      setInsetPos({
        x: Math.min(maxX, Math.max(8, Math.round(origX + dx))),
        y: Math.min(maxY, Math.max(8, Math.round(origY + dy))),
      })
    }

    const onUp = (ev: PointerEvent) => {
      handleEl.releasePointerCapture(ev.pointerId)
      handleEl.removeEventListener('pointermove', onMove)
      handleEl.removeEventListener('pointerup', onUp)
      handleEl.removeEventListener('pointercancel', onUp)
    }

    handleEl.addEventListener('pointermove', onMove)
    handleEl.addEventListener('pointerup', onUp)
    handleEl.addEventListener('pointercancel', onUp)
  }, [])

  const startInsetResize = useCallback(
    (axis: 'x' | 'y' | 'both') => (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      const targetEl = e.currentTarget
      targetEl.setPointerCapture(e.pointerId)

      const startX = e.clientX
      const startY = e.clientY
      const startW = insetSize.width
      const startPatternH = insetSize.patternHeight
      const bounds = workspaceRef.current?.getBoundingClientRect()
      const maxW = bounds
        ? Math.max(320, Math.min(Math.floor(bounds.width * 0.65), Math.floor(bounds.width - insetPos.x - 8)))
        : 760
      const maxPatternH = bounds
        ? Math.max(160, Math.floor(bounds.height - insetPos.y - 160))
        : 600

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        setInsetSize({
          width: axis === 'y' ? startW : Math.min(maxW, Math.max(320, Math.round(startW + dx))),
          patternHeight:
            axis === 'x'
              ? startPatternH
              : Math.min(maxPatternH, Math.max(140, Math.round(startPatternH + dy))),
        })
      }

      const onUp = (ev: PointerEvent) => {
        targetEl.releasePointerCapture(ev.pointerId)
        targetEl.removeEventListener('pointermove', onMove)
        targetEl.removeEventListener('pointerup', onUp)
        targetEl.removeEventListener('pointercancel', onUp)
      }

      targetEl.addEventListener('pointermove', onMove)
      targetEl.addEventListener('pointerup', onUp)
      targetEl.addEventListener('pointercancel', onUp)
    },
    [insetPos.x, insetPos.y, insetSize.width, insetSize.patternHeight],
  )

  // Build Graphology instances once per preset change
  const patternGraph = useMemo(
    () => buildGraphologyGraph(preset.pattern, 'pattern', 101),
    [preset],
  )
  const targetGraph = useMemo(
    () => buildGraphologyGraph(preset.target, 'target', 2026 + preset.id.length * 37),
    [preset],
  )

  // Initialize solver client once
  useEffect(() => {
    const client = new VF3WorkerClient({
      onReady: (rt) => setRuntimeBackend(rt),
      onError: (msg) => setError(msg),
    })
    workerRef.current = client
    return () => {
      client.terminate()
      workerRef.current = null
    }
  }, [])

  const handleSelectPreset = useCallback((nextId: string) => {
    const next = PRESETS.find((p) => p.id === nextId)
    if (!next) return
    setPresetId(next.id)
    setControls({
      induced: true,
      undirected: false,
      useNodeLabels: true,
      useEdgeLabels: true,
      allowSelfLoops: false,
      ...next.defaultOptions,
    })
    setMatchIndex(0)
    setShowAllMatches(false)
    setHoveredPatternNode(null)
    setHoveredTargetNode(null)
    setHoveredEquivGroup(null)
  }, [])

  // Run VF3 solver (always with symmetryBreaking: true so duplicate symmetric matches are collapsed)
  useEffect(() => {
    const client = workerRef.current
    if (!client) return

    const reqId = ++latestReqRef.current
    setSolving(true)
    setError(null)

    const patternInput = graphSpecToWasmInput(preset.pattern, controls.useNodeLabels)
    const targetInput = graphSpecToWasmInput(preset.target, controls.useNodeLabels)

    client
      .solve(patternInput, targetInput, {
        algorithm: 'vf3l',
        induced: controls.induced,
        undirected: controls.undirected,
        useEdgeLabels: controls.useEdgeLabels,
        allowSelfLoops: controls.allowSelfLoops,
        symmetryBreaking: true,
        maxSolutions: 1000,
        timeoutMs: 5000,
      })
      .then((res) => {
        if (reqId !== latestReqRef.current) return
        setRuntimeBackend(res.runtime)
        setResult(res)
        setMatchIndex(0)
        setHoveredEquivGroup(null)
        setSolving(false)
      })
      .catch((err) => {
        if (reqId !== latestReqRef.current) return
        setError(err instanceof Error ? err.message : String(err))
        setSolving(false)
      })
  }, [preset, controls])

  const solutions = result?.solutions ?? EMPTY_SOLUTIONS
  const autOrbits = result?.autOrbits ?? EMPTY_ORBITS
  const autSize = result?.autSize ?? 1
  const safeMatchIndex = solutions.length > 0 ? Math.min(matchIndex, solutions.length - 1) : 0
  const activeSolution = solutions.length > 0 ? solutions[safeMatchIndex] : null

  const targetToPattern = useMemo(() => {
    const map = new Map<number, number>()
    if (activeSolution) {
      activeSolution.forEach((targetId, patternId) => {
        map.set(targetId, patternId)
      })
    }
    return map
  }, [activeSolution])

  // Partition pattern nodes into symmetry equivalence classes (ordered by smallest node ID)
  // so equivalent nodes share one color and non-equivalent roles get distinct sequential colors.
  const { equivClasses, equivClassOf, roleIndexOf } = useMemo(() => {
    const classOf = new Map<number, number[]>()
    for (const node of preset.pattern.nodes) {
      classOf.set(node.id, [node.id])
    }
    for (const group of autOrbits) {
      const sorted = [...group].sort((a, b) => a - b)
      for (const id of sorted) {
        classOf.set(id, sorted)
      }
    }
    const seen = new Set<number>()
    const ordered: number[][] = []
    for (const node of preset.pattern.nodes) {
      const grp = classOf.get(node.id) ?? [node.id]
      if (!seen.has(grp[0])) {
        seen.add(grp[0])
        ordered.push(grp)
      }
    }
    const idxMap = new Map<number, number>()
    ordered.forEach((grp, idx) => {
      for (const id of grp) idxMap.set(id, idx)
    })
    return { equivClasses: ordered, equivClassOf: classOf, roleIndexOf: idxMap }
  }, [preset.pattern.nodes, autOrbits])

  const roleColor = useCallback(
    (patternNodeId: number) => patternColor(roleIndexOf.get(patternNodeId) ?? patternNodeId),
    [roleIndexOf],
  )
  const roleTint = useCallback(
    (patternNodeId: number) => patternTint(roleIndexOf.get(patternNodeId) ?? patternNodeId),
    [roleIndexOf],
  )

  // Across ALL matches: patternNode -> all target nodes that can match it (including via symmetry)
  // and targetNode -> all pattern nodes that can match it
  const { allPatternToTargets, allTargetToPatterns } = useMemo(() => {
    const pToT = new Map<number, Set<number>>()
    const tToP = new Map<number, Set<number>>()
    for (const node of preset.pattern.nodes) {
      pToT.set(node.id, new Set())
    }
    for (const sol of solutions) {
      sol.forEach((targetId, patternId) => {
        const equivNodes = equivClassOf.get(patternId) ?? [patternId]
        let tSet = tToP.get(targetId)
        if (!tSet) {
          tSet = new Set()
          tToP.set(targetId, tSet)
        }
        for (const p of equivNodes) {
          pToT.get(p)?.add(targetId)
          tSet.add(p)
        }
      })
    }
    return { allPatternToTargets: pToT, allTargetToPatterns: tToP }
  }, [preset.pattern.nodes, solutions, equivClassOf])

  // Linked hovered pattern & target node sets (behaves cleanly in both Single Match and All Matches modes)
  const { linkedPatternSet, linkedTargetSet, linkedAccentColor } = useMemo(() => {
    const pSet = new Set<number>()
    const tSet = new Set<number>()
    let accent: string | null = null

    if (hoveredEquivGroup !== null && autOrbits[hoveredEquivGroup]) {
      const group = autOrbits[hoveredEquivGroup]
      accent = roleColor(group[0])
      for (const pId of group) {
        pSet.add(pId)
        if (showAllMatches) {
          const targets = allPatternToTargets.get(pId)
          if (targets) for (const tId of targets) tSet.add(tId)
        } else if (activeSolution && activeSolution[pId] !== undefined) {
          tSet.add(activeSolution[pId])
        }
      }
    } else if (hoveredPatternNode !== null) {
      const equivNodes = equivClassOf.get(hoveredPatternNode) ?? [hoveredPatternNode]
      accent = roleColor(hoveredPatternNode)
      for (const pId of equivNodes) {
        pSet.add(pId)
        if (showAllMatches) {
          const targets = allPatternToTargets.get(pId)
          if (targets) for (const tId of targets) tSet.add(tId)
        } else if (activeSolution && activeSolution[pId] !== undefined) {
          tSet.add(activeSolution[pId])
        }
      }
    } else if (hoveredTargetNode !== null) {
      tSet.add(hoveredTargetNode)
      if (showAllMatches) {
        const patts = allTargetToPatterns.get(hoveredTargetNode)
        if (patts) for (const pId of patts) pSet.add(pId)
      } else {
        const pId = targetToPattern.get(hoveredTargetNode)
        if (pId !== undefined) pSet.add(pId)
      }
    }

    return { linkedPatternSet: pSet, linkedTargetSet: tSet, linkedAccentColor: accent }
  }, [
    hoveredEquivGroup,
    autOrbits,
    hoveredPatternNode,
    hoveredTargetNode,
    equivClassOf,
    roleColor,
    showAllMatches,
    allPatternToTargets,
    allTargetToPatterns,
    activeSolution,
    targetToPattern,
  ])

  // Pattern pane visual overlays (colored by structural equivalence class)
  const patternNodeOverlays = useMemo(() => {
    const map = new Map<number, NodeVisualOverlay>()
    for (const node of preset.pattern.nodes) {
      map.set(node.id, {
        role: 'normal',
        accentColor: roleColor(node.id),
        linkedHover: linkedPatternSet.has(node.id),
      })
    }
    return map
  }, [preset.pattern.nodes, roleColor, linkedPatternSet])

  const patternEdgeOverlays = useMemo(() => {
    const map = new Map<string, EdgeVisualOverlay>()
    preset.pattern.edges.forEach((edge, idx) => {
      if (!controls.allowSelfLoops && edge.src === edge.dst) {
        map.set(`e${idx}`, { role: 'dimmed' })
      } else {
        map.set(`e${idx}`, { role: 'normal' })
      }
    })
    return map
  }, [preset.pattern.edges, controls.allowSelfLoops])

  // Compute union of all participating nodes & edges across all returned matches
  const allMatchesUnion = useMemo(() => {
    const nodes = new Set<number>()
    const edges = new Set<string>()
    if (solutions.length === 0) return { nodes, edges }

    const patternEdgeKeys = new Set<string>()
    for (const pe of preset.pattern.edges) {
      if (!controls.allowSelfLoops && pe.src === pe.dst) continue
      const lbl = controls.useEdgeLabels ? pe.label : 0
      patternEdgeKeys.add(`${pe.src}:${pe.dst}:${lbl}`)
      if (controls.undirected) {
        patternEdgeKeys.add(`${pe.dst}:${pe.src}:${lbl}`)
      }
    }

    for (const sol of solutions) {
      const inv = new Map<number, number>()
      sol.forEach((tId, pId) => {
        nodes.add(tId)
        inv.set(tId, pId)
      })
      preset.target.edges.forEach((te, idx) => {
        if (!controls.allowSelfLoops && te.src === te.dst) return
        const pSrc = inv.get(te.src)
        const pDst = inv.get(te.dst)
        if (pSrc === undefined || pDst === undefined) return
        const lbl = controls.useEdgeLabels ? te.label : 0
        if (patternEdgeKeys.has(`${pSrc}:${pDst}:${lbl}`)) {
          edges.add(`e${idx}`)
        }
      })
    }
    return { nodes, edges }
  }, [solutions, preset.pattern.edges, preset.target.edges, controls])

  // Target pane visual overlays
  const { targetNodeOverlays, targetEdgeOverlays } = useMemo(() => {
    const nodeMap = new Map<number, NodeVisualOverlay>()
    const edgeMap = new Map<string, EdgeVisualOverlay>()

    if (solutions.length === 0) {
      for (const node of preset.target.nodes) {
        nodeMap.set(node.id, {
          role: 'normal',
          linkedHover: linkedTargetSet.has(node.id),
        })
      }
      return { targetNodeOverlays: nodeMap, targetEdgeOverlays: edgeMap }
    }

    if (showAllMatches) {
      const filteringByPatternHover =
        (hoveredPatternNode !== null || hoveredEquivGroup !== null) && linkedTargetSet.size > 0
      for (const node of preset.target.nodes) {
        const isLinked = linkedTargetSet.has(node.id)
        const inAnyMatch = allMatchesUnion.nodes.has(node.id)
        if (filteringByPatternHover) {
          nodeMap.set(node.id, {
            role: isLinked ? 'matched' : inAnyMatch ? 'signal' : 'dimmed',
            accentColor: isLinked
              ? (linkedAccentColor ?? '#2563EB')
              : inAnyMatch
                ? '#93C5FD'
                : undefined,
            linkedHover: isLinked,
          })
        } else {
          nodeMap.set(node.id, {
            role: inAnyMatch ? 'signal' : 'dimmed',
            accentColor: inAnyMatch ? '#2563EB' : undefined,
            linkedHover: isLinked,
          })
        }
      }
      preset.target.edges.forEach((_edge, idx) => {
        const key = `e${idx}`
        const inUnion = allMatchesUnion.edges.has(key)
        edgeMap.set(key, {
          role: inUnion ? 'signal' : 'dimmed',
          accentColor: inUnion ? (filteringByPatternHover ? '#93C5FD' : '#1D4ED8') : undefined,
        })
      })
      return { targetNodeOverlays: nodeMap, targetEdgeOverlays: edgeMap }
    }

    for (const node of preset.target.nodes) {
      const matchedP = targetToPattern.get(node.id)
      if (matchedP !== undefined) {
        nodeMap.set(node.id, {
          role: 'matched',
          accentColor: roleColor(matchedP),
          linkedHover: linkedTargetSet.has(node.id),
        })
      } else {
        nodeMap.set(node.id, {
          role: 'dimmed',
          linkedHover: linkedTargetSet.has(node.id),
        })
      }
    }

    const patternEdgeKeys = new Set<string>()
    for (const pe of preset.pattern.edges) {
      if (!controls.allowSelfLoops && pe.src === pe.dst) continue
      const lbl = controls.useEdgeLabels ? pe.label : 0
      patternEdgeKeys.add(`${pe.src}:${pe.dst}:${lbl}`)
      if (controls.undirected) {
        patternEdgeKeys.add(`${pe.dst}:${pe.src}:${lbl}`)
      }
    }

    preset.target.edges.forEach((te, idx) => {
      const key = `e${idx}`
      if (!controls.allowSelfLoops && te.src === te.dst) {
        edgeMap.set(key, { role: 'dimmed' })
        return
      }
      const pSrc = targetToPattern.get(te.src)
      const pDst = targetToPattern.get(te.dst)
      const lbl = controls.useEdgeLabels ? te.label : 0
      const isMatchedEdge =
        pSrc !== undefined && pDst !== undefined && patternEdgeKeys.has(`${pSrc}:${pDst}:${lbl}`)
      edgeMap.set(key, {
        role: isMatchedEdge ? 'matched' : 'dimmed',
        accentColor: isMatchedEdge ? '#0F172A' : undefined,
      })
    })

    return { targetNodeOverlays: nodeMap, targetEdgeOverlays: edgeMap }
  }, [
    solutions.length,
    showAllMatches,
    hoveredPatternNode,
    hoveredEquivGroup,
    allMatchesUnion,
    preset.target.nodes,
    preset.target.edges,
    preset.pattern.edges,
    targetToPattern,
    roleColor,
    linkedTargetSet,
    linkedAccentColor,
    controls,
  ])

  const stepMatch = useCallback(
    (delta: number) => {
      if (solutions.length === 0) return
      setShowAllMatches(false)
      setMatchIndex((i) => (i + delta + solutions.length) % solutions.length)
    },
    [solutions.length],
  )

  const focusActiveMatch = useCallback(() => {
    if (showAllMatches) {
      targetPaneRef.current?.focusNodes(Array.from(allMatchesUnion.nodes))
    } else if (activeSolution) {
      targetPaneRef.current?.focusNodes(activeSolution)
    }
  }, [activeSolution, showAllMatches, allMatchesUnion.nodes])

  const handleTargetNodeClick = useCallback(
    (targetNodeId: number) => {
      if (solutions.length === 0) return
      for (let offset = 1; offset <= solutions.length; offset++) {
        const idx = (safeMatchIndex + offset) % solutions.length
        if (solutions[idx].includes(targetNodeId)) {
          setShowAllMatches(false)
          setMatchIndex(idx)
          return
        }
      }
    },
    [solutions, safeMatchIndex],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepMatch(1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepMatch(-1)
      } else if (e.key === 'f' || e.key === 'F') {
        focusActiveMatch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stepMatch, focusActiveMatch])

  const patternStats = useMemo(
    () => computeGraphStats(preset.pattern, Boolean(preset.defaultOptions.undirected)),
    [preset],
  )
  const targetStats = useMemo(
    () => computeGraphStats(preset.target, Boolean(preset.defaultOptions.undirected)),
    [preset],
  )

  // Summary text for hovered pattern node in All Matches mode
  const allMatchesHoverTargets = useMemo(() => {
    if (!showAllMatches || hoveredPatternNode === null) return null
    const equivNodes = equivClassOf.get(hoveredPatternNode) ?? [hoveredPatternNode]
    const ids = Array.from(allPatternToTargets.get(hoveredPatternNode) ?? []).sort((a, b) => a - b)
    return {
      patternId: hoveredPatternNode,
      patternName: equivNodes.map((id) => preset.pattern.nodes[id]?.name ?? `P${id}`).join(' ↔ '),
      targetNames: ids.map((id) => preset.target.nodes[id]?.name ?? `T${id}`),
    }
  }, [
    showAllMatches,
    hoveredPatternNode,
    equivClassOf,
    allPatternToTargets,
    preset.pattern.nodes,
    preset.target.nodes,
  ])

  return (
    <div className="flex h-screen w-screen flex-col bg-slate-50 text-slate-900">
      {/* Top Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-semibold tracking-tight text-white">
              VF3
            </div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-900 whitespace-nowrap">
              VF3 Explorer
            </h1>
          </div>

          <div className="h-4 w-px bg-slate-200" />

          {/* Preset Selector */}
          <label htmlFor="preset-select" className="sr-only">
            Graph example
          </label>
          <select
            id="preset-select"
            value={preset.id}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="h-8 max-w-[260px] truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 transition hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:outline-none"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Runtime Status */}
        <div
          title={
            runtimeBackend === 'js'
              ? 'Running pure-JS VF3 fallback (WebAssembly blocked by preview CSP)'
              : 'Running VF3 WebAssembly solver'
          }
          className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              error
                ? 'bg-rose-500'
                : solving
                  ? 'bg-amber-400'
                  : runtimeBackend
                    ? 'bg-emerald-500'
                    : 'bg-slate-300'
            }`}
          />
          <span className="font-mono text-[11px]">
            {error
              ? 'Error'
              : solving
                ? 'Solving'
                : runtimeBackend === 'wasm'
                  ? 'WASM'
                  : runtimeBackend === 'js'
                    ? 'JS'
                    : 'Loading'}
          </span>
        </div>
      </header>

      {/* Full-Bleed Target Workspace with Floating Pattern Inset & Combined Search/Match Panel */}
      <main ref={workspaceRef} className="relative min-h-0 flex-1 overflow-hidden">
        {/* Full-Screen Target Graph Canvas */}
        <SigmaGraphPane
          ref={targetPaneRef}
          graph={targetGraph}
          kind="target"
          undirected={controls.undirected}
          useNodeLabels={controls.useNodeLabels}
          useEdgeLabels={controls.useEdgeLabels}
          nodeOverlays={targetNodeOverlays}
          edgeOverlays={targetEdgeOverlays}
          onHoverNode={setHoveredTargetNode}
          onClickNode={handleTargetNodeClick}
        />

        {/* Unified Draggable & Resizable Floating Inspector Panel */}
        <section
          id="pattern-inset"
          data-floating-panel
          aria-label="Pattern, target info, search parameters, and match navigator"
          style={{
            left: insetPos.x,
            top: insetPos.y,
            width: insetSize.width,
            maxHeight: 'calc(100% - 16px)',
          }}
          className="absolute z-20 flex flex-col overflow-hidden rounded-xl border border-slate-200/95 bg-white/95 shadow-md backdrop-blur-sm"
        >
          {/* Draggable Top Header (Pattern) */}
          <div
            id="pattern-inset-header"
            title="Drag to move inspector panel"
            onPointerDown={startInsetDrag}
            className="flex h-8 shrink-0 cursor-grab items-center justify-between border-b border-slate-200/80 bg-white px-2.5 select-none active:cursor-grabbing"
          >
            <div className="flex items-center gap-1">
              <GripVertical className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Pattern
              </h2>
            </div>
          </div>

          {/* Pattern Graph Canvas (fixed height so collapsing sections shrinks the inset instead) */}
          <div
            id="pattern-canvas-container"
            style={{ height: insetSize.patternHeight }}
            className="relative shrink-0 bg-white"
          >
            <SigmaGraphPane
              graph={patternGraph}
              kind="pattern"
              undirected={controls.undirected}
              useNodeLabels={controls.useNodeLabels}
              useEdgeLabels={controls.useEdgeLabels}
              nodeOverlays={patternNodeOverlays}
              edgeOverlays={patternEdgeOverlays}
              onHoverNode={setHoveredPatternNode}
            />
          </div>

          {/* Stacked Sections Below Pattern */}
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-slate-200/80">
            {/* 1. Collapsible Pattern Info Section */}
            <section
              id="pattern-info-panel"
              aria-label="Pattern information"
              className="bg-slate-50/75"
            >
              <button
                id="btn-toggle-pattern-info"
                type="button"
                aria-expanded={patternInfoOpen}
                onClick={() => setPatternInfoOpen((v) => !v)}
                className="flex h-7 w-full items-center justify-between gap-2 px-3 text-left transition hover:bg-slate-100/70"
              >
                <span className="flex items-center gap-1.5">
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      patternInfoOpen ? '' : '-rotate-90'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Pattern Info
                  </span>
                </span>
                {!patternInfoOpen && (
                  <span className="truncate font-mono text-[10.5px] text-slate-400 tabular-nums">
                    {preset.pattern.nodes.length} nodes · {preset.pattern.edges.length} edges
                    {result && autSize > 1 ? ` · ${autSize} symmetries` : ''}
                  </span>
                )}
              </button>

              {patternInfoOpen && (
                <dl className="space-y-1 border-t border-slate-100 px-3 py-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Size</dt>
                    <dd className="font-mono text-slate-700 tabular-nums">
                      {preset.pattern.nodes.length} nodes · {preset.pattern.edges.length} edges
                    </dd>
                  </div>

                  {result && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Symmetry</dt>
                      <dd>
                        <span
                          id="pattern-aut-badge"
                          title={
                            autSize > 1
                              ? `This pattern has ${autSize} symmetries (automorphism group |Aut| = ${autSize}). Swapping equivalent nodes leaves the pattern unchanged, so duplicate permutations are hidden automatically.`
                              : 'This pattern has no internal symmetries (automorphism group |Aut| = 1).'
                          }
                          className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ${
                            autSize > 1
                              ? 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/80'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {autSize > 1 ? `${autSize} symmetries` : 'No symmetries'}
                        </span>
                      </dd>
                    </div>
                  )}

                  {result && autSize > 1 && autOrbits.length > 0 && (
                    <div
                      id="pattern-aut-orbits"
                      title="Nodes in the same group are structurally interchangeable without changing the pattern"
                      className="flex items-center justify-between gap-2"
                    >
                      <dt className="text-slate-400 whitespace-nowrap">Equivalent</dt>
                      <dd className="flex flex-wrap items-center justify-end gap-1">
                        {autOrbits.map((orbit, idx) => {
                          const color = roleColor(orbit[0])
                          const tint = roleTint(orbit[0])
                          const isHot = hoveredEquivGroup === idx
                          return (
                            <span
                              key={orbit.join('-')}
                              onMouseEnter={() => setHoveredEquivGroup(idx)}
                              onMouseLeave={() => setHoveredEquivGroup(null)}
                              style={{
                                backgroundColor: isHot ? color : tint,
                                color: isHot ? '#FFFFFF' : '#0F172A',
                                borderColor: color,
                              }}
                              className="inline-flex cursor-default items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-medium transition"
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: isHot ? '#FFFFFF' : color }}
                              />
                              {orbit.map((id) => preset.pattern.nodes[id]?.name ?? `P${id}`).join(' ↔ ')}
                            </span>
                          )
                        })}
                      </dd>
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-1">
                    <dt className="pt-0.5 text-slate-400 whitespace-nowrap">Node labels</dt>
                    <dd className="flex flex-wrap items-center justify-end gap-1">
                      {patternStats.nodeLabels.length > 1 ||
                      Object.keys(preset.pattern.nodeLabelNames ?? {}).length > 1 ? (
                        patternStats.nodeLabels.map((item) => (
                          <span
                            key={item.label}
                            className="inline-flex items-center gap-1 rounded bg-slate-100/90 px-1.5 py-0.5 text-[10.5px] text-slate-700"
                          >
                            <ShapeIcon
                              shape={shapeForNodeLabel(item.label)}
                              className="h-2.5 w-2.5 text-slate-600"
                            />
                            <span>{item.name}</span>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {item.count}
                            </span>
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400">Unlabeled</span>
                      )}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <dt className="pt-0.5 text-slate-400 whitespace-nowrap">Edge labels</dt>
                    <dd className="flex flex-wrap items-center justify-end gap-1">
                      {patternStats.edgeLabels.length > 1 ||
                      Object.keys(preset.pattern.edgeLabelNames ?? {}).length > 1 ? (
                        patternStats.edgeLabels.map((item) => (
                          <span
                            key={item.label}
                            className="inline-flex items-center gap-1 rounded bg-slate-100/90 px-1.5 py-0.5 text-[10.5px] text-slate-700"
                          >
                            <span>{item.name}</span>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {item.count}
                            </span>
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400">Unlabeled</span>
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            </section>

            {/* 2. Collapsible Target Info Section */}
            <section
              id="target-info-panel"
              aria-label="Target information"
              className="border-t border-slate-200/80 bg-slate-50/60"
            >
              <button
                id="btn-toggle-target-info"
                type="button"
                aria-expanded={targetInfoOpen}
                onClick={() => setTargetInfoOpen((v) => !v)}
                className="flex h-7 w-full items-center justify-between gap-2 px-3 text-left transition hover:bg-slate-100/70"
              >
                <span className="flex items-center gap-1.5">
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                      targetInfoOpen ? '' : '-rotate-90'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Target Info
                  </span>
                </span>
                {!targetInfoOpen && (
                  <span className="truncate font-mono text-[10.5px] text-slate-400 tabular-nums">
                    {targetStats.numNodes} nodes · {targetStats.numEdges} edges ·{' '}
                    {targetStats.isUndirected ? 'Undirected' : 'Directed'}
                  </span>
                )}
              </button>

              {targetInfoOpen && (
                <div className="border-t border-slate-100 px-3 py-1.5">
                  <p className="text-[11px] leading-snug text-slate-600">{preset.description}</p>

                  <dl className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Size</dt>
                      <dd className="font-mono text-slate-700 tabular-nums">
                        {targetStats.numNodes} nodes · {targetStats.numEdges} edges
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Type</dt>
                      <dd className="flex items-center gap-1.5 text-slate-700">
                        <span className="font-medium">
                          {targetStats.isUndirected ? 'Undirected' : 'Directed'}
                        </span>
                        {targetStats.selfLoops > 0 && (
                          <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                            · {targetStats.selfLoops}{' '}
                            {targetStats.selfLoops === 1 ? 'self-loop' : 'self-loops'}
                          </span>
                        )}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Density</dt>
                      <dd
                        title="Fraction of all possible simple edges present in the target graph"
                        className="font-mono text-slate-700 tabular-nums"
                      >
                        {(targetStats.density * 100).toFixed(1)}%
                      </dd>
                    </div>

                    {targetStats.isUndirected ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Average degree</dt>
                          <dd
                            title={`Average node degree ${targetStats.avgDegree.toFixed(2)}`}
                            className="font-mono text-slate-700 tabular-nums"
                          >
                            {targetStats.avgDegree.toFixed(1)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Degree range</dt>
                          <dd className="font-mono text-slate-700 tabular-nums">
                            {targetStats.minDegree}–{targetStats.maxDegree}
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Average in/out degree</dt>
                          <dd
                            title={`Average in-degree and average out-degree are always equal (|E| / |V| = ${targetStats.avgDegree.toFixed(2)})`}
                            className="font-mono text-slate-700 tabular-nums"
                          >
                            {targetStats.avgDegree.toFixed(1)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">In-degree range</dt>
                          <dd className="font-mono text-slate-700 tabular-nums">
                            {targetStats.minInDegree}–{targetStats.maxInDegree}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Out-degree range</dt>
                          <dd className="font-mono text-slate-700 tabular-nums">
                            {targetStats.minOutDegree}–{targetStats.maxOutDegree}
                          </dd>
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Components</dt>
                      <dd
                        title={
                          targetStats.isUndirected
                            ? 'Number of connected components'
                            : 'Number of weakly connected components'
                        }
                        className="font-mono text-slate-700 tabular-nums"
                      >
                        {targetStats.components === 1
                          ? '1 (connected)'
                          : `${targetStats.components} components`}
                      </dd>
                    </div>

                    <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-1">
                      <dt className="pt-0.5 text-slate-400 whitespace-nowrap">Node labels</dt>
                      <dd className="flex flex-wrap items-center justify-end gap-1">
                        {targetStats.nodeLabels.length > 1 ? (
                          targetStats.nodeLabels.map((item) => (
                            <span
                              key={item.label}
                              className="inline-flex items-center gap-1 rounded bg-slate-100/90 px-1.5 py-0.5 text-[10.5px] text-slate-700"
                            >
                              <ShapeIcon
                                shape={shapeForNodeLabel(item.label)}
                                className="h-2.5 w-2.5 text-slate-600"
                              />
                              <span>{item.name}</span>
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                {item.count}
                              </span>
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">Unlabeled</span>
                        )}
                      </dd>
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <dt className="pt-0.5 text-slate-400 whitespace-nowrap">Edge labels</dt>
                      <dd className="flex flex-wrap items-center justify-end gap-1">
                        {targetStats.edgeLabels.length > 1 ? (
                          targetStats.edgeLabels.map((item) => (
                            <span
                              key={item.label}
                              className="inline-flex items-center gap-1 rounded bg-slate-100/90 px-1.5 py-0.5 text-[10.5px] text-slate-700"
                            >
                              <span>{item.name}</span>
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                {item.count}
                              </span>
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">Unlabeled</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </section>

            {/* 3. Separate Collapsible Search Parameters Section */}
            <section
              id="search-parameters-panel"
              aria-label="Search parameters"
              className="border-t border-slate-200/80 bg-slate-50/50"
            >
              <button
                id="btn-toggle-search-params"
                type="button"
                aria-expanded={searchParamsOpen}
                onClick={() => setSearchParamsOpen((v) => !v)}
                className="flex h-7 w-full items-center justify-between gap-2 px-3 text-left transition hover:bg-slate-100/70"
              >
                <span className="flex items-center gap-1.5">
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                      searchParamsOpen ? '' : '-rotate-90'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Search Parameters
                  </span>
                </span>
                {!searchParamsOpen && (
                  <span className="truncate font-mono text-[10.5px] text-slate-400">
                    {[
                      controls.induced ? 'Exact edges' : 'Extra edges',
                      controls.useNodeLabels ? 'Node labels' : null,
                      controls.useEdgeLabels ? 'Edge labels' : null,
                      controls.allowSelfLoops ? 'Self-loops' : null,
                      controls.undirected ? 'Undirected' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </button>

              {searchParamsOpen && (
                <div
                  id="search-parameters-row"
                  className="flex flex-col gap-1 border-t border-slate-100 px-3 py-1.5"
                >
                  <div
                    role="group"
                    aria-label="Edge matching rule"
                    className="grid h-6.5 w-full grid-cols-2 items-center rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[11px]"
                  >
                    <button
                      id="btn-mode-induced"
                      type="button"
                      title="Exact (induced subgraph): matched target nodes cannot have extra edges between them that are absent in the pattern"
                      onClick={() => setControls((c) => ({ ...c, induced: true }))}
                      className={`h-full rounded px-2 font-medium transition whitespace-nowrap ${
                        controls.induced
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Exact Edges
                    </button>
                    <button
                      id="btn-mode-mono"
                      type="button"
                      title="Allow extra edges (monomorphism): matched target nodes may have additional edges beyond the pattern"
                      onClick={() => setControls((c) => ({ ...c, induced: false }))}
                      className={`h-full rounded px-2 font-medium transition whitespace-nowrap ${
                        !controls.induced
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Allow Extra Edges
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      id="btn-toggle-node-labels"
                      type="button"
                      title="Require node labels to match between pattern and target"
                      onClick={() => setControls((c) => ({ ...c, useNodeLabels: !c.useNodeLabels }))}
                      className={`inline-flex h-6.5 items-center justify-center rounded-md border px-2 text-[11px] font-medium transition whitespace-nowrap ${
                        controls.useNodeLabels
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Node Labels
                    </button>

                    <button
                      id="btn-toggle-edge-labels"
                      type="button"
                      title="Require edge labels to match between pattern and target"
                      onClick={() => setControls((c) => ({ ...c, useEdgeLabels: !c.useEdgeLabels }))}
                      className={`inline-flex h-6.5 items-center justify-center rounded-md border px-2 text-[11px] font-medium transition whitespace-nowrap ${
                        controls.useEdgeLabels
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Edge Labels
                    </button>

                    <button
                      id="btn-toggle-self-loops"
                      type="button"
                      title="Include edges that connect a node to itself"
                      onClick={() =>
                        setControls((c) => ({ ...c, allowSelfLoops: !c.allowSelfLoops }))
                      }
                      className={`inline-flex h-6.5 items-center justify-center rounded-md border px-2 text-[11px] font-medium transition whitespace-nowrap ${
                        controls.allowSelfLoops
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Self-Loops
                    </button>

                    <button
                      id="btn-toggle-undirected"
                      type="button"
                      title="Ignore arrow directions when matching edges"
                      onClick={() => setControls((c) => ({ ...c, undirected: !c.undirected }))}
                      className={`inline-flex h-6.5 items-center justify-center rounded-md border px-2 text-[11px] font-medium transition whitespace-nowrap ${
                        controls.undirected
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Undirected
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 4. Match Navigator at Bottom */}
            <section
              id="match-navigator-dock"
              aria-label="Match navigator"
              className="border-t border-slate-200/80 bg-white"
            >
              {/* Header with Timing & Steps */}
              <div className="flex h-7 items-center justify-between gap-2 border-b border-slate-100 px-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Matches
                </h3>
                {solving ? (
                  <span className="font-mono text-[10.5px] text-slate-400">Searching…</span>
                ) : result ? (
                  <span
                    id="search-stats-summary"
                    title={`VF3 node matching order: [${result.patternOrder.join(', ')}]`}
                    className="font-mono text-[10.5px] text-slate-500 tabular-nums whitespace-nowrap"
                  >
                    {result.elapsedMs < 1
                      ? `${(result.elapsedMs * 1000).toFixed(0)} µs`
                      : `${result.elapsedMs.toFixed(2)} ms`}
                    {' · '}
                    {result.statesVisited.toLocaleString()} steps
                  </span>
                ) : null}
              </div>

              {/* Match Counts Summary Row */}
              {result && !solving && (
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-1 text-[11px]">
                  <span className="text-slate-400">Found</span>
                  <div className="flex items-center gap-1.5 font-mono tabular-nums whitespace-nowrap">
                    <span id="search-matches-count" className="font-medium text-slate-800">
                      {result.count === 0
                        ? '0 matches'
                        : `${result.count.toLocaleString()}${result.truncated ? '+' : ''} unique`}
                    </span>
                    {autSize > 1 && result.count > 0 && (
                      <span
                        id="search-symmetries-count"
                        title={`${(result.count * autSize).toLocaleString()} total mappings before deduplicating ${autSize}× pattern symmetries`}
                        className="text-slate-400"
                      >
                        ({(result.count * autSize).toLocaleString()} with symmetries)
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Match Navigator Stepper + Integrated Mapping */}
              {solutions.length > 0 ? (
                <>
                  <div className="flex w-full items-center justify-between gap-1.5 px-3 py-1">
                    <div className="flex items-center gap-1">
                      <button
                        id="btn-match-prev"
                        type="button"
                        onClick={() => stepMatch(-1)}
                        aria-label="Previous match"
                        className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>

                      <span className="min-w-[110px] text-center font-mono text-xs font-medium text-slate-800 tabular-nums">
                        {showAllMatches
                          ? `All (${allMatchesUnion.nodes.size} nodes)`
                          : `Match ${safeMatchIndex + 1} / ${solutions.length}${result?.truncated ? '+' : ''}`}
                      </span>

                      <button
                        id="btn-match-next"
                        type="button"
                        onClick={() => stepMatch(1)}
                        aria-label="Next match"
                        className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <button
                      id="btn-toggle-signal"
                      type="button"
                      onClick={() => setShowAllMatches((v) => !v)}
                      title="Highlight every target node and edge that appears in at least one match"
                      className={`inline-flex h-6.5 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition whitespace-nowrap ${
                        showAllMatches
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      All Matches
                    </button>
                  </div>

                  {/* Integrated Mapping Row */}
                  <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-slate-100 px-3 pt-1.5 pb-2.5 pr-5">
                    {activeSolution && !showAllMatches ? (
                      equivClasses.map((group) => {
                        const repId = group[0]
                        const color = roleColor(repId)
                        const tint = roleTint(repId)
                        const isHot = group.some((pId) => linkedPatternSet.has(pId))
                        const pNames = group.map(
                          (pId) => preset.pattern.nodes[pId]?.name ?? `P${pId}`,
                        )
                        const tIds = group
                          .map((pId) => activeSolution[pId])
                          .filter((id): id is number => id !== undefined)
                        const tNames = tIds.map((tId) => preset.target.nodes[tId]?.name ?? `T${tId}`)
                        return (
                          <button
                            key={group.join('-')}
                            type="button"
                            onMouseEnter={() => setHoveredPatternNode(repId)}
                            onMouseLeave={() => setHoveredPatternNode(null)}
                            onClick={() => targetPaneRef.current?.focusNodes(tIds)}
                            style={{
                              backgroundColor: isHot ? color : tint,
                              color: isHot ? '#FFFFFF' : '#0F172A',
                              borderColor: color,
                            }}
                            className="inline-flex h-6 items-center gap-1 rounded border px-2 font-mono text-[11px] font-medium transition whitespace-nowrap"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: isHot ? '#FFFFFF' : color }}
                            />
                            <span>{pNames.join(', ')}</span>
                            <span className="opacity-60">→</span>
                            <span>{tNames.join(', ')}</span>
                          </button>
                        )
                      })
                    ) : allMatchesHoverTargets ? (
                      <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-700">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: roleColor(allMatchesHoverTargets.patternId) }}
                        />
                        <span className="font-semibold">{allMatchesHoverTargets.patternName}</span>
                        <span className="text-slate-400">matches</span>
                        <span>
                          {allMatchesHoverTargets.targetNames.length > 0
                            ? allMatchesHoverTargets.targetNames.join(', ')
                            : 'no target nodes'}
                        </span>
                        <span className="text-slate-400">
                          ({allMatchesHoverTargets.targetNames.length})
                        </span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        Hover a pattern node to see all its target matches
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex w-full items-center justify-center px-3 pt-2 pb-3 text-xs font-medium text-slate-500">
                  <span>{solving ? 'Searching…' : 'No matches found under current rules'}</span>
                </div>
              )}
            </section>
          </div>

          {/* Right-edge resize strip */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector width"
            onPointerDown={startInsetResize('x')}
            className="absolute top-0 right-0 bottom-3 w-1.5 cursor-ew-resize transition hover:bg-blue-400/30"
          />
          {/* Bottom-edge resize strip */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize pattern viewer height"
            onPointerDown={startInsetResize('y')}
            className="absolute right-3 bottom-0 left-0 h-1.5 cursor-ns-resize transition hover:bg-blue-400/30"
          />
          {/* Bottom-right corner resize grip */}
          <div
            id="pattern-inset-resize-handle"
            title="Drag to resize inspector width and pattern viewer height"
            onPointerDown={startInsetResize('both')}
            className="absolute right-0 bottom-0 flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1 text-slate-400 transition hover:text-slate-700"
          >
            <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
              <path
                d="M9 1L1 9M9 4.5L4.5 9M9 8L8 9"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="absolute right-3 bottom-3 z-30 max-w-sm rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 shadow-xs"
          >
            Solver error: {error}
          </div>
        )}
      </main>
    </div>
  )
}
