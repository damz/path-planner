import * as Y from "yjs";
import type {
  ControllerParams,
  FieldConfig,
  Pose,
  RobotConfig,
  Segment,
  SegmentCodeKey,
  SegmentOverrides,
} from "../types";
import {
  DEFAULT_CONTROLLER,
  DEFAULT_FIELD,
  DEFAULT_ROBOT,
  DEFAULT_START_POSE,
} from "../types";

// --- WaypointRef: a Pose carrying its Y.Map backing reference ---

export interface WaypointRef extends Pose {
  _ref: Y.Map<number>;
}

// --- Shared type accessors ---

export function getFieldMap(doc: Y.Doc): Y.Map<string> {
  return doc.getMap("field");
}

export function getRobotMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("robot");
}

export function getControllerMap(doc: Y.Doc): Y.Map<number> {
  return doc.getMap("controller");
}

export function getSegmentsArray(doc: Y.Doc): Y.Array<Y.Map<unknown>> {
  return doc.getArray("segments");
}

export function getStartPoseMap(doc: Y.Doc): Y.Map<number> {
  return doc.getMap("startPose");
}

// --- Y.Doc → plain state ---

function yMapToWaypointRef(m: Y.Map<number>): WaypointRef {
  return {
    x: m.get("x") ?? 0,
    y: m.get("y") ?? 0,
    theta: m.get("theta") ?? 0,
    _ref: m,
  };
}

function yMapToPoint(m: Y.Map<number>): { x: number; y: number } {
  return { x: m.get("x") ?? 0, y: m.get("y") ?? 0 };
}

export function readField(doc: Y.Doc): FieldConfig {
  const m = getFieldMap(doc);
  return { svg: m.get("svg") ?? DEFAULT_FIELD.svg };
}

export function readRobot(doc: Y.Doc): RobotConfig {
  const m = getRobotMap(doc);
  const cornersArr = m.get("corners") as Y.Array<Y.Map<number>> | undefined;
  const corners = cornersArr
    ? cornersArr.toArray().map(yMapToPoint)
    : DEFAULT_ROBOT.corners;
  return {
    leftPort: (m.get("leftPort") as string | undefined) ?? DEFAULT_ROBOT.leftPort,
    rightPort: (m.get("rightPort") as string | undefined) ?? DEFAULT_ROBOT.rightPort,
    leftDir: (m.get("leftDir") as number | undefined) ?? DEFAULT_ROBOT.leftDir,
    rightDir: (m.get("rightDir") as number | undefined) ?? DEFAULT_ROBOT.rightDir,
    wheelRadius: (m.get("wheelRadius") as number | undefined) ?? DEFAULT_ROBOT.wheelRadius,
    wheelBase: (m.get("wheelBase") as number | undefined) ?? DEFAULT_ROBOT.wheelBase,
    tuned: (m.get("tuned") as boolean | undefined) ?? DEFAULT_ROBOT.tuned,
    corners,
  };
}

export function readController(doc: Y.Doc): ControllerParams {
  const m = getControllerMap(doc);
  return {
    vMax: m.get("vMax") ?? DEFAULT_CONTROLLER.vMax,
    k1: m.get("k1") ?? DEFAULT_CONTROLLER.k1,
    k2: m.get("k2") ?? DEFAULT_CONTROLLER.k2,
    beta: m.get("beta") ?? DEFAULT_CONTROLLER.beta,
    lambda: m.get("lambda") ?? DEFAULT_CONTROLLER.lambda,
    rThresh: m.get("rThresh") ?? DEFAULT_CONTROLLER.rThresh,
  };
}

export function readStartPose(doc: Y.Doc): WaypointRef {
  const m = getStartPoseMap(doc);
  return yMapToWaypointRef(m);
}

export interface SegmentWithRefs {
  waypoints: WaypointRef[];
  overrides: SegmentOverrides;
  before: string;
  after: string;
}

function readSegmentWithRefs(m: Y.Map<unknown>): SegmentWithRefs {
  const wpArr = m.get("waypoints") as Y.Array<Y.Map<number>> | undefined;
  const ovMap = m.get("overrides") as Y.Map<unknown> | undefined;

  const waypoints = wpArr ? wpArr.toArray().map(yMapToWaypointRef) : [];

  const overrides: SegmentOverrides = {};
  if (ovMap) {
    for (const [k, v] of ovMap.entries()) {
      (overrides as Record<string, unknown>)[k] = v;
    }
  }

  return {
    waypoints,
    overrides,
    before: (m.get("before") as string | undefined) ?? "",
    after: (m.get("after") as string | undefined) ?? "",
  };
}

export function readSegments(doc: Y.Doc): SegmentWithRefs[] {
  const arr = getSegmentsArray(doc);
  if (arr.length === 0) return [{ waypoints: [], overrides: {}, before: "", after: "" }];
  return arr.toArray().map(readSegmentWithRefs);
}

// --- Plain state → Y.Doc mutations ---

function poseToYMap(p: Pose): Y.Map<number> {
  const m = new Y.Map<number>();
  m.set("x", p.x);
  m.set("y", p.y);
  m.set("theta", p.theta);
  return m;
}

function pointToYMap(p: { x: number; y: number }): Y.Map<number> {
  const m = new Y.Map<number>();
  m.set("x", p.x);
  m.set("y", p.y);
  return m;
}

function segmentToYMap(seg: Segment): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  const wps = new Y.Array<Y.Map<number>>();
  wps.push(seg.waypoints.map(poseToYMap));
  m.set("waypoints", wps);
  const ov = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(seg.overrides)) {
    ov.set(k, v);
  }
  m.set("overrides", ov);
  if (seg.before) m.set("before", seg.before);
  if (seg.after) m.set("after", seg.after);
  return m;
}

export function writeField(doc: Y.Doc, field: FieldConfig): void {
  const m = getFieldMap(doc);
  doc.transact(() => {
    m.set("svg", field.svg);
  });
}

export function writeRobot(doc: Y.Doc, robot: RobotConfig): void {
  const m = getRobotMap(doc);
  doc.transact(() => {
    m.set("leftPort", robot.leftPort);
    m.set("rightPort", robot.rightPort);
    m.set("leftDir", robot.leftDir);
    m.set("rightDir", robot.rightDir);
    m.set("wheelRadius", robot.wheelRadius);
    m.set("wheelBase", robot.wheelBase);
    m.set("tuned", robot.tuned);
    const corners = new Y.Array<Y.Map<number>>();
    corners.push(robot.corners.map(pointToYMap));
    m.set("corners", corners);
  });
}

export function writeController(doc: Y.Doc, controller: ControllerParams): void {
  const m = getControllerMap(doc);
  doc.transact(() => {
    m.set("vMax", controller.vMax);
    m.set("k1", controller.k1);
    m.set("k2", controller.k2);
    m.set("beta", controller.beta);
    m.set("lambda", controller.lambda);
    m.set("rThresh", controller.rThresh);
  });
}

export function writeOverrides(doc: Y.Doc, segIdx: number, overrides: SegmentOverrides): void {
  const arr = getSegmentsArray(doc);
  const seg = arr.get(segIdx) as Y.Map<unknown> | undefined;
  if (!seg) return;
  doc.transact(() => {
    const ov = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(overrides)) {
      ov.set(k, v);
    }
    seg.set("overrides", ov);
  });
}

export function writeSegmentCode(doc: Y.Doc, segIdx: number, key: SegmentCodeKey, code: string): void {
  const seg = getSegmentsArray(doc).get(segIdx) as Y.Map<unknown> | undefined;
  if (!seg) return;
  doc.transact(() => {
    seg.set(key, code);
  });
}

// --- Fine-grained pose mutations ---

/** Mutate an existing Y.Map in-place. Works regardless of array reordering. */
export function patchPose(ref: Y.Map<number>, patch: Partial<Pose>): void {
  const doc = ref.doc;
  if (!doc) return;
  doc.transact(() => {
    if (patch.x !== undefined) ref.set("x", patch.x);
    if (patch.y !== undefined) ref.set("y", patch.y);
    if (patch.theta !== undefined) ref.set("theta", patch.theta);
  });
}

/** Insert a waypoint at position `atIdx` within segment `segIdx`. */
export function insertWaypoint(doc: Y.Doc, segIdx: number, atIdx: number, pose: Pose): void {
  const arr = getSegmentsArray(doc);
  const seg = arr.get(segIdx) as Y.Map<unknown> | undefined;
  if (!seg) return;
  const wpArr = seg.get("waypoints") as Y.Array<Y.Map<number>>;
  doc.transact(() => {
    wpArr.insert(atIdx, [poseToYMap(pose)]);
  });
}

/** Remove a waypoint by its Y.Map reference. */
export function removeWaypoint(doc: Y.Doc, segIdx: number, ref: Y.Map<number>): void {
  const arr = getSegmentsArray(doc);
  const seg = arr.get(segIdx) as Y.Map<unknown> | undefined;
  if (!seg) return;
  const wpArr = seg.get("waypoints") as Y.Array<Y.Map<number>>;
  doc.transact(() => {
    const items = wpArr.toArray();
    const idx = items.indexOf(ref);
    if (idx >= 0) wpArr.delete(idx, 1);
  });
}

/** Append a waypoint at the end of segment `segIdx`. */
export function appendWaypoint(doc: Y.Doc, segIdx: number, pose: Pose): void {
  const arr = getSegmentsArray(doc);
  const seg = arr.get(segIdx) as Y.Map<unknown> | undefined;
  if (!seg) return;
  const wpArr = seg.get("waypoints") as Y.Array<Y.Map<number>>;
  doc.transact(() => {
    wpArr.push([poseToYMap(pose)]);
  });
}

// --- Segment operations ---

export function insertSegment(doc: Y.Doc, atIdx: number): void {
  const arr = getSegmentsArray(doc);
  doc.transact(() => {
    arr.insert(atIdx, [segmentToYMap({ waypoints: [], overrides: {} })]);
  });
}

export function deleteSegment(doc: Y.Doc, segIdx: number): void {
  const arr = getSegmentsArray(doc);
  doc.transact(() => {
    if (arr.length <= 1) {
      arr.delete(0, arr.length);
      arr.push([segmentToYMap({ waypoints: [], overrides: {} })]);
    } else {
      arr.delete(segIdx, 1);
    }
  });
}

/** Seed the entire doc from a plain AppState. */
export function seedDoc(
  doc: Y.Doc,
  state: { field: FieldConfig; robot: RobotConfig; controller: ControllerParams; startPose: Pose; segments: Segment[] },
): void {
  doc.transact(() => {
    const fm = getFieldMap(doc);
    fm.set("svg", state.field.svg);

    const rm = getRobotMap(doc);
    rm.set("leftPort", state.robot.leftPort);
    rm.set("rightPort", state.robot.rightPort);
    rm.set("leftDir", state.robot.leftDir);
    rm.set("rightDir", state.robot.rightDir);
    rm.set("wheelRadius", state.robot.wheelRadius);
    rm.set("wheelBase", state.robot.wheelBase);
    rm.set("tuned", state.robot.tuned);
    const corners = new Y.Array<Y.Map<number>>();
    corners.push(state.robot.corners.map(pointToYMap));
    rm.set("corners", corners);

    const cm = getControllerMap(doc);
    cm.set("vMax", state.controller.vMax);
    cm.set("k1", state.controller.k1);
    cm.set("k2", state.controller.k2);
    cm.set("beta", state.controller.beta);
    cm.set("lambda", state.controller.lambda);
    cm.set("rThresh", state.controller.rThresh);

    const sp = getStartPoseMap(doc);
    sp.set("x", state.startPose.x);
    sp.set("y", state.startPose.y);
    sp.set("theta", state.startPose.theta);

    const sa = getSegmentsArray(doc);
    sa.delete(0, sa.length);
    sa.push(state.segments.map(segmentToYMap));
  });
}

/** Migrate old docs: if startPose map is empty and segments[0] has waypoints, move the first one. */
export function migrateStartPose(doc: Y.Doc): void {
  const sp = getStartPoseMap(doc);
  if (sp.get("x") !== undefined) return; // already migrated

  const arr = getSegmentsArray(doc);
  if (arr.length === 0) return;

  const firstSeg = arr.get(0);
  const wpArr = firstSeg.get("waypoints") as Y.Array<Y.Map<number>> | undefined;
  if (wpArr && wpArr.length > 0) {
    const firstWp = wpArr.get(0);
    doc.transact(() => {
      sp.set("x", firstWp.get("x") ?? 0);
      sp.set("y", firstWp.get("y") ?? 0);
      sp.set("theta", firstWp.get("theta") ?? 0);
      wpArr.delete(0, 1);
    });
  } else {
    // No waypoints — seed with default
    doc.transact(() => {
      sp.set("x", DEFAULT_START_POSE.x);
      sp.set("y", DEFAULT_START_POSE.y);
      sp.set("theta", DEFAULT_START_POSE.theta);
    });
  }
}
