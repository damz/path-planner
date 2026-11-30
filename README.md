# Path Planner

Browser tool to plan autonomous runs for a FIRST LEGO League robot (LEGO SPIKE Prime, differential drive). Place waypoints on an SVG field, simulate the run, and export a MicroPython program.

Live: https://path-planner.pages.dev

## Features

- Field defined by an SVG with `.field` and `.obstacle` elements. See `src/help.md`.
- Waypoints with position and heading, grouped in segments with per-segment controller overrides.
- Simulation of the robot footprint against the field boundary and obstacles.
- Graceful-steering controller (Park and Kuipers, ICRA 2011).
- Tuning wizard for wheel radius and wheel base.
- "Copy program" exports MicroPython for the SPIKE hub, built on `src/drive_simplified.py` (kinematics, encoder and gyro odometry, controller).
- Live collaboration on a session through Yjs. State persists locally in IndexedDB.

Units are centimeters and radians. Field coordinates are X right, Y up.

## Development

```sh
npm install
npm run dev
```

| Command | Effect |
| --- | --- |
| `npm run build` | Type-check and build to `dist/` |
| `npm run lint` | Run ESLint |
| `npm run dev:worker` | Run the sync worker locally (`ws://localhost:8787/sync`) |

## Layout

| Path | Content |
| --- | --- |
| `src/` | React app: simulation, controller code generation, components |
| `src/drive_simplified.py` | MicroPython runtime embedded in exported programs |
| `src/yjs/` | Shared document and sync client |
| `worker/` | Cloudflare Worker with a Durable Object that relays Yjs updates |
| `public/` | Static assets, Pages `_headers` and `_redirects` |

## Deployment

Cloudflare Pages hosts the app (project `path-planner`). The deploy is manual:

```sh
npm run deploy
```

The sync worker (`path-planner-sync`) deploys separately:

```sh
npm run deploy:worker
```

Set `VITE_SYNC_URL` at build time to the worker's WebSocket URL. Without it, the app runs without remote sync.
