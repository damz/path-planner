import { loadMicroPython } from "@micropython/micropython-webassembly-pyscript/micropython.mjs"
import wasmUrl from "@micropython/micropython-webassembly-pyscript/micropython.wasm?url"
import legoRuntime from "./lego_runtime.py?raw"
import { DrivePlant } from "./drivePlant"
import type { PlantConfig } from "./drivePlant"
import type { RunRequest, RunResult } from "./runProgram"

async function run({ program, plant: config }: RunRequest): Promise<RunResult> {
  const plant = new DrivePlant(config satisfies PlantConfig)
  const output: string[] = []
  const mp = await loadMicroPython({
    url: wasmUrl,
    linebuffer: true,
    stdout: (line: string) => { output.push(line) },
  })
  for (const [name, module] of Object.entries(plant.modules())) {
    mp.registerJsModule(name, module)
  }

  let error: string | null = null
  try {
    mp.runPython(legoRuntime)
    mp.runPython(program)
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  return { trace: plant.trace, segmentStarts: plant.segmentStarts, output, error }
}

self.onmessage = (event: MessageEvent<RunRequest>) => {
  run(event.data).then(
    (result) => { self.postMessage(result) },
    (e: unknown) => {
      const error = e instanceof Error ? e.message : String(e)
      self.postMessage({ trace: [], segmentStarts: [], output: [], error } satisfies RunResult)
    },
  )
}
