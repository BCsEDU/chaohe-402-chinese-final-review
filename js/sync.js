/* 潮和魔法學院｜雙通道即時同步引擎（Supabase Realtime Broadcast + 本機備援）
 * - 雲端即時通道：使用老師既有 Supabase 專案之 Realtime Broadcast（免改資料表與 RLS）
 * - 本機備援通道：BroadcastChannel + localStorage storage 事件（同機多視窗與無網備課零阻礙）
 * - 內建 msgId 去重與防自我迴圈。
 */

(function (global) {
  const SUPABASE_CONFIG = {
    URL: "https://ppdgubracsneozahujxl.supabase.co",
    ANON_KEY:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBwZGd1YnJhY3NuZW96YWh1anhsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzMDY2ODAsImV4cCI6MjEwOTg4MjY4MH0.sqLIf_xBLNyJ4zG0twoBfnMkYA8-UE0DvyG-3gXn-RE",
  };

  const ARENA_EVENTS = {
    STATE_SYNC: "STATE_SYNC",
    REQUEST_SYNC: "REQUEST_SYNC",
    GUILD_JOIN: "GUILD_JOIN",
    GUILD_ANSWER: "GUILD_ANSWER",
    GUILD_HAND_RAISE: "GUILD_HAND_RAISE",
    GUILD_CHEER: "GUILD_CHEER",
  };

  const MAX_SEEN = 300;

  class ArenaSync {
    constructor({ roomCode = "402M", role = "host", onMessage = null, onStatusChange = null } = {}) {
      this.roomCode = String(roomCode || "402M")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 12) || "402M";
      this.role = role;
      this.onMessage = typeof onMessage === "function" ? onMessage : null;
      this.onStatusChange = typeof onStatusChange === "function" ? onStatusChange : null;

      this.senderId = `${this.role}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`;
      this.channelName = `chaohe-magic-arena:${this.roomCode}`;
      this.storageBusKey = `chaohe-magic-arena:bus:${this.roomCode}`;
      this.snapshotKey = `chaohe-magic-arena:snap:${this.roomCode}`;

      this._seq = 0;
      this._seenIds = new Set();
      this._seenQueue = [];
      this._destroyed = false;

      this._bc = null;
      this._sbClient = null;
      this._sbChannel = null;
      this._sbReady = false;
      this.mode = "connecting"; // "cloud" | "local" | "connecting"

      this._boundHandleBC = (ev) => this._dispatch(ev && ev.data);
      this._boundHandleStorage = (ev) => this._handleStorage(ev);

      this._initLocal();
      this._initSupabase();
    }

    _emitStatus(mode, detail = "") {
      this.mode = mode;
      if (this.onStatusChange) {
        this.onStatusChange({ mode, detail, roomCode: this.roomCode });
      }
    }

    _initLocal() {
      if (typeof BroadcastChannel !== "undefined") {
        try {
          this._bc = new BroadcastChannel(this.channelName);
          this._bc.addEventListener("message", this._boundHandleBC);
        } catch (_) {
          this._bc = null;
        }
      }
      if (typeof window !== "undefined") {
        window.addEventListener("storage", this._boundHandleStorage);
      }
      this._emitStatus("local", "本機同步已就緒，正在嘗試連接雲端...");
    }

    _initSupabase() {
      const sbLib = global.supabase;
      if (!sbLib || typeof sbLib.createClient !== "function") {
        this._emitStatus("local", "本機通道（未載入 Supabase SDK）");
        return;
      }

      try {
        // 避免 file:// 或無網路下無限重試拖慢 UI
        this._sbClient = sbLib.createClient(SUPABASE_CONFIG.URL, SUPABASE_CONFIG.ANON_KEY, {
          realtime: {
            params: { eventsPerSecond: 15 },
          },
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        const ch = this._sbClient.channel(this.channelName, {
          config: {
            broadcast: { self: false, ack: false },
          },
        });

        ch.on("broadcast", { event: "arena" }, (envelope) => {
          this._dispatch(envelope && envelope.payload);
        });

        this._sbChannel = ch;
        ch.subscribe((status, err) => {
          if (this._destroyed) return;
          if (status === "SUBSCRIBED") {
            this._sbReady = true;
            this._emitStatus("cloud", "雲端即時同步中（支援全班 iPad 連線）");
            if (this.role === "student") {
              this.send(ARENA_EVENTS.REQUEST_SYNC, { reason: "cloud_subscribed" });
            }
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            this._sbReady = false;
            const errMsg = err && err.message ? err.message : status;
            this._emitStatus("local", `雲端暫不可用（${errMsg}），已自動切換本機通道`);
          }
        });
      } catch (e) {
        this._sbReady = false;
        this._emitStatus("local", "本機通道模式");
      }
    }

    _rememberId(msgId) {
      if (!msgId) return;
      this._seenIds.add(msgId);
      this._seenQueue.push(msgId);
      if (this._seenQueue.length > MAX_SEEN) {
        const old = this._seenQueue.shift();
        this._seenIds.delete(old);
      }
    }

    _dispatch(packet) {
      if (this._destroyed || !packet || typeof packet !== "object") return;
      if (packet.roomCode && packet.roomCode !== this.roomCode) return;
      if (packet.senderId === this.senderId) return;
      if (packet.msgId && this._seenIds.has(packet.msgId)) return;
      this._rememberId(packet.msgId);
      if (this.onMessage) {
        this.onMessage(packet);
      }
    }

    _handleStorage(ev) {
      if (!ev || ev.key !== this.storageBusKey || !ev.newValue) return;
      try {
        const packet = JSON.parse(ev.newValue);
        this._dispatch(packet);
      } catch (_) {
        // 忽略損毀封包
      }
    }

    send(type, payload = {}) {
      if (this._destroyed) return null;
      this._seq += 1;
      const packet = {
        msgId: `${this.senderId}:${this._seq}:${Date.now()}`,
        type,
        payload,
        senderId: this.senderId,
        role: this.role,
        roomCode: this.roomCode,
        timestamp: Date.now(),
      };

      // 1. 本機 BroadcastChannel
      if (this._bc) {
        try {
          this._bc.postMessage(packet);
        } catch (_) {}
      }

      // 2. 本機 localStorage storage 事件備援
      if (typeof localStorage !== "undefined") {
        try {
          localStorage.setItem(this.storageBusKey, JSON.stringify(packet));
        } catch (_) {}
      }

      // 3. Supabase Realtime Broadcast 跨網段即時通道
      if (this._sbReady && this._sbChannel) {
        try {
          this._sbChannel.send({
            type: "broadcast",
            event: "arena",
            payload: packet,
          });
        } catch (_) {}
      }

      return packet;
    }

    saveSnapshot(data) {
      if (typeof localStorage === "undefined") return;
      try {
        localStorage.setItem(this.snapshotKey, JSON.stringify(data));
      } catch (_) {}
    }

    loadSnapshot() {
      if (typeof localStorage === "undefined") return null;
      try {
        const raw = localStorage.getItem(this.snapshotKey);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    clearSnapshot() {
      if (typeof localStorage === "undefined") return;
      try {
        localStorage.removeItem(this.snapshotKey);
        localStorage.removeItem(this.storageBusKey);
      } catch (_) {}
    }

    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      if (this._bc) {
        this._bc.removeEventListener("message", this._boundHandleBC);
        try {
          this._bc.close();
        } catch (_) {}
        this._bc = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", this._boundHandleStorage);
      }
      if (this._sbChannel && this._sbClient) {
        try {
          this._sbClient.removeChannel(this._sbChannel);
        } catch (_) {}
        this._sbChannel = null;
      }
      this._sbReady = false;
      this._seenIds.clear();
      this._seenQueue = [];
    }
  }

  global.ARENA_EVENTS = ARENA_EVENTS;
  global.ArenaSync = ArenaSync;
})(typeof window !== "undefined" ? window : globalThis);
