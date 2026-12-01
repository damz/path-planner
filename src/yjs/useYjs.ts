import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import type {
  ControllerParams,
  FieldConfig,
  Point,
  Pose,
  RobotConfig,
  SegmentCodeKey,
  SegmentOverrides,
} from "../types";
import { AVATARS } from "../avatars";
import {
  DEFAULT_CONTROLLER,
  DEFAULT_FIELD,
  DEFAULT_ROBOT,
  DEFAULT_START_POSE,
} from "../types";
import type { SegmentWithRefs, WaypointRef } from "./yjsDoc";
import {
  getControllerMap,
  getFieldMap,
  getRobotMap,
  getSegmentsArray,
  getStartPoseMap,
  readController,
  readField,
  readRobot,
  readStartPose,
  readSegments,
  seedDoc,
  migrateStartPose,
  writeController,
  writeField,
  writeOverrides,
  writeSegmentCode,
  writeRobot,
  patchPose,
  insertWaypoint,
  removeWaypoint,
  appendWaypoint,
  insertSegment as yjsInsertSegment,
  deleteSegment as yjsDeleteSegment,
} from "./yjsDoc";

function presenceColor(id: number): string {
  const hue = (id * 137.508) % 360; // golden angle for max separation
  return `hsl(${hue}, 70%, 45%)`;
}

interface YjsSession {
  doc: Y.Doc;
  awareness: Awareness;
  sessionId: string;
  /** Subscribe to ready state changes. Returns unsubscribe. */
  subscribeReady: (cb: () => void) => () => void;
  /** Returns true once all sync sources have delivered their state. */
  getReady: () => boolean;
  /** Signal user activity to reset the awareness idle timer. */
  activate: () => void;
}

function getStablePresenceId(): number {
  const key = "presence-id";
  const stored = localStorage.getItem(key);
  if (stored) return parseInt(stored, 10);
  const id = Math.floor(Math.random() * 1_000_000);
  localStorage.setItem(key, String(id));
  return id;
}

/** Local-only session for the welcome wizard — no sync, no persistence. */
function createLocalSession(): YjsSession {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);

  seedDoc(doc, {
    field: DEFAULT_FIELD,
    robot: DEFAULT_ROBOT,
    controller: DEFAULT_CONTROLLER,
    startPose: DEFAULT_START_POSE,
    segments: [{ waypoints: [], overrides: {} }],
  });

  return {
    doc, awareness, sessionId: "new",
    // eslint-disable-next-line @typescript-eslint/no-empty-function -- no-op
    activate: () => {},
    // eslint-disable-next-line @typescript-eslint/no-empty-function -- no-op unsubscribe
    subscribeReady: () => () => {},
    getReady: () => true,
  };
}

function getSyncUrl(): { url: string; connect: boolean } {
  const env = (import.meta.env.VITE_SYNC_URL as string | undefined) ?? "";
  return env
    ? { url: env, connect: true }
    : { url: "ws://localhost:8787/sync", connect: false };
}

function createSession(sessionId: string): YjsSession {
  const doc = new Y.Doc();
  const idb = new IndexeddbPersistence(`yjs:${sessionId}`, doc);

  const ws = getSyncUrl();
  const provider = new WebsocketProvider(ws.url, sessionId, doc,
    ws.connect ? undefined : { connect: false });

  // Keep the connection alive without waking the hibernated Durable Object.
  // The DO has setWebSocketAutoResponse("ping" → "pong") so it replies without
  // waking. We intercept "pong" to prevent y-websocket from parsing it as a
  // y-protocol message, and update wsLastMessageReceived to prevent y-websocket's
  // 30s idle reconnect check.
  if (ws.connect) {
    const PING_INTERVAL = 15_000;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    provider.on("status", ({ status }: { status: string }) => {
      if (status === "connected") {
        const sock = provider.ws;
        if (!sock) return;
        // Intercept "pong" auto-responses before y-websocket parses them
        const original = sock.onmessage;
        sock.onmessage = (event: MessageEvent) => {
          if (event.data === "pong") {
            provider.wsLastMessageReceived = Date.now();
            return;
          }
          original?.call(sock, event);
        };
        pingTimer = setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) sock.send("ping");
        }, PING_INTERVAL);
      } else if (status === "disconnected") {
        if (pingTimer !== null) { clearInterval(pingTimer); pingTimer = null; }
      }
    });
  }

  // Seed with defaults only after ALL sync sources have delivered their state.
  // Without this, a new client would see an empty doc after IDB sync (no local
  // history), seed defaults, and then the remote state merges in — duplicating
  // the field config and appending spurious empty segments.
  let idbSynced = false;
  let wsSynced = !provider.shouldConnect;
  let ready = false;
  const readyListeners = new Set<() => void>();

  const maybeSeed = () => {
    if (!idbSynced || !wsSynced) return;
    if (getSegmentsArray(doc).length === 0) {
      seedDoc(doc, {
        field: DEFAULT_FIELD,
        robot: DEFAULT_ROBOT,
        controller: DEFAULT_CONTROLLER,
        startPose: DEFAULT_START_POSE,
        segments: [{ waypoints: [], overrides: {} }],
      });
    } else {
      migrateStartPose(doc);
    }
    ready = true;
    for (const cb of readyListeners) cb();
  };

  idb.once("synced", () => { idbSynced = true; maybeSeed(); });
  provider.once("sync", () => { wsSynced = true; maybeSeed(); });

  const awareness = provider.awareness;
  const presenceId = getStablePresenceId();
  const localIdentity = {
    presenceId,
    avatar: presenceId % AVATARS.length,
    color: presenceColor(presenceId),
  };

  // Suppress awareness heartbeats when they serve no purpose: no remote peers,
  // tab hidden, or user idle. This lets the DO stay hibernated.
  const IDLE_TIMEOUT = 30_000;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let active = true;

  const setActive = (value: boolean) => {
    if (active !== value) {
      console.debug("[awareness] active:", value);
      active = value;
    }
  };

  const activate = () => {
    setActive(true);
    syncAwareness();
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      setActive(false);
      syncAwareness();
    }, IDLE_TIMEOUT);
  };

  const syncAwareness = () => {
    const shouldBePresent = active && !document.hidden;
    if (shouldBePresent && awareness.getLocalState() === null) {
      console.debug("[awareness] present: true");
      awareness.setLocalStateField("identity", localIdentity);
    } else if (!shouldBePresent && awareness.getLocalState() !== null) {
      console.debug("[awareness] present: false", { active, hidden: document.hidden });
      awareness.setLocalState(null);
    }
  };

  awareness.setLocalStateField("identity", localIdentity);
  document.addEventListener("visibilitychange", syncAwareness);
  doc.on("update", activate);
  activate();

  return {
    doc, awareness, sessionId, activate,
    subscribeReady: (cb: () => void) => { readyListeners.add(cb); return () => { readyListeners.delete(cb) } },
    getReady: () => ready,
  };
}

/**
 * Push local doc state to a new remote session.
 * Resolves with the new session ID once sync is confirmed.
 */
export function finalizeNewSession(localDoc: Y.Doc): Promise<string> {
  const sessionId = crypto.randomUUID();
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(localDoc));

  // Persist to IDB only — the real session at /<uuid> will sync to the server.
  const idb = new IndexeddbPersistence(`yjs:${sessionId}`, doc);
  return new Promise((resolve) => {
    idb.once("synced", () => { resolve(sessionId); });
  });
}

// --- Hook: lazily create a single session ---

export function useYjsSession(sessionId: string): YjsSession {
  return useMemo(
    () => sessionId === "new" ? createLocalSession() : createSession(sessionId),
    [sessionId],
  );
}

export function useYjsReady(session: YjsSession): boolean {
  return useSyncExternalStore(session.subscribeReady, session.getReady);
}

// --- Per-subtree hooks using useSyncExternalStore ---

function useYjsSubscription<T>(
  subscribe: (cb: () => void) => () => void,
  read: () => T,
): T {
  const versionRef = useRef(0);
  const cacheRef = useRef<{ version: number; value: T } | null>(null);

  const sub = useCallback(
    (cb: () => void) => {
      const handler = () => { versionRef.current++; cb(); };
      return subscribe(handler);
    },
    [subscribe],
  );

  const snap = useCallback(() => {
    const v = versionRef.current;
    if (cacheRef.current?.version === v) {
      return cacheRef.current.value;
    }
    const value = read();
    cacheRef.current = { version: v, value };
    return value;
  }, [read]);

  return useSyncExternalStore(sub, snap);
}

export function useYjsField(doc: Y.Doc): FieldConfig {
  const subscribe = useCallback(
    (handler: () => void) => {
      const m = getFieldMap(doc);
      m.observe(handler);
      return () => { m.unobserve(handler); };
    },
    [doc],
  );
  const read = useCallback(() => readField(doc), [doc]);
  return useYjsSubscription(subscribe, read);
}

export function useYjsRobot(doc: Y.Doc): RobotConfig {
  const subscribe = useCallback(
    (handler: () => void) => {
      const m = getRobotMap(doc);
      m.observeDeep(handler);
      return () => { m.unobserveDeep(handler); };
    },
    [doc],
  );
  const read = useCallback(() => readRobot(doc), [doc]);
  return useYjsSubscription(subscribe, read);
}

export function useYjsController(doc: Y.Doc): ControllerParams {
  const subscribe = useCallback(
    (handler: () => void) => {
      const m = getControllerMap(doc);
      m.observe(handler);
      return () => { m.unobserve(handler); };
    },
    [doc],
  );
  const read = useCallback(() => readController(doc), [doc]);
  return useYjsSubscription(subscribe, read);
}

export function useYjsStartPose(doc: Y.Doc): WaypointRef {
  const subscribe = useCallback(
    (handler: () => void) => {
      const m = getStartPoseMap(doc);
      m.observe(handler);
      return () => { m.unobserve(handler); };
    },
    [doc],
  );
  const read = useCallback(() => readStartPose(doc), [doc]);
  return useYjsSubscription(subscribe, read);
}

export function useYjsSegments(doc: Y.Doc): SegmentWithRefs[] {
  const subscribe = useCallback(
    (handler: () => void) => {
      const a = getSegmentsArray(doc);
      a.observeDeep(handler);
      return () => { a.unobserveDeep(handler); };
    },
    [doc],
  );
  const read = useCallback(() => readSegments(doc), [doc]);
  return useYjsSubscription(subscribe, read);
}

// --- Mutation helpers ---

export function useYjsMutations(doc: Y.Doc) {
  return {
    setField: useCallback((f: FieldConfig) => { writeField(doc, f); }, [doc]),
    setRobot: useCallback((r: RobotConfig) => { writeRobot(doc, r); }, [doc]),
    setController: useCallback((c: ControllerParams) => { writeController(doc, c); }, [doc]),
    setOverrides: useCallback((segIdx: number, o: SegmentOverrides) => { writeOverrides(doc, segIdx, o); }, [doc]),
    setSegmentCode: useCallback((segIdx: number, key: SegmentCodeKey, code: string) => { writeSegmentCode(doc, segIdx, key, code); }, [doc]),
    patchPose: useCallback((ref: Y.Map<number>, patch: Partial<Pose>) => { patchPose(ref, patch); }, []),
    insertWaypoint: useCallback((segIdx: number, atIdx: number, pose: Pose) => { insertWaypoint(doc, segIdx, atIdx, pose); }, [doc]),
    removeWaypoint: useCallback((segIdx: number, ref: Y.Map<number>) => { removeWaypoint(doc, segIdx, ref); }, [doc]),
    appendWaypoint: useCallback((segIdx: number, pose: Pose) => { appendWaypoint(doc, segIdx, pose); }, [doc]),
    insertSegment: useCallback((atIdx: number) => { yjsInsertSegment(doc, atIdx); }, [doc]),
    deleteSegment: useCallback((segIdx: number) => { yjsDeleteSegment(doc, segIdx); }, [doc]),
    seedDoc: useCallback(
      (state: Parameters<typeof seedDoc>[1]) => { seedDoc(doc, state); },
      [doc],
    ),
  };
}

// --- Presence ---

export interface RemoteCursor {
  clientId: number;
  cursor: Point;
  color: string;
}

export function usePresence(session: YjsSession, segment: number) {
  const { awareness, activate } = session;

  // Publish local segment
  useEffect(() => {
    awareness.setLocalStateField("segment", segment);
  }, [awareness, segment]);

  const lastCursorUpdate = useRef(0);
  const setCursor = useCallback(
    (cursor: Point | null) => {
      // Throttle position updates to ~30Hz; always send null immediately
      if (cursor) {
        const now = performance.now();
        if (now - lastCursorUpdate.current < 33) return;
        lastCursorUpdate.current = now;
      }
      activate();
      awareness.setLocalStateField("cursor", cursor);
    },
    [awareness, activate],
  );

  const subscribe = useCallback(
    (cb: () => void) => {
      awareness.on("change", cb);
      return () => { awareness.off("change", cb); };
    },
    [awareness],
  );

  const read = useCallback((): RemoteCursor[] => {
    return deduped(awareness, (state) => {
      if (state.segment !== segment) return null;
      if (!state.cursor) return null;
      const id = state.identity as { presenceId: number; color: string } | undefined;
      return {
        clientId: 0, // unused for cursors
        cursor: state.cursor as Point,
        color: id?.color ?? "#999",
      };
    });
  }, [awareness, segment]);

  const remoteCursors = useYjsSubscription(subscribe, read);

  return { setCursor, remoteCursors };
}

// --- Connected peers ---

export interface Peer {
  clientId: number;
  color: string;
  avatar: number;
}

export function usePeers(awareness: Awareness): Peer[] {
  const subscribe = useCallback(
    (cb: () => void) => {
      awareness.on("change", cb);
      return () => { awareness.off("change", cb); };
    },
    [awareness],
  );

  const read = useCallback((): Peer[] => {
    return deduped(awareness, (state) => {
      const id = state.identity as { color: string; avatar: number } | undefined;
      return {
        clientId: 0,
        color: id?.color ?? "#999",
        avatar: id?.avatar ?? 0,
      };
    });
  }, [awareness]);

  return useYjsSubscription(subscribe, read);
}

// --- Shared dedup helper ---

/**
 * Iterate awareness states, deduplicate by presenceId (keeping the most
 * recently updated entry), filter out the local user and ghosts.
 * The mapper returns null to skip an entry.
 */
function deduped<T>(
  awareness: Awareness,
  mapper: (state: Record<string, unknown>, clientId: number) => T | null,
): T[] {
  const localId = awareness.clientID;
  const localIdentity = awareness.getLocalState()?.identity as { presenceId: number } | undefined;
  const localPid = localIdentity?.presenceId ?? localId;
  const seen = new Map<number, { value: T; ts: number }>();
  awareness.getStates().forEach((state, clientId) => {
    if (clientId === localId) return;
    const identity = state.identity as { presenceId: number } | undefined;
    const pid = identity?.presenceId ?? clientId;
    if (pid === localPid) return;
    const meta = awareness.meta.get(clientId);
    const ts = meta?.lastUpdated ?? 0;
    const existing = seen.get(pid);
    if (existing && existing.ts >= ts) return;
    const value = mapper(state, clientId);
    if (value === null) return;
    seen.set(pid, { value, ts });
  });
  return Array.from(seen.values()).map((e) => e.value);
}
