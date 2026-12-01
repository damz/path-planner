import { simplifyRing } from "./geometry"
import type { FieldGeometry, Polygon } from "./geometry"

const OUTLINE_SPACING = 0.5 // cm between samples along an element outline
const MAX_OUTLINE_SAMPLES = 4000

function isGeometry(el: Element): el is SVGGeometryElement {
  return "getTotalLength" in el
}

/** The element itself when it has geometry, else its geometry descendants. */
function geometryElements(el: Element): SVGGeometryElement[] {
  if (isGeometry(el)) return [el]
  return [...el.querySelectorAll("*")].filter(isGeometry)
}

/** Matrix from an element's user space to the root's user space (viewBox units). */
function toRootSpace(el: SVGGeometryElement, root: SVGSVGElement): DOMMatrix {
  const elementScreen = el.getScreenCTM()
  const rootScreen = root.getScreenCTM()
  if (!elementScreen || !rootScreen) return new DOMMatrix()
  return rootScreen.inverse().multiply(elementScreen)
}

function outline(el: SVGGeometryElement, root: SVGSVGElement, height: number): Polygon {
  const toRoot = toRootSpace(el, root)
  const length = el.getTotalLength()
  const count = Math.min(MAX_OUTLINE_SAMPLES, Math.max(8, Math.ceil(length / OUTLINE_SPACING)))
  const ring: Polygon = []
  for (let i = 0; i < count; i++) {
    const p = el.getPointAtLength((length * i) / count).matrixTransform(toRoot)
    ring.push({ x: p.x, y: height - p.y })
  }
  return simplifyRing(ring)
}

/**
 * Flatten the `.field` and `.obstacle` elements of a field SVG into polygons in
 * field coordinates. Reads layout, so it runs on the main thread.
 */
export function extractFieldGeometry(svgText: string): FieldGeometry {
  const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml").documentElement
  const viewBox = (parsed.getAttribute("viewBox") ?? "0 0 100 100").split(/[\s,]+/).map(Number)
  const width = viewBox[2] || 100
  const height = viewBox[3] || 100

  const host = document.createElement("div")
  host.style.cssText = "position:absolute;left:-100000px;top:0;visibility:hidden"
  const root = document.importNode(parsed, true) as unknown as SVGSVGElement
  root.setAttribute("width", String(width))
  root.setAttribute("height", String(height))
  host.appendChild(root)
  document.body.appendChild(host)
  try {
    const fieldElement = root.querySelector(".field")
    const fieldShape = fieldElement ? geometryElements(fieldElement)[0] : undefined
    const boundary = fieldShape
      ? outline(fieldShape, root, height)
      : [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]
    const obstacles = [...root.querySelectorAll(".obstacle")]
      .flatMap(geometryElements)
      .map((el) => outline(el, root, height))
    return { boundary, obstacles }
  } finally {
    host.remove()
  }
}
