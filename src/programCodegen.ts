import { generateFullCode } from "./tuningCodegen"
import type { ControllerParams, Pose, RobotConfig, Segment, SegmentOverrides } from "./types"

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export function formatPose(pose: Pose): string {
  return `Pose(${round(pose.x, 1)}, ${round(pose.y, 1)}, ${round(pose.theta, 3)})`
}

export function formatControllerCall(
  poses: Pose[],
  controller: ControllerParams,
  overrides: SegmentOverrides,
): string {
  const p = { ...controller, ...overrides }
  const reverse = overrides.reverse ?? false
  return `GracefulController(o, k, [${poses.map(formatPose).join(", ")}], v_max=${p.vMax}, k1=${p.k1}, k2=${p.k2}, beta=${p.beta}, lam=${p.lambda}, r_thresh=${p.rThresh}, reverse=${reverse ? "True" : "False"}).run()`
}

export function generateProgram(
  robot: RobotConfig,
  controller: ControllerParams,
  startPose: Pose,
  segments: Segment[],
  options: { simulatorMarkers?: boolean } = {},
): string {
  const markers = options.simulatorMarkers ?? false
  const calls = segments.flatMap((s, i) => [
    ...(markers ? [`simulator.mark(${i})`] : []),
    ...(s.waypoints.length > 0 ? [formatControllerCall(s.waypoints, controller, s.overrides)] : []),
  ])
  return [
    generateFullCode(robot),
    ...(markers ? ["import simulator"] : []),
    `o.reset(${formatPose(startPose)})`,
    ...calls,
  ].join("\n") + "\n"
}
