import { generateFullCode } from "./tuningCodegen"
import type { ControllerParams, Pose, RobotConfig, Segment, SegmentOverrides } from "./types"

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export function formatPose(pose: Pose): string {
  return `Pose(${round(pose.x, 1)}, ${round(pose.y, 1)}, ${round(pose.theta, 3)})`
}

const OVERRIDE_ARGS: [keyof SegmentOverrides, string][] = [
  ["vMax", "v_max"],
  ["k1", "k1"],
  ["k2", "k2"],
  ["beta", "beta"],
  ["lambda", "lam"],
  ["rThresh", "r_thresh"],
]

export function formatControllerCall(poses: Pose[], overrides: SegmentOverrides): string {
  const args = [`[${poses.map(formatPose).join(", ")}]`]
  if (overrides.reverse) args.push("reverse=True")
  for (const [key, name] of OVERRIDE_ARGS) {
    const value = overrides[key]
    if (value !== undefined) args.push(`${name}=${value}`)
  }
  return `c.follow(${args.join(", ")})`
}

export function formatControllerDefaults(controller: ControllerParams): string {
  return `c = Controller(o, k, v_max=${controller.vMax}, k1=${controller.k1}, k2=${controller.k2}, beta=${controller.beta}, lam=${controller.lambda}, r_thresh=${controller.rThresh})`
}

function formatUserCode(label: string, code: string | undefined): string[] {
  const body = (code ?? "").replace(/^\s*\n/, "").trimEnd()
  return body ? [`# ${label}`, body] : []
}

/** Python lines for one segment: user code before, the path, user code after. */
export function formatSegment(
  segment: Segment,
  index: number,
): string[] {
  const n = index + 1
  const path = segment.waypoints.length > 0
    ? [formatControllerCall(segment.waypoints, segment.overrides)]
    : []
  return [
    ...formatUserCode(`Segment ${n}: before`, segment.before),
    ...path,
    ...formatUserCode(`Segment ${n}: after`, segment.after),
  ]
}

export function generateProgram(
  robot: RobotConfig,
  controller: ControllerParams,
  startPose: Pose,
  segments: Segment[],
  options: { simulatorMarkers?: boolean } = {},
): string {
  const calls = segments.flatMap((s, i) => [
    ...(options.simulatorMarkers ? [`simulator.mark(${i})`] : []),
    ...formatSegment(s, i),
  ])
  return [
    generateFullCode(robot),
    ...(options.simulatorMarkers ? ["import simulator"] : []),
    formatControllerDefaults(controller),
    `o.reset(${formatPose(startPose)})`,
    ...calls,
  ].join("\n") + "\n"
}
