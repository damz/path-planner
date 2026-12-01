import type { RunResult } from "../sim/runProgram";

export default function SimulationOutput({ result, running }: { result: RunResult | null; running: boolean }) {
  const output = result?.output ?? [];
  const error = result?.error;
  if (!running && !error && output.length === 0) return null;
  return (
    <div className="sim-output">
      {running && <span className="sim-status">Simulating…</span>}
      {error && <pre className="sim-error">{error}</pre>}
      {output.length > 0 && <pre className="sim-log">{output.join("\n")}</pre>}
    </div>
  );
}
