(() => {
  "use strict";

  const ROOM_STATUS = {
    idle: "idle",
    questSelect: "quest_select",
    voting: "voting",
    result: "result"
  };

  const ACTION_TYPES = {
    team: "team",
    quest: "quest"
  };

  const STALE_ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 24 giờ
  const FINALIZE_DELAY_MS = 3000; // 3 giây chờ hoàn tác sau khi đủ phiếu

  const state = {
    db: null,
    connected: false,
    serverTimeOffset: 0,
    cleanupAttemptedIds: new Set(),
    clientId: generateClientId(),
    playerName: "",
    activeRoomId: "",
    pendingJoinRoomId: null,
    pendingJoinRoomName: "",
    roomsCache: {},
    room: null,
    roomsRef: null,
    roomRef: null,
    presenceRef: null,
    lastSeenRef: null,
    presenceRoomId: null,
    selectedQuestIds: new Set(),
    lastActionIdSeen: null,
    lastResultIdSeen: null,
    isSubmittingVote: false,
    isUndoingVote: false,
    myVoteKey: null,
    myVoteActionId: null,
    countdownActionId: null,
    finalizeDeadline: 0,
    countdownInterval: null,
    finalizeTimer: null,
    leavingIntentionally: false
  };

  // DOM References
  const el = {
    connBadge: document.getElementById("conn-badge"),
    connText: document.getElementById("conn-text"),

    screenSetup: document.getElementById("screen-setup"),
    screenLobby: document.getElementById("screen-lobby"),
    screenRoom: document.getElementById("screen-room"),

    btnOpenCreate: document.getElementById("btn-open-create"),
    roomCountPill: document.getElementById("room-count-pill"),
    roomsList: document.getElementById("rooms-list"),

    roomName: document.getElementById("room-name"),
    btnLeaveRoom: document.getElementById("btn-leave-room"),
    btnCloseRoom: document.getElementById("btn-close-room"),
    roleBadge: document.getElementById("role-badge"),
    roomStatusPill: document.getElementById("room-status-pill"),
    playerCountPill: document.getElementById("player-count-pill"),

    panelIdle: document.getElementById("panel-idle"),
    idleHint: document.getElementById("idle-hint"),
    btnStartTeamVote: document.getElementById("btn-start-team-vote"),
    btnStartQuest: document.getElementById("btn-start-quest"),

    panelQuestSelect: document.getElementById("panel-quest-select"),
    questSelectCount: document.getElementById("quest-select-count"),
    questSelectHostView: document.getElementById("quest-select-host-view"),
    questSelectWaitView: document.getElementById("quest-select-wait-view"),
    questChecklist: document.getElementById("quest-checklist"),
    btnCancelSelect: document.getElementById("btn-cancel-select"),
    btnConfirmQuest: document.getElementById("btn-confirm-quest"),

    panelVoting: document.getElementById("panel-voting"),
    votingTitle: document.getElementById("voting-title"),
    votingProgress: document.getElementById("voting-progress"),
    votingSubtitle: document.getElementById("voting-subtitle"),
    votingButtons: document.getElementById("voting-buttons"),
    btnVotePositive: document.getElementById("btn-vote-positive"),
    btnVotePositiveLabel: document.getElementById("btn-vote-positive-label"),
    btnVoteNegative: document.getElementById("btn-vote-negative"),
    btnVoteNegativeLabel: document.getElementById("btn-vote-negative-label"),
    votingWait: document.getElementById("voting-wait"),
    votingWaitTitle: document.getElementById("voting-wait-title"),
    votingWaitSub: document.getElementById("voting-wait-sub"),
    votingCountdown: document.getElementById("voting-countdown"),
    votingCountdownSec: document.getElementById("voting-countdown-sec"),
    btnUndoVote: document.getElementById("btn-undo-vote"),
    votingHostControls: document.getElementById("voting-host-controls"),
    btnCancelVote: document.getElementById("btn-cancel-vote"),

    onlineCountText: document.getElementById("online-count-text"),
    playersList: document.getElementById("players-list"),

    modalCreate: document.getElementById("modal-create"),
    formCreateRoom: document.getElementById("form-create-room"),
    inputCreateName: document.getElementById("input-create-name"),
    inputCreateRoom: document.getElementById("input-create-room"),
    btnCancelCreate: document.getElementById("btn-cancel-create"),

    modalJoin: document.getElementById("modal-join"),
    joinRoomSubtitle: document.getElementById("join-room-subtitle"),
    formJoinRoom: document.getElementById("form-join-room"),
    inputJoinName: document.getElementById("input-join-name"),
    btnCancelJoin: document.getElementById("btn-cancel-join"),

    modalResult: document.getElementById("modal-result"),
    resultCard: document.getElementById("result-card"),
    resultIcon: document.getElementById("result-icon"),
    resultKicker: document.getElementById("result-kicker"),
    resultTitle: document.getElementById("result-title"),
    resultNote: document.getElementById("result-note"),
    resultHostActions: document.getElementById("result-host-actions"),
    btnResultContinue: document.getElementById("btn-result-continue"),
    resultWaitHost: document.getElementById("result-wait-host"),

    toastContainer: document.getElementById("toast-container")
  };

  /* -------------------- Init -------------------- */
  init();

  function init() {
    bindEvents();

    if (!isFirebaseConfigured()) {
      setConnectionBadge("offline", "Chưa cấu hình");
      showScreen("setup");
      return;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(window.FIREBASE_CONFIG);
      }
      state.db = firebase.database();
    } catch (err) {
      console.error("Firebase init error:", err);
      setConnectionBadge("offline", "Lỗi cấu hình");
      showScreen("setup");
      showToast("Không khởi tạo được Firebase. Hãy kiểm tra firebase-config.js", "error");
      return;
    }

    setupConnectionListener();
    startLobbyListener();
    showScreen("lobby");

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.activeRoomId && state.db) {
        refreshPresence();
      }
    });

    window.addEventListener("online", () => {
      if (state.activeRoomId && state.db) {
        refreshPresence();
      }
    });
  }

  function isFirebaseConfigured() {
    const cfg = window.FIREBASE_CONFIG;
    if (!cfg || typeof cfg !== "object") return false;
    if (!cfg.apiKey || !cfg.databaseURL || !cfg.projectId) return false;
    if (String(cfg.apiKey).includes("YOUR_") || String(cfg.databaseURL).includes("YOUR_")) {
      return false;
    }
    return true;
  }

  function generateClientId() {
    // Unique per tab/page load so each browser tab acts as an independent player
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return "p_" + window.crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    }
    return "p_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function savePlayerName(name) {
    state.playerName = name;
  }

  function saveActiveRoomId(roomId) {
    state.activeRoomId = roomId || "";
  }

  /* -------------------- Events -------------------- */
  function bindEvents() {
    el.btnOpenCreate.addEventListener("click", openCreateModal);
    el.btnCancelCreate.addEventListener("click", () => toggleModal(el.modalCreate, false));
    el.formCreateRoom.addEventListener("submit", handleCreateRoom);

    el.btnCancelJoin.addEventListener("click", () => {
      state.pendingJoinRoomId = null;
      toggleModal(el.modalJoin, false);
    });
    el.formJoinRoom.addEventListener("submit", handleJoinRoomSubmit);

    el.btnLeaveRoom.addEventListener("click", handleLeaveRoom);
    el.btnCloseRoom.addEventListener("click", handleCloseRoom);

    el.btnStartTeamVote.addEventListener("click", handleStartTeamVote);
    el.btnStartQuest.addEventListener("click", handleStartQuestSelect);

    el.btnCancelSelect.addEventListener("click", handleCancelAction);
    el.btnConfirmQuest.addEventListener("click", handleConfirmQuest);

    el.btnVotePositive.addEventListener("click", () => handleVoteChoice("positive"));
    el.btnVoteNegative.addEventListener("click", () => handleVoteChoice("negative"));
    el.btnUndoVote.addEventListener("click", handleUndoVote);
    el.btnCancelVote.addEventListener("click", handleCancelAction);

    el.btnResultContinue.addEventListener("click", handleResultContinue);

    // Close create/join modals when clicking backdrop
    el.modalCreate.addEventListener("click", (e) => {
      if (e.target === el.modalCreate) toggleModal(el.modalCreate, false);
    });
    el.modalJoin.addEventListener("click", (e) => {
      if (e.target === el.modalJoin) {
        state.pendingJoinRoomId = null;
        toggleModal(el.modalJoin, false);
      }
    });
  }

  /* -------------------- Connection & Presence -------------------- */
  function setupConnectionListener() {
    state.db.ref(".info/serverTimeOffset").on("value", (snap) => {
      state.serverTimeOffset = Number(snap.val()) || 0;
    });

    const connRef = state.db.ref(".info/connected");
    connRef.on("value", (snap) => {
      const isConnected = snap.val() === true;
      state.connected = isConnected;
      if (isConnected) {
        setConnectionBadge("online", "Đã kết nối");
        if (state.activeRoomId && state.room && state.room.players && state.room.players[state.clientId]) {
          registerPresence(state.activeRoomId, true);
        }
      } else {
        state.presenceRoomId = null;
        setConnectionBadge("offline", "Mất kết nối...");
      }
    });
  }

  function registerPresence(roomId, force = false) {
    if (!state.db || !roomId) return;
    if (!force && state.presenceRoomId === roomId) return;

    cancelPresence();
    const onlineRef = state.db.ref(`rooms/${roomId}/players/${state.clientId}/online`);
    const lastSeenRef = state.db.ref(`rooms/${roomId}/players/${state.clientId}/lastSeen`);
    state.presenceRef = onlineRef;
    state.lastSeenRef = lastSeenRef;
    state.presenceRoomId = roomId;

    // On unexpected disconnect, only mark offline — NEVER delete player/vote/host role
    onlineRef.onDisconnect().set(false);
    lastSeenRef.onDisconnect().set(firebase.database.ServerValue.TIMESTAMP);

    onlineRef.set(true).catch(() => {});
    lastSeenRef.set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
  }

  function cancelPresence() {
    if (state.presenceRef) {
      state.presenceRef.onDisconnect().cancel().catch(() => {});
      state.presenceRef = null;
    }
    if (state.lastSeenRef) {
      state.lastSeenRef.onDisconnect().cancel().catch(() => {});
      state.lastSeenRef = null;
    }
    state.presenceRoomId = null;
  }

  function refreshPresence() {
    if (!state.connected || !state.activeRoomId || !state.room) return;
    if (state.room.players && state.room.players[state.clientId]) {
      registerPresence(state.activeRoomId, true);
    }
  }

  /* -------------------- Lobby -------------------- */
  function startLobbyListener() {
    if (state.roomsRef) state.roomsRef.off();
    state.roomsRef = state.db.ref("rooms");
    state.roomsRef.on(
      "value",
      (snap) => {
        state.roomsCache = snap.val() || {};
        renderLobby();
      },
      (err) => {
        console.error("Lobby read error:", err);
        el.roomsList.innerHTML = `<div class="empty-state">Không tải được danh sách phòng. Kiểm tra lại Firebase Rules.</div>`;
      }
    );
  }

  function getRoomLastActivity(room) {
    let latest = Number(room.createdAt) || 0;
    const action = room.currentAction;
    if (action && typeof action === "object") {
      latest = Math.max(latest, Number(action.startedAt) || 0, Number(action.finishedAt) || 0);
    }
    if (room.players && typeof room.players === "object") {
      for (const p of Object.values(room.players)) {
        if (!p || typeof p !== "object") continue;
        latest = Math.max(latest, Number(p.lastSeen) || 0, Number(p.joinedAt) || 0);
      }
    }
    return latest;
  }

  function renderLobby() {
    const nowMs = Date.now() + state.serverTimeOffset;
    const rawEntries = Object.entries(state.roomsCache || {})
      .filter(([, room]) => room && typeof room === "object");

    const entries = [];
    for (const [roomId, room] of rawEntries) {
      const players = room.players ? Object.values(room.players) : [];
      const onlineCount = players.filter((p) => p && p.online).length;
      const lastActivity = getRoomLastActivity(room);
      const isStale =
        onlineCount === 0 &&
        roomId !== state.activeRoomId &&
        lastActivity > 0 &&
        nowMs - lastActivity > STALE_ROOM_TTL_MS;

      if (isStale) {
        if (state.connected && state.db && !state.cleanupAttemptedIds.has(roomId)) {
          state.cleanupAttemptedIds.add(roomId);
          state.db.ref(`rooms/${roomId}`).remove().catch(() => {
            state.cleanupAttemptedIds.delete(roomId);
          });
        }
        continue;
      }
      entries.push([roomId, room]);
    }

    entries.sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    el.roomCountPill.textContent = `${entries.length} phòng`;

    if (entries.length === 0) {
      el.roomsList.innerHTML = `<div class="empty-state">Chưa có phòng nào. Bấm <strong>Tạo phòng mới</strong> để bắt đầu!</div>`;
      return;
    }

    el.roomsList.innerHTML = "";
    for (const [roomId, room] of entries) {
      const players = room.players ? Object.values(room.players) : [];
      const totalCount = players.length;
      const onlineCount = players.filter((p) => p && p.online).length;
      const statusInfo = getRoomStatusLabel(room.currentAction);

      const roomNameText = room.name || "Phòng Avalon";
      const item = document.createElement("div");
      item.className = "room-item";
      item.innerHTML = `
        <button type="button" class="room-item-enter">
          <div class="room-item-main">
            <div class="room-item-name">${escapeHtml(roomNameText)}</div>
            <div class="room-item-meta">
              <span>${totalCount} người (${onlineCount} online)</span>
              <span class="pill ${statusInfo.cls}">${statusInfo.text}</span>
            </div>
          </div>
          <div class="room-item-arrow">Vào →</div>
        </button>
        <button type="button" class="btn-room-delete" title="Xoá phòng" aria-label="Xoá phòng ${escapeHtml(roomNameText)}">Xoá</button>
      `;
      item.querySelector(".room-item-enter").addEventListener("click", () => onRoomCardClick(roomId, room));
      item.querySelector(".btn-room-delete").addEventListener("click", () => handleDeleteRoomFromLobby(roomId, roomNameText));
      el.roomsList.appendChild(item);
    }
  }

  async function handleDeleteRoomFromLobby(roomId, roomName) {
    if (!state.db || !roomId) return;
    const ok = window.confirm(`Xoá vĩnh viễn phòng "${roomName}" và toàn bộ dữ liệu bên trong?`);
    if (!ok) return;

    try {
      await state.db.ref(`rooms/${roomId}`).remove();
      showToast(`Đã xoá phòng "${roomName}".`, "success");
    } catch (err) {
      console.error("Delete room error:", err);
      showToast("Không xoá được phòng. Hãy thử lại.", "error");
    }
  }

  function onRoomCardClick(roomId, room) {
    state.pendingJoinRoomId = roomId;
    state.pendingJoinRoomName = room.name || "Phòng Avalon";
    el.joinRoomSubtitle.textContent = `Vào phòng "${state.pendingJoinRoomName}". Nhập tên hiển thị của bạn.`;
    el.inputJoinName.value = "";
    toggleModal(el.modalJoin, true);
    setTimeout(() => el.inputJoinName.focus(), 80);
  }

  function openCreateModal() {
    el.inputCreateName.value = "";
    el.inputCreateRoom.value = "";
    toggleModal(el.modalCreate, true);
    setTimeout(() => el.inputCreateName.focus(), 80);
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    const playerName = el.inputCreateName.value.trim();
    if (!playerName) {
      showToast("Vui lòng nhập tên của bạn.", "error");
      return;
    }
    const customRoomName = el.inputCreateRoom.value.trim();
    const roomName = customRoomName || `Phòng của ${playerName}`;

    savePlayerName(playerName);
    toggleModal(el.modalCreate, false);

    try {
      const newRoomRef = state.db.ref("rooms").push();
      const roomId = newRoomRef.key;
      const now = firebase.database.ServerValue.TIMESTAMP;

      await newRoomRef.set({
        name: roomName,
        hostId: state.clientId,
        createdAt: now,
        currentAction: {
          id: "init",
          status: ROOM_STATUS.idle
        },
        players: {
          [state.clientId]: {
            name: playerName,
            online: true,
            joinedAt: now,
            lastSeen: now
          }
        }
      });

      saveActiveRoomId(roomId);
      subscribeToRoom(roomId);
      showScreen("room");
      showToast("Đã tạo phòng! Bạn là Host.", "success");
    } catch (err) {
      console.error("Create room error:", err);
      showToast("Không tạo được phòng. Kiểm tra kết nối hoặc Firebase Rules.", "error");
    }
  }

  async function handleJoinRoomSubmit(e) {
    e.preventDefault();
    const roomId = state.pendingJoinRoomId;
    if (!roomId) return;

    const playerName = el.inputJoinName.value.trim();
    if (!playerName) {
      showToast("Vui lòng nhập tên của bạn.", "error");
      return;
    }

    savePlayerName(playerName);
    toggleModal(el.modalJoin, false);
    state.pendingJoinRoomId = null;

    await enterRoom(roomId, playerName, true);
  }

  async function enterRoom(roomId, playerName, isNewJoin) {
    try {
      const snap = await state.db.ref(`rooms/${roomId}`).once("value");
      const room = snap.val();
      if (!room) {
        showToast("Phòng này không còn tồn tại.", "error");
        return;
      }

      const now = firebase.database.ServerValue.TIMESTAMP;
      const existing = room.players && room.players[state.clientId];
      const playerRef = state.db.ref(`rooms/${roomId}/players/${state.clientId}`);

      if (existing) {
        await playerRef.update({
          name: playerName || existing.name || "Người chơi",
          online: true,
          lastSeen: now
        });
      } else {
        await playerRef.set({
          name: playerName || "Người chơi",
          online: true,
          joinedAt: now,
          lastSeen: now
        });
      }

      // If room had no host (rare safety net), claim host
      if (!room.hostId || (room.players && !room.players[room.hostId])) {
        await state.db.ref(`rooms/${roomId}/hostId`).set(state.clientId);
      }

      saveActiveRoomId(roomId);
      subscribeToRoom(roomId);
      showScreen("room");
      if (isNewJoin) {
        showToast(`Đã vào "${room.name || "phòng"}"!`, "success");
      }
    } catch (err) {
      console.error("Enter room error:", err);
      showToast("Không thể vào phòng. Hãy thử lại.", "error");
    }
  }

  /* -------------------- Room Subscription & Rendering -------------------- */
  function subscribeToRoom(roomId) {
    unsubscribeRoom();
    state.leavingIntentionally = false;
    state.lastActionIdSeen = null;
    state.lastResultIdSeen = null;
    state.roomRef = state.db.ref(`rooms/${roomId}`);

    state.roomRef.on(
      "value",
      (snap) => {
        const room = snap.val();

        if (!room) {
          const wasIntentional = state.leavingIntentionally;
          cleanupLocalRoomState();
          showScreen("lobby");
          if (!wasIntentional) {
            showToast("Phòng đã được Host đóng.", "error");
          }
          return;
        }

        // Handle being removed by Host
        if (!room.players || !room.players[state.clientId]) {
          const wasIntentional = state.leavingIntentionally;
          cleanupLocalRoomState();
          showScreen("lobby");
          if (!wasIntentional) {
            showToast("Bạn đã bị đưa ra khỏi phòng.");
          }
          return;
        }

        state.room = room;
        // Only register presence once per room join (never on every DB update)
        if (state.presenceRoomId !== roomId && state.connected) {
          registerPresence(roomId);
        }
        renderRoom(room);
        checkAndFinalizeVoteIfReady(roomId, room);
      },
      (err) => {
        console.error("Room listener error:", err);
        showToast("Mất đồng bộ với phòng, đang thử kết nối lại...", "error");
      }
    );
  }

  function unsubscribeRoom() {
    cancelFinalizeCountdown();
    cancelPresence();
    if (state.roomRef) {
      state.roomRef.off();
      state.roomRef = null;
    }
  }

  function cleanupLocalRoomState() {
    unsubscribeRoom();
    saveActiveRoomId("");
    state.room = null;
    state.selectedQuestIds.clear();
    state.lastActionIdSeen = null;
    state.lastResultIdSeen = null;
    state.isSubmittingVote = false;
    state.isUndoingVote = false;
    state.myVoteKey = null;
    state.myVoteActionId = null;
    toggleModal(el.modalResult, false);
  }

  function isHost(room = state.room) {
    return Boolean(room && room.hostId === state.clientId);
  }

  function getSortedPlayers(room) {
    if (!room || !room.players) return [];
    return Object.entries(room.players)
      .filter(([, p]) => p && typeof p === "object")
      .map(([id, p]) => ({ id, ...p }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  }

  function renderRoom(room) {
    const host = isHost(room);
    const players = getSortedPlayers(room);
    const onlineCount = players.filter((p) => p.online).length;
    const action = room.currentAction || { status: ROOM_STATUS.idle };
    const status = action.status || ROOM_STATUS.idle;
    const statusInfo = getRoomStatusLabel(action);

    // Room Header
    el.roomName.textContent = room.name || "Phòng Avalon";
    el.roleBadge.textContent = host ? "👑 Host" : "Thành viên";
    el.roleBadge.className = host ? "pill pill-host" : "pill pill-member";
    el.roomStatusPill.textContent = statusInfo.text;
    el.roomStatusPill.className = `pill ${statusInfo.cls}`;
    el.playerCountPill.textContent = `${players.length} người`;
    el.btnCloseRoom.classList.toggle("hidden", !host);
    el.onlineCountText.textContent = `${onlineCount} online`;

    // Haptic nudge when a brand-new voting round starts
    if (status === ROOM_STATUS.voting && action.id && action.id !== state.lastActionIdSeen) {
      state.lastActionIdSeen = action.id;
      state.isSubmittingVote = false;
      state.isUndoingVote = false;
      state.myVoteKey = null;
      state.myVoteActionId = null;
      cancelFinalizeCountdown();
      const eligible = action.eligibleIds || {};
      if (eligible[state.clientId]) {
        vibrate(45);
      }
    } else if (status !== ROOM_STATUS.voting) {
      state.isSubmittingVote = false;
      state.isUndoingVote = false;
      state.myVoteKey = null;
      state.myVoteActionId = null;
      cancelFinalizeCountdown();
    }

    // Switch active panel
    el.panelIdle.classList.toggle("hidden", status !== ROOM_STATUS.idle);
    el.panelQuestSelect.classList.toggle("hidden", status !== ROOM_STATUS.questSelect);
    el.panelVoting.classList.toggle("hidden", status !== ROOM_STATUS.voting);

    if (status === ROOM_STATUS.idle) {
      renderIdlePanel(host);
    } else if (status === ROOM_STATUS.questSelect) {
      renderQuestSelectPanel(host, players);
    } else if (status === ROOM_STATUS.voting) {
      renderVotingPanel(host, action, players);
    }

    // Result popup
    if (status === ROOM_STATUS.result && action.outcome) {
      if (action.id && action.id !== state.lastResultIdSeen) {
        state.lastResultIdSeen = action.id;
        vibrate([40, 40, 60]);
      }
      renderResultPopup(host, action);
      toggleModal(el.modalResult, true);
    } else {
      toggleModal(el.modalResult, false);
    }

    renderPlayersList(room, players, action, host);
  }

  function renderIdlePanel(host) {
    el.btnStartTeamVote.disabled = !host;
    el.btnStartQuest.disabled = !host;
    el.idleHint.textContent = host
      ? "Bạn là Host — chọn 1 trong 2 nút bên dưới để bắt đầu."
      : "Chỉ Host mới thao tác được 2 nút bên dưới. Bạn sẽ tự động chuyển màn hình khi đến lượt bỏ phiếu.";
  }

  function renderQuestSelectPanel(host, players) {
    // Keep only players still inside the room
    const validIds = new Set(players.map((p) => p.id));
    for (const id of Array.from(state.selectedQuestIds)) {
      if (!validIds.has(id)) state.selectedQuestIds.delete(id);
    }

    el.questSelectCount.textContent = `Đã chọn: ${state.selectedQuestIds.size}`;
    el.questSelectHostView.classList.toggle("hidden", !host);
    el.questSelectWaitView.classList.toggle("hidden", host);

    if (!host) return;

    el.questChecklist.innerHTML = "";
    for (const p of players) {
      const checked = state.selectedQuestIds.has(p.id);
      const label = document.createElement("label");
      label.className = `check-item${checked ? " selected" : ""}`;
      label.innerHTML = `
        <div class="check-item-left">
          <input type="checkbox" ${checked ? "checked" : ""} />
          <span class="check-name">${escapeHtml(p.name || "Người chơi")}</span>
        </div>
        <span class="presence-dot ${p.online ? "online" : ""}" title="${p.online ? "Online" : "Offline"}"></span>
      `;
      const checkbox = label.querySelector("input");
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          state.selectedQuestIds.add(p.id);
          label.classList.add("selected");
        } else {
          state.selectedQuestIds.delete(p.id);
          label.classList.remove("selected");
        }
        el.questSelectCount.textContent = `Đã chọn: ${state.selectedQuestIds.size}`;
        el.btnConfirmQuest.disabled = state.selectedQuestIds.size === 0;
      });
      el.questChecklist.appendChild(label);
    }

    el.btnConfirmQuest.disabled = state.selectedQuestIds.size === 0;
  }

  function renderVotingPanel(host, action, players) {
    const isTeamVote = action.type === ACTION_TYPES.team;
    const eligibleMap = action.eligibleIds || {};
    const votedMap = action.voted || {};
    const eligibleList = Object.keys(eligibleMap);
    const votedCount = eligibleList.filter((id) => votedMap[id]).length;
    const totalEligible = eligibleList.length;

    const isEligible = Boolean(eligibleMap[state.clientId]);
    const hasVoted = Boolean(votedMap[state.clientId]);
    const allVoted = totalEligible > 0 && votedCount === totalEligible;
    const canUndo = hasVoted && state.myVoteActionId === action.id && Boolean(state.myVoteKey);

    el.votingTitle.textContent = isTeamVote ? "Bỏ phiếu lập đội" : "Làm nhiệm vụ";
    el.votingProgress.textContent = `${votedCount} / ${totalEligible}`;

    if (isTeamVote) {
      el.votingSubtitle.textContent = "Chọn Chấp thuận hoặc Từ chối đội vừa được đề cử.";
      el.btnVotePositiveLabel.textContent = "Chấp thuận";
      el.btnVoteNegativeLabel.textContent = "Từ chối";
    } else {
      const questNames = players
        .filter((p) => eligibleMap[p.id])
        .map((p) => p.name || "Người chơi");
      el.votingSubtitle.textContent = questNames.length
        ? `Thành viên đi nhiệm vụ: ${questNames.join(", ")}`
        : "Đang thực hiện nhiệm vụ.";
      el.btnVotePositiveLabel.textContent = "Thành công";
      el.btnVoteNegativeLabel.textContent = "Không thành công";
    }

    if (isEligible && !hasVoted) {
      el.votingButtons.classList.remove("hidden");
      el.votingWait.classList.add("hidden");
      el.votingCountdown.classList.add("hidden");
      el.btnUndoVote.classList.add("hidden");
      el.btnVotePositive.disabled = state.isSubmittingVote;
      el.btnVoteNegative.disabled = state.isSubmittingVote;
    } else {
      el.votingButtons.classList.add("hidden");
      el.votingWait.classList.remove("hidden");
      if (!isEligible) {
        el.votingWaitTitle.textContent = isTeamVote
          ? "Lượt bỏ phiếu đang diễn ra"
          : "Bạn không tham gia nhiệm vụ lần này";
        el.votingWaitSub.textContent = allVoted
          ? "Mọi người đã chọn xong!"
          : "Đang chờ mọi người hoàn tất để xem kết quả...";
      } else {
        el.votingWaitTitle.textContent = "Đã ghi nhận phiếu của bạn";
        el.votingWaitSub.textContent = allVoted
          ? "Đã đủ phiếu — bạn vẫn kịp hoàn tác nếu bấm nhầm."
          : "Đang chờ những người còn lại (bạn vẫn có thể chọn lại).";
      }

      el.votingCountdown.classList.toggle("hidden", !allVoted);
      el.btnUndoVote.classList.toggle("hidden", !canUndo);
      el.btnUndoVote.classList.toggle("is-urgent", allVoted && canUndo);
      el.btnUndoVote.disabled = state.isUndoingVote;
    }

    el.votingHostControls.classList.toggle("hidden", !host);
  }

  function renderResultPopup(host, action) {
    const isTeam = action.type === ACTION_TYPES.team;
    const isSuccess = action.outcome === "success";

    el.resultCard.classList.toggle("is-success", isSuccess);
    el.resultCard.classList.toggle("is-fail", !isSuccess);
    el.resultIcon.textContent = isSuccess ? "✓" : "✕";
    el.resultKicker.textContent = isTeam ? "Kết quả lập đội" : "Kết quả nhiệm vụ";

    if (isTeam) {
      el.resultTitle.textContent = isSuccess ? "Lập đội thành công" : "Lập đội thất bại";
      el.resultNote.textContent = isSuccess
        ? "Đội đã được chấp thuận để bắt đầu làm nhiệm vụ."
        : "Đội không được chấp thuận.";
    } else {
      el.resultTitle.textContent = isSuccess ? "Nhiệm vụ thành công" : "Nhiệm vụ thất bại";
      el.resultNote.textContent = isSuccess
        ? "Tất cả phiếu nhiệm vụ đều thành công."
        : "Đã có phiếu không thành công trong nhiệm vụ này.";
    }

    el.resultHostActions.classList.toggle("hidden", !host);
    el.resultWaitHost.classList.toggle("hidden", host);
  }

  function renderPlayersList(room, players, action, host) {
    const status = (action && action.status) || ROOM_STATUS.idle;
    const eligibleMap = (action && action.eligibleIds) || {};
    const votedMap = (action && action.voted) || {};

    el.playersList.innerHTML = "";

    for (const p of players) {
      const row = document.createElement("div");
      row.className = `player-row${p.online ? "" : " is-offline"}`;

      const tags = [];
      if (p.id === room.hostId) {
        tags.push(`<span class="tag tag-host">👑 Host</span>`);
      }
      if (p.id === state.clientId) {
        tags.push(`<span class="tag tag-self">Bạn</span>`);
      }

      if (status === ROOM_STATUS.voting) {
        if (eligibleMap[p.id]) {
          if (votedMap[p.id]) {
            tags.push(`<span class="tag tag-voted">✓ Đã vote</span>`);
          } else {
            tags.push(`<span class="tag tag-pending">Đang vote</span>`);
          }
        }
      } else if (status === ROOM_STATUS.idle || status === ROOM_STATUS.questSelect) {
        if (!p.online) {
          tags.push(`<span class="tag tag-pending">Offline</span>`);
        }
      }

      const canKick = host && p.id !== state.clientId;

      row.innerHTML = `
        <div class="player-left">
          <span class="presence-dot ${p.online ? "online" : ""}" title="${p.online ? "Online" : "Offline"}"></span>
          <span class="player-name">${escapeHtml(p.name || "Người chơi")}</span>
        </div>
        <div class="player-tags">
          ${tags.join("")}
          ${canKick ? `<button class="btn-kick" type="button" title="Xoá khỏi phòng" aria-label="Xoá ${escapeHtml(p.name || "người chơi")}">×</button>` : ""}
        </div>
      `;

      if (canKick) {
        row.querySelector(".btn-kick").addEventListener("click", () => handleKickPlayer(p));
      }

      el.playersList.appendChild(row);
    }
  }

  /* -------------------- Host Actions -------------------- */
  async function handleStartTeamVote() {
    if (!isHost() || !state.room) return;
    const players = getSortedPlayers(state.room);
    if (players.length === 0) return;

    const eligibleIds = {};
    for (const p of players) {
      eligibleIds[p.id] = true;
    }

    try {
      await state.db.ref(`rooms/${state.activeRoomId}/currentAction`).set({
        id: generateActionId(),
        type: ACTION_TYPES.team,
        status: ROOM_STATUS.voting,
        eligibleIds,
        startedAt: firebase.database.ServerValue.TIMESTAMP
      });
    } catch (err) {
      console.error("Start team vote error:", err);
      showToast("Không thể bắt đầu bỏ phiếu lập đội.", "error");
    }
  }

  async function handleStartQuestSelect() {
    if (!isHost() || !state.room) return;
    state.selectedQuestIds.clear();

    try {
      await state.db.ref(`rooms/${state.activeRoomId}/currentAction`).set({
        id: generateActionId(),
        type: ACTION_TYPES.quest,
        status: ROOM_STATUS.questSelect,
        startedAt: firebase.database.ServerValue.TIMESTAMP
      });
    } catch (err) {
      console.error("Start quest select error:", err);
      showToast("Không thể mở danh sách chọn nhiệm vụ.", "error");
    }
  }

  async function handleConfirmQuest() {
    if (!isHost() || !state.room) return;
    const players = getSortedPlayers(state.room);
    const validIds = new Set(players.map((p) => p.id));

    const eligibleIds = {};
    for (const id of state.selectedQuestIds) {
      if (validIds.has(id)) eligibleIds[id] = true;
    }

    if (Object.keys(eligibleIds).length === 0) {
      showToast("Hãy chọn ít nhất 1 người làm nhiệm vụ.", "error");
      return;
    }

    try {
      await state.db.ref(`rooms/${state.activeRoomId}/currentAction`).set({
        id: generateActionId(),
        type: ACTION_TYPES.quest,
        status: ROOM_STATUS.voting,
        eligibleIds,
        startedAt: firebase.database.ServerValue.TIMESTAMP
      });
      state.selectedQuestIds.clear();
    } catch (err) {
      console.error("Confirm quest error:", err);
      showToast("Không gửi được nhiệm vụ. Hãy thử lại.", "error");
    }
  }

  async function handleCancelAction() {
    if (!isHost() || !state.activeRoomId) return;
    state.selectedQuestIds.clear();
    try {
      await state.db.ref(`rooms/${state.activeRoomId}/currentAction`).set({
        id: generateActionId(),
        status: ROOM_STATUS.idle
      });
      showToast("Đã huỷ lượt hiện tại.");
    } catch (err) {
      console.error("Cancel action error:", err);
      showToast("Không thể huỷ lượt này.", "error");
    }
  }

  async function handleResultContinue() {
    if (!isHost() || !state.activeRoomId) return;
    try {
      await state.db.ref(`rooms/${state.activeRoomId}/currentAction`).set({
        id: generateActionId(),
        status: ROOM_STATUS.idle
      });
    } catch (err) {
      console.error("Continue error:", err);
      showToast("Không thể quay lại màn hình chính.", "error");
    }
  }

  async function handleKickPlayer(player) {
    if (!isHost() || !state.activeRoomId) return;
    const ok = window.confirm(`Xoá "${player.name || "người chơi"}" khỏi phòng?`);
    if (!ok) return;

    const roomId = state.activeRoomId;
    try {
      await state.db.ref(`rooms/${roomId}/players/${player.id}`).remove();

      // Also remove from active voting eligibleIds so room never gets stuck waiting
      await state.db.ref(`rooms/${roomId}/currentAction`).transaction((current) => {
        if (!current) return current;
        if (current.status !== ROOM_STATUS.voting) return;
        if (!current.eligibleIds || !current.eligibleIds[player.id]) return;

        delete current.eligibleIds[player.id];
        if (current.voted && current.voted[player.id]) {
          delete current.voted[player.id];
        }

        const remaining = Object.keys(current.eligibleIds);
        if (remaining.length === 0) {
          return {
            id: generateActionId(),
            status: ROOM_STATUS.idle
          };
        }

        // Let checkAndFinalizeVoteIfReady trigger the 3-second countdown cleanly
        return current;
      });

      showToast(`Đã xoá "${player.name}".`);
    } catch (err) {
      console.error("Kick player error:", err);
      showToast("Không xoá được người chơi.", "error");
    }
  }

  /* -------------------- Voting & Atomic Finalization -------------------- */
  async function handleVoteChoice(choice) {
    if (!state.activeRoomId || !state.room || state.isSubmittingVote) return;
    const action = state.room.currentAction;
    if (!action || action.status !== ROOM_STATUS.voting) return;
    if (!action.eligibleIds || !action.eligibleIds[state.clientId]) return;
    if (action.voted && action.voted[state.clientId]) return;

    state.isSubmittingVote = true;
    el.btnVotePositive.disabled = true;
    el.btnVoteNegative.disabled = true;
    vibrate(30);

    // Map choice cleanly to team/quest value
    const voteValue =
      action.type === ACTION_TYPES.team
        ? choice === "positive"
          ? "approve"
          : "reject"
        : choice === "positive"
          ? "success"
          : "fail";

    // Use a random detached key so voter identity is never paired with vote value.
    // Keep it in local tab memory only so this player can undo their own vote.
    const basePath = `rooms/${state.activeRoomId}/currentAction`;
    const randomVoteKey = state.db.ref(`${basePath}/votes`).push().key;

    state.myVoteKey = randomVoteKey;
    state.myVoteActionId = action.id;

    try {
      const updates = {};
      updates[`${basePath}/voted/${state.clientId}`] = true;
      updates[`${basePath}/votes/${randomVoteKey}`] = voteValue;
      await state.db.ref().update(updates);
    } catch (err) {
      console.error("Submit vote error:", err);
      state.myVoteKey = null;
      state.myVoteActionId = null;
      state.isSubmittingVote = false;
      el.btnVotePositive.disabled = false;
      el.btnVoteNegative.disabled = false;
      showToast("Gửi phiếu thất bại, hãy thử bấm lại.", "error");
    }
  }

  async function handleUndoVote() {
    if (!state.activeRoomId || !state.room || state.isUndoingVote) return;
    const action = state.room.currentAction;
    if (!action || action.status !== ROOM_STATUS.voting) return;
    if (!state.myVoteKey || state.myVoteActionId !== action.id) return;

    state.isUndoingVote = true;
    el.btnUndoVote.disabled = true;
    vibrate(25);

    const voteKeyToRemove = state.myVoteKey;
    const basePath = `rooms/${state.activeRoomId}/currentAction`;

    // Optimistically stop local countdown immediately
    cancelFinalizeCountdown();

    try {
      const updates = {};
      updates[`${basePath}/voted/${state.clientId}`] = null;
      updates[`${basePath}/votes/${voteKeyToRemove}`] = null;
      await state.db.ref().update(updates);

      state.myVoteKey = null;
      state.myVoteActionId = null;
      state.isSubmittingVote = false;
      state.isUndoingVote = false;
      showToast("Đã hoàn tác — bạn có thể chọn lại.");
    } catch (err) {
      console.error("Undo vote error:", err);
      state.isUndoingVote = false;
      el.btnUndoVote.disabled = false;
      showToast("Không hoàn tác được (có thể đã chốt kết quả).", "error");
    }
  }

  function cancelFinalizeCountdown() {
    clearTimeout(state.finalizeTimer);
    state.finalizeTimer = null;
    clearInterval(state.countdownInterval);
    state.countdownInterval = null;
    state.countdownActionId = null;
    state.finalizeDeadline = 0;
  }

  function updateCountdownDisplay() {
    if (!state.finalizeDeadline) return;
    const remainingMs = Math.max(0, state.finalizeDeadline - Date.now());
    const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
    el.votingCountdownSec.textContent = String(secondsLeft);
  }

  function checkAndFinalizeVoteIfReady(roomId, room) {
    const action = room && room.currentAction;
    if (!action || action.status !== ROOM_STATUS.voting) {
      cancelFinalizeCountdown();
      return;
    }

    const eligibleList = Object.keys(action.eligibleIds || {});
    if (eligibleList.length === 0) {
      cancelFinalizeCountdown();
      return;
    }

    const votedMap = action.voted || {};
    const allVoted = eligibleList.every((id) => votedMap[id] === true);
    if (!allVoted) {
      cancelFinalizeCountdown();
      return;
    }

    const expectedActionId = action.id;

    // Avoid resetting the 3-second countdown on unrelated DB updates (like presence dots)
    if (state.countdownActionId === expectedActionId && state.finalizeDeadline > 0) {
      return;
    }

    cancelFinalizeCountdown();
    state.countdownActionId = expectedActionId;
    state.finalizeDeadline = Date.now() + FINALIZE_DELAY_MS;
    el.votingCountdown.classList.remove("hidden");
    updateCountdownDisplay();

    state.countdownInterval = setInterval(updateCountdownDisplay, 200);

    // Host finalizes right after 3s; non-host acts as fallback (+1.5s) if Host briefly disconnected
    const waitMs = isHost(room) ? FINALIZE_DELAY_MS : FINALIZE_DELAY_MS + 1500;
    state.finalizeTimer = setTimeout(() => {
      cancelFinalizeCountdown();
      finalizeVoteTransaction(roomId, expectedActionId);
    }, waitMs);
  }

  async function finalizeVoteTransaction(roomId, expectedActionId) {
    if (!state.db || !roomId || !expectedActionId) return;
    try {
      await state.db.ref(`rooms/${roomId}/currentAction`).transaction((current) => {
        if (!current) return current;
        if (current.id !== expectedActionId || current.status !== ROOM_STATUS.voting) {
          return; // Abort cleanly
        }

        const eligibleList = Object.keys(current.eligibleIds || {});
        if (eligibleList.length === 0) return;

        const votedMap = current.voted || {};
        const allVoted = eligibleList.every((id) => votedMap[id] === true);
        if (!allVoted) return;

        const outcome = computeOutcome(current.type, current.votes || {});
        // Atomically replace raw votes & voted maps with final outcome only
        return {
          id: current.id,
          type: current.type,
          status: ROOM_STATUS.result,
          outcome,
          finishedAt: Date.now()
        };
      });
    } catch (err) {
      console.error("Finalize vote error:", err);
    }
  }

  function computeOutcome(actionType, votesObj) {
    const values = Object.values(votesObj || {});
    if (actionType === ACTION_TYPES.team) {
      const approveCount = values.filter((v) => v === "approve").length;
      const rejectCount = values.filter((v) => v === "reject").length;
      return approveCount > rejectCount ? "success" : "fail";
    }
    // Quest: >= 1 fail card means quest fails
    const failCount = values.filter((v) => v === "fail").length;
    return failCount >= 1 ? "fail" : "success";
  }

  /* -------------------- Leaving & Closing Room -------------------- */
  async function handleLeaveRoom() {
    if (!state.activeRoomId || !state.room) return;
    const roomId = state.activeRoomId;
    const players = getSortedPlayers(state.room);
    const others = players.filter((p) => p.id !== state.clientId);
    const amHost = isHost(state.room);

    const confirmMsg =
      amHost && others.length > 0
        ? "Bạn là Host. Rời phòng sẽ chuyển quyền Host cho người khác trong phòng. Tiếp tục?"
        : "Bạn có chắc muốn rời phòng?";
    if (!window.confirm(confirmMsg)) return;

    state.leavingIntentionally = true;
    cancelPresence();

    try {
      if (others.length === 0) {
        await state.db.ref(`rooms/${roomId}`).remove();
      } else {
        const updates = {};
        updates[`rooms/${roomId}/players/${state.clientId}`] = null;

        if (amHost) {
          const nextHost = others.find((p) => p.online) || others[0];
          updates[`rooms/${roomId}/hostId`] = nextHost.id;
        }

        await state.db.ref().update(updates);

        // Clean up active voting list if needed
        await state.db.ref(`rooms/${roomId}/currentAction`).transaction((current) => {
          if (!current) return current;
          if (current.status !== ROOM_STATUS.voting) return;
          if (!current.eligibleIds || !current.eligibleIds[state.clientId]) return;

          delete current.eligibleIds[state.clientId];
          if (current.voted && current.voted[state.clientId]) {
            delete current.voted[state.clientId];
          }

          const remaining = Object.keys(current.eligibleIds);
          if (remaining.length === 0) {
            return { id: generateActionId(), status: ROOM_STATUS.idle };
          }
          // Let checkAndFinalizeVoteIfReady trigger the 3-second countdown cleanly
          return current;
        });
      }
    } catch (err) {
      console.error("Leave room error:", err);
    } finally {
      cleanupLocalRoomState();
      showScreen("lobby");
    }
  }

  async function handleCloseRoom() {
    if (!isHost() || !state.activeRoomId) return;
    if (!window.confirm("Xoá vĩnh viễn phòng này và toàn bộ dữ liệu bên trong?")) return;

    const roomId = state.activeRoomId;
    state.leavingIntentionally = true;
    cancelPresence();

    try {
      await state.db.ref(`rooms/${roomId}`).remove();
      showToast("Đã xoá phòng và toàn bộ dữ liệu.", "success");
    } catch (err) {
      console.error("Close room error:", err);
      showToast("Không thể xoá phòng.", "error");
    } finally {
      cleanupLocalRoomState();
      showScreen("lobby");
    }
  }

  /* -------------------- UI Helpers -------------------- */
  function showScreen(name) {
    el.screenSetup.classList.toggle("hidden", name !== "setup");
    el.screenLobby.classList.toggle("hidden", name !== "lobby");
    el.screenRoom.classList.toggle("hidden", name !== "room");
  }

  function toggleModal(modalEl, open) {
    modalEl.classList.toggle("hidden", !open);
  }

  function setConnectionBadge(mode, text) {
    el.connBadge.className = `conn-badge conn-${mode}`;
    el.connText.textContent = text;
  }

  function getRoomStatusLabel(action) {
    if (!action || !action.status || action.status === ROOM_STATUS.idle) {
      return { text: "Đang chờ", cls: "pill-idle" };
    }
    if (action.status === ROOM_STATUS.questSelect) {
      return { text: "Chọn nhiệm vụ", cls: "pill-quest" };
    }
    if (action.status === ROOM_STATUS.voting) {
      return action.type === ACTION_TYPES.quest
        ? { text: "Đang làm nhiệm vụ", cls: "pill-quest" }
        : { text: "Đang bỏ phiếu đội", cls: "pill-voting" };
    }
    if (action.status === ROOM_STATUS.result) {
      return { text: "Xem kết quả", cls: "pill-gold" };
    }
    return { text: "Đang chờ", cls: "pill-idle" };
  }

  function generateActionId() {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (_) {
      // Ignore unsupported devices
    }
  }

  function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast${type === "error" ? " toast-error" : type === "success" ? " toast-success" : ""}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }
})();
