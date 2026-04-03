import { useEffect, useMemo, useRef, useState } from "react"
import { simulateTrajectory, wrap } from "../simulation"
import { DEFAULT_CONTROLLER, DEFAULT_ROBOT } from "../types"
import { robotCornersInField } from "../transforms"
import type { Pose, RobotConfig, TrajectoryPoint } from "../types"

// --- Shared constants ---
const TEAL = "#2a9d8f"
const DARK = "#264653"
const GRID = "#dee2e6"

// --- Helpers ---

function interpolatePose(traj: TrajectoryPoint[], t: number): Pose {
  if (t <= 0 || traj.length === 0) return traj[0]
  const last = traj[traj.length - 1]
  if (t >= last.t) return last
  for (let i = 1; i < traj.length; i++) {
    if (traj[i].t >= t) {
      const dt = traj[i].t - traj[i - 1].t
      const f = dt > 0 ? (t - traj[i - 1].t) / dt : 0
      return {
        x: traj[i - 1].x + f * (traj[i].x - traj[i - 1].x),
        y: traj[i - 1].y + f * (traj[i].y - traj[i - 1].y),
        theta: traj[i - 1].theta + f * wrap(traj[i].theta - traj[i - 1].theta),
      }
    }
  }
  return last
}

function trailPoints(traj: TrajectoryPoint[], upTo: number, fh: number): string {
  const pts: string[] = []
  for (const tp of traj) {
    if (tp.t > upTo) break
    pts.push(`${tp.x},${fh - tp.y}`)
  }
  return pts.join(" ")
}

/** Render robot body + wheels as SVG elements in field-flipped coords (Y down). */
function RobotSvg({ pose, fh, robot = DEFAULT_ROBOT }: { pose: Pose; fh: number; robot?: RobotConfig }) {
  const corners = robotCornersInField(robot, pose)
  const pts = corners.map((c) => `${c.x},${fh - c.y}`).join(" ")

  const cos = Math.cos(pose.theta)
  const sin = Math.sin(pose.theta)
  const wheelHalf = robot.wheelBase / 2
  const wheelLen = robot.wheelRadius * 2

  return (
    <g>
      <polygon points={pts} fill="rgba(42,157,143,0.3)" stroke={TEAL} strokeWidth={0.4} />
      {[-1, 1].map((side) => {
        const wcx = pose.x - side * wheelHalf * sin
        const wcy = pose.y + side * wheelHalf * cos
        const fx = wcx + (wheelLen / 2) * cos
        const fy = wcy + (wheelLen / 2) * sin
        const bx = wcx - (wheelLen / 2) * cos
        const by = wcy - (wheelLen / 2) * sin
        return (
          <line key={side}
            x1={fx} y1={fh - fy} x2={bx} y2={fh - by}
            stroke="#333" strokeWidth={0.8}
          />
        )
      })}
    </g>
  )
}

function GridSvg({ x, y, extent, fh }: { x: number; y: number; extent: number; fh: number }) {
  const step = 10
  const lo = Math.floor(Math.min(x, y) - extent)
  const hi = Math.ceil(Math.max(x, y) + extent)
  const minG = Math.floor(lo / step) * step
  const maxG = Math.ceil(hi / step) * step
  const lines: string[] = []
  for (let v = minG; v <= maxG; v += step) {
    lines.push(`M${v},${fh - minG} L${v},${fh - maxG}`)
    lines.push(`M${minG},${fh - v} L${maxG},${fh - v}`)
  }
  return <path d={lines.join(" ")} stroke={GRID} strokeWidth={0.3} fill="none" />
}

/** Hook: runs a timer via requestAnimationFrame, returns elapsed seconds. */
function useAnimationTime() {
  const [t, setT] = useState(0)
  const startRef = useRef(0)
  const frameRef = useRef(0)

  useEffect(() => {
    startRef.current = performance.now()
    function loop(now: number) {
      setT((now - startRef.current) / 1000)
      frameRef.current = requestAnimationFrame(loop)
    }
    frameRef.current = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(frameRef.current) }
  }, [])

  return t
}

// --- Welcome Animation ---

// Loop: last waypoint leads back into the first, so the controller
// never hits the "final target" slowdown/oscillation.
const WELCOME_LOOP: Pose[] = [
  { x: 30, y: 57, theta: 0 },
  { x: 100, y: 85, theta: -Math.PI / 6 },
  { x: 175, y: 60, theta: -Math.PI / 2 },
  { x: 150, y: 20, theta: Math.PI },
  { x: 80, y: 30, theta: (Math.PI * 2) / 3 },
  { x: 50, y: 75, theta: Math.PI / 4 },
]
// Append start pose so the trajectory smoothly loops
const WELCOME_WAYPOINTS: Pose[] = [...WELCOME_LOOP, WELCOME_LOOP[0]]

const FIELD_W = 236
const FIELD_H = 114
const VIEW_SIZE = 110

export function WelcomeAnimation() {
  const params = useMemo(() => ({ ...DEFAULT_CONTROLLER, vMax: 25 }), [])
  const trajectory = useMemo(() => {
    const full = simulateTrajectory(WELCOME_WAYPOINTS, params)
    // Trim: cut off before the robot reaches the final waypoint's slowdown zone
    // so the loop restarts cleanly without oscillation
    const last = WELCOME_WAYPOINTS[WELCOME_WAYPOINTS.length - 1]
    const rThresh = params.rThresh
    let cutIdx = full.length
    for (let i = full.length - 1; i >= 0; i--) {
      const dx = full[i].x - last.x
      const dy = full[i].y - last.y
      if (dx * dx + dy * dy > rThresh * rThresh) {
        cutIdx = i + 1
        break
      }
    }
    return full.slice(0, cutIdx)
  }, [params])

  const t = useAnimationTime()

  if (trajectory.length < 2) return null

  const duration = trajectory[trajectory.length - 1].t
  const speed = 1.75
  const cycle = duration / speed
  const simT = (t % cycle) * speed
  const pose = interpolatePose(trajectory, simT)

  // Camera follows robot, front always up
  // SVG transforms apply right-to-left: first translate robot to origin, then rotate
  const halfView = VIEW_SIZE / 2
  // In SVG coords (Y down), the robot is at (pose.x, FIELD_H - pose.y)
  // Field theta=0 means facing right; in SVG (Y-down) that's 0°. We want heading to point up (-90° in SVG).
  // SVG rotation is CW, field theta CCW, and Y is flipped → SVG rotation = theta in degrees
  const rotateDeg = (pose.theta * 180) / Math.PI - 90
  const svgX = pose.x
  const svgY = FIELD_H - pose.y

  return (
    <svg className="wizard-canvas" viewBox={`${-halfView} ${-halfView} ${VIEW_SIZE} ${VIEW_SIZE}`}>
      <g transform={`rotate(${rotateDeg}) translate(${-svgX},${-svgY})`}>
        {/* Grid */}
        <GridSvg x={pose.x} y={pose.y} extent={VIEW_SIZE} fh={FIELD_H} />

        {/* Field border */}
        <rect x={0} y={0} width={FIELD_W} height={FIELD_H}
          fill="none" stroke={DARK} strokeWidth={0.5} opacity={0.3}
        />

        {/* Trail */}
        <polyline
          points={trailPoints(trajectory, simT, FIELD_H)}
          fill="none" stroke={TEAL} strokeWidth={0.6} opacity={0.4}
        />

        {/* Waypoints */}
        {WELCOME_WAYPOINTS.map((wp, i) => (
          <circle key={i} cx={wp.x} cy={FIELD_H - wp.y} r={1.5}
            fill={DARK} opacity={0.5}
          />
        ))}

        {/* Robot */}
        <RobotSvg pose={pose} fh={FIELD_H} />
      </g>
    </svg>
  )
}

// --- Straight Line Animation ---

const LINE_DISTANCE = 50
const LINE_FH = 30

export function StraightLineAnimation() {
  const t = useAnimationTime()

  const driveTime = 3
  const pauseTime = 1.5
  const loopT = t % (driveTime + pauseTime)
  const frac = Math.min(loopT / driveTime, 1)
  const x = frac * LINE_DISTANCE

  const pose: Pose = { x, y: LINE_FH / 2, theta: 0 }
  const vbW = LINE_DISTANCE + 30
  const vbH = LINE_FH

  return (
    <svg className="wizard-canvas" viewBox={`-10 0 ${vbW} ${vbH}`}>
      {/* Grid */}
      <GridSvg x={LINE_DISTANCE / 2} y={LINE_FH / 2} extent={LINE_DISTANCE} fh={LINE_FH} />

      {/* Trail */}
      {x > 0.5 && (
        <line x1={0} y1={LINE_FH / 2} x2={x} y2={LINE_FH / 2}
          stroke={TEAL} strokeWidth={0.5} opacity={0.4}
        />
      )}

      {/* Distance ticks */}
      {Array.from({ length: Math.floor(LINE_DISTANCE / 10) + 1 }, (_, i) => i * 10).map((d) => (
        <line key={d} x1={d} y1={LINE_FH / 2 + DEFAULT_ROBOT.wheelBase / 2 + 1}
          x2={d} y2={LINE_FH / 2 + DEFAULT_ROBOT.wheelBase / 2 + 3}
          stroke={DARK} strokeWidth={0.3} opacity={0.4}
        />
      ))}

      <RobotSvg pose={pose} fh={LINE_FH} />
    </svg>
  )
}

// --- Shared pose + view for spin & static ---

const PARKED_POSE: Pose = { x: 30, y: 57, theta: Math.PI / 2 }
const CLOSE_VIEW = 50

function CloseUpSvg({ pose, followRotation = true, robot }: { pose: Pose; followRotation?: boolean; robot?: RobotConfig }) {
  const halfView = CLOSE_VIEW / 2
  const svgX = pose.x
  const svgY = FIELD_H - pose.y
  const rotateDeg = followRotation ? (pose.theta * 180) / Math.PI - 90 : 0

  return (
    <svg className="wizard-canvas" viewBox={`${-halfView} ${-halfView} ${CLOSE_VIEW} ${CLOSE_VIEW}`}>
      <g transform={`rotate(${rotateDeg}) translate(${-svgX},${-svgY})`}>
        <GridSvg x={pose.x} y={pose.y} extent={CLOSE_VIEW} fh={FIELD_H} />
        <rect x={0} y={0} width={FIELD_W} height={FIELD_H}
          fill="none" stroke={DARK} strokeWidth={0.5} opacity={0.3}
        />
        <RobotSvg pose={pose} fh={FIELD_H} robot={robot} />
      </g>
    </svg>
  )
}

// --- Spin Animation ---

export function SpinAnimation({ robot }: { robot?: RobotConfig }) {
  const t = useAnimationTime()
  const period = 3
  const theta = PARKED_POSE.theta + (t / period) * 2 * Math.PI
  return <CloseUpSvg pose={{ ...PARKED_POSE, theta }} followRotation={false} robot={robot} />
}

// --- Static field view ---

export function StaticFieldAnimation({ robot }: { robot?: RobotConfig }) {
  return <CloseUpSvg pose={PARKED_POSE} robot={robot} />
}
