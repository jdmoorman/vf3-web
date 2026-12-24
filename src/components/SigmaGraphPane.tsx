import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import Sigma from 'sigma'
import {
  extremityArrow,
  pathCurved,
  pathLine,
  pathLoop,
  sdfCircle,
  sdfDiamond,
  sdfSquare,
  sdfTriangle,
} from 'sigma/rendering'
import type { AppGraph, GraphEdgeAttrs, GraphNodeAttrs } from '../lib/layout'
import { edgeBaseColor } from '../lib/palette'

export type VisualRole = 'normal' | 'matched' | 'signal' | 'dimmed'

export interface NodeVisualOverlay {
  role: VisualRole
  accentColor?: string
  linkedHover?: boolean
}

export interface EdgeVisualOverlay {
  role: VisualRole
  accentColor?: string
}

export interface SigmaPaneHandle {
  focusNodes: (nodeIds: number[]) => void
}

interface CustomNodeState {
  role: VisualRole
  accentColor: string
  linkedHover: boolean
}

interface CustomEdgeState {
  role: VisualRole
  accentColor: string
}

interface CustomGraphState {
  undirected: boolean
  useNodeLabels: boolean
  useEdgeLabels: boolean
}

interface SigmaGraphPaneProps {
  graph: AppGraph
  kind: 'pattern' | 'target'
  undirected: boolean
  useNodeLabels: boolean
  useEdgeLabels: boolean
  nodeOverlays: Map<number, NodeVisualOverlay>
  edgeOverlays: Map<string, EdgeVisualOverlay>
  onHoverNode?: (nodeId: number | null) => void
  onClickNode?: (nodeId: number) => void
}

export const SigmaGraphPane = forwardRef<SigmaPaneHandle, SigmaGraphPaneProps>(
  function SigmaGraphPane(
    {
      graph,
      kind,
      undirected,
      useNodeLabels,
      useEdgeLabels,
      nodeOverlays,
      edgeOverlays,
      onHoverNode,
      onClickNode,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const gridPatternId = useId()
    const gridPatternRef = useRef<SVGPatternElement | null>(null)
    const gridCircleRef = useRef<SVGCircleElement | null>(null)
    const prevUseNodeLabelsRef = useRef(useNodeLabels)
    const sigmaRef = useRef<Sigma<
      GraphNodeAttrs,
      GraphEdgeAttrs,
      Record<string, unknown>,
      CustomNodeState,
      CustomEdgeState,
      CustomGraphState
    > | null>(null)
    const [webglError, setWebglError] = useState<string | null>(null)

    const onHoverRef = useRef(onHoverNode)
    const onClickRef = useRef(onClickNode)
    useEffect(() => {
      onHoverRef.current = onHoverNode
      onClickRef.current = onClickNode
    }, [onHoverNode, onClickNode])

    useImperativeHandle(
      ref,
      () => ({
        focusNodes(nodeIds: number[]) {
          const sigma = sigmaRef.current
          if (!sigma || nodeIds.length === 0) return
          let minX = Infinity
          let maxX = -Infinity
          let minY = Infinity
          let maxY = -Infinity
          let valid = 0

          for (const id of nodeIds) {
            const key = String(id)
            if (!graph.hasNode(key)) continue
            const x = graph.getNodeAttribute(key, 'x')
            const y = graph.getNodeAttribute(key, 'y')
            const framed = sigma.graphToFramedGraph({ x, y })
            minX = Math.min(minX, framed.x)
            maxX = Math.max(maxX, framed.x)
            minY = Math.min(minY, framed.y)
            maxY = Math.max(maxY, framed.y)
            valid++
          }
          if (valid === 0) return

          const cx = (minX + maxX) / 2
          const cy = (minY + maxY) / 2
          const span = Math.max(maxX - minX, maxY - minY, 0.22)
          const ratio = Math.min(1.05, Math.max(0.28, span * 1.85))
          sigma.getCamera().animate({ x: cx, y: cy, ratio }, { duration: 300 })
        },
      }),
      [graph],
    )

    // Initialize / dispose Sigma instance whenever the Graphology instance changes
    useEffect(() => {
      const container = containerRef.current
      if (!container) return

      setWebglError(null)
      let instance: Sigma<
        GraphNodeAttrs,
        GraphEdgeAttrs,
        Record<string, unknown>,
        CustomNodeState,
        CustomEdgeState,
        CustomGraphState
      > | null = null

      try {
        instance = new Sigma<
          GraphNodeAttrs,
          GraphEdgeAttrs,
          Record<string, unknown>,
          CustomNodeState,
          CustomEdgeState,
          CustomGraphState
        >(graph, container, {
          primitives: {
            nodes: {
              shapes: [sdfCircle(), sdfSquare(), sdfDiamond(), sdfTriangle()],
              label: {
                font: {
                  family: 'Inter, system-ui, sans-serif',
                  weight: '600',
                },
              },
            },
            edges: {
              paths: [pathLine(), pathCurved({ segments: 20 }), pathLoop({ segments: 24 })],
              extremities: [extremityArrow({ lengthRatio: 4.2, widthRatio: 3.3, margin: 1.5 })],
              defaultHead: 'none',
              label: {
                keepUpright: true,
                textBorder: { width: 2.5, color: '#FFFFFF' },
              },
            },
          },
          customNodeState: {
            role: 'normal',
            accentColor: '',
            linkedHover: false,
          },
          customEdgeState: {
            role: 'normal',
            accentColor: '',
          },
          customGraphState: {
            undirected,
            useNodeLabels,
            useEdgeLabels,
          },
          settings: {
            autoRescale: 'once',
            itemSizesReference: 'screen',
            stagePadding: kind === 'pattern' ? 44 : 56,
            enableNodeDrag: true,
            enableEdgeEvents: false,
            enableCameraRotation: false,
            renderLabels: true,
            renderEdgeLabels: true,
            edgeLabelAnchors: 'allNodes',
            labelRenderedSizeThreshold: 0,
            labelDensity: kind === 'pattern' ? 2 : 0.9,
            zoomingRatio: 1.15,
            zoomDuration: 180,
            minCameraRatio: 0.14,
            maxCameraRatio: 4,
            allowInvalidContainer: true,
          },
          styles: {
            nodes: {
              x: { attribute: 'x' },
              y: { attribute: 'y' },
              shape: (attrs, _state, graphState) => (graphState.useNodeLabels ? attrs.shape : 'circle'),
              size: (attrs, state) => {
                const isHot = state.isHovered || state.linkedHover
                if (kind === 'pattern') {
                  return isHot ? 18 : 14
                }
                if (state.role === 'matched') return isHot ? 16 : 13
                if (state.role === 'signal') return isHot ? 14 : 11
                if (state.role === 'dimmed') return isHot ? 10 : 7.5
                return isHot ? 13 : attrs.size
              },
              color: (attrs, state) => {
                if (state.role === 'dimmed') return '#94A3B8'
                if (state.accentColor) return state.accentColor
                return attrs.baseColor
              },
              opacity: (_attrs, state) => {
                if (state.isHovered || state.linkedHover) return 1
                if (state.role === 'dimmed') return 0.45
                return 1
              },
              depth: (_attrs, state) =>
                state.isHovered || state.linkedHover || state.role === 'matched'
                  ? 'topNodes'
                  : 'nodes',
              zIndex: (_attrs, state) =>
                state.isHovered || state.linkedHover ? 10 : state.role === 'matched' ? 5 : 0,
              label: (attrs, _state, graphState) =>
                graphState.useNodeLabels ? attrs.displayLabel : attrs.baseName,
              labelSize: (_attrs, state) =>
                kind === 'pattern' ? 11.5 : state.role === 'matched' || state.linkedHover ? 12.5 : 11,
              labelColor: (_attrs, state) => {
                if (state.isHovered || state.linkedHover) return '#0F172A'
                if (state.role === 'matched') return '#0F172A'
                if (state.role === 'dimmed') return '#94A3B8'
                return '#334155'
              },
              labelVisibility: (_attrs, state) => {
                if (kind === 'pattern') return 'visible'
                if (state.isHovered || state.linkedHover || state.role === 'matched') return 'visible'
                if (state.role === 'dimmed') return 'hidden'
                return 'auto'
              },
              labelPosition: kind === 'pattern' ? 'below' : 'right',
              backdropVisibility: (_attrs, state) =>
                state.isHovered || state.linkedHover ? 'visible' : 'hidden',
              backdropColor: '#FFFFFF',
              backdropBorderColor: (_attrs, state) =>
                state.accentColor || '#0F172A',
              backdropBorderWidth: 2,
              backdropPadding: 4,
              backdropShadowColor: 'rgba(15, 23, 42, 0.16)',
              backdropShadowBlur: 8,
              cursor: 'pointer',
            },
            edges: {
              path: 'line',
              parallelPath: 'curved',
              parallelSpread: 0.34,
              selfLoopPath: 'loop',
              head: (_attrs, _state, graphState) => (graphState.undirected ? 'none' : 'arrow'),
              tail: 'none',
              size: (attrs, state) => {
                if (kind === 'pattern') return 2.4
                if (state.role === 'matched') return 3.1
                if (state.role === 'signal') return 2.2
                if (state.role === 'dimmed') return 1.25
                return attrs.size
              },
              color: (attrs, state, graphState) => {
                if (state.role === 'matched') {
                  return state.accentColor || '#0F172A'
                }
                if (state.role === 'signal') {
                  return state.accentColor || '#3B82F6'
                }
                if (state.role === 'dimmed') return '#CBD5E1'
                return edgeBaseColor(attrs.edgeLabel, graphState.useEdgeLabels)
              },
              opacity: (_attrs, state) => {
                if (state.role === 'matched') return 0.96
                if (state.role === 'signal') return 0.82
                if (state.role === 'dimmed') return 0.62
                return 0.78
              },
              depth: (_attrs, state) =>
                state.role === 'matched' || state.role === 'signal' ? 'topEdges' : 'edges',
              label: (attrs, _state, graphState) =>
                graphState.useEdgeLabels ? attrs.edgeLabelText : '',
              labelSize: kind === 'pattern' ? 11.5 : 10.5,
              labelColor: (_attrs, state) =>
                state.role === 'matched' ? '#0F172A' : '#64748B',
              labelVisibility: (_attrs, state, graphState) => {
                if (!graphState.useEdgeLabels) return 'hidden'
                if (kind === 'pattern') return 'visible'
                if (state.role === 'matched') return 'visible'
                if (state.role === 'dimmed') return 'hidden'
                return 'auto'
              },
              labelBackgroundColor: 'rgba(255, 255, 255, 0.88)',
              labelBackgroundPadding: 2,
            },
          },
        })
      } catch (err) {
        setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL 2 renderer.')
        return
      }

      sigmaRef.current = instance

      const BASE_GRID_PX = 22
      let worldPitch: number | null = null
      let lastBgKey = ''

      const syncBackground = () => {
        const patternEl = gridPatternRef.current
        const circleEl = gridCircleRef.current
        if (!instance || !patternEl || !circleEl) return

        const origin = instance.framedGraphToViewport({ x: 0.5, y: 0.5 })
        if (worldPitch === null) {
          const ref = instance.framedGraphToViewport({ x: 1.5, y: 0.5 })
          const pxPerUnit = Math.hypot(ref.x - origin.x, ref.y - origin.y)
          if (!Number.isFinite(pxPerUnit) || pxPerUnit <= 0) return
          worldPitch = BASE_GRID_PX / pxPerUnit
        }

        const unitX = instance.framedGraphToViewport({ x: 0.5 + worldPitch, y: 0.5 })
        const stepPx = Math.hypot(unitX.x - origin.x, unitX.y - origin.y)
        if (!Number.isFinite(stepPx) || stepPx < 2) return

        const bgX = (((origin.x - stepPx / 2) % stepPx) + stepPx) % stepPx
        const bgY = (((origin.y - stepPx / 2) % stepPx) + stepPx) % stepPx
        const dotRadius = Math.min(2.2, Math.max(0.7, stepPx / BASE_GRID_PX))
        const key = `${stepPx.toFixed(2)}|${bgX.toFixed(2)}|${bgY.toFixed(2)}|${dotRadius.toFixed(2)}`
        if (key === lastBgKey) return
        lastBgKey = key

        const stepStr = stepPx.toFixed(2)
        const halfStr = (stepPx / 2).toFixed(2)
        patternEl.setAttribute('width', stepStr)
        patternEl.setAttribute('height', stepStr)
        patternEl.setAttribute('x', bgX.toFixed(2))
        patternEl.setAttribute('y', bgY.toFixed(2))
        circleEl.setAttribute('cx', halfStr)
        circleEl.setAttribute('cy', halfStr)
        circleEl.setAttribute('r', dotRadius.toFixed(2))
      }

      instance.on('afterRender', syncBackground)
      syncBackground()

      // Smooth continuous wheel/trackpad zoom (replaces Sigma's throttled step-animate wheel)
      let zoomRafId: number | null = null
      let targetRatio: number | null = null
      let zoomAnchor = { x: 0, y: 0 }
      let lastZoomTime = 0

      const cancelSmoothZoom = () => {
        if (zoomRafId !== null) {
          cancelAnimationFrame(zoomRafId)
          zoomRafId = null
        }
        targetRatio = null
      }

      const stepSmoothZoom = (now: number) => {
        zoomRafId = null
        if (!instance || targetRatio === null) return

        const camera = instance.getCamera()
        const currentRatio = camera.getState().ratio
        const dt = Math.min(0.05, Math.max(0.001, (now - lastZoomTime) / 1000))
        lastZoomTime = now

        const alpha = 1 - Math.exp(-dt * 28)
        let nextRatio = currentRatio * Math.pow(targetRatio / currentRatio, alpha)
        const done = Math.abs(nextRatio - targetRatio) / targetRatio < 0.0008
        if (done) {
          nextRatio = targetRatio
          targetRatio = null
        }

        camera.setState(instance.getViewportZoomedState(zoomAnchor, nextRatio))

        if (!done) {
          zoomRafId = requestAnimationFrame(stepSmoothZoom)
        }
      }

      const mouseCaptor = instance.getMouseCaptor()
      mouseCaptor.on('wheel', (e) => {
        if (!instance) return
        const orig = e.original as WheelEvent
        let dy = orig.deltaY
        if (!dy) return

        e.preventSigmaDefault()
        orig.preventDefault()
        orig.stopPropagation()

        if (orig.deltaMode === 1) dy *= 16
        else if (orig.deltaMode === 2) dy *= 400
        dy = Math.max(-160, Math.min(160, dy))

        const camera = instance.getCamera()
        const sensitivity = orig.ctrlKey ? 0.006 : 0.0016
        const factor = Math.exp(dy * sensitivity)
        const baseRatio = targetRatio ?? camera.getState().ratio
        const nextTarget = camera.getBoundedRatio(baseRatio * factor)
        if (nextTarget === baseRatio && targetRatio === null) return

        zoomAnchor = { x: e.x, y: e.y }
        targetRatio = nextTarget
        if (zoomRafId === null) {
          lastZoomTime = performance.now()
          zoomRafId = requestAnimationFrame(stepSmoothZoom)
        }
      })

      mouseCaptor.on('mousedown', cancelSmoothZoom)

      instance.on('enterNode', ({ node }) => {
        onHoverRef.current?.(Number(node))
      })
      instance.on('leaveNode', () => {
        onHoverRef.current?.(null)
      })
      instance.on('clickNode', ({ node }) => {
        onClickRef.current?.(Number(node))
      })

      let rafResizeId: number | null = null
      const resizeObserver =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              if (rafResizeId !== null) cancelAnimationFrame(rafResizeId)
              rafResizeId = requestAnimationFrame(() => {
                rafResizeId = null
                if (!instance) return
                instance.resize()
                instance.refresh()
              })
            })
          : null
      resizeObserver?.observe(container)

      return () => {
        cancelSmoothZoom()
        if (rafResizeId !== null) cancelAnimationFrame(rafResizeId)
        resizeObserver?.disconnect()
        instance?.kill()
        sigmaRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [graph, kind])

    // Sync visual overlays without recreating Sigma (re-index only when node shapes change)
    useEffect(() => {
      const sigma = sigmaRef.current
      if (!sigma) return

      const nodeLabelsChanged = prevUseNodeLabelsRef.current !== useNodeLabels
      prevUseNodeLabelsRef.current = useNodeLabels

      sigma.setGraphState({ undirected, useNodeLabels, useEdgeLabels })

      graph.forEachNode((key) => {
        const id = Number(key)
        const ov = nodeOverlays.get(id)
        sigma.setNodeState(key, {
          role: ov?.role ?? 'normal',
          accentColor: ov?.accentColor ?? '',
          linkedHover: ov?.linkedHover ?? false,
        })
      })

      graph.forEachEdge((key) => {
        const ov = edgeOverlays.get(key)
        sigma.setEdgeState(key, {
          role: ov?.role ?? 'normal',
          accentColor: ov?.accentColor ?? '',
        })
      })

      sigma.scheduleRefresh({ skipIndexation: !nodeLabelsChanged })
    }, [graph, nodeOverlays, edgeOverlays, undirected, useNodeLabels, useEdgeLabels])

    if (webglError) {
      return (
        <div className="flex h-full w-full items-center justify-center p-6 text-center text-sm text-slate-500">
          <div className="max-w-xs space-y-2 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
            <p className="font-medium text-slate-800">WebGL 2 Renderer Unavailable</p>
            <p className="text-xs text-slate-500">{webglError}</p>
          </div>
        </div>
      )
    }

    return (
      <div className="graph-surface relative h-full w-full overflow-hidden">
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
          <defs>
            <pattern
              ref={gridPatternRef}
              id={gridPatternId}
              width="22"
              height="22"
              patternUnits="userSpaceOnUse"
            >
              <circle ref={gridCircleRef} cx="11" cy="11" r="1" fill="rgba(148, 163, 184, 0.34)" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${gridPatternId})`} />
        </svg>
        <div ref={containerRef} className="relative h-full w-full" />
      </div>
    )
  },
)
