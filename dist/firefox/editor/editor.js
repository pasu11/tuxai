// TuxAI - standalone "Edit chat" window.
//
// Opened from the sidebar history list via chrome.windows.create(). It is a
// normal browser window, so it can be moved and resized freely, and it is not
// clipped by the sidebar width. It reads and writes the session storage entry
// directly; the sidebar picks the change up through storage.onChanged.
(() => {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const i18n = window.TuxAIi18n || null;

  const LANGUAGE_KEY = (i18n && i18n.LANG_KEY) || "penguin_language";
  const THEME_KEY = "penguin_theme";
  const TEXT_SIZE_KEY = "penguin_text_size";
  const INTERFACE_SCALE_KEY = "penguin_interface_scale";
  const DEFAULT_TEXT_SIZE = 14;
  const CHAT_SESSIONS_KEY = "penguin_chat_sessions";
  const BOUNDS_KEY = "penguin_chat_editor_bounds";
  // Remembers whether this origin is normally zoomed (e.g. by a zoom add-on),
  // so we only pay the "wait for a late zoom" delay on machines that need it.
  const LAST_ZOOM_KEY = "penguin_chat_editor_last_zoom";

  let uiLang = "en";

  function t(key, fallback) {
    if (i18n && typeof i18n.t === "function") {
      return i18n.t(uiLang, key, fallback);
    }
    return fallback !== undefined ? fallback : key;
  }

  const dom = {
    count: document.getElementById("editor-count"),
    title: document.getElementById("editor-title"),
    messages: document.getElementById("editor-messages"),
    save: document.getElementById("editor-save"),
    cancel: document.getElementById("editor-cancel"),
    status: document.getElementById("editor-status"),
  };

  let sessionId = "";
  let snapshotCount = 0;
  let closed = false;

  function readLocal(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function applyLanguage() {
    const pref = readLocal(LANGUAGE_KEY, "auto");
    uiLang =
      i18n && typeof i18n.resolveLang === "function"
        ? i18n.resolveLang(pref)
        : pref === "zh"
        ? "zh"
        : "en";
    document.documentElement.lang = uiLang === "zh" ? "zh" : "en";
    if (i18n && typeof i18n.apply === "function") i18n.apply(uiLang, document);
    document.title = t("history.editTitle", "Edit chat");
  }

  function applyTheme() {
    const theme = readLocal(THEME_KEY, "light") === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
  }

  // Same range/default as the sidebar's Display setting.
  function applyTextSize() {
    const parsed = parseInt(readLocal(TEXT_SIZE_KEY, ""), 10);
    const size =
      Number.isFinite(parsed) && parsed >= 10 && parsed <= 24
        ? parsed
        : DEFAULT_TEXT_SIZE;
    document.documentElement.style.setProperty("--text-size", `${size}px`);
  }

  // The sidebar divides every pixel by the Interface scale (CSS zoom), so the
  // chat text on screen is smaller than --text-size. Mirror it exactly, or the
  // editor's bubbles look bigger than the chat they edit.
  let interfaceScale = 1;
  // Per-origin page zoom that the browser (or a zoom extension) applies to this
  // window. It is NOT the sidebar's interface scale: extension pages are web
  // pages, so Ctrl+plus / a zoom add-on scales them too. We divide it back out
  // so the editor always looks like the sidebar.
  let pageZoom = 1;
  let appliedZoom = null;

  function applyEffectiveZoom() {
    const scale = interfaceScale / (pageZoom > 0 ? pageZoom : 1);
    document.documentElement.style.zoom = String(scale);
    appliedZoom = scale;
  }

  function applyInterfaceScale() {
    let scale = parseFloat(readLocal(INTERFACE_SCALE_KEY, "1"));
    if (!Number.isFinite(scale)) scale = 1;
    interfaceScale = Math.min(1.5, Math.max(0.8, scale));
    applyEffectiveZoom();
  }

  // Re-reads the browser page zoom and divides it out again. Returns "changed"
  // so callers can skip the (expensive) bubble re-measure when nothing moved.
  async function readPageZoom() {
    if (
      !api.tabs ||
      typeof api.tabs.getCurrent !== "function" ||
      typeof api.tabs.getZoom !== "function"
    ) {
      return null;
    }
    try {
      const tab = await api.tabs.getCurrent();
      if (!tab || typeof tab.id !== "number") return null;
      const zoom = await api.tabs.getZoom(tab.id);
      if (!Number.isFinite(zoom) || zoom <= 0) return null;
      return Math.abs(zoom - 1) < 0.01 ? 1 : zoom;
    } catch (error) {
      // getZoom is unavailable in some builds; fall back to CSS scale only.
      return null;
    }
  }

  // Zoom add-ons often re-apply their zoom shortly after a tab loads. When this
  // origin was zoomed last time, assume the same zoom for the first paint so the
  // window opens instantly at the right size; the delayed checks correct us if
  // the add-on did not apply it this time.
  async function syncPageZoom() {
    const next = await readPageZoom();
    if (next === null) return false;
    if (next === pageZoom && appliedZoom !== null) return false;

    pageZoom = next;
    applyEffectiveZoom();
    rememberZoom(pageZoom);
    autoSizeTextareas();
    return true;
  }

  function rememberZoom(zoom) {
    try {
      localStorage.setItem(LAST_ZOOM_KEY, String(zoom));
    } catch (error) {
      // Best effort only.
    }
  }

  function sessionTitleFromMessages(messages) {
    const first = (messages || []).find((item) => item.role === "user");
    const text = String((first && first.content) || "").trim();
    return text.length > 48 ? `${text.slice(0, 48)}…` : text || "Untitled chat";
  }

  function setStatus(text, isError) {
    dom.status.textContent = text || "";
    dom.status.classList.toggle("error", Boolean(isError));
  }

  async function readSessions() {
    const result = await api.storage.local.get([CHAT_SESSIONS_KEY]);
    const sessions = result[CHAT_SESSIONS_KEY];
    return Array.isArray(sessions) ? sessions : [];
  }

  function autoSizeTextarea(textarea) {
    textarea.style.height = "auto";
    const borders = textarea.offsetHeight - textarea.clientHeight;
    textarea.style.height = `${textarea.scrollHeight + borders}px`;
    // Fractional CSS zoom (interface scale ÷ page zoom) can round the border box
    // down by a pixel; nudge until the text has nothing left to scroll.
    let slack = 0;
    while (textarea.scrollHeight > textarea.clientHeight && slack < 3) {
      slack += 1;
      textarea.style.height = `${textarea.scrollHeight + borders + slack}px`;
    }
  }

  // Batched auto-size: three layout passes total instead of three per bubble,
  // which matters for 50+ message chats.
  let measuredWidth = -1;
  function autoSizeTextareas() {
    const list = Array.from(dom.messages.querySelectorAll(".editor-textarea"));
    if (!list.length) return;

    measuredWidth = dom.messages.clientWidth;

    // 1) collapse, 2) read, 3) write
    for (const textarea of list) textarea.style.height = "auto";
    const targets = list.map((textarea) => ({
      textarea,
      height:
        textarea.scrollHeight + (textarea.offsetHeight - textarea.clientHeight),
    }));
    for (const item of targets) item.textarea.style.height = `${item.height}px`;

    // 4) fix fractional rounding for the rare bubble that still overflows
    for (const item of targets) {
      if (item.textarea.scrollHeight > item.textarea.clientHeight) {
        item.textarea.style.height = `${
          item.textarea.scrollHeight +
          (item.textarea.offsetHeight - item.textarea.clientHeight) +
          1
        }px`;
      }
    }
  }

  // Wrapping changes with the window width, so a bubble measured at the old
  // width would keep its old (too tall) height and show blank space below the
  // text. Height-only resizes need no re-measure at all.
  let remeasureTimer = null;
  function scheduleRemeasure(delay) {
    if (remeasureTimer) window.clearTimeout(remeasureTimer);
    remeasureTimer = window.setTimeout(
      () => {
        if (closed) return;
        if (dom.messages.clientWidth === measuredWidth) return;
        autoSizeTextareas();
      },
      typeof delay === "number" ? delay : 120
    );
  }

  function renderMessages(messages) {
    dom.messages.innerHTML = "";

    if (!messages.length) {
      const empty = document.createElement("div");
      empty.className = "editor-empty";
      empty.textContent = t("history.editNoMessages", "This chat has no messages.");
      dom.messages.appendChild(empty);
      measuredWidth = -1;
      return;
    }

    // Build into a fragment first, then measure every bubble in one batched pass
    // (per-row measurement on a 50+ message chat was visibly janky).
    const fragment = document.createDocumentFragment();

    messages.forEach((message, index) => {
      const isUser = message.role === "user";
      const row = document.createElement("div");
      row.className = `editor-msg ${isUser ? "user" : "ai"}`;

      const head = document.createElement("div");
      head.className = "editor-msg-head";

      const role = document.createElement("div");
      role.className = "editor-role";
      role.textContent = isUser
        ? t("role.you", "You")
        : message.label || t("role.assistant", "Assistant");
      head.appendChild(role);

      const clearButton = document.createElement("button");
      clearButton.type = "button";
      clearButton.className = "editor-clear";
      clearButton.innerHTML =
        '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
      clearButton.title = t("history.editDelete", "Delete this message");
      clearButton.setAttribute(
        "aria-label",
        t("history.editDelete", "Delete this message")
      );
      head.appendChild(clearButton);
      row.appendChild(head);

      const textarea = document.createElement("textarea");
      textarea.className = `editor-textarea ${isUser ? "user" : "ai"}`;
      textarea.rows = 1;
      textarea.spellcheck = false;
      textarea.value =
        typeof message.content === "string"
          ? message.content
          : String(message.content || "");
      textarea.dataset.messageIndex = String(index);
      textarea.addEventListener("input", () => autoSizeTextarea(textarea));
      textarea.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          save();
        }
      });
      clearButton.addEventListener("click", () => {
        // Remove the whole message (label, bubble and text), not just the text.
        const nextRow = row.nextElementSibling;
        row.remove();
        updateCount();
        const nextTextarea =
          nextRow && nextRow.querySelector
            ? nextRow.querySelector(".editor-textarea")
            : null;
        if (nextTextarea) nextTextarea.focus();
      });
      row.appendChild(textarea);
      fragment.appendChild(row);
    });

    dom.messages.appendChild(fragment);
    autoSizeTextareas();
  }

  function updateCount() {
    const rows = dom.messages.querySelectorAll(".editor-msg").length;
    dom.count.textContent = rows
      ? `${rows} ${t("history.messages", "messages")}`
      : "";
    ensureMessagesPlaceholder();
  }

  function ensureMessagesPlaceholder() {
    const hasRows = dom.messages.querySelector(".editor-msg");
    const placeholder = dom.messages.querySelector(".editor-empty");
    if (hasRows) {
      if (placeholder) placeholder.remove();
      return;
    }
    if (placeholder) return;
    const empty = document.createElement("div");
    empty.className = "editor-empty";
    empty.textContent = t("history.editNoMessages", "This chat has no messages.");
    dom.messages.appendChild(empty);
  }

  async function load() {
    applyLanguage();
    applyTheme();
    applyTextSize();
    applyInterfaceScale();

    const params = new URLSearchParams(window.location.search);
    sessionId = params.get("session") || "";

    const sessions = await readSessions();
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) {
      setStatus(t("history.editMissing", "This chat no longer exists."), true);
      dom.save.disabled = true;
      dom.title.disabled = true;
      return;
    }

    const messages = session.messages || [];
    snapshotCount = messages.length;
    dom.title.value = session.title || "";

    // Build the DOM (slow on long chats) while resolving the zoom, then paint
    // once: the list stays invisible until it has been measured at that size.
    const firstZoom = await readPageZoom();
    const rememberedZoom = parseFloat(readLocal(LAST_ZOOM_KEY, "1"));
    const hasRememberedZoom =
      Number.isFinite(rememberedZoom) && Math.abs(rememberedZoom - 1) > 0.01;

    let assumedZoom = firstZoom;
    if (firstZoom === 1 && hasRememberedZoom) assumedZoom = rememberedZoom;
    if (assumedZoom !== null) {
      pageZoom = assumedZoom;
      rememberZoom(pageZoom);
    }

    dom.messages.classList.add("is-measuring");
    setStatus(t("history.editLoading", "Loading chat…"));
    renderMessages(messages);
    updateCount();

    applyEffectiveZoom();
    autoSizeTextareas();
    dom.messages.classList.remove("is-measuring");
    setStatus("");

    dom.title.focus();
    dom.title.select();

    // Verify the assumption once the add-on has had time to act (or not act).
    // syncPageZoom only re-measures when the zoom actually differs.
    window.setTimeout(() => syncPageZoom(), 500);
    window.setTimeout(() => syncPageZoom(), 1500);
  }

  async function save() {
    if (closed || dom.save.disabled) return;

    const session = (await readSessions()).find((item) => item.id === sessionId);
    if (!session) {
      setStatus(t("history.editMissing", "This chat no longer exists."), true);
      dom.save.disabled = true;
      return;
    }

    const stored = session.messages || [];
    if (stored.length !== snapshotCount) {
      // A reply streamed in (or the chat was trimmed elsewhere) while this
      // window was open: applying our snapshot would drop or misalign messages.
      setStatus(
        t(
          "history.editStale",
          "This chat changed while it was open for editing. Reopen it and try again."
        ),
        true
      );
      dom.save.disabled = true;
      return;
    }

    const nextMessages = [];
    for (const row of dom.messages.querySelectorAll(".editor-msg")) {
      const textarea = row.querySelector(".editor-textarea");
      const index = Number(textarea.dataset.messageIndex);
      const original = stored[index];
      if (!original) {
        // Row order no longer matches the stored snapshot.
        setStatus(
          t(
            "history.editStale",
            "This chat changed while it was open for editing. Reopen it and try again."
          ),
          true
        );
        dom.save.disabled = true;
        return;
      }
      nextMessages.push({ ...original, content: textarea.value });
    }

    const typedTitle = dom.title.value.trim();
    const derivedTitle = sessionTitleFromMessages(nextMessages);
    let titleLocked = session.titleLocked === true;
    if (!typedTitle) titleLocked = false;
    else if (typedTitle !== (session.title || "")) titleLocked = true;

    const nextSession = {
      ...session,
      title: titleLocked ? typedTitle : derivedTitle,
      messages: nextMessages,
    };
    if (titleLocked) nextSession.titleLocked = true;
    else delete nextSession.titleLocked;

    const sessions = await readSessions();
    const index = sessions.findIndex((item) => item.id === session.id);
    if (index === -1) {
      setStatus(t("history.editMissing", "This chat no longer exists."), true);
      dom.save.disabled = true;
      return;
    }
    sessions[index] = nextSession;
    await api.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions });

    setStatus(t("history.editSaved", "Saved"));
    dom.save.disabled = true;
    closed = true;
    // Let the status text paint before the window goes away.
    window.setTimeout(() => window.close(), 220);
  }

  function cancel() {
    closed = true;
    window.close();
  }

  // Remember where the user put this window so the next open reuses the bounds.
  async function saveBounds() {
    if (!api.windows || typeof api.windows.getCurrent !== "function") return;
    try {
      const win = await api.windows.getCurrent();
      if (!win || typeof win.width !== "number" || typeof win.height !== "number") {
        return;
      }
      await api.storage.local.set({
        [BOUNDS_KEY]: {
          left: win.left,
          top: win.top,
          width: win.width,
          height: win.height,
        },
      });
    } catch (error) {
      // Bounds are a convenience only.
    }
  }

  let boundsTimer = null;
  let zoomSyncTimer = null;
  window.addEventListener("resize", () => {
    scheduleRemeasure();
    // Browser/extension zoom changes fire resize; re-read it and divide it out
    // again so the text keeps matching the sidebar. Debounced because a window
    // drag emits many resize events and each check is an async tabs call.
    if (zoomSyncTimer) window.clearTimeout(zoomSyncTimer);
    zoomSyncTimer = window.setTimeout(() => syncPageZoom(), 150);
    if (boundsTimer) window.clearTimeout(boundsTimer);
    boundsTimer = window.setTimeout(saveBounds, 500);
  });
  window.addEventListener("pagehide", () => {
    saveBounds();
  });

  dom.save.addEventListener("click", save);
  dom.cancel.addEventListener("click", cancel);
  dom.title.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  });

  load().catch(() => {
    setStatus(t("history.editMissing", "This chat no longer exists."), true);
  });
})();
