import { Check, ChevronDown, ChevronRight, Clipboard, Copy01, DotsVertical, Download01, Edit02, HelpCircle, RefreshCw01, Tool01, Upload01 } from "@untitledui/icons";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Tooltip from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import HelpDialog from "./HelpDialog";
import { AVATARS } from "../avatars";
import { generateProgram } from "../programCodegen";
import type {
  AppState,
  ControllerParams,
  FieldConfig,
  Pose,
  RobotConfig,
  Segment,
} from "../types";
import { DEFAULT_FIELD } from "../types";
import type { SegmentWithRefs } from "../yjs/yjsDoc";
import type { Peer } from "../yjs/useYjs";
import NumField from "./NumField";

const REPOSITORY_URL = "https://github.com/damz/path-planner";
const GITHUB_MARK_PATH =
  "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z";

interface ConfigPanelProps {
  field: FieldConfig;
  robot: RobotConfig;
  controller: ControllerParams;
  startPose: Pose;
  segments: SegmentWithRefs[];
  animating: boolean;
  peers: Peer[];
  onFieldChange: (f: FieldConfig) => void;
  onControllerChange: (c: ControllerParams) => void;
  onImportState: (s: AppState) => void;
  onOpenTuning: () => void;
  onOpenRobot: () => void;
  children?: ReactNode;
}

export default function ConfigPanel({
  field,
  robot,
  controller,
  startPose,
  segments,
  animating,
  peers,
  onFieldChange,
  onControllerChange,
  onImportState,
  onOpenTuning,
  onOpenRobot,
  children,
}: ConfigPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [programCopied, setProgramCopied] = useState(false);
  const [controllerOpen, setControllerOpen] = useState(false);

  const fieldDims = useMemo(() => {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(field.svg, "image/svg+xml");
      const root = doc.documentElement;
      const viewBox = root.getAttribute("viewBox");
      if (viewBox) {
        const parts = viewBox.split(/[\s,]+/).map(Number);
        if (parts.length >= 4) return { w: parts[2], h: parts[3] };
      }
    } catch { /* ignore */ }
    return null;
  }, [field.svg]);

  function plainSegments(): Segment[] {
    return segments.map((s) => ({
      waypoints: s.waypoints.map(({ x, y, theta }) => ({ x, y, theta })),
      overrides: s.overrides,
      before: s.before,
      after: s.after,
    }));
  }

  function copyJson() {
    const state: AppState = { field, robot, controller, startPose, segments: plainSegments() };
    void navigator.clipboard.writeText(JSON.stringify(state, null, 2));
  }

  function copyProgram() {
    const program = generateProgram(robot, controller, startPose, plainSegments());
    void navigator.clipboard.writeText(program).then(() => {
      setProgramCopied(true);
      window.setTimeout(() => { setProgramCopied(false); }, 1500);
    });
  }

  async function importJson() {
    const text = await navigator.clipboard.readText();
    try {
      const state = JSON.parse(text) as Omit<AppState, "startPose" | "segments"> & { startPose?: Pose; segments?: Segment[] };
      // Handle old format without startPose: extract from first segment
      if (!state.startPose && state.segments && state.segments.length > 0 && state.segments[0].waypoints.length > 0) {
        state.startPose = state.segments[0].waypoints.shift();
      }
      state.startPose ??= { x: 0, y: 0, theta: 0 };
      state.segments ??= [];
      onImportState(state as AppState);
    } catch {
      // ignore invalid JSON
    }
  }

  function downloadSvg() {
    const blob = new Blob([field.svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "field.svg";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleSvgLoad(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onFieldChange({ svg: reader.result as string });
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div className={`config-panel${animating ? " disabled" : ""}`}>
      <div className="panel-header">
        <h2>Path Planner</h2>
        <div className="panel-header-actions">
        <button type="button" className="icon-btn" title="Copy program" onClick={copyProgram}>
          {programCopied ? <Check size={16} /> : <Copy01 size={16} />}
        </button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button type="button" className="icon-btn" title="Menu">
              <DotsVertical size={16} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu-content" sideOffset={4} align="end">
              <DropdownMenu.Label className="menu-label">State</DropdownMenu.Label>
              <DropdownMenu.Item className="menu-item" onSelect={copyJson}>
                <Copy01 size={14} /> Copy JSON
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={() => { void importJson(); }}>
                <Clipboard size={14} /> Paste JSON
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Label className="menu-label">
                Field{fieldDims ? ` (${fieldDims.w} × ${fieldDims.h})` : ""}
              </DropdownMenu.Label>
              <DropdownMenu.Item className="menu-item" onSelect={() => { fileRef.current?.click(); }}>
                <Upload01 size={14} /> Load SVG
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={downloadSvg}>
                <Download01 size={14} /> Download SVG
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={() => { onFieldChange(DEFAULT_FIELD); }}>
                <RefreshCw01 size={14} /> Reset
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Label className="menu-label">Robot</DropdownMenu.Label>
              <DropdownMenu.Item className="menu-item" onSelect={onOpenRobot}>
                <Edit02 size={14} /> Edit Robot
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={onOpenTuning}>
                <Tool01 size={14} /> Tuning Wizard
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        </div>
      </div>
      <input ref={fileRef} type="file" accept=".svg" style={{ display: "none" }}
        onChange={handleSvgLoad} />

      <div className="section-header">
        <h3>
          <button
            type="button"
            className="collapse-toggle"
            aria-expanded={controllerOpen}
            onClick={() => { setControllerOpen(!controllerOpen); }}
          >
            {controllerOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            Default Controller
          </button>
        </h3>
      </div>
      {controllerOpen ? (
        <>
          <NumField
            label="v_max (cm/s)"
            title="Maximum linear velocity of the robot"
            value={controller.vMax}
            step={1}
            onChange={(v) => { onControllerChange({ ...controller, vMax: v }); }}
          />
          <NumField
            label="k1"
            title="Ratio of heading convergence to distance convergence. k1=0 gives straight lines; larger values align heading earlier, producing more curved paths. (Paper: k_phi, default 1)"
            value={controller.k1}
            onChange={(v) => { onControllerChange({ ...controller, k1: v }); }}
          />
          <NumField
            label="k2"
            title="Steering gain — how fast heading converges to the reference. Higher = tighter corrections. Must be >0, k2>>1 recommended. (Paper: k_delta, default 3)"
            value={controller.k2}
            onChange={(v) => { onControllerChange({ ...controller, k2: v }); }}
          />
          <NumField
            label="beta"
            title="Velocity scaling with curvature: v = v_max / (1 + beta * |kappa|^lambda). Higher = slower on curves. Must be >0. (Paper default: 0.4)"
            value={controller.beta}
            onChange={(v) => { onControllerChange({ ...controller, beta: v }); }}
          />
          <NumField
            label="lambda"
            title="Curvature exponent in velocity formula. Higher = velocity stays near v_max at low curvature but drops more steeply. Must be >1. (Paper default: 2)"
            value={controller.lambda}
            onChange={(v) => { onControllerChange({ ...controller, lambda: v }); }}
          />
          <NumField
            label="r_thresh (cm)"
            title="Distance threshold for waypoint switching and final approach slowdown"
            value={controller.rThresh}
            onChange={(v) => { onControllerChange({ ...controller, rThresh: v }); }}
          />
        </>
      ) : (
        <p className="collapse-summary">
          v_max {controller.vMax} · k1 {controller.k1} · k2 {controller.k2} · β {controller.beta} · λ {controller.lambda} · r {controller.rThresh}
        </p>
      )}

      {children}

      <div style={{ flex: 1 }} />
      <div className="panel-footer">
        <div className="footer-links">
          <button type="button" className="help-link" onClick={() => { setHelpOpen(true); }}>
            <HelpCircle size={14} /> Help
          </button>
          <a className="help-link" href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer">
            <svg width={14} height={14} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d={GITHUB_MARK_PATH} />
            </svg>
            GitHub
          </a>
        </div>
        {peers.length > 0 && (() => {
          const MAX_SHOWN = 5;
          const shown = peers.slice(0, MAX_SHOWN);
          const overflow = peers.length - MAX_SHOWN;
          return (
            <Tooltip.Provider delayDuration={200}>
              <div className="peer-stack">
                {shown.map((p) => {
                  const av = AVATARS[p.avatar % AVATARS.length];
                  return (
                    <Tooltip.Root key={p.clientId}>
                      <Tooltip.Trigger asChild>
                        <div className="peer-chip" style={{ borderColor: p.color, background: p.color }}>
                          <svg width={16} height={16} viewBox="0 0 24 24"
                            fill="none" stroke="#fff" strokeWidth="2"
                            strokeLinecap="round" strokeLinejoin="round"
                          >
                            <path d={av.path} />
                          </svg>
                        </div>
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Content className="tooltip-content" sideOffset={4}>
                          {av.name}
                        </Tooltip.Content>
                      </Tooltip.Portal>
                    </Tooltip.Root>
                  );
                })}
                {overflow > 0 && (
                  <div className="peer-chip peer-overflow">
                    +{overflow}
                  </div>
                )}
              </div>
            </Tooltip.Provider>
          );
        })()}
      </div>
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}
