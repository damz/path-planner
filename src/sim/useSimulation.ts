import { useEffect, useMemo, useState } from "react"
import { extractFieldGeometry } from "./fieldGeometry"
import { plantConfig, runProgram } from "./runProgram"
import type { PlantConfig } from "./drivePlant"
import type { RunResult } from "./runProgram"
import type { FieldConfig, Pose, RobotConfig, TrajectoryPoint } from "../types"

const DEBOUNCE_MS = 200

export interface Simulation {
  /** The latest finished run, kept while the next one is computed. */
  result: RunResult | null
  running: boolean
}

/** Run the program on MicroPython whenever its inputs change. */
export function useSimulation(program: string, robot: RobotConfig, startPose: Pose, field: FieldConfig): Simulation {
  const [result, setResult] = useState<RunResult | null>(null)
  const [running, setRunning] = useState(false)
  // Yjs hands out fresh objects, so the effect keys on content.
  const plantKey = JSON.stringify(plantConfig(robot, startPose))

  useEffect(() => {
    let run: ReturnType<typeof runProgram> | null = null
    const timer = window.setTimeout(() => {
      setRunning(true)
      run = runProgram({
        program,
        plant: { ...(JSON.parse(plantKey) as PlantConfig), geometry: extractFieldGeometry(field.svg) },
      })
      void run.result.then((r) => {
        setResult(r)
        setRunning(false)
      })
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      run?.cancel()
    }
  }, [program, plantKey, field.svg])

  return { result, running }
}

/** The part of the trace that belongs to one segment, with time counted from its start. */
export function segmentTrajectory(result: RunResult | null, segment: number): TrajectoryPoint[] {
  if (!result) return []
  const start = result.segmentStarts[segment] as number | undefined
  if (start === undefined) return []
  const end = (result.segmentStarts[segment + 1] as number | undefined) ?? result.trace.length - 1
  const t0 = result.trace[start].t
  return result.trace.slice(start, end + 1).map((p) => ({ ...p, t: p.t - t0 }))
}

export function useSegmentTrajectories(result: RunResult | null, count: number): TrajectoryPoint[][] {
  return useMemo(
    () => Array.from({ length: count }, (_, i) => segmentTrajectory(result, i)),
    [result, count],
  )
}
