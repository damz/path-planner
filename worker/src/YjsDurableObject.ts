import { DurableObject } from "cloudflare:workers";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export class YjsDurableObject extends DurableObject {
  private ydoc: Y.Doc | null = null;
  private awareness: awarenessProtocol.Awareness | null = null;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  private async ensureLoaded(): Promise<Y.Doc> {
    if (this.ydoc) return this.ydoc;

    this.ydoc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.ydoc);
    // Server is not a real peer — remove its own awareness entry
    this.awareness.setLocalState(null);

    const stored = await this.ctx.storage.get<ArrayBuffer>("doc");
    if (stored) {
      Y.applyUpdate(this.ydoc, new Uint8Array(stored));
    }

    // Broadcast updates to all peers except the originator, and persist
    this.ydoc.on("update", (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const msg = encoding.toUint8Array(encoder);

      for (const peer of this.ctx.getWebSockets()) {
        if (peer !== origin) {
          try { peer.send(msg); } catch { /* closed */ }
        }
      }
      this.schedulePersist();
    });

    return this.ydoc;
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const doc = await this.ensureLoaded();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);

    // Send sync step 1 to new client
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, doc);
    server.send(encoding.toUint8Array(encoder));

    // Send current awareness state so the new client sees existing peers
    const awareness = this.awareness;
    if (!awareness) throw new Error("awareness not initialized");
    const clients = Array.from(awareness.getStates().keys());
    if (clients.length > 0) {
      const awarenessEncoder = encoding.createEncoder();
      encoding.writeVarUint(awarenessEncoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(awarenessEncoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, clients));
      server.send(encoding.toUint8Array(awarenessEncoder));
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    // Ping/pong is handled by setWebSocketAutoResponse without waking the DO.
    // Guard against it reaching here in local dev where auto-response may not work.
    if (typeof message === "string") return;

    const doc = await this.ensureLoaded();
    const data = new Uint8Array(message);
    const decoder = decoding.createDecoder(data);
    const msgType = decoding.readVarUint(decoder);

    if (msgType === MSG_SYNC) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      // Pass ws as transaction origin so the update handler can exclude the sender
      syncProtocol.readSyncMessage(decoder, encoder, doc, ws);
      if (encoding.length(encoder) > 1) {
        ws.send(encoding.toUint8Array(encoder));
      }
    } else if (msgType === MSG_AWARENESS) {
      // Apply to server-side awareness so new clients receive current state
      if (this.awareness) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), ws);
      }
      // Broadcast to all other clients
      for (const peer of this.ctx.getWebSockets()) {
        if (peer !== ws) {
          try { peer.send(data); } catch { /* closed */ }
        }
      }
    }
  }

  override async webSocketClose(): Promise<void> {
    // Connection cleaned up automatically
  }

  override async webSocketError(): Promise<void> {
    // Connection cleaned up automatically
  }

  private schedulePersist(): void {
    void this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  override async alarm(): Promise<void> {
    if (this.ydoc) {
      const state = Y.encodeStateAsUpdate(this.ydoc);
      await this.ctx.storage.put("doc", state.buffer);
    }
  }
}
