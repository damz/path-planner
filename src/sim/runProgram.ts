import type { PlantConfig, TracePoint } from "./drivePlant"
import type { FieldGeometry } from "./geometry"
import type { Pose, RobotConfig } from "../types"

export interface RunRequest {
  program: string
  plant: PlantConfig
}

export interface RunResult {
  trace: TracePoint[]
  /** Index into `trace` where each segment of the program starts. */
  segmentStarts: number[]
  output: string[]
  error: string | null
}

export const WALL_CLOCK_LIMIT_MS = 15_000

const PORT_NUMBERS: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 }

export function plantConfig(robot: RobotConfig, startPose: Pose, geometry?: FieldGeometry): PlantConfig {
  return {
    leftPort: PORT_NUMBERS[robot.leftPort] ?? 0,
    rightPort: PORT_NUMBERS[robot.rightPort] ?? 1,
    leftDir: robot.leftDir,
    rightDir: robot.rightDir,
    wheelRadius: robot.wheelRadius,
    wheelBase: robot.wheelBase,
    startPose: { x: startPose.x, y: startPose.y, theta: startPose.theta },
    corners: robot.corners.map(({ x, y }) => ({ x, y })),
    geometry,
  }
}

export interface ProgramRun {
  result: Promise<RunResult>
  /** Stop the run. The result never settles after this. */
  cancel: () => void
}

const failure = (error: string): RunResult => ({ trace: [], segmentStarts: [], output: [], error })

/**
 * Run a generated program on MicroPython in a worker, against a simulated
 * robot. The result holds the pose trace, the printed output and any error.
 * The worker is terminated when the program does not finish in time.
 */
export function runProgram(request: RunRequest): ProgramRun {
  const worker = new Worker(new URL("./programWorker.ts", import.meta.url), { type: "module" })
  let watchdog = 0
  const cancel = () => {
    window.clearTimeout(watchdog)
    worker.terminate()
  }
  const result = new Promise<RunResult>((resolve) => {
    const finish = (value: RunResult) => {
      cancel()
      resolve(value)
    }
    watchdog = window.setTimeout(() => {
      finish(failure(`The program did not finish within ${WALL_CLOCK_LIMIT_MS / 1000} s. Check for a loop that never ends.`))
    }, WALL_CLOCK_LIMIT_MS)
    worker.onmessage = (event: MessageEvent<RunResult>) => { finish(event.data) }
    worker.onerror = (event) => { finish(failure(event.message || "The simulation worker failed.")) }
    worker.postMessage(request)
  })
  return { result, cancel }
}
