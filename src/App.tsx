import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import * as Y from "yjs";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import ConfigPanel from "./components/ConfigPanel";
import ConfirmDialog from "./components/ConfirmDialog";
import FieldCanvas from "./components/FieldCanvas";
import SimulationOutput from "./components/SimulationOutput";
import WaypointPanel from "./components/WaypointPanel";
import { generateProgram } from "./programCodegen";
import { useSegmentTrajectories, useSimulation } from "./sim/useSimulation";
import type { Pose, RobotConfig, SegmentCodeKey } from "./types";
import type { WaypointRef } from "./yjs/yjsDoc";
import {
  useYjsSession,
  useYjsReady,
  useYjsField,
  useYjsRobot,
  useYjsController,
  useYjsStartPose,
  useYjsSegments,
  useYjsMutations,
  usePresence,
  usePeers,
} from "./yjs/useYjs";

export interface ModalOutletContext {
  doc: Y.Doc
  sessionId: string
  robot: RobotConfig
  tuningRequired: boolean
  onClose: () => void
  onRobotChange: (robot: RobotConfig) => void
}

export default function App() {
  const { sessionId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  if (!sessionId) throw new Error("missing sessionId");
  const session = useYjsSession(sessionId);
  const { doc, awareness } = session;
  const ready = useYjsReady(session);
  const field = useYjsField(doc);
  const robot = useYjsRobot(doc);
  const controller = useYjsController(doc);
  const startPose = useYjsStartPose(doc);
  const segments = useYjsSegments(doc);
  const mutations = useYjsMutations(doc);

  const [animating, setAnimating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [animStartIdx, setAnimStartIdx] = useState(0);

  const tuningOpen = location.pathname.endsWith("/tuning")

  // Force tuning wizard on untuned projects (only after doc is synced)
  useEffect(() => {
    if (ready && !robot.tuned && !tuningOpen) {
      void navigate(`/${sessionId}/tuning`, { replace: true });
    }
  }, [ready, robot.tuned, tuningOpen, navigate, sessionId]);

  // Derive segment index from query param (1-indexed), clamp to valid range
  const segmentParam = searchParams.get("segment");
  const parsedIdx = segmentParam ? parseInt(segmentParam, 10) - 1 : 0;
  const safeIdx = Math.max(0, Math.min(parsedIdx, segments.length - 1));

  // If segment param is out of range or missing, fix it
  if (!tuningOpen && robot.tuned && (safeIdx !== parsedIdx || !segmentParam)) {
    setSearchParams({ segment: String(safeIdx + 1) }, { replace: true });
  }

  const setCurrentIdx = useCallback((idx: number | ((prev: number) => number)) => {
    const next = typeof idx === "function" ? idx(safeIdx) : idx;
    setSearchParams({ segment: String(next + 1) });
  }, [setSearchParams, safeIdx]);

  const closeModal = useCallback(() => {
    void navigate(".");
  }, [navigate]);

  const openTuning = useCallback(() => {
    void navigate(`/${sessionId}/tuning`);
  }, [navigate, sessionId]);

  const openRobot = useCallback(() => {
    void navigate(`/${sessionId}/robot`);
  }, [navigate, sessionId]);

  const { setCursor, remoteCursors } = usePresence(session, safeIdx);
  const peers = usePeers(awareness);

  const currentSegment = segments[safeIdx];

  const program = useMemo(
    () => generateProgram(robot, controller, startPose, segments, { simulatorMarkers: true }),
    [robot, controller, startPose, segments],
  );
  const simulation = useSimulation(program, robot, startPose, field);
  const trajectories = useSegmentTrajectories(simulation.result, segments.length);
  const trajectory = trajectories[safeIdx];
  const overrides = currentSegment.overrides;

  // Compute effective waypoints: [segStart, ...segment.waypoints]
  const effectiveWaypoints: WaypointRef[] = useMemo(() => {
    let segStart: WaypointRef;
    if (safeIdx === 0) {
      segStart = startPose;
    } else {
      const prevSeg = segments[safeIdx - 1];
      if (prevSeg.waypoints.length > 0) {
        segStart = prevSeg.waypoints[prevSeg.waypoints.length - 1];
      } else {
        let s = startPose;
        for (let i = 0; i < safeIdx; i++) {
          const seg = segments[i];
          if (seg.waypoints.length > 0) {
            s = seg.waypoints[seg.waypoints.length - 1];
          }
        }
        segStart = s;
      }
    }
    return [segStart, ...currentSegment.waypoints];
  }, [safeIdx, startPose, segments, currentSegment.waypoints]);

  const handleCodeChange = useCallback((key: SegmentCodeKey, code: string) => {
    mutations.setSegmentCode(safeIdx, key, code);
  }, [mutations, safeIdx]);

  const handleOverridesChange = useCallback((o: typeof overrides) => {
    mutations.setOverrides(safeIdx, o);
  }, [mutations, safeIdx]);

  const handleImportState = useCallback((s: Parameters<typeof mutations.seedDoc>[0]) => {
    mutations.seedDoc(s);
    setCurrentIdx(0);
  }, [mutations, setCurrentIdx]);

  const handleAddSegmentBefore = useCallback(() => {
    mutations.insertSegment(safeIdx);
    // Current segment shifts right; stay on the new empty one
  }, [mutations, safeIdx]);

  const handleAddSegmentAfter = useCallback(() => {
    mutations.insertSegment(safeIdx + 1);
    setCurrentIdx(safeIdx + 1);
  }, [mutations, safeIdx, setCurrentIdx]);

  const handleDeleteSegment = useCallback(() => {
    mutations.deleteSegment(safeIdx);
    setCurrentIdx(Math.min(safeIdx, Math.max(0, segments.length - 2)));
  }, [mutations, safeIdx, segments.length, setCurrentIdx]);

  const handlePlay = useCallback(() => {
    if (!animating) setAnimStartIdx(safeIdx);
    setAnimating(true);
    setPlaying(true);
  }, [animating, safeIdx]);

  const handlePause = useCallback(() => {
    setPlaying(false);
  }, []);

  const handleStop = useCallback(() => {
    setAnimating(false);
    setPlaying(false);
    setCurrentIdx(animStartIdx);
  }, [animStartIdx, setCurrentIdx]);

  const handleSegmentFinished = useCallback(() => {
    setCurrentIdx((prev) => {
      // Skip segments where the robot does not move
      let next = prev + 1;
      while (next < segments.length && trajectories[next].length < 2) {
        next++;
      }
      if (next < segments.length) return next;
      // All segments done — return to the segment that started the animation
      setAnimating(false);
      setPlaying(false);
      return animStartIdx;
    });
  }, [segments.length, trajectories, setCurrentIdx, animStartIdx]);

  // --- Ref-based callbacks ---

  const handleMoveWaypoint = useCallback((ref: Y.Map<number>, x: number, y: number) => {
    mutations.patchPose(ref, { x, y });
  }, [mutations]);

  const handleRotateWaypoint = useCallback((ref: Y.Map<number>, theta: number) => {
    mutations.patchPose(ref, { theta });
  }, [mutations]);

  const handleAppendWaypoint = useCallback((pose: Pose) => {
    mutations.appendWaypoint(safeIdx, pose);
  }, [mutations, safeIdx]);

  const handleInsertWaypoint = useCallback((effectiveIdx: number, pose: Pose) => {
    const targetIdx = effectiveIdx - 1;
    if (targetIdx < 0) {
      mutations.insertWaypoint(safeIdx, 0, pose);
    } else {
      mutations.insertWaypoint(safeIdx, targetIdx, pose);
    }
  }, [mutations, safeIdx]);

  const handleDeleteWaypoint = useCallback((ref: Y.Map<number>) => {
    mutations.removeWaypoint(safeIdx, ref);
  }, [mutations, safeIdx]);

  // Canvas right-click delete goes through a confirmation dialog
  const [pendingCanvasDelete, setPendingCanvasDelete] = useState<Y.Map<number> | null>(null);
  const handleCanvasDeleteRequest = useCallback((ref: Y.Map<number>) => {
    setPendingCanvasDelete(ref);
  }, []);

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "panel-layout",
    panelIds: ["sidebar", "canvas"],
  });

  return (
    <Group orientation="horizontal" className="app" defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged}>
      <Panel id="sidebar" minSize="200px" maxSize="500px">
        <ConfigPanel
          field={field}
          robot={robot}
          controller={controller}
          startPose={startPose}
          segments={segments}
          animating={animating}
          peers={peers}
          onFieldChange={mutations.setField}
          onControllerChange={mutations.setController}
          onImportState={handleImportState}
          onOpenTuning={openTuning}
          onOpenRobot={openRobot}
        >
          <WaypointPanel
            waypoints={effectiveWaypoints}
            overrides={overrides}
            before={currentSegment.before}
            after={currentSegment.after}
            controller={controller}
            currentSegment={safeIdx}
            totalSegments={segments.length}
            animating={animating}
            onMoveWaypoint={handleMoveWaypoint}
            onRotateWaypoint={handleRotateWaypoint}
            onDeleteWaypoint={handleDeleteWaypoint}
            onOverridesChange={handleOverridesChange}
            onCodeChange={handleCodeChange}
            onPrev={() => { setCurrentIdx((i) => Math.max(0, i - 1)); }}
            onNext={() => { setCurrentIdx((i) => Math.min(segments.length - 1, i + 1)); }}
            onAddBefore={handleAddSegmentBefore}
            onAddAfter={handleAddSegmentAfter}
            onDelete={handleDeleteSegment}
          />
        </ConfigPanel>
      </Panel>
      <Separator className="resize-handle" />
      <Panel id="canvas">
        <div className="canvas-stack">
        <FieldCanvas
          field={field}
          robot={robot}
          trajectory={trajectory}
          waypoints={effectiveWaypoints}
          animating={animating}
          playing={playing}
          remoteCursors={remoteCursors}
          onCursorMove={setCursor}
          onMoveWaypoint={handleMoveWaypoint}
          onRotateWaypoint={handleRotateWaypoint}
          onAppendWaypoint={handleAppendWaypoint}
          onInsertWaypoint={handleInsertWaypoint}
          onDeleteWaypoint={handleCanvasDeleteRequest}
          onPlay={handlePlay}
          onPause={handlePause}
          onExitAnimation={handleStop}
          onSegmentFinished={handleSegmentFinished}
        />
        <SimulationOutput result={simulation.result} running={simulation.running} />
        </div>
      </Panel>
      <Outlet context={{
        doc,
        sessionId,
        robot,
        tuningRequired: !robot.tuned,
        onClose: closeModal,
        onRobotChange: (r: RobotConfig) => { mutations.setRobot(r) },
      } satisfies ModalOutletContext} />
      <ConfirmDialog
        open={pendingCanvasDelete !== null}
        title="Delete waypoint?"
        description="This waypoint will be permanently removed."
        onConfirm={() => { if (pendingCanvasDelete) handleDeleteWaypoint(pendingCanvasDelete); setPendingCanvasDelete(null); }}
        onCancel={() => { setPendingCanvasDelete(null); }}
      />
    </Group>
  );
}
