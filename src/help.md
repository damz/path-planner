# Path Planner Help

## Field SVG

The field is defined by an SVG document, which you can design in Inkscape or any
SVG editor. The path planner looks for specially-tagged elements using CSS
classes:

### `.field` — Field boundary

A single element with class `field` defines the legal play area. The robot's
footprint must stay **inside** this shape at all times. This is typically a
rectangle matching the competition mat dimensions, but can be any closed shape.

```xml
<rect class="field" width="236" height="114"
      fill="none" stroke="#999" stroke-width="1"/>
```

If no `.field` element is found, the SVG's `viewBox` is used as the boundary.

### `.obstacle` — Obstacles

Any element with class `obstacle` is treated as a no-go zone. The robot's
footprint must stay **outside** all obstacle shapes. Obstacles can be any SVG
geometry — rectangles, circles, paths, polygons, etc.

```xml
<circle class="obstacle" cx="100" cy="50" r="12" fill="#c44"/>
<rect class="obstacle" x="40" y="20" width="30" height="25" fill="#888"/>
```

If an `.obstacle` element is a group (`<g>`), all geometry children inside
the group are checked individually.

### Tips for Inkscape

- **Dimensions**: Set the document size and viewBox to match your field in
  centimeters (e.g. 236 × 114 cm for a competition mat).
- **Assigning classes**: In Inkscape, select an object, open the XML editor
  (Ctrl+Shift+X), and add or edit the `class` attribute.
- **Layers**: You can organize obstacles into Inkscape layers freely — the
  planner searches the entire SVG tree for `.field` and `.obstacle` classes.
- **Styling**: The SVG is rendered as-is, so fills, strokes, and opacity all
  appear on the field canvas. Use this to make obstacles visually obvious.
- **Coordinate system**: The SVG uses the standard computer-graphics convention
  (X right, Y down). The path planner automatically flips Y so that waypoints
  use math convention (X right, Y up). You don't need to do anything special —
  just design the field as it looks in real life.

## Coordinate System

- **Field coordinates**: X → right, Y → up (math convention). Headings are in
  radians, counter-clockwise from the +X axis.
- **Waypoint display**: X and Y are shown in centimeters; heading (θ) is shown
  in degrees.
- **SVG rendering**: The planner flips Y internally so the SVG renders
  correctly (Y down) while you work in field coordinates (Y up).

## Robot Configuration

- **Wheel Radius / Wheel Base**: Used by the differential-drive kinematics and
  simulation. Measured in centimeters.
- **Corners**: Define the robot's footprint as a polygon in the robot's local
  frame (X forward, Y left). Used for collision checking against the field
  boundary and obstacles.

## Controller Parameters

The trajectory controller uses the graceful-steering control law from
*A Smooth Control Law for Graceful Motion of Differential Wheeled Mobile Robots in 2D Environments*
by Jong Jin Park and Benjamin Kuipers (ICRA 2011,
[doi:10.1109/ICRA.2011.5980167](https://doi.org/10.1109/ICRA.2011.5980167)).

| Parameter | Description |
|-----------|-------------|
| **v_max** | Maximum linear velocity (cm/s) |
| **k1** | Heading-to-distance convergence ratio. `0` = straight lines, higher = more curved approach |
| **k2** | Steering gain — how fast heading converges. Must be > 0 |
| **beta** | Velocity scaling with curvature: `v = v_max / (1 + β·|κ|^λ)` |
| **lambda** | Curvature exponent in velocity formula. Must be > 1 |
| **r_thresh** | Distance threshold (cm) for waypoint switching and final slowdown |

## Segment Code and Manual Movements

Each segment has a **Code before** and a **Code after** box. The Python in them
runs at top level of the generated program, before and after the segment's
path. A segment with no waypoints can hold code only.

The generated program defines a persistent controller `c`. It drives each
segment's path with `c.follow(...)`, and offers movements that keep odometry
up to date, so later paths start from the right pose. Distances are
in cm and angles in degrees (counter-clockwise positive, `0` = +X).

| Call | Effect |
|------|--------|
| `c.straight(30)` | Drive forward 30 cm. A negative distance drives backward |
| `c.rotate(90)` | Turn 90° counter-clockwise from the current heading |
| `c.rotate_to(0)` | Turn to the absolute heading, by the shortest way |

The simulation runs this code too: the path on the field is what the whole
program does, including these boxes. Print output and errors appear at the
bottom left of the field. If the robot is blocked by an obstacle or the wall,
the path stops there and the blocked part is drawn thick.

## Keyboard & Mouse

| Action | Input |
|--------|-------|
| Add waypoint | Click on the field |
| Move waypoint | Drag the waypoint circle |
| Change heading | Drag the heading handle (small circle on the direction line) |
| Insert waypoint | Click on a path segment |
| Delete waypoint | Right-click a waypoint circle |
