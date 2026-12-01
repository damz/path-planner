export interface Pose {
  x: number;
  y: number;
  theta: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface FieldConfig {
  svg: string; // SVG document — .field element for boundary, .obstacle for obstacles
}

export interface RobotConfig {
  leftPort: string;   // hub port letter, e.g. "A"–"F"
  rightPort: string;
  leftDir: number;    // +1 or -1
  rightDir: number;
  wheelRadius: number; // cm
  wheelBase: number; // cm
  tuned: boolean;
  corners: Point[]; // robot frame: X forward, Y left
}

export interface ControllerParams {
  vMax: number;
  k1: number;
  k2: number;
  beta: number;
  lambda: number;
  rThresh: number;
}

export interface SegmentOverrides {
  reverse?: boolean;
  vMax?: number;
  k1?: number;
  k2?: number;
  beta?: number;
  lambda?: number;
  rThresh?: number;
}

export interface Segment {
  waypoints: Pose[];
  overrides: SegmentOverrides;
  /** Python run before the segment's path. */
  before?: string;
  /** Python run after the segment's path. */
  after?: string;
}

export type SegmentCodeKey = "before" | "after";

export interface AppState {
  field: FieldConfig;
  robot: RobotConfig;
  controller: ControllerParams;
  startPose: Pose;
  segments: Segment[];
}

export const DEFAULT_START_POSE: Pose = { x: 0, y: 0, theta: 0 };

export interface TrajectoryPoint extends Pose {
  v: number;
  omega: number;
  t: number;
  /** The robot is stopped by an obstacle or the field boundary. */
  contact: boolean;
}

export const DEFAULT_FIELD: FieldConfig = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 236.2 114.3"><rect class="field" width="236.2" height="114.3" fill="none" stroke="#999" stroke-width="0.5"/></svg>',
};

export const DEFAULT_ROBOT: RobotConfig = {
  leftPort: "A",
  rightPort: "B",
  leftDir: -1,
  rightDir: 1,
  wheelRadius: 2.8,
  wheelBase: 12,
  tuned: false,
  corners: [
    { x: 10, y: 8 },
    { x: 10, y: -8 },
    { x: -6, y: -8 },
    { x: -6, y: 8 },
  ],
};

export const DEFAULT_CONTROLLER: ControllerParams = {
  vMax: 20,
  k1: 1.0,
  k2: 3.0,
  beta: 0.4,
  lambda: 2.0,
  rThresh: 2.0,
};
