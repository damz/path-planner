import { useState } from "react";
import * as Y from "yjs";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy01, DotsVertical, Plus, Trash01, XClose } from "@untitledui/icons";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { ControllerParams, Pose, SegmentOverrides } from "../types";
import type { WaypointRef } from "../yjs/yjsDoc";
import ConfirmDialog from "./ConfirmDialog";
import NumField from "./NumField";

/** All overridable keys with their UI labels and defaults from global controller. */
const OVERRIDE_DEFS: { key: keyof SegmentOverrides; label: string; step?: number; isBoolean?: boolean }[] = [
  { key: "reverse", label: "Reverse", isBoolean: true },
  { key: "vMax", label: "v_max (cm/s)", step: 1 },
  { key: "k1", label: "k1" },
  { key: "k2", label: "k2" },
  { key: "beta", label: "beta" },
  { key: "lambda", label: "lambda" },
  { key: "rThresh", label: "r_thresh (cm)" },
];

function defaultForKey(key: keyof SegmentOverrides, controller: ControllerParams): number | boolean {
  if (key === "reverse") return true;
  return controller[key];
}

interface WaypointPanelProps {
  waypoints: WaypointRef[];  // effective waypoints including start
  overrides: SegmentOverrides;
  controller: ControllerParams;
  currentSegment: number;
  totalSegments: number;
  animating: boolean;
  onMoveWaypoint: (ref: Y.Map<number>, x: number, y: number) => void;
  onRotateWaypoint: (ref: Y.Map<number>, theta: number) => void;
  onDeleteWaypoint: (ref: Y.Map<number>) => void;
  onOverridesChange: (o: SegmentOverrides) => void;
  onPrev: () => void;
  onNext: () => void;
  onAddBefore: () => void;
  onAddAfter: () => void;
  onDelete: () => void;
}

export default function WaypointPanel({
  waypoints,
  overrides,
  controller,
  currentSegment,
  totalSegments,
  animating,
  onMoveWaypoint,
  onRotateWaypoint,
  onDeleteWaypoint,
  onOverridesChange,
  onPrev,
  onNext,
  onAddBefore,
  onAddAfter,
  onDelete,
}: WaypointPanelProps) {
  const [confirmWp, setConfirmWp] = useState<Y.Map<number> | null>(null);
  const [confirmSegment, setConfirmSegment] = useState(false);

  function updateWaypoint(wp: WaypointRef, key: keyof Pose, value: number) {
    if (key === "theta") {
      onRotateWaypoint(wp._ref, value);
    } else {
      const x = key === "x" ? value : wp.x;
      const y = key === "y" ? value : wp.y;
      onMoveWaypoint(wp._ref, x, y);
    }
  }

  function copyPoses() {
    // Skip the first waypoint (start pose)
    const poses = waypoints.slice(1).map((w) => {
      const x = Math.round(w.x * 10) / 10;
      const y = Math.round(w.y * 10) / 10;
      const theta = Math.round(w.theta * 1000) / 1000;
      return `Pose(${x}, ${y}, ${theta})`;
    });

    // Effective controller params (global + per-segment overrides)
    const p = {
      vMax: overrides.vMax ?? controller.vMax,
      k1: overrides.k1 ?? controller.k1,
      k2: overrides.k2 ?? controller.k2,
      beta: overrides.beta ?? controller.beta,
      lambda: overrides.lambda ?? controller.lambda,
      rThresh: overrides.rThresh ?? controller.rThresh,
    };
    const reverse = overrides.reverse ?? false;

    const lines: string[] = [];
    if (currentSegment === 0) {
      const start = waypoints[0];
      const sx = Math.round(start.x * 10) / 10;
      const sy = Math.round(start.y * 10) / 10;
      const stheta = Math.round(start.theta * 1000) / 1000;
      lines.push(`o.reset(Pose(${sx}, ${sy}, ${stheta}))`);
    }
    lines.push(
      `c = GracefulController(o, k, [${poses.join(", ")}], v_max=${p.vMax}, k1=${p.k1}, k2=${p.k2}, beta=${p.beta}, lam=${p.lambda}, r_thresh=${p.rThresh}, reverse=${reverse ? "True" : "False"})`,
      "",
      "while True:",
      "    s = Step()",
      "    o.update(s)",
      "    if not c.update(s):",
      "        break",
    );
    void navigator.clipboard.writeText(lines.join("\n"));
  }

  const activeKeys = Object.keys(overrides) as (keyof SegmentOverrides)[];
  const availableDefs = OVERRIDE_DEFS.filter((d) => overrides[d.key] === undefined);

  function addOverride(key: keyof SegmentOverrides) {
    onOverridesChange({ ...overrides, [key]: defaultForKey(key, controller) });
  }

  function removeOverride(key: keyof SegmentOverrides) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructure to omit `key`
    const { [key]: _omitted, ...next } = overrides;
    onOverridesChange(next);
  }

  function setOverride(key: keyof SegmentOverrides, value: number | boolean) {
    onOverridesChange({ ...overrides, [key]: value });
  }

  return (
    <div className={animating ? "disabled" : undefined}>
      <div className="segment-nav">
        <button type="button" onClick={onPrev} disabled={currentSegment === 0 || animating}>
          <ChevronLeft size={16} />
        </button>
        <span style={{ flex: 1, textAlign: "center" }}>
          Segment {currentSegment + 1} / {totalSegments}
        </span>
        <button type="button" onClick={onNext} disabled={currentSegment === totalSegments - 1 || animating}>
          <ChevronRight size={16} />
        </button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button type="button" title="Add segment" disabled={animating}>
              <Plus size={16} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu-content" sideOffset={4} align="end">
              <DropdownMenu.Item className="menu-item" onSelect={onAddBefore}>
                <ArrowLeft size={14} /> Insert before
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={onAddAfter}>
                <ArrowRight size={14} /> Insert after
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <button type="button" onClick={() => { if (waypoints.length <= 1) { onDelete(); } else { setConfirmSegment(true); } }} title="Delete segment" disabled={animating || totalSegments <= 1}>
          <Trash01 size={16} />
        </button>
      </div>

      <div className="section-header">
        <h3>Overrides ({activeKeys.length})</h3>
        {availableDefs.length > 0 && !animating && (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button type="button" className="icon-btn" title="Add override">
                <Plus size={16} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu-content" sideOffset={4} align="end">
                {availableDefs.map((d) => (
                  <DropdownMenu.Item key={d.key} className="menu-item" onSelect={() => { addOverride(d.key); }}>
                    {d.label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </div>
      {activeKeys.length > 0 && (
        <div className="override-list">
          {OVERRIDE_DEFS.filter((d) => overrides[d.key] !== undefined).map((d) => (
            <div key={d.key} className="override-row">
              {d.isBoolean ? (
                <label className="override-toggle">
                  <input
                    type="checkbox"
                    checked={overrides[d.key] as boolean}
                    onChange={(e) => { setOverride(d.key, e.target.checked); }}
                  />
                  <span>{d.label}</span>
                </label>
              ) : (
                <NumField
                  label={d.label}
                  value={overrides[d.key] as number}
                  step={d.step}
                  onChange={(v) => { setOverride(d.key, v); }}
                />
              )}
              <button
                type="button"
                className="delete-btn"
                onClick={() => { removeOverride(d.key); }}
                title={`Remove ${d.label} override`}
              >
                <XClose size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {activeKeys.length === 0 && (
        <p className="hint">No overrides — using global controller</p>
      )}

      <div className="section-header">
        <h3>Waypoints ({waypoints.length})</h3>
        {waypoints.length > 0 && !animating && (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button type="button" className="icon-btn" title="Waypoint actions">
                <DotsVertical size={16} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu-content" sideOffset={4} align="end">
                <DropdownMenu.Item className="menu-item" onSelect={copyPoses}>
                  <Copy01 size={14} /> Copy as Python
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </div>
      <div className="waypoint-list">
        {waypoints.map((w, i) => {
          const isStart = i === 0;
          return (
            <div key={i} className="waypoint-row">
              <span className="wp-idx">{isStart ? "S" : i}</span>
              <NumField
                label="x"
                value={Math.round(w.x * 10) / 10}
                step={1}
                onChange={(v) => { updateWaypoint(w, "x", v); }}
              />
              <NumField
                label="y"
                value={Math.round(w.y * 10) / 10}
                step={1}
                onChange={(v) => { updateWaypoint(w, "y", v); }}
              />
              <NumField
                label="θ°"
                value={Math.round((w.theta * 180) / Math.PI * 10) / 10}
                step={5}
                onChange={(v) => { updateWaypoint(w, "theta", (v * Math.PI) / 180); }}
              />
              {isStart ? (
                <span style={{ width: 20 }} />
              ) : (
                <button
                  type="button"
                  className="delete-btn"
                  onClick={() => { setConfirmWp(w._ref); }}
                  title="Delete waypoint"
                >
                  <XClose size={14} />
                </button>
              )}
            </div>
          );
        })}
        {waypoints.length <= 1 && (
          <p className="hint">Click on the field to add waypoints</p>
        )}
      </div>

      <ConfirmDialog
        open={confirmWp !== null}
        title="Delete waypoint?"
        description="This waypoint will be permanently removed."
        onConfirm={() => { if (confirmWp) onDeleteWaypoint(confirmWp); setConfirmWp(null); }}
        onCancel={() => { setConfirmWp(null); }}
      />

      <ConfirmDialog
        open={confirmSegment}
        title="Delete segment?"
        description={`Segment ${currentSegment + 1} and all its waypoints will be permanently removed.`}
        onConfirm={() => { onDelete(); setConfirmSegment(false); }}
        onCancel={() => { setConfirmSegment(false); }}
      />
    </div>
  );
}
