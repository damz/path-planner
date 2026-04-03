import * as Y from "yjs"
import { Maximize02, Play, XClose } from "@untitledui/icons"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createSimState, effectiveParams, simulationAdvance, simulateTrajectory } from "../simulation"
import type { SimState } from "../simulation"
import { robotCornersInField } from "../transforms"
import type {
  ControllerParams,
  FieldConfig,
  Point,
  Pose,
  RobotConfig,
  SegmentOverrides,
} from "../types"
import type { WaypointRef } from "../yjs/yjsDoc"
import type { RemoteCursor } from "../yjs/useYjs"

const PAD = 15 // viewBox padding in field-cm
const ROTATION_SNAP = (2 * Math.PI) / 8 // 45° snap increments

/**
 * Field (x,y) → SVG viewBox coordinates.
 * Field: X right, Y up.  SVG: X right, Y down.
 */
function toSvg(fx: number, fy: number, fh: number) {
  return { x: fx + PAD, y: (fh - fy) + PAD }
}

/** SVG viewBox → field (x,y). */
function fromSvg(sx: number, sy: number, fh: number) {
  return { x: sx - PAD, y: fh - (sy - PAD) }
}

/**
 * Field heading → SVG angle (radians).
 * Y-flip negates rotation direction.
 */
function fieldThetaToSvg(theta: number): number {
  return -theta
}

/** SVG angle → field heading. */
function svgThetaToField(svgAngle: number): number {
  return -svgAngle
}

/** Mouse event → SVG viewBox coordinates. */
function getSvgPoint(svg: SVGSVGElement, e: React.MouseEvent) {
  const pt = svg.createSVGPoint()
  pt.x = e.clientX
  pt.y = e.clientY
  const ctm = svg.getScreenCTM()?.inverse()
  if (!ctm) return { x: 0, y: 0 }
  const sp = pt.matrixTransform(ctm)
  return { x: sp.x, y: sp.y }
}

/** Collect all SVGGeometryElement descendants with class "obstacle". */
function collectObstacles(root: Element): SVGGeometryElement[] {
  const result: SVGGeometryElement[] = []
  for (const el of root.querySelectorAll(".obstacle")) {
    if ("isPointInFill" in el) {
      result.push(el as SVGGeometryElement)
    } else {
      for (const child of el.querySelectorAll("*")) {
        if ("isPointInFill" in child) {
          result.push(child as SVGGeometryElement)
        }
      }
    }
  }
  return result
}

/** Find the .field boundary element (SVGGeometryElement). */
function findFieldBoundary(root: Element): SVGGeometryElement | null {
  const el = root.querySelector(".field")
  if (el && "isPointInFill" in el) return el as SVGGeometryElement
  return null
}

/** Parse an SVG string, returning viewBox dimensions and inner content. */
function parseSvg(svgStr: string): { viewBox: string; w: number; h: number; inner: string } | null {
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(svgStr, "image/svg+xml")
    const root = doc.documentElement
    if (root.querySelector("parsererror")) return null
    const viewBox = root.getAttribute("viewBox") ?? "0 0 100 100"
    const parts = viewBox.split(/[\s,]+/).map(Number)
    const w = parts.length >= 4 ? parts[2] : 100
    const h = parts.length >= 4 ? parts[3] : 100
    return { viewBox, w, h, inner: root.innerHTML }
  } catch {
    return null
  }
}

/**
 * Renders an animated robot that runs the control law live via
 * requestAnimationFrame and updates SVG elements directly (no React re-renders).
 */
function AnimatedRobot({
  playing,
  waypoints,
  controller,
  reverse,
  robot,
  fh,
  strokeRobot,
  strokeWheel,
  stroke,
  handleLen,
  arrowSz,
  onFinished,
}: {
  playing: boolean
  waypoints: Pose[]
  controller: ControllerParams
  reverse: boolean
  robot: RobotConfig
  fh: number
  strokeRobot: number
  strokeWheel: number
  stroke: number
  handleLen: number
  arrowSz: number
  onFinished: () => void
}) {
  const bodyRef = useRef<SVGPolygonElement>(null)
  const wheel1Ref = useRef<SVGLineElement>(null)
  const wheel2Ref = useRef<SVGLineElement>(null)
  const headingLineRef = useRef<SVGLineElement>(null)
  const arrowRef = useRef<SVGPolygonElement>(null)
  const simState = useRef<SimState>(createSimState(waypoints))

  // Reset sim state when waypoints/controller change
  useEffect(() => {
    simState.current = createSimState(waypoints)
    updateDom(waypoints[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waypoints, controller])

  function updateDom(pose: Pose) {
    const corners = robotCornersInField(robot, pose)
    const pts = corners.map((c) => {
      const s = toSvg(c.x, c.y, fh)
      return `${s.x},${s.y}`
    }).join(" ")
    bodyRef.current?.setAttribute("points", pts)

    const wheelHalf = robot.wheelBase / 2
    const wheelLen = robot.wheelRadius * 2
    const cos = Math.cos(pose.theta)
    const sin = Math.sin(pose.theta);

    [wheel1Ref, wheel2Ref].forEach((ref, idx) => {
      const side = idx === 0 ? -1 : 1
      const wcx = pose.x - side * wheelHalf * sin
      const wcy = pose.y + side * wheelHalf * cos
      const wf = toSvg(wcx + wheelLen / 2 * cos, wcy + wheelLen / 2 * sin, fh)
      const wb = toSvg(wcx - wheelLen / 2 * cos, wcy - wheelLen / 2 * sin, fh)
      ref.current?.setAttribute("x1", String(wf.x))
      ref.current?.setAttribute("y1", String(wf.y))
      ref.current?.setAttribute("x2", String(wb.x))
      ref.current?.setAttribute("y2", String(wb.y))
    })

    const center = toSvg(pose.x, pose.y, fh)
    const sa = fieldThetaToSvg(pose.theta)
    const hx = center.x + Math.cos(sa) * handleLen
    const hy = center.y + Math.sin(sa) * handleLen
    headingLineRef.current?.setAttribute("x1", String(center.x))
    headingLineRef.current?.setAttribute("y1", String(center.y))
    headingLineRef.current?.setAttribute("x2", String(hx))
    headingLineRef.current?.setAttribute("y2", String(hy))

    const a1 = sa + Math.PI * 0.85
    const a2 = sa - Math.PI * 0.85
    arrowRef.current?.setAttribute("points",
      `${hx},${hy} ${hx + Math.cos(a1) * arrowSz},${hy + Math.sin(a1) * arrowSz} ${hx + Math.cos(a2) * arrowSz},${hy + Math.sin(a2) * arrowSz}`)
  }

  // Animation loop
  useEffect(() => {
    if (!playing || waypoints.length < 2) return
    let prevTs: number | null = null
    let rafId: number

    const tick = (timestamp: number) => {
      if (prevTs === null) { prevTs = timestamp; rafId = requestAnimationFrame(tick); return }
      const elapsed = Math.min((timestamp - prevTs) / 1000, 0.05)
      prevTs = timestamp

      const state = simState.current
      simulationAdvance(state, waypoints, controller, elapsed, reverse)

      if (state.finished) {
        onFinished()
        return
      }

      updateDom(state.pose)
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(rafId) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, waypoints, controller, reverse])

  return (
    <g pointerEvents="none">
      <polygon ref={bodyRef}
        fill="rgba(42,157,143,0.3)" stroke="#2a9d8f"
        strokeWidth={strokeRobot * 2}
      />
      <line ref={wheel1Ref} stroke="#264653" strokeWidth={strokeWheel} />
      <line ref={wheel2Ref} stroke="#264653" strokeWidth={strokeWheel} />
      <line ref={headingLineRef} stroke="#2a9d8f" strokeWidth={stroke * 1.5} />
      <polygon ref={arrowRef} fill="#2a9d8f" />
    </g>
  )
}

type DragMode =
  | { kind: "none" }
  | { kind: "move"; ref: Y.Map<number> }
  | { kind: "rotate"; ref: Y.Map<number> }
  | { kind: "new" }

interface FieldCanvasProps {
  field: FieldConfig
  robot: RobotConfig
  controller: ControllerParams
  overrides: SegmentOverrides
  waypoints: WaypointRef[]
  animating: boolean
  playing: boolean
  remoteCursors: RemoteCursor[]
  onCursorMove: (cursor: Point | null) => void
  onMoveWaypoint: (ref: Y.Map<number>, x: number, y: number) => void
  onRotateWaypoint: (ref: Y.Map<number>, theta: number) => void
  onAppendWaypoint: (pose: Pose) => void
  onInsertWaypoint: (effectiveIdx: number, pose: Pose) => void
  onDeleteWaypoint: (ref: Y.Map<number>) => void
  onPlay: () => void
  onPause: () => void
  onExitAnimation: () => void
  onSegmentFinished: () => void
}

export default function FieldCanvas({
  field,
  robot,
  controller,
  overrides,
  waypoints,
  animating,
  playing,
  remoteCursors,
  onCursorMove,
  onMoveWaypoint,
  onRotateWaypoint,
  onAppendWaypoint,
  onInsertWaypoint,
  onDeleteWaypoint,
  onPlay,
  onPause,
  onExitAnimation,
  onSegmentFinished,
}: FieldCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const fieldSvgRef = useRef<SVGSVGElement>(null)
  const [pxToUnit, setPxToUnit] = useState(0.3)
  const dragRef = useRef<DragMode>({ kind: "none" })
  const waypointsRef = useRef(waypoints)
  useEffect(() => { waypointsRef.current = waypoints }, [waypoints])

  // Parse SVG content for rendering and dimensions
  const svgData = useMemo(() => parseSvg(field.svg), [field.svg])

  const fw = svgData?.w ?? 100
  const fh = svgData?.h ?? 100
  const vbW = fw + 2 * PAD
  const vbH = fh + 2 * PAD

  // Zoom & pan state
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null)

  // Animated view transitions (reset-view, etc.)
  const zoomRef = useRef(zoom)
  useEffect(() => { zoomRef.current = zoom }, [zoom])
  const panRef = useRef(pan)
  useEffect(() => { panRef.current = pan }, [pan])
  const viewAnimRef = useRef<number>(0)
  useEffect(() => () => { cancelAnimationFrame(viewAnimRef.current) }, [])

  const animateViewTo = useCallback((targetZoom: number, targetPan: { x: number; y: number }, duration = 300) => {
    cancelAnimationFrame(viewAnimRef.current)
    const sz = zoomRef.current
    const sp = panRef.current

    // Interpolate view centers (not pan offsets) so zoom+pan couple naturally
    const startCx = sp.x + vbW / sz / 2
    const startCy = sp.y + vbH / sz / 2
    const targetCx = targetPan.x + vbW / targetZoom / 2
    const targetCy = targetPan.y + vbH / targetZoom / 2

    // Log-interpolate zoom for perceptually uniform speed
    const logStart = Math.log(sz)
    const logTarget = Math.log(targetZoom)
    const startTime = performance.now()

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration)
      const ease = 1 - (1 - t) ** 3 // ease-out cubic
      const z = Math.exp(logStart + (logTarget - logStart) * ease)
      const cx = startCx + (targetCx - startCx) * ease
      const cy = startCy + (targetCy - startCy) * ease
      setZoom(z)
      setPan({ x: cx - vbW / z / 2, y: cy - vbH / z / 2 })
      if (t < 1) viewAnimRef.current = requestAnimationFrame(tick)
    }
    viewAnimRef.current = requestAnimationFrame(tick)
  }, [vbW, vbH])

  const viewW = vbW / zoom
  const viewH = vbH / zoom
  const viewX = pan.x
  const viewY = pan.y

  // Reset zoom/pan when field changes
  const [prevSvg, setPrevSvg] = useState(field.svg)
  if (prevSvg !== field.svg) {
    setPrevSvg(field.svg)
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  // Track pixel-to-viewBox-unit ratio (accounts for zoom)
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const ro = new ResizeObserver(() => {
      const rect = svg.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const sx = viewW / rect.width
        const sy = viewH / rect.height
        setPxToUnit(Math.max(sx, sy))
      }
    })
    ro.observe(svg)
    return () => { ro.disconnect() }
  }, [viewW, viewH])

  // Effective controller params (global + segment overrides)
  const effController = useMemo(
    () => effectiveParams(controller, overrides),
    [controller, overrides],
  )
  const reverse = overrides.reverse ?? false

  // Trajectory simulation
  const trajectory = useMemo(
    () =>
      waypoints.length >= 2
        ? simulateTrajectory(waypoints, effController, reverse)
        : [],
    [waypoints, effController, reverse],
  )

  const isAnimating = animating

  // Per-point collision check: .field boundary + .obstacle elements
  // Must be useEffect (not useMemo) because it reads DOM refs that update after render.
  const [trajSegments, setTrajSegments] = useState<{ pts: string; ok: boolean }[]>([])
  /* eslint-disable react-hooks/set-state-in-effect -- reads DOM refs, must be effect */
  useEffect(() => {
    if (trajectory.length < 2) { setTrajSegments([]); return }
    const svg = svgRef.current
    if (!svg) { setTrajSegments([]); return }
    const mainCtm = svg.getScreenCTM()
    if (!mainCtm) { setTrajSegments([]); return }

    // Field boundary element
    const fieldEl = fieldSvgRef.current ? findFieldBoundary(fieldSvgRef.current) : null
    let fieldToLocal: DOMMatrix | null = null
    if (fieldEl) {
      const elCtm = fieldEl.getScreenCTM()
      if (elCtm) {
        const inv = elCtm.inverse()
        if (!isNaN(inv.a)) fieldToLocal = inv.multiply(mainCtm)
      }
    }

    // Obstacle elements
    const obstacles = fieldSvgRef.current ? collectObstacles(fieldSvgRef.current) : []
    const obstacleTransforms: { el: SVGGeometryElement; toLocal: DOMMatrix }[] = []
    for (const el of obstacles) {
      const elCtm = el.getScreenCTM()
      if (!elCtm) continue
      const inv = elCtm.inverse()
      if (isNaN(inv.a)) continue
      obstacleTransforms.push({ el, toLocal: inv.multiply(mainCtm) })
    }

    const SAMPLES_PER_EDGE = 2

    const inBounds = trajectory.map((tp) => {
      const corners = robotCornersInField(robot, tp)
      const n = corners.length
      let ok = true
      for (let i = 0; i < n; i++) {
        const a = corners[i]
        const b = corners[(i + 1) % n]
        for (let j = 0; j < SAMPLES_PER_EDGE; j++) {
          const t = j / SAMPLES_PER_EDGE
          const fx = a.x + (b.x - a.x) * t
          const fy = a.y + (b.y - a.y) * t
          const svgPt = new DOMPoint(fx + PAD, (fh - fy) + PAD)

          // Field boundary: must be inside .field
          if (fieldEl && fieldToLocal) {
            if (!fieldEl.isPointInFill(svgPt.matrixTransform(fieldToLocal))) {
              ok = false
            }
          } else if (fx < 0 || fx > fw || fy < 0 || fy > fh) {
            ok = false
          }

          // Obstacles: must not be inside any .obstacle
          for (const { el, toLocal } of obstacleTransforms) {
            if (el.isPointInFill(svgPt.matrixTransform(toLocal))) {
              ok = false
            }
          }
        }
      }
      return ok
    })

    const segs: { pts: string; ok: boolean }[] = []
    let start = 0
    for (let i = 1; i < trajectory.length; i++) {
      if (inBounds[i] !== inBounds[start]) {
        const slice = trajectory.slice(start, i + 1)
        const pts = slice.map((tp) => {
          const p = toSvg(tp.x, tp.y, fh)
          return `${p.x},${p.y}`
        }).join(" ")
        segs.push({ pts, ok: inBounds[start] })
        start = i
      }
    }
    const slice = trajectory.slice(start)
    if (slice.length >= 2) {
      const pts = slice.map((tp) => {
        const p = toSvg(tp.x, tp.y, fh)
        return `${p.x},${p.y}`
      }).join(" ")
      segs.push({ pts, ok: inBounds[start] })
    }
    setTrajSegments(segs)
  }, [trajectory, robot, fw, fh, field.svg])
  /* eslint-enable react-hooks/set-state-in-effect */

  // Pixel-scaled sizes (in viewBox units)
  const WP_R = 8 * pxToUnit
  const HANDLE_LEN = 30 * pxToUnit
  const HANDLE_R = 6 * pxToUnit
  const ARROW_SZ = 8 * pxToUnit
  const HIT_PAD = 12 * pxToUnit
  const FONT_SZ = 11 * pxToUnit
  const STROKE = 1.5 * pxToUnit
  const STROKE_TRAJ = 2.5 * pxToUnit
  const STROKE_ROBOT = 1 * pxToUnit
  const STROKE_WHEEL = 3 * pxToUnit
  const AXIS_LEN = 40 * pxToUnit
  const AXIS_HEAD = 7 * pxToUnit
  const AXIS_FONT = 12 * pxToUnit


  // --- Mouse helpers ---
  const getField = useCallback(
    (e: React.MouseEvent) => {
      const svg = svgRef.current
      if (!svg) return { x: 0, y: 0 }
      const sp = getSvgPoint(svg, e)
      return fromSvg(sp.x, sp.y, fh)
    },
    [fh],
  )

  // --- Event handlers ---
  const handleBgMouseDown = useCallback(
    (e: React.MouseEvent<SVGRectElement>) => {
      if (e.button !== 0 || isAnimating) return
      const fp = getField(e)
      let theta = 0
      const wps = waypointsRef.current
      if (wps.length > 0) {
        const last = wps[wps.length - 1]
        theta = Math.atan2(fp.y - last.y, fp.x - last.x)
      }
      onAppendWaypoint({ x: fp.x, y: fp.y, theta })
      dragRef.current = { kind: "new" }
    },
    [getField, onAppendWaypoint, isAnimating],
  )

  const startMove = useCallback(
    (e: React.MouseEvent<SVGElement>, ref: Y.Map<number>) => {
      e.stopPropagation()
      if (e.button !== 0 || isAnimating) return
      dragRef.current = { kind: "move", ref }
    },
    [isAnimating],
  )

  const startRotate = useCallback(
    (e: React.MouseEvent<SVGElement>, ref: Y.Map<number>) => {
      e.stopPropagation()
      if (e.button !== 0 || isAnimating) return
      dragRef.current = { kind: "rotate", ref }
    },
    [isAnimating],
  )

  const insertOnTrajectory = useCallback(
    (e: React.MouseEvent<SVGElement>) => {
      e.stopPropagation()
      if (e.button !== 0 || isAnimating) return
      const fp = getField(e)
      const wps = waypointsRef.current
      if (wps.length < 2) return

      // Find which waypoint segment (i → i+1) is nearest to the click
      let bestSeg = 0
      let bestDist = Infinity
      for (let i = 0; i < wps.length - 1; i++) {
        const ax = wps[i].x, ay = wps[i].y
        const bx = wps[i + 1].x, by = wps[i + 1].y
        const dx = bx - ax, dy = by - ay
        const len2 = dx * dx + dy * dy
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((fp.x - ax) * dx + (fp.y - ay) * dy) / len2)) : 0
        const px = ax + t * dx, py = ay + t * dy
        const d = (fp.x - px) ** 2 + (fp.y - py) ** 2
        if (d < bestDist) { bestDist = d; bestSeg = i }
      }

      const theta = Math.atan2(
        wps[bestSeg + 1].y - wps[bestSeg].y,
        wps[bestSeg + 1].x - wps[bestSeg].x,
      )
      // bestSeg is the effective index; pass it to onInsertWaypoint which adjusts for start
      onInsertWaypoint(bestSeg + 1, { x: fp.x, y: fp.y, theta })
      // The new waypoint will appear; start moving it via the last appended ref
      // We can't get the ref yet (it's created async), so just set to "new" mode
      dragRef.current = { kind: "new" }
    },
    [getField, onInsertWaypoint, isAnimating],
  )

  const handlePanMove = useCallback((e: React.MouseEvent) => {
    const pd = panDragRef.current
    if (!pd) return
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const scaleX = viewW / rect.width
    const scaleY = viewH / rect.height
    setPan({
      x: pd.panX - (e.clientX - pd.startX) * scaleX,
      y: pd.panY - (e.clientY - pd.startY) * scaleY,
    })
  }, [viewW, viewH])

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      // Middle-button pan
      if (panDragRef.current) {
        handlePanMove(e)
        return
      }

      // Publish cursor position for presence
      const fp = getField(e)
      onCursorMove({ x: fp.x, y: fp.y })

      const drag = dragRef.current
      if (drag.kind === "none") return

      if (drag.kind === "move") {
        onMoveWaypoint(drag.ref, fp.x, fp.y)
      } else {
        let ref: Y.Map<number>
        let cx: number, cy: number
        if (drag.kind === "rotate") {
          ref = drag.ref
          cx = drag.ref.get("x") ?? 0
          cy = drag.ref.get("y") ?? 0
        } else {
          const wps = waypointsRef.current
          if (wps.length === 0) return
          const last = wps[wps.length - 1]
          ref = last._ref
          cx = last.x
          cy = last.y
        }
        const svg = svgRef.current
        if (!svg) return
        const sp = getSvgPoint(svg, e)
        const center = toSvg(cx, cy, fh)
        const dx = sp.x - center.x
        const dy = sp.y - center.y
        // Dead zone: skip rotation until mouse is far enough from the point
        if (dx * dx + dy * dy < HANDLE_LEN * HANDLE_LEN) return
        let svgAngle = Math.atan2(dy, dx)
        if (e.ctrlKey || e.metaKey) {
          svgAngle = Math.round(svgAngle / ROTATION_SNAP) * ROTATION_SNAP
        }
        onRotateWaypoint(ref, svgThetaToField(svgAngle))
      }
    },
    [fh, getField, handlePanMove, onCursorMove, onMoveWaypoint, onRotateWaypoint, HANDLE_LEN],
  )

  const handleMouseUp = useCallback((e: React.MouseEvent) => {
    dragRef.current = { kind: "none" }
    if (e.button === 1) { panDragRef.current = null; setPanning(false) }
  }, [])

  const handleMouseLeave = useCallback(() => {
    dragRef.current = { kind: "none" }
    panDragRef.current = null
    setPanning(false)
    onCursorMove(null)
  }, [onCursorMove])

  // Middle-button pan
  const handleMiddleDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 1) return
    e.preventDefault()
    cancelAnimationFrame(viewAnimRef.current)
    panDragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y }
    setPanning(true)
  }, [pan])

  // Wheel zoom centered on mouse
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault()
    cancelAnimationFrame(viewAnimRef.current)
    const svg = svgRef.current
    if (!svg) return
    const sp = getSvgPoint(svg, e)

    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
    const newZoom = Math.min(20, Math.max(0.5, zoom * factor))

    // Keep point under mouse fixed
    const newViewW = vbW / newZoom
    const newViewH = vbH / newZoom
    const oldViewW = vbW / zoom
    const oldViewH = vbH / zoom

    // sp is in current viewBox coords; find its fraction within the viewport
    const fx = (sp.x - viewX) / oldViewW
    const fy = (sp.y - viewY) / oldViewH

    setPan({
      x: sp.x - fx * newViewW,
      y: sp.y - fy * newViewH,
    })
    setZoom(newZoom)
  }, [zoom, vbW, vbH, viewX, viewY])

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      e.preventDefault()
      const svg = svgRef.current
      if (!svg) return
      const sp = getSvgPoint(svg, e)
      const wps = waypointsRef.current
      for (let i = 0; i < wps.length; i++) {
        const center = toSvg(wps[i].x, wps[i].y, fh)
        const dx = sp.x - center.x
        const dy = sp.y - center.y
        if (dx * dx + dy * dy < HIT_PAD * HIT_PAD) {
          // Skip effective index 0 (start pose — not deletable)
          if (i === 0) return
          onDeleteWaypoint(wps[i]._ref)
          return
        }
      }
    },
    [fh, HIT_PAD, onDeleteWaypoint],
  )

  // --- Build SVG data ---
  const trajPts = useMemo(() =>
    trajectory.map((tp) => {
      const p = toSvg(tp.x, tp.y, fh)
      return `${p.x},${p.y}`
    }).join(" "),
    [trajectory, fh],
  )

  const STROKE_TRAJ_COLLIDE = 5 * pxToUnit

  // Axis arrows — at bottom-left corner (field origin)
  const origin = toSvg(0, 0, fh)

  return (
    <div className="canvas-container" onClick={isAnimating ? onExitAnimation : undefined}>
      <svg
        ref={svgRef}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        preserveAspectRatio="xMidYMid meet"
        className={`field-svg${panning ? " grabbing" : ""}`}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMiddleDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        onContextMenu={handleContextMenu}
      >
        {/* Field SVG content */}
        {svgData && (
          <svg
            ref={fieldSvgRef}
            x={PAD} y={PAD}
            width={fw} height={fh}
            viewBox={svgData.viewBox}
            pointerEvents="none"
            dangerouslySetInnerHTML={{ __html: svgData.inner }}
          />
        )}

        {/* Clickable field background */}
        <rect
          x={PAD} y={PAD} width={fw} height={fh}
          fill="transparent"
          onMouseDown={handleBgMouseDown}
        />

        {/* Axis arrows — X right, Y up */}
        <g fill="#888" stroke="#888" strokeWidth={STROKE}>
          {/* X — rightward */}
          <line x1={origin.x} y1={origin.y} x2={origin.x + AXIS_LEN} y2={origin.y} />
          <polygon
            points={`${origin.x + AXIS_LEN},${origin.y} ${origin.x + AXIS_LEN - AXIS_HEAD},${origin.y - AXIS_HEAD} ${origin.x + AXIS_LEN - AXIS_HEAD},${origin.y + AXIS_HEAD}`}
            stroke="none"
          />
          <text x={origin.x + AXIS_LEN} y={origin.y + AXIS_FONT * 1.2}
            textAnchor="middle"
            fontSize={AXIS_FONT} fontFamily="monospace" fontWeight="bold" stroke="none"
          >X</text>
          {/* Y — upward */}
          <line x1={origin.x} y1={origin.y} x2={origin.x} y2={origin.y - AXIS_LEN} />
          <polygon
            points={`${origin.x},${origin.y - AXIS_LEN} ${origin.x - AXIS_HEAD},${origin.y - AXIS_LEN + AXIS_HEAD} ${origin.x + AXIS_HEAD},${origin.y - AXIS_LEN + AXIS_HEAD}`}
            stroke="none"
          />
          <text x={origin.x - AXIS_FONT} y={origin.y - AXIS_LEN}
            textAnchor="middle" dominantBaseline="central"
            fontSize={AXIS_FONT} fontFamily="monospace" fontWeight="bold" stroke="none"
          >Y</text>
        </g>

        {/* Invisible thick hit area on trajectory */}
        {trajectory.length >= 2 && (
          <polyline points={trajPts} fill="none"
            stroke="transparent" strokeWidth={HIT_PAD}
            style={{ cursor: "copy" }}
            onMouseDown={insertOnTrajectory}
          />
        )}

        {/* Simulated trajectory */}
        {trajSegments.map((seg, i) => (
          <polyline key={`tr${i}`} points={seg.pts} fill="none"
            stroke="#e63946"
            strokeWidth={seg.ok ? STROKE_TRAJ : STROKE_TRAJ_COLLIDE}
            opacity={isAnimating ? 0.25 : 1}
            pointerEvents="none"
          />
        ))}

        {/* Robot outlines */}
        {waypoints.map((wp, i) => {
          const corners = robotCornersInField(robot, wp)
          const pts = corners.map((c) => {
            const s = toSvg(c.x, c.y, fh)
            return `${s.x},${s.y}`
          }).join(" ")

          const wheelHalf = robot.wheelBase / 2
          const wheelLen = robot.wheelRadius * 2
          const cos = Math.cos(wp.theta)
          const sin = Math.sin(wp.theta)

          return (
            <g key={`rb${i}`} pointerEvents="none" opacity={isAnimating ? 0.25 : 1}>
              <polygon points={pts}
                fill="rgba(69,123,157,0.2)" stroke="rgba(69,123,157,0.6)"
                strokeWidth={STROKE_ROBOT}
              />
              {[-1, 1].map((side) => {
                const wcx = wp.x - side * wheelHalf * sin
                const wcy = wp.y + side * wheelHalf * cos
                const wf = toSvg(wcx + wheelLen / 2 * cos, wcy + wheelLen / 2 * sin, fh)
                const wb = toSvg(wcx - wheelLen / 2 * cos, wcy - wheelLen / 2 * sin, fh)
                return (
                  <line key={side} x1={wf.x} y1={wf.y} x2={wb.x} y2={wb.y}
                    stroke="#333" strokeWidth={STROKE_WHEEL}
                  />
                )
              })}
            </g>
          )
        })}

        {/* Waypoints + heading handles */}
        <g opacity={isAnimating ? 0.25 : 1}>
          {waypoints.map((wp, i) => {
            const center = toSvg(wp.x, wp.y, fh)
            const sa = fieldThetaToSvg(wp.theta)
            const hx = center.x + Math.cos(sa) * HANDLE_LEN
            const hy = center.y + Math.sin(sa) * HANDLE_LEN
            const a1 = sa + Math.PI * 0.85
            const a2 = sa - Math.PI * 0.85
            const isStart = i === 0

            return (
              <g key={`wp${i}`}>
                {/* Heading line */}
                <line x1={center.x} y1={center.y} x2={hx} y2={hy}
                  stroke="#2a9d8f" strokeWidth={STROKE}
                />
                {/* Arrowhead */}
                <polygon
                  points={`${hx},${hy} ${hx + Math.cos(a1) * ARROW_SZ},${hy + Math.sin(a1) * ARROW_SZ} ${hx + Math.cos(a2) * ARROW_SZ},${hy + Math.sin(a2) * ARROW_SZ}`}
                  fill="#2a9d8f"
                />
                {/* Handle hit area */}
                <circle cx={hx} cy={hy} r={HANDLE_R}
                  fill="rgba(42,157,143,0.3)" stroke="none"
                  style={{ cursor: "grab" }}
                  onMouseDown={(e) => { startRotate(e, wp._ref) }}
                />
                {/* Waypoint dot */}
                <circle cx={center.x} cy={center.y} r={WP_R}
                  fill={isStart ? "#e9c46a" : "#fff"}
                  stroke={isStart ? "#e76f51" : "#264653"}
                  strokeWidth={STROKE}
                  style={{ cursor: "move" }}
                  onMouseDown={(e) => { startMove(e, wp._ref) }}
                />
                {/* Index */}
                <text x={center.x} y={center.y}
                  textAnchor="middle" dominantBaseline="central"
                  fontSize={FONT_SZ} fontWeight="bold" fontFamily="monospace"
                  fill={isStart ? "#e76f51" : "#264653"} pointerEvents="none"
                >{isStart ? "S" : i}</text>
              </g>
            )
          })}
        </g>

        {/* Animated robot */}
        {isAnimating && (
          <AnimatedRobot
            playing={playing}
            waypoints={waypoints}
            controller={effController}
            reverse={reverse}
            robot={robot}
            fh={fh}
            strokeRobot={STROKE_ROBOT}
            strokeWheel={STROKE_WHEEL}
            stroke={STROKE}
            handleLen={HANDLE_LEN}
            arrowSz={ARROW_SZ}
            onFinished={onSegmentFinished}
          />
        )}

        {/* Remote cursors */}
        {remoteCursors.map((rc) => {
          const p = toSvg(rc.cursor.x, rc.cursor.y, fh)
          return (
            <g key={rc.clientId} pointerEvents="none"
              transform={`translate(${p.x},${p.y}) scale(${pxToUnit})`}
            >
              <path
                d="M0,0 L5,19 L9,12.4 L16.6,10.6 Z"
                fill={rc.color}
                fillOpacity={0.85}
                stroke="#fff"
                strokeWidth={0.8}
                strokeLinejoin="round"
              />
            </g>
          )
        })}
      </svg>
      {isAnimating ? (
        <div className="playback-controls" onClick={(e) => { e.stopPropagation() }}>
          <button type="button" className="anim-btn" onClick={playing ? onPause : onPlay}>
            {playing
              // Inline pause icon — @untitledui/icons only has pause-in-square/circle, no plain pause
              ? <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="8" y1="6" x2="8" y2="18" /><line x1="16" y1="6" x2="16" y2="18" /></svg>
              : <Play size={14} />}
          </button>
          <button type="button" className="anim-btn" onClick={onExitAnimation} title="Exit animation">
            <XClose size={14} />
          </button>
        </div>
      ) : (
        <>
          {trajectory.length >= 2 && (
            <div className="playback-controls" onClick={(e) => { e.stopPropagation() }}>
              <button type="button" className="anim-btn" onClick={onPlay} title="Animate">
                <Play size={14} />
              </button>
              <span className="anim-time">
                {trajectory[trajectory.length - 1].t.toFixed(1)}s
              </span>
            </div>
          )}
          <div className="canvas-help">
            Left-click: add waypoint | Drag: move/set heading | Right-click: delete
          </div>
        </>
      )}
      {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
        <button type="button" className="reset-view-btn"
          title="Reset view"
          onClick={() => { animateViewTo(1, { x: 0, y: 0 }); }}
        >
          <Maximize02 size={14} />
        </button>
      )}
    </div>
  )
}
