import type { Point, Pose } from "../types"

export type Polygon = Point[]

/** Field outline and obstacles as polygons in field coordinates (X right, Y up). */
export interface FieldGeometry {
  boundary: Polygon
  obstacles: Polygon[]
}

interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const EDGE_SAMPLE_SPACING = 1 // cm between probe points on the robot outline
const SIMPLIFY_TOLERANCE = 0.05 // cm

export function boundingBox(polygon: Polygon): Box {
  const xs = polygon.map((p) => p.x)
  const ys = polygon.map((p) => p.y)
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

export function pointInPolygon(point: Point, polygon: Polygon): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  }
  return inside
}

function distanceToLine(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  return Math.abs(dx * (a.y - p.y) - (a.x - p.x) * dy) / length
}

function simplifyRun(points: Point[], first: number, last: number, keep: boolean[]): void {
  let worst = -1
  let worstDistance = SIMPLIFY_TOLERANCE
  for (let i = first + 1; i < last; i++) {
    const d = distanceToLine(points[i], points[first], points[last])
    if (d > worstDistance) {
      worst = i
      worstDistance = d
    }
  }
  if (worst < 0) return
  keep[worst] = true
  simplifyRun(points, first, worst, keep)
  simplifyRun(points, worst, last, keep)
}

/** Douglas-Peucker on a closed ring. Straight runs collapse to their corners. */
export function simplifyRing(ring: Polygon): Polygon {
  if (ring.length <= 3) return ring
  let far = 1
  for (let i = 2; i < ring.length; i++) {
    if (Math.hypot(ring[i].x - ring[0].x, ring[i].y - ring[0].y) >
      Math.hypot(ring[far].x - ring[0].x, ring[far].y - ring[0].y)) far = i
  }
  const keep = ring.map(() => false)
  keep[0] = true
  keep[far] = true
  simplifyRun(ring, 0, far, keep)
  const wrapped = [...ring.slice(far), ring[0]]
  const wrappedKeep = wrapped.map(() => false)
  wrappedKeep[0] = true
  wrappedKeep[wrapped.length - 1] = true
  simplifyRun(wrapped, 0, wrapped.length - 1, wrappedKeep)
  return [
    ...ring.filter((_, i) => i < far && keep[i]),
    ...wrapped.slice(0, -1).filter((_, i) => wrappedKeep[i]),
  ]
}

export function robotOutline(corners: Point[], pose: Pose): Polygon {
  const cos = Math.cos(pose.theta)
  const sin = Math.sin(pose.theta)
  return corners.map((c) => ({
    x: pose.x + c.x * cos - c.y * sin,
    y: pose.y + c.x * sin + c.y * cos,
  }))
}

function outlineSamples(outline: Polygon): Point[] {
  const samples: Point[] = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % outline.length]
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / EDGE_SAMPLE_SPACING))
    for (let s = 0; s < steps; s++) {
      samples.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps })
    }
  }
  return samples
}

function inBox(p: Point, box: Box): boolean {
  return p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY
}

/**
 * Returns a test that is true when a robot with the given footprint at a pose
 * leaves the field or overlaps an obstacle.
 */
export function createBlockedTest(geometry: FieldGeometry, corners: Point[]): (pose: Pose) => boolean {
  const obstacles = geometry.obstacles.map((polygon) => ({ polygon, box: boundingBox(polygon) }))
  return (pose) => {
    const outline = robotOutline(corners, pose)
    const samples = outlineSamples(outline)
    if (samples.some((p) => !pointInPolygon(p, geometry.boundary))) return true
    return obstacles.some(({ polygon, box }) =>
      samples.some((p) => inBox(p, box) && pointInPolygon(p, polygon)) ||
      polygon.some((p) => pointInPolygon(p, outline)),
    )
  }
}
