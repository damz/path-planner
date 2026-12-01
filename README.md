# Path Planner

A browser tool for planning autonomous runs of a FIRST LEGO League robot (LEGO SPIKE Prime, two driven wheels). Place waypoints on the game mat, simulate the run, and copy the MicroPython program to the robot.

Live: https://pathplanner.lebitbot.com

![A planned route across the BIOGLOW mat](docs/images/route-planned.png)

## Using it

The robot follows waypoints instead of a list of "drive 50 cm, turn 90 degrees" commands. A waypoint is a position and a heading on the mat.

1. Run the tuning wizard once. It generates two short programs. Run them on the robot and type in what the ruler shows. The planner then knows the wheel radius and the distance between the wheels.

   ![Tuning wizard, wheel base step](docs/images/wizard-base.png)

   ![Tuning wizard, calibrated values](docs/images/wizard-done.png)

2. Enter the robot's corners. The planner uses them to check that the robot fits between obstacles and inside the mat.

   ![Robot editor with corner coordinates](docs/images/robot-editor.png)

3. The mat is the map. The robot starts in a launch area with its back against the bottom wall.

   ![The BIOGLOW mat with the robot at its start position](docs/images/field-mat.png)

4. Click the mat to add a waypoint. Drag the small circle on a waypoint to set the heading.
5. Press play. A simulated robot drives the route. The planner checks the robot's outline against the mat edge and the mission models.

   ![The simulated robot part-way along its route](docs/images/simulation.png)

6. Add Python before or after a segment when the robot must do something the controller does not do. `c.straight(cm)`, `c.rotate(degrees)` and `c.rotate_to(degrees)` move the robot and keep its position estimate current, so the next path starts from where the robot really is. The simulation runs this code too and shows what it prints.

   ![Segment 2: a reverse path between manual steps, with the program output](docs/images/manual-steps.png)

7. Drag waypoints to move them. Click a path to insert a point. Right-click a waypoint to delete it.
8. Press "Copy program" and paste the result into the SPIKE app.

The robot drives a smooth curve between waypoints, not straight segments. The controller settings (`k1`, `k2`, `v_max` and others) change the shape of the curve and the speed. Change a value and watch the route change.

Several people can open the same session link and edit the same route. Each person appears with an avatar. A session is also saved in the browser.

### Why this suits FLL

An FLL team builds and programs a robot for the Robot Game. It also completes an Innovation Project, and a team is judged on the [Core Values](https://www.first-lego-league.org/en/2023-24-season/challenge-resources/core-values): Discovery, Innovation, Impact, Inclusion, Teamwork and Fun. FIRST's [team meeting guide](https://info.firstinspires.org/hubfs/2023%20Season/Class%20Pack%20Site/flc-team-meeting-guide-023.pdf) describes the engineering design process as identify, design, create, iterate and communicate. It asks teams to iterate, test and improve the robot and the program. Coaches name programming, teamwork, presentation and coping with failure as skills that teams gain ([FLL Tutorials](https://flltutorials.com/en/coachcorner/coaching/2018/02/21/Benefits-of-FIRST-LEGO-League.html)).

The planner fits the iterate step. A route is tested in the simulator before it is tested on the table. Coordinates, angles, speed and turning radius are values that a student changes and sees. A route drawn on the mat is also easy to show to a judge.

## Mats

The field is an SVG file. The element with class `field` is the legal area. Elements with class `obstacle` block the robot. A new season's mat is drawn in Inkscape or any SVG editor, then loaded from the menu. The in-app help lists the rules:

![In-app help dialog](docs/images/help.png)

`public/fll-bioglow.svg` is the 2026-27 BIOGLOW mat. It is cropped from the render in the Robot Game Rulebook and lightened so the robot stays visible. The red squares are mission models. Their positions come from the mission badges on page 8 of the rulebook. Their sizes are approximate.

## How it works

The app is a React and TypeScript single-page app built with Vite. The simulation, the controller and the code generator run in the browser. There is no application server and no database.

### Control law

The robot follows each segment with the graceful-steering controller of [Park and Kuipers, ICRA 2011](https://doi.org/10.1109/ICRA.2011.5980167). The controller is written once, in MicroPython (`GracefulController` in `src/drive_simplified.py`), and the simulation runs that same code. The exported program contains the Python version, the odometry, a persistent `Controller`, and one `c.follow(...)` call per segment. The same `Controller` offers `c.straight(cm)`, `c.rotate(degrees)` and `c.rotate_to(degrees)`, and each segment can carry Python that runs before and after its path. The simulation splits the work as the robot does. The program runs on MicroPython compiled to WebAssembly, in a worker. The hub's `motor`, `hub`, `runloop` and `time` modules are Python too (`src/sim/lego_runtime.py`). They reach the physical robot through a small host interface. TypeScript (`src/sim/`) simulates that robot: it turns motor commands into movement, stops it at obstacles and the mat edge, and answers the encoder and gyro reads. The canvas draws the resulting path.

The controller does not plan a path. At each step it compares the measured pose with the next target pose and outputs a forward speed `v` and a turn rate `omega`. A wheel slip changes the measured pose, and the next step corrects it.

Let `r` be the distance to the target and `los` the angle of the line of sight to it. The controller works with two angles:

- `delta`: the robot heading minus `los`. It is zero when the robot points at the target.
- `theta`: the target heading minus `los`. It is zero when the target heading follows the line of sight.

Both angles are zero when the robot is on the target pose. The control law outputs a curvature (the inverse of the turn radius):

```
kappa = -(1/r) * ( k2 * (delta - atan(-k1 * theta))
                 + (1 + k1 / (1 + (k1 * theta)^2)) * sin(delta) )
```

The term `atan(-k1 * theta)` is a virtual heading. The robot steers toward it while it is far from the target, so that it arrives on the target heading. `k2` sets how fast `delta` converges to the virtual heading. `k1` sets how much the target heading bends the approach. With `k1 = 0` the robot drives a straight line to the point.

Speed falls in tight turns: `v = v_max / (1 + beta * |kappa|^lambda)`. The turn rate is `omega = kappa * v`. On the last target of a segment, `v` is also limited to `v_max * r / r_thresh`. The robot slows down and stops when `r < r_thresh / 3`.

A segment is a series of waypoints driven in one motion. The controller moves to the next waypoint when `r < r_thresh`, without stopping. A segment can override the controller parameters and can drive in reverse. In reverse, the controller runs in a frame where both headings are turned by pi, and `v` is negated.

The controller has no knowledge of obstacles. The planner checks collisions against the field SVG. The controller also depends on the pose estimate. The estimate fuses the wheel encoders with the hub gyroscope in a complementary filter (`gyro_weight = 0.7`). The gyroscope gives a heading that wheel slip does not affect. The encoders give the distance. The position is integrated at the midpoint heading of each step.

### Collaboration without a backend

All state (field, robot, controller settings, waypoints) is stored in a [Yjs](https://yjs.dev) document. Yjs is a CRDT library. Each client edits its own copy, and the copies merge without conflicts, in any order, including after a period offline.

Each session is one Cloudflare [Durable Object](https://developers.cloudflare.com/durable-objects/): a single instance of a class, addressed by name, with its own storage. The worker maps the session ID in the URL to a Durable Object, so all clients of a session reach the same instance. The session ID is the only credential. There are no accounts.

The Durable Object acts as the Yjs server:

- It holds one `Y.Doc` and relays updates between the WebSocket clients with the y-websocket protocol. The stock `y-websocket` client works unchanged.
- It saves the document to its own storage, through an alarm set one second after the last update. No separate datastore exists.
- It uses WebSocket hibernation. The sockets stay open while the object is out of memory. A message wakes it.
- It answers `ping` with `pong` through `setWebSocketAutoResponse`, without waking. The client sends a ping every 15 seconds to keep the connection open.
- It is not a peer. Its own presence entry is removed, so clients never show a user that does not exist.

The client also stops its presence heartbeats when the tab is hidden, when the user is idle, or when no other peer is present. The object can then stay hibernated.

The client keeps a second copy of the document in IndexedDB (`y-indexeddb`). A new document receives defaults only after both IndexedDB and the server have reported their state. Seeding earlier duplicates the defaults when the remote state arrives.

### Prior art

Other projects run Yjs on Durable Objects:

- [PartyServer and Y-PartyServer](https://github.com/threepointone/partyserver): Cloudflare's wrapper for Durable Objects (lifecycle hooks, broadcast) with a Yjs layer. It continues PartyKit's [y-partykit](https://docs.partykit.io/reference/y-partykit-api).
- [napolab/y-durableobjects](https://github.com/napolab/y-durableobjects): Yjs on Workers and Durable Objects, modeled on y-websocket.
- [TimoWilhelm/yjs-cf-ws-provider](https://github.com/TimoWilhelm/yjs-cf-ws-provider): a y-websocket compatible provider with hibernation and snapshots in R2.
- [binochoi/ydolab](https://github.com/binochoi/ydolab): one `Y.Doc` per Durable Object, with a small client provider. Its README notes that the stock y-websocket server assumes a long-running Node process.
- [tldraw sync](https://tldraw.dev/docs/sync): the same architecture without Yjs. One Durable Object per room, saved to the object's SQLite storage.

This project's server is about 150 lines and speaks plain y-websocket. Its client side adds the parts that let hibernation work: the auto-response keepalive, the idle-gated presence, and the seeding order.

On the Workers plan, each WebSocket message counts as a request. A large audience in one session would raise the cost.

## Development

```sh
npm install
npm run dev          # app on http://localhost:5173
npm run dev:worker   # sync worker on ws://localhost:8787
```

Set `VITE_SYNC_URL` to a worker WebSocket URL to enable sync. Without it, the app runs offline in the browser.

`scripts/preview-readme` renders this file with the GitHub stylesheet and opens it in the browser.

`npm run deploy` publishes the app to Cloudflare Pages. `npm run deploy:worker` publishes the sync worker.
