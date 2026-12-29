/* 潮和魔法學院｜七大元素派系資料、SVG 盾徽與 Web Audio 魔法音效引擎
 * 使用一般全域掛載（非 ES Module），相容 file:// 與 HTTP / GitHub Pages。
 */

(function (global) {
  const GUILDS = [
    {
      id: "g1",
      groupNum: 1,
      groupLabel: "第 1 組",
      name: "赤焰鳳凰派",
      shortName: "赤焰鳳凰",
      element: "火系",
      color: "#e04836",
      colorDark: "#8f2318",
      colorLight: "#ff9b87",
      glow: "rgba(224, 72, 54, 0.42)",
      bgSoft: "rgba(224, 72, 54, 0.16)",
      motto: "燃燒熱情・詞句生輝",
      layout: "grid2x2",
      slotPool: ["A", "B", "C", "D"],
    },
    {
      id: "g2",
      groupNum: 2,
      groupLabel: "第 2 組",
      name: "潮汐海龍派",
      shortName: "潮汐海龍",
      element: "水系",
      color: "#2488e8",
      colorDark: "#124c8c",
      colorLight: "#8cc8ff",
      glow: "rgba(36, 136, 232, 0.42)",
      bgSoft: "rgba(36, 136, 232, 0.16)",
      motto: "海納百川・行雲流水",
      layout: "grid2x2",
      slotPool: ["A", "C", "D"],
    },
    {
      id: "g3",
      groupNum: 3,
      groupLabel: "第 3 組",
      name: "翡翠森靈派",
      shortName: "翡翠森靈",
      element: "木系",
      color: "#1fa866",
      colorDark: "#0f5c36",
      colorLight: "#7ef0b5",
      glow: "rgba(31, 168, 102, 0.42)",
      bgSoft: "rgba(31, 168, 102, 0.16)",
      motto: "紮根詞彙・枝葉繁茂",
      layout: "grid2x2",
      slotPool: ["A", "B", "C", "D"],
    },
    {
      id: "g4",
      groupNum: 4,
      groupLabel: "第 4 組",
      name: "雷霆獅鷲派",
      shortName: "雷霆獅鷲",
      element: "雷系",
      color: "#e8a317",
      colorDark: "#8c5f06",
      colorLight: "#ffe184",
      glow: "rgba(232, 163, 23, 0.45)",
      bgSoft: "rgba(232, 163, 23, 0.17)",
      motto: "疾如閃電・銳不可當",
      layout: "grid2x2",
      slotPool: ["A", "B", "C", "D"],
    },
    {
      id: "g5",
      groupNum: 5,
      groupLabel: "第 5 組",
      name: "星辰秘法派",
      shortName: "星辰秘法",
      element: "星系",
      color: "#8c52ff",
      colorDark: "#4b239c",
      colorLight: "#cbb0ff",
      glow: "rgba(140, 82, 255, 0.45)",
      bgSoft: "rgba(140, 82, 255, 0.17)",
      motto: "博學多聞・星輝引路",
      layout: "grid2x2",
      slotPool: ["A", "B", "C", "D"],
    },
    {
      id: "g6",
      groupNum: 6,
      groupLabel: "第 6 組",
      name: "霜雪銀狼派",
      shortName: "霜雪銀狼",
      element: "冰系",
      color: "#12b5c9",
      colorDark: "#096673",
      colorLight: "#8ef0fa",
      glow: "rgba(18, 181, 201, 0.42)",
      bgSoft: "rgba(18, 181, 201, 0.16)",
      motto: "冷靜明辨・團隊同行",
      layout: "grid2x2",
      slotPool: ["A", "B", "C", "D"],
    },
    {
      id: "g7",
      groupNum: 7,
      groupLabel: "第 7 組",
      name: "聖光獨角派",
      shortName: "聖光獨角",
      element: "光系",
      color: "#e2549c",
      colorDark: "#882257",
      colorLight: "#ffadd5",
      glow: "rgba(226, 84, 156, 0.42)",
      bgSoft: "rgba(226, 84, 156, 0.16)",
      motto: "純淨真誠・光芒萬丈",
      layout: "row1x4",
      slotPool: ["A", "B", "C", "D"],
    },
  ];

  function getGuildById(id) {
    return GUILDS.find((g) => g.id === id) || GUILDS[0];
  }

  function getSlotPositionLabel(guildId, slot) {
    const g = getGuildById(guildId);
    if (g.layout === "row1x4") {
      return { A: "最左", B: "中左", C: "中右", D: "最右" }[slot] || "";
    }
    return { A: "左上", B: "右上", C: "左下", D: "右下" }[slot] || "";
  }

  function renderSeatMiniMap(guildId, activeSlot, compact = false) {
    const g = getGuildById(guildId);
    const slots = ["A", "B", "C", "D"];
    const layoutCls = g.layout === "row1x4" ? "row1x4" : "grid2x2";
    const sizeCls = compact ? "compact" : "";
    return `
      <div class="seat-mini ${layoutCls} ${sizeCls}" role="img" aria-label="${g.groupLabel}座位圖，主答位置 ${activeSlot || "未指定"}">
        ${slots
          .map((s) => `<span class="seat-cell ${s === activeSlot ? "active" : ""}">${s}</span>`)
          .join("")}
      </div>
    `;
  }

  function getGuildEmblemPath(id) {
    switch (id) {
      case "g1": // 赤焰鳳凰：雙翼與焰心
        return `
          <path d="M50 22 C43 32 39 40 44 50 C40 47 36 42 35 37 C27 46 28 60 39 67 C42 69 46 70 50 70 C54 70 58 69 61 67 C72 60 73 46 65 37 C64 42 60 47 56 50 C61 40 57 32 50 22 Z" fill="url(#em-${id})" stroke="#fff4d2" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M50 38 C46 46 46 53 50 61 C54 53 54 46 50 38 Z" fill="#fff7dc"/>
          <path d="M23 36 C28 34 32 37 33 43 C27 43 24 41 23 36 Z M77 36 C72 34 68 37 67 43 C73 43 76 41 77 36 Z" fill="#ffe194" opacity="0.9"/>
        `;
      case "g2": // 潮汐海龍：三叉戟與浪濤
        return `
          <path d="M50 20 L54 31 L50 34 L46 31 Z" fill="#fff7dc"/>
          <path d="M50 29 L50 68" stroke="#fff7dc" stroke-width="4" stroke-linecap="round"/>
          <path d="M35 33 C34 45 41 49 50 49 C59 49 66 45 65 33 L60 39 C60 42 56 44 50 44 C44 44 40 42 40 39 Z" fill="url(#em-${id})" stroke="#fff7dc" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M25 60 Q37 52 50 60 T75 60" fill="none" stroke="#c8ecff" stroke-width="3.6" stroke-linecap="round"/>
          <path d="M29 69 Q40 62 50 69 T71 69" fill="none" stroke="#fff7dc" stroke-width="2.4" stroke-linecap="round" opacity="0.88"/>
        `;
      case "g3": // 翡翠森靈：世界樹葉與藤紋
        return `
          <path d="M50 20 C31 30 27 52 44 66 C48 69 52 69 56 66 C73 52 69 30 50 20 Z" fill="url(#em-${id})" stroke="#f4ffec" stroke-width="1.8"/>
          <path d="M50 28 L50 72" stroke="#f7ffe8" stroke-width="3" stroke-linecap="round"/>
          <path d="M50 40 L39 34 M50 40 L61 34 M50 51 L37 45 M50 51 L63 45 M50 61 L42 57 M50 61 L58 57" stroke="#f7ffe8" stroke-width="2.2" stroke-linecap="round"/>
          <circle cx="50" cy="24" r="3" fill="#fff7b8"/>
        `;
      case "g4": // 雷霆獅鷲：雙翼與閃電
        return `
          <path d="M20 35 L39 40 L34 46 L23 43 Z M25 49 L41 51 L36 57 L27 55 Z M80 35 L61 40 L66 46 L77 43 Z M75 49 L59 51 L64 57 L73 55 Z" fill="#ffe99f" opacity="0.92"/>
          <path d="M55 20 L36 48 L49 48 L42 73 L66 41 L52 41 Z" fill="url(#em-${id})" stroke="#fff9de" stroke-width="1.8" stroke-linejoin="round"/>
        `;
      case "g5": // 星辰秘法：新月與星辰法陣
        return `
          <circle cx="50" cy="46" r="21" fill="none" stroke="#e9dbff" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.78"/>
          <path d="M57 26 A18 18 0 1 0 57 66 A14 14 0 1 1 57 26 Z" fill="url(#em-${id})" stroke="#fff7dc" stroke-width="1.5"/>
          <path d="M61 33 L63.5 39.5 L70 42 L63.5 44.5 L61 51 L58.5 44.5 L52 42 L58.5 39.5 Z" fill="#fff4bd"/>
          <circle cx="38" cy="30" r="2.2" fill="#fff4bd"/>
          <circle cx="67" cy="56" r="1.9" fill="#e6d6ff"/>
        `;
      case "g6": // 霜雪銀狼：六角冰晶
        return `
          <g stroke="url(#em-${id})" stroke-width="3.6" stroke-linecap="round">
            <line x1="50" y1="21" x2="50" y2="71"/>
            <line x1="28.3" y1="33.5" x2="71.7" y2="58.5"/>
            <line x1="71.7" y1="33.5" x2="28.3" y2="58.5"/>
          </g>
          <g stroke="#efffff" stroke-width="2" stroke-linecap="round" fill="none">
            <path d="M44 27 L50 32 L56 27 M44 65 L50 60 L56 65"/>
            <path d="M31 41 L37 38 L35 32 M69 51 L63 54 L65 60"/>
            <path d="M65 32 L63 38 L69 41 M35 60 L37 54 L31 51"/>
          </g>
          <polygon points="50,36 59,41 59,51 50,56 41,51 41,41" fill="#ecfdff" stroke="#12b5c9" stroke-width="2"/>
          <circle cx="50" cy="46" r="3.2" fill="#12b5c9"/>
        `;
      case "g7": // 聖光獨角：曙光四角星與獨角冠
      default:
        return `
          <path d="M50 18 L55 37 L74 44 L55 51 L50 70 L45 51 L26 44 L45 37 Z" fill="url(#em-${id})" stroke="#fff6fb" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M50 26 L52.5 41.5 L68 44 L52.5 46.5 L50 62 L47.5 46.5 L32 44 L47.5 41.5 Z" fill="#fffdf6"/>
          <circle cx="50" cy="44" r="5" fill="#ffd86e" stroke="#ffffff" stroke-width="1.4"/>
          <path d="M36 27 L38 31 L42 32 L38 33 L36 37 L34 33 L30 32 L34 31 Z M65 56 L66.5 59 L69.5 60 L66.5 61 L65 64 L63.5 61 L60.5 60 L63.5 59 Z" fill="#ffeaa8"/>
        `;
    }
  }

  // 產生精細 RPG 學院金邊盾徽 inline SVG（避免重複 gradient ID）
  let crestSeq = 0;
  function renderGuildCrest(guildId, size = 48) {
    const g = getGuildById(guildId);
    crestSeq += 1;
    const uid = `${g.id}-${crestSeq}`;
    const rawEmblem = getGuildEmblemPath(g.id).replace(
      new RegExp(`url\\(#em-${g.id}\\)`, "g"),
      `url(#em-${uid})`
    );
    return `
      <svg class="guild-crest-svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="bg-${uid}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${g.color}"/>
            <stop offset="55%" stop-color="${g.colorDark}"/>
            <stop offset="100%" stop-color="#0f1526"/>
          </linearGradient>
          <linearGradient id="gold-${uid}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff1b8"/>
            <stop offset="45%" stop-color="#e3bc52"/>
            <stop offset="100%" stop-color="#9e761e"/>
          </linearGradient>
          <linearGradient id="em-${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff9e3"/>
            <stop offset="55%" stop-color="${g.colorLight}"/>
            <stop offset="100%" stop-color="${g.color}"/>
          </linearGradient>
        </defs>
        <path d="M50 5 L88 18 L84 56 C80 76 66 89 50 96 C34 89 20 76 16 56 L12 18 Z"
              fill="url(#bg-${uid})" stroke="url(#gold-${uid})" stroke-width="5.5" stroke-linejoin="round"/>
        <path d="M50 12 L80 23 L77 54 C74 70 62 82 50 88 C38 82 26 70 23 54 L20 23 Z"
              fill="none" stroke="rgba(255,244,200,0.45)" stroke-width="1.6"/>
        ${rawEmblem}
      </svg>
    `;
  }

  // ================= 純 Web Audio API 魔法音效引擎 =================
  const MagicSFX = {
    enabled: true,
    ctx: null,

    _getCtx() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        try {
          this.ctx = new AudioCtx();
        } catch (_) {
          return null;
        }
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    _tone(freq, startOffset, duration, type = "triangle", gainVal = 0.09, slideTo = null) {
      const ctx = this._getCtx();
      if (!ctx) return;
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    },

    play(cue) {
      if (!this.enabled) return;
      try {
        switch (cue) {
          case "lock": // 選擇題鎖定施法
            this._tone(523.25, 0, 0.09, "triangle", 0.07, 659.25);
            break;
          case "raiseHand": // 手寫題舉手召喚鈴
            this._tone(659.25, 0, 0.14, "sine", 0.08);
            this._tone(987.77, 0.11, 0.24, "sine", 0.07);
            break;
          case "approve": // 老師認證通過
            this._tone(523.25, 0, 0.12, "triangle", 0.09);
            this._tone(659.25, 0.09, 0.12, "triangle", 0.09);
            this._tone(783.99, 0.18, 0.14, "triangle", 0.09);
            this._tone(1046.5, 0.28, 0.34, "sine", 0.08);
            break;
          case "revealCorrect": // 揭曉答案魔法豎琴
            this._tone(440, 0, 0.15, "triangle", 0.07);
            this._tone(554.37, 0.08, 0.16, "triangle", 0.07);
            this._tone(659.25, 0.16, 0.18, "triangle", 0.08);
            this._tone(880, 0.24, 0.38, "sine", 0.09);
            break;
          case "doubleBoost": // 雙倍魔力啟動
            this._tone(330, 0, 0.12, "sawtooth", 0.05, 660);
            this._tone(495, 0.1, 0.14, "triangle", 0.07, 990);
            this._tone(660, 0.2, 0.28, "sine", 0.08);
            break;
          case "tick": // 最後 5 秒倒數
            this._tone(880, 0, 0.06, "square", 0.03);
            break;
          case "timeUp": // 時間到鐘聲
            this._tone(493.88, 0, 0.2, "triangle", 0.09);
            this._tone(392, 0.18, 0.24, "triangle", 0.09);
            this._tone(329.63, 0.38, 0.45, "triangle", 0.08);
            break;
          case "leaderboard": // 排行榜號角
            this._tone(392, 0, 0.14, "triangle", 0.08);
            this._tone(523.25, 0.12, 0.14, "triangle", 0.08);
            this._tone(659.25, 0.24, 0.18, "triangle", 0.08);
            this._tone(783.99, 0.38, 0.45, "sine", 0.09);
            break;
          default:
            break;
        }
      } catch (_) {
        // 忽略自動播放限制
      }
    },
  };

  global.MAGIC_GUILDS = {
    GUILDS,
    getGuildById,
    renderGuildCrest,
    getSlotPositionLabel,
    renderSeatMiniMap,
  };
  global.MagicSFX = MagicSFX;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { GUILDS, getGuildById, renderGuildCrest, getSlotPositionLabel, renderSeatMiniMap };
  }
})(typeof window !== "undefined" ? window : globalThis);
