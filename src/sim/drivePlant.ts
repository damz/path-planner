import { createBlockedTest } from "./geometry"
import type { FieldGeometry } from "./geometry"
import type { Point, Pose } from "../types"

export interface PlantConfig {
  leftPort: number
  rightPort: number
  leftDir: number
  rightDir: number
  wheelRadius: number // cm
  wheelBase: number // cm
  startPose: Pose
  /** Robot footprint in the robot frame. */
  corners: Point[]
  /** When set, the robot stops at the field boundary and at obstacles. */
  geometry?: FieldGeometry
}

export interface TracePoint extends Pose {
  t: number // seconds of virtual time
  v: number // cm/s, forward
  omega: number // rad/s, counter-clockwise
  contact: boolean // stopped by an obstacle or the field boundary
}

export const TICK_MS = 20
export const MAX_MOTOR_DPS = 1000
export const MAX_VIRTUAL_SECONDS = 180

const DECIDEG_PER_RAD = 1800 / Math.PI

export class VirtualTimeLimitError extends Error {
  constructor() {
    super(`The program ran for more than ${MAX_VIRTUAL_SECONDS} s of robot time and was stopped.`)
  }
}

function wrap(a: number): number {
  const twoPi = 2 * Math.PI
  let v = a
  while (v >= Math.PI) v -= twoPi
  while (v < -Math.PI) v += twoPi
  return v
}

/**
 * The physical robot and its world. The program sees only motors, encoders and
 * a gyro, through the modules from `modules()`. Time is virtual: it advances
 * by one tick each time the program reads the clock.
 */
export class DrivePlant {
  readonly trace: TracePoint[]
  /** Index into `trace` where each marked segment starts. */
  readonly segmentStarts: number[] = []
  private readonly config: PlantConfig
  private readonly isBlocked: ((pose: Pose) => boolean) | null
  private pose: Pose
  private nowMs = 0
  private leftDps = 0
  private rightDps = 0
  private leftDeg = 0
  private rightDeg = 0

  constructor(config: PlantConfig) {
    this.config = config
    this.isBlocked = config.geometry ? createBlockedTest(config.geometry, config.corners) : null
    this.pose = { ...config.startPose }
    this.trace = [{ ...this.pose, t: 0, v: 0, omega: 0, contact: false }]
  }

  ticksMs(): number {
    this.advance(TICK_MS)
    return this.nowMs
  }

  sleepMs(ms: number): void {
    for (let left = ms; left > 0; left -= TICK_MS) this.advance(Math.min(TICK_MS, left))
  }

  /** Modules to register with MicroPython, keyed by module name. */
  modules(): Record<string, object> {
    return {
      motor: {
        run: (port: number, dps: number) => { this.run(port, dps) },
        stop: (port: number) => { this.run(port, 0) },
        reset_relative_position: (port: number, value: number) => { this.resetPosition(port, value) },
        relative_position: (port: number) => this.position(port),
      },
      hub: {
        port: { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 },
        motion_sensor: { tilt_angles: () => [this.yawDecidegrees(), 0, 0] },
      },
      time: {
        ticks_ms: () => this.ticksMs(),
        ticks_us: () => this.ticksMs() * 1000,
        ticks_diff: (a: number, b: number) => a - b,
        ticks_add: (a: number, b: number) => a + b,
        sleep: (s: number) => { this.sleepMs(s * 1000) },
        sleep_ms: (ms: number) => { this.sleepMs(ms) },
        time: () => this.nowMs / 1000,
      },
      simulator: {
        mark: (segment: number) => { this.segmentStarts[segment] = this.trace.length - 1 },
      },
    }
  }

  private run(port: number, dps: number): void {
    const clamped = Math.max(-MAX_MOTOR_DPS, Math.min(MAX_MOTOR_DPS, dps))
    if (port === this.config.leftPort) this.leftDps = clamped
    if (port === this.config.rightPort) this.rightDps = clamped
  }

  private resetPosition(port: number, value: number): void {
    if (port === this.config.leftPort) this.leftDeg = value
    if (port === this.config.rightPort) this.rightDeg = value
  }

  private position(port: number): number {
    if (port === this.config.leftPort) return Math.round(this.leftDeg)
    if (port === this.config.rightPort) return Math.round(this.rightDeg)
    return 0
  }

  private yawDecidegrees(): number {
    const yaw = wrap(this.pose.theta - this.config.startPose.theta)
    return Math.min(1799, Math.round(yaw * DECIDEG_PER_RAD))
  }

  /**
   * Move to `next` unless it overlaps an obstacle. A blocked step keeps the old
   * position, and keeps the new heading when the rotation alone is free. A robot
   * already overlapping may move freely, so it can leave.
   */
  private resolveContact(next: Pose): { pose: Pose; contact: boolean } {
    const blocked = this.isBlocked
    if (!blocked || !blocked(next) || blocked(this.pose)) return { pose: next, contact: false }
    const rotated = { ...this.pose, theta: next.theta }
    return { pose: blocked(rotated) ? this.pose : rotated, contact: true }
  }

  private advance(ms: number): void {
    const dt = ms / 1000
    this.nowMs += ms
    const cmPerDeg = (this.config.wheelRadius * Math.PI) / 180
    const dl = this.leftDps * dt
    const dr = this.rightDps * dt
    this.leftDeg += dl
    this.rightDeg += dr

    const arcLeft = dl * cmPerDeg * this.config.leftDir
    const arcRight = dr * cmPerDeg * this.config.rightDir
    const forward = (arcLeft + arcRight) / 2
    const turn = (arcRight - arcLeft) / this.config.wheelBase
    const mid = this.pose.theta + turn / 2
    const { pose, contact } = this.resolveContact({
      x: this.pose.x + forward * Math.cos(mid),
      y: this.pose.y + forward * Math.sin(mid),
      theta: wrap(this.pose.theta + turn),
    })
    this.pose = pose
    this.trace.push({ ...pose, t: this.nowMs / 1000, v: forward / dt, omega: turn / dt, contact })

    if (this.nowMs > MAX_VIRTUAL_SECONDS * 1000) throw new VirtualTimeLimitError()
  }
}
