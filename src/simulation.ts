import type { ControllerParams, Pose, SegmentOverrides, TrajectoryPoint } from "./types"

export function wrap(a: number): number {
  const TWO_PI = 2 * Math.PI
  let v = a
  while (v >= Math.PI) v -= TWO_PI
  while (v < -Math.PI) v += TWO_PI
  return v
}

function gracefulStep(
  robot: Pose,
  target: Pose,
  params: ControllerParams,
  isLast: boolean,
  reverse: boolean,
): { v: number; omega: number; r: number } {
  const dx = target.x - robot.x
  const dy = target.y - robot.y
  const r = Math.sqrt(dx * dx + dy * dy)

  if (r < 1e-6) {
    return { v: 0, omega: 0, r }
  }

  // In reverse, run the controller in a "virtual forward" frame where both
  // robot and target headings are flipped by π. The controller converges
  // normally, then we negate v at the end.
  const los = Math.atan2(dy, dx)
  const delta = reverse
    ? wrap(robot.theta + Math.PI - los)
    : wrap(robot.theta - los)
  const theta = reverse
    ? wrap(target.theta + Math.PI - los)
    : wrap(target.theta - los)

  const k1Theta = params.k1 * theta
  const kappa =
    -(1 / r) *
    (params.k2 * (delta - Math.atan2(-k1Theta, 1)) +
      (1 + params.k1 / (1 + k1Theta * k1Theta)) * Math.sin(delta))

  let v = params.vMax / (1 + params.beta * Math.abs(kappa) ** params.lambda)
  if (isLast) {
    v = Math.min(v, (params.vMax * r) / params.rThresh)
  }

  // omega uses positive v so steering direction is preserved
  const omega = kappa * v
  if (reverse) v = -v

  return { v, omega, r }
}

const DT = 0.05 // fixed simulation time step (seconds)

export interface SimState {
  pose: Pose
  targetIdx: number
  finished: boolean
}

export function createSimState(waypoints: Pose[]): SimState {
  return { pose: { ...waypoints[0] }, targetIdx: 1, finished: false }
}

/** Merge global controller params with per-segment overrides. */
export function effectiveParams(base: ControllerParams, overrides: SegmentOverrides): ControllerParams {
  return {
    vMax: overrides.vMax ?? base.vMax,
    k1: overrides.k1 ?? base.k1,
    k2: overrides.k2 ?? base.k2,
    beta: overrides.beta ?? base.beta,
    lambda: overrides.lambda ?? base.lambda,
    rThresh: overrides.rThresh ?? base.rThresh,
  }
}

/**
 * Compute the control law and integrate one step of duration `dt`.
 * Returns { v, omega } or null if the simulation is finished.
 * Mutates `state` in place.
 */
function simulationStep(
  state: SimState,
  waypoints: Pose[],
  params: ControllerParams,
  reverse: boolean,
  dt: number,
): { v: number; omega: number } | null {
  if (state.finished || state.targetIdx >= waypoints.length) {
    state.finished = true
    return null
  }

  let isLast = state.targetIdx === waypoints.length - 1
  const first = gracefulStep(state.pose, waypoints[state.targetIdx], params, isLast, reverse)
  let { v, omega } = first

  // Target switching — recompute control for new target
  if (isLast) {
    if (Math.abs(v) < 0.1 && Math.abs(omega) < 0.01) {
      state.finished = true
      return null
    }
  } else if (first.r < params.rThresh) {
    state.targetIdx++
    isLast = state.targetIdx === waypoints.length - 1;
    ({ v, omega } = gracefulStep(state.pose, waypoints[state.targetIdx], params, isLast, reverse))
    if (Math.abs(v) < 1e-6) {
      state.finished = true
      return null
    }
  }

  state.pose = {
    x: state.pose.x + v * Math.cos(state.pose.theta) * dt,
    y: state.pose.y + v * Math.sin(state.pose.theta) * dt,
    theta: wrap(state.pose.theta + omega * dt),
  }

  return { v, omega }
}

/**
 * Run simulationStep in a loop until `elapsed` seconds are consumed.
 * Used by the animation loop to catch up to wall-clock time.
 */
export function simulationAdvance(
  state: SimState,
  waypoints: Pose[],
  params: ControllerParams,
  elapsed: number,
  reverse = false,
): { v: number; omega: number } {
  let remaining = elapsed
  let lastV = 0
  let lastOmega = 0

  while (remaining > 1e-9 && !state.finished) {
    const dt = Math.min(DT, remaining)
    const result = simulationStep(state, waypoints, params, reverse, dt)
    if (!result) break
    remaining -= dt
    lastV = result.v
    lastOmega = result.omega
  }

  return { v: lastV, omega: lastOmega }
}

export function simulateTrajectory(
  waypoints: Pose[],
  params: ControllerParams,
  reverse = false,
): TrajectoryPoint[] {
  if (waypoints.length < 2) return []

  const maxSteps = 100_000
  const trajectory: TrajectoryPoint[] = []
  const state = createSimState(waypoints)
  let t = 0

  trajectory.push({ ...state.pose, v: 0, omega: 0, t: 0, contact: false })

  for (let step = 0; step < maxSteps; step++) {
    const result = simulationStep(state, waypoints, params, reverse, DT)
    if (!result) break
    t += DT
    trajectory.push({ ...state.pose, v: result.v, omega: result.omega, t, contact: false })
  }

  return trajectory
}
