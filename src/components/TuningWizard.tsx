import { useState } from "react"
import { useOutletContext, useNavigate } from "react-router"
import { XClose, Copy01, Check } from "@untitledui/icons"
import * as Dialog from "@radix-ui/react-dialog"
import type { ModalOutletContext } from "../App"
import type { RobotConfig } from "../types"
import { finalizeNewSession } from "../yjs/useYjs"
import NumField from "./NumField"
import { WelcomeAnimation, StaticFieldAnimation, StraightLineAnimation, SpinAnimation } from "./WizardAnimations"
import {
  generateRadiusCode,
  generateBaseCode,
  generateFullCode,
  computeWheelRadius,
} from "../tuningCodegen"

const PORTS = ["A", "B", "C", "D", "E", "F"]
const STEPS = ["Welcome", "Ports", "Wheel Radius", "Wheel Base", "Done"]

function CopyButton({ text, suffix = "and run it on your robot." }: { text: string; suffix?: string }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    void navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => { setCopied(false) }, 1500)
  }
  return (
    <p className="wizard-copy-row">
      <button type="button" className="upload-btn wizard-copy-btn" onClick={copy}>
        {copied ? <>Copied <Check size={14} /></> : <>Copy code <Copy01 size={14} /></>}
      </button>
      {" "}{suffix}
    </p>
  )
}

export default function TuningWizard() {
  const { doc, sessionId, robot, tuningRequired: required, onClose, onRobotChange } = useOutletContext<ModalOutletContext>()
  const navigate = useNavigate()
  const isNew = sessionId === "new"
  const [finalizing, setFinalizing] = useState(false)
  const [step, setStep] = useState(required ? 0 : 1)
  const [draft, setDraft] = useState<RobotConfig>(robot)

  const [radiusRotations, setRadiusRotations] = useState(5)
  const [radiusVelocity, setRadiusVelocity] = useState(360)
  const [measuredDistance, setMeasuredDistance] = useState<number | null>(
    robot.tuned ? Math.round(robot.wheelRadius * radiusRotations * 2 * Math.PI * 10) / 10 : null
  )

  const [baseRotations, setBaseRotations] = useState(10)
  const [baseVelocity, setBaseVelocity] = useState(200)
  const [wizardWheelBase, setWizardWheelBase] = useState<number | null>(
    robot.tuned ? robot.wheelBase : null
  )

  const wheelRadius = measuredDistance != null
    ? Math.round(computeWheelRadius(measuredDistance, radiusRotations) * 10000) / 10000
    : null

  function patch(updates: Partial<RobotConfig>) {
    setDraft((d) => ({ ...d, ...updates }))
  }

  function reset() {
    setStep(0)
    setDraft(robot)
    setMeasuredDistance(null)
  }

  function handleClose() {
    reset()
    onClose()
  }

  function renderSteps() {
    return (
      <div className="wizard-steps">
        {STEPS.slice(1).map((label, i) => (
          <div key={label} className={`wizard-step${i + 1 === step ? " active" : ""}${i + 1 < step ? " done" : ""}`}>
            <div className="wizard-step-dot">{i + 1 < step ? <Check size={12} /> : i + 1}</div>
            <span>{label}</span>
          </div>
        ))}
      </div>
    )
  }

  // Animation for current step (left pane)
  function renderAnimation() {
    switch (step) {
      case 0: return <WelcomeAnimation />
      case 1: return <StaticFieldAnimation />
      case 2: return <StraightLineAnimation />
      case 3: return <SpinAnimation />
      case 4: return <StaticFieldAnimation />
      default: return null
    }
  }

  // Form content for current step (right pane)
  function renderForm() {
    switch (step) {
      case 0:
        return (
          <>
            <h3 className="wizard-title">Path Planner</h3>
            <p>
              Plan and simulate robot trajectories with a feedback controller
              that navigates your robot smoothly between waypoints on the field.
            </p>
            <p>
              Before you start, we need to calibrate your robot. This wizard will
              guide you through two quick measurements:
            </p>
            <ul className="wizard-list">
              <li><strong>Wheel radius</strong> — drive straight and measure the distance</li>
              <li><strong>Wheel base</strong> — spin in place and read the result</li>
            </ul>
            <p>
              You will need the Lego Spike Prime app to run short calibration
              programs on your robot.
            </p>
          </>
        )

      case 1:
        return (
          <>
            <h3 className="wizard-title">Motor Setup</h3>
            {renderSteps()}
            <p>Select the hub ports for your left and right drive motors.</p>
            <div className="wizard-field">
              <label>Left motor</label>
              <select value={draft.leftPort} onChange={(e) => { patch({ leftPort: e.target.value }) }}>
                {PORTS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <label className="wizard-checkbox">
                <input type="checkbox" checked={draft.leftDir === -1}
                  onChange={(e) => { patch({ leftDir: e.target.checked ? -1 : 1 }) }} />
                Reversed
              </label>
            </div>
            <div className="wizard-field">
              <label>Right motor</label>
              <select value={draft.rightPort} onChange={(e) => { patch({ rightPort: e.target.value }) }}>
                {PORTS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <label className="wizard-checkbox">
                <input type="checkbox" checked={draft.rightDir === -1}
                  onChange={(e) => { patch({ rightDir: e.target.checked ? -1 : 1 }) }} />
                Reversed
              </label>
            </div>
            {draft.leftPort === draft.rightPort && (
              <p className="wizard-error">Left and right ports must be different.</p>
            )}
          </>
        )

      case 2: {
        const code = generateRadiusCode(draft, radiusRotations, radiusVelocity)
        return (
          <>
            <h3 className="wizard-title">Wheel Radius</h3>
            {renderSteps()}
            <p>
              The robot will drive straight for a set number of wheel rotations.
              Measure the distance it travels with a ruler.
            </p>
            <NumField label="Rotations" value={radiusRotations} step={1}
              onChange={(v) => { setRadiusRotations(Math.max(1, Math.round(v))) }} />
            <NumField label="Velocity" suffix="deg/s" value={radiusVelocity} step={10}
              onChange={(v) => { setRadiusVelocity(Math.max(10, Math.round(v))) }} />
            <CopyButton text={code} />
            <p>After running, enter the measured distance:</p>
            <NumField label="Distance" suffix="cm" value={measuredDistance} step={0.1}
              onChange={(v) => { setMeasuredDistance(v > 0 ? v : null) }} />
            {wheelRadius != null && (
              <div className="wizard-result">
                wheel_radius = <strong>{wheelRadius}</strong> cm
              </div>
            )}
          </>
        )
      }

      case 3: {
        const code = generateBaseCode(draft, baseRotations, baseVelocity)
        return (
          <>
            <h3 className="wizard-title">Wheel Base</h3>
            {renderSteps()}
            <p>
              The robot will spin in place. It will print the calibrated wheel base
              to the console.
            </p>
            <NumField label="Rotations" value={baseRotations} step={1}
              onChange={(v) => { setBaseRotations(Math.max(1, Math.round(v))) }} />
            <NumField label="Velocity" suffix="deg/s" value={baseVelocity} step={10}
              onChange={(v) => { setBaseVelocity(Math.max(10, Math.round(v))) }} />
            <CopyButton text={code} />
            <p>Enter the wheel base printed by the program:</p>
            <NumField label="Wheel base" suffix="cm" value={wizardWheelBase} step={0.01}
              onChange={(v) => { if (v > 0) { setWizardWheelBase(v); patch({ wheelBase: v }) } }} />
          </>
        )
      }

      case 4: {
        const code = generateFullCode(draft)
        return (
          <>
            <h3 className="wizard-title">Ready to Go</h3>
            {renderSteps()}
            <div className="wizard-result">
              wheel_radius = <strong>{draft.wheelRadius}</strong> cm<br />
              wheel_base = <strong>{draft.wheelBase}</strong> cm
            </div>
            <p>Full setup code with calibrated values:</p>
            <CopyButton text={code} suffix="and install it on your robot." />
          </>
        )
      }

      default:
        return null
    }
  }

  const nextDisabled =
    (step === 1 && draft.leftPort === draft.rightPort) ||
    (step === 2 && wheelRadius == null) ||
    (step === 3 && wizardWheelBase == null)

  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v && !required) handleClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="help-overlay" />
        <Dialog.Content
          className="help-content wizard-content"
          onEscapeKeyDown={required ? (e) => { e.preventDefault() } : undefined}
          onPointerDownOutside={required ? (e) => { e.preventDefault() } : undefined}
        >
          <Dialog.Title className="sr-only">Tuning Wizard</Dialog.Title>

          <div className="wizard-split">
            <div className="wizard-anim">
              {renderAnimation()}
            </div>
            <div className="wizard-main">
              {!required && (
                <div className="wizard-close-row">
                  <Dialog.Close asChild>
                    <button type="button" className="icon-btn" title="Close">
                      <XClose size={16} />
                    </button>
                  </Dialog.Close>
                </div>
              )}
              <div className="wizard-form">
                {renderForm()}
              </div>

              <div className="wizard-footer">
                {step > (required ? 0 : 1) && (
                  <button type="button" className="confirm-btn" onClick={() => { setStep(step - 1) }}>
                    Back
                  </button>
                )}
                <div style={{ flex: 1 }} />
                {step < 4 && (
                  <button
                    type="button"
                    className="upload-btn"
                    disabled={nextDisabled}
                    onClick={() => {
                      if (step === 2 && wheelRadius != null) {
                        patch({ wheelRadius })
                      }
                      setStep(step + 1)
                    }}
                  >
                    {step === 0 ? "Get Started" : "Next"}
                  </button>
                )}
                {step === 4 && (
                  <button
                    type="button"
                    className="upload-btn"
                    disabled={finalizing}
                    onClick={() => {
                      onRobotChange({ ...draft, tuned: true })
                      if (isNew) {
                        setFinalizing(true)
                        void finalizeNewSession(doc).then((id) => {
                          void navigate(`/${id}`, { replace: true })
                        })
                      } else {
                        handleClose()
                      }
                    }}
                  >
                    {finalizing ? "Creating session…" : isNew ? "Go to the field" : "Apply"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
