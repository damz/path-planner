import { XClose } from "@untitledui/icons";
import * as Dialog from "@radix-ui/react-dialog";
import { useOutletContext } from "react-router";
import type { ModalOutletContext } from "../App";
import { StaticFieldAnimation } from "./WizardAnimations";
import NumField from "./NumField";

export default function RobotDialog() {
  const { robot, onClose, onRobotChange } = useOutletContext<ModalOutletContext>();

  function updateCorner(idx: number, key: "x" | "y", value: number) {
    const next = robot.corners.map((c, i) =>
      i === idx ? { ...c, [key]: value } : c,
    );
    onRobotChange({ ...robot, corners: next });
  }

  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="help-overlay" />
        <Dialog.Content className="help-content wizard-content">
          <Dialog.Title className="sr-only">Robot</Dialog.Title>
          <div className="wizard-split">
            <div className="wizard-anim">
              <StaticFieldAnimation robot={robot} />
            </div>
            <div className="wizard-main">
              <div className="wizard-close-row">
                <Dialog.Close asChild>
                  <button type="button" className="icon-btn" title="Close">
                    <XClose size={16} />
                  </button>
                </Dialog.Close>
              </div>
              <div className="wizard-form">
                <h3 className="wizard-title">Robot</h3>
                <NumField
                  label="Wheel Radius"
                  suffix="cm"
                  title="Radius of the drive wheels"
                  value={robot.wheelRadius}
                  onChange={(v) => { onRobotChange({ ...robot, wheelRadius: v }); }}
                />
                <NumField
                  label="Wheel Base"
                  suffix="cm"
                  title="Distance between the two drive wheels (center to center)"
                  value={robot.wheelBase}
                  onChange={(v) => { onRobotChange({ ...robot, wheelBase: v }); }}
                />
                <span className="sub-label">Corners (cm, robot frame)</span>
                <div className="corner-list">
                  {robot.corners.map((c, i) => (
                    <div key={i} className="waypoint-row">
                      <span className="wp-idx">{i + 1}</span>
                      <NumField
                        label="x"
                        value={c.x}
                        step={1}
                        onChange={(v) => { updateCorner(i, "x", v); }}
                      />
                      <NumField
                        label="y"
                        value={c.y}
                        step={1}
                        onChange={(v) => { updateCorner(i, "y", v); }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
