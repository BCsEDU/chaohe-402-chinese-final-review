/* 潮和魔法學院・七大元素派系盃｜大螢幕投影主控台（Host + Stage 合一）
 * 權威狀態機：管理 50 題投影、7 大派系積分、選擇題自動結算、手寫題老師認證通過、
 * 排行榜／頒獎台、QR Code 與 Supabase Realtime / 本機雙通道即時同步。
 */

(function () {
  const DATA = window.REVIEW_DATA;
  const GUILD_LIB = window.MAGIC_GUILDS;
  const SFX = window.MagicSFX;
  const EVENTS = window.ARENA_EVENTS;

  if (!DATA || !GUILD_LIB || !window.ArenaSync) {
    throw new Error("缺少必要模組（data.js / guilds.js / sync.js）");
  }

  const { UNITS, TYPE_META, QUESTIONS } = DATA;
  const { GUILDS, getGuildById, renderGuildCrest, getSlotPositionLabel, renderSeatMiniMap } = GUILD_LIB;

  const STORAGE_KEY = "chaohe_magic_arena_host_v1";
  const TIMER_DURATIONS = [30, 60, 90];
  const SPEED_BONUS = [30, 20, 10]; // 前三名速度獎金

  const urlParams = new URLSearchParams(window.location.search);
  const initialRoom = (urlParams.get("room") || "402M")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 10) || "402M";

  function makeInitialGuildStats() {
    const obj = {};
    GUILDS.forEach((g) => {
      obj[g.id] = {
        id: g.id,
        score: 0,
        streak: 0,
        passedCount: 0,
        online: false,
        lastSeen: 0,
      };
    });
    return obj;
  }

  const state = {
    roomCode: initialRoom,
    view: "lobby", // "lobby" | "slide"
    currentIndex: 0,
    revealed: false,
    slotRevealed: {},
    typoMarked: false,
    hintOpen: false,
    blocksOpen: false,
    maskedBlocks: {},
    eliminatedOpts: {},
    doublePoints: false,
    fontScale: 1,
    soundEnabled: true,
    drawerOpen: false,
    rankOpen: false,
    seatGuideOpen: false,
    rankTab: "bars", // "bars" | "podium"
    simEnabled: false,
    doneIds: {},
    guilds: makeInitialGuildStats(),
    slotBags: {},
    lastDrawnSlot: {},
    // 每一題的各組作答與老師審核狀態：{ [qId]: { [guildId]: { choice, submittedAt, answerOrder, raised, raisedAt, raiseOrder, verdict, awardedPoints, manualOverride, assignedSlot } } }
    rounds: {},
    timerDurIdx: 0,
    timerLeft: 30,
    timerRunning: false,
    timerId: null,
  };

  let sync = null;
  let simTimer = null;

  // ================= 存取本機快照 =================
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (!p || typeof p !== "object") return;
      if (p.doneIds && typeof p.doneIds === "object") state.doneIds = p.doneIds;
      if (p.guilds && typeof p.guilds === "object") {
        GUILDS.forEach((g) => {
          const saved = p.guilds[g.id];
          if (saved) {
            state.guilds[g.id] = {
              id: g.id,
              score: Number(saved.score) || 0,
              streak: Number(saved.streak) || 0,
              passedCount: Number(saved.passedCount) || 0,
              online: false,
              lastSeen: 0,
            };
          }
        });
      }
      if (p.rounds && typeof p.rounds === "object") state.rounds = p.rounds;
      if (p.slotBags && typeof p.slotBags === "object") state.slotBags = p.slotBags;
      if (p.lastDrawnSlot && typeof p.lastDrawnSlot === "object") state.lastDrawnSlot = p.lastDrawnSlot;
      if (typeof p.fontScale === "number" && p.fontScale >= 0.8 && p.fontScale <= 1.5) {
        state.fontScale = p.fontScale;
      }
      if (typeof p.soundEnabled === "boolean") state.soundEnabled = p.soundEnabled;
      if (typeof p.roomCode === "string" && p.roomCode && !urlParams.get("room")) {
        state.roomCode = p.roomCode;
      }
    } catch (_) {}
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          roomCode: state.roomCode,
          doneIds: state.doneIds,
          guilds: state.guilds,
          rounds: state.rounds,
          slotBags: state.slotBags,
          lastDrawnSlot: state.lastDrawnSlot,
          fontScale: state.fontScale,
          soundEnabled: state.soundEnabled,
        })
      );
    } catch (_) {}
  }

  // ================= 工具函式 =================
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatStem(raw) {
    return escapeHtml(raw).replace(/〔([^〕]+)〕/g, (_, inner) => {
      const isNeg = /不同|錯誤|不是|最不|不合理|不屬於/.test(inner);
      return `<span class="${isNeg ? "neg-hl" : "em-hl"}">${inner}</span>`;
    });
  }

  function renderZhuyinVertical(zy) {
    const raw = String(zy || "").trim();
    const isLight = raw.startsWith("˙") || raw.endsWith("˙");
    let tone = "";
    const symbols = [];
    for (const ch of raw) {
      if (ch === "˙") continue;
      if (ch === "ˊ" || ch === "ˇ" || ch === "ˋ") tone = ch;
      else symbols.push(ch);
    }
    const lightHtml = isLight ? `<span class="zy-light" aria-hidden="true">˙</span>` : "";
    const symsHtml = symbols.map((s) => `<span class="zy-sym">${escapeHtml(s)}</span>`).join("");
    const tonePos = `pos-${Math.min(Math.max(symbols.length, 1), 3)}`;
    const toneHtml = tone
      ? `<span class="zy-tone-col ${tonePos}"><span class="zy-tone-mark">${tone}</span></span>`
      : "";
    return `<span class="zy-vert" aria-label="${escapeHtml(raw)}"><span class="zy-main-col">${lightHtml}${symsHtml}</span>${toneHtml}</span>`;
  }

  function guildStyleVars(g) {
    return `--g-color:${g.color};--g-dark:${g.colorDark};--g-light:${g.colorLight};--g-glow:${g.glow};--g-soft:${g.bgSoft};`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2000);
  }

  function getUnitMeta(unitId) {
    return UNITS.find((u) => u.id === unitId) || UNITS[0];
  }

  function getUnitQuestions(unitId) {
    return QUESTIONS.filter((q) => q.unit === unitId);
  }

  function getCurrentQuestion() {
    return QUESTIONS[state.currentIndex];
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // 公平防連抽袋子抽籤（依各組 slotPool）
  function drawSlotForGuild(guildId) {
    const g = getGuildById(guildId);
    const pool = Array.isArray(g.slotPool) && g.slotPool.length ? g.slotPool : ["A", "B", "C", "D"];
    let bag = Array.isArray(state.slotBags[guildId]) ? state.slotBags[guildId].filter((s) => pool.includes(s)) : [];
    if (bag.length === 0) {
      bag = shuffleArray(pool);
      const last = state.lastDrawnSlot[guildId];
      if (bag.length > 1 && bag[0] === last) {
        const swapIdx = 1 + Math.floor(Math.random() * (bag.length - 1));
        const tmp = bag[0];
        bag[0] = bag[swapIdx];
        bag[swapIdx] = tmp;
      }
    }
    const picked = bag.shift();
    state.slotBags[guildId] = bag;
    state.lastDrawnSlot[guildId] = picked;
    return picked;
  }

  function ensureRound(qId) {
    if (!state.rounds[qId]) state.rounds[qId] = {};
    let changed = false;
    GUILDS.forEach((g) => {
      if (!state.rounds[qId][g.id]) {
        state.rounds[qId][g.id] = {
          choice: null,
          submittedAt: 0,
          answerOrder: 0,
          raised: false,
          raisedAt: 0,
          raiseOrder: 0,
          verdict: "pending", // "pending" | "pass" | "perfect" | "wrong"
          awardedPoints: 0,
          prevStreakBeforeAward: null,
          countedPass: false,
          assignedSlot: drawSlotForGuild(g.id),
        };
        changed = true;
      } else if (!state.rounds[qId][g.id].assignedSlot || !g.slotPool.includes(state.rounds[qId][g.id].assignedSlot)) {
        state.rounds[qId][g.id].assignedSlot = drawSlotForGuild(g.id);
        changed = true;
      }
    });
    if (changed) saveState();
    return state.rounds[qId];
  }

  function rerollAssignedSlots() {
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);
    GUILDS.forEach((g) => {
      round[g.id].assignedSlot = drawSlotForGuild(g.id);
    });
    SFX.play("lock");
    saveState();
    renderGuildHUD();
    broadcastState();
    showToast("🎲 已重新隨機指定本題各組主答（A/B/C/D）！");
  }

  // 對學生端防洩題的題目摘要（未揭曉絕不附帶 answer 或 explanation）
  function buildPublicQuestionPayload(q, revealed) {
    const unit = getUnitMeta(q.unit);
    const tMeta = TYPE_META[q.type];
    const base = {
      id: q.id,
      globalIndex: state.currentIndex + 1,
      total: QUESTIONS.length,
      unitLabel: unit.label,
      unitTitle: unit.title,
      type: q.type,
      typeLabel: tMeta.label,
      isMc: q.type === "mc",
      instruction: q.instruction,
      subTag: q.subTag || "",
    };
    if (q.type === "mc") {
      base.stem = q.stem;
      base.passage = q.passage || null;
      base.options = q.options.slice();
      if (revealed) {
        base.answer = q.answer;
      }
    } else if (q.type === "typo") {
      base.promptHint = `找出句子中的 ${q.wrongCount} 個錯別字，寫在紙上／白板上`;
    } else if (q.type === "zhuyin") {
      const slotCount = q.segments.filter((s) => s.mode).length;
      base.promptHint = `共 ${slotCount} 格國字或注音，寫好後舉手召喚老師確認`;
    } else if (q.type === "phrase") {
      base.promptHint = `原句：${q.origin}｜照結構寫在紙上／白板上`;
    } else if (q.type === "sentence") {
      base.promptHint = `句型「${q.patternFormula}」｜完成句子後舉手召喚老師`;
    }
    return base;
  }

  function getSortedRankings() {
    return GUILDS.map((g) => ({
      ...g,
      ...state.guilds[g.id],
    })).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.passedCount !== a.passedCount) return b.passedCount - a.passedCount;
      return a.groupNum - b.groupNum;
    });
  }

  // ================= 即時同步通道 =================
  function updateConnUI(mode, detail) {
    const label = mode === "cloud" ? "☁ 雲端連線" : "● 本機通道";
    ["lobby-conn-dot", "top-conn-dot"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = label;
      el.title = detail || "";
      el.classList.toggle("cloud", mode === "cloud");
      el.classList.toggle("local", mode !== "cloud");
    });
  }

  function broadcastState() {
    if (!sync) return;
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);
    const ranked = getSortedRankings();
    const rankMap = {};
    ranked.forEach((item, idx) => {
      rankMap[item.id] = idx + 1;
    });

    const roundSnapshot = {};
    GUILDS.forEach((g) => {
      const r = round[g.id];
      roundSnapshot[g.id] = {
        choice: state.revealed || q.type !== "mc" ? r.choice : r.choice !== null ? -1 : null,
        hasAnswered: r.choice !== null,
        answerOrder: r.answerOrder,
        raised: r.raised,
        raiseOrder: r.raiseOrder,
        verdict: r.verdict,
        awardedPoints: r.awardedPoints,
        assignedSlot: r.assignedSlot,
      };
    });

    sync.send(EVENTS.STATE_SYNC, {
      roomCode: state.roomCode,
      view: state.view,
      question: buildPublicQuestionPayload(q, state.revealed),
      revealed: state.revealed,
      doublePoints: state.doublePoints,
      timerLeft: state.timerLeft,
      timerRunning: state.timerRunning,
      guilds: state.guilds,
      ranks: rankMap,
      round: roundSnapshot,
    });
  }

  function spawnCheerBubble(guildId, emoji) {
    const layer = document.getElementById("cheer-layer");
    if (!layer) return;
    const g = getGuildById(guildId);
    const bubble = document.createElement("div");
    bubble.className = "cheer-bubble";
    bubble.setAttribute("style", `${guildStyleVars(g)}left:${10 + Math.random() * 76}%;`);
    bubble.innerHTML = `${renderGuildCrest(g.id, 22)}<span>${escapeHtml(g.groupLabel)}</span><span>${escapeHtml(emoji)}</span>`;
    layer.appendChild(bubble);
    setTimeout(() => bubble.remove(), 2900);
  }

  function handleIncomingMessage(packet) {
    if (!packet || !packet.type) return;
    const p = packet.payload || {};
    const gId = p.guildId;
    const validGuild = GUILDS.some((g) => g.id === gId);

    if (packet.type === EVENTS.REQUEST_SYNC) {
      broadcastState();
      return;
    }

    if (packet.type === EVENTS.GUILD_JOIN && validGuild) {
      const gs = state.guilds[gId];
      const wasOnline = gs.online;
      gs.online = true;
      gs.lastSeen = Date.now();
      saveState();
      if (!wasOnline) {
        const g = getGuildById(gId);
        showToast(`${g.groupLabel}・${g.shortName} 已就位！`);
        SFX.play("lock");
      }
      renderLobbyGuilds();
      broadcastState();
      return;
    }

    if (packet.type === EVENTS.GUILD_ANSWER && validGuild) {
      const q = getCurrentQuestion();
      if (q.type !== "mc" || p.questionId !== q.id || state.revealed) return;
      const round = ensureRound(q.id);
      const entry = round[gId];
      state.guilds[gId].online = true;
      state.guilds[gId].lastSeen = Date.now();
      if (entry.choice !== null) return; // 已鎖定作答防改

      const cIdx = Number(p.choiceIndex);
      if (!Number.isInteger(cIdx) || cIdx < 0 || cIdx > 3) return;
      const answeredCount = GUILDS.filter((g) => round[g.id].choice !== null).length;
      entry.choice = cIdx;
      entry.submittedAt = Date.now();
      entry.answerOrder = answeredCount + 1;
      SFX.play("lock");
      saveState();
      renderGuildHUD();
      broadcastState();

      if (answeredCount + 1 === GUILDS.length) {
        showToast("⚡ 七組全數施法完成！可以揭曉答案了");
      }
      return;
    }

    if (packet.type === EVENTS.GUILD_HAND_RAISE && validGuild) {
      const q = getCurrentQuestion();
      if (q.type === "mc" || p.questionId !== q.id) return;
      const round = ensureRound(q.id);
      const entry = round[gId];
      state.guilds[gId].online = true;
      state.guilds[gId].lastSeen = Date.now();
      if (p.raised) {
        if (!entry.raised) {
          const raisedCount = GUILDS.filter((g) => round[g.id].raised).length;
          entry.raised = true;
          entry.raisedAt = Date.now();
          entry.raiseOrder = raisedCount + 1;
          SFX.play("raiseHand");
          const g = getGuildById(gId);
          showToast(`✋ ${g.groupLabel}（${g.shortName}）召喚老師確認！`);
        }
      } else {
        entry.raised = false;
        entry.raiseOrder = 0;
      }
      saveState();
      renderGuildHUD();
      broadcastState();
      return;
    }

    if (packet.type === EVENTS.GUILD_CHEER && validGuild) {
      const allowed = ["🔥", "⚡", "✨", "🛡️", "🎉", "💪"];
      const emoji = allowed.includes(p.emoji) ? p.emoji : "✨";
      spawnCheerBubble(gId, emoji);
    }
  }

  function initSync(roomCode) {
    if (sync) sync.destroy();
    state.roomCode = roomCode;
    sync = new window.ArenaSync({
      roomCode,
      role: "host",
      onMessage: handleIncomingMessage,
      onStatusChange: ({ mode, detail }) => updateConnUI(mode, detail),
    });
    renderQRCode();
    broadcastState();
  }

  // ================= QR Code 產生 =================
  function getPlayUrl() {
    const base = window.location.href.split("?")[0].split("#")[0];
    const dir = base.slice(0, base.lastIndexOf("/") + 1);
    return `${dir}play.html?room=${encodeURIComponent(state.roomCode)}`;
  }

  function renderQRCode() {
    const url = getPlayUrl();
    const box = document.getElementById("qr-box");
    const link = document.getElementById("link-open-play");
    const note = document.getElementById("qr-note");
    const roomInput = document.getElementById("room-input");
    if (roomInput) roomInput.value = state.roomCode;
    if (link) link.href = `play.html?room=${encodeURIComponent(state.roomCode)}`;

    if (note) {
      if (window.location.protocol === "file:") {
        note.className = "qr-note warn";
        note.textContent = "目前為本機 file://，點「開新分頁」可測試；推上 GitHub Pages 或區網後平板即可掃碼！";
      } else {
        note.className = "qr-note";
        note.textContent = `房號 ${state.roomCode}｜七組平板掃碼選擇派系即可加入`;
      }
    }

    if (!box) return;
    if (typeof window.qrcode === "function") {
      try {
        const qr = window.qrcode(0, "M");
        qr.addData(url);
        qr.make();
        box.innerHTML = qr.createSvgTag(4, 2);
      } catch (_) {
        box.innerHTML = `<div style="font-size:11px;color:#222;text-align:center;">房號<br><strong>${escapeHtml(state.roomCode)}</strong></div>`;
      }
    } else {
      box.innerHTML = `<div style="font-size:11px;color:#222;text-align:center;">房號<br><strong>${escapeHtml(state.roomCode)}</strong></div>`;
    }
  }

  // ================= 積分計算與老師審核 =================
  function applyVerdictPoints(qId, guildId, newVerdict, extraSpeedBonus = 0) {
    const round = ensureRound(qId);
    const entry = round[guildId];
    const gs = state.guilds[guildId];

    // 先回退此組在此題先前已給的分數與連勝紀錄
    if (entry.awardedPoints !== 0) {
      gs.score = Math.max(0, gs.score - entry.awardedPoints);
      entry.awardedPoints = 0;
    }
    if (entry.countedPass) {
      gs.passedCount = Math.max(0, gs.passedCount - 1);
      entry.countedPass = false;
    }
    if (entry.prevStreakBeforeAward !== null) {
      gs.streak = entry.prevStreakBeforeAward;
      entry.prevStreakBeforeAward = null;
    }

    entry.verdict = newVerdict;
    const mult = state.doublePoints ? 2 : 1;

    if (newVerdict === "pass" || newVerdict === "perfect") {
      entry.prevStreakBeforeAward = gs.streak;
      const nextStreak = gs.streak + 1;
      const streakBonus = nextStreak >= 2 ? Math.min(60, (nextStreak - 1) * 20) : 0;
      const basePts = newVerdict === "perfect" ? 150 : 100;
      const total = (basePts + extraSpeedBonus + streakBonus) * mult;
      gs.score += total;
      gs.streak = nextStreak;
      gs.passedCount += 1;
      entry.awardedPoints = total;
      entry.countedPass = true;
    } else if (newVerdict === "wrong") {
      entry.prevStreakBeforeAward = gs.streak;
      gs.streak = 0;
    }
  }

  function settleMcRound(q) {
    const round = ensureRound(q.id);
    // 依作答順序排列答對的組別以發放前三名速度獎金
    const correctEntries = GUILDS.map((g) => ({ id: g.id, entry: round[g.id] }))
      .filter((x) => x.entry.choice === q.answer)
      .sort((a, b) => (a.entry.answerOrder || 99) - (b.entry.answerOrder || 99));

    const speedMap = {};
    correctEntries.forEach((item, idx) => {
      speedMap[item.id] = SPEED_BONUS[idx] || 0;
    });

    GUILDS.forEach((g) => {
      const e = round[g.id];
      if (e.verdict !== "pending" && e.awardedPoints > 0) return; // 已有結算或老師手動調整過
      if (e.choice === null) {
        applyVerdictPoints(q.id, g.id, "pending", 0);
      } else if (e.choice === q.answer) {
        applyVerdictPoints(q.id, g.id, "pass", speedMap[g.id] || 0);
      } else {
        applyVerdictPoints(q.id, g.id, "wrong", 0);
      }
    });
  }

  function cycleGuildVerdict(guildId) {
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);
    const e = round[guildId];
    const g = getGuildById(guildId);

    // 循環：pending -> pass -> perfect -> wrong -> pending
    let next = "pass";
    if (e.verdict === "pending") next = "pass";
    else if (e.verdict === "pass") next = q.type === "mc" ? "wrong" : "perfect";
    else if (e.verdict === "perfect") next = "wrong";
    else next = "pending";

    applyVerdictPoints(q.id, guildId, next, 0);
    if (next === "pass" || next === "perfect") {
      SFX.play("approve");
      showToast(`${next === "perfect" ? "🌟" : "✅"} ${g.groupLabel} 認證通過！+${e.awardedPoints} 魔力`);
    } else if (next === "wrong") {
      showToast(`${g.groupLabel} 標記為未通過`);
    } else {
      showToast(`${g.groupLabel} 已重置為待確認`);
    }
    saveState();
    renderGuildHUD();
    renderLobbyGuilds();
    broadcastState();
  }

  function approveAllGuilds() {
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);
    let count = 0;
    GUILDS.forEach((g) => {
      if (round[g.id].verdict !== "pass" && round[g.id].verdict !== "perfect") {
        applyVerdictPoints(q.id, g.id, "pass", 0);
        count += 1;
      }
    });
    if (count > 0) {
      SFX.play("approve");
      showToast(`🌟 已為 ${count} 組認證通過並發放魔力！`);
    } else {
      showToast("七組皆已通過囉！");
    }
    saveState();
    renderGuildHUD();
    renderLobbyGuilds();
    broadcastState();
  }

  // ================= 單機七組模擬器（老師測試用） =================
  function stopSimulatorTimers() {
    if (simTimer) {
      clearTimeout(simTimer);
      simTimer = null;
    }
  }

  function triggerSimulatorForCurrentQuestion() {
    stopSimulatorTimers();
    if (!state.simEnabled || state.view !== "slide" || state.revealed) return;
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);

    GUILDS.forEach((g) => {
      state.guilds[g.id].online = true;
    });
    renderLobbyGuilds();

    GUILDS.forEach((g, idx) => {
      if (q.type === "mc" && round[g.id].choice !== null) return;
      if (q.type !== "mc" && round[g.id].raised) return;
      const delay = 450 + idx * 380 + Math.floor(Math.random() * 400);
      setTimeout(() => {
        if (!state.simEnabled || state.view !== "slide") return;
        const curQ = getCurrentQuestion();
        if (curQ.id !== q.id || state.revealed) return;
        if (curQ.type === "mc") {
          const pickCorrect = Math.random() < 0.72;
          const choiceIndex = pickCorrect
            ? curQ.answer
            : (curQ.answer + 1 + Math.floor(Math.random() * 3)) % 4;
          handleIncomingMessage({
            type: EVENTS.GUILD_ANSWER,
            payload: { guildId: g.id, questionId: curQ.id, choiceIndex, submittedAt: Date.now() },
          });
        } else {
          handleIncomingMessage({
            type: EVENTS.GUILD_HAND_RAISE,
            payload: { guildId: g.id, questionId: curQ.id, raised: true, raisedAt: Date.now() },
          });
        }
      }, delay);
    });
  }

  function toggleSimulator() {
    state.simEnabled = !state.simEnabled;
    updateSimButtons();
    if (state.simEnabled) {
      GUILDS.forEach((g) => (state.guilds[g.id].online = true));
      renderLobbyGuilds();
      showToast("🤖 已啟動七組模擬模式（平板測試可關閉）");
      if (state.view === "slide") triggerSimulatorForCurrentQuestion();
    } else {
      stopSimulatorTimers();
      showToast("已關閉模擬模式");
    }
    broadcastState();
  }

  function updateSimButtons() {
    const label = state.simEnabled ? "🤖 模擬七組：開" : "🤖 模擬七組：關";
    const b1 = document.getElementById("btn-toggle-sim");
    const b2 = document.getElementById("btn-hud-sim");
    if (b1) {
      b1.textContent = label;
      b1.classList.toggle("active", state.simEnabled);
    }
    if (b2) {
      b2.textContent = state.simEnabled ? "🤖 模擬：開" : "🤖 模擬：關";
      b2.classList.toggle("sim-on", state.simEnabled);
    }
  }

  // ================= 倒數沙漏 =================
  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    state.timerRunning = false;
  }

  function resetTimer() {
    stopTimer();
    state.timerLeft = TIMER_DURATIONS[state.timerDurIdx];
    updateTimerUI();
  }

  function updateTimerUI() {
    const btn = document.getElementById("btn-timer");
    const disp = document.getElementById("timer-display");
    if (!btn || !disp) return;
    disp.textContent = `${state.timerLeft}s`;
    btn.classList.toggle("running", state.timerRunning && state.timerLeft > 10);
    btn.classList.toggle("urgent", state.timerRunning && state.timerLeft > 0 && state.timerLeft <= 10);
    btn.classList.toggle("done", state.timerLeft === 0);
  }

  function toggleTimer() {
    if (state.timerLeft === 0) resetTimer();
    if (state.timerRunning) {
      stopTimer();
      updateTimerUI();
      broadcastState();
      return;
    }
    state.timerRunning = true;
    updateTimerUI();
    broadcastState();
    state.timerId = setInterval(() => {
      state.timerLeft = Math.max(0, state.timerLeft - 1);
      updateTimerUI();
      if (state.timerLeft > 0 && state.timerLeft <= 5) {
        SFX.play("tick");
      }
      if (state.timerLeft === 0) {
        stopTimer();
        SFX.play("timeUp");
        showToast("⏰ 時間到！準備揭曉與結算");
      }
      broadcastState();
    }, 1000);
  }

  function cycleTimerDuration() {
    state.timerDurIdx = (state.timerDurIdx + 1) % TIMER_DURATIONS.length;
    resetTimer();
    broadcastState();
    showToast(`沙漏倒數已設為 ${TIMER_DURATIONS[state.timerDurIdx]} 秒`);
  }

  // ================= 大廳渲染 =================
  function renderLobbyGuilds() {
    const grid = document.getElementById("guild-lobby-grid");
    const countEl = document.getElementById("lobby-online-count");
    if (!grid) return;

    let onlineCnt = 0;
    grid.innerHTML = GUILDS.map((g) => {
      const gs = state.guilds[g.id];
      if (gs.online) onlineCnt += 1;
      return `
        <div class="guild-lobby-card ${gs.online ? "online" : ""}" style="${guildStyleVars(g)}">
          ${renderGuildCrest(g.id, 52)}
          <span class="guild-lobby-group">${escapeHtml(g.groupLabel)}</span>
          <div class="guild-lobby-name">${escapeHtml(g.name)}</div>
          <div class="guild-lobby-score">${gs.score} 分</div>
          <div class="guild-lobby-status">${gs.online ? "🟢 已就位" : "⚪ 等待平板"}</div>
        </div>
      `;
    }).join("");
    if (countEl) countEl.textContent = `已就位 ${onlineCnt} / ${GUILDS.length} 組`;
  }

  function renderLobbyUnits() {
    const grid = document.getElementById("unit-grid");
    const doneEl = document.getElementById("lobby-done-count");
    if (!grid) return;
    const totalDone = QUESTIONS.filter((q) => state.doneIds[q.id]).length;
    if (doneEl) doneEl.textContent = `已對答 ${totalDone} / ${QUESTIONS.length} 題`;

    grid.innerHTML = UNITS.map((u) => {
      const qs = getUnitQuestions(u.id);
      const done = qs.filter((q) => state.doneIds[q.id]).length;
      const pct = Math.round((done / qs.length) * 100);
      const firstIdx = QUESTIONS.findIndex((q) => q.unit === u.id);
      return `
        <button type="button" class="unit-card" data-jump-idx="${firstIdx}">
          <div>
            <div class="unit-card-top">
              <span class="unit-card-tag">${escapeHtml(u.label)}</span>
              <span class="unit-card-range">${escapeHtml(u.rangeLabel)}</span>
            </div>
            <div class="unit-card-title" style="margin-top:6px;">${escapeHtml(u.title)}</div>
            <div class="unit-card-desc" style="margin-top:4px;">${escapeHtml(u.desc)}</div>
          </div>
          <div>
            <div class="unit-card-prog-bar"><div class="unit-card-prog-fill" style="width:${pct}%"></div></div>
            <div class="unit-card-prog-text"><span>已對答 ${done}/${qs.length}</span><span>${pct}%</span></div>
          </div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll("[data-jump-idx]").forEach((btn) => {
      btn.addEventListener("click", () => goToSlide(Number(btn.getAttribute("data-jump-idx"))));
    });
  }

  // ================= 五大題型卷軸渲染 =================
  function buildZhuyinBody(q) {
    const totalSlots = q.segments.filter((s) => s.mode).length;
    let slotIdx = 0;
    const segsHtml = q.segments
      .map((seg) => {
        if (!seg.mode) return `<span class="zhuyin-text">${escapeHtml(seg.text)}</span>`;
        const cur = slotIdx++;
        const isRev = state.revealed || !!state.slotRevealed[cur];
        if (seg.mode === "write") {
          return `
            <span class="zy-slot ${isRev ? "revealed" : ""}" data-slot-idx="${cur}" role="button" tabindex="0">
              <span class="zy-slot-num">${escapeHtml(seg.num)}</span>
              <span class="tianzige">${escapeHtml(seg.char)}</span>
              <span class="zy-prompt-side">${renderZhuyinVertical(seg.zy)}</span>
            </span>
          `;
        }
        return `
          <span class="zy-slot ${isRev ? "revealed" : ""}" data-slot-idx="${cur}" role="button" tabindex="0">
            <span class="zy-slot-num">${escapeHtml(seg.num)}</span>
            <span class="zi-target-box">${escapeHtml(seg.char)}</span>
            <span class="zy-blank-side">${isRev ? renderZhuyinVertical(seg.zy) : ""}</span>
          </span>
        `;
      })
      .join("");

    const hintHtml = state.hintOpen && q.hint
      ? `<div class="hint-banner"><span>💡</span><span>${escapeHtml(q.hint)}</span></div>`
      : "";

    let ansHtml = "";
    if (state.revealed) {
      const chips = q.segments
        .filter((s) => s.mode)
        .map((s) =>
          s.mode === "write"
            ? `<span class="zy-ans-chip"><span style="color:#1d4b75">${escapeHtml(s.num)}</span><span class="chip-char">${escapeHtml(s.char)}</span><span>${escapeHtml(s.zy)}</span></span>`
            : `<span class="zy-ans-chip"><span style="color:#1d4b75">${escapeHtml(s.num)}</span><span class="chip-char">${escapeHtml(s.zy)}</span><span>（${escapeHtml(s.char)}）</span></span>`
        )
        .join("");
      ansHtml = `
        <div class="answer-panel">
          <div class="answer-panel-title"><span>✅ 標準答案與解析</span><span class="answer-panel-source">${escapeHtml(q.source)}</span></div>
          <div class="zy-ans-chips">${chips}</div>
          <div class="answer-panel-body">${escapeHtml(q.explanation)}</div>
        </div>
      `;
    }

    return `
      <div class="zhuyin-stage"><div class="zhuyin-sentence ${totalSlots >= 6 ? "compact" : ""}">${segsHtml}</div></div>
      <div class="zy-sub-note">學生請寫在紙上或白板，寫好後按平板「舉手」；老師點下方各派系卡片即可認證通過加分！</div>
      ${hintHtml}${ansHtml}
    `;
  }

  function buildTypoBody(q) {
    const fixMap = new Map(q.fixes.map((f) => [f.wrong, f]));
    const used = new Set();
    const sentenceHtml = Array.from(q.text)
      .map((ch) => {
        if (fixMap.has(ch) && !used.has(ch)) {
          used.add(ch);
          const f = fixMap.get(ch);
          if (state.revealed) {
            return `<span class="typo-token revealed">${escapeHtml(ch)}</span><span class="typo-fix-box">${escapeHtml(f.right)}</span>`;
          }
          if (state.typoMarked) {
            return `<span class="typo-token marked">${escapeHtml(ch)}</span>`;
          }
        }
        return escapeHtml(ch);
      })
      .join("");

    const hintHtml = state.hintOpen && q.hint
      ? `<div class="hint-banner"><span>💡</span><span>${escapeHtml(q.hint)}</span></div>`
      : "";

    let ansHtml = "";
    if (state.revealed) {
      const items = q.fixes
        .map(
          (f) => `<div class="typo-compare-item"><span class="typo-pair"><span class="wrong-ch">${escapeHtml(f.wrong)}</span> → <span class="right-ch">${escapeHtml(f.right)}</span></span><span>${escapeHtml(f.note)}</span></div>`
        )
        .join("");
      ansHtml = `
        <div class="answer-panel">
          <div class="answer-panel-title"><span>✅ 錯字訂正與形近字辨析</span><span class="answer-panel-source">${escapeHtml(q.source)}</span></div>
          <div class="typo-compare-grid">${items}</div>
          <div class="answer-panel-body">${escapeHtml(q.explanation)}</div>
        </div>
      `;
    }

    return `
      <div class="typo-toolbar">
        <span class="typo-count-badge">共 ${q.wrongCount} 個錯別字</span>
        <button type="button" class="typo-action-btn ${state.typoMarked ? "active" : ""}" id="btn-mark-typo">
          ${state.typoMarked ? "🙈 隱藏錯字位置" : "🔍 標示錯字位置"}
        </button>
      </div>
      <div class="typo-stage"><div class="typo-sentence">${sentenceHtml}</div></div>
      ${hintHtml}${ansHtml}
    `;
  }

  function buildMcBody(q) {
    const labels = ["①", "②", "③", "④"];
    const maxLen = Math.max(...q.options.map((o) => o.length));
    const passageHtml =
      Array.isArray(q.passage) && q.passage.length
        ? `<div class="mc-passage">${q.passage.map((l) => `<div class="p-line">${escapeHtml(l)}</div>`).join("")}</div>`
        : "";

    const optsHtml = q.options
      .map((opt, idx) => {
        const isElim = !!state.eliminatedOpts[idx];
        const isCorrect = state.revealed && idx === q.answer;
        return `
          <div class="mc-option ${isElim ? "eliminated" : ""} ${isCorrect ? "correct" : ""}">
            <button type="button" class="mc-opt-main" data-pick-opt="${idx}">
              <span class="mc-opt-label">${labels[idx]}</span>
              <span class="mc-opt-text">${escapeHtml(opt)}</span>
            </button>
            <button type="button" class="mc-elim-btn" data-elim-opt="${idx}">${isElim ? "還原" : "✕ 刪去"}</button>
          </div>
        `;
      })
      .join("");

    const hintHtml = state.hintOpen && q.hint
      ? `<div class="hint-banner"><span>💡</span><span>${escapeHtml(q.hint)}</span></div>`
      : "";

    const ansHtml = state.revealed
      ? `
        <div class="answer-panel">
          <div class="answer-panel-title"><span>✅ 正確答案：${labels[q.answer]} ${escapeHtml(q.options[q.answer])}</span><span class="answer-panel-source">${escapeHtml(q.source)}</span></div>
          <div class="answer-panel-body">${escapeHtml(q.explanation)}</div>
        </div>
      `
      : "";

    return `
      ${passageHtml}
      <div class="mc-stem">${formatStem(q.stem)}</div>
      <div class="mc-options ${maxLen <= 14 ? "cols-2" : "cols-1"}">${optsHtml}</div>
      ${hintHtml}${ansHtml}
    `;
  }

  function buildPhraseBody(q) {
    const tpl = q.templateParts
      .map((p) => (p.blank ? `<span class="phrase-blank">${escapeHtml(p.blank)}</span>` : `<span>${escapeHtml(p.text)}</span>`))
      .join("");

    const showBlocks = state.blocksOpen || state.hintOpen;
    const blocksHtml = showBlocks
      ? `<div class="chunks-row">${q.chunks
          .map(
            (c, i) => `<div class="chunk-card ${escapeHtml(c.cls)} ${state.maskedBlocks[i] ? "masked" : ""}" data-block-idx="${i}"><div class="chunk-role">${escapeHtml(c.role)}</div><div class="chunk-word">${escapeHtml(c.word)}</div></div>`
          )
          .join("")}</div>`
      : "";

    let ansHtml = "";
    if (state.revealed) {
      const exs = q.examples
        .map((e) => `<div class="phrase-ex-card"><div>${escapeHtml(e.text)}</div><div class="phrase-ex-note">${escapeHtml(e.note)}</div></div>`)
        .join("");
      ansHtml = `
        <div class="answer-panel">
          <div class="answer-panel-title"><span>✅ 參考範例與檢查重點</span><span class="answer-panel-source">${escapeHtml(q.source)}</span></div>
          <div class="phrase-examples-grid">${exs}</div>
          <div class="answer-panel-body">${escapeHtml(q.explanation)}</div>
        </div>
      `;
    }

    return `
      <div class="phrase-origin-box"><div class="phrase-origin-label">📍 ${escapeHtml(q.originLabel)}</div><div class="phrase-origin-text">${escapeHtml(q.origin)}</div></div>
      <div class="phrase-template-row">${tpl}</div>
      <div class="blocks-toolbar">
        <button type="button" class="blocks-toggle-btn ${showBlocks ? "active" : ""}" id="btn-toggle-blocks">${showBlocks ? "🙈 隱藏詞性積木" : "🧱 顯示詞性積木"}</button>
        ${showBlocks ? `<button type="button" class="nav-btn" id="btn-mask-all-blocks">❓ 全部遮住詞性抽問</button>` : ""}
      </div>
      ${blocksHtml}${ansHtml}
    `;
  }

  function buildSentenceBody(q) {
    const hintHtml = state.hintOpen && q.hint
      ? `<div class="hint-banner"><span>💡</span><span>${escapeHtml(q.hint)}</span></div>`
      : "";

    let ansHtml = "";
    if (state.revealed) {
      const exs = q.examples
        .map((e, i) => `<div class="sentence-ex-item"><strong>範例 ${i + 1}：</strong>${e.html}</div>`)
        .join("");
      const checks = (q.checklist || []).map((c) => `<span class="check-pill">☑ ${escapeHtml(c)}</span>`).join("");
      ansHtml = `
        <div class="answer-panel">
          <div class="answer-panel-title"><span>✅ 高分示範句與自檢清單</span><span class="answer-panel-source">${escapeHtml(q.source)}</span></div>
          <div style="display:flex;flex-direction:column;gap:6px;">${exs}</div>
          <div class="checklist-row">${checks}</div>
          <div class="answer-panel-body">${escapeHtml(q.explanation)}</div>
        </div>
      `;
    }

    return `
      <div class="sentence-pattern-banner"><div class="pattern-formula-big">${escapeHtml(q.patternFormula)}</div><span class="pattern-type-chip">${escapeHtml(q.patternType)}</span></div>
      <div class="scenario-box"><div class="scenario-label">✍️ 造句情境任務</div><div class="scenario-text">${escapeHtml(q.scenario)}</div><div class="scenario-origin">📖 ${escapeHtml(q.originSentence)}</div></div>
      ${hintHtml}${ansHtml}
    `;
  }

  // ================= 七派系即時 HUD =================
  function renderGuildHUD() {
    const q = getCurrentQuestion();
    const round = ensureRound(q.id);
    const isMc = q.type === "mc";
    const labels = ["①", "②", "③", "④"];

    const modeLabel = document.getElementById("hud-mode-label");
    const progLabel = document.getElementById("hud-progress-label");
    const strip = document.getElementById("guild-strip");
    if (!strip) return;

    if (isMc) {
      const lockedCnt = GUILDS.filter((g) => round[g.id].choice !== null).length;
      modeLabel.textContent = state.revealed
        ? "⚡ 已結算｜點卡片可手動調整"
        : "⚡ 平板搶答中｜確認送出後顯示已施法";
      progLabel.textContent = `已施法 ${lockedCnt}/7`;
    } else {
      const doneCnt = GUILDS.filter((g) => round[g.id].verdict === "pass" || round[g.id].verdict === "perfect").length;
      const raisedCnt = GUILDS.filter((g) => round[g.id].raised && round[g.id].verdict === "pending").length;
      modeLabel.textContent = `📜 手寫審核｜點卡片切換：通過 / 完美 / 未通過`;
      progLabel.textContent = raisedCnt > 0 ? `✋ 待看 ${raisedCnt}｜通過 ${doneCnt}/7` : `通過 ${doneCnt}/7`;
    }

    strip.innerHTML = GUILDS.map((g) => {
      const gs = state.guilds[g.id];
      const e = round[g.id];
      let cls = "";
      let tagText = "等待中";
      let tagCls = "";
      let deltaHtml = "";

      if (e.verdict === "pass") {
        cls = "is-pass";
        tagText = isMc && e.choice !== null ? `${labels[e.choice]} ✅` : "✅ 通過";
        tagCls = "pass";
        deltaHtml = `<span class="delta-badge">+${e.awardedPoints}</span>`;
      } else if (e.verdict === "perfect") {
        cls = "is-perfect";
        tagText = "🌟 完美";
        tagCls = "perfect";
        deltaHtml = `<span class="delta-badge">+${e.awardedPoints}</span>`;
      } else if (e.verdict === "wrong") {
        cls = "is-wrong";
        tagText = isMc && e.choice !== null ? `${labels[e.choice]} ✕` : "未通過";
        tagCls = "wrong";
        deltaHtml = `<span class="delta-badge zero">+0</span>`;
      } else if (isMc) {
        if (e.choice !== null) {
          cls = "is-locked";
          tagText = `⚡ 已施法 #${e.answerOrder}`;
          tagCls = "locked";
        } else {
          tagText = gs.online ? "詠唱中…" : "未連線";
        }
      } else if (e.raised) {
        cls = "is-raised";
        tagText = `✋ 舉手 #${e.raiseOrder}`;
        tagCls = "raised";
      } else {
        tagText = gs.online ? "書寫中…" : "點此認證";
      }

      const streakHtml = gs.streak >= 2 ? `<span class="streak-chip">🔥x${gs.streak}</span>` : "";
      const slotPos = getSlotPositionLabel(g.id, e.assignedSlot);
      const slotBadgeHtml = e.assignedSlot
        ? `<span class="slot-pill" title="${escapeHtml(g.groupLabel)} 本題主答：${escapeHtml(e.assignedSlot)}（${escapeHtml(slotPos)}）">主答 ${escapeHtml(e.assignedSlot)}</span>`
        : "";

      return `
        <button type="button" class="guild-tile ${cls}" style="${guildStyleVars(g)}" data-guild-audit="${g.id}" title="點擊認證或調整 ${escapeHtml(g.groupLabel)}">
          ${streakHtml}
          <div class="guild-tile-top">
            ${renderGuildCrest(g.id, 30)}
            <div class="guild-tile-info">
              <div class="guild-tile-name">${escapeHtml(g.groupLabel)}・${escapeHtml(g.shortName)}</div>
              <div class="guild-tile-score-row">
                <span class="guild-tile-score">${gs.score}</span>
                ${slotBadgeHtml}
              </div>
            </div>
          </div>
          <div class="guild-tile-bottom">
            <span class="status-tag ${tagCls}">${escapeHtml(tagText)}</span>
            ${deltaHtml}
          </div>
        </button>
      `;
    }).join("");

    strip.querySelectorAll("[data-guild-audit]").forEach((btn) => {
      btn.addEventListener("click", () => cycleGuildVerdict(btn.getAttribute("data-guild-audit")));
    });
  }

  // ================= 單題舞台渲染 =================
  function renderSlide() {
    const q = getCurrentQuestion();
    const unit = getUnitMeta(q.unit);
    const tMeta = TYPE_META[q.type];
    const unitTotal = getUnitQuestions(q.unit).length;

    document.getElementById("top-unit-pill").textContent = `${unit.label}・${unit.title}`;
    const typePill = document.getElementById("top-type-pill");
    typePill.textContent = tMeta.label;
    typePill.className = `type-pill ${tMeta.cls}`;
    document.getElementById("top-counter").textContent = `Q${state.currentIndex + 1} / ${QUESTIONS.length}`;
    document.getElementById("top-unit-counter").textContent = `本課 ${q.unitIndex} / ${unitTotal}`;
    document.getElementById("top-progress-fill").style.width = `${((state.currentIndex + 1) / QUESTIONS.length) * 100}%`;

    const dblBtn = document.getElementById("btn-double");
    if (dblBtn) dblBtn.classList.toggle("active", state.doublePoints);

    document.getElementById("btn-prev").disabled = state.currentIndex === 0;
    document.getElementById("btn-next").disabled = state.currentIndex === QUESTIONS.length - 1;

    const revBtn = document.getElementById("btn-reveal");
    revBtn.textContent = state.revealed ? "🙈 隱藏答案" : q.type === "mc" ? "✨ 揭曉並結算" : "✨ 揭曉答案";
    revBtn.classList.toggle("revealed", state.revealed);

    const hintBtn = document.getElementById("btn-hint");
    const hintActive = q.type === "phrase" ? state.blocksOpen || state.hintOpen : state.hintOpen;
    hintBtn.classList.toggle("active", hintActive);
    hintBtn.textContent = q.type === "phrase" ? (hintActive ? "🧱 隱藏積木" : "🧱 積木提示") : hintActive ? "💡 隱藏提示" : "💡 提示";

    const tabsEl = document.getElementById("unit-tabs");
    tabsEl.innerHTML = UNITS.map((u) => {
      const idx = QUESTIONS.findIndex((item) => item.unit === u.id);
      return `<button type="button" class="unit-tab-btn ${u.id === q.unit ? "active" : ""}" data-tab-idx="${idx}">${escapeHtml(u.shortLabel)}</button>`;
    }).join("");
    tabsEl.querySelectorAll("[data-tab-idx]").forEach((btn) => {
      btn.addEventListener("click", () => goToSlide(Number(btn.getAttribute("data-tab-idx"))));
    });

    let bodyHtml = "";
    if (q.type === "zhuyin") bodyHtml = buildZhuyinBody(q);
    else if (q.type === "typo") bodyHtml = buildTypoBody(q);
    else if (q.type === "mc") bodyHtml = buildMcBody(q);
    else if (q.type === "phrase") bodyHtml = buildPhraseBody(q);
    else if (q.type === "sentence") bodyHtml = buildSentenceBody(q);

    const subTagHtml = q.subTag ? `<span class="q-subtag">${escapeHtml(q.subTag)}</span>` : "";
    const modeChip = q.type === "mc" ? "⚡ 平板選擇" : "✍️ 紙上手寫・老師認證";
    // 嚴格防洩題：未揭曉前不顯示 shortTitle
    const chipLabel = state.revealed ? `${unit.label}・${q.shortTitle}` : `${unit.label}・${tMeta.label}`;

    const card = document.getElementById("question-card");
    card.innerHTML = `
      <div class="q-header">
        <div class="q-header-left">
          <span class="q-badge-num">Q${state.currentIndex + 1}</span>
          ${subTagHtml}
          <span class="q-mode-chip">${modeChip}</span>
          <span class="q-instruction">${escapeHtml(q.instruction)}</span>
        </div>
        <span class="q-source-chip">${escapeHtml(chipLabel)}</span>
      </div>
      <div class="q-body">${bodyHtml}</div>
    `;

    bindCardEvents(q);
    renderGuildHUD();
    if (state.drawerOpen) renderDrawer();
  }

  function bindCardEvents(q) {
    const card = document.getElementById("question-card");
    if (q.type === "zhuyin") {
      card.querySelectorAll("[data-slot-idx]").forEach((el) => {
        el.addEventListener("click", () => {
          const i = Number(el.getAttribute("data-slot-idx"));
          state.slotRevealed[i] = !state.slotRevealed[i];
          renderSlide();
        });
      });
    } else if (q.type === "typo") {
      const mBtn = document.getElementById("btn-mark-typo");
      if (mBtn) {
        mBtn.addEventListener("click", () => {
          state.typoMarked = !state.typoMarked;
          renderSlide();
        });
      }
    } else if (q.type === "mc") {
      card.querySelectorAll("[data-elim-opt]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(btn.getAttribute("data-elim-opt"));
          state.eliminatedOpts[idx] = !state.eliminatedOpts[idx];
          renderSlide();
        });
      });
      card.querySelectorAll("[data-pick-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!state.revealed) toggleReveal();
        });
      });
    } else if (q.type === "phrase") {
      const tBtn = document.getElementById("btn-toggle-blocks");
      if (tBtn) {
        tBtn.addEventListener("click", () => {
          const next = !(state.blocksOpen || state.hintOpen);
          state.blocksOpen = next;
          state.hintOpen = next;
          renderSlide();
        });
      }
      const mAll = document.getElementById("btn-mask-all-blocks");
      if (mAll) {
        mAll.addEventListener("click", () => {
          const allMasked = q.chunks.every((_, i) => state.maskedBlocks[i]);
          q.chunks.forEach((_, i) => (state.maskedBlocks[i] = !allMasked));
          renderSlide();
        });
      }
      card.querySelectorAll("[data-block-idx]").forEach((el) => {
        el.addEventListener("click", () => {
          const i = Number(el.getAttribute("data-block-idx"));
          state.maskedBlocks[i] = !state.maskedBlocks[i];
          renderSlide();
        });
      });
    }
  }

  // ================= 排行榜與頒獎台 =================
  function renderRankModal() {
    const panel = document.getElementById("rank-panel");
    if (!panel) return;
    const ranked = getSortedRankings();
    const maxScore = Math.max(100, ...ranked.map((r) => r.score));

    let bodyHtml = "";
    if (state.rankTab === "bars") {
      bodyHtml = `
        <div class="rank-bars">
          ${ranked
            .map((r, i) => {
              const pct = Math.max(8, Math.round((r.score / maxScore) * 100));
              const medal = i === 0 ? "👑" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
              return `
                <div class="rank-col" style="${guildStyleVars(r)}">
                  <div class="rank-score-top">${r.score}</div>
                  <div class="rank-bar-track">
                    <div class="rank-bar-fill" style="height:${pct}%;">
                      <span class="rank-bar-rank">${medal}</span>
                    </div>
                  </div>
                  ${renderGuildCrest(r.id, 38)}
                  <div class="rank-col-meta">
                    <div>${escapeHtml(r.groupLabel)}・${escapeHtml(r.shortName)}</div>
                    <div class="rank-col-sub">通過 ${r.passedCount} 題${r.streak >= 2 ? `・🔥x${r.streak}` : ""}</div>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else {
      const [p1, p2, p3, ...rest] = ranked;
      const podiumItems = [
        { data: p2, place: 2, medal: "🥈 亞軍" },
        { data: p1, place: 1, medal: "👑 學院總冠軍" },
        { data: p3, place: 3, medal: "🥉 季軍" },
      ];
      bodyHtml = `
        <div class="podium-stage">
          ${podiumItems
            .map(
              (item) => `
              <div class="podium-slot place-${item.place}" style="${guildStyleVars(item.data)}">
                ${renderGuildCrest(item.data.id, item.place === 1 ? 82 : 64)}
                <div class="podium-block">
                  <div class="podium-medal">${item.medal}</div>
                  <div class="podium-guild-name">${escapeHtml(item.data.groupLabel)}・${escapeHtml(item.data.name)}</div>
                  <div class="podium-score">${item.data.score} 魔力</div>
                  <div style="font-size:12px;color:#f5ebd0;">過關 ${item.data.passedCount} 題</div>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
        <div class="honors-grid">
          ${rest
            .map(
              (r, idx) => `
              <div class="honor-card" style="${guildStyleVars(r)}">
                ${renderGuildCrest(r.id, 38)}
                <div>
                  <div style="font-size:12px;font-weight:900;color:var(--g-light);">第 ${idx + 4} 名・${escapeHtml(r.groupLabel)}</div>
                  <div style="font-size:14px;font-weight:900;">${escapeHtml(r.shortName)}</div>
                  <div style="font-size:13px;font-weight:800;color:var(--gold-bright);">${r.score} 魔力</div>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      `;
    }

    panel.innerHTML = `
      <div class="rank-head">
        <div>
          <div class="rank-title">${state.rankTab === "bars" ? "🏆 學院盃即時魔力排行榜" : "👑 潮和魔法學院榮耀頒獎典禮"}</div>
          <div style="font-size:13px;color:var(--text-light-muted);">依七大派系累計魔力值即時排序（含連勝與快答獎金）</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="cta-ghost ${state.rankTab === "bars" ? "active" : ""}" id="btn-tab-bars">📊 魔力柱狀排行</button>
          <button type="button" class="cta-ghost ${state.rankTab === "podium" ? "active" : ""}" id="btn-tab-podium">👑 進入頒獎台</button>
          <button type="button" class="cta-ghost" id="btn-close-rank">✕ 關閉</button>
        </div>
      </div>
      ${bodyHtml}
    `;

    document.getElementById("btn-tab-bars").addEventListener("click", () => {
      state.rankTab = "bars";
      renderRankModal();
    });
    document.getElementById("btn-tab-podium").addEventListener("click", () => {
      state.rankTab = "podium";
      SFX.play("leaderboard");
      renderRankModal();
    });
    document.getElementById("btn-close-rank").addEventListener("click", closeRankModal);
  }

  function openRankModal(tab = "bars") {
    state.rankTab = tab;
    state.rankOpen = true;
    SFX.play("leaderboard");
    renderRankModal();
    document.getElementById("rank-overlay").hidden = false;
  }

  function closeRankModal() {
    state.rankOpen = false;
    document.getElementById("rank-overlay").hidden = true;
  }

  function renderSeatGuideModal() {
    const panel = document.getElementById("seat-guide-panel");
    if (!panel) return;
    panel.innerHTML = `
      <div class="rank-head">
        <div>
          <div class="rank-title">🪑 班級七組座位代號說明</div>
          <div style="font-size:14px;color:var(--text-light-muted);">每換一題系統會為各組隨機指定一位主答（A / B / C / D），請先討論再由主答執筆或按送出！</div>
        </div>
        <button type="button" class="cta-ghost" id="btn-close-seat-guide">✕ 關閉</button>
      </div>
      <div class="seat-guide-grid">
        <div class="seat-guide-card">
          <div class="seat-guide-title">第 1～6 組（四宮格 2×2）</div>
          <div class="seat-guide-desc">左上 A・右上 B・左下 C・右下 D</div>
          <div class="seat-guide-demo">${renderSeatMiniMap("g1", "A", false)}</div>
          <div class="seat-guide-groups">
            ${GUILDS.filter((g) => g.layout === "grid2x2")
              .map((g) => `<span class="seat-group-tag" style="${guildStyleVars(g)}">${escapeHtml(g.groupLabel)}・${escapeHtml(g.shortName)}</span>`)
              .join("")}
          </div>
        </div>
        <div class="seat-guide-card">
          <div class="seat-guide-title">第 7 組（橫排 1×4）</div>
          <div class="seat-guide-desc">由左至右依序為 A・B・C・D</div>
          <div class="seat-guide-demo">${renderSeatMiniMap("g7", "A", false)}</div>
          <div class="seat-guide-groups">
            ${GUILDS.filter((g) => g.layout === "row1x4")
              .map((g) => `<span class="seat-group-tag" style="${guildStyleVars(g)}">${escapeHtml(g.groupLabel)}・${escapeHtml(g.shortName)}</span>`)
              .join("")}
          </div>
        </div>
      </div>
    `;
    document.getElementById("btn-close-seat-guide").addEventListener("click", closeSeatGuideModal);
  }

  function openSeatGuideModal() {
    state.seatGuideOpen = true;
    renderSeatGuideModal();
    document.getElementById("seat-guide-overlay").hidden = false;
  }

  function closeSeatGuideModal() {
    state.seatGuideOpen = false;
    document.getElementById("seat-guide-overlay").hidden = true;
  }

  // ================= 切換頁面與動作 =================
  function resetQuestionUI() {
    state.revealed = false;
    state.slotRevealed = {};
    state.typoMarked = false;
    state.hintOpen = false;
    state.blocksOpen = false;
    state.maskedBlocks = {};
    state.eliminatedOpts = {};
  }

  function goToSlide(idx) {
    state.currentIndex = Math.max(0, Math.min(QUESTIONS.length - 1, idx));
    state.view = "slide";
    resetQuestionUI();
    resetTimer();
    document.body.classList.remove("view-lobby");
    document.body.classList.add("view-slide");
    const card = document.getElementById("question-card");
    if (card) card.scrollTop = 0;
    renderSlide();
    closeDrawer();
    broadcastState();
    if (state.simEnabled) triggerSimulatorForCurrentQuestion();
  }

  function goLobby() {
    stopTimer();
    stopSimulatorTimers();
    state.view = "lobby";
    document.body.classList.remove("view-slide");
    document.body.classList.add("view-lobby");
    renderLobbyGuilds();
    renderLobbyUnits();
    closeDrawer();
    broadcastState();
  }

  function toggleReveal() {
    if (state.view !== "slide") return;
    const q = getCurrentQuestion();
    state.revealed = !state.revealed;
    if (state.revealed) {
      state.doneIds[q.id] = true;
      stopTimer();
      updateTimerUI();
      if (q.type === "mc") {
        settleMcRound(q);
      }
      SFX.play("revealCorrect");
      saveState();
      renderLobbyGuilds();
    }
    renderSlide();
    broadcastState();
  }

  function toggleHint() {
    if (state.view !== "slide") return;
    const q = getCurrentQuestion();
    if (q.type === "phrase") {
      const next = !(state.blocksOpen || state.hintOpen);
      state.blocksOpen = next;
      state.hintOpen = next;
      renderSlide();
      return;
    }
    state.hintOpen = !state.hintOpen;
    renderSlide();
  }

  function toggleDoublePoints() {
    state.doublePoints = !state.doublePoints;
    const btn = document.getElementById("btn-double");
    if (btn) btn.classList.toggle("active", state.doublePoints);
    if (state.doublePoints) {
      SFX.play("doubleBoost");
      showToast("🔥 本題開啟雙倍魔力 ×2！");
    } else {
      showToast("已恢復一般倍率 ×1");
    }
    broadcastState();
  }

  function resetAllScores() {
    state.doneIds = {};
    state.rounds = {};
    state.slotBags = {};
    state.lastDrawnSlot = {};
    state.guilds = makeInitialGuildStats();
    state.doublePoints = false;
    saveState();
    if (state.view === "lobby") {
      renderLobbyGuilds();
      renderLobbyUnits();
    } else {
      renderSlide();
    }
    if (state.drawerOpen) renderDrawer();
    if (state.rankOpen) renderRankModal();
    broadcastState();
    showToast("已重置全部戰績與題目進度");
  }

  // ================= 目錄抽屜 =================
  function renderDrawer() {
    const doneTotal = QUESTIONS.filter((q) => state.doneIds[q.id]).length;
    document.getElementById("drawer-stats").textContent = `已對答 ${doneTotal} / ${QUESTIONS.length} 題`;
    const body = document.getElementById("drawer-body");
    body.innerHTML = UNITS.map((u) => {
      const qs = getUnitQuestions(u.id);
      const uDone = qs.filter((q) => state.doneIds[q.id]).length;
      const items = qs
        .map((q) => {
          const gIdx = QUESTIONS.findIndex((item) => item.id === q.id);
          const cur = state.view === "slide" && gIdx === state.currentIndex;
          const tMeta = TYPE_META[q.type];
          return `
            <button type="button" class="drawer-q-item ${cur ? "current" : ""}" data-drawer-idx="${gIdx}">
              <span class="drawer-dot ${tMeta.cls}"></span>
              <span class="drawer-q-num">Q${gIdx + 1}</span>
              <span class="drawer-q-text">${escapeHtml(tMeta.label)}｜${escapeHtml(q.shortTitle)}</span>
              <span class="drawer-q-check">${state.doneIds[q.id] ? "✓" : ""}</span>
            </button>
          `;
        })
        .join("");
      return `<div class="drawer-unit"><div class="drawer-unit-title"><span>${escapeHtml(u.label)}・${escapeHtml(u.title)}</span><span>${uDone}/${qs.length}</span></div><div class="drawer-q-list">${items}</div></div>`;
    }).join("");

    body.querySelectorAll("[data-drawer-idx]").forEach((btn) => {
      btn.addEventListener("click", () => goToSlide(Number(btn.getAttribute("data-drawer-idx"))));
    });
  }

  function openDrawer() {
    state.drawerOpen = true;
    renderDrawer();
    document.getElementById("drawer-backdrop").hidden = false;
    const d = document.getElementById("drawer");
    d.classList.add("open");
    d.setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    state.drawerOpen = false;
    document.getElementById("drawer-backdrop").hidden = true;
    const d = document.getElementById("drawer");
    d.classList.remove("open");
    d.setAttribute("aria-hidden", "true");
  }

  function applyFontScale() {
    document.documentElement.style.setProperty("--font-scale", String(state.fontScale));
    const el = document.getElementById("btn-font-reset");
    if (el) el.textContent = `${Math.round(state.fontScale * 100)}%`;
  }

  function applySoundUI() {
    SFX.enabled = state.soundEnabled;
    const btn = document.getElementById("btn-sound");
    if (btn) btn.textContent = state.soundEnabled ? "🔊" : "🔇";
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ================= 事件綁定 =================
  function bindEvents() {
    document.getElementById("btn-start-all").addEventListener("click", () => goToSlide(0));
    document.getElementById("btn-open-rank").addEventListener("click", () => openRankModal("bars"));
    document.getElementById("btn-open-seat-guide").addEventListener("click", openSeatGuideModal);
    document.getElementById("btn-hud-seat-guide").addEventListener("click", openSeatGuideModal);
    document.getElementById("btn-reroll-slots").addEventListener("click", rerollAssignedSlots);
    document.getElementById("seat-guide-overlay").addEventListener("click", (e) => {
      if (e.target.id === "seat-guide-overlay") closeSeatGuideModal();
    });
    document.getElementById("btn-open-sim-tablet").addEventListener("click", () => {
      window.open(`play.html?room=${encodeURIComponent(state.roomCode)}`, "_blank", "noopener");
    });
    document.getElementById("btn-toggle-sim").addEventListener("click", toggleSimulator);
    document.getElementById("btn-hud-sim").addEventListener("click", toggleSimulator);
    document.getElementById("btn-lobby-reset").addEventListener("click", resetAllScores);

    document.getElementById("btn-apply-room").addEventListener("click", () => {
      const val = document.getElementById("room-input").value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 10) || "402M";
      initSync(val);
      saveState();
      showToast(`已切換至魔法房號 ${val}`);
    });

    document.getElementById("btn-copy-link").addEventListener("click", () => {
      const url = getPlayUrl();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(
          () => showToast("已複製平板加入連結！"),
          () => showToast(`平板連結：play.html?room=${state.roomCode}`)
        );
      } else {
        showToast(`平板連結：play.html?room=${state.roomCode}`);
      }
    });

    document.getElementById("btn-home").addEventListener("click", goLobby);
    document.getElementById("btn-prev").addEventListener("click", () => goToSlide(state.currentIndex - 1));
    document.getElementById("btn-next").addEventListener("click", () => goToSlide(state.currentIndex + 1));
    document.getElementById("btn-reveal").addEventListener("click", toggleReveal);
    document.getElementById("btn-hint").addEventListener("click", toggleHint);
    document.getElementById("btn-approve-all").addEventListener("click", approveAllGuilds);
    document.getElementById("btn-rank-top").addEventListener("click", () => openRankModal("bars"));
    document.getElementById("btn-rank-bottom").addEventListener("click", () => openRankModal("bars"));
    document.getElementById("rank-overlay").addEventListener("click", (e) => {
      if (e.target.id === "rank-overlay") closeRankModal();
    });

    document.getElementById("btn-timer").addEventListener("click", toggleTimer);
    document.getElementById("btn-timer-cycle").addEventListener("click", cycleTimerDuration);
    document.getElementById("btn-double").addEventListener("click", toggleDoublePoints);

    document.getElementById("btn-font-dec").addEventListener("click", () => {
      state.fontScale = Math.max(0.8, +(state.fontScale - 0.1).toFixed(2));
      applyFontScale();
      saveState();
    });
    document.getElementById("btn-font-reset").addEventListener("click", () => {
      state.fontScale = 1;
      applyFontScale();
      saveState();
    });
    document.getElementById("btn-font-inc").addEventListener("click", () => {
      state.fontScale = Math.min(1.5, +(state.fontScale + 0.1).toFixed(2));
      applyFontScale();
      saveState();
    });

    document.getElementById("btn-sound").addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      applySoundUI();
      saveState();
    });
    document.getElementById("btn-fullscreen").addEventListener("click", toggleFullscreen);

    document.getElementById("btn-drawer").addEventListener("click", openDrawer);
    document.getElementById("btn-drawer-close").addEventListener("click", closeDrawer);
    document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);
    document.getElementById("btn-drawer-reset").addEventListener("click", resetAllScores);

    document.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea") return;
      const isBtn = tag === "button";

      if (e.key === "Escape") {
        if (state.seatGuideOpen) closeSeatGuideModal();
        else if (state.rankOpen) closeRankModal();
        else if (state.drawerOpen) closeDrawer();
        else if (state.view === "slide") goLobby();
        return;
      }
      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        state.drawerOpen ? closeDrawer() : openDrawer();
        return;
      }
      if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        state.rankOpen ? closeRankModal() : openRankModal("bars");
        return;
      }
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (state.view !== "slide" || state.rankOpen) return;

      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        if (state.currentIndex < QUESTIONS.length - 1) goToSlide(state.currentIndex + 1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        if (state.currentIndex > 0) goToSlide(state.currentIndex - 1);
      } else if ((e.key === " " || e.key === "Enter") && !isBtn && !state.drawerOpen) {
        e.preventDefault();
        toggleReveal();
      } else if (e.key === "h" || e.key === "H") {
        e.preventDefault();
        toggleHint();
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        toggleTimer();
      } else if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        toggleDoublePoints();
      }
    });
  }

  // ================= 啟動 =================
  loadState();
  applyFontScale();
  applySoundUI();
  updateTimerUI();
  updateSimButtons();
  bindEvents();
  renderLobbyGuilds();
  renderLobbyUnits();
  initSync(state.roomCode);
})();
