/* 潮和魔法學院｜小組平板作答端控制器（play.html）
 * - 7 大派系一鍵報到（記憶於 localStorage，重整自動重連）
 * - 選擇題：即時顯示 ① ② ③ ④ 魔法符文大按鈕，鎖定防改，揭曉顯示得分與解析結果
 * - 手寫題：超大「✋ 寫好了！召喚老師確認」按鈕，即時接收老師認證通過／完美得分！
 */

(function () {
  const GUILD_LIB = window.MAGIC_GUILDS;
  const SFX = window.MagicSFX;
  const EVENTS = window.ARENA_EVENTS;

  if (!GUILD_LIB || !window.ArenaSync) {
    throw new Error("缺少必要模組（guilds.js / sync.js）");
  }

  const { GUILDS, getGuildById, renderGuildCrest, getSlotPositionLabel, renderSeatMiniMap } = GUILD_LIB;
  const STORAGE_KEY = "chaohe_magic_arena_tablet_v1";

  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get("room") || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 10);

  const state = {
    roomCode: urlRoom || "402M",
    guildId: null,
    hostState: null, // 最新收到的 STATE_SYNC payload
    draftChoice: null, // { questionId, choiceIndex } — 預選尚未送出
    localChoice: null, // { questionId, choiceIndex } — 已確認送出鎖定
    localRaised: null, // { questionId, raised }
    lastCheerAt: 0,
    lastVerdictSig: "",
  };

  let sync = null;

  function loadTabletPref() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (!urlRoom && p.roomCode) state.roomCode = p.roomCode;
      if (p.guildId && GUILDS.some((g) => g.id === p.guildId)) {
        state.guildId = p.guildId;
      }
    } catch (_) {}
  }

  function saveTabletPref() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ roomCode: state.roomCode, guildId: state.guildId })
      );
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatStem(raw) {
    return escapeHtml(raw || "").replace(/〔([^〕]+)〕/g, (_, inner) => {
      const isNeg = /不同|錯誤|不是|最不|不合理|不屬於/.test(inner);
      return `<span class="${isNeg ? "neg-hl" : "em-hl"}">${inner}</span>`;
    });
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
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function updateHeader() {
    const header = document.getElementById("tablet-header");
    const crestSlot = document.getElementById("tablet-crest-slot");
    const titleEl = document.getElementById("tablet-brand-title");
    const subEl = document.getElementById("tablet-brand-sub");
    const switchBtn = document.getElementById("btn-switch-guild");

    if (state.guildId) {
      const g = getGuildById(state.guildId);
      header.setAttribute("style", guildStyleVars(g));
      crestSlot.innerHTML = renderGuildCrest(g.id, 40);
      titleEl.textContent = `${g.groupLabel}・${g.name}`;
      subEl.textContent = `房號 ${state.roomCode}｜${g.motto}`;
      switchBtn.style.display = "inline-flex";
    } else {
      header.removeAttribute("style");
      crestSlot.innerHTML = `<span style="font-size:28px;">🏰</span>`;
      titleEl.textContent = "潮和魔法學院・平板作答";
      subEl.textContent = `房號 ${state.roomCode}｜請點選你們的派系`;
      switchBtn.style.display = "none";
    }
  }

  function updateConnUI(mode) {
    const el = document.getElementById("tablet-conn-dot");
    if (!el) return;
    el.textContent = mode === "cloud" ? "☁ 雲端連線" : "● 本機通道";
    el.classList.toggle("cloud", mode === "cloud");
    el.classList.toggle("local", mode !== "cloud");
  }

  function initSync(roomCode) {
    if (sync) sync.destroy();
    state.roomCode = roomCode;
    sync = new window.ArenaSync({
      roomCode,
      role: "student",
      onMessage: handleIncoming,
      onStatusChange: ({ mode }) => updateConnUI(mode),
    });
    updateHeader();
    sync.send(EVENTS.REQUEST_SYNC, {});
    if (state.guildId) {
      sync.send(EVENTS.GUILD_JOIN, { guildId: state.guildId });
    }
  }

  function handleIncoming(packet) {
    if (!packet || packet.type !== EVENTS.STATE_SYNC) return;
    const prevQId = state.hostState && state.hostState.question ? state.hostState.question.id : null;
    state.hostState = packet.payload;
    const curQId = state.hostState && state.hostState.question ? state.hostState.question.id : null;

    if (prevQId !== curQId) {
      state.draftChoice = null;
      state.localChoice = null;
      state.localRaised = null;
      state.lastVerdictSig = "";
    }

    // 收到老師認證通過時播放音效
    if (state.guildId && state.hostState.round && state.hostState.round[state.guildId]) {
      const r = state.hostState.round[state.guildId];
      const sig = `${curQId}:${r.verdict}:${r.awardedPoints}`;
      if (sig !== state.lastVerdictSig) {
        if (r.verdict === "pass" || r.verdict === "perfect") {
          SFX.play("approve");
        }
        state.lastVerdictSig = sig;
      }
    }

    render();
  }

  function joinGuild(guildId) {
    state.guildId = guildId;
    saveTabletPref();
    updateHeader();
    SFX.play("lock");
    if (sync) {
      sync.send(EVENTS.GUILD_JOIN, { guildId });
      sync.send(EVENTS.REQUEST_SYNC, { guildId });
    }
    const g = getGuildById(guildId);
    showToast(`歡迎加入 ${g.groupLabel}・${g.name}！`);
    render();
  }

  function selectDraftChoice(questionId, choiceIndex) {
    if (!state.guildId) return;
    if (state.localChoice && state.localChoice.questionId === questionId) return;
    state.draftChoice = { questionId, choiceIndex };
    SFX.play("tick");
    render();
  }

  function submitMcChoice(questionId, choiceIndex) {
    if (!state.guildId || !sync) return;
    state.draftChoice = null;
    state.localChoice = { questionId, choiceIndex };
    SFX.play("lock");
    sync.send(EVENTS.GUILD_ANSWER, {
      guildId: state.guildId,
      questionId,
      choiceIndex,
      submittedAt: Date.now(),
    });
    showToast("⚡ 已確認送出答案！");
    render();
  }

  function toggleHandRaise(questionId, nextRaised) {
    if (!state.guildId || !sync) return;
    state.localRaised = { questionId, raised: nextRaised };
    if (nextRaised) SFX.play("raiseHand");
    sync.send(EVENTS.GUILD_HAND_RAISE, {
      guildId: state.guildId,
      questionId,
      raised: nextRaised,
      raisedAt: Date.now(),
    });
    render();
  }

  function sendCheer(emoji) {
    const now = Date.now();
    if (now - state.lastCheerAt < 650) return;
    state.lastCheerAt = now;
    if (sync && state.guildId) {
      sync.send(EVENTS.GUILD_CHEER, { guildId: state.guildId, emoji });
    }
    showToast(`已送出魔法應援 ${emoji}`);
  }

  function renderCheerBar() {
    return `
      <div class="cheer-bar">
        <span style="font-size:12.5px;font-weight:800;color:var(--text-light-muted);">應援：</span>
        ${["🔥", "⚡", "✨", "🛡️"]
          .map((em) => `<button type="button" class="cheer-btn" data-cheer="${em}">${em}</button>`)
          .join("")}
      </div>
    `;
  }

  function bindCheerButtons(container) {
    container.querySelectorAll("[data-cheer]").forEach((btn) => {
      btn.addEventListener("click", () => sendCheer(btn.getAttribute("data-cheer")));
    });
  }

  function renderJoinScreen(main) {
    main.innerHTML = `
      <div class="join-hero">
        <h1 class="join-title">選擇你們的魔法學院派系</h1>
        <p class="join-sub">請確認大螢幕上的組別號碼，點一下即可加入競賽！</p>
      </div>
      <div class="room-join-bar">
        <span class="room-label">魔法房號：</span>
        <input type="text" class="room-input" id="join-room-input" value="${escapeHtml(state.roomCode)}" maxlength="10" />
        <button type="button" class="qr-mini-btn" id="btn-join-room-apply">切換房號</button>
      </div>
      <div class="join-guild-grid">
        ${GUILDS.map(
          (g) => `
          <button type="button" class="join-guild-card" style="${guildStyleVars(g)}" data-pick-guild="${g.id}">
            ${renderGuildCrest(g.id, 72)}
            <span class="join-guild-group">${escapeHtml(g.groupLabel)}・${escapeHtml(g.element)}</span>
            <div class="join-guild-name">${escapeHtml(g.name)}</div>
            <div class="join-guild-motto">${escapeHtml(g.motto)}</div>
          </button>
        `
        ).join("")}
      </div>
    `;

    document.getElementById("btn-join-room-apply").addEventListener("click", () => {
      const nextRoom =
        document
          .getElementById("join-room-input")
          .value.trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, "")
          .slice(0, 10) || "402M";
      saveTabletPref();
      initSync(nextRoom);
      showToast(`已切換至房號 ${nextRoom}`);
    });

    main.querySelectorAll("[data-pick-guild]").forEach((btn) => {
      btn.addEventListener("click", () => joinGuild(btn.getAttribute("data-pick-guild")));
    });
  }

  function render() {
    const main = document.getElementById("tablet-main");
    if (!main) return;

    if (!state.guildId) {
      renderJoinScreen(main);
      return;
    }

    const g = getGuildById(state.guildId);
    const hs = state.hostState;
    const gs = (hs && hs.guilds && hs.guilds[g.id]) || { score: 0, streak: 0, passedCount: 0 };
    const rank = hs && hs.ranks && hs.ranks[g.id] ? `第 ${hs.ranks[g.id]} 名` : "—";

    const scoreBar = `
      <div class="tablet-score-bar" style="${guildStyleVars(g)}">
        <div style="display:flex;align-items:center;gap:10px;">
          ${renderGuildCrest(g.id, 44)}
          <div>
            <div style="font-size:13px;font-weight:800;color:var(--g-light);">${escapeHtml(rank)}｜過關 ${gs.passedCount} 題${gs.streak >= 2 ? `｜🔥 連勝 x${gs.streak}` : ""}</div>
            <div class="tablet-score-num">${gs.score} 魔力</div>
          </div>
        </div>
        ${hs && hs.doublePoints ? `<span class="hero-badge gold" style="font-size:14px;">🔥 本題雙倍 ×2</span>` : ""}
      </div>
    `;

    // 等待大螢幕開戰或在大廳
    if (!hs || hs.view === "lobby" || !hs.question) {
      main.innerHTML = `
        ${scoreBar}
        <div class="tablet-stage-card" style="${guildStyleVars(g)};text-align:center;padding:34px 20px;">
          <div style="font-size:48px;">✨</div>
          <div style="font-size:26px;font-weight:900;color:#1d4b75;">${escapeHtml(g.groupLabel)} 已成功報到！</div>
          <div style="font-size:17px;color:var(--scroll-muted);font-weight:700;">
            ${hs ? "等待老師在大螢幕開啟題目…" : "正在等待大螢幕訊號（確認房號是否相同）"}
          </div>
        </div>
        ${renderCheerBar()}
      `;
      bindCheerButtons(main);
      return;
    }

    const q = hs.question;
    const roundEntry = (hs.round && hs.round[g.id]) || {
      choice: null,
      hasAnswered: false,
      raised: false,
      verdict: "pending",
      awardedPoints: 0,
      assignedSlot: null,
    };

    const assignedSlot = roundEntry.assignedSlot || "";
    const slotPosLabel = assignedSlot ? getSlotPositionLabel(g.id, assignedSlot) : "";
    const turnBannerHtml = assignedSlot
      ? `
        <div class="tablet-turn-banner" style="${guildStyleVars(g)}">
          <div class="turn-text">
            <div class="turn-eyebrow">🧙 本題指定主答</div>
            <div class="turn-main">請位置 <span class="turn-slot-badge">${escapeHtml(assignedSlot)}</span>（${escapeHtml(slotPosLabel)}）${q.isMc ? "討論後點擊送出！" : "執筆書寫作答！"}</div>
          </div>
          ${renderSeatMiniMap(g.id, assignedSlot, true)}
        </div>
      `
      : "";

    let verdictBanner = "";
    if (roundEntry.verdict === "pass") {
      verdictBanner = q.isMc
        ? `<div class="result-banner pass">🎉 答對了！獲得 +${roundEntry.awardedPoints} 魔力！</div>`
        : `<div class="result-banner pass">🏆 老師認證通過！獲得 +${roundEntry.awardedPoints} 魔力！</div>`;
    } else if (roundEntry.verdict === "perfect") {
      verdictBanner = `<div class="result-banner perfect">🌟 完美施法！獲得 +${roundEntry.awardedPoints} 魔力！</div>`;
    } else if (roundEntry.verdict === "wrong") {
      verdictBanner = `<div class="result-banner wrong">💫 這題差一點點，看大螢幕解析再加油！</div>`;
    }

    let bodyContent = "";
    if (q.isMc) {
      const labels = ["①", "②", "③", "④"];
      const myChoice =
        state.localChoice && state.localChoice.questionId === q.id
          ? state.localChoice.choiceIndex
          : roundEntry.choice !== null && roundEntry.choice >= 0
          ? roundEntry.choice
          : null;
      const isLocked = myChoice !== null || roundEntry.hasAnswered;
      const draftIdx =
        !isLocked && !hs.revealed && state.draftChoice && state.draftChoice.questionId === q.id
          ? state.draftChoice.choiceIndex
          : null;

      const passageHtml =
        Array.isArray(q.passage) && q.passage.length
          ? `<div class="mc-passage" style="font-size:15.5px;">${q.passage.map((l) => `<div class="p-line">${escapeHtml(l)}</div>`).join("")}</div>`
          : "";

      bodyContent = `
        ${passageHtml}
        <div class="tablet-q-stem">${formatStem(q.stem)}</div>
        <div class="tablet-mc-grid">
          ${q.options
            .map((opt, idx) => {
              let cls = "";
              if (hs.revealed && typeof q.answer === "number") {
                if (idx === q.answer) cls = "result-correct";
                else if (idx === myChoice && idx !== q.answer) cls = "result-wrong";
              } else if (isLocked && idx === myChoice) {
                cls = "chosen";
              } else if (idx === draftIdx) {
                cls = "draft-selected";
              }
              return `
                <button type="button" class="tablet-mc-btn ${cls}" style="${guildStyleVars(g)}" data-mc-pick="${idx}" ${isLocked || hs.revealed ? "disabled" : ""}>
                  <span class="tablet-rune">${labels[idx]}</span>
                  <span>${escapeHtml(opt)}</span>
                </button>
              `;
            })
            .join("")}
        </div>
        ${
          !hs.revealed && !isLocked
            ? `<button type="button" class="mc-confirm-btn ${draftIdx !== null ? "ready" : ""}" id="btn-confirm-mc" ${draftIdx === null ? "disabled" : ""}>
                ${draftIdx !== null ? `✨ 確認送出【${labels[draftIdx]}】` : "請先點選 ①～④ 選項（可修改，確認後才送出）"}
              </button>`
            : !hs.revealed && isLocked
            ? `<div class="locked-notice">⚡ 已確認送出答案，抬頭看大螢幕等待揭曉！</div>`
            : ""
        }
      `;
    } else {
      const isRaised =
        (state.localRaised && state.localRaised.questionId === q.id
          ? state.localRaised.raised
          : roundEntry.raised) && roundEntry.verdict === "pending";
      const isVerified = roundEntry.verdict === "pass" || roundEntry.verdict === "perfect";
      const writeHint = assignedSlot
        ? `請【${assignedSlot}】（${slotPosLabel}）同學執筆，組員一起檢查後再舉手！`
        : "";

      bodyContent = `
        <div style="text-align:center;">
          <div style="font-size:20px;font-weight:900;color:#1d4b75;margin-bottom:6px;">📜 紙上／白板手寫挑戰</div>
          <div style="font-size:16px;font-weight:700;color:var(--scroll-muted);line-height:1.5;">${escapeHtml(q.promptHint || q.instruction)}${writeHint ? `<br><span style="color:#855200;font-weight:900;">${escapeHtml(writeHint)}</span>` : ""}</div>
        </div>
        ${
          isVerified
            ? ""
            : `<button type="button" class="hand-raise-btn ${isRaised ? "raised" : ""}" id="btn-hand-raise">
                ${isRaised ? "⏳ 已舉手！請等老師來確認（點此取消）" : "✋ 寫好了！召喚老師確認"}
              </button>`
        }
      `;
    }

    main.innerHTML = `
      ${scoreBar}
      <div class="tablet-stage-card" style="${guildStyleVars(g)}">
        <div class="tablet-q-meta">
          <span class="q-badge-num">Q${q.globalIndex} / ${q.total}</span>
          <span class="q-mode-chip">${escapeHtml(q.unitLabel)}・${escapeHtml(q.typeLabel)}${q.subTag ? `・${escapeHtml(q.subTag)}` : ""}</span>
          <span style="font-size:14px;font-weight:900;color:#855200;">⏳ ${hs.timerLeft ?? 30}s</span>
        </div>
        ${turnBannerHtml}
        ${verdictBanner}
        ${bodyContent}
      </div>
      ${renderCheerBar()}
    `;

    main.querySelectorAll("[data-mc-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectDraftChoice(q.id, Number(btn.getAttribute("data-mc-pick")));
      });
    });

    const confirmBtn = document.getElementById("btn-confirm-mc");
    if (confirmBtn) {
      confirmBtn.addEventListener("click", () => {
        if (state.draftChoice && state.draftChoice.questionId === q.id) {
          submitMcChoice(q.id, state.draftChoice.choiceIndex);
        }
      });
    }

    const handBtn = document.getElementById("btn-hand-raise");
    if (handBtn) {
      handBtn.addEventListener("click", () => {
        const curRaised =
          state.localRaised && state.localRaised.questionId === q.id
            ? state.localRaised.raised
            : roundEntry.raised;
        toggleHandRaise(q.id, !curRaised);
      });
    }

    bindCheerButtons(main);
  }

  document.getElementById("btn-switch-guild").addEventListener("click", () => {
    state.guildId = null;
    state.draftChoice = null;
    state.localChoice = null;
    state.localRaised = null;
    saveTabletPref();
    updateHeader();
    render();
  });

  loadTabletPref();
  initSync(state.roomCode);
  render();
})();
