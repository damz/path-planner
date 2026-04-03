import type { Point, Pose, RobotConfig } from "./types";

/**
 * Transform robot corners from robot frame to field frame at a given pose.
 * Robot frame: X forward, Y left.
 */
export function robotCornersInField(robot: RobotConfig, pose: Pose): Point[] {
  const cos = Math.cos(pose.theta);
  const sin = Math.sin(pose.theta);
  return robot.corners.map((c) => ({
    x: pose.x + c.x * cos - c.y * sin,
    y: pose.y + c.x * sin + c.y * cos,
  }));
}
