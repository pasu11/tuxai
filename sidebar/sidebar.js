// TuxAI - sidebar application logic.
// Supports Local Server and Cloud API modes only.

import {
  TOOL_STORAGE_KEYS,
  getToolState,
  effectiveToolsFromState,
  isBuiltInTool,
  moveToolId,
} from "../lib/tools.js";
import { renderMarkdown } from "../lib/markdown.js";
import {
  buildFallbackChain,
  classifyFailure,
  classifyHttpFailure,
} from "../lib/fallback.js";
import {
  DEFAULT_PAGE_CHARS,
  DEFAULT_PAGE_LIMIT,
  DEFAULT_RESULT_LIMIT,
  buildToolResultBlock,
  decodeBingRedirect,
  deepseekSearch,
  fetchPageText,
  searchForTool,
  searchWebDetailed,
} from "../lib/websearch.js";

const api = typeof browser !== "undefined" ? browser : chrome;

// ---------- i18n ----------

const i18n =
  (typeof window !== "undefined" && window.TuxAIi18n) ||
  (typeof globalThis !== "undefined" && globalThis.TuxAIi18n) ||
  null;
const LANGUAGE_KEY = (i18n && i18n.LANG_KEY) || "penguin_language";
let uiLang = "en";

function resolveLang(pref) {
  if (i18n && typeof i18n.resolveLang === "function") {
    return i18n.resolveLang(pref);
  }
  return pref === "zh" ? "zh" : "en";
}

function t(key, fallback) {
  if (i18n && typeof i18n.t === "function") {
    return i18n.t(uiLang, key, fallback);
  }
  return fallback !== undefined ? fallback : key;
}

function applyLanguage(pref) {
  const value = pref === "zh" || pref === "en" ? pref : "auto";
  try {
    localStorage.setItem(LANGUAGE_KEY, value);
  } catch (error) {
    // No-op.
  }
  api.storage.local.set({ [LANGUAGE_KEY]: value }).catch(() => {});
  uiLang = resolveLang(value);
  document.documentElement.lang = uiLang === "zh" ? "zh" : "en";
  if (i18n && typeof i18n.apply === "function") {
    i18n.apply(uiLang, document);
  }
  refreshFontOptionLabels();
  if (dom.uiLanguage) dom.uiLanguage.value = value;
}

function renderAppVersion() {
  if (!dom.appVersion) return;
  try {
    const version = api.runtime.getManifest().version;
    if (version) dom.appVersion.textContent = `v ${version}`;
  } catch (error) {
    // No-op if the manifest is unavailable.
  }
}

const SERVER_TYPES = new Set(["ollama", "koboldcpp", "llamacpp", "other"]);

const SERVER_DEFAULTS = {
  ollama: { url: "http://localhost:11434", model: "" },
  koboldcpp: { url: "http://localhost:5001", model: "local-model" },
  llamacpp: { url: "http://localhost:8080", model: "local-model" },
  other: { url: "", model: "" },
};

const CLOUD_DEFAULTS = {
  deepseek: {
    kind: "openai",
    url: "https://api.deepseek.com",
    model: "deepseek-chat",
  },
  openai: {
    kind: "openai",
    url: "https://api.openai.com",
    model: "gpt-4o-mini",
  },
  anthropic: {
    kind: "anthropic",
    url: "https://api.anthropic.com",
    model: "",
  },
  gemini: {
    kind: "gemini",
    url: "https://generativelanguage.googleapis.com",
    model: "",
  },
  mistral: {
    kind: "openai",
    url: "https://api.mistral.ai",
    model: "",
  },
  cohere: {
    kind: "cohere",
    url: "https://api.cohere.com",
    model: "",
  },
};

const BUILT_IN_CLOUD_PROVIDERS = [
  "deepseek",
  "openai",
  "anthropic",
  "gemini",
  "mistral",
  "cohere",
];

const CUSTOM_CLOUD_PROVIDERS_KEY = "penguin_custom_cloud_providers";
// Custom text-to-speech endpoints are kept separate from the chat cloud
// providers: a TTS server (e.g. a local Kokoro-FastAPI) is not a chat model.
const CUSTOM_TTS_PROVIDERS_KEY = "penguin_custom_tts_providers";
// Built-in TTS provider id that reuses the Local Server tab URL.
const TTS_LOCAL_PROVIDER = "__local__";

const PENDING_KEY = "penguin_pending_run";
const NOTICE_KEY = "penguin_notice";
const QUICK_SHORTCUT_KEY = "penguin_quick_shortcut";
const QUICKTOOL_SHORTCUT_KEY = "penguin_quicktool_shortcut";
const QUICKTOOL_TOOL_KEY = "penguin_quicktool_tool";
const SELECTED_TEXT_KEY = "penguin_selected_text";
const TEXT_SIZE_KEY = "penguin_text_size";
const UI_FONT_KEY = "penguin_ui_font";
const CHAT_FONT_KEY = "penguin_chat_font";
const DEFAULT_TEXT_SIZE = 14;
const DEFAULT_FONT_STACK =
  '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const SYSTEM_FONT_PRESET = {
  stack: DEFAULT_FONT_STACK,
  label: "System default",
  system: true,
};
const PREFERRED_FONT_NAMES = [
  { name: "Noto Sans CJK SC", label: "Noto Sans CJK SC" },
  { name: "Noto Serif CJK SC", label: "Noto Serif CJK SC" },
  { name: "WenQuanYi Micro Hei", label: "WenQuanYi Micro Hei / 文泉驿微米黑" },
  { name: "Sarasa Mono SC", label: "Sarasa Mono SC / 等距更纱黑体" },
  { name: "Sarasa Mono Slab SC", label: "Sarasa Mono Slab SC" },
  { name: "JetBrains Maple Mono", label: "JetBrains Maple Mono" },
  { name: "Aileron", label: "Aileron" },
  { name: "Roboto", label: "Roboto" },
  { name: "Inter", label: "Inter" },
  { name: "Noto Sans", label: "Noto Sans" },
  { name: "Noto Serif", label: "Noto Serif" },
  { name: "Source Han Sans SC", label: "Source Han Sans SC" },
  { name: "Source Han Serif SC", label: "Source Han Serif SC" },
  { name: "DejaVu Sans", label: "DejaVu Sans" },
  { name: "DejaVu Serif", label: "DejaVu Serif" },
  { name: "Liberation Sans", label: "Liberation Sans" },
  { name: "Liberation Serif", label: "Liberation Serif" },
  { name: "Carlito", label: "Carlito" },
  { name: "Cantarell", label: "Cantarell" },
  { name: "Ubuntu", label: "Ubuntu" },
  { name: "Segoe UI", label: "Segoe UI" },
  { name: "Microsoft YaHei", label: "Microsoft YaHei / 微软雅黑" },
  { name: "PingFang SC", label: "PingFang SC / 苹方" },
  { name: "Arial", label: "Arial" },
  { name: "Helvetica", label: "Helvetica" },
  { name: "Georgia", label: "Georgia" },
  { name: "Times New Roman", label: "Times New Roman" },
  { name: "Verdana", label: "Verdana" },
  { name: "Tahoma", label: "Tahoma" },
  { name: "Trebuchet MS", label: "Trebuchet MS" },
];
const BLOCKED_FONT_NAME =
  /(emoji|symbol|dingbat|awesome|material icons|font icons|webdings|wingdings|mathjax)/i;
let fontPresets = [SYSTEM_FONT_PRESET];
const TTS_MODEL_KEY = "penguin_tts_model";
const TTS_VOICE_KEY = "penguin_tts_voice";
const TTS_URL_KEY = "penguin_tts_url";
const TTS_KEY_KEY = "penguin_tts_key";
const TTS_PROVIDER_KEY = "penguin_tts_provider";
// Per-provider TTS memory: { "<providerId>": { model, voice, urlOverride, keyOverride } }.
// Derived values (local server URL, custom endpoint URL, cloud URL/key) are
// re-filled on every provider switch; only user-edited overrides are stored.
const TTS_PROFILES_KEY = "penguin_tts_profiles";
const DEFAULT_TTS_VOICE = "alloy";
// Short sample used by the settings "Test" button.
const TTS_TEST_SENTENCE = "ok";
// Voice lists taken from the OpenAI text-to-speech docs. `tts-1` and
// `tts-1-hd` only support the legacy subset; newer models add more voices.
const TTS_VOICES_FULL = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
];
const TTS_VOICES_LEGACY = [
  "alloy",
  "ash",
  "coral",
  "echo",
  "fable",
  "onyx",
  "nova",
  "sage",
  "shimmer",
];
const CHAT_SESSIONS_KEY = "penguin_chat_sessions";
const CHAT_TABS_KEY = "penguin_chat_tabs";
// Upper bound for concurrent conversations: the new-tab button is concealed
// once 4 tabs are open.
const MAX_CHAT_TABS = 4;
const INTERFACE_SCALE_KEY = "penguin_interface_scale";
const RESTORED_MODEL_KEY = "penguin_restored_model";
const WEB_SEARCH_ENABLED_KEY = "penguin_web_search_enabled";
const WEB_SEARCH_FETCH_PAGES_KEY = "penguin_web_search_fetch_pages";
const WEB_SEARCH_NATIVE_OPENAI_KEY = "penguin_web_search_native_openai";
const WEB_SEARCH_DEEPSEEK_KEY = "penguin_web_search_deepseek";
const WEB_SEARCH_TAB_FALLBACK_KEY = "penguin_web_search_tab_fallback";
const AUTO_FALLBACK_KEY = "penguin_auto_fallback";
const MAX_SEARCH_ROUNDS = 3;

// Function tool handed to OpenAI-compatible providers. The model decides when
// to call it; the sidebar executes the search locally (keyless DuckDuckGo with
// a Bing fallback, see lib/websearch.js). The composer globe button is the
// single on/off switch and starts off.
const WEB_SEARCH_TOOL = {
  type: "function",
  function: {
    name: "web_search",
    description:
      "Search the public web for current information. Use it when the answer depends on recent events, live data, prices, versions, dates, or facts you are not confident about.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The search query in natural language, including the key entities and the current year when relevant.",
        },
      },
      required: ["query"],
    },
  },
};

const WEB_SEARCH_INSTRUCTION =
  "You have a web_search tool. Call it when the user's question depends on current, recent, or verifiable web facts, or when you are not confident. Do not call it for translation, rewriting, arithmetic, or general knowledge you already have. When you use search results, cite them as [1], [2], ...";

const WEB_SEARCH_OFF_INSTRUCTION =
  "Web search is currently turned off in this app, so you have no live web access right now. If the user asks you to search the web or needs current information, briefly say that web search is off and that they can turn it on with the globe button next to the model picker above the chat, then answer from your own knowledge if you can. Never refer to web-search settings inside other apps or websites.";

const WEB_SEARCH_UNAVAILABLE_INSTRUCTION =
  "Web search is enabled but the current model/endpoint cannot use it. If the user asks you to search the web, say that this model cannot search and suggest switching to a model that supports tools.";

const BACKUP_FORMAT_VERSION = 1;
const BACKUP_LOCAL_STORAGE_KEYS = [
  "penguin_mode",
  "penguin_server_type",
  "penguin_theme",
  "penguin_context_size",
  "penguin_text_size",
  "penguin_tts_model",
  "penguin_tts_voice",
  "penguin_tts_url",
  "penguin_tts_key",
  "penguin_tts_provider",
  "penguin_custom_tts_providers",
  "penguin_interface_scale",
  "penguin_language",
  "penguin_settings_collapsed",
  "penguin_settings_tab",
  WEB_SEARCH_ENABLED_KEY,
  WEB_SEARCH_FETCH_PAGES_KEY,
  WEB_SEARCH_NATIVE_OPENAI_KEY,
  AUTO_FALLBACK_KEY,
];

const dom = {
  themeToggle: document.getElementById("theme-toggle"),
  themeIcon: document.getElementById("theme-icon"),
  settingsToggle: document.getElementById("settings-toggle"),
  settingsPanel: document.getElementById("settings-panel"),
  backupExportBtn: document.getElementById("backup-export-btn"),
  backupImportBtn: document.getElementById("backup-import-btn"),
  backupFileInput: document.getElementById("backup-file-input"),
  historyExportBtn: document.getElementById("history-export-btn"),
  historyImportBtn: document.getElementById("history-import-btn"),
  historyFileInput: document.getElementById("history-file-input"),
  serverType: document.getElementById("server-type"),
  serverUrl: document.getElementById("server-url"),
  serverModel: document.getElementById("server-model"),
  serverModelList: document.getElementById("server-model-list"),
  serverModelManager: document.getElementById("server-model-manager"),
  serverModelCount: document.getElementById("server-model-count"),
  serverAddModelBtn: document.getElementById("server-add-model-btn"),
  serverAddModelForm: document.getElementById("server-add-model-form"),
  serverCustomModelInput: document.getElementById("server-custom-model-input"),
  serverAddModelConfirm: document.getElementById("server-add-model-confirm"),
  serverAddModelCancel: document.getElementById("server-add-model-cancel"),
  fetchModelsBtn: document.getElementById("fetch-models-btn"),
  cloudProvider: document.getElementById("cloud-provider"),
  cloudConsent: document.getElementById("cloud-consent"),
  cloudConsentGrant: document.getElementById("cloud-consent-grant"),
  cloudConsentStatus: document.getElementById("cloud-consent-status"),
  addCloudProviderBtn: document.getElementById("add-cloud-provider-btn"),
  removeCloudProviderBtn: document.getElementById("remove-cloud-provider-btn"),
  addProviderForm: document.getElementById("add-provider-form"),
  addProviderName: document.getElementById("add-provider-name"),
  addProviderUrl: document.getElementById("add-provider-url"),
  addProviderConfirm: document.getElementById("add-provider-confirm"),
  addProviderCancel: document.getElementById("add-provider-cancel"),
  cloudApiUrl: document.getElementById("cloud-api-url"),
  cloudApiKey: document.getElementById("cloud-api-key"),
  cloudModelSelect: document.getElementById("cloud-model-select"),
  cloudModelManager: document.getElementById("cloud-model-manager"),
  cloudModelCount: document.getElementById("cloud-model-count"),
  cloudAddModelBtn: document.getElementById("cloud-add-model-btn"),
  cloudAddModelForm: document.getElementById("cloud-add-model-form"),
  cloudCustomModelInput: document.getElementById("cloud-custom-model-input"),
  cloudAddModelConfirm: document.getElementById("cloud-add-model-confirm"),
  cloudAddModelCancel: document.getElementById("cloud-add-model-cancel"),
  fetchCloudModelsBtn: document.getElementById("fetch-cloud-models-btn"),
  contextSize: document.getElementById("context-size"),
  textSize: document.getElementById("text-size"),
  resetTextSize: document.getElementById("reset-text-size"),
  ttsModel: document.getElementById("tts-model"),
  ttsModelList: document.getElementById("tts-model-list"),
  ttsApplyModel: document.getElementById("tts-apply-model"),
  ttsFetch: document.getElementById("tts-fetch"),
  ttsActiveModel: document.getElementById("tts-active-model"),
  ttsProvider: document.getElementById("tts-provider"),
  ttsAddProvider: document.getElementById("add-tts-provider-btn"),
  ttsAddProviderForm: document.getElementById("add-tts-provider-form"),
  ttsAddProviderName: document.getElementById("add-tts-provider-name"),
  ttsAddProviderUrl: document.getElementById("add-tts-provider-url"),
  ttsAddProviderConfirm: document.getElementById("add-tts-provider-confirm"),
  ttsAddProviderCancel: document.getElementById("add-tts-provider-cancel"),
  ttsRemoveProvider: document.getElementById("remove-tts-provider-btn"),
  ttsUrl: document.getElementById("tts-url"),
  ttsKey: document.getElementById("tts-key"),
  ttsVoice: document.getElementById("tts-voice"),
  ttsVoiceManual: document.getElementById("tts-voice-manual"),
  ttsTestVoice: document.getElementById("tts-test-voice"),
  ttsReset: document.getElementById("tts-reset"),
  interfaceScale: document.getElementById("interface-scale"),
  resetInterfaceScale: document.getElementById("reset-interface-scale"),
  chatFont: document.getElementById("chat-font"),
  resetChatFont: document.getElementById("reset-chat-font"),
  interfaceFont: document.getElementById("interface-font"),
  resetInterfaceFont: document.getElementById("reset-interface-font"),
  quickShortcut: document.getElementById("quick-shortcut"),
  quicktoolShortcut: document.getElementById("quicktool-shortcut"),
  quicktoolTool: document.getElementById("quicktool-tool"),
  langToggle: document.getElementById("lang-toggle"),
  uiLanguage: document.getElementById("ui-language"),
  newTool: document.getElementById("new-tool"),
  resetTools: document.getElementById("reset-tools"),
  manageToolPicker: document.getElementById("manage-tool-picker"),
  manageToolTrigger: document.getElementById("manage-tool-trigger"),
  manageToolLabel: document.getElementById("manage-tool-label"),
  manageToolMenu: document.getElementById("manage-tool-menu"),
  toolOrderIcons: document.getElementById("tool-order-icons"),
  toolMoveUp: document.getElementById("tool-move-up"),
  toolMoveDown: document.getElementById("tool-move-down"),
  toolName: document.getElementById("tool-name"),
  toolModelPicker: document.getElementById("tool-model-picker"),
  toolModelTrigger: document.getElementById("tool-model-trigger"),
  toolModelLabel: document.getElementById("tool-model-label"),
  toolModelMenu: document.getElementById("tool-model-menu"),
  toolFallbackModelPicker: document.getElementById("tool-fallback-model-picker"),
  toolFallbackModelTrigger: document.getElementById("tool-fallback-model-trigger"),
  toolFallbackModelLabel: document.getElementById("tool-fallback-model-label"),
  toolFallbackModelMenu: document.getElementById("tool-fallback-model-menu"),
  toolAutoFallback: document.getElementById("tool-auto-fallback"),
  toolPrompt: document.getElementById("tool-prompt"),
  saveTool: document.getElementById("save-tool"),
  deleteTool: document.getElementById("delete-tool"),
  chat: document.getElementById("chat"),
  chatJumpStack: document.getElementById("chat-jump-stack"),
  jumpPrevUserBtn: document.getElementById("jump-prev-user-btn"),
  jumpNextUserBtn: document.getElementById("jump-next-user-btn"),
  scrollToBottomBtn: document.getElementById("scroll-to-bottom-btn"),
  chatStatus: document.getElementById("chat-status"),
  appVersion: document.getElementById("app-version"),
  messageInput: document.getElementById("message-input"),
  sendBtn: document.getElementById("send-btn"),
  selectionPanel: document.getElementById("selection-panel"),
  selectedTextPreview: document.getElementById("selected-text-preview"),
  selectionTools: document.getElementById("selection-tools"),
  clearSelection: document.getElementById("clear-selection"),
  quickModelSelect: document.getElementById("quick-model-select"),
  quickModelPicker: document.getElementById("quick-model-picker"),
  quickModelTrigger: document.getElementById("quick-model-trigger"),
  quickModelLabel: document.getElementById("quick-model-label"),
  quickModelMenu: document.getElementById("quick-model-menu"),
  attachBtn: document.getElementById("attach-btn"),
  fileInput: document.getElementById("file-input"),
  attachmentList: document.getElementById("attachment-list"),
  historyBtn: document.getElementById("history-btn"),
  findToggle: document.getElementById("find-toggle"),
  findBar: document.getElementById("find-bar"),
  findInput: document.getElementById("find-input"),
  findCount: document.getElementById("find-count"),
  findPrev: document.getElementById("find-prev"),
  findNext: document.getElementById("find-next"),
  findClose: document.getElementById("find-close"),
  newChatBtn: document.getElementById("new-chat-btn"),
  composerResize: document.getElementById("composer-resize"),
  newTabBtn: document.getElementById("new-tab-btn"),
  chatTabs: document.getElementById("chat-tabs"),
  historyPanel: document.getElementById("history-panel"),
  historyList: document.getElementById("history-list"),
  historyClose: document.getElementById("history-close"),
  historyDeleteAll: document.getElementById("history-delete-all"),
  historyEditOverlay: document.getElementById("history-edit-overlay"),
  historyEditInput: document.getElementById("history-edit-input"),
  historyEditMessages: document.getElementById("history-edit-messages"),
  historyEditSave: document.getElementById("history-edit-save"),
  historyEditCancel: document.getElementById("history-edit-cancel"),
  webSearchBtn: document.getElementById("web-search-btn"),
  webSearchFetchPages: document.getElementById("web-search-fetch-pages"),
  webSearchNativeOpenai: document.getElementById("web-search-native"),
  webSearchDeepseek: document.getElementById("web-search-deepseek"),
  webSearchTabFallback: document.getElementById("web-search-tab-fallback"),
  webSearchTest: document.getElementById("web-search-test"),
  webSearchTestStatus: document.getElementById("web-search-test-status"),
};

const state = {
  mode: localStorage.getItem("penguin_mode") || "server",
  serverType: localStorage.getItem("penguin_server_type") || "ollama",
  customCloudProviders: [],
  customTtsProviders: [],
  ttsProfiles: {},
  activeTtsProvider: "",
  pendingTtsVoice: "",
  ttsInitialized: false,
  cloudStore: {},
  modelOptions: [],
  toolState: { customTools: [], overrides: {}, deleted: [], order: [] },
  uiFont: DEFAULT_FONT_STACK,
  chatFont: DEFAULT_FONT_STACK,
  quickToolShortcut: "disabled",
  quickToolId: "",
  editingToolId: null,
  editingToolModelRef: "",
  editingToolFallbackModelRef: "",
  autoFallback: localStorage.getItem(AUTO_FALLBACK_KEY) !== "false",
  selectedText: "",
  // Multiple concurrent conversations. The active tab is projected onto
  // `state.messages` / `state.attachments` / `state.currentSessionId` below so
  // the rest of the app keeps using those names unchanged.
  tabs: [],
  activeTabId: null,
  sessions: [],
  // Session id currently being renamed in the history popup ("" when closed).
  editingSessionId: "",
  // Message count when that popup opened, so deleting rows is not mistaken for
  // the chat growing underneath us.
  editingMessageCount: 0,
  generating: false,
  abortController: null,
  lastRunKey: null,
  lastRunAt: 0,
  // Find in chat. Only the active tab is searched. `restore` holds undo
  // callbacks for the collapsed blocks the search expanded.
  find: { query: "", matches: [], index: 0, restore: [] },
  webSearch: {
    // Off by default: the composer globe button turns it on.
    enabled: localStorage.getItem(WEB_SEARCH_ENABLED_KEY) === "true",
    fetchPages: localStorage.getItem(WEB_SEARCH_FETCH_PAGES_KEY) !== "false",
    nativeOpenai: localStorage.getItem(WEB_SEARCH_NATIVE_OPENAI_KEY) !== "false",
    // DeepSeek has its own server-side search API (/v1/tools/search); use it
    // with the already stored DeepSeek key instead of fetching search pages
    // from the browser.
    deepseek: localStorage.getItem(WEB_SEARCH_DEEPSEEK_KEY) !== "false",
    // Some blockers (for example Vivaldi's tracker blocker) block search
    // requests made by extension pages. Retry in a temporary background tab
    // where the same request is a normal first-party navigation.
    tabFallback: localStorage.getItem(WEB_SEARCH_TAB_FALLBACK_KEY) !== "false",
    // Session-only: set when the endpoint rejects tool use / native search.
    toolsUnsupported: false,
    nativeUnsupported: false,
  },
};

function getActiveTab() {
  return state.tabs.find((tab) => tab.id === state.activeTabId) || null;
}

Object.defineProperty(state, "messages", {
  get() {
    const tab = getActiveTab();
    return tab ? tab.messages : [];
  },
  set(value) {
    const tab = getActiveTab();
    if (tab) tab.messages = value;
  },
});

Object.defineProperty(state, "attachments", {
  get() {
    const tab = getActiveTab();
    return tab ? tab.attachments : [];
  },
  set(value) {
    const tab = getActiveTab();
    if (tab) tab.attachments = value;
  },
});

Object.defineProperty(state, "currentSessionId", {
  get() {
    const tab = getActiveTab();
    return tab ? tab.sessionId : null;
  },
  set(value) {
    const tab = getActiveTab();
    if (tab) tab.sessionId = value;
  },
});

let uiReady = false;
let cloudFetchTimer = null;
// Auto-scroll behavior while a reply streams:
//   "top"    - follow new text until the pinned element's top edge is near the
//              top of the viewport, then stop (default). The pinned element is
//              the final answer bubble once it has text; while only reasoning
//              streams, the newest reasoning text is followed instead so the
//              stop does not happen on the reasoning bubble.
//   "bottom" - keep the newest text visible (after the ↓ button is clicked)
//   "off"    - no automatic scrolling (after the user scrolls away)
const STREAM_TOP_MARGIN = 8;
let autoScrollMode = "off";
let lastChatScrollTop = 0;
const SETTINGS_TAB_IDS = ["cloud", "local", "ui", "embedded", "tools", "misc"];
const SETTINGS_TAB_ALIASES = { chat: "ui", shortcut: "ui", sound: "embedded", search: "embedded" };
let activeSettingsTab = (() => {
  const stored = localStorage.getItem("penguin_settings_tab");
  const normalized = SETTINGS_TAB_ALIASES[stored] || stored;
  return SETTINGS_TAB_IDS.includes(normalized) ? normalized : "cloud";
})();

document.addEventListener("DOMContentLoaded", init);

window.addEventListener("beforeunload", () => {
  if (state.tabs.length) saveTabs();
});

async function init() {
  renderAppVersion();
  applyTheme(localStorage.getItem("penguin_theme") || "light");
  dom.contextSize.value = localStorage.getItem("penguin_context_size") || "8192";
  const savedTextSize = parseInt(localStorage.getItem(TEXT_SIZE_KEY), 10);
  applyTextSize(
    Number.isFinite(savedTextSize) ? savedTextSize : DEFAULT_TEXT_SIZE
  );
  initTtsSettings();
  state.customTtsProviders = await getCustomTtsProviders();
  await hydrateTtsSettingsFromStorage();
  await hydrateWebSearchSettings();
  bindWebSearchSettings();
  await hydrateAutoFallback();
  const savedInterfaceScale = parseFloat(
    localStorage.getItem(INTERFACE_SCALE_KEY)
  );
  applyInterfaceScale(
    Number.isFinite(savedInterfaceScale) ? savedInterfaceScale : 1
  );
  restoreSettingsPanelVisibility();
  bindEvents();
  restoreComposerManualHeight();
  applyLanguage(localStorage.getItem(LANGUAGE_KEY) || "auto");
  await initFontSettings();
  refreshConsentNotice();
  state.toolState = await getToolState();
  const shortcutResult = await api.storage.local.get([
    QUICK_SHORTCUT_KEY,
    QUICKTOOL_SHORTCUT_KEY,
    QUICKTOOL_TOOL_KEY,
  ]);
  const pickerShortcutRaw = shortcutResult[QUICK_SHORTCUT_KEY] || "alt";
  const quickToolShortcutRaw =
    shortcutResult[QUICKTOOL_SHORTCUT_KEY] || "disabled";
  const shortcutValues = new Set(
    Array.from(dom.quicktoolShortcut.options).map((option) => option.value)
  );
  const pickerShortcut = shortcutValues.has(pickerShortcutRaw)
    ? pickerShortcutRaw
    : "alt";
  let quickToolShortcut = shortcutValues.has(quickToolShortcutRaw)
    ? quickToolShortcutRaw
    : "disabled";
  // Defensive: never leave two active shortcuts on the same key, even if the
  // stored settings were edited by hand or came from an older backup.
  if (quickToolShortcut !== "disabled" && quickToolShortcut === pickerShortcut) {
    quickToolShortcut = "disabled";
    api.storage.local.set({ [QUICKTOOL_SHORTCUT_KEY]: quickToolShortcut });
  }
  state.quickToolShortcut = quickToolShortcut;
  state.quickToolId = String(shortcutResult[QUICKTOOL_TOOL_KEY] || "");
  dom.quickShortcut.value = pickerShortcut;
  dom.quicktoolShortcut.value = quickToolShortcut;
  renderTools();

  await restoreConnectionSettings();
  await setMode(state.mode, { skipHistory: true });
  await loadChatSessions();
  await loadTabs();
  ensureFirstTab();

  const restoredTab = getActiveTab();
  if (restoredTab && restoredTab.modelId) {
    const ok = await applyModelToConnection(restoredTab.modelId, {
      silent: true,
    });
    if (!ok) await refreshUnifiedModelSelect();
  } else {
    await refreshUnifiedModelSelect();
  }
  await loadTtsProfiles();
  await initializeTtsSettings();

  renderChatFromState();
  renderAttachmentList();
  renderTabs();
  updateSendButton();
  await processRestoredActiveModel();
  updateSendButton();

  if (!getActiveTab().messages.length) {
    appendSystemMessage(
      "Connect to a local server or cloud API, pick a tool, then start chatting."
    );
  }

  processPendingRun();
  setupPanelStateReporter();
  uiReady = true;
  processPendingSelectedText();

  if (state.mode === "cloud") {
    maybeAutoFetchCloudModels();
  }
}

function bindEvents() {
  dom.settingsToggle.addEventListener("click", toggleSettingsPanel);
  dom.themeToggle.addEventListener("click", toggleTheme);
  dom.backupExportBtn.addEventListener("click", exportSettingsBackup);
  dom.backupImportBtn.addEventListener("click", () => {
    dom.backupFileInput.click();
  });
  dom.backupFileInput.addEventListener("change", handleBackupFileImport);
  dom.historyExportBtn.addEventListener("click", exportChatHistoryBackup);
  dom.historyImportBtn.addEventListener("click", () => {
    dom.historyFileInput.click();
  });
  dom.historyFileInput.addEventListener("change", handleChatHistoryImport);
  bindSettingsTabs();
  bindSelectionTools();

  if (dom.cloudConsentGrant) {
    dom.cloudConsentGrant.addEventListener("click", grantCloudConsent);
  }

  dom.serverType.addEventListener("change", async () => {
    localStorage.setItem("penguin_server_type", dom.serverType.value);
    await applyServerDefaults();
    await refreshUnifiedModelSelect();
    syncDerivedTtsFields();
    applyTtsModel();
    if (state.mode === "server" && dom.serverUrl.value.trim()) {
      fetchServerModels({ silent: true });
    }
  });

  dom.serverUrl.addEventListener("input", () => {
    const key = `server_url_${dom.serverType.value}`;
    api.storage.local.set({ [key]: dom.serverUrl.value });
    if (dom.ttsProvider && dom.ttsProvider.value === TTS_LOCAL_PROVIDER) {
      syncLocalTtsUrl();
    }
  });

  dom.serverModel.addEventListener("input", () => {
    const key = `server_model_${dom.serverType.value}`;
    api.storage.local.set({ [key]: dom.serverModel.value });
  });

  dom.fetchModelsBtn.addEventListener("click", fetchServerModels);

  dom.serverAddModelBtn.addEventListener("click", () => {
    dom.serverAddModelForm.hidden = !dom.serverAddModelForm.hidden;
    if (!dom.serverAddModelForm.hidden) dom.serverCustomModelInput.focus();
  });
  dom.serverAddModelCancel.addEventListener("click", () => {
    dom.serverAddModelForm.hidden = true;
    dom.serverCustomModelInput.value = "";
  });
  dom.serverAddModelConfirm.addEventListener("click", () => {
    addCustomModel("server", dom.serverType.value, dom.serverCustomModelInput);
  });
  dom.serverCustomModelInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCustomModel("server", dom.serverType.value, dom.serverCustomModelInput);
    }
  });

  dom.cloudProvider.addEventListener("change", async () => {
    api.storage.local.set({ cloud_provider: dom.cloudProvider.value });
    if (cloudFetchTimer) clearTimeout(cloudFetchTimer);
    await loadCloudSettingsForProvider();
    await refreshUnifiedModelSelect();
    applyTtsModel();
  });

  dom.addCloudProviderBtn.addEventListener("click", () => {
    dom.addProviderForm.hidden = !dom.addProviderForm.hidden;
    if (!dom.addProviderForm.hidden) dom.addProviderName.focus();
  });
  dom.addProviderCancel.addEventListener("click", () => {
    dom.addProviderForm.hidden = true;
    dom.addProviderName.value = "";
    dom.addProviderUrl.value = "";
  });
  dom.addProviderConfirm.addEventListener("click", addCloudProvider);
  dom.addProviderUrl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCloudProvider();
    }
  });
  dom.addProviderName.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCloudProvider();
    }
  });
  dom.removeCloudProviderBtn.addEventListener("click", removeCloudProvider);

  dom.cloudApiUrl.addEventListener("input", () => {
    const provider = dom.cloudProvider.value;
    api.storage.local.set({ [`cloud_api_url_${provider}`]: dom.cloudApiUrl.value });
  });

  dom.cloudApiUrl.addEventListener("change", () => {
    if (dom.cloudApiKey.value.trim()) {
      fetchCloudModels({ silent: true });
    }
  });

  dom.cloudApiKey.addEventListener("input", async () => {
    const provider = dom.cloudProvider.value;
    await api.storage.local.set({
      [`cloud_api_key_${provider}`]: dom.cloudApiKey.value,
    });
    await renderCloudModelManager(provider);
    await refreshUnifiedModelSelect();

    if (cloudFetchTimer) clearTimeout(cloudFetchTimer);
    if (dom.cloudApiKey.value.trim()) {
      cloudFetchTimer = setTimeout(() => {
        cloudFetchTimer = null;
        fetchCloudModels({ silent: true });
      }, 800);
    }
  });

  dom.cloudModelSelect.addEventListener("change", () => {
    saveCloudModel();
  });

  dom.fetchCloudModelsBtn.addEventListener("click", () => {
    fetchCloudModels({ silent: false });
  });

  dom.cloudAddModelBtn.addEventListener("click", () => {
    dom.cloudAddModelForm.hidden = !dom.cloudAddModelForm.hidden;
    if (!dom.cloudAddModelForm.hidden) dom.cloudCustomModelInput.focus();
  });
  dom.cloudAddModelCancel.addEventListener("click", () => {
    dom.cloudAddModelForm.hidden = true;
    dom.cloudCustomModelInput.value = "";
  });
  dom.cloudAddModelConfirm.addEventListener("click", () => {
    addCustomModel("cloud", dom.cloudProvider.value, dom.cloudCustomModelInput);
  });
  dom.cloudCustomModelInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCustomModel("cloud", dom.cloudProvider.value, dom.cloudCustomModelInput);
    }
  });

  dom.contextSize.addEventListener("change", () => {
    localStorage.setItem("penguin_context_size", dom.contextSize.value);
  });

  dom.textSize.addEventListener("input", () => {
    const parsed = parseInt(dom.textSize.value, 10);
    if (!Number.isFinite(parsed) || parsed < 10 || parsed > 24) return;
    document.documentElement.style.setProperty("--text-size", `${parsed}px`);
    localStorage.setItem(TEXT_SIZE_KEY, String(parsed));
  });

  dom.textSize.addEventListener("change", () => {
    const parsed = parseInt(dom.textSize.value, 10);
    if (!Number.isFinite(parsed)) {
      applyTextSize(DEFAULT_TEXT_SIZE);
      localStorage.setItem(TEXT_SIZE_KEY, String(DEFAULT_TEXT_SIZE));
      return;
    }
    applyTextSize(parsed);
    localStorage.setItem(TEXT_SIZE_KEY, String(parsed));
  });

  dom.resetTextSize.addEventListener("click", () => {
    applyTextSize(DEFAULT_TEXT_SIZE);
    localStorage.setItem(TEXT_SIZE_KEY, String(DEFAULT_TEXT_SIZE));
  });

  dom.ttsModel.addEventListener("input", () => {
    saveTtsSetting(TTS_MODEL_KEY, dom.ttsModel.value.trim());
    rememberTtsModel(dom.ttsModel.value.trim());
    refreshActiveTtsModel();
  });

  dom.ttsProvider.addEventListener("change", () => {
    handleTtsProviderChange();
  });

  dom.ttsUrl.addEventListener("input", () => {
    rememberTtsEndpointFields();
    saveTtsSetting(
      TTS_URL_KEY,
      ttsUrlOverrideFor(state.activeTtsProvider) || ""
    );
    refreshActiveTtsModel();
  });

  dom.ttsUrl.addEventListener("change", () => applyTtsModel());

  dom.ttsKey.addEventListener("input", () => {
    rememberTtsEndpointFields();
    saveTtsSetting(
      TTS_KEY_KEY,
      ttsKeyOverrideFor(state.activeTtsProvider) || ""
    );
  });

  dom.ttsKey.addEventListener("change", () => applyTtsModel());

  // Pressing Enter (or clicking "Use") loads the voices for this model.
  dom.ttsModel.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    applyTtsModel();
  });

  dom.ttsApplyModel.addEventListener("click", () => applyTtsModel());

  if (dom.ttsFetch) {
    dom.ttsFetch.addEventListener("click", () => fetchTtsSettingsManually());
  }

  if (dom.ttsReset) {
    dom.ttsReset.addEventListener("click", () => resetTtsSettings());
  }

  dom.ttsVoice.addEventListener("change", () => {
    saveTtsSetting(TTS_VOICE_KEY, dom.ttsVoice.value.trim());
    rememberTtsVoice(dom.ttsVoice.value.trim());
  });

  if (dom.ttsVoiceManual) {
    dom.ttsVoiceManual.addEventListener("input", () => {
      saveTtsSetting(TTS_VOICE_KEY, dom.ttsVoiceManual.value.trim());
      rememberTtsVoice(dom.ttsVoiceManual.value.trim());
    });
  }

  bindCustomTtsProviders();

  dom.ttsTestVoice.addEventListener("click", () => {
    if (activeSpeech && activeSpeech.button === dom.ttsTestVoice) {
      stopActiveSpeech();
      return;
    }
    testTtsVoice();
  });

  dom.interfaceScale.addEventListener("change", () => {
    applyInterfaceScale(dom.interfaceScale.value);
  });

  dom.resetInterfaceScale.addEventListener("click", () => {
    applyInterfaceScale(1);
  });

  dom.chatFont.addEventListener("change", () => {
    handleFontSelectChange("chat");
  });

  dom.interfaceFont.addEventListener("change", () => {
    handleFontSelectChange("ui");
  });

  dom.resetChatFont.addEventListener("click", () => {
    resetFontSetting("chat");
  });

  dom.resetInterfaceFont.addEventListener("click", () => {
    resetFontSetting("ui");
  });

  dom.quickShortcut.addEventListener("change", () => {
    saveShortcutChoice("picker", dom.quickShortcut.value);
  });

  dom.quicktoolShortcut.addEventListener("change", () => {
    saveShortcutChoice("quick", dom.quicktoolShortcut.value);
  });

  dom.quicktoolTool.addEventListener("change", () => {
    state.quickToolId = dom.quicktoolTool.value;
    api.storage.local.set({ [QUICKTOOL_TOOL_KEY]: state.quickToolId });
  });

  if (dom.langToggle) {
    dom.langToggle.addEventListener("click", () => {
      const next = uiLang === "zh" ? "en" : "zh";
      applyLanguage(next);
      if (typeof renderTools === "function") renderTools();
      renderTtsProviderOptions();
      applyTtsModel({ persist: false });
      refreshActiveTtsModel();
    });
  }

  dom.manageToolTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleManageToolMenu();
  });
  dom.toolMoveUp.addEventListener("click", (event) => {
    event.stopPropagation();
    moveTool(-1);
  });
  dom.toolMoveDown.addEventListener("click", (event) => {
    event.stopPropagation();
    moveTool(1);
  });

  dom.newTool.addEventListener("click", startNewTool);
  dom.saveTool.addEventListener("click", saveTool);
  dom.deleteTool.addEventListener("click", deleteTool);
  dom.resetTools.addEventListener("click", resetTools);
  dom.toolModelTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleToolModelMenu("primary");
  });
  if (dom.toolFallbackModelTrigger) {
    dom.toolFallbackModelTrigger.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleToolModelMenu("fallback");
    });
  }
  if (dom.toolAutoFallback) {
    dom.toolAutoFallback.addEventListener("change", () => {
      setAutoFallback(dom.toolAutoFallback.checked);
    });
  }
  dom.newChatBtn.addEventListener("click", clearChat);
  if (dom.newTabBtn) dom.newTabBtn.addEventListener("click", newTab);
  dom.clearSelection.addEventListener("click", clearSelectedText);

  dom.quickModelSelect.addEventListener("change", () => {
    switchQuickModel(dom.quickModelSelect.value);
  });

  dom.quickModelTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleQuickModelMenu();
  });
  document.addEventListener("click", (event) => {
    if (!dom.quickModelPicker.contains(event.target)) closeQuickModelMenu();
    if (
      dom.toolModelPicker &&
      !dom.toolModelPicker.contains(event.target)
    ) {
      closeToolModelMenu("primary");
    }
    if (
      dom.toolFallbackModelPicker &&
      !dom.toolFallbackModelPicker.contains(event.target)
    ) {
      closeToolModelMenu("fallback");
    }
    if (
      dom.manageToolPicker &&
      !dom.manageToolPicker.contains(event.target)
    ) {
      closeManageToolMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;
    // Ctrl/Cmd+F is intercepted here: the browser's own find bar only covers
    // the page, never the sidebar document.
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      if (isFindOpen()) {
        dom.findInput.focus();
        dom.findInput.select();
      } else {
        openFindBar();
      }
      return;
    }
    if (
      (event.key === "F3" || (mod && !event.altKey && event.key.toLowerCase() === "g")) &&
      isFindOpen()
    ) {
      event.preventDefault();
      stepFind(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key !== "Escape") return;
    closeQuickModelMenu();
    closeToolModelMenu("primary");
    closeToolModelMenu("fallback");
    closeManageToolMenu();
    // The find bar sits on top of the chat: dismiss it before any panel behind
    // it so one Escape does not close both.
    if (isFindOpen()) {
      closeFindBar();
      return;
    }
    // Rename popup sits on top of the history panel: dismiss it first so one
    // Escape does not also close the panel behind it.
    if (!dom.historyEditOverlay.hidden) {
      closeHistoryEdit();
      return;
    }
    if (!dom.historyPanel.hidden) hideHistoryPanel();
    // Escape dismisses the selected-text bubble (clicking the space above it
    // does the same via the chat listener below).
    if (!dom.selectionPanel.hidden) clearSelectedText();
  });
  // Clicking the page or browser chrome moves focus away from this document,
  // which the document click handler cannot see; close open dropdowns on blur.
  window.addEventListener("blur", () => {
    closeQuickModelMenu();
    closeToolModelMenu("primary");
    closeToolModelMenu("fallback");
    closeManageToolMenu();
  });

  applyFileInputAccept();
  dom.attachBtn.addEventListener("click", () => {
    openAttachmentPicker();
  });

  dom.fileInput.addEventListener("change", () => handleSelectedFiles());

  dom.historyBtn.addEventListener("click", toggleHistoryPanel);
  bindFindControls();
  dom.historyClose.addEventListener("click", hideHistoryPanel);
  dom.historyDeleteAll.addEventListener("click", deleteAllSessions);

  dom.historyEditSave.addEventListener("click", () => {
    saveHistoryEdit();
  });
  dom.historyEditCancel.addEventListener("click", closeHistoryEdit);
  dom.historyEditInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveHistoryEdit();
    } else if (event.key === "Escape") {
      // Keep the history panel open: without stopPropagation the document-level
      // Escape handler would close the panel right after the popup.
      event.preventDefault();
      event.stopPropagation();
      closeHistoryEdit();
    }
  });
  // Clicking the dimmed area outside the card dismisses the popup.
  dom.historyEditOverlay.addEventListener("click", (event) => {
    if (event.target === dom.historyEditOverlay) closeHistoryEdit();
  });
  dom.historyEditOverlay.addEventListener("wheel", handleHistoryEditWheel, {
    passive: false,
  });
  initHistoryEditResize();
  initComposerResize();
  // Re-measure bubble heights when the sidebar is resized with the popup open.
  window.addEventListener("resize", () => {
    if (!dom.historyEditOverlay.hidden) autoSizeHistoryEditTextareas();
  });

  dom.messageInput.addEventListener("input", () => {
    autoResizeInput();
    updateSendButton();
    const tab = getActiveTab();
    if (tab) {
      tab.draft = dom.messageInput.value;
      scheduleTabsSave();
    }
  });

  dom.messageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!state.generating) submit();
    }
  });

  dom.sendBtn.addEventListener("click", submit);

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!uiReady) return;
    if (message && message.type === "penguin_run_tool") {
      const handled = handlePendingRun({
        toolId: message.toolId,
        text: message.text,
      });
      if (handled) api.storage.local.remove([PENDING_KEY]);
      if (sendResponse) sendResponse({ ok: handled });
    }
    if (message && message.type === "penguin_selected_text" && message.text) {
      showSelectedText(message.text);
      api.storage.local.remove([SELECTED_TEXT_KEY]);
    }
    if (message && message.type === "penguin_clear_selected_text") {
      clearSelectedText();
    }
  });

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[CHAT_SESSIONS_KEY] && uiReady) {
      applyExternalSessions(changes[CHAT_SESSIONS_KEY].newValue);
    }
    if (changes[PENDING_KEY] && changes[PENDING_KEY].newValue && uiReady) {
      const handled = handlePendingRun(changes[PENDING_KEY].newValue);
      if (handled) api.storage.local.remove([PENDING_KEY]);
    }
    if (changes[SELECTED_TEXT_KEY] && changes[SELECTED_TEXT_KEY].newValue && uiReady) {
      const payload = changes[SELECTED_TEXT_KEY].newValue;
      if (payload && payload.text) showSelectedText(payload.text);
      api.storage.local.remove([SELECTED_TEXT_KEY]);
    }
    if (changes[NOTICE_KEY]) {
      const notice = changes[NOTICE_KEY].newValue;
      if (notice && notice.message) appendSystemMessage(notice.message);
      api.storage.local.remove([NOTICE_KEY]);
    }
  });

  // Clicking the empty space above the selected-text bubble (the chat area)
  // dismisses the bubble, mirroring Escape.
  dom.chat.addEventListener("click", () => {
    if (!dom.selectionPanel.hidden) clearSelectedText();
  });

  dom.chat.addEventListener(
    "scroll",
    () => {
      // Scrolling up means the user is reading; pause auto-follow. Downward
      // movement is usually our own programmatic scroll.
      if (dom.chat.scrollTop < lastChatScrollTop - 1) autoScrollMode = "off";
      lastChatScrollTop = dom.chat.scrollTop;
      updateScrollToBottomButton();
    },
    { passive: true }
  );

  if (dom.scrollToBottomBtn) {
    dom.scrollToBottomBtn.addEventListener("click", jumpToLatest);
  }

  if (dom.jumpPrevUserBtn) {
    dom.jumpPrevUserBtn.addEventListener("click", () => jumpToUserMessage(-1));
  }
  if (dom.jumpNextUserBtn) {
    dom.jumpNextUserBtn.addEventListener("click", () => jumpToUserMessage(1));
  }
}

// ---------- Theme / settings panel ----------

function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  dom.themeIcon.innerHTML = dark
    ? '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>'
    : '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path>';
}

function applyTextSize(size) {
  let px = parseInt(size, 10);
  if (!Number.isFinite(px)) px = DEFAULT_TEXT_SIZE;
  px = Math.min(24, Math.max(10, px));

  document.documentElement.style.setProperty("--text-size", `${px}px`);
  dom.textSize.value = String(px);
}

function normalizeFontStack(value, fallback = DEFAULT_FONT_STACK) {
  let stack = typeof value === "string" ? value : "";
  stack = stack
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[;{}]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300)
    .trim();
  if (!stack || !/\p{L}/u.test(stack)) {
    return fallback;
  }
  return stack;
}

function normalizeFontName(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function fontStackForName(name) {
  const escaped = String(name || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
  return `"${escaped}", ${DEFAULT_FONT_STACK}`;
}

function firstFontFamily(stack) {
  const match = String(stack || "").match(
    /^\s*(?:"([^"]+)"|'([^']+)'|([^,]+))/
  );
  return (match && (match[1] || match[2] || match[3]) || "").trim();
}

function isFontAvailable(name) {
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const text = "mmmmmmmmmmlli";
    const escaped = String(name || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    return ["monospace", "serif", "sans-serif"].some((base) => {
      ctx.font = `72px ${base}`;
      const baseWidth = ctx.measureText(text).width;
      ctx.font = `72px "${escaped}", ${base}`;
      return Math.abs(ctx.measureText(text).width - baseWidth) > 0.1;
    });
  } catch (error) {
    return false;
  }
}

function buildFontPresets(items) {
  const installed = new Map();
  for (const item of items || []) {
    const name = String(item && item.name ? item.name : "").trim();
    if (!name) continue;
    const key = normalizeFontName(name);
    if (!key || installed.has(key)) continue;
    if (
      BLOCKED_FONT_NAME.test(name) ||
      BLOCKED_FONT_NAME.test(String(item.label || ""))
    ) {
      continue;
    }
    installed.set(key, {
      name,
      label: String(item.label || name).trim() || name,
    });
  }

  const presets = [SYSTEM_FONT_PRESET];
  const used = new Set();
  for (const preferred of PREFERRED_FONT_NAMES) {
    const key = normalizeFontName(preferred.name);
    const found = installed.get(key);
    if (!found) continue;
    used.add(key);
    presets.push({
      stack: fontStackForName(found.name),
      label: preferred.label || found.label || found.name,
    });
  }

  const rest = [...installed.entries()]
    .filter(([key]) => !used.has(key))
    .map(([, item]) => item)
    .sort((a, b) =>
      a.label.localeCompare(b.label, uiLang === "zh" ? "zh" : "en")
    );
  for (const item of rest) {
    presets.push({ stack: fontStackForName(item.name), label: item.label });
  }
  return presets;
}

async function requestFontList() {
  if (
    !api.fontSettings ||
    typeof api.fontSettings.getFontList !== "function"
  ) {
    return null;
  }

  try {
    const result = api.fontSettings.getFontList();
    if (result && typeof result.then === "function") return await result;
  } catch (error) {
    // Fall through to the callback form used by older Chrome versions.
  }

  return await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      settle(value);
    };
    const timer = setTimeout(
      () => finish(reject, new Error("Font list request timed out")),
      5000
    );

    try {
      const maybe = api.fontSettings.getFontList((list) => {
        const lastError = api.runtime && api.runtime.lastError;
        if (lastError) finish(reject, new Error(lastError.message));
        else finish(resolve, list);
      });
      if (maybe && typeof maybe.then === "function") {
        maybe.then(
          (list) => finish(resolve, list),
          (error) => finish(reject, error)
        );
      }
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function loadInstalledFonts() {
  try {
    const list = await requestFontList();
    if (Array.isArray(list) && list.length) {
      return list
        .map((item) => {
          if (typeof item === "string") return { name: item, label: item };
          const name =
            (item && (item.fontId || item.family || item.displayName)) || "";
          const label =
            (item && (item.displayName || item.family || item.fontId)) ||
            name;
          return { name: String(name).trim(), label: String(label).trim() };
        })
        .filter((item) => item.name);
    }
  } catch (error) {
    // Permission or API unavailable: fall back to candidate detection.
  }

  return PREFERRED_FONT_NAMES.filter((item) => isFontAvailable(item.name)).map(
    (item) => ({ name: item.name, label: item.label })
  );
}

async function loadFontPresets() {
  const installed = await loadInstalledFonts();
  fontPresets = buildFontPresets(installed);
}

function renderFontOptions(select) {
  if (!select) return;
  select.innerHTML = "";
  for (const preset of fontPresets) {
    const option = document.createElement("option");
    option.value = preset.stack;
    option.textContent = preset.system
      ? t("ui.fontSystem", "System default")
      : preset.label;
    select.appendChild(option);
  }
}

function fontSelectFor(kind) {
  return kind === "chat" ? dom.chatFont : dom.interfaceFont;
}

function fontPresetForStack(stack) {
  const requested = normalizeFontStack(stack);
  const direct = fontPresets.find((item) => item.stack === requested);
  if (direct) return direct;

  // Migrate stacks saved by the old fixed preset list (for example
  // "Georgia, \"Times New Roman\", serif").
  const family = normalizeFontName(firstFontFamily(requested));
  if (!family) return null;
  return (
    fontPresets.find(
      (item) =>
        !item.system &&
        normalizeFontName(firstFontFamily(item.stack)) === family
    ) || null
  );
}

function syncFontControls(kind, stack) {
  const select = fontSelectFor(kind);
  if (!select) return;
  if (!select.options.length) renderFontOptions(select);
  const preset = fontPresetForStack(stack);
  select.value = preset ? preset.stack : DEFAULT_FONT_STACK;
}

function applyFontSetting(kind, value, options = {}) {
  const { persist = true } = options;
  const preset = fontPresetForStack(value);
  const stack = preset ? preset.stack : DEFAULT_FONT_STACK;
  const property = kind === "chat" ? "--chat-font" : "--ui-font";
  const key = kind === "chat" ? CHAT_FONT_KEY : UI_FONT_KEY;

  document.documentElement.style.setProperty(property, stack);
  if (kind === "chat") state.chatFont = stack;
  else state.uiFont = stack;
  syncFontControls(kind, stack);

  if (persist) {
    try {
      localStorage.setItem(key, stack);
    } catch (error) {
      // No-op.
    }
    api.storage.local.set({ [key]: stack }).catch(() => {});
  }
}

function handleFontSelectChange(kind) {
  const select = fontSelectFor(kind);
  if (!select) return;
  applyFontSetting(kind, select.value);
}

function resetFontSetting(kind) {
  applyFontSetting(kind, DEFAULT_FONT_STACK);
}

function refreshFontOptionLabels() {
  const entries = [
    ["ui", dom.interfaceFont, state.uiFont],
    ["chat", dom.chatFont, state.chatFont],
  ];
  for (const [kind, select, stack] of entries) {
    if (!select) continue;
    renderFontOptions(select);
    syncFontControls(kind, stack || DEFAULT_FONT_STACK);
  }
}

async function initFontSettings() {
  await loadFontPresets();

  let uiStack = DEFAULT_FONT_STACK;
  let chatStack = DEFAULT_FONT_STACK;
  try {
    uiStack = normalizeFontStack(localStorage.getItem(UI_FONT_KEY));
    chatStack = normalizeFontStack(localStorage.getItem(CHAT_FONT_KEY));
  } catch (error) {
    // No-op.
  }

  renderFontOptions(dom.interfaceFont);
  renderFontOptions(dom.chatFont);
  applyFontSetting("ui", uiStack, { persist: false });
  applyFontSetting("chat", chatStack, { persist: false });

  try {
    localStorage.setItem(UI_FONT_KEY, state.uiFont);
    localStorage.setItem(CHAT_FONT_KEY, state.chatFont);
  } catch (error) {
    // No-op.
  }
  try {
    api.storage.local
      .set({ [UI_FONT_KEY]: state.uiFont, [CHAT_FONT_KEY]: state.chatFont })
      .catch(() => {});
  } catch (error) {
    // No-op.
  }
}

// Returns the supported voice list for a known TTS model, or null when the
// model is not recognized as a text-to-speech model.
function knownTtsVoices(model) {
  const name = String(model || "").trim().toLowerCase();
  if (!name) return null;
  // Only the classic tts-1 / tts-1-hd models use the smaller voice set.
  if (/(^|\/)tts-1(-hd)?$/.test(name)) return TTS_VOICES_LEGACY;
  if (/tts/.test(name)) return TTS_VOICES_FULL;
  return null;
}

// The model that will actually be used for speech: the explicit TTS model if
// set, otherwise a sensible default for the current provider. When a dedicated
// TTS endpoint is configured, default to the best OpenAI TTS model.
function effectiveTtsModel() {
  const explicit = ttsModelValue();
  if (explicit) return explicit;

  // Local/custom speech endpoints do not ship OpenAI model names; keep the
  // neutral default and let the user type the model their server expects.
  if (dom.ttsProvider && dom.ttsProvider.value) {
    const value = dom.ttsProvider.value;
    if (value === TTS_LOCAL_PROVIDER || isCustomTtsProvider(value)) {
      return "tts-1";
    }
    return defaultTtsModel(value);
  }

  // A real dedicated-endpoint override (not an auto-filled derived URL)
  // defaults to the best OpenAI TTS model.
  if (dom.ttsUrl && ttsUrlOverrideFor("")) {
    return "gpt-4o-mini-tts";
  }

  if (state.mode === "cloud") {
    const provider = dom.cloudProvider.value;
    const endpoint = cloudProviderDefaults(provider);
    const chatModel = getCloudModelValue() || endpoint.model || "";
    if (chatModel && /tts|audio/i.test(chatModel)) return chatModel;
    return defaultTtsModel(provider);
  }

  return "tts-1";
}

function setTtsVoice(value) {
  const voice = String(value || "");
  if (dom.ttsVoice) dom.ttsVoice.value = voice;
  saveTtsSetting(TTS_VOICE_KEY, voice);
}

function showTtsVoiceUnsupported(reason) {
  if (dom.ttsVoiceManual) dom.ttsVoiceManual.hidden = true;
  if (!dom.ttsVoice) return;
  dom.ttsVoice.hidden = false;
  dom.ttsVoice.innerHTML = "";
  const option = document.createElement("option");
  option.value = "";
  option.textContent = t("sound.notSupported", "TTS not supported");
  dom.ttsVoice.appendChild(option);
  dom.ttsVoice.disabled = true;
  dom.ttsVoice.title = reason || "Text-to-speech is not supported.";
}

function populateTtsVoices(voices, preferred) {
  if (!dom.ttsVoice) return;
  if (dom.ttsVoiceManual) dom.ttsVoiceManual.hidden = true;
  dom.ttsVoice.hidden = false;
  dom.ttsVoice.innerHTML = "";
  for (const voice of voices) {
    const option = document.createElement("option");
    option.value = voice;
    option.textContent = voice;
    dom.ttsVoice.appendChild(option);
  }
  dom.ttsVoice.disabled = false;
  dom.ttsVoice.title = "";

  const saved =
    preferred !== undefined
      ? String(preferred || "")
      : localStorage.getItem(TTS_VOICE_KEY) || "";
  // Custom/local servers rarely include "alloy", so fall back to the first
  // voice the endpoint actually advertises.
  const chosen = voices.includes(saved)
    ? saved
    : voices[0] || DEFAULT_TTS_VOICE;
  setTtsVoice(chosen);
  rememberTtsVoice(chosen);
}

// Shown when a local/custom endpoint exposes no voice list: let the user type
// any voice id instead of forcing the OpenAI voice set.
function showTtsVoiceManual() {
  if (dom.ttsVoiceManual) {
    dom.ttsVoiceManual.hidden = false;
    dom.ttsVoiceManual.value = localStorage.getItem(TTS_VOICE_KEY) || "";
    dom.ttsVoiceManual.disabled = false;
  }
  if (dom.ttsVoice) {
    dom.ttsVoice.hidden = true;
    dom.ttsVoice.disabled = false;
    dom.ttsVoice.title = "";
  }
}

// Builds the "TTS provider" dropdown so speech can use a different provider
// than the chat model (e.g. chat with DeepSeek, speak with OpenAI). Besides
// the cloud providers it offers a "Local server" preset (reuses the Local
// Server tab URL) and any custom OpenAI-compatible TTS endpoints the user
// added, which are kept separate from the chat providers.
function renderTtsProviderOptions(selected) {
  if (!dom.ttsProvider) return "";
  const current =
    selected !== undefined
      ? selected
      : dom.ttsProvider.value || localStorage.getItem(TTS_PROVIDER_KEY) || "";

  dom.ttsProvider.innerHTML = "";
  const sameOption = document.createElement("option");
  sameOption.value = "";
  sameOption.textContent = t("sound.sameAsChat", "Same as chat provider");
  dom.ttsProvider.appendChild(sameOption);

  const localOption = document.createElement("option");
  localOption.value = TTS_LOCAL_PROVIDER;
  localOption.textContent = t("sound.localServer", "Local server");
  dom.ttsProvider.appendChild(localOption);

  const providers = [
    ...BUILT_IN_CLOUD_PROVIDERS.map((id) => ({
      id,
      label: cloudProviderLabel(id),
    })),
    ...(state.customTtsProviders || []).map((item) => ({
      id: item.id,
      label: item.name,
    })),
  ];
  for (const provider of providers) {
    const option = document.createElement("option");
    option.value = provider.id;
    option.textContent = provider.label;
    dom.ttsProvider.appendChild(option);
  }

  const valid = ["", TTS_LOCAL_PROVIDER, ...providers.map((p) => p.id)];
  dom.ttsProvider.value = valid.includes(current) ? current : "";
  state.activeTtsProvider = dom.ttsProvider.value;
  if (dom.ttsRemoveProvider) {
    dom.ttsRemoveProvider.hidden = !isCustomTtsProvider(dom.ttsProvider.value);
  }
  return dom.ttsProvider.value;
}

// Fetch the voice ids a local/custom OpenAI-compatible endpoint advertises.
// Kokoro-FastAPI serves GET /v1/audio/voices; endpoints that do not expose it
// return null and the UI falls back to a free-text voice field.
async function fetchTtsVoices(baseUrl, headers) {
  if (!baseUrl) return null;
  try {
    const response = await fetch(`${baseUrl}/v1/audio/voices`, { headers });
    if (!response.ok) return null;
    const data = await response.json();
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data.voices)
        ? data.voices
        : Array.isArray(data.data)
          ? data.data
          : [];
    return list
      .map((voice) =>
        typeof voice === "string" ? voice : voice && (voice.id || voice.name)
      )
      .filter(Boolean);
  } catch (error) {
    return null;
  }
}

// Runs when the user clicks "Use" (or presses Enter) next to the TTS model
// field: loads the supported voices, or reports that the model has no TTS.
async function applyTtsModel(options = {}) {
  const raw = dom.ttsModel ? dom.ttsModel.value : "";
  const explicit = normalizeTtsModelName(raw);
  if (dom.ttsModel && dom.ttsModel.value !== explicit) {
    dom.ttsModel.value = explicit;
  }
  // Always persist a corrected (auto-fixed) value, even on silent reloads.
  if (options.persist !== false || raw !== explicit) {
    saveTtsSetting(TTS_MODEL_KEY, explicit);
    rememberTtsModel(explicit);
  }

  const provider = getTtsConfig();
  if (!provider.supported) {
    showTtsVoiceUnsupported(provider.reason);
    refreshSpeakButtons();
    refreshActiveTtsModel();
    return;
  }

  const model = provider.model || effectiveTtsModel();
  const preferred = localStorage.getItem(TTS_VOICE_KEY) || "";
  const providerAtStart = state.activeTtsProvider;
  if (provider.permissive) {
    // Local/custom OpenAI-compatible endpoints accept any model name, so do
    // not gate on the OpenAI voice table; ask the server for its voices first
    // (Kokoro-FastAPI serves /v1/audio/voices), fall back to the OpenAI static
    // list when the model looks like an OpenAI one, and finally to a free-text
    // voice field when the server exposes no list at all.
    const fetched = await fetchTtsVoices(provider.baseUrl, provider.headers);
    if (state.activeTtsProvider !== providerAtStart) return;
    const known = knownTtsVoices(model);
    if (fetched && fetched.length) populateTtsVoices(fetched, preferred);
    else if (known) populateTtsVoices(known, preferred);
    else showTtsVoiceManual();
    refreshSpeakButtons();
    refreshActiveTtsModel();
    return;
  }

  const voices = knownTtsVoices(model);
  if (!voices) {
    showTtsVoiceUnsupported(
      `"${model}" is not recognized as a text-to-speech model.`
    );
  } else {
    populateTtsVoices(voices, preferred);
  }
  refreshSpeakButtons();
  refreshActiveTtsModel();
}

function initTtsSettings() {
  if (dom.ttsModel) {
    dom.ttsModel.value = localStorage.getItem(TTS_MODEL_KEY) || "";
  }
  if (dom.ttsUrl) {
    dom.ttsUrl.value = localStorage.getItem(TTS_URL_KEY) || "";
  }
  if (dom.ttsKey) {
    dom.ttsKey.value = localStorage.getItem(TTS_KEY_KEY) || "";
  }
  // Voice options are filled in by applyTtsModel() once the provider settings
  // have loaded.
}

// TTS settings live in localStorage for synchronous UI reads, but the
// background worker needs them too, so mirror each change into storage.local.
function saveTtsSetting(key, value) {
  const text = String(value ?? "");
  try {
    localStorage.setItem(key, text);
  } catch (error) {
    // No-op.
  }
  api.storage.local.set({ [key]: text }).catch(() => {});
}

// Pulls TTS settings back from storage.local (e.g. after an extension update
// or a backup restore) and mirrors them into localStorage.
async function hydrateTtsSettingsFromStorage() {
  const keys = [
    TTS_MODEL_KEY,
    TTS_VOICE_KEY,
    TTS_URL_KEY,
    TTS_KEY_KEY,
    TTS_PROVIDER_KEY,
  ];
  let stored = {};
  try {
    stored = await api.storage.local.get(keys);
  } catch (error) {
    return;
  }

  const model = stored[TTS_MODEL_KEY];
  if (model !== undefined && model !== null) {
    dom.ttsModel.value = model;
    localStorage.setItem(TTS_MODEL_KEY, model);
  }
  const url = stored[TTS_URL_KEY];
  if (url !== undefined && url !== null) {
    dom.ttsUrl.value = url;
    localStorage.setItem(TTS_URL_KEY, url);
  }
  const key = stored[TTS_KEY_KEY];
  if (key !== undefined && key !== null) {
    dom.ttsKey.value = key;
    localStorage.setItem(TTS_KEY_KEY, key);
  }
  const provider = stored[TTS_PROVIDER_KEY];
  if (provider !== undefined && provider !== null) {
    localStorage.setItem(TTS_PROVIDER_KEY, provider);
  }
  const voice = stored[TTS_VOICE_KEY];
  if (voice !== undefined && voice !== null) {
    localStorage.setItem(TTS_VOICE_KEY, voice);
  }

  // Keep storage.local in sync so the background worker can read them even
  // for settings that only existed in localStorage before this update.
  saveTtsSetting(TTS_MODEL_KEY, dom.ttsModel.value || "");
  saveTtsSetting(TTS_URL_KEY, dom.ttsUrl.value || "");
  saveTtsSetting(TTS_KEY_KEY, dom.ttsKey.value || "");
  saveTtsSetting(
    TTS_VOICE_KEY,
    localStorage.getItem(TTS_VOICE_KEY) || DEFAULT_TTS_VOICE
  );
  saveTtsSetting(
    TTS_PROVIDER_KEY,
    localStorage.getItem(TTS_PROVIDER_KEY) || ""
  );
}

// ---------- Web search settings ----------

// The composer globe button is the single on/off switch. The settings tab
// only configures how search behaves once it is on.
function syncWebSearchControls() {
  if (dom.webSearchBtn) {
    dom.webSearchBtn.classList.toggle("active", state.webSearch.enabled);
    dom.webSearchBtn.setAttribute(
      "aria-pressed",
      state.webSearch.enabled ? "true" : "false"
    );
  }
  if (dom.webSearchFetchPages) {
    dom.webSearchFetchPages.checked = state.webSearch.fetchPages;
  }
  if (dom.webSearchNativeOpenai) {
    dom.webSearchNativeOpenai.checked = state.webSearch.nativeOpenai;
  }
  if (dom.webSearchDeepseek) {
    dom.webSearchDeepseek.checked = state.webSearch.deepseek;
  }
  if (dom.webSearchTabFallback) {
    dom.webSearchTabFallback.checked = state.webSearch.tabFallback;
  }
}

function saveWebSearchSetting(key, value) {
  localStorage.setItem(key, value ? "true" : "false");
  api.storage.local.set({ [key]: value }).catch(() => {});
}

function toggleWebSearch() {
  state.webSearch.enabled = !state.webSearch.enabled;
  saveWebSearchSetting(WEB_SEARCH_ENABLED_KEY, state.webSearch.enabled);
  syncWebSearchControls();
  setStatus(
    state.webSearch.enabled
      ? t("search.on", "Web search on")
      : t("search.off", "Web search off")
  );
}

async function hydrateWebSearchSettings() {
  let stored = {};
  try {
    stored = await api.storage.local.get([
      WEB_SEARCH_ENABLED_KEY,
      WEB_SEARCH_FETCH_PAGES_KEY,
      WEB_SEARCH_NATIVE_OPENAI_KEY,
      WEB_SEARCH_DEEPSEEK_KEY,
      WEB_SEARCH_TAB_FALLBACK_KEY,
    ]);
  } catch (error) {
    return;
  }
  const fields = [
    [WEB_SEARCH_ENABLED_KEY, "enabled"],
    [WEB_SEARCH_FETCH_PAGES_KEY, "fetchPages"],
    [WEB_SEARCH_NATIVE_OPENAI_KEY, "nativeOpenai"],
    [WEB_SEARCH_DEEPSEEK_KEY, "deepseek"],
    [WEB_SEARCH_TAB_FALLBACK_KEY, "tabFallback"],
  ];
  for (const [key, field] of fields) {
    if (typeof stored[key] === "boolean") {
      state.webSearch[field] = stored[key];
      localStorage.setItem(key, stored[key] ? "true" : "false");
    }
  }
  syncWebSearchControls();
}

function bindWebSearchSettings() {
  if (dom.webSearchBtn) {
    dom.webSearchBtn.addEventListener("click", toggleWebSearch);
  }

  const fields = [
    [dom.webSearchFetchPages, WEB_SEARCH_FETCH_PAGES_KEY, "fetchPages"],
    [dom.webSearchNativeOpenai, WEB_SEARCH_NATIVE_OPENAI_KEY, "nativeOpenai"],
    [dom.webSearchDeepseek, WEB_SEARCH_DEEPSEEK_KEY, "deepseek"],
    [dom.webSearchTabFallback, WEB_SEARCH_TAB_FALLBACK_KEY, "tabFallback"],
  ];
  for (const [element, key, field] of fields) {
    if (!element) continue;
    element.addEventListener("change", () => {
      state.webSearch[field] = !!element.checked;
      saveWebSearchSetting(key, !!element.checked);
    });
  }
  if (dom.webSearchTest) {
    dom.webSearchTest.addEventListener("click", testWebSearch);
  }
  syncWebSearchControls();
}

// Runs one sample search from the settings panel and reports which engine
// answered (or the exact reason each one failed). Network blocks are the most
// common cause of "web search doesn't work", so this makes them diagnosable
// without reading the browser console.
async function testWebSearch() {
  if (!dom.webSearchTest || dom.webSearchTest.disabled) return;
  const button = dom.webSearchTest;
  const status = dom.webSearchTestStatus;
  button.disabled = true;
  if (status) status.textContent = t("search.testRunning", "Testing search...");
  try {
    let outcome = null;
    const errors = [];
    const deepseekConn = deepseekSearchConnection(null);
    if (deepseekConn) {
      try {
        const results = await deepseekSearch("OpenAI", {
          apiKey: deepseekConn.apiKey,
          baseUrl: deepseekConn.baseUrl,
          maxResults: 3,
        });
        if (!results.length) {
          throw new Error("DeepSeek search returned no results");
        }
        outcome = { results, engine: "deepseek" };
      } catch (error) {
        errors.push(`deepseek: ${(error && error.message) || error}`);
      }
    }
    if (!outcome) {
      try {
        outcome = await searchWebDetailed("OpenAI", { maxResults: 3 });
      } catch (error) {
        errors.push((error && error.message) || String(error));
      }
    }
    if (!outcome && state.webSearch.tabFallback) {
      try {
        outcome = await searchViaBackgroundTab("OpenAI", { maxResults: 3 });
      } catch (error) {
        errors.push(`background tab: ${(error && error.message) || error}`);
      }
    }
    if (!outcome) throw new Error(errors.join("; ") || "Search failed");
    const first = outcome.results[0];
    const engine =
      outcome.engine === "bing-tab"
        ? "Bing (background tab)"
        : outcome.engine === "deepseek"
          ? "DeepSeek"
          : outcome.engine;
    const note = errors.length ? ` (${errors.join("; ")})` : "";
    if (status) {
      status.textContent = `${t("search.testOk", "Search works")}: ${engine} (${
        outcome.results.length
      })${first ? ` - ${first.title}` : ""}${note}`;
    }
  } catch (error) {
    if (status) {
      status.textContent = `${t("search.testFailed", "Search failed")}: ${
        (error && error.message) || error
      }`;
    }
  } finally {
    button.disabled = false;
  }
}

function applyInterfaceScale(value) {
  let scale = parseFloat(value);
  if (!Number.isFinite(scale)) scale = 1;
  scale = Math.min(1.5, Math.max(0.8, scale));

  document.documentElement.style.zoom = String(scale);
  dom.interfaceScale.value = String(scale);
  localStorage.setItem(INTERFACE_SCALE_KEY, String(scale));
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  localStorage.setItem("penguin_theme", next);
  applyTheme(next);
}

function restoreSettingsPanelVisibility() {
  const collapsed = localStorage.getItem("penguin_settings_collapsed");
  if (collapsed === "false") {
    dom.settingsPanel.hidden = false;
    document.body.classList.add("settings-open");
    hideHistoryPanel();
    switchSettingsTab(activeSettingsTab);
  }
}

function switchSettingsTab(tab) {
  if (!SETTINGS_TAB_IDS.includes(tab)) return;
  activeSettingsTab = tab;

  document.querySelectorAll(".settings-tab").forEach((button) => {
    const isActive = button.dataset.settingsTab === tab;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });

  document.querySelectorAll(".settings-page").forEach((page) => {
    page.hidden = !page.id.endsWith(`-${tab}`);
  });

  localStorage.setItem("penguin_settings_tab", tab);
}

function bindSettingsTabs() {
  document.querySelectorAll(".settings-tab").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.settingsTab;
      switchSettingsTab(tab);
      if (tab === "cloud") {
        setMode("cloud");
        // Switching to the Cloud tab is an explicit, user-initiated decision
        // to use a remote provider, so this click is a good place to ask for
        // data-collection consent (already granted -> no prompt).
        requestDataConsent()
          .catch(() => {})
          .then(() => refreshConsentNotice());
      } else if (tab === "local") setMode("server");
      else if (tab === "tools") refreshToolModelSelect();
    });
  });
}

function toggleSettingsPanel() {
  dom.settingsPanel.hidden = !dom.settingsPanel.hidden;
  document.body.classList.toggle("settings-open", !dom.settingsPanel.hidden);

  if (!dom.settingsPanel.hidden) {
    hideHistoryPanel();
    // The settings panel covers the chat area, so an open find bar would point
    // at invisible text.
    if (isFindOpen()) closeFindBar();
    switchSettingsTab(activeSettingsTab);
  }

  localStorage.setItem("penguin_settings_collapsed", String(dom.settingsPanel.hidden));
}

// ---------- Settings backup / restore ----------

function isBackupStorageKey(key) {
  const exactKeys = [
    "penguin_mode",
    "penguin_server_type",
    "cloud_provider",
    "penguin_quick_shortcut",
    "penguin_quicktool_shortcut",
    "penguin_quicktool_tool",
    "penguin_ui_font",
    "penguin_chat_font",
    "penguin_custom_cloud_providers",
    "penguin_custom_tts_providers",
    "penguin_custom_tools",
    "penguin_tool_overrides",
    "penguin_tool_deleted",
    "penguin_tool_order",
    AUTO_FALLBACK_KEY,
    // TTS settings are mirrored into storage.local so the background worker
    // can read them; they must be part of the backup too.
    "penguin_tts_model",
    "penguin_tts_voice",
    "penguin_tts_url",
    "penguin_tts_key",
    "penguin_tts_provider",
    "penguin_tts_profiles",
    "penguin_language",
    WEB_SEARCH_ENABLED_KEY,
    WEB_SEARCH_FETCH_PAGES_KEY,
    WEB_SEARCH_NATIVE_OPENAI_KEY,
  ];
  if (exactKeys.includes(key)) return true;
  if (/^server_(url|model|model_list|model_disabled|custom_models)_/.test(key)) return true;
  if (/^cloud_(api_url|api_key|model|model_list|model_disabled|custom_models)_/.test(key)) {
    return true;
  }
  return false;
}

// Chat history lives in its own backup so the settings backup stays small and
// free of conversation data. Open tabs are included as they are live chats.
const CHAT_HISTORY_STORAGE_KEYS = ["penguin_chat_sessions", "penguin_chat_tabs"];

function isChatHistoryStorageKey(key) {
  return CHAT_HISTORY_STORAGE_KEYS.includes(key);
}

function downloadBackupJson(backup, prefix) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${prefix}-${new Date()
    .toISOString()
    .replace(/[:T]/g, "-")
    .slice(0, 19)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function exportSettingsBackup() {
  try {
    const allStored = await api.storage.local.get(null);
    const storageLocal = {};
    for (const [key, value] of Object.entries(allStored)) {
      if (isBackupStorageKey(key)) storageLocal[key] = value;
    }

    const localData = {};
    for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) localData[key] = value;
    }

    const backup = {
      app: "tuxai",
      formatVersion: BACKUP_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      localStorage: localData,
      storageLocal,
      activeModel: currentQuickModelId() || "",
    };

    downloadBackupJson(backup, "tuxai-backup");

    setStatus("Settings backup exported.");
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    setStatus(`Export failed: ${message}`);
  }
}

async function handleBackupFileImport(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (
      !data ||
      data.app !== "tuxai" ||
      !data.storageLocal ||
      typeof data.storageLocal !== "object" ||
      !data.localStorage ||
      typeof data.localStorage !== "object"
    ) {
      setStatus("Invalid TuxAI backup file.");
      return;
    }

    const safeStorage = {};
    for (const [key, value] of Object.entries(data.storageLocal)) {
      if (isBackupStorageKey(key)) safeStorage[key] = value;
    }

    const currentStored = await api.storage.local.get(null);
    const removeKeys = Object.keys(currentStored).filter(
      (key) => isBackupStorageKey(key) && !(key in safeStorage)
    );
    if (removeKeys.length) {
      await api.storage.local.remove(removeKeys);
    }
    await api.storage.local.set(safeStorage);

    for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(data.localStorage, key)) {
        localStorage.setItem(key, data.localStorage[key]);
      } else {
        localStorage.removeItem(key);
      }
    }

    if (typeof data.activeModel === "string" && data.activeModel) {
      localStorage.setItem(RESTORED_MODEL_KEY, data.activeModel);
    } else {
      localStorage.removeItem(RESTORED_MODEL_KEY);
    }

    setStatus("Settings restored. Reloading...");
    setTimeout(() => location.reload(), 800);
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    setStatus(`Import failed: ${message}`);
  }
}

async function exportChatHistoryBackup() {
  try {
    const stored = await api.storage.local.get(CHAT_HISTORY_STORAGE_KEYS);
    const storageLocal = {};
    for (const [key, value] of Object.entries(stored)) {
      if (isChatHistoryStorageKey(key)) storageLocal[key] = value;
    }

    const backup = {
      app: "tuxai",
      kind: "chat-history",
      formatVersion: BACKUP_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      storageLocal,
    };

    downloadBackupJson(backup, "tuxai-chat-history");
    setStatus("Chat history exported.");
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    setStatus(`Export failed: ${message}`);
  }
}

async function handleChatHistoryImport(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (
      !data ||
      data.app !== "tuxai" ||
      !data.storageLocal ||
      typeof data.storageLocal !== "object"
    ) {
      setStatus("Invalid TuxAI chat history file.");
      return;
    }

    const safeStorage = {};
    for (const [key, value] of Object.entries(data.storageLocal)) {
      if (isChatHistoryStorageKey(key)) safeStorage[key] = value;
    }

    const currentStored = await api.storage.local.get(CHAT_HISTORY_STORAGE_KEYS);
    const removeKeys = Object.keys(currentStored).filter(
      (key) => isChatHistoryStorageKey(key) && !(key in safeStorage)
    );
    if (removeKeys.length) {
      await api.storage.local.remove(removeKeys);
    }
    await api.storage.local.set(safeStorage);

    setStatus("Chat history restored. Reloading...");
    setTimeout(() => location.reload(), 800);
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    setStatus(`Import failed: ${message}`);
  }
}

// ---------- Data collection consent ----------
// TuxAI only transmits data when the user sends a message or selected text to
// an AI endpoint. The Firefox manifest declares `personalCommunications` and
// `websiteContent` as *optional* data-collection permissions, so we must obtain
// the user's consent before the first non-local request. Once granted, Firefox
// remembers the choice, so the prompt appears at most once (and the user can
// revoke it later in about:addons).
const DATA_COLLECTION_TYPES = ["personalCommunications", "websiteContent"];

// Firefox 140+ exposes the built-in data-collection consent API. Chrome and
// older Firefox builds do not, in which case there is nothing for us to gate.
// The `browser` global only exists in Firefox (and its forks like Floorp),
// which keeps Chrome from ever receiving an unknown `data_collection`
// permission (which it would reject).
function hasDataCollectionApi() {
  return (
    typeof api !== "undefined" &&
    typeof browser !== "undefined" &&
    api.permissions &&
    typeof api.permissions.getAll === "function" &&
    typeof api.permissions.request === "function"
  );
}

async function isDataConsentGranted() {
  if (!hasDataCollectionApi()) return true;
  try {
    const perms = await api.permissions.getAll();
    // The `data_collection` key is only present when the built-in consent
    // system is available.
    if (!perms || !("data_collection" in perms)) return true;
    const granted = Array.isArray(perms.data_collection)
      ? perms.data_collection
      : [];
    return DATA_COLLECTION_TYPES.every((type) => granted.includes(type));
  } catch (error) {
    return true;
  }
}

// Starts a consent request. Firefox only accepts `permissions.request()` while
// it is still handling the user's input, so this MUST be called synchronously
// from a click/keydown handler - never after an await. Returns a promise.
function startDataConsentRequest() {
  if (!hasDataCollectionApi()) return Promise.resolve(true);
  try {
    return Promise.resolve(
      api.permissions.request({ data_collection: DATA_COLLECTION_TYPES })
    );
  } catch (error) {
    return Promise.reject(error);
  }
}

// For click handlers (Cloud settings tab, "Grant permission" button). Calls
// startDataConsentRequest() before the first await so the gesture is preserved.
async function requestDataConsent() {
  if (!hasDataCollectionApi()) return true;
  const request = startDataConsentRequest();
  try {
    return !!(await request);
  } catch (error) {
    return false;
  }
}

// Sending to the user's own machine (a local LLM server) is not data
// collection, so only remote endpoints require consent.
function isLocalEndpoint(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.endsWith(".localhost")
    );
  } catch (error) {
    return false;
  }
}

const DATA_CONSENT_REFUSED_MESSAGE =
  "TuxAI needs your permission before it can send your messages or selected " +
  "text to a cloud provider. Open Settings → Cloud Server and click " +
  "\"Grant permission\".";

async function ensureDataConsent(endpointUrl) {
  if (isLocalEndpoint(endpointUrl)) return true;
  if (!hasDataCollectionApi()) return true;
  // Start the request synchronously, before any await, so Firefox still counts
  // the click that triggered this send as the authorizing user gesture.
  const request = startDataConsentRequest();
  let granted = await isDataConsentGranted();
  if (!granted) {
    try {
      granted = !!(await request);
    } catch (error) {
      granted = false;
    }
  }
  if (granted) {
    refreshConsentNotice();
    return true;
  }
  appendSystemMessage(DATA_CONSENT_REFUSED_MESSAGE);
  return false;
}

// Recovery banner in Cloud settings: shown while consent is still missing.
async function refreshConsentNotice() {
  if (!dom.cloudConsent) return;
  if (!hasDataCollectionApi()) {
    dom.cloudConsent.hidden = true;
    return;
  }
  const granted = await isDataConsentGranted();
  dom.cloudConsent.hidden = granted;
  if (!granted && dom.cloudConsentStatus) {
    dom.cloudConsentStatus.textContent = t(
      "consent.hint",
      "Firefox asks for your consent before TuxAI can send text to a cloud provider."
    );
  }
}

async function grantCloudConsent() {
  if (!dom.cloudConsent) return;
  const ok = await requestDataConsent();
  if (dom.cloudConsentStatus) {
    dom.cloudConsentStatus.textContent = ok
      ? t("consent.granted", "Permission granted.")
      : t(
          "consent.denied",
          "Permission was not granted. You can also manage it in about:addons → Permissions and data."
        );
  }
  if (ok) dom.cloudConsent.hidden = true;
}

// ---------- Mode / connection settings ----------

async function setMode(mode, options = {}) {
  state.mode = mode;
  localStorage.setItem("penguin_mode", mode);
  api.storage.local.set({ penguin_mode: mode }).catch(() => {});

  if (mode === "server") {
    dom.serverType.value = state.serverType;
    await applyServerDefaults();
  } else {
    await loadCloudSettingsForProvider();
  }
  applyTtsModel({ persist: false });
}

async function applyServerDefaults() {
  const type = dom.serverType.value;
  state.serverType = type;
  localStorage.setItem("penguin_server_type", type);
  api.storage.local.set({ penguin_server_type: type }).catch(() => {});
  dom.serverModelList.innerHTML = "";

  const defaults = SERVER_DEFAULTS[type] || SERVER_DEFAULTS.koboldcpp;
  const keys = [`server_url_${type}`, `server_model_${type}`];
  const result = await api.storage.local.get(keys);
  dom.serverUrl.value = result[keys[0]] || defaults.url;
  dom.serverModel.value = result[keys[1]] || defaults.model;
  await renderServerModelManager(type);
}

async function fetchServerModels(options = {}) {
  const silent = !!options.silent;
  const type = dom.serverType.value;
  const baseUrl = dom.serverUrl.value.trim().replace(/\/+$/, "");
  if (!baseUrl) {
    appendSystemMessage("Enter the server endpoint URL before fetching models.");
    return;
  }

  const originalLabel = dom.fetchModelsBtn.textContent;
  dom.fetchModelsBtn.disabled = true;
  dom.fetchModelsBtn.textContent = "Fetching...";
  if (!silent) setStatus("Fetching models...");

  try {
    let models = [];
    let url;

    if (type === "ollama") {
      url = `${baseUrl}/api/tags`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} - ${await response.text()}`);
      }
      const data = await response.json();
      models = (data.models || []).map((model) => model.name).filter(Boolean);
    } else {
      url = `${baseUrl}/v1/models`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} - ${await response.text()}`);
      }
      const data = await response.json();
      models = (data.data || [])
        .map((model) => model.id || model.name)
        .filter(Boolean);
    }

    dom.serverModelList.innerHTML = "";
    for (const name of models) {
      const option = document.createElement("option");
      option.value = name;
      dom.serverModelList.appendChild(option);
    }

    await api.storage.local.set({ [`server_model_list_${type}`]: models });
    await renderServerModelManager(type);
    await refreshUnifiedModelSelect();

    if (models.length === 0) {
      if (!silent) {
        setStatus("No models returned");
        appendSystemMessage("The server returned no models.");
      }
      return;
    }

    if (!silent) {
      setStatus(`Found ${models.length} models`);
      appendSystemMessage(`Found ${models.length} model(s) from ${url}`);
    }
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    if (!silent) {
      setStatus("Fetch failed");
      appendSystemMessage(`Failed to fetch models: ${message}`);
    }
  } finally {
    dom.fetchModelsBtn.disabled = false;
    dom.fetchModelsBtn.textContent = originalLabel;
  }
}

function uniqueModels(models) {
  return [...new Set((Array.isArray(models) ? models : []).filter(Boolean))];
}

function addDeepseekChat(models) {
  const list = uniqueModels(models);
  if (
    dom.cloudProvider.value === "deepseek" &&
    !list.includes("deepseek-chat")
  ) {
    list.unshift("deepseek-chat");
  }
  return list;
}

function createModelManagerRow(model, enabled) {
  const row = document.createElement("div");
  row.className = `model-manager-row${enabled ? "" : " off"}`;

  const name = document.createElement("span");
  name.className = "model-manager-name";
  name.textContent = model;
  name.title = model;

  const label = document.createElement("label");
  label.className = "switch";
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = enabled;
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-label", `${enabled ? "Disable" : "Enable"} ${model}`);
  const track = document.createElement("span");
  track.className = "switch-track";

  label.append(toggle, track);
  row.append(name, label);
  return { row, toggle };
}

function customModelsKey(kind, id) {
  return kind === "server"
    ? `server_custom_models_${id}`
    : `cloud_custom_models_${id}`;
}

async function addCustomModel(kind, id, inputEl) {
  const model = String(inputEl.value || "").trim();
  if (!model) return;

  const key = customModelsKey(kind, id);
  const result = await api.storage.local.get([key]);
  const list = uniqueModels(result[key] || []);
  if (!list.includes(model)) {
    list.push(model);
    await api.storage.local.set({ [key]: list });
  }

  inputEl.value = "";
  if (kind === "server") {
    dom.serverAddModelForm.hidden = true;
    await renderServerModelManager(id);
  } else {
    dom.cloudAddModelForm.hidden = true;
    await renderCloudModelManager(id);
  }
  await refreshUnifiedModelSelect();
}

async function removeCustomModel(kind, id, model) {
  const key = customModelsKey(kind, id);
  const result = await api.storage.local.get([key]);
  const list = uniqueModels(result[key] || []).filter((item) => item !== model);
  await api.storage.local.set({ [key]: list });

  if (kind === "server") {
    await renderServerModelManager(id);
  } else {
    await renderCloudModelManager(id);
  }
  await refreshUnifiedModelSelect();
}

async function renderServerModelManager(type) {
  const defaults = SERVER_DEFAULTS[type] || SERVER_DEFAULTS.koboldcpp;
  const disabledKey = `server_model_disabled_${type}`;
  const customKey = `server_custom_models_${type}`;
  const result = await api.storage.local.get([
    `server_model_${type}`,
    `server_model_list_${type}`,
    customKey,
    disabledKey,
  ]);
  const fetchedModels = uniqueModels(
    result[`server_model_list_${type}`] || []
  );
  const customModels = uniqueModels(result[customKey] || []);
  const modelList = uniqueModels([...fetchedModels, ...customModels]);
  let disabled = uniqueModels(result[disabledKey] || []);
  let current = String(result[`server_model_${type}`] || defaults.model || "");

  dom.serverModelManager.innerHTML = "";
  dom.serverModelCount.textContent = "";

  if (!modelList.length) {
    const empty = document.createElement("div");
    empty.className = "model-manager-empty";
    empty.textContent = "No models yet - click Fetch or add a custom model.";
    dom.serverModelManager.appendChild(empty);
    dom.serverModel.value = current;
    return;
  }

  disabled = disabled.filter((model) => modelList.includes(model));
  const enabledModels = modelList.filter((model) => !disabled.includes(model));

  if (!modelList.includes(current) || disabled.includes(current)) {
    current = enabledModels[0] || "";
  }
  dom.serverModel.value = current;
  await api.storage.local.set({
    [`server_model_${type}`]: current,
    [disabledKey]: disabled,
  });
  dom.serverModelCount.textContent = `${enabledModels.length} of ${modelList.length} enabled`;

  for (const model of modelList) {
    const isEnabled = !disabled.includes(model);
    const { row, toggle } = createModelManagerRow(model, isEnabled);

    toggle.addEventListener("change", async () => {
      const nextDisabled = toggle.checked
        ? disabled.filter((item) => item !== model)
        : uniqueModels([...disabled, model]);

      await api.storage.local.set({ [disabledKey]: nextDisabled });

      if (!toggle.checked && current === model) {
        const remainingEnabled = modelList.filter(
          (item) => !nextDisabled.includes(item)
        );
        current = remainingEnabled[0] || "";
        dom.serverModel.value = current;
        await api.storage.local.set({ [`server_model_${type}`]: current });
      }

      await renderServerModelManager(type);
      await refreshUnifiedModelSelect();
    });

    const isCustomOnly =
      customModels.includes(model) && !fetchedModels.includes(model);
    if (isCustomOnly) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "model-manager-remove";
      removeBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
      removeBtn.title = "Remove custom model";
      removeBtn.setAttribute("aria-label", `Remove custom model ${model}`);
      removeBtn.addEventListener("click", () => {
        removeCustomModel("server", type, model);
      });
      row.appendChild(removeBtn);
    }

    dom.serverModelManager.appendChild(row);
  }
}

function syncHiddenCloudModelSelect(modelList, selected) {
  dom.cloudModelSelect.innerHTML = "";
  for (const model of modelList) {
    const option = document.createElement("option");
    option.value = model;
    option.textContent = model;
    dom.cloudModelSelect.appendChild(option);
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "No model enabled";
  dom.cloudModelSelect.appendChild(placeholder);
  dom.cloudModelSelect.value = selected || "";
  return selected || "";
}

async function getCustomCloudProviders() {
  try {
    const result = await api.storage.local.get([CUSTOM_CLOUD_PROVIDERS_KEY]);
    const list = Array.isArray(result[CUSTOM_CLOUD_PROVIDERS_KEY])
      ? result[CUSTOM_CLOUD_PROVIDERS_KEY]
      : [];
    return list.filter(
      (provider) => provider && provider.id && provider.name && provider.url
    );
  } catch (error) {
    return [];
  }
}

async function saveCustomCloudProviders(providers) {
  await api.storage.local.set({ [CUSTOM_CLOUD_PROVIDERS_KEY]: providers });
}

// ---------- Custom TTS providers ----------
// A dedicated list so a local/custom speech endpoint never shows up as a chat
// provider (and vice versa). Each entry is { id, name, url }.

async function getCustomTtsProviders() {
  try {
    const result = await api.storage.local.get([CUSTOM_TTS_PROVIDERS_KEY]);
    const list = Array.isArray(result[CUSTOM_TTS_PROVIDERS_KEY])
      ? result[CUSTOM_TTS_PROVIDERS_KEY]
      : [];
    return list.filter(
      (provider) => provider && provider.id && provider.name && provider.url
    );
  } catch (error) {
    return [];
  }
}

async function saveCustomTtsProviders(providers) {
  await api.storage.local.set({ [CUSTOM_TTS_PROVIDERS_KEY]: providers });
}

function isCustomTtsProvider(provider) {
  return (state.customTtsProviders || []).some((item) => item.id === provider);
}

// ---------- Per-provider TTS profiles ----------

function ttsProviderLabel(provider) {
  if (!provider) return t("sound.sameAsChat", "Same as chat provider");
  if (provider === TTS_LOCAL_PROVIDER) {
    return t("sound.localServer", "Local server");
  }
  const custom = (state.customTtsProviders || []).find(
    (item) => item.id === provider
  );
  if (custom) return custom.name;
  return cloudProviderLabel(provider);
}

// Endpoint implied by a provider before any user override. These are
// recomputed on every provider switch ("auto-fill every time").
function derivedTtsUrl(provider) {
  if (provider === TTS_LOCAL_PROVIDER) {
    return dom.serverUrl ? dom.serverUrl.value.trim().replace(/\/+$/, "") : "";
  }
  const custom = (state.customTtsProviders || []).find(
    (item) => item.id === provider
  );
  if (custom) return String(custom.url || "").replace(/\/+$/, "");
  const store = state.cloudStore || {};
  if (provider) {
    return String(
      store[`cloud_api_url_${provider}`] ||
        cloudProviderDefaults(provider).url ||
        ""
    ).replace(/\/+$/, "");
  }
  if (state.mode === "cloud") {
    const chatProvider = dom.cloudProvider ? dom.cloudProvider.value : "";
    return String(
      store[`cloud_api_url_${chatProvider}`] ||
        cloudProviderDefaults(chatProvider).url ||
        ""
    ).replace(/\/+$/, "");
  }
  return dom.serverUrl ? dom.serverUrl.value.trim().replace(/\/+$/, "") : "";
}

function derivedTtsKey(provider) {
  const store = state.cloudStore || {};
  if (provider === TTS_LOCAL_PROVIDER) return "";
  const custom = (state.customTtsProviders || []).find(
    (item) => item.id === provider
  );
  if (custom) return "";
  if (provider) return String(store[`cloud_api_key_${provider}`] || "").trim();
  if (state.mode === "cloud") {
    const chatProvider = dom.cloudProvider ? dom.cloudProvider.value : "";
    return String(store[`cloud_api_key_${chatProvider}`] || "").trim();
  }
  return "";
}

async function getTtsProfiles() {
  try {
    const result = await api.storage.local.get([TTS_PROFILES_KEY]);
    const profiles = result[TTS_PROFILES_KEY];
    return profiles && typeof profiles === "object" ? profiles : {};
  } catch (error) {
    return {};
  }
}

function persistTtsProfiles() {
  api.storage.local
    .set({ [TTS_PROFILES_KEY]: state.ttsProfiles || {} })
    .catch(() => {});
}

function currentTtsModelField() {
  return dom.ttsModel ? dom.ttsModel.value.trim() : "";
}

function currentTtsVoiceField() {
  const manual =
    dom.ttsVoiceManual && !dom.ttsVoiceManual.hidden
      ? dom.ttsVoiceManual.value.trim()
      : "";
  return manual || (dom.ttsVoice ? dom.ttsVoice.value.trim() : "");
}

function ttsUrlOverrideFor(provider) {
  const value = dom.ttsUrl ? dom.ttsUrl.value.trim() : "";
  return value && value !== derivedTtsUrl(provider) ? value : null;
}

function ttsKeyOverrideFor(provider) {
  const value = dom.ttsKey ? dom.ttsKey.value.trim() : "";
  return value && value !== derivedTtsKey(provider) ? value : null;
}

// Snapshot the fields into the outgoing provider's bucket before switching.
function saveActiveTtsProfile(provider = state.activeTtsProvider) {
  if (provider === undefined || provider === null) return;
  const profiles = state.ttsProfiles || (state.ttsProfiles = {});
  profiles[provider] = {
    model: currentTtsModelField(),
    voice: currentTtsVoiceField(),
    urlOverride: ttsUrlOverrideFor(provider),
    keyOverride: ttsKeyOverrideFor(provider),
  };
  persistTtsProfiles();
}

function rememberTtsModel(value) {
  const provider = state.activeTtsProvider;
  if (provider === undefined || provider === null) return;
  const profiles = state.ttsProfiles || (state.ttsProfiles = {});
  const profile = profiles[provider] || (profiles[provider] = {});
  profile.model = String(value || "");
  profile.voice = profile.voice || "";
  profile.urlOverride = ttsUrlOverrideFor(provider);
  profile.keyOverride = ttsKeyOverrideFor(provider);
  persistTtsProfiles();
}

function rememberTtsVoice(value) {
  const provider = state.activeTtsProvider;
  if (provider === undefined || provider === null) return;
  const profiles = state.ttsProfiles || (state.ttsProfiles = {});
  const profile = profiles[provider] || (profiles[provider] = {});
  profile.voice = String(value || "");
  profile.model = profile.model || "";
  persistTtsProfiles();
}

function rememberTtsEndpointFields() {
  const provider = state.activeTtsProvider;
  if (provider === undefined || provider === null) return;
  const profiles = state.ttsProfiles || (state.ttsProfiles = {});
  const profile = profiles[provider] || (profiles[provider] = {});
  profile.urlOverride = ttsUrlOverrideFor(provider);
  profile.keyOverride = ttsKeyOverrideFor(provider);
  persistTtsProfiles();
}

// Load a provider's remembered model/voice and re-derive its URL/key. The
// stored `penguin_tts_url`/`penguin_tts_key` keys hold only user overrides, so
// the background worker can keep resolving derived endpoints by itself.
function applyTtsProfile(provider) {
  const profile = (state.ttsProfiles || {})[provider] || {};
  const urlOverride = profile.urlOverride || "";
  const keyOverride = profile.keyOverride || "";
  if (dom.ttsModel) dom.ttsModel.value = profile.model || "";
  if (dom.ttsUrl) dom.ttsUrl.value = urlOverride || derivedTtsUrl(provider) || "";
  if (dom.ttsKey) dom.ttsKey.value = keyOverride || derivedTtsKey(provider) || "";
  // The voice is restored once the new provider's voice list is fetched.
  state.pendingTtsVoice = profile.voice || "";
  saveTtsSetting(TTS_MODEL_KEY, dom.ttsModel ? dom.ttsModel.value : "");
  saveTtsSetting(TTS_URL_KEY, urlOverride);
  saveTtsSetting(TTS_KEY_KEY, keyOverride);
  saveTtsSetting(TTS_VOICE_KEY, state.pendingTtsVoice);
}

// Keep non-overridden URL/key fields in sync with their live source (chat
// connection changes, Local Server URL edits, cloud key changes).
function syncDerivedTtsFields() {
  const provider = state.activeTtsProvider;
  const profile = (state.ttsProfiles || {})[provider] || {};
  if (dom.ttsUrl) {
    dom.ttsUrl.value = profile.urlOverride || derivedTtsUrl(provider) || "";
  }
  if (dom.ttsKey) {
    dom.ttsKey.value = profile.keyOverride || derivedTtsKey(provider) || "";
  }
  saveTtsSetting(TTS_URL_KEY, profile.urlOverride || "");
  saveTtsSetting(TTS_KEY_KEY, profile.keyOverride || "");
}

// First run after the update: seed the active provider's profile from the
// existing single global settings so nothing is lost.
async function loadTtsProfiles() {
  state.ttsProfiles = await getTtsProfiles();
  const active = dom.ttsProvider
    ? dom.ttsProvider.value
    : localStorage.getItem(TTS_PROVIDER_KEY) || "";
  if (!state.ttsProfiles[active]) {
    state.ttsProfiles[active] = {
      model: localStorage.getItem(TTS_MODEL_KEY) || "",
      voice: localStorage.getItem(TTS_VOICE_KEY) || "",
      urlOverride: ttsUrlOverrideFor(active),
      keyOverride: ttsKeyOverrideFor(active),
    };
    persistTtsProfiles();
  }
  state.activeTtsProvider = active;
  return active;
}

// ---------- TTS fetch helpers ----------

function populateTtsModelList(models) {
  if (!dom.ttsModelList) return;
  dom.ttsModelList.innerHTML = "";
  for (const name of models) {
    const option = document.createElement("option");
    option.value = name;
    dom.ttsModelList.appendChild(option);
  }
}

// GET /v1/models. Only ids that look like speech models are kept, so a
// server's chat/LLM model (e.g. koboldcpp's "inactive") is never suggested or
// auto-selected as the TTS model.
async function fetchTtsModels(baseUrl, headers) {
  if (!baseUrl) return null;
  try {
    const response = await fetch(`${baseUrl}/v1/models`, { headers });
    if (!response.ok) return null;
    const data = await response.json();
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data.models)
          ? data.models
          : [];
    return list
      .map((model) =>
        typeof model === "string" ? model : model && (model.id || model.name)
      )
      .filter(Boolean)
      .filter((id) => /tts|audio|speech|voice|kokoro/i.test(id));
  } catch (error) {
    return null;
  }
}

// Fetches models + voices for the active provider. `pickModel` adopts the
// first fetched model when this provider has none saved yet.
async function refreshTtsAfterProviderChange(options = {}) {
  const silent = options.silent !== false;
  const pickModel = !!options.pickModel;
  const providerAtStart = state.activeTtsProvider;
  const endpoint = resolveTtsEndpoint();
  if (!endpoint.ok) {
    showTtsVoiceUnsupported(endpoint.reason);
    refreshSpeakButtons();
    refreshActiveTtsModel();
    if (!silent) {
      setStatus("Fetch failed");
      appendSystemMessage(endpoint.reason);
    }
    return { ok: false, reason: endpoint.reason };
  }

  const [models, voices] = await Promise.all([
    fetchTtsModels(endpoint.baseUrl, endpoint.headers),
    fetchTtsVoices(endpoint.baseUrl, endpoint.headers),
  ]);

  // The user switched provider again while this fetch was in flight.
  if (state.activeTtsProvider !== providerAtStart) {
    return { ok: false, stale: true };
  }

  if (models) populateTtsModelList(models);

  if (pickModel && models && models.length && !currentTtsModelField()) {
    // `models` already contains only speech-looking ids; for strict providers
    // still require a model the OpenAI voice table recognizes.
    const candidate = endpoint.permissive
      ? models[0]
      : models.find((name) => knownTtsVoices(name));
    if (candidate) {
      if (dom.ttsModel) dom.ttsModel.value = candidate;
      saveTtsSetting(TTS_MODEL_KEY, candidate);
      rememberTtsModel(candidate);
    }
  }

  const preferred = state.pendingTtsVoice || "";
  state.pendingTtsVoice = "";
  const model = effectiveTtsModel();
  const known = knownTtsVoices(model);
  if (voices && voices.length) populateTtsVoices(voices, preferred);
  else if (known) populateTtsVoices(known, preferred);
  else if (endpoint.permissive) showTtsVoiceManual();
  else {
    showTtsVoiceUnsupported(
      `"${model}" is not recognized as a text-to-speech model.`
    );
  }

  refreshSpeakButtons();
  refreshActiveTtsModel();

  if (!silent) {
    if (!models && !voices) {
      setStatus("Fetch failed");
      appendSystemMessage(
        `Failed to fetch TTS models/voices from ${endpoint.baseUrl}.`
      );
    } else {
      const modelCount = models ? models.length : 0;
      const voiceCount = voices ? voices.length : 0;
      setStatus(`Found ${modelCount} model(s)`);
      appendSystemMessage(
        `Found ${modelCount} TTS model(s) and ${voiceCount} voice(s).`
      );
    }
  }
  return { ok: true, models, voices };
}

// Provider switch: remember the old provider, restore the new one, then
// auto-fetch its model/voice lists.
async function handleTtsProviderChange() {
  const next = dom.ttsProvider ? dom.ttsProvider.value : "";
  const previous = state.activeTtsProvider;
  if (previous !== next) {
    saveActiveTtsProfile(previous);
    state.activeTtsProvider = next;
    applyTtsProfile(next);
  }
  saveTtsSetting(TTS_PROVIDER_KEY, next);
  if (dom.ttsRemoveProvider) {
    dom.ttsRemoveProvider.hidden = !isCustomTtsProvider(next);
  }
  await refreshTtsAfterProviderChange({ pickModel: true, silent: true });
}

async function fetchTtsSettingsManually() {
  if (!dom.ttsFetch) return;
  const originalLabel = dom.ttsFetch.textContent;
  dom.ttsFetch.disabled = true;
  dom.ttsFetch.textContent = t("sound.fetching", "Fetching...");
  setStatus("Fetching TTS models and voices...");
  try {
    await refreshTtsAfterProviderChange({ pickModel: true, silent: false });
  } finally {
    dom.ttsFetch.disabled = false;
    dom.ttsFetch.textContent = originalLabel;
  }
}

// Clears model/URL/voice for the current provider (the provider selection and
// the API key are kept). Re-derives the URL from the provider and forgets this
// provider's remembered model/voice/URL.
async function resetTtsSettings() {
  const provider = state.activeTtsProvider;
  const keyOverride = ttsKeyOverrideFor(provider);
  const profiles = state.ttsProfiles || (state.ttsProfiles = {});
  profiles[provider] = {
    model: "",
    voice: "",
    urlOverride: null,
    keyOverride,
  };
  persistTtsProfiles();

  if (dom.ttsModel) dom.ttsModel.value = "";
  if (dom.ttsUrl) dom.ttsUrl.value = derivedTtsUrl(provider) || "";
  if (dom.ttsVoice) {
    dom.ttsVoice.innerHTML = "";
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "";
    dom.ttsVoice.appendChild(option);
    dom.ttsVoice.value = "";
    dom.ttsVoice.disabled = false;
    dom.ttsVoice.title = "";
  }
  if (dom.ttsVoiceManual) {
    dom.ttsVoiceManual.value = "";
    dom.ttsVoiceManual.hidden = true;
  }
  if (dom.ttsModelList) dom.ttsModelList.innerHTML = "";
  state.pendingTtsVoice = "";

  saveTtsSetting(TTS_MODEL_KEY, "");
  saveTtsSetting(TTS_URL_KEY, "");
  saveTtsSetting(TTS_VOICE_KEY, "");

  refreshSpeakButtons();
  refreshActiveTtsModel();
  appendSystemMessage("Text-to-speech settings reset (API key kept).");
}

// Runs once after the settings have loaded: apply the stored provider and
// auto-fetch its models/voices.
async function initializeTtsSettings() {
  if (state.ttsInitialized) return;
  state.ttsInitialized = true;
  renderTtsProviderOptions();
  state.activeTtsProvider = dom.ttsProvider ? dom.ttsProvider.value : "";
  applyTtsProfile(state.activeTtsProvider);
  await refreshTtsAfterProviderChange({ pickModel: true, silent: true });
}

// ---------- Active TTS model indicator ----------

function refreshActiveTtsModel() {
  if (!dom.ttsActiveModel) return;
  const config = getTtsConfig();
  const label = t("sound.activeModel", "Active TTS model");
  if (!config.supported) {
    dom.ttsActiveModel.textContent = `${label}: —`;
    return;
  }
  const providerLabel = ttsProviderLabel(
    dom.ttsProvider ? dom.ttsProvider.value : ""
  );
  dom.ttsActiveModel.textContent = `${label}: ${config.model}${
    providerLabel ? ` · ${providerLabel}` : ""
  }`;
}

// On-screen "now reading" indicator, shown while audio plays.
let activeTtsLabel = null;
function showTtsNowPlaying(model) {
  hideTtsNowPlaying();
  const text = String(model || "").trim();
  if (!text) return;
  const label = document.createElement("div");
  label.className = "tts-now-playing";
  label.textContent = `${t("msg.readingWith", "Reading with")} ${text}`;
  document.body.appendChild(label);
  activeTtsLabel = label;
}

function hideTtsNowPlaying() {
  if (!activeTtsLabel) return;
  activeTtsLabel.remove();
  activeTtsLabel = null;
}

// Copy the Local Server tab URL into the TTS override field (the "Local
// server" preset). Kept in sync while the preset is selected, unless the user
// typed their own override.
function syncLocalTtsUrl() {
  if (!dom.ttsUrl || !dom.serverUrl) return;
  const profile = (state.ttsProfiles || {})[state.activeTtsProvider] || {};
  if (profile.urlOverride) return;
  const url = dom.serverUrl.value.trim().replace(/\/+$/, "");
  dom.ttsUrl.value = url;
  saveTtsSetting(TTS_URL_KEY, "");
  refreshActiveTtsModel();
}

function bindCustomTtsProviders() {
  if (dom.ttsAddProvider && dom.ttsAddProviderForm) {
    dom.ttsAddProvider.addEventListener("click", () => {
      dom.ttsAddProviderForm.hidden = !dom.ttsAddProviderForm.hidden;
      if (!dom.ttsAddProviderForm.hidden && dom.ttsAddProviderName) {
        dom.ttsAddProviderName.focus();
      }
    });
  }
  const submitOnEnter = (element) => {
    if (!element) return;
    element.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      addCustomTtsProvider();
    });
  };
  submitOnEnter(dom.ttsAddProviderName);
  submitOnEnter(dom.ttsAddProviderUrl);
  if (dom.ttsAddProviderConfirm) {
    dom.ttsAddProviderConfirm.addEventListener("click", addCustomTtsProvider);
  }
  if (dom.ttsAddProviderCancel && dom.ttsAddProviderForm) {
    dom.ttsAddProviderCancel.addEventListener("click", () => {
      dom.ttsAddProviderForm.hidden = true;
      if (dom.ttsAddProviderName) dom.ttsAddProviderName.value = "";
      if (dom.ttsAddProviderUrl) dom.ttsAddProviderUrl.value = "";
    });
  }
  if (dom.ttsRemoveProvider) {
    dom.ttsRemoveProvider.addEventListener("click", removeCustomTtsProvider);
  }
}

async function addCustomTtsProvider() {
  const name = dom.ttsAddProviderName ? dom.ttsAddProviderName.value.trim() : "";
  const url = dom.ttsAddProviderUrl
    ? dom.ttsAddProviderUrl.value.trim().replace(/\/+$/, "")
    : "";
  if (!name || !url) {
    appendSystemMessage("Enter both a provider name and a server URL.");
    return;
  }

  const providers = await getCustomTtsProviders();
  if (providers.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
    appendSystemMessage(`A TTS provider named "${name}" already exists.`);
    return;
  }

  const id = `tts_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  providers.push({ id, name, url });
  await saveCustomTtsProviders(providers);
  state.customTtsProviders = providers;

  if (dom.ttsAddProviderForm) dom.ttsAddProviderForm.hidden = true;
  if (dom.ttsAddProviderName) dom.ttsAddProviderName.value = "";
  if (dom.ttsAddProviderUrl) dom.ttsAddProviderUrl.value = "";

  renderTtsProviderOptions(id);
  saveTtsSetting(TTS_PROVIDER_KEY, id);
  state.activeTtsProvider = id;
  state.ttsProfiles[id] = {
    model: "",
    voice: "",
    urlOverride: null,
    keyOverride: null,
  };
  applyTtsProfile(id);
  await refreshTtsAfterProviderChange({ pickModel: true, silent: true });
}

async function removeCustomTtsProvider() {
  const provider = dom.ttsProvider ? dom.ttsProvider.value : "";
  if (!isCustomTtsProvider(provider)) return;

  const providers = await getCustomTtsProviders();
  const removed = providers.find((item) => item.id === provider);
  const remaining = providers.filter((item) => item.id !== provider);
  await saveCustomTtsProviders(remaining);
  state.customTtsProviders = remaining;

  if (removed) {
    appendSystemMessage(`Removed TTS provider "${removed.name}".`);
  }
  renderTtsProviderOptions("");
  saveTtsSetting(TTS_PROVIDER_KEY, "");
  state.activeTtsProvider = "";
  applyTtsProfile("");
  await refreshTtsAfterProviderChange({ pickModel: true, silent: true });
}

function isBuiltInCloudProvider(provider) {
  return BUILT_IN_CLOUD_PROVIDERS.includes(provider);
}

function cloudProviderDefaults(provider) {
  if (BUILT_IN_CLOUD_PROVIDERS.includes(provider)) {
    return CLOUD_DEFAULTS[provider];
  }
  const custom = (state.customCloudProviders || []).find(
    (item) => item.id === provider
  );
  return custom
    ? { kind: "openai", url: custom.url || "", model: "" }
    : { kind: "openai", url: "", model: "" };
}

function cloudProviderKind(provider) {
  return cloudProviderDefaults(provider).kind || "openai";
}

function renderCloudProviderOptions(selectedProvider) {
  dom.cloudProvider.innerHTML = "";

  const providers = [
    ...BUILT_IN_CLOUD_PROVIDERS.map((id) => ({
      id,
      label: cloudProviderLabel(id),
    })),
    ...(state.customCloudProviders || []).map((item) => ({
      id: item.id,
      label: item.name,
    })),
  ];

  for (const provider of providers) {
    const option = document.createElement("option");
    option.value = provider.id;
    option.textContent = provider.label;
    dom.cloudProvider.appendChild(option);
  }

  const current =
    selectedProvider && providers.some((item) => item.id === selectedProvider)
      ? selectedProvider
      : providers.length
        ? providers[0].id
        : "deepseek";
  dom.cloudProvider.value = current;
  dom.removeCloudProviderBtn.hidden = isBuiltInCloudProvider(current);
  return current;
}

async function addCloudProvider() {
  const name = dom.addProviderName.value.trim();
  const url = dom.addProviderUrl.value.trim().replace(/\/+$/, "");
  if (!name || !url) {
    appendSystemMessage("Enter both a server name and an API URL.");
    return;
  }

  const customProviders = await getCustomCloudProviders();
  const lowerName = name.toLowerCase();
  const isBuiltInName = BUILT_IN_CLOUD_PROVIDERS.some(
    (id) => cloudProviderLabel(id).toLowerCase() === lowerName
  );
  if (
    isBuiltInName ||
    customProviders.some((item) => item.name.toLowerCase() === lowerName)
  ) {
    appendSystemMessage(`A server named "${name}" already exists.`);
    return;
  }

  const id = `custom_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const provider = { id, name, url };
  customProviders.push(provider);
  await saveCustomCloudProviders(customProviders);
  state.customCloudProviders = customProviders;

  await api.storage.local.set({
    cloud_provider: id,
    [`cloud_api_url_${id}`]: url,
    [`cloud_model_${id}`]: "",
  });

  dom.addProviderName.value = "";
  dom.addProviderUrl.value = "";
  dom.addProviderForm.hidden = true;
  await loadCloudSettingsForProvider();
  await refreshUnifiedModelSelect();
}

async function removeCloudProvider() {
  const provider = dom.cloudProvider.value;
  if (isBuiltInCloudProvider(provider)) return;

  const customProviders = await getCustomCloudProviders();
  const removed = customProviders.find((item) => item.id === provider);
  const remaining = customProviders.filter((item) => item.id !== provider);
  await saveCustomCloudProviders(remaining);
  state.customCloudProviders = remaining;

  await api.storage.local.remove([
    `cloud_api_url_${provider}`,
    `cloud_api_key_${provider}`,
    `cloud_model_${provider}`,
    `cloud_model_list_${provider}`,
    `cloud_model_disabled_${provider}`,
    `cloud_custom_models_${provider}`,
  ]);

  if (removed) {
    appendSystemMessage(`Removed custom server "${removed.name}".`);
  }
  await api.storage.local.set({ cloud_provider: "deepseek" });
  await loadCloudSettingsForProvider();
  await refreshUnifiedModelSelect();
}

async function renderCloudModelManager(provider) {
  const defaults = cloudProviderDefaults(provider);
  const disabledKey = `cloud_model_disabled_${provider}`;
  const customKey = `cloud_custom_models_${provider}`;
  const result = await api.storage.local.get([
    `cloud_api_key_${provider}`,
    `cloud_model_${provider}`,
    `cloud_model_list_${provider}`,
    customKey,
    disabledKey,
  ]);
  let fetchedModels = uniqueModels(
    result[`cloud_model_list_${provider}`] || []
  );
  const customModels = uniqueModels(result[customKey] || []);
  let disabled = uniqueModels(result[disabledKey] || []);
  let current = String(result[`cloud_model_${provider}`] || defaults.model || "");

  // DeepSeek always exposes deepseek-chat once DeepSeek is connected.
  const apiKey = String(result[`cloud_api_key_${provider}`] || "").trim();
  if (
    provider === "deepseek" &&
    apiKey &&
    !fetchedModels.includes("deepseek-chat")
  ) {
    fetchedModels.unshift("deepseek-chat");
  }
  const modelList = uniqueModels([...fetchedModels, ...customModels]);

  dom.cloudModelManager.innerHTML = "";
  dom.cloudModelCount.textContent = "";

  if (!modelList.length) {
    const empty = document.createElement("div");
    empty.className = "model-manager-empty";
    empty.textContent = "No models yet - click Fetch or add a custom model.";
    dom.cloudModelManager.appendChild(empty);
    syncHiddenCloudModelSelect([], "");
    return;
  }

  disabled = disabled.filter((model) => modelList.includes(model));
  const enabledModels = modelList.filter((model) => !disabled.includes(model));

  if (
    !modelList.includes(current) ||
    disabled.includes(current) ||
    !enabledModels.includes(current)
  ) {
    current = enabledModels[0] || "";
  }

  syncHiddenCloudModelSelect(modelList, current);
  await api.storage.local.set({
    [`cloud_model_${provider}`]: current,
    [disabledKey]: disabled,
  });
  dom.cloudModelCount.textContent = `${enabledModels.length} of ${modelList.length} enabled`;

  for (const model of modelList) {
    const isEnabled = !disabled.includes(model);
    const { row, toggle } = createModelManagerRow(model, isEnabled);

    toggle.addEventListener("change", async () => {
      const nextDisabled = toggle.checked
        ? disabled.filter((item) => item !== model)
        : uniqueModels([...disabled, model]);

      await api.storage.local.set({ [disabledKey]: nextDisabled });

      if (!toggle.checked && current === model) {
        const remainingEnabled = modelList.filter(
          (item) => !nextDisabled.includes(item)
        );
        current = remainingEnabled[0] || "";
        syncHiddenCloudModelSelect(modelList, current);
        await api.storage.local.set({ [`cloud_model_${provider}`]: current });
      }

      await renderCloudModelManager(provider);
      await refreshUnifiedModelSelect();
    });

    const isCustomOnly =
      customModels.includes(model) && !fetchedModels.includes(model);
    if (isCustomOnly) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "model-manager-remove";
      removeBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
      removeBtn.title = "Remove custom model";
      removeBtn.setAttribute("aria-label", `Remove custom model ${model}`);
      removeBtn.addEventListener("click", () => {
        removeCustomModel("cloud", provider, model);
      });
      row.appendChild(removeBtn);
    }

    dom.cloudModelManager.appendChild(row);
  }
}

function renderCloudModelOptions(models, preferredModel) {
  const list = uniqueModels(models);
  dom.cloudModelSelect.innerHTML = "";

  if (!list.length) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "No models yet - click Fetch";
    dom.cloudModelSelect.appendChild(placeholder);
    dom.cloudModelSelect.value = "";
    return "";
  }

  for (const model of list) {
    const option = document.createElement("option");
    option.value = model;
    option.textContent = model;
    dom.cloudModelSelect.appendChild(option);
  }

  const selected =
    preferredModel && list.includes(preferredModel)
      ? preferredModel
      : list[0];
  dom.cloudModelSelect.value = selected;
  return selected;
}

function getCloudModelValue() {
  return dom.cloudModelSelect.value;
}

function saveCloudModel() {
  const provider = dom.cloudProvider.value;
  api.storage.local.set({
    [`cloud_model_${provider}`]: getCloudModelValue(),
  });
}

async function storeCloudModelList(provider, models) {
  try {
    await api.storage.local.set({
      [`cloud_model_list_${provider}`]: uniqueModels(models),
    });
  } catch (error) {
    // No-op.
  }
}

function maybeAutoFetchCloudModels() {
  if (state.mode !== "cloud" || !uiReady) return;
  if (!dom.cloudApiKey.value.trim()) return;
  fetchCloudModels({ silent: true });
}

async function loadCloudSettingsForProvider() {
  const requested = dom.cloudProvider.value || "deepseek";
  state.customCloudProviders = await getCustomCloudProviders();

  const savedResult = await api.storage.local.get(["cloud_provider"]);
  const savedProvider = savedResult.cloud_provider || requested || "deepseek";
  const provider = renderCloudProviderOptions(savedProvider);
  if (savedProvider !== provider) {
    await api.storage.local.set({ cloud_provider: provider });
  }

  const result = await api.storage.local.get([
    `cloud_api_url_${provider}`,
    `cloud_api_key_${provider}`,
    `cloud_model_${provider}`,
    `cloud_model_list_${provider}`,
    `cloud_model_disabled_${provider}`,
  ]);

  const defaults = cloudProviderDefaults(provider);
  dom.cloudApiUrl.value = result[`cloud_api_url_${provider}`] || defaults.url;
  dom.cloudApiKey.value = result[`cloud_api_key_${provider}`] || "";

  await renderCloudModelManager(provider);

  const cloudSettingsVisible =
    !dom.settingsPanel.hidden && activeSettingsTab === "cloud";
  if (
    uiReady &&
    dom.cloudApiKey.value.trim() &&
    (state.mode === "cloud" || cloudSettingsVisible)
  ) {
    fetchCloudModels({ silent: true });
  }
}

async function fetchCloudModels(options = {}) {
  const silent = !!options.silent;
  const provider = dom.cloudProvider.value;
  const baseUrl = dom.cloudApiUrl.value.trim().replace(/\/+$/, "");

  if (!baseUrl) {
    if (!silent) {
      appendSystemMessage("Enter the cloud API URL before fetching models.");
    }
    return;
  }

  const apiKey = dom.cloudApiKey.value.trim();
  const originalLabel = dom.fetchCloudModelsBtn.textContent;
  dom.fetchCloudModelsBtn.disabled = true;
  dom.fetchCloudModelsBtn.textContent = "Fetching...";
  if (!silent) setStatus("Fetching models...");

  try {
    const kind = cloudProviderKind(provider);
    const headers = { "Content-Type": "application/json" };
    let url;
    let fetchedModels = [];

    if (kind === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      url = `${baseUrl}/v1/models`;
    } else if (kind === "gemini") {
      url = `${baseUrl}/v1beta/models?key=${encodeURIComponent(apiKey)}`;
    } else {
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      url = `${baseUrl}/v1/models`;
    }

    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} - ${await response.text()}`);
    }

    const data = await response.json();
    if (kind === "gemini") {
      fetchedModels = (data.models || [])
        .map((model) => String(model.name || "").replace(/^models\//, ""))
        .filter(Boolean);
    } else if (kind === "cohere") {
      fetchedModels = (data.models || [])
        .map((model) => model.name || model.id)
        .filter(Boolean);
    } else if (kind === "anthropic") {
      const modelList = Array.isArray(data.data)
        ? data.data
        : Array.isArray(data.models)
          ? data.models
          : [];
      fetchedModels = modelList
        .map((model) => model.id || model.name)
        .filter(Boolean);
    } else {
      fetchedModels = (data.data || [])
        .map((model) => model.id || model.name)
        .filter(Boolean);
    }

    const mergedList = addDeepseekChat(fetchedModels);
    await storeCloudModelList(provider, mergedList);

    await renderCloudModelManager(provider);
    await refreshUnifiedModelSelect();

    if (!silent) {
      setStatus(`Found ${fetchedModels.length} models`);
      appendSystemMessage(
        `Found ${fetchedModels.length} model(s) from ${baseUrl}/v1/models`
      );
    }
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    if (!silent) {
      setStatus("Fetch failed");
      appendSystemMessage(`Failed to fetch models: ${message}`);
    }
  } finally {
    dom.fetchCloudModelsBtn.disabled = false;
    dom.fetchCloudModelsBtn.textContent = originalLabel;
  }
}

async function restoreConnectionSettings() {
  const savedServerType =
    localStorage.getItem("penguin_server_type") || "ollama";
  state.serverType = SERVER_TYPES.has(savedServerType)
    ? savedServerType
    : "ollama";
  dom.serverType.value = state.serverType;
  applyServerDefaults();

  const cloudResult = await api.storage.local.get(["cloud_provider"]);
  const provider = cloudResult.cloud_provider || "deepseek";
  dom.cloudProvider.value = provider;
  await loadCloudSettingsForProvider();
}

// ---------- Tools ----------

function effectiveTools() {
  return effectiveToolsFromState(state.toolState);
}

// The quick-tool shortcut runs one tool directly, so this dropdown mirrors the
// current effective tools (same order as the Tools tab). A selection that was
// deleted falls back to the first available tool and is persisted, so the page
// script never points at a ghost tool.
function renderQuickToolToolOptions() {
  if (!dom.quicktoolTool) return;
  const tools = effectiveTools();
  const previous = state.quickToolId || "";
  dom.quicktoolTool.innerHTML = "";

  if (!tools.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = t("ui.quickToolNoTools", "No tools available");
    option.disabled = true;
    option.selected = true;
    dom.quicktoolTool.appendChild(option);
    dom.quicktoolTool.disabled = true;
    if (previous) {
      state.quickToolId = "";
      api.storage.local.set({ [QUICKTOOL_TOOL_KEY]: "" });
    }
    return;
  }

  const nextId = tools.some((tool) => tool.id === previous)
    ? previous
    : tools[0].id;
  for (const tool of tools) {
    const option = document.createElement("option");
    option.value = tool.id;
    option.textContent = tool.name;
    dom.quicktoolTool.appendChild(option);
  }
  dom.quicktoolTool.disabled = false;
  dom.quicktoolTool.value = nextId;
  if (nextId !== previous) {
    state.quickToolId = nextId;
    api.storage.local.set({ [QUICKTOOL_TOOL_KEY]: nextId });
  }
}

// The two shortcut dropdowns share one key space. The key held by one side is
// disabled in the other; changing a selection instantly frees the old key.
function refreshShortcutExclusivity() {
  if (!dom.quickShortcut || !dom.quicktoolShortcut) return;
  const pickerValue = dom.quickShortcut.value;
  const quickValue = dom.quicktoolShortcut.value;

  for (const option of dom.quicktoolShortcut.options) {
    option.disabled =
      pickerValue !== "disabled" && option.value === pickerValue;
  }
  for (const option of dom.quickShortcut.options) {
    option.disabled =
      quickValue !== "disabled" && option.value === quickValue;
  }
}

// Last change wins: if a value is already used by the other dropdown, that
// dropdown gives it up and falls back to Disabled.
function saveShortcutChoice(kind, value) {
  if (kind === "quick") {
    state.quickToolShortcut = value;
    api.storage.local.set({ [QUICKTOOL_SHORTCUT_KEY]: value });
    if (value !== "disabled" && dom.quickShortcut.value === value) {
      dom.quickShortcut.value = "disabled";
      api.storage.local.set({ [QUICK_SHORTCUT_KEY]: "disabled" });
    }
  } else {
    api.storage.local.set({ [QUICK_SHORTCUT_KEY]: value });
    if (value !== "disabled" && dom.quicktoolShortcut.value === value) {
      state.quickToolShortcut = "disabled";
      dom.quicktoolShortcut.value = "disabled";
      api.storage.local.set({ [QUICKTOOL_SHORTCUT_KEY]: "disabled" });
    }
  }
  refreshShortcutExclusivity();
}

// ---------- Per-tool model picker ----------
// Mirrors the composer's model picker. An empty modelRef means "same as
// chat": the tool follows the model currently selected above the chat box.

function toolModelSameAsChatLabel() {
  const current = currentQuickModelId();
  const label = current ? toolModelRefLabel(current) : "";
  const base = t("tools.sameAsChatModel", "Same as chat");
  return label ? `${base} · ${label}` : base;
}

function toolModelRefLabel(ref) {
  const found = (state.modelOptions || []).find((item) => item.id === ref);
  if (found) return cleanModelLabel(found.label);
  const parts = String(ref || "").split("::");
  const model = parts.slice(2).join("::");
  return displayModelName(model) || ref;
}

// Two pickers share the same menu logic: "primary" (used normally) and
// "fallback" (used only when the primary model refuses or returns empty).
function toolModelPickerParts(field) {
  if (field === "fallback") {
    return {
      picker: dom.toolFallbackModelPicker,
      trigger: dom.toolFallbackModelTrigger,
      label: dom.toolFallbackModelLabel,
      menu: dom.toolFallbackModelMenu,
    };
  }
  return {
    picker: dom.toolModelPicker,
    trigger: dom.toolModelTrigger,
    label: dom.toolModelLabel,
    menu: dom.toolModelMenu,
  };
}

function getToolModelRef(field) {
  return field === "fallback"
    ? state.editingToolFallbackModelRef || ""
    : state.editingToolModelRef || "";
}

function setToolModelRef(field, value) {
  if (field === "fallback") state.editingToolFallbackModelRef = value || "";
  else state.editingToolModelRef = value || "";
}

function updateToolModelTrigger(field = "primary") {
  const parts = toolModelPickerParts(field);
  if (!parts.label || !parts.trigger) return;
  const ref = getToolModelRef(field);
  const effective =
    ref || (field === "fallback" ? "" : currentQuickModelId() || "");
  const label =
    field === "fallback"
      ? ref
        ? toolModelRefLabel(ref)
        : t("tools.fallbackNone", "No fallback (do not switch)")
      : ref
        ? toolModelRefLabel(ref)
        : toolModelSameAsChatLabel();

  parts.label.textContent = "";
  const kind = quickModelKindFromId(effective);
  if (kind) parts.label.appendChild(createModelIconElement(kind));
  const text = document.createElement("span");
  text.textContent = label || t("composer.noModel", "No model selected");
  parts.label.appendChild(text);
  parts.trigger.title = label || t("composer.switchModel", "Switch model");
}

function renderToolModelMenu(field = "primary") {
  const parts = toolModelPickerParts(field);
  if (!parts.menu) return;
  parts.menu.innerHTML = "";

  const selectedRef = getToolModelRef(field);

  const noneButton = document.createElement("button");
  noneButton.type = "button";
  noneButton.className = "quick-model-option" + (selectedRef ? "" : " active");
  noneButton.setAttribute("role", "option");
  noneButton.setAttribute("aria-selected", String(!selectedRef));
  const noneText = document.createElement("span");
  noneText.textContent =
    field === "fallback"
      ? t("tools.fallbackNone", "No fallback (do not switch)")
      : toolModelSameAsChatLabel();
  noneButton.appendChild(noneText);
  noneButton.addEventListener("click", () => selectToolModelOption(field, ""));
  parts.menu.appendChild(noneButton);

  let currentGroup = null;
  const options = state.modelOptions || [];
  for (const item of options) {
    if (item.group !== currentGroup) {
      const title = document.createElement("div");
      title.className = "quick-model-group-title";
      title.textContent = item.group;
      parts.menu.appendChild(title);
      currentGroup = item.group;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "quick-model-option" + (item.id === selectedRef ? " active" : "");
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(item.id === selectedRef));

    const kind = quickModelKindFromId(item.id);
    if (kind) button.appendChild(createModelIconElement(kind));

    const text = document.createElement("span");
    text.textContent = cleanModelLabel(item.label);
    button.appendChild(text);

    button.addEventListener("click", () => selectToolModelOption(field, item.id));
    parts.menu.appendChild(button);
  }

  // Keep a previously chosen model visible even if it is no longer in the
  // fetched list, so the user can see and change it.
  if (selectedRef && !options.some((item) => item.id === selectedRef)) {
    const title = document.createElement("div");
    title.className = "quick-model-group-title";
    title.textContent = t("tools.modelUnavailable", "Unavailable");
    parts.menu.appendChild(title);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "quick-model-option active";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", "true");
    const text = document.createElement("span");
    text.textContent = toolModelRefLabel(selectedRef);
    button.appendChild(text);
    button.addEventListener("click", () =>
      selectToolModelOption(field, selectedRef)
    );
    parts.menu.appendChild(button);
  }
}

function selectToolModelOption(field, value) {
  setToolModelRef(field, value);
  closeToolModelMenu(field);
  updateToolModelTrigger(field);
  renderToolModelMenu(field);
}

function toggleToolModelMenu(field = "primary") {
  const parts = toolModelPickerParts(field);
  if (!parts.menu) return;
  if (parts.menu.hidden) openToolModelMenu(field);
  else closeToolModelMenu(field);
}

function openToolModelMenu(field = "primary") {
  const parts = toolModelPickerParts(field);
  if (!parts.menu) return;
  parts.menu.hidden = false;
  parts.trigger.setAttribute("aria-expanded", "true");
}

function closeToolModelMenu(field = "primary") {
  const parts = toolModelPickerParts(field);
  if (!parts.menu) return;
  parts.menu.hidden = true;
  parts.trigger.setAttribute("aria-expanded", "false");
}

async function refreshToolModelSelect() {
  try {
    state.modelOptions = await collectModelOptions();
  } catch (error) {
    // Keep the previously collected options on failure.
  }
  renderToolModelMenu("primary");
  updateToolModelTrigger("primary");
  renderToolModelMenu("fallback");
  updateToolModelTrigger("fallback");
}

function syncAutoFallbackControl() {
  if (dom.toolAutoFallback) dom.toolAutoFallback.checked = !!state.autoFallback;
}

function setAutoFallback(value) {
  state.autoFallback = !!value;
  localStorage.setItem(AUTO_FALLBACK_KEY, state.autoFallback ? "true" : "false");
  api.storage.local.set({ [AUTO_FALLBACK_KEY]: state.autoFallback });
  syncAutoFallbackControl();
}

async function hydrateAutoFallback() {
  try {
    const stored = await api.storage.local.get([AUTO_FALLBACK_KEY]);
    if (typeof stored[AUTO_FALLBACK_KEY] === "boolean") {
      state.autoFallback = stored[AUTO_FALLBACK_KEY];
    } else {
      // Persist the default (on) so the sidebar and background worker always
      // agree even if localStorage and storage.local diverge.
      await api.storage.local.set({ [AUTO_FALLBACK_KEY]: state.autoFallback });
    }
    localStorage.setItem(
      AUTO_FALLBACK_KEY,
      state.autoFallback ? "true" : "false"
    );
  } catch (error) {
    // Keep the localStorage/default value.
  }
  syncAutoFallbackControl();
}

function renderTools() {
  const tools = effectiveTools();

  if (tools.some((tool) => tool.id === state.editingToolId)) {
    // Keep the current selection.
  } else if (tools.length) {
    state.editingToolId = tools[0].id;
  } else {
    state.editingToolId = "";
  }

  renderManageFields();
  renderManageToolMenu();
  renderQuickToolToolOptions();
  refreshShortcutExclusivity();

  if (!dom.selectionPanel.hidden) renderSelectionTools();
}

function renderManageToolMenu() {
  const tools = effectiveTools();
  dom.manageToolMenu.innerHTML = "";

  for (const tool of tools) {
    const option = document.createElement("button");
    option.type = "button";
    option.className =
      "quick-model-option" + (tool.id === state.editingToolId ? " active" : "");
    option.setAttribute("role", "option");
    option.setAttribute(
      "aria-selected",
      String(tool.id === state.editingToolId)
    );

    const text = document.createElement("span");
    text.textContent = tool.name;
    option.appendChild(text);

    // Stop propagation so the document click handler does not also treat this
    // as an outside click; selecting a tool intentionally closes the menu.
    option.addEventListener("click", (event) => {
      event.stopPropagation();
      selectManageToolOption(tool.id);
    });
    dom.manageToolMenu.appendChild(option);
  }

  if (!tools.length) {
    const empty = document.createElement("div");
    empty.className = "quick-model-empty";
    empty.textContent = t("tools.noTools", "No tools");
    dom.manageToolMenu.appendChild(empty);
  }

  updateManageToolLabel();
}

function updateManageToolLabel() {
  const tool = effectiveTools().find((item) => item.id === state.editingToolId);
  if (tool) {
    dom.manageToolLabel.textContent = tool.name;
    return;
  }
  // A new tool has no id in the list yet, so show the draft name instead of an
  // empty trigger.
  const draft = dom.toolName.value.trim();
  dom.manageToolLabel.textContent = draft || t("tools.noTools", "No tools");
}

function openManageToolMenu() {
  dom.manageToolMenu.hidden = false;
  dom.manageToolTrigger.setAttribute("aria-expanded", "true");
  dom.toolOrderIcons.hidden = false;
  updateToolOrderButtons();
}

function closeManageToolMenu() {
  dom.manageToolMenu.hidden = true;
  dom.manageToolTrigger.setAttribute("aria-expanded", "false");
  dom.toolOrderIcons.hidden = true;
}

function toggleManageToolMenu() {
  if (dom.manageToolMenu.hidden) openManageToolMenu();
  else closeManageToolMenu();
}

// Selecting a tool closes the menu (mirrors selectQuickModelOption).
function selectManageToolOption(id) {
  if (!id) return;
  if (id !== state.editingToolId) {
    state.editingToolId = id;
    renderManageFields();
    renderManageToolMenu();
  }
  closeManageToolMenu();
}

function renderManageFields() {
  const tools = effectiveTools();
  const tool = tools.find((item) => item.id === state.editingToolId);

  if (tool) {
    dom.toolName.value = tool.name;
    dom.toolPrompt.value = tool.prompt;
    state.editingToolModelRef = tool.modelRef || "";
    state.editingToolFallbackModelRef = tool.fallbackModelRef || "";
    dom.toolName.disabled = false;
    dom.toolPrompt.disabled = false;
    dom.saveTool.disabled = false;
    dom.deleteTool.disabled = false;
  } else {
    dom.toolName.value = "";
    dom.toolPrompt.value = "";
    state.editingToolModelRef = "";
    state.editingToolFallbackModelRef = "";
    dom.toolName.disabled = false;
    dom.toolPrompt.disabled = false;
    dom.saveTool.disabled = false;
    dom.deleteTool.disabled = true;
  }

  updateToolOrderButtons();
  updateToolModelTrigger("primary");
  renderToolModelMenu("primary");
  updateToolModelTrigger("fallback");
  renderToolModelMenu("fallback");
  syncAutoFallbackControl();
}

function updateToolOrderButtons() {
  const tools = effectiveTools();
  const index = tools.findIndex((item) => item.id === state.editingToolId);
  dom.toolMoveUp.disabled = index <= 0;
  dom.toolMoveDown.disabled = index < 0 || index >= tools.length - 1;
}

// Persists the order currently shown in the Tools tab as the user-defined
// order. Swapping two ids is expressed as writing the whole list so that tools
// missing from the stored order (e.g. just created) get a defined position.
async function moveTool(delta) {
  const tools = effectiveTools();
  const ids = moveToolId(
    tools.map((item) => item.id),
    state.editingToolId,
    delta
  );
  if (!ids) return;
  state.toolState.order = ids;

  await api.storage.local.set({ [TOOL_STORAGE_KEYS.order]: ids });

  renderTools();
}

function startNewTool() {
  state.editingToolId = "custom_" + Date.now();
  state.editingToolModelRef = "";
  state.editingToolFallbackModelRef = "";
  dom.toolName.value = "New Tool";
  dom.toolPrompt.value = "";
  dom.toolName.disabled = false;
  dom.toolPrompt.disabled = false;
  dom.saveTool.disabled = false;
  dom.deleteTool.disabled = true;
  renderManageToolMenu();
  updateToolOrderButtons();
  updateToolModelTrigger("primary");
  renderToolModelMenu("primary");
  updateToolModelTrigger("fallback");
  renderToolModelMenu("fallback");
  syncAutoFallbackControl();
}

async function saveTool() {
  const name = dom.toolName.value.trim();
  const prompt = dom.toolPrompt.value.trim();
  if (!name || !prompt) {
    appendSystemMessage("Tool name and system prompt are required.");
    return;
  }

  const tool = {
    id: state.editingToolId,
    name,
    prompt,
    modelRef: state.editingToolModelRef || "",
    fallbackModelRef: state.editingToolFallbackModelRef || "",
  };

  if (isBuiltInTool(state.editingToolId)) {
    state.toolState.overrides[state.editingToolId] = tool;
    state.toolState.deleted = state.toolState.deleted.filter(
      (id) => id !== state.editingToolId
    );
  } else {
    const customTools = [...state.toolState.customTools];
    const existingIndex = customTools.findIndex(
      (item) => item.id === state.editingToolId
    );
    if (existingIndex >= 0) customTools[existingIndex] = tool;
    else customTools.push(tool);
    state.toolState.customTools = customTools;
  }

  await api.storage.local.set({
    [TOOL_STORAGE_KEYS.custom]: state.toolState.customTools,
    [TOOL_STORAGE_KEYS.overrides]: state.toolState.overrides,
    [TOOL_STORAGE_KEYS.deleted]: state.toolState.deleted,
  });

  renderTools();
  try {
    const check = await getToolState();
    const saved = isBuiltInTool(tool.id)
      ? check.overrides[tool.id]
      : check.customTools.find((item) => item.id === tool.id);
    const fallbackSaved =
      !!saved &&
      String(saved.fallbackModelRef || "") === String(tool.fallbackModelRef || "");
    appendSystemMessage(
      `Tool "${name}" saved.` +
        (tool.fallbackModelRef && !fallbackSaved
          ? " Warning: the fallback model was not persisted."
          : "")
    );
  } catch (error) {
    appendSystemMessage(`Tool "${name}" saved.`);
  }
}

async function deleteTool() {
  const toolId = state.editingToolId;
  if (!toolId) return;

  if (isBuiltInTool(toolId)) {
    if (!state.toolState.deleted.includes(toolId)) {
      state.toolState.deleted.push(toolId);
    }
    delete state.toolState.overrides[toolId];
  } else {
    state.toolState.customTools = state.toolState.customTools.filter(
      (item) => item.id !== toolId
    );
  }

  state.toolState.order = state.toolState.order.filter((id) => id !== toolId);

  await api.storage.local.set({
    [TOOL_STORAGE_KEYS.custom]: state.toolState.customTools,
    [TOOL_STORAGE_KEYS.overrides]: state.toolState.overrides,
    [TOOL_STORAGE_KEYS.deleted]: state.toolState.deleted,
    [TOOL_STORAGE_KEYS.order]: state.toolState.order,
  });

  renderTools();
}

async function resetTools() {
  state.toolState.overrides = {};
  state.toolState.deleted = [];
  state.toolState.order = [];

  await api.storage.local.set({
    [TOOL_STORAGE_KEYS.custom]: state.toolState.customTools,
    [TOOL_STORAGE_KEYS.overrides]: {},
    [TOOL_STORAGE_KEYS.deleted]: [],
    [TOOL_STORAGE_KEYS.order]: [],
  });

  renderTools();
  appendSystemMessage("Default tools restored.");
}

// ---------- Selected text from page ----------

function showSelectedText(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return;

  state.selectedText = trimmed;
  dom.selectedTextPreview.textContent =
    trimmed.length > 600 ? `${trimmed.slice(0, 600)}…` : trimmed;
  dom.selectionPanel.hidden = false;
  renderSelectionTools();
}

function clearSelectedText() {
  state.selectedText = "";
  dom.selectionPanel.hidden = true;
  dom.selectedTextPreview.textContent = "";
  dom.selectionTools.innerHTML = "";
}

function renderSelectionTools() {
  dom.selectionTools.innerHTML = "";
  const tools = effectiveTools();
  for (const tool of tools) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-chip";
    button.textContent = tool.name;
    button.dataset.toolId = tool.id;
    dom.selectionTools.appendChild(button);
  }
}

function bindSelectionTools() {
  dom.selectionTools.addEventListener("click", (event) => {
    const button = event.target.closest(".tool-chip");
    if (!button || !dom.selectionPanel.contains(button)) return;
    const toolId = button.dataset.toolId;
    if (!toolId) return;
    runSelectedTool(toolId);
  });
}

async function processPendingSelectedText() {
  try {
    const result = await api.storage.local.get([SELECTED_TEXT_KEY]);
    const payload = result[SELECTED_TEXT_KEY];
    if (payload && payload.text) {
      showSelectedText(payload.text);
      await api.storage.local.remove([SELECTED_TEXT_KEY]);
    }
  } catch (error) {
    // No-op.
  }
}

// ---------- Chat rendering ----------

function appendSystemMessage(text) {
  setStatus(String(text || ""));
}

function collapsedUserPreview(text) {
  const full = String(text || "").replace(/\r\n/g, "\n");
  const lines = full.split("\n");
  const firstLine = lines.map((line) => line.trim()).find(Boolean) || "";
  const hasMore = full.trim().length > firstLine.length || lines.length > 1;
  return { text: firstLine, hasMore };
}

function toggleUserMessageCollapse(messageEl) {
  const bubble = messageEl.querySelector(".bubble");
  if (!bubble || !messageEl._rawText) return;
  const fullText = String(messageEl._rawText || "");

  if (messageEl._collapsed) {
    bubble.textContent = fullText;
    bubble.classList.remove("collapsed-quote");
    messageEl._collapsed = false;
    bubble.title = "Click to collapse";
  } else {
    const preview = collapsedUserPreview(fullText);
    bubble.textContent = preview.hasMore
      ? `${preview.text}…`
      : preview.text;
    bubble.classList.add("collapsed-quote");
    messageEl._collapsed = true;
    bubble.title = "Click to expand";
  }
}

function renderMessageSources(messageEl, sources) {
  if (!messageEl || !Array.isArray(sources) || !sources.length) return;
  const bubble = messageEl.querySelector(".bubble") || messageEl;
  let block = messageEl._sourcesEl;
  if (!block) {
    block = document.createElement("div");
    block.className = "message-sources";
    messageEl._sourcesEl = block;
    bubble.appendChild(block);
  }
  block.innerHTML = "";
  const title = document.createElement("div");
  title.className = "sources-title";
  title.textContent = t("search.sources", "Sources");
  block.appendChild(title);
  const list = document.createElement("ol");
  list.className = "sources-list";
  for (const source of sources) {
    if (!source || !source.url) continue;
    const item = document.createElement("li");
    const anchor = document.createElement("a");
    anchor.href = source.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.textContent = source.title || source.url;
    item.appendChild(anchor);
    list.appendChild(item);
  }
  block.appendChild(list);
}

// Appended under a reply whose stream ended without the provider's end marker
// ([DONE] / finish_reason / stream-end / message_stop). The partial text is
// kept; this note only tells the user it may be incomplete.
function appendInterruptedNote(messageEl) {
  if (!messageEl) return null;
  if (messageEl._noteEl && messageEl._noteEl.isConnected) return messageEl._noteEl;
  const bubble = messageEl.querySelector(".bubble") || messageEl;
  const note = document.createElement("div");
  note.className = "message-note";
  note.textContent = t(
    "msg.incomplete",
    "The connection ended before the reply finished - this answer may be incomplete."
  );
  bubble.appendChild(note);
  messageEl._noteEl = note;
  return note;
}

function appendMessage(role, content, options = {}) {
  const messageEl = document.createElement("div");
  messageEl.className = `message ${role}`;
  messageEl._rawText = String(content || "");

  if (role !== "system") {
    const label = document.createElement("div");
    label.className = "message-label";
    label.textContent =
      role === "user"
        ? t("role.you")
        : options.label || t("role.assistant");
    messageEl.appendChild(label);
  }

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  if (role === "ai") {
    const contentEl = document.createElement("div");
    contentEl.className = "message-content";
    const hasContent = String(content || "").trim() !== "";
    contentEl.innerHTML = renderMarkdown(hasContent ? content : "");
    decorateCodeBlocks(contentEl);
    // The empty "waiting for the first token" state gets an animated row
    // instead of static placeholder markdown.
    if (!hasContent) bubble.appendChild(createThinkingRow(messageEl));
    bubble.appendChild(contentEl);
    messageEl._contentEl = contentEl;
  } else {
    bubble.textContent = content;

    if (options && options.collapseUserText && String(content || "").trim()) {
      const preview = collapsedUserPreview(content);
      bubble.textContent = preview.hasMore
        ? `${preview.text}…`
        : preview.text;
      bubble.classList.add("user-collapsible", "collapsed-quote");
      messageEl._collapsed = true;
      bubble.title = "Click to expand";
      bubble.addEventListener("click", () => {
        toggleUserMessageCollapse(messageEl);
      });
    }
  }

  messageEl.appendChild(bubble);

  if (role === "ai" && Array.isArray(options.sources) && options.sources.length) {
    renderMessageSources(messageEl, options.sources);
  }

  if (role === "ai" && options.interrupted) {
    appendInterruptedNote(messageEl);
  }

  if (role !== "system") {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.appendChild(createCopyMessageButton(messageEl));
    actions.appendChild(createSpeakMessageButton(messageEl));
    messageEl.appendChild(actions);
  }

  dom.chat.appendChild(messageEl);
  scrollChatToBottom(true);
  return messageEl;
}

// Streaming updates are coalesced: an SSE chunk can carry hundreds of deltas,
// and re-rendering the whole markdown/reasoning body for every single delta is
// O(n^2) DOM work. Long reasoning traces (e.g. DeepSeek thinking output) used
// to freeze the sidebar this way. Raw text is still accumulated immediately;
// the DOM is updated at most once per STREAM_RENDER_INTERVAL_MS.
const STREAM_RENDER_INTERVAL_MS = 80;
// WeakMap so finished/removed messages do not keep their elements alive.
const streamRenderState = new WeakMap();

function renderAssistantContent(messageEl) {
  if (!messageEl._contentEl) return;
  const rawText = String(messageEl._rawText || "");
  messageEl._contentEl.innerHTML = renderMarkdown(rawText);
  decorateCodeBlocks(messageEl._contentEl);
  if (rawText.trim()) {
    // The answer has started: both thinking indicators can stop.
    hideThinkingRow(messageEl);
    setReasoningBusy(messageEl, false);
  }
  if (messageEl._answerBubble) {
    messageEl._answerBubble.hidden = !rawText.trim();
  }
  scrollStreamingMessageIntoView(messageEl);
  if (isFindOpen()) scheduleFindRefresh();
}

function renderReasoningContent(messageEl) {
  if (!messageEl._reasoningBox) return;
  createAnswerBubble(messageEl);
  messageEl._reasoningBox.hidden = false;
  if (!messageEl._reasoningBox.classList.contains("expanded")) {
    messageEl._reasoningBox.classList.add("expanded");
  }
  messageEl._reasoningContentEl.textContent = String(
    messageEl._rawReasoning || ""
  );
  // While reasoning streams, the spinner moves into the reasoning header so
  // the bubble itself shows the reasoning text without a duplicate label.
  hideThinkingRow(messageEl);
  setReasoningBusy(messageEl, true);
  scrollStreamingMessageIntoView(messageEl);
}

// Animated row shown inside an AI bubble before the first token arrives.
// It lives outside .message-content so streaming re-renders (which replace
// that element's innerHTML) cannot wipe it.
function createThinkingRow(messageEl) {
  const row = document.createElement("div");
  row.className = "thinking-row";
  row.setAttribute("role", "status");
  row.setAttribute("aria-live", "polite");

  const spinner = document.createElement("span");
  spinner.className = "thinking-spinner";
  spinner.setAttribute("aria-hidden", "true");

  const label = document.createElement("span");
  label.className = "thinking-label";
  label.textContent = t("msg.thinking", "Thinking...");

  row.appendChild(spinner);
  row.appendChild(label);
  messageEl._thinkingRow = row;
  messageEl._thinkingLabelEl = label;
  return row;
}

// The row is removed rather than hidden so find-in-chat cannot match text
// inside an invisible element.
function hideThinkingRow(messageEl) {
  if (!messageEl || !messageEl._thinkingRow) return;
  messageEl._thinkingRow.remove();
  messageEl._thinkingRow = null;
  messageEl._thinkingLabelEl = null;
}

function setReasoningBusy(messageEl, busy) {
  const spinner = messageEl && messageEl._reasoningSpinner;
  if (spinner) spinner.hidden = !busy;
}

// Stops every "still thinking" animation on a message (stream finished,
// aborted, errored, or the reply was dropped).
function endThinking(messageEl) {
  if (!messageEl) return;
  hideThinkingRow(messageEl);
  setReasoningBusy(messageEl, false);
}

function cancelStreamRender(messageEl) {
  const pending = streamRenderState.get(messageEl);
  if (!pending) return;
  if (pending.frame) cancelAnimationFrame(pending.frame);
  if (pending.timer) clearTimeout(pending.timer);
  streamRenderState.delete(messageEl);
}

function flushStreamRender(messageEl) {
  const pending = streamRenderState.get(messageEl);
  if (!pending) return;
  const renderAnswer = pending.answer;
  const renderReasoning = pending.reasoning;
  pending.answer = false;
  pending.reasoning = false;
  if (pending.frame) cancelAnimationFrame(pending.frame);
  if (pending.timer) clearTimeout(pending.timer);
  pending.frame = 0;
  pending.timer = 0;
  pending.last = performance.now();
  if (!messageEl.isConnected) {
    streamRenderState.delete(messageEl);
    return;
  }
  if (renderReasoning) renderReasoningContent(messageEl);
  if (renderAnswer) renderAssistantContent(messageEl);
}

function scheduleStreamRender(messageEl, kind) {
  if (!messageEl) return;
  let pending = streamRenderState.get(messageEl);
  if (!pending) {
    pending = { answer: false, reasoning: false, frame: 0, timer: 0, last: 0 };
    streamRenderState.set(messageEl, pending);
  }
  pending[kind] = true;
  if (pending.frame || pending.timer) return;

  pending.frame = requestAnimationFrame(() => {
    pending.frame = 0;
    const wait = STREAM_RENDER_INTERVAL_MS - (performance.now() - pending.last);
    if (wait > 0) {
      pending.timer = setTimeout(() => {
        pending.timer = 0;
        flushStreamRender(messageEl);
      }, wait);
    } else {
      flushStreamRender(messageEl);
    }
  });
}

function updateAssistantContent(messageEl, rawText) {
  messageEl._rawText = String(rawText || "");
  cancelStreamRender(messageEl);
  renderAssistantContent(messageEl);
}

// In thinking mode the reasoning is shown in its own box; put the final
// answer into a separate bubble so it stands out from the reasoning.
function createAnswerBubble(messageEl) {
  if (messageEl._answerBubble) return messageEl._answerBubble;
  const bubble = messageEl.querySelector(".bubble");
  const contentEl = messageEl._contentEl;
  if (!bubble || !contentEl) return null;

  const answerBubble = document.createElement("div");
  answerBubble.className = "answer-bubble";
  answerBubble.hidden = !String(messageEl._rawText || "").trim();

  bubble.appendChild(answerBubble);
  answerBubble.appendChild(contentEl);
  bubble.classList.add("has-reasoning");

  messageEl._answerBubble = answerBubble;
  return answerBubble;
}

function createReasoningBox(messageEl) {
  const bubble = messageEl.querySelector(".bubble");
  const reasoningBox = document.createElement("div");
  reasoningBox.className = "reasoning-box";
  reasoningBox.hidden = true;

  const header = document.createElement("div");
  header.className = "reasoning-header";

  const title = document.createElement("span");
  title.className = "reasoning-title";
  title.textContent = t("msg.reasoning", "Reasoning");

  const spinner = document.createElement("span");
  spinner.className = "thinking-spinner";
  spinner.hidden = true;
  spinner.setAttribute("aria-hidden", "true");

  header.appendChild(title);
  header.appendChild(spinner);
  reasoningBox.appendChild(header);
  messageEl._reasoningTitleEl = title;
  messageEl._reasoningSpinner = spinner;

  const content = document.createElement("div");
  content.className = "reasoning-content";
  reasoningBox.appendChild(content);

  reasoningBox.addEventListener("click", () => {
    reasoningBox.classList.toggle("expanded");
  });

  if (bubble.firstChild) {
    bubble.insertBefore(reasoningBox, bubble.firstChild);
  } else {
    bubble.appendChild(reasoningBox);
  }

  messageEl._reasoningBox = reasoningBox;
  messageEl._reasoningContentEl = content;
  messageEl._rawReasoning = "";
}

function updateReasoningBox(messageEl, rawText) {
  if (!messageEl._reasoningBox) return;
  messageEl._rawReasoning = String(rawText || "");
  cancelStreamRender(messageEl);
  renderReasoningContent(messageEl);
}

function isChatNearBottom(threshold = 48) {
  if (!dom.chat) return true;
  return dom.chat.scrollHeight - dom.chat.scrollTop - dom.chat.clientHeight < threshold;
}

// ---------- Jump between the user's own messages ----------

function getUserMessages() {
  if (!dom.chat) return [];
  return Array.from(dom.chat.querySelectorAll(".message.user"));
}

// The interface scale uses CSS `zoom`, so rects are visual pixels while
// scrollTop/scrollHeight/clientHeight stay in layout pixels. Everything below
// converts before mixing the two (same reasoning as scrollFindMatchIntoView).
function getChatScale() {
  if (!dom.chat) return 1;
  const chatRect = dom.chat.getBoundingClientRect();
  return dom.chat.clientHeight > 0
    ? chatRect.height / dom.chat.clientHeight
    : 1;
}

// Top edge of a message in the chat's scroll coordinate space (layout pixels).
function getMessageTop(messageEl) {
  if (!dom.chat || !messageEl) return 0;
  const chatRect = dom.chat.getBoundingClientRect();
  return (
    (messageEl.getBoundingClientRect().top - chatRect.top) / getChatScale() +
    dom.chat.scrollTop
  );
}

// The find bar floats over the chat, so a jumped-to message has to start below
// it in the same way streamed replies do.
function getChatTopInset() {
  return STREAM_TOP_MARGIN + (isFindOpen() ? FIND_BAR_OFFSET : 0);
}

// Where a jumped-to message would land right now. Comparing message tops
// against this anchor (not raw scrollTop) is what stops "next" from picking
// the message already pinned at the top and jumping nowhere.
function getChatAnchor() {
  if (!dom.chat) return 0;
  return dom.chat.scrollTop + getChatTopInset();
}

// Where a jump would put the scroll position: the message top aligned under the
// top inset, clamped to the scrollable range. Arrow visibility and the click
// handler both use this, so "visible" always means "clicking moves the view".
function getJumpTargetScroll(messageTop) {
  if (!dom.chat) return 0;
  const inset = getChatTopInset();
  const maxScroll = Math.max(0, dom.chat.scrollHeight - dom.chat.clientHeight);
  return Math.min(maxScroll, Math.max(0, messageTop - inset));
}

// Hide a direction when there is nothing to jump to, and the whole stack when
// neither direction is available.
//
// "Has a target" means clicking actually moves the view: a message below the
// anchor counts only while its clamped target is further down than we are, so
// the down arrow stays visible during the last few pixels of scrolling (the
// jump goes to maxScroll) and disappears only at the very bottom. The old
// version required a full alignment and hid the arrow too early.
function updateChatNavButtons() {
  if (!dom.chat || !dom.jumpPrevUserBtn || !dom.jumpNextUserBtn) return;
  const scrollTop = dom.chat.scrollTop;
  const anchor = getChatAnchor();
  const tops = getUserMessages().map(getMessageTop);
  const hasPrev = tops.some(
    (top) => top < anchor - 1 && getJumpTargetScroll(top) < scrollTop - 1
  );
  const hasNext = tops.some(
    (top) => top > anchor + 1 && getJumpTargetScroll(top) > scrollTop + 1
  );
  dom.jumpPrevUserBtn.hidden = !hasPrev;
  dom.jumpNextUserBtn.hidden = !hasNext;
  if (dom.chatJumpStack) dom.chatJumpStack.hidden = !(hasPrev || hasNext);
}

// One step to the nearest user message above (direction < 0) or below the top
// of the viewport.
//
// Deliberate choices, all learned from the find bar / streaming code:
// - `behavior: "instant"`: .chat has scroll-behavior: smooth, and a smooth
//   animation gets interrupted by the next streaming re-render, leaving the
//   view halfway between two messages.
// - Manual navigation means the user is reading, so auto-follow is switched
//   off; otherwise the next streamed chunk drags the view back to the bottom.
// - A folded user quote is expanded before measuring, because its height
//   changes and the target would otherwise land on a one-line bubble.
function jumpToUserMessage(direction) {
  if (!dom.chat) return;
  const anchor = getChatAnchor();
  // Any user message is a candidate; whether the jump actually moves is decided
  // by the clamped target below, the same rule the arrows use for visibility.
  const entries = getUserMessages()
    .map((el) => ({ el, top: getMessageTop(el) }))
    .filter((entry) => Number.isFinite(entry.top));

  let target = null;
  if (direction < 0) {
    for (const entry of entries) {
      if (entry.top < anchor - 1) target = entry;
    }
  } else {
    target = entries.find((entry) => entry.top > anchor + 1) || null;
  }
  if (!target) return;

  if (target.el._collapsed) toggleUserMessageCollapse(target.el);

  const desired = getJumpTargetScroll(getMessageTop(target.el));
  autoScrollMode = "off";
  dom.chat.scrollTo({ top: desired, behavior: "instant" });
  lastChatScrollTop = dom.chat.scrollTop;
  // The instant scroll fires its event asynchronously, so refresh both the
  // primary button and the arrows here instead of waiting for it.
  updateScrollToBottomButton();
}

// Show the floating button whenever the latest message is out of view.
function updateScrollToBottomButton() {
  if (dom.scrollToBottomBtn) {
    dom.scrollToBottomBtn.hidden = isChatNearBottom(80);
  }
  // Every code path that moves the chat or adds a message ends up here, so the
  // up/down arrows stay in sync without extra call sites.
  updateChatNavButtons();
}

function scrollChatToBottom(force = false) {
  if (!dom.chat) return;
  if (!force && autoScrollMode === "off") return;
  dom.chat.scrollTop = dom.chat.scrollHeight;
  updateScrollToBottomButton();
}

// Keeps a streaming reply visible. In "top" mode it scrolls only until the
// pinned element's top edge is near the top of the viewport; in "bottom" mode
// it keeps chasing the newest text.
//
// The pin-and-stop behavior is reserved for the final answer bubble: while the
// model is still thinking (reasoning box visible, no answer text yet), the
// newest reasoning text is followed like in "bottom" mode so auto-scrolling
// does not stop on the reasoning bubble.
function scrollStreamingMessageIntoView(messageEl) {
  if (
    dom.chat &&
    messageEl &&
    messageEl.isConnected &&
    autoScrollMode !== "off"
  ) {
    const answerBubble = messageEl._answerBubble;
    const answerActive = Boolean(answerBubble) && !answerBubble.hidden;
    const reasoningActive =
      Boolean(messageEl._reasoningBox) && !messageEl._reasoningBox.hidden;

    if (autoScrollMode === "top" && reasoningActive && !answerActive) {
      dom.chat.scrollTo({ top: dom.chat.scrollHeight, behavior: "instant" });
    } else {
      const maxScroll = dom.chat.scrollHeight - dom.chat.clientHeight;
      let target = maxScroll;

      if (autoScrollMode === "top") {
        const anchor = answerActive ? answerBubble : messageEl;
        const chatRect = dom.chat.getBoundingClientRect();
        const anchorRect = anchor.getBoundingClientRect();
        // The interface scale uses CSS `zoom`: rects are visual pixels while
        // scrollTop is layout pixels, so convert before mixing them.
        const streamScale =
          dom.chat.clientHeight > 0
            ? chatRect.height / dom.chat.clientHeight
            : 1;
        const anchorTop =
          (anchorRect.top - chatRect.top) / streamScale + dom.chat.scrollTop;
        // While the find bar is open it floats over the top of the chat, so
        // the pinned reply has to start below it.
        const topMargin = STREAM_TOP_MARGIN + (isFindOpen() ? FIND_BAR_OFFSET : 0);
        target = Math.max(0, Math.min(maxScroll, anchorTop - topMargin));
      }

      // Never scroll up: the user may have moved ahead of the pinned position.
      if (target > dom.chat.scrollTop + 1) {
        dom.chat.scrollTo({ top: target, behavior: "instant" });
      }
    }
  }
  updateScrollToBottomButton();
}

// Jump to the latest message and switch to full bottom-following until the
// user scrolls away again.
function jumpToLatest() {
  if (!dom.chat) return;
  autoScrollMode = "bottom";
  dom.chat.scrollTop = dom.chat.scrollHeight;
  updateScrollToBottomButton();
}

let pendingStatusText = null;
let statusFrame = 0;

function setStatus(text) {
  // A direct status update supersedes any coalesced streaming update so the
  // queued text cannot overwrite it a frame later.
  pendingStatusText = null;
  if (statusFrame) {
    cancelAnimationFrame(statusFrame);
    statusFrame = 0;
  }
  if (dom.chatStatus) {
    dom.chatStatus.textContent = text;
    dom.chatStatus.title = text;
  }
}

// The status line is updated for every streamed delta; coalescing it keeps
// fast models from turning that into thousands of DOM writes per second.
function scheduleStatus(text) {
  pendingStatusText = text;
  if (statusFrame) return;
  statusFrame = requestAnimationFrame(() => {
    statusFrame = 0;
    const next = pendingStatusText;
    pendingStatusText = null;
    if (next !== null) setStatus(next);
  });
}

function plainTextFromMarkdown(markdown) {
  return String(markdown || "")
    .replace(/\r\n/g, "\n")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/\[([^\]]+)\]\((?:https?:\/\/[^)\s]+)\)/g, "$1")
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .trim();
}

function copyableMessageText(messageEl) {
  const raw = String(messageEl._rawText || "").trim();
  if (messageEl.classList.contains("ai")) {
    if (raw) return plainTextFromMarkdown(raw);
    const contentEl = messageEl._contentEl;
    return contentEl ? String(contentEl.textContent || "").trim() : "";
  }
  return raw;
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    // Fall back to execCommand below.
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "0";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch (error) {
    return false;
  }
}

const COPY_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const CHECK_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';

// Give every fenced code block in an assistant message its own copy button so
// users can copy a single snippet instead of the whole reply.
function decorateCodeBlocks(container) {
  if (!container || !container.querySelectorAll) return;
  const blocks = container.querySelectorAll("pre");
  for (const pre of blocks) {
    if (pre.parentElement && pre.parentElement.classList.contains("code-block")) {
      continue;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "code-block";
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const header = document.createElement("div");
    header.className = "code-block-header";

    const langEl = pre.querySelector("code[class*='language-']");
    const lang = langEl
      ? (langEl.className.match(/language-([^\s]+)/) || [])[1] || ""
      : "";
    const label = document.createElement("span");
    label.className = "code-block-lang";
    label.textContent = lang;
    header.appendChild(label);

    header.appendChild(createCopyCodeButton(pre));
    wrapper.insertBefore(header, pre);
  }
}

function createCopyCodeButton(pre) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-code-btn";
  button.title = t("msg.copyCode", "Copy code");
  button.setAttribute("aria-label", "Copy code block");
  button.innerHTML = COPY_ICON;

  button.addEventListener("click", async (event) => {
    event.stopPropagation();
    const codeEl = pre.querySelector("code");
    const text = codeEl ? String(codeEl.textContent || "") : "";
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    button.classList.add("copied");
    button.innerHTML = ok ? CHECK_ICON : COPY_ICON;
    button.title = ok ? t("msg.copied", "Copied!") : t("msg.copyFailed", "Copy failed");
    setTimeout(() => {
      button.classList.remove("copied");
      button.innerHTML = COPY_ICON;
      button.title = t("msg.copyCode", "Copy code");
    }, 1200);
  });

  return button;
}

function createCopyMessageButton(messageEl) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-message-btn";
  button.title = t("msg.copy", "Copy message");
  button.setAttribute("aria-label", "Copy message text");
  button.innerHTML = COPY_ICON;
  button.addEventListener("click", async () => {
    const text = copyableMessageText(messageEl);
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    button.classList.add("copied");
    button.innerHTML = ok ? CHECK_ICON : COPY_ICON;
    button.title = ok ? t("msg.copied", "Copied!") : t("msg.copyFailed", "Copy failed");
    setTimeout(() => {
      button.classList.remove("copied");
      button.innerHTML = COPY_ICON;
      button.title = t("msg.copy", "Copy message");
    }, 1200);
  });

  return button;
}

// ---------- Text to speech ----------

let activeSpeech = null;

// Guards against the very common "gpt-40" (zero) / "gpt-4o" (letter o) typo.
function normalizeTtsModelName(model) {
  return String(model || "")
    .trim()
    .replace(/^gpt-40(?=[-_]|$)/i, "gpt-4o");
}

function ttsModelValue() {
  return normalizeTtsModelName(dom.ttsModel ? dom.ttsModel.value : "");
}

function ttsVoiceValue() {
  const manual =
    dom.ttsVoiceManual && !dom.ttsVoiceManual.hidden
      ? dom.ttsVoiceManual.value.trim()
      : "";
  const voice = manual || (dom.ttsVoice ? dom.ttsVoice.value.trim() : "");
  return voice || DEFAULT_TTS_VOICE;
}

function defaultTtsModel(provider) {
  return provider === "openai" ? "gpt-4o-mini-tts" : "tts-1";
}

// Resolve the endpoint (base URL + headers) for the current TTS selection
// without judging the model, so the model/voice list can be fetched even
// before a model is chosen.
//
// Resolution order (highest first): the dedicated TTS URL override, the "Local
// server" preset (reuses the Local Server tab URL), a custom TTS endpoint, a
// built-in cloud provider, then the chat connection. `permissive` marks local
// and custom endpoints that accept any model/voice name.
function resolveTtsEndpoint() {
  let baseUrl = "";
  let headers = { "Content-Type": "application/json" };
  let permissive = false;
  let reason = "";

  // A dedicated TTS endpoint/provider is independent of the chat model, so a
  // user can chat with DeepSeek and speak with OpenAI at the same time.
  const ttsProvider = dom.ttsProvider ? dom.ttsProvider.value : "";
  const urlField = dom.ttsUrl ? dom.ttsUrl.value.trim() : "";
  // An auto-filled derived URL must not shadow the provider's own rules (e.g.
  // reject non-OpenAI built-ins); a real user override still wins.
  const dedicatedUrl =
    urlField && urlField !== derivedTtsUrl(ttsProvider) ? urlField : "";
  const dedicatedKey = dom.ttsKey ? dom.ttsKey.value.trim() : "";

  if (dedicatedUrl) {
    baseUrl = dedicatedUrl.replace(/\/+$/, "");
    if (dedicatedKey) {
      headers.Authorization = `Bearer ${dedicatedKey}`;
    }
    permissive = true;
  } else if (ttsProvider === TTS_LOCAL_PROVIDER) {
    // Reuse the URL configured in the Local Server tab.
    const type = dom.serverType.value;
    if (type === "ollama") {
      reason = "Ollama does not expose a text-to-speech endpoint.";
    } else {
      baseUrl = dom.serverUrl.value.trim().replace(/\/+$/, "");
      if (!baseUrl) {
        reason = "Set the local server URL to use text-to-speech.";
      } else {
        if (dedicatedKey) headers.Authorization = `Bearer ${dedicatedKey}`;
        permissive = true;
      }
    }
  } else if (ttsProvider && isCustomTtsProvider(ttsProvider)) {
    const custom = (state.customTtsProviders || []).find(
      (item) => item.id === ttsProvider
    );
    baseUrl = String((custom && custom.url) || "").replace(/\/+$/, "");
    if (!baseUrl) {
      reason = "Set the URL for this TTS provider.";
    } else {
      if (dedicatedKey) headers.Authorization = `Bearer ${dedicatedKey}`;
      permissive = true;
    }
  } else if (ttsProvider) {
    // Reuse the stored cloud credentials of the chosen TTS provider.
    const kind = cloudProviderKind(ttsProvider);
    if (kind !== "openai") {
      reason = `${cloudProviderLabel(
        ttsProvider
      )} does not expose an OpenAI-compatible speech endpoint.`;
    } else {
      const endpoint = cloudProviderDefaults(ttsProvider);
      const store = state.cloudStore || {};
      baseUrl = String(
        store[`cloud_api_url_${ttsProvider}`] || endpoint.url || ""
      ).replace(/\/+$/, "");
      const apiKey =
        dedicatedKey ||
        String(store[`cloud_api_key_${ttsProvider}`] || "").trim();
      if (!baseUrl) {
        reason = `Set the API URL for ${cloudProviderLabel(ttsProvider)}.`;
      } else if (!apiKey) {
        reason = `Add an API key for ${cloudProviderLabel(
          ttsProvider
        )} in the Cloud Server tab, or paste it in the TTS API key field.`;
      } else {
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        };
      }
    }
  } else if (state.mode === "cloud") {
    const provider = dom.cloudProvider.value;
    const kind = cloudProviderKind(provider);
    if (kind !== "openai") {
      reason = `${cloudProviderLabel(
        provider
      )} does not expose an OpenAI-compatible speech endpoint. Pick a TTS provider above or switch to an OpenAI-compatible chat provider.`;
    } else {
      const endpoint = cloudProviderDefaults(provider);
      baseUrl = (dom.cloudApiUrl.value.trim() || endpoint.url || "").replace(
        /\/+$/,
        ""
      );
      const apiKey = dedicatedKey || dom.cloudApiKey.value.trim();
      if (!baseUrl || !apiKey) {
        reason = "Set the cloud API URL and API key to use text-to-speech.";
      } else {
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        };
      }
    }
  } else {
    const type = dom.serverType.value;
    if (type === "ollama") {
      reason = "Ollama does not expose a text-to-speech endpoint.";
    } else {
      baseUrl = dom.serverUrl.value.trim().replace(/\/+$/, "");
      if (!baseUrl) {
        reason = "Set the local server URL to use text-to-speech.";
      } else {
        if (dedicatedKey) headers.Authorization = `Bearer ${dedicatedKey}`;
        permissive = true;
      }
    }
  }

  if (!baseUrl) {
    return {
      ok: false,
      baseUrl: "",
      headers,
      permissive: false,
      reason: reason || "Text-to-speech is not available.",
    };
  }

  return { ok: true, baseUrl, headers, permissive, reason: "" };
}

// Decide whether the currently selected provider/model can speak. Only
// OpenAI-compatible endpoints expose the /v1/audio/speech route.
function getTtsConfig() {
  const endpoint = resolveTtsEndpoint();
  if (!endpoint.ok) {
    return { supported: false, reason: endpoint.reason };
  }

  // Local/custom endpoints accept any model name; only the built-in OpenAI
  // providers are restricted to the known text-to-speech models.
  const model = effectiveTtsModel();
  if (!endpoint.permissive && !knownTtsVoices(model)) {
    return {
      supported: false,
      reason: `"${model}" is not recognized as a text-to-speech model.`,
    };
  }

  return {
    supported: true,
    url: `${endpoint.baseUrl}/v1/audio/speech`,
    baseUrl: endpoint.baseUrl,
    permissive: endpoint.permissive,
    headers: endpoint.headers,
    model,
    voice: ttsVoiceValue(),
  };
}

function stopActiveSpeech() {
  hideTtsNowPlaying();
  if (!activeSpeech) return;
  const { controller, audio, url, restore } = activeSpeech;
  activeSpeech = null;

  if (controller) {
    try {
      controller.abort();
    } catch (error) {
      // No-op.
    }
  }
  if (audio) {
    try {
      audio.pause();
    } catch (error) {
      // No-op.
    }
  }
  if (url) {
    try {
      URL.revokeObjectURL(url);
    } catch (error) {
      // No-op.
    }
  }
  if (restore) restore();
}

function updateSpeakButtonVisibility(button) {
  const config = getTtsConfig();
  button.hidden = !config.supported;
  button.title = config.supported
    ? `${t("msg.readAloud", "Read aloud")} · ${config.model}`
    : config.reason || "Text-to-speech is not available.";
  if (!config.supported) button.disabled = true;
  else button.disabled = false;
}

function refreshSpeakButtons() {
  document
    .querySelectorAll(".speak-message-btn")
    .forEach(updateSpeakButtonVisibility);
}

// UI states shared by the message speaker button and the settings "Test"
// button. `restore` is called when playback stops or is aborted.
function messageSpeechUi(button, icons) {
  return {
    loading() {
      button.classList.add("loading");
      button.classList.remove("speaking");
      button.innerHTML = icons.speak;
      button.title = t("popup.generating", "Generating speech...");
      button.disabled = false;
    },
    speaking() {
      button.classList.remove("loading");
      button.classList.add("speaking");
      button.innerHTML = icons.stop;
      button.title = t("msg.stopReading", "Stop reading");
    },
    error() {
      button.classList.remove("loading", "speaking");
      button.innerHTML = icons.error;
      button.title = t("msg.ttsFailed", "Text-to-speech failed");
      button.disabled = false;
    },
    restore() {
      button.classList.remove("loading", "speaking");
      button.innerHTML = icons.speak;
      button.title = t("msg.readAloud", "Read aloud");
      button.disabled = false;
    },
  };
}

function textButtonSpeechUi(button, idleLabel) {
  return {
    loading() {
      button.classList.remove("speaking");
      button.disabled = true;
      button.textContent = "Loading...";
    },
    speaking() {
      button.classList.add("speaking");
      button.disabled = false;
      button.textContent = "Stop";
    },
    error() {
      button.classList.remove("speaking");
      button.disabled = false;
      button.textContent = "Failed";
    },
    restore() {
      button.classList.remove("speaking");
      button.disabled = false;
      button.textContent = idleLabel || "Test";
    },
  };
}

async function startSpeech(text, button, ui) {
  const value = String(text || "").trim();
  if (!value) return;

  const config = getTtsConfig();
  if (!config.supported) {
    appendSystemMessage(config.reason || "Text-to-speech is not available.");
    return;
  }

  if (!(await ensureDataConsent(config.url))) return;

  stopActiveSpeech();

  const controller = new AbortController();
  activeSpeech = { button, controller, audio: null, url: null, restore: ui.restore };
  ui.loading();

  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: config.headers,
      body: JSON.stringify({
        model: config.model,
        input: value,
        voice: config.voice,
        response_format: "mp3",
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `HTTP ${response.status}${detail ? ` - ${detail.slice(0, 240)}` : ""}`
      );
    }

    const blob = await response.blob();
    if (!activeSpeech || activeSpeech.button !== button) return;

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeSpeech.audio = audio;
    activeSpeech.url = url;
    ui.speaking();
    // Shows which TTS model is reading, while it reads.
    showTtsNowPlaying(config.model);

    audio.addEventListener("ended", () => {
      if (activeSpeech && activeSpeech.audio === audio) stopActiveSpeech();
    });
    audio.addEventListener("error", () => {
      if (activeSpeech && activeSpeech.audio === audio) {
        stopActiveSpeech();
        appendSystemMessage("Audio playback failed.");
      }
    });

    await audio.play();
  } catch (error) {
    if (error && error.name === "AbortError") return;

    hideTtsNowPlaying();
    const wasActive = activeSpeech && activeSpeech.button === button;
    if (wasActive) activeSpeech = null;

    ui.error();

    const message = error && error.message ? error.message : String(error);
    appendSystemMessage(`Text-to-speech failed: ${message}`);

    setTimeout(() => {
      if (activeSpeech && activeSpeech.button === button) return;
      ui.restore();
    }, 1800);
  }
}

function speakMessage(messageEl, button, icons) {
  const text = copyableMessageText(messageEl);
  if (!text) return;
  startSpeech(text, button, messageSpeechUi(button, icons));
}

function testTtsVoice() {
  const config = getTtsConfig();
  if (!config.supported) {
    appendSystemMessage(config.reason || "Text-to-speech is not available.");
    return;
  }
  const manual =
    dom.ttsVoiceManual && !dom.ttsVoiceManual.hidden
      ? dom.ttsVoiceManual.value.trim()
      : "";
  if (!manual && (!dom.ttsVoice || !dom.ttsVoice.value)) {
    appendSystemMessage("Load a TTS model and pick a voice first.");
    return;
  }
  const ui = textButtonSpeechUi(dom.ttsTestVoice, "Test");
  startSpeech(TTS_TEST_SENTENCE, dom.ttsTestVoice, ui);
}

function createSpeakMessageButton(messageEl) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "speak-message-btn";
  button.title = t("msg.readAloud", "Read aloud");
  button.setAttribute("aria-label", "Read message aloud");

  const icons = {
    speak:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>',
    stop:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="none"><rect x="6" y="6" width="12" height="12" rx="2"></rect></svg>',
    error:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
  };

  button.innerHTML = icons.speak;
  updateSpeakButtonVisibility(button);

  button.addEventListener("click", () => {
    if (activeSpeech && activeSpeech.button === button) {
      stopActiveSpeech();
      return;
    }
    speakMessage(messageEl, button, icons);
  });

  return button;
}

// ---------- Chat actions ----------

// The textarea grows with its content (capped at 140px by CSS). The drag handle
// on its top edge switches to a manual height that survives reloads;
// double-clicking the handle returns to the automatic height.
const COMPOSER_HEIGHT_KEY = "penguin_composer_height";
let composerManualHeight = 0;

function composerHeightBounds() {
  const el = dom.messageInput;
  const min = Math.ceil(parseFloat(getComputedStyle(el).minHeight) || 73);
  const max = Math.max(
    min + 40,
    Math.min(420, Math.round(window.innerHeight * 0.65))
  );
  return { min, max };
}

function storeComposerHeight(value) {
  try {
    localStorage.setItem(COMPOSER_HEIGHT_KEY, String(value));
  } catch (error) {
    // No-op.
  }
}

function applyComposerManualHeight(px, options = {}) {
  const { min, max } = composerHeightBounds();
  const value = Math.round(Math.min(max, Math.max(min, px)));
  composerManualHeight = value;
  dom.messageInput.style.height = `${value}px`;
  // Inline max-height overrides the 140px cap while the height is manual.
  dom.messageInput.style.maxHeight = `${value}px`;
  dom.messageInput.style.overflowY = "auto";
  if (options.persist !== false) storeComposerHeight(value);
}

function clearComposerManualHeight() {
  composerManualHeight = 0;
  dom.messageInput.style.maxHeight = "";
  dom.messageInput.style.overflowY = "";
  try {
    localStorage.removeItem(COMPOSER_HEIGHT_KEY);
  } catch (error) {
    // No-op.
  }
  autoResizeInput();
}

function restoreComposerManualHeight() {
  let saved = 0;
  try {
    saved = parseInt(localStorage.getItem(COMPOSER_HEIGHT_KEY) || "", 10);
  } catch (error) {
    saved = 0;
  }
  if (Number.isFinite(saved) && saved > 0) {
    applyComposerManualHeight(saved, { persist: false });
  }
}

// Used when the composer is cleared: a manual height must survive the reset.
function resetComposerInputHeight() {
  if (composerManualHeight > 0) return;
  dom.messageInput.style.height = "42px";
}

function initComposerResize() {
  const handle = dom.composerResize;
  if (!handle || !dom.messageInput) return;

  handle.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = dom.messageInput.getBoundingClientRect().height;
    document.body.classList.add("composer-resizing");

    const onMove = (moveEvent) => {
      const { min, max } = composerHeightBounds();
      const next = Math.min(
        max,
        Math.max(min, startHeight - (moveEvent.clientY - startY))
      );
      applyComposerManualHeight(next, { persist: false });
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.classList.remove("composer-resizing");
      if (composerManualHeight > 0) storeComposerHeight(composerManualHeight);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });

  handle.addEventListener("dblclick", (event) => {
    event.preventDefault();
    clearComposerManualHeight();
  });

  // Keyboard support: focus the handle and use the arrow keys.
  handle.setAttribute("tabindex", "0");
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const current = dom.messageInput.getBoundingClientRect().height;
    const step = event.shiftKey ? 40 : 10;
    applyComposerManualHeight(
      current + (event.key === "ArrowUp" ? step : -step)
    );
  });

  // Keep a manual height inside the bounds when the sidebar is resized.
  window.addEventListener("resize", () => {
    if (composerManualHeight > 0) {
      applyComposerManualHeight(composerManualHeight, { persist: false });
    }
  });
}

function autoResizeInput() {
  // A manual height is owned by the user (drag handle), not by the content.
  if (composerManualHeight > 0) return;
  dom.messageInput.style.height = "42px";
  dom.messageInput.style.height = `${Math.min(dom.messageInput.scrollHeight, 140)}px`;
}

function appendContextChip(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;

  const chip = document.createElement("div");
  chip.className = "context-chip";
  chip.title = "Click to expand/collapse selected text";

  const content = document.createElement("div");
  content.className = "context-chip-text";
  content.textContent = trimmed;
  chip.appendChild(content);

  chip.addEventListener("click", () => {
    chip.classList.toggle("expanded");
  });

  dom.chat.appendChild(chip);
  scrollChatToBottom(true);
  return chip;
}

function updateSendButton() {
  const hasText = dom.messageInput.value.trim().length > 0;
  const hasAttachment = state.attachments.length > 0;
  if (state.generating) {
    dom.sendBtn.disabled = false;
    dom.sendBtn.classList.add("generating");
    dom.sendBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="2"></rect></svg>';
    dom.sendBtn.title = "Stop generation";
  } else {
    dom.sendBtn.classList.remove("generating");
    dom.sendBtn.disabled = !hasText && !hasAttachment;
    dom.sendBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"></path><path d="M22 2 15 22l-4-9-9-4z"></path></svg>';
    dom.sendBtn.title = "Send message";
  }
}

async function submit() {
  if (state.generating) {
    stopGenerating();
    return;
  }

  const userText = dom.messageInput.value.trim();
  if (!userText && !state.attachments.length) return;

  const selectedContext = state.selectedText.trim();
  if (selectedContext) {
    appendContextChip(selectedContext);
    clearSelectedText();
  }

  await runNormalChat({
    userText,
    clearComposer: true,
    selectedContext,
  });
}

async function runNormalChat({ userText, clearComposer, selectedContext }) {
  await runStreamedChat({
    userText,
    clearComposer,
    systemPrompt: "",
    labelName: "",
    selectedContext: selectedContext || state.selectedText,
  });
}

async function runSelectedTool(toolId) {
  const text = state.selectedText.trim();
  if (!text) return;

  if (state.generating) {
    appendSystemMessage("Wait for the current generation to finish first.");
    return;
  }

  const tool = effectiveTools().find((item) => item.id === toolId);
  if (!tool) {
    appendSystemMessage(`Tool "${toolId}" is no longer available.`);
    return;
  }

  await runToolRequest({ tool, userText: text, clearComposer: false });
}

async function runToolRequest({ tool, userText, clearComposer }) {
  await runStreamedChat({
    userText,
    clearComposer,
    systemPrompt: tool.prompt,
    labelName: tool.name,
    selectedContext: "",
    collapseUserText: true,
    modelRef: tool.modelRef || "",
    fallbackModelRef: tool.fallbackModelRef || "",
  });
}

// ---------- Web search (model-decided tool) ----------

function webSearchModelName(override) {
  if (override) return override.model || "";
  if (state.mode === "cloud") return getCloudModelValue();
  return dom.serverModel.value.trim();
}

// Resolves the DeepSeek Search API connection (same provider/key as the chat)
// when the current connection is DeepSeek and the setting is on.
function deepseekSearchConnection(override) {
  if (!state.webSearch.deepseek) return null;
  const useCloud = override ? override.mode === "cloud" : state.mode === "cloud";
  if (!useCloud) return null;
  const provider = override ? override.provider : dom.cloudProvider.value;
  if (provider !== "deepseek") return null;
  const apiKey = String(
    override ? override.apiKey : dom.cloudApiKey.value
  ).trim();
  if (!apiKey) return null;
  const baseUrl = String(
    override
      ? override.baseUrl
      : dom.cloudApiUrl.value.trim() || cloudProviderDefaults("deepseek").url
  ).replace(/\/+$/, "");
  if (!baseUrl) return null;
  return { apiKey, baseUrl };
}

// Endpoint/model capability only: can this connection receive a `tools` array
// at all? Ignores the toggle and the session-only fallback flags.
function isWebSearchEndpointSupported(override) {
  const useCloud = override ? override.mode === "cloud" : state.mode === "cloud";
  const model = webSearchModelName(override);
  if (!model) return false;
  if (useCloud) {
    const provider = override ? override.provider : dom.cloudProvider.value;
    if (cloudProviderKind(provider) !== "openai") return false;
    // DeepSeek's reasoner model cannot call functions.
    if (/reasoner|deepseek-r1/i.test(model)) return false;
    return true;
  }
  // OpenAI-compatible local servers (Ollama, llama.cpp, kobold.cpp, other).
  return true;
}

// True when tools should actually be attached. Requires the composer globe
// toggle; Anthropic, Gemini and Cohere keep working exactly as before.
function isWebSearchAvailable(override) {
  if (!state.webSearch.enabled) return false;
  if (state.webSearch.toolsUnsupported) return false;
  return isWebSearchEndpointSupported(override);
}

// OpenAI's server-side web search uses the Responses API. Only the text-only
// path maps cleanly, so image turns fall back to the client tool loop.
function isNativeOpenaiSearchAvailable(override, messages) {
  if (!state.webSearch.enabled) return false;
  if (!state.webSearch.nativeOpenai) return false;
  if (state.webSearch.nativeUnsupported) return false;
  const useCloud = override ? override.mode === "cloud" : state.mode === "cloud";
  if (!useCloud) return false;
  const provider = override ? override.provider : dom.cloudProvider.value;
  if (provider !== "openai") return false;
  if (!webSearchModelName(override)) return false;
  if (Array.isArray(messages) && messages.some((item) => Array.isArray(item.content))) {
    return false;
  }
  return true;
}

// ---------- Background-tab search fallback ----------
//
// Some browsers (for example Vivaldi with its tracker blocker) reject search
// requests made by an extension page, while the same search URL works when it
// is opened as a normal tab. Retry in a temporary background tab, read the
// rendered results, and close the tab again.
const TAB_SEARCH_TIMEOUT_MS = 15000;
const TAB_SEARCH_RESULT_LIMIT = 6;

// Serialized by the scripting API, so it must not reference anything outside
// its own arguments.
function extractBingResultsFromTab(limit) {
  const results = [];
  for (const block of document.querySelectorAll("li.b_algo")) {
    const anchor = block.querySelector("h2 a");
    if (!anchor) continue;
    const href = anchor.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) continue;
    const snippetEl = block.querySelector(
      ".b_caption p, .b_lineclamp, .b_algoSlug, p"
    );
    results.push({
      title: (anchor.textContent || "").replace(/\s+/g, " ").trim(),
      url: href,
      snippet: (snippetEl?.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300),
    });
    if (results.length >= limit) break;
  }
  return results;
}

async function waitForTabComplete(tabId, timeoutMs, signal) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (signal && signal.aborted) throw tabSearchAbortError();
    let tab = null;
    try {
      tab = await api.tabs.get(tabId);
    } catch (error) {
      throw new Error("Search tab was closed");
    }
    if (tab && tab.status === "complete") return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Search tab timed out");
}

function tabSearchAbortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

async function searchViaBackgroundTab(query, options = {}) {
  const limit = Math.min(
    10,
    Math.max(1, parseInt(options.maxResults, 10) || TAB_SEARCH_RESULT_LIMIT)
  );
  const url =
    "https://www.bing.com/search?q=" +
    encodeURIComponent(query) +
    "&count=10";
  let tab = null;
  try {
    tab = await api.tabs.create({ url, active: false });
    if (!tab || tab.id === undefined || tab.id === null) {
      throw new Error("Could not open a search tab");
    }
    await waitForTabComplete(tab.id, TAB_SEARCH_TIMEOUT_MS, options.signal);
    if (options.signal && options.signal.aborted) throw tabSearchAbortError();
    const injection = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractBingResultsFromTab,
      args: [limit],
    });
    const raw = Array.isArray(injection) && injection[0] ? injection[0].result : [];
    const results = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      const decoded = decodeBingRedirect(item.url);
      if (!/^https?:\/\//i.test(decoded)) continue;
      results.push({ ...item, url: decoded });
    }
    if (!results.length) throw new Error("Bing returned no results");
    const pages = {};
    if (options.fetchPages) {
      const targets = results.slice(0, DEFAULT_PAGE_LIMIT);
      const texts = await Promise.all(
        targets.map((result) =>
          fetchPageText(result.url, { signal: options.signal })
        )
      );
      targets.forEach((result, index) => {
        if (texts[index]) pages[result.url] = texts[index];
      });
    }
    return {
      results,
      engine: "bing-tab",
      block: buildToolResultBlock(query, results, pages),
    };
  } finally {
    if (tab && tab.id !== undefined && tab.id !== null) {
      try {
        await api.tabs.remove(tab.id);
      } catch (error) {
        // The tab may already be closed.
      }
    }
  }
}

function addMessageSources(list, results) {
  for (const result of results || []) {
    const url = result && (result.url || result.uri);
    if (!url) continue;
    if (list.some((item) => item.url === url)) continue;
    list.push({ title: result.title || url, url });
  }
}

function parseToolArguments(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (error) {
    return null;
  }
}

function isToolUnsupportedError(error) {
  const status = error && error.status;
  if (status !== 400 && status !== 404) return false;
  const message = String((error && error.message) || "");
  return /tool|function|unsupported|not supported|does not support/i.test(message);
}

function isNativeSearchUnsupportedError(error) {
  const status = error && error.status;
  if (status !== 400 && status !== 404) return false;
  const message = String((error && error.message) || "");
  return /web_search|web search|responses|tool|unsupported|not supported/i.test(
    message
  );
}

async function runStreamedChat({
  userText,
  clearComposer,
  systemPrompt,
  labelName,
  selectedContext,
  collapseUserText = false,
  modelRef = "",
  fallbackModelRef = "",
}) {
  let override = null;
  if (modelRef) {
    override = await resolveToolConnection(modelRef);
    if (!override) {
      appendSystemMessage(
        "The model selected for this tool is no longer available. Pick another model in Settings > Tools."
      );
      return;
    }
  }

  const configError = validateConnection(override);
  if (configError) {
    appendSystemMessage(configError);
    return;
  }

  const effectiveMode = override ? override.mode : state.mode;
  if (effectiveMode === "cloud") {
    const config = buildRequestConfig([], override);
    if (!(await ensureDataConsent(config.url))) return;
  }

  const contextSize = parseInt(dom.contextSize.value || "8192", 10);
  const estimated = estimateTokens(userText);
  const available = contextSize - 800;
  if (estimated > available) {
    appendSystemMessage(
      `Your message is too large (~${estimated.toLocaleString()} tokens) for the selected context size (${contextSize.toLocaleString()}).`
    );
    return;
  }

  // Trim only the outgoing request. The stored transcript is never cut, so
  // history and saved sessions keep the full conversation.
  let requestHistory = trimHistoryToFit(state.messages, estimated, contextSize);

  const attachmentNames = state.attachments
    .map((a) => a.name)
    .join(", ");
  const displayUserText =
    userText ||
    (attachmentNames ? `[Attached: ${attachmentNames}]` : "");
  appendMessage("user", displayUserText, { collapseUserText });
  if (clearComposer) {
    dom.messageInput.value = "";
    resetComposerInputHeight();
    const composerTab = getActiveTab();
    if (composerTab) composerTab.draft = "";
    autoResizeInput();
  }
  updateSendButton();

  // The selected text has now been placed into the chat, so the
  // "From your selected text" panel/tool buttons are no longer needed.
  clearSelectedText();

  const assistantEl = appendMessage("ai", "");
  const modelLabel = override ? displayModelName(override.model) : getModelLabel();
  let messageLabel =
    [labelName, modelLabel].filter(Boolean).join(" · ") ||
    t("role.assistant", "Assistant");
  const label = assistantEl.querySelector(".message-label");
  if (label) {
    label.textContent = messageLabel;
  }
  assistantEl._rawText = "";
  createReasoningBox(assistantEl);

  const userRequestMessage = buildUserRequestMessage(
    userText,
    selectedContext
  );
  const preamble = [];
  if (systemPrompt) {
    preamble.push({ role: "system", content: systemPrompt });
  }
  if (isWebSearchEndpointSupported(override)) {
    if (!state.webSearch.enabled) {
      preamble.push({ role: "system", content: WEB_SEARCH_OFF_INSTRUCTION });
    } else if (state.webSearch.toolsUnsupported) {
      preamble.push({
        role: "system",
        content: WEB_SEARCH_UNAVAILABLE_INSTRUCTION,
      });
    } else {
      preamble.push({ role: "system", content: WEB_SEARCH_INSTRUCTION });
    }
  }
  const buildAgentMessages = (agentMessages) => [
    ...preamble,
    ...requestHistory.map((item) => ({ role: item.role, content: item.content })),
    userRequestMessage,
    ...agentMessages,
  ];
  clearAttachments();

  // Start every reply in "top" mode: follow the new text until the reply's
  // top edge is pinned at the top of the viewport, then stop.
  autoScrollMode = "top";

  state.generating = true;
  updateSendButton();
  renderTabs();
  setStatus("Connecting...");

  const controller = new AbortController();
  state.abortController = controller;

  try {
    // Fixed two-level chain: the tool's primary model followed by its fallback
    // model. An empty fallback, or the auto-switch setting being off, means
    // there is only the primary attempt and no switching.
    const primaryRef = modelRef || currentQuickModelId() || "";
    const chain = buildFallbackChain({
      primaryRef,
      fallbackRef: fallbackModelRef,
      autoSwitch: state.autoFallback,
    });
    const attemptOverrides = [override];
    if (chain.length > 1) {
      const fallbackOverride = await resolveToolConnection(chain[1]);
      if (fallbackOverride) attemptOverrides.push(fallbackOverride);
    }

    let fullText = "";
    let roundText = "";
    const sources = [];
    const agentMessages = [];
    let round = 0;
    // The last round's stream result, used to tell a finished reply from one
    // whose connection ended without the provider's end marker.
    let lastResult = null;
    const attempts = [];

    for (
      let attemptIndex = 0;
      attemptIndex < attemptOverrides.length;
      attemptIndex += 1
    ) {
      const attemptOverride = attemptOverrides[attemptIndex];
      if (attemptIndex > 0) {
        const attemptError = validateConnection(attemptOverride);
        if (attemptError) {
          attemptOverrides.splice(attemptIndex, 1);
          attemptIndex -= 1;
          continue;
        }
        const attemptConfig = buildRequestConfig([], attemptOverride);
        if (
          attemptOverride.mode === "cloud" &&
          !(await ensureDataConsent(attemptConfig.url))
        ) {
          attemptOverrides.splice(attemptIndex, 1);
          attemptIndex -= 1;
          continue;
        }
        fullText = "";
        roundText = "";
        sources.length = 0;
        agentMessages.length = 0;
        round = 0;
        lastResult = null;
        // Wipe whatever the refused/empty primary attempt streamed so the
        // fallback answer stands alone in the same assistant bubble.
        cancelStreamRender(assistantEl);
        assistantEl._rawText = "";
        assistantEl._rawReasoning = "";
        updateAssistantContent(assistantEl, "");
        renderReasoningContent(assistantEl);
        endThinking(assistantEl);
        messageLabel =
          [labelName, displayModelName(attemptOverride.model)]
            .filter(Boolean)
            .join(" · ") || t("role.assistant", "Assistant");
        if (label) label.textContent = messageLabel;
        setStatus("Connecting...");
      }

      while (true) {
        const toolsActive =
          isWebSearchAvailable(attemptOverride) && round < MAX_SEARCH_ROUNDS;
        requestHistory = trimHistoryToFit(
          state.messages,
          estimated + messagesTokens(agentMessages),
          contextSize
        );
        const requestMessages = buildAgentMessages(agentMessages);
        const nativeSearch =
          toolsActive &&
          isNativeOpenaiSearchAvailable(attemptOverride, requestMessages);
        let result;
        try {
          result = await streamCompletion({
            messages: requestMessages,
            signal: controller.signal,
            override: attemptOverride,
            tools: toolsActive ? [WEB_SEARCH_TOOL] : null,
            nativeSearch,
          onDelta: (delta) => {
            fullText += delta;
            roundText += delta;
            assistantEl._rawText = fullText;
            scheduleStreamRender(assistantEl, "answer");
            scheduleStatus("Generating...");
          },
          onReasoning: (delta) => {
            assistantEl._rawReasoning += delta;
            scheduleStreamRender(assistantEl, "reasoning");
            scheduleStatus("Reasoning...");
          },
        });
      } catch (error) {
        lastResult = null;
        if (!controller.signal.aborted && nativeSearch && isNativeSearchUnsupportedError(error)) {
          state.webSearch.nativeUnsupported = true;
          roundText = "";
          continue;
        }
        if (!controller.signal.aborted && toolsActive && isToolUnsupportedError(error)) {
          state.webSearch.toolsUnsupported = true;
          roundText = "";
          appendSystemMessage(
            "This model/endpoint does not support tool calls, so web search was skipped."
          );
          continue;
        }
        if (
          !controller.signal.aborted &&
          error &&
          error.status &&
          classifyHttpFailure(error.status, error.body || error.message) ===
            "refused"
        ) {
          result = {
            toolCalls: [],
            annotations: [],
            finishReason: "content_filter",
            refusal: error.body || "refused",
            blocked: "",
            terminated: true,
          };
          break;
        }
        throw error;
      }

      lastResult = result;

      if (result && Array.isArray(result.annotations)) {
        addMessageSources(sources, result.annotations);
      }

      if (!toolsActive || !result || !result.toolCalls || !result.toolCalls.length) {
        break;
      }

      agentMessages.push({
        role: "assistant",
        content: roundText || "",
        tool_calls: result.toolCalls,
      });
      roundText = "";

      for (const call of result.toolCalls) {
        const args = parseToolArguments(call.function && call.function.arguments);
        const query =
          (args && typeof args.query === "string" ? args.query.trim() : "") ||
          userText;
        setStatus(`${t("search.searching", "Searching the web")}: ${query}...`);
        let block = "";
        let deepseekDetail = "";
        const deepseekConn = deepseekSearchConnection(attemptOverride);
        if (deepseekConn) {
          setStatus(
            `${t(
              "search.searchingDeepseek",
              "Searching with DeepSeek"
            )}: ${query}...`
          );
          try {
            const results = await deepseekSearch(query, {
              apiKey: deepseekConn.apiKey,
              baseUrl: deepseekConn.baseUrl,
              maxResults: DEFAULT_RESULT_LIMIT,
              needContent: state.webSearch.fetchPages,
              originalQuestion: userText,
              signal: controller.signal,
            });
            if (!results.length) {
              throw new Error("DeepSeek search returned no results");
            }
            const pages = {};
            if (state.webSearch.fetchPages) {
              for (const item of results) {
                const excerpt = (item.content || item.summary || "").slice(
                  0,
                  DEFAULT_PAGE_CHARS
                );
                if (excerpt) pages[item.url] = excerpt;
              }
            }
            addMessageSources(sources, results);
            block = buildToolResultBlock(query, results, pages);
          } catch (error) {
            if (controller.signal.aborted) throw error;
            deepseekDetail = `deepseek: ${
              (error && error.message) || error
            }`;
          }
        }
        if (!block) {
          try {
            const outcome = await searchForTool(query, {
              signal: controller.signal,
              fetchPages: state.webSearch.fetchPages,
            });
            addMessageSources(sources, outcome.results);
            block = outcome.block;
          } catch (searchError) {
            if (controller.signal.aborted) throw searchError;
            const directDetail =
              searchError && searchError.message
                ? searchError.message
                : searchError;
            const detailPrefix = [deepseekDetail, directDetail]
              .filter(Boolean)
              .join("; ");
            if (state.webSearch.tabFallback) {
              setStatus(
                `${t(
                  "search.searchingTab",
                  "Searching in a background tab"
                )}: ${query}...`
              );
              try {
                const outcome = await searchViaBackgroundTab(query, {
                  signal: controller.signal,
                  fetchPages: state.webSearch.fetchPages,
                });
                addMessageSources(sources, outcome.results);
                block = outcome.block;
              } catch (tabError) {
                if (controller.signal.aborted) throw tabError;
                const tabDetail =
                  tabError && tabError.message ? tabError.message : tabError;
                block = `Web search failed: ${detailPrefix}; background tab: ${tabDetail}. Answer with what you know and say the lookup failed.`;
              }
            } else {
              block = `Web search failed: ${detailPrefix}. Answer with what you know and say the lookup failed.`;
            }
          }
        }
        agentMessages.push({
          role: "tool",
          tool_call_id: call.id || `call_${round}`,
          content: block,
        });
      }
        round += 1;
        setStatus("Generating...");
      }

      const failure = classifyFailure({
        text: fullText,
        finishReason: lastResult && lastResult.finishReason,
        refusal: lastResult && lastResult.refusal,
        blocked: lastResult && lastResult.blocked,
        toolCalls: lastResult && lastResult.toolCalls,
      });
      const attemptLabel =
        (attemptOverride && displayModelName(attemptOverride.model)) ||
        getModelLabel() ||
        "current model";
      if (failure) {
        attempts.push({ label: attemptLabel, failure });
        if (attemptIndex < attemptOverrides.length - 1) {
          const nextLabel =
            displayModelName(attemptOverrides[attemptIndex + 1]?.model) ||
            "fallback model";
          appendSystemMessage(
            t(
              "tools.fallbackSwitching",
              "Model {from} failed ({reason}); retrying with {to}."
            )
              .replace("{from}", attemptLabel)
              .replace("{reason}", failure)
              .replace("{to}", nextLabel)
          );
          continue;
        }
        break;
      }
      break;
    }

    const storedUserText = attachmentNames
      ? `${userText}\n\n[Attached: ${attachmentNames}]`
      : userText;
    // `terminated === false` means the stream stopped without [DONE], a
    // finish_reason or any other end marker: keep the partial text but say so.
    const interrupted = !!lastResult && lastResult.terminated === false;

    state.messages.push({ role: "user", content: storedUserText });
    if (fullText.trim()) {
      if (sources.length) renderMessageSources(assistantEl, sources);
      state.messages.push({
        role: "assistant",
        content: fullText,
        label: messageLabel,
        ...(sources.length ? { sources } : {}),
        ...(interrupted ? { interrupted: true } : {}),
      });
      if (interrupted) {
        const note = appendInterruptedNote(assistantEl);
        setStatus(note ? note.textContent : "Done");
      } else {
        setStatus("Done");
      }
    } else {
      assistantEl.remove();
      setStatus("No response content");
      const tried = attemptOverrides.map((item, index) => {
        const name = displayModelName(item && item.model) || "current model";
        const failure = attempts[index] && attempts[index].failure;
        return failure ? `${name} (${failure})` : name;
      });
      appendSystemMessage(
        tried.length > 1
          ? t(
              "tools.fallbackFailed",
              "Both the primary and fallback models failed. Tried: {models}"
            ).replace("{models}", tried.join(", "))
          : "The model returned an empty response."
      );
    }
    await saveCurrentSession();
    renderTabs();
    scheduleTabsSave();
  } catch (error) {
    if (error && error.name === "AbortError") {
      const partial = assistantEl._rawText || "";
      if (partial) {
        assistantEl._rawText = partial + "\n\n[Generation stopped by user]";
        updateAssistantContent(assistantEl, assistantEl._rawText);
      } else {
        assistantEl.remove();
      }
      setStatus("Stopped");
      appendSystemMessage("Generation stopped.");
    } else {
      const message = error && error.message ? error.message : String(error);
      if (assistantEl._rawText) {
        updateAssistantContent(assistantEl, assistantEl._rawText);
      } else {
        assistantEl.remove();
      }
      setStatus("Error");
      appendSystemMessage(`Error: ${message}`);
    }
  } finally {
    state.generating = false;
    state.abortController = null;
    updateSendButton();
    renderTabs();
    // The stream is over: highlight and re-centre the match, because the
    // re-rendered reply may have moved it while it was streaming.
    if (isFindOpen()) refreshFind({ focus: true });
    // Flush any coalesced text before the reply is considered finished.
    flushStreamRender(assistantEl);
    // No animation may survive a stopped/aborted/errored stream.
    endThinking(assistantEl);
    scrollStreamingMessageIntoView(assistantEl);
  }
}

function stopGenerating() {
  if (state.abortController) state.abortController.abort();
}

// Resolves a tool's stored model reference ("server::<type>::<model>" or
// "cloud::<provider>::<model>") into a concrete connection. Returns null for
// an empty or invalid reference.
async function resolveToolConnection(modelRef) {
  const ref = String(modelRef || "").trim();
  if (!ref) return null;

  const [kind, key, ...modelParts] = ref.split("::");
  const model = modelParts.join("::");
  if (!kind || !key || !model) return null;

  if (kind === "cloud") {
    if (
      !isBuiltInCloudProvider(key) &&
      !(state.customCloudProviders || []).some((item) => item.id === key)
    ) {
      state.customCloudProviders = await getCustomCloudProviders();
    }
    const defaults = cloudProviderDefaults(key);
    const stored = await api.storage.local.get([
      `cloud_api_url_${key}`,
      `cloud_api_key_${key}`,
    ]);
    return {
      mode: "cloud",
      provider: key,
      model,
      baseUrl: String(stored[`cloud_api_url_${key}`] || defaults.url || "")
        .trim()
        .replace(/\/+$/, ""),
      apiKey: String(stored[`cloud_api_key_${key}`] || "").trim(),
    };
  }

  if (kind === "server") {
    const defaults = SERVER_DEFAULTS[key];
    if (!defaults) return null;
    const stored = await api.storage.local.get([`server_url_${key}`]);
    return {
      mode: "server",
      serverType: key,
      model,
      baseUrl: String(stored[`server_url_${key}`] || defaults.url || "")
        .trim()
        .replace(/\/+$/, ""),
    };
  }

  return null;
}

function validateConnection(override) {
  if (override) {
    if (override.mode === "cloud") {
      if (!override.baseUrl) {
        return `Cloud API URL is missing for ${cloudProviderLabel(
          override.provider
        )}. Open settings and enter it.`;
      }
      if (!override.apiKey) {
        return `Cloud API key is missing for ${cloudProviderLabel(
          override.provider
        )}. Open settings and paste your key.`;
      }
      return "";
    }
    if (!override.baseUrl) {
      return `${serverTypeLabel(
        override.serverType
      )} endpoint URL is missing. Open settings and enter it.`;
    }
    if (override.serverType === "ollama" && !override.model) {
      return "Model name is required for Ollama endpoints.";
    }
    return "";
  }

  if (state.mode === "server") {
    const url = dom.serverUrl.value.trim();
    if (!url) return "Server endpoint URL is missing. Open settings and enter it.";
    if (dom.serverType.value === "ollama" && !dom.serverModel.value.trim()) {
      return "Model name is required for Ollama endpoints.";
    }
  } else {
    const key = dom.cloudApiKey.value.trim();
    if (!key) return "Cloud API key is missing. Open settings and paste your key.";
  }
  return "";
}

function getModelLabel() {
  try {
    if (state.mode === "cloud") {
      return displayModelName(getCloudModelValue());
    }
    return displayModelName(dom.serverModel.value.trim());
  } catch (error) {
    return "";
  }
}

async function clearChat() {
  if (state.generating) stopGenerating();
  hideHistoryPanel();
  clearSelectedText();

  const tab = getActiveTab();
  if (tab && tab.messages.length > 0) {
    await saveTabSession(tab);
  }
  if (tab) {
    tab.sessionId = createSessionId();
    tab.messages = [];
    tab.attachments = [];
    tab.title = "";
    tab.draft = "";
  }
  dom.chat.innerHTML = "";
  dom.messageInput.value = "";
  resetComposerInputHeight();
  autoResizeInput();
  renderAttachmentList();
  setStatus("Ready");
  appendSystemMessage("Chat cleared. Starting a new session.");
  updateSendButton();
  renderTabs();
  scheduleTabsSave();
}

// ---------- Chat tabs (multiple concurrent conversations) ----------

function createTabId() {
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function createTabObject(modelId) {
  return {
    id: createTabId(),
    title: "",
    messages: [],
    attachments: [],
    draft: "",
    modelId: modelId || "",
    sessionId: createSessionId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function ensureFirstTab() {
  if (!state.tabs.length) {
    const tab = createTabObject(currentQuickModelId());
    state.tabs = [tab];
    state.activeTabId = tab.id;
  }
  if (!getActiveTab()) state.activeTabId = state.tabs[0].id;
}

function tabDisplayTitle(tab) {
  if (!tab) return t("tab.untitled", "New chat");
  if (tab.title) return tab.title;
  const first = tab.messages.find((item) => item.role === "user");
  const text = String((first && first.content) || "").trim();
  if (!text) return t("tab.untitled", "New chat");
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

// Tab pills show at most six characters (code points, so CJK counts as one)
// plus an ellipsis; the full title is available in the tooltip.
const TAB_PILL_CHARS = 6;

function shortTabTitle(title) {
  const text = String(title || "").trim();
  if (!text) return t("tab.untitled", "New chat");
  const chars = Array.from(text);
  return chars.length > TAB_PILL_CHARS
    ? `${chars.slice(0, TAB_PILL_CHARS).join("")}…`
    : text;
}

async function loadTabs() {
  try {
    const result = await api.storage.local.get([CHAT_TABS_KEY]);
    const payload = result[CHAT_TABS_KEY];
    if (!payload || !Array.isArray(payload.tabs) || !payload.tabs.length) {
      return;
    }
    state.tabs = payload.tabs.map((tab) => ({
      id: typeof tab.id === "string" && tab.id ? tab.id : createTabId(),
      title: typeof tab.title === "string" ? tab.title : "",
      messages: Array.isArray(tab.messages)
        ? tab.messages.map((m) => ({
            role: m.role,
            content:
              typeof m.content === "string"
                ? m.content
                : String(m.content || ""),
            ...(m.label ? { label: m.label } : {}),
            ...(m.interrupted ? { interrupted: true } : {}),
          }))
        : [],
      attachments: [],
      draft: "",
      modelId: typeof tab.modelId === "string" ? tab.modelId : "",
      sessionId:
        typeof tab.sessionId === "string" && tab.sessionId
          ? tab.sessionId
          : createSessionId(),
      createdAt: typeof tab.createdAt === "number" ? tab.createdAt : Date.now(),
      updatedAt: typeof tab.updatedAt === "number" ? tab.updatedAt : Date.now(),
    }));
    state.activeTabId = state.tabs.some((tab) => tab.id === payload.activeTabId)
      ? payload.activeTabId
      : state.tabs[0].id;
  } catch (error) {
    // No-op.
  }
}

async function saveTabs() {
  const payload = {
    activeTabId: state.activeTabId,
    tabs: state.tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      modelId: tab.modelId,
      sessionId: tab.sessionId,
      messages: tab.messages.map((m) => ({
        role: m.role,
        content:
          typeof m.content === "string" ? m.content : String(m.content || ""),
        ...(m.label ? { label: m.label } : {}),
        ...(m.interrupted ? { interrupted: true } : {}),
      })),
      createdAt: tab.createdAt,
      updatedAt: tab.updatedAt,
    })),
  };
  try {
    await api.storage.local.set({ [CHAT_TABS_KEY]: payload });
  } catch (error) {
    reportStorageError("chats", error);
  }
}

// Saving used to fail silently, which looked like lost chat history. Surface it
// in the status area instead.
function reportStorageError(scope, error) {
  const detail = error && error.message ? error.message : String(error || "");
  setStatus(`Could not save ${scope}: ${detail || "storage error"}`);
  console.error(`[TuxAI] Failed to save ${scope}`, error);
}

let tabsSaveTimer = null;

function scheduleTabsSave() {
  if (tabsSaveTimer) clearTimeout(tabsSaveTimer);
  tabsSaveTimer = setTimeout(() => {
    tabsSaveTimer = null;
    saveTabs();
  }, 400);
}

function renderTabs() {
  // Sync the new-tab button first: it has to be disabled (and red) as soon as the
  // fourth chat exists, including the single-tab case where the strip is hidden.
  const atLimit = state.tabs.length >= MAX_CHAT_TABS;
  if (dom.newTabBtn) {
    const key = atLimit ? "composer.tabLimit" : "composer.newTab";
    const fallback = atLimit ? "Tab limit reached (4 tabs)" : "New tab";
    dom.newTabBtn.disabled = atLimit;
    dom.newTabBtn.classList.toggle("at-limit", atLimit);
    dom.newTabBtn.setAttribute("data-i18n-title", key);
    dom.newTabBtn.setAttribute("data-i18n-aria-label", key);
    dom.newTabBtn.title = t(key, fallback);
    dom.newTabBtn.setAttribute("aria-label", t(key, fallback));
  }
  if (!dom.chatTabs) return;
  dom.chatTabs.innerHTML = "";
  // Pills live in the composer's bottom tab row; that row stays visible for
  // the new-tab button, only the strip is hidden while a single chat exists.
  const multi = state.tabs.length > 1;
  dom.chatTabs.hidden = !multi;
  if (!multi) return;

  for (const tab of state.tabs) {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "chat-tab" + (tab.id === state.activeTabId ? " active" : "");
    button.disabled = state.generating;
    const fullTitle = tabDisplayTitle(tab);
    // The full title stays in the tooltip; the pill itself is kept short so a
    // few conversations fit side by side in the chips row.
    button.title = fullTitle;

    const label = document.createElement("span");
    label.className = "chat-tab-title";
    label.textContent = shortTabTitle(fullTitle);
    button.appendChild(label);

    const close = document.createElement("span");
    close.className = "chat-tab-close";
    close.title = t("tab.close", "Close tab");
    close.setAttribute("role", "button");
    close.setAttribute("aria-label", t("tab.close", "Close tab"));
    close.innerHTML =
      '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      closeTab(tab.id);
    });
    button.appendChild(close);

    button.addEventListener("click", () => {
      activateTab(tab.id);
    });

    dom.chatTabs.appendChild(button);
  }
}

async function applyActiveTab() {
  const tab = getActiveTab();
  if (tab && tab.modelId && tab.modelId !== currentQuickModelId()) {
    await applyModelToConnection(tab.modelId, { silent: true });
  }
  renderChatFromState();
  renderAttachmentList();
  dom.messageInput.value = tab ? tab.draft || "" : "";
  autoResizeInput();
  updateSendButton();
  renderTabs();
  scrollChatToBottom(true);
}

function newTab() {
  if (state.generating) {
    appendSystemMessage("Wait for the current generation to finish first.");
    return;
  }
  // Guard the cap in code as well: the button is disabled at the limit, but
  // other entry points must not be able to open one more conversation.
  if (state.tabs.length >= MAX_CHAT_TABS) {
    setStatus(t("composer.tabLimit", "Tab limit reached (4 tabs)"));
    return;
  }
  const current = getActiveTab();
  const modelId =
    current && current.modelId ? current.modelId : currentQuickModelId();
  const tab = createTabObject(modelId);
  state.tabs.push(tab);
  state.activeTabId = tab.id;
  applyActiveTab();
  clearSelectedText();
  scheduleTabsSave();
  dom.messageInput.focus();
}

function activateTab(id) {
  if (id === state.activeTabId) return;
  if (state.generating) {
    setStatus("Wait for the current generation to finish.");
    return;
  }
  if (!state.tabs.some((tab) => tab.id === id)) return;
  state.activeTabId = id;
  applyActiveTab();
  scheduleTabsSave();
  dom.messageInput.focus();
}

async function closeTab(id) {
  if (state.generating) {
    appendSystemMessage("Wait for the current generation to finish first.");
    return;
  }
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return;

  const tab = state.tabs[index];
  await saveTabSession(tab);
  state.tabs.splice(index, 1);

  if (!state.tabs.length) {
    const fresh = createTabObject(tab.modelId || currentQuickModelId());
    state.tabs.push(fresh);
    state.activeTabId = fresh.id;
  } else if (state.activeTabId === id) {
    const next = state.tabs[Math.min(index, state.tabs.length - 1)];
    state.activeTabId = next.id;
  }

  applyActiveTab();
  scheduleTabsSave();
}

// ---------- Find in chat ----------
// Only the active tab is searched. Matching runs on the rendered text of each
// message bubble (what the user actually reads), so the counter and the
// painted ranges always agree. Ranges are rebuilt whenever the conversation
// changes (tab switch, session open, stream end).
//
// Highlighting uses the CSS Custom Highlight API, which paints ranges without
// touching the DOM: streaming re-renders, collapsed quotes, copy buttons and
// code blocks keep working unchanged.

const FIND_HIGHLIGHT = "tuxai-find";
const FIND_HIGHLIGHT_ACTIVE = "tuxai-find-active";
const FIND_MAX_MATCHES = 500;
const FIND_DEBOUNCE_MS = 120;
// Extra top padding while the find bar is open: bar height (36) + 8px gap.
const FIND_BAR_OFFSET = 44;
// Breathing room between the bar / chat edge and a highlighted match.
const FIND_VIEW_MARGIN = 12;

function supportsFindHighlight() {
  return (
    typeof CSS !== "undefined" &&
    !!CSS.highlights &&
    typeof Highlight === "function" &&
    typeof Range === "function"
  );
}

function messageElements() {
  if (!dom.chat) return [];
  return Array.from(dom.chat.querySelectorAll(".message"));
}

// Concatenated text of a bubble plus the text nodes it came from, so a
// character offset can be turned back into a DOM position.
function bubbleTextIndex(messageEl) {
  const bubble = messageEl.querySelector(".bubble");
  const nodes = [];
  const starts = [];
  let text = "";
  if (!bubble) return { text, nodes, starts };

  const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (parent && (parent.tagName === "SCRIPT" || parent.tagName === "STYLE")) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let node = walker.nextNode();
  while (node) {
    starts.push(text.length);
    nodes.push(node);
    text += node.nodeValue;
    node = walker.nextNode();
  }
  return { text, nodes, starts };
}

function locateFindOffset(index, offset) {
  const { nodes, starts } = index;
  if (!nodes.length) return null;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    if (offset >= starts[i]) {
      const local = Math.min(offset - starts[i], nodes[i].nodeValue.length);
      return { node: nodes[i], offset: local };
    }
  }
  return { node: nodes[0], offset: 0 };
}

function collectFindMatches() {
  const query = state.find.query.toLowerCase();
  const matches = [];
  if (!query) return matches;

  const messages = messageElements();
  for (let msgIndex = 0; msgIndex < messages.length; msgIndex += 1) {
    const index = bubbleTextIndex(messages[msgIndex]);
    if (!index.text) continue;
    const haystack = index.text.toLowerCase();
    let from = 0;
    while (matches.length < FIND_MAX_MATCHES) {
      const at = haystack.indexOf(query, from);
      if (at === -1) break;
      matches.push({ msgIndex, start: at, end: at + query.length, range: null });
      from = at + query.length;
    }
    if (matches.length >= FIND_MAX_MATCHES) break;
  }
  return matches;
}

function buildFindRanges() {
  const messages = messageElements();
  for (const match of state.find.matches) {
    match.range = null;
    const el = messages[match.msgIndex];
    if (!el) continue;
    match.range = buildFindRangeFor(match, el);
  }
}

// Rebuilds the DOM range for one match. Also used right before scrolling:
// a live reply re-renders its markdown (new text nodes), which leaves the
// ranges built earlier detached and therefore empty.
function buildFindRangeFor(match, messageEl) {
  if (!match || !messageEl) return null;
  const index = bubbleTextIndex(messageEl);
  const start = locateFindOffset(index, match.start);
  const end = locateFindOffset(index, match.end);
  if (!start || !end) return null;
  try {
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  } catch (error) {
    return null;
  }
}

function clearFindHighlights() {
  if (!supportsFindHighlight()) return;
  CSS.highlights.delete(FIND_HIGHLIGHT);
  CSS.highlights.delete(FIND_HIGHLIGHT_ACTIVE);
}

function paintFindHighlights() {
  clearFindHighlights();
  if (!supportsFindHighlight()) return;

  const ranges = [];
  for (const match of state.find.matches) {
    if (match.range) ranges.push(match.range);
  }
  if (ranges.length) {
    CSS.highlights.set(FIND_HIGHLIGHT, new Highlight(...ranges));
  }
  const active = state.find.matches[state.find.index];
  if (active && active.range) {
    CSS.highlights.set(FIND_HIGHLIGHT_ACTIVE, new Highlight(active.range));
  }
}

// Collapsed user quotes render only their first line, so the full text has to
// be visible before matching. Each expansion is undone when the bar closes.
function expandQuotesForFind() {
  for (const el of messageElements()) {
    if (!el._collapsed) continue;
    toggleUserMessageCollapse(el);
    state.find.restore.push(() => {
      if (el.isConnected && !el._collapsed) toggleUserMessageCollapse(el);
    });
  }
}

function expandReasoningForFind(messageEl) {
  const box = messageEl && messageEl._reasoningBox;
  if (!box || box.classList.contains("expanded")) return;
  box.classList.add("expanded");
  state.find.restore.push(() => {
    if (box.isConnected) box.classList.remove("expanded");
  });
}

function restoreFindExpansion() {
  while (state.find.restore.length) {
    const undo = state.find.restore.pop();
    try {
      undo();
    } catch (error) {
      // The element may have been re-rendered away; nothing to restore.
    }
  }
}

function updateFindCount() {
  const total = state.find.matches.length;
  const current = total ? state.find.index + 1 : 0;
  if (dom.findCount) {
    dom.findCount.textContent = `${current}/${total}`;
    dom.findCount.classList.toggle("empty", !!state.find.query && total === 0);
  }
  if (dom.findPrev) dom.findPrev.disabled = total === 0;
  if (dom.findNext) dom.findNext.disabled = total === 0;
}

let findFlashEl = null;
let findFlashTimer = null;

function flashFindMessage(messageEl) {
  if (findFlashEl) findFlashEl.classList.remove("find-flash");
  if (findFlashTimer) clearTimeout(findFlashTimer);
  findFlashEl = messageEl;
  messageEl.classList.add("find-flash");
  findFlashTimer = setTimeout(() => {
    if (findFlashEl) findFlashEl.classList.remove("find-flash");
    findFlashEl = null;
    findFlashTimer = null;
  }, 700);
}

function focusFindMatch(target, options = {}) {
  const total = state.find.matches.length;
  if (!total) {
    updateFindCount();
    paintFindHighlights();
    return;
  }
  const scroll = options.scroll !== false;
  state.find.index = ((target % total) + total) % total;

  const match = state.find.matches[state.find.index];
  const el = messageElements()[match.msgIndex];
  updateFindCount();
  if (!el) {
    paintFindHighlights();
    return;
  }

  // Expanding folded reasoning does not change text nodes, so ranges stay
  // valid; expanding a folded quote does, and is handled before matching.
  expandReasoningForFind(el);
  paintFindHighlights();
  if (scroll) {
    scrollFindMatchIntoView(match, el);
    flashFindMessage(el);
  }
}

// Scroll so the highlighted words themselves sit in the middle of the usable
// chat area, not just the message. Long replies are several screens tall, so
// centring the message leaves the match at the top (under the find bar) or at
// the bottom, which is exactly what the user could not see.
function scrollFindMatchIntoView(match, messageEl) {
  if (!dom.chat) return;
  const chatRect = dom.chat.getBoundingClientRect();
  // The interface scale is applied with CSS `zoom`, so getBoundingClientRect()
  // returns visual pixels while scrollTop/scrollHeight/clientHeight stay in
  // layout pixels. Without this conversion a 125% scale overshoots (and 80%
  // undershoots) by the scale factor, which left matches invisible.
  const layoutHeight = dom.chat.clientHeight;
  const scale = layoutHeight > 0 ? chatRect.height / layoutHeight : 1;
  const toScrollY = (viewportY) => (viewportY - chatRect.top) / scale;

  // The bar floats over the chat, so the usable area starts below its bottom
  // edge; the chat's own padding already keeps text off the other edges.
  const barRect = !dom.findBar.hidden
    ? dom.findBar.getBoundingClientRect()
    : null;
  const topInset = Math.max(
    FIND_VIEW_MARGIN,
    barRect ? toScrollY(barRect.bottom) + FIND_VIEW_MARGIN : 0
  );
  const visibleTop = topInset;
  const visibleBottom = layoutHeight - FIND_VIEW_MARGIN;
  const usable = Math.max(1, visibleBottom - visibleTop);
  const maxScroll = dom.chat.scrollHeight - layoutHeight;

  const collectRects = () =>
    match && match.range ? Array.from(match.range.getClientRects()) : [];
  let rects = collectRects();
  if (!rects.length && messageEl && match) {
    // The range may point at text nodes that a re-render replaced.
    match.range = buildFindRangeFor(match, messageEl);
    rects = collectRects();
  }

  if (!rects.length) {
    // Last resort: at least bring the message's top edge below the bar instead
    // of letting scrollIntoView push a very tall message's top to the viewport
    // edge, where the match may be hidden.
    if (!messageEl) return;
    const msgTop = toScrollY(messageEl.getBoundingClientRect().top);
    const next = Math.min(
      maxScroll,
      Math.max(0, dom.chat.scrollTop + (msgTop - visibleTop))
    );
    dom.chat.scrollTo({ top: next, behavior: "instant" });
    return;
  }

  const target = rects[0];
  const matchCenter =
    toScrollY(target.top) + target.height / scale / 2;
  const delta = matchCenter - (visibleTop + usable / 2);
  if (Math.abs(delta) < 1) return;

  // Instant, not smooth: a smooth animation can be interrupted by the next
  // keystroke or a streaming re-render and stop halfway, leaving the match
  // under the bar. Browser find jumps instantly too.
  const next = Math.min(maxScroll, Math.max(0, dom.chat.scrollTop + delta));
  dom.chat.scrollTo({ top: next, behavior: "instant" });
}

// The find bar floats over the chat, so the first message would be covered
// whenever the chat is scrolled to the top. Adding the bar's height to the
// chat's top padding (and subtracting it from scrollTop) keeps the text where
// the user already had it while freeing that strip.
function setFindOffset(open) {
  if (!dom.chat) return;
  const active = dom.chat.classList.contains("find-open");
  if (active === open) return;
  const before = dom.chat.scrollTop;
  dom.chat.classList.toggle("find-open", open);
  // Near the very top scrollTop cannot be negative, so the compensation would
  // slide the first messages under the bar instead of keeping them in place.
  // There the padding wins and the text simply moves down out of the way.
  const target = open
    ? before < FIND_BAR_OFFSET
      ? 0
      : before + FIND_BAR_OFFSET
    : Math.max(0, before - FIND_BAR_OFFSET);
  dom.chat.scrollTo({ top: target, behavior: "instant" });
}

function refreshFind(options = {}) {
  if (!isFindOpen()) return;
  const resetIndex = options.resetIndex === true;
  const focus = options.focus === true;

  expandQuotesForFind();
  state.find.matches = collectFindMatches();

  if (resetIndex) state.find.index = 0;
  if (state.find.index >= state.find.matches.length) state.find.index = 0;
  updateFindCount();

  // Do not paint or scroll while a reply streams in: the markdown body is
  // re-rendered every few dozen milliseconds and auto-scroll owns the view.
  if (state.generating) {
    clearFindHighlights();
    return;
  }

  buildFindRanges();
  if (focus) {
    focusFindMatch(state.find.index);
  } else {
    paintFindHighlights();
  }
}

function isFindOpen() {
  return !!dom.findBar && !dom.findBar.hidden;
}

function openFindBar() {
  if (!dom.findBar) return;
  if (!dom.settingsPanel.hidden) toggleSettingsPanel();
  if (!dom.historyPanel.hidden) hideHistoryPanel();

  dom.findBar.hidden = false;
  setFindOffset(true);
  dom.findToggle.classList.add("active");
  dom.findToggle.setAttribute("aria-expanded", "true");
  dom.findInput.focus();
  dom.findInput.select();

  // Pick up text typed but not yet applied (closed before the debounce fired).
  state.find.query = dom.findInput.value;
  if (state.find.query) refreshFind({ focus: true });
  else updateFindCount();
}

function closeFindBar() {
  if (!dom.findBar) return;
  dom.findBar.hidden = true;
  setFindOffset(false);
  dom.findToggle.classList.remove("active");
  dom.findToggle.setAttribute("aria-expanded", "false");
  clearFindHighlights();
  restoreFindExpansion();
  state.find.matches = [];
  state.find.index = 0;
  updateFindCount();
  if (dom.messageInput) dom.messageInput.focus();
}

let findUpdateTimer = null;
let findRefreshTimer = null;

// Streaming re-renders the reply body many times per second; coalesce the
// counter refresh the same way the renderer coalesces markdown updates.
function scheduleFindRefresh(delay = 200) {
  if (!isFindOpen()) return;
  if (findRefreshTimer) clearTimeout(findRefreshTimer);
  findRefreshTimer = setTimeout(() => {
    findRefreshTimer = null;
    if (isFindOpen()) refreshFind();
  }, delay);
}

function scheduleFindUpdate() {
  if (findUpdateTimer) clearTimeout(findUpdateTimer);
  findUpdateTimer = setTimeout(() => {
    findUpdateTimer = null;
    state.find.query = dom.findInput.value;
    refreshFind({ resetIndex: true, focus: true });
  }, FIND_DEBOUNCE_MS);
}

function stepFind(delta) {
  if (!state.find.matches.length) return;
  refreshFind({ focus: false });
  focusFindMatch(state.find.index + delta);
}

function bindFindControls() {
  if (!dom.findToggle || !dom.findBar) return;

  dom.findToggle.addEventListener("click", () => {
    if (isFindOpen()) closeFindBar();
    else openFindBar();
  });  dom.findClose.addEventListener("click", closeFindBar);
  dom.findPrev.addEventListener("click", () => stepFind(-1));
  dom.findNext.addEventListener("click", () => stepFind(1));
  dom.findInput.addEventListener("input", scheduleFindUpdate);
  dom.findInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (findUpdateTimer) {
        clearTimeout(findUpdateTimer);
        findUpdateTimer = null;
        state.find.query = dom.findInput.value;
        refreshFind({ resetIndex: true, focus: true });
      } else {
        stepFind(event.shiftKey ? -1 : 1);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      // Keep the document-level Escape handler from also closing a panel.
      event.stopPropagation();
      closeFindBar();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      stepFind(-1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      stepFind(1);
    }
  });
}

// ---------- Chat sessions ----------

function createSessionId() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sessionTitleFromMessages(messages) {
  const first = messages.find((item) => item.role === "user");
  const text = String((first && first.content) || "").trim();
  return text.length > 48 ? `${text.slice(0, 48)}…` : text || "Untitled chat";
}

async function loadChatSessions() {
  try {
    const result = await api.storage.local.get([CHAT_SESSIONS_KEY]);
    state.sessions = Array.isArray(result[CHAT_SESSIONS_KEY])
      ? result[CHAT_SESSIONS_KEY]
      : [];
  } catch (error) {
    state.sessions = [];
  }
}

async function saveChatSessions() {
  try {
    await api.storage.local.set({ [CHAT_SESSIONS_KEY]: state.sessions });
  } catch (error) {
    reportStorageError("chat history", error);
  }
}

async function saveTabSession(tab) {
  if (!tab || !tab.messages.length) return;
  if (!tab.sessionId) tab.sessionId = createSessionId();

  const existing = state.sessions.find((s) => s.id === tab.sessionId);
  const title = existing ? existing.title : sessionTitleFromMessages(tab.messages);
  const session = {
    id: tab.sessionId,
    title,
    ...(existing && existing.titleLocked ? { titleLocked: true } : {}),
    createdAt: existing ? existing.createdAt : tab.createdAt || Date.now(),
    updatedAt: Date.now(),
    messages: tab.messages.map((m) => ({
      role: m.role,
      content: typeof m.content === "string" ? m.content : String(m.content || ""),
      ...(m.label ? { label: m.label } : {}),
      ...(Array.isArray(m.sources) && m.sources.length
        ? { sources: m.sources.map((s) => ({ title: s.title, url: s.url })) }
        : {}),
      ...(m.interrupted ? { interrupted: true } : {}),
    })),
  };

  tab.title = title;
  tab.updatedAt = Date.now();
  state.sessions = [session].concat(
    state.sessions.filter((s) => s.id !== session.id)
  );
  await saveChatSessions();
}

async function saveCurrentSession() {
  await saveTabSession(getActiveTab());
}

function renderChatFromState() {
  dom.chat.innerHTML = "";
  for (const item of state.messages) {
    // Stored messages use the API role "assistant"; the UI class is "ai".
    const role = item.role === "assistant" ? "ai" : item.role;
    appendMessage(role, item.content, {
      label: item.label,
      sources: item.sources,
      interrupted: item.interrupted,
    });
  }
  scrollChatToBottom(true);
  // Re-index the new DOM: the find bar covers the active tab only.
  if (isFindOpen()) refreshFind();
}

function renderHistoryList() {
  dom.historyList.innerHTML = "";

  if (!state.sessions.length) {
    dom.historyList.textContent = "No previous chat sessions yet.";
    return;
  }

  for (const session of state.sessions) {
    const item = document.createElement("div");
    item.className = "history-item";

    const main = document.createElement("div");
    main.className = "history-item-main";

    const title = document.createElement("div");
    title.className = "history-item-title";
    title.textContent = session.title || "Untitled chat";
    main.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "history-item-meta";
    const date = new Date(session.updatedAt || session.createdAt || Date.now());
    meta.textContent = `${date.toLocaleString()} · ${(session.messages || []).length} messages`;
    main.appendChild(meta);

    item.appendChild(main);

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "history-item-edit";
    editButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
    editButton.title = t("history.edit", "Edit chat title");
    editButton.setAttribute("aria-label", t("history.edit", "Edit chat title"));
    editButton.addEventListener("click", (event) => {
      event.stopPropagation();
      openChatEditor(session.id);
    });
    item.appendChild(editButton);

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "history-item-delete";
    deleteButton.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
    deleteButton.title = "Delete this session";
    deleteButton.setAttribute("aria-label", "Delete this session");
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteSession(session.id);
    });
    item.appendChild(deleteButton);

    item.addEventListener("click", () => {
      openSession(session.id);
    });

    dom.historyList.appendChild(item);
  }
}

async function deleteSession(sessionId) {
  if (state.editingSessionId === sessionId) closeHistoryEdit();
  state.sessions = state.sessions.filter((s) => s.id !== sessionId);

  for (const tab of state.tabs) {
    if (tab.sessionId !== sessionId) continue;
    tab.sessionId = createSessionId();
    if (tab.id === state.activeTabId) {
      tab.messages = [];
      tab.attachments = [];
      tab.title = "";
      dom.chat.innerHTML = "";
      renderAttachmentList();
      setStatus("Ready");
      updateSendButton();
    }
  }

  await saveChatSessions();
  renderTabs();
  scheduleTabsSave();
  renderHistoryList();
}

// ---------- Edit chat session (title + message bodies) ----------
// The edit UI lives in its own browser window (editor/editor.html) so it is not
// clamped to the sidebar width and can be moved/resized freely. The in-sidebar
// popup below stays as a fallback for browsers without the windows API.
const CHAT_EDITOR_BOUNDS_KEY = "penguin_chat_editor_bounds";

async function openChatEditor(sessionId) {
  if (!sessionById(sessionId)) return;
  if (!api.windows || typeof api.windows.create !== "function") {
    openHistoryEdit(sessionId);
    return;
  }

  try {
    const bounds = await editorWindowBounds();
    const url = `${api.runtime.getURL(
      "editor/editor.html"
    )}?session=${encodeURIComponent(sessionId)}`;
    const createInfo = {
      url,
      type: "popup",
      width: bounds.width,
      height: bounds.height,
      focused: true,
    };
    if (Number.isFinite(bounds.left)) createInfo.left = bounds.left;
    if (Number.isFinite(bounds.top)) createInfo.top = bounds.top;
    await api.windows.create(createInfo);
    return;
  } catch (error) {
    // Fall through to the in-sidebar popup.
  }

  openHistoryEdit(sessionId);
}

// Reuse the last editor window bounds, otherwise open it near the right edge of
// the current browser window (roughly where the sidebar is).
async function editorWindowBounds() {
  try {
    const stored = await api.storage.local.get([CHAT_EDITOR_BOUNDS_KEY]);
    const saved = stored[CHAT_EDITOR_BOUNDS_KEY];
    if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
      return {
        width: Math.max(360, Math.round(saved.width)),
        height: Math.max(320, Math.round(saved.height)),
        left: Number.isFinite(saved.left) ? Math.round(saved.left) : undefined,
        top: Number.isFinite(saved.top) ? Math.round(saved.top) : undefined,
      };
    }
  } catch (error) {
    // Fall through to the computed default.
  }

  try {
    const win = await api.windows.getCurrent();
    if (win && Number.isFinite(win.width) && Number.isFinite(win.height)) {
      const width = Math.min(640, Math.max(420, Math.round(win.width * 0.55)));
      const height = Math.min(860, Math.max(420, Math.round(win.height * 0.85)));
      return {
        width,
        height,
        left: Math.round((win.left || 0) + win.width - width - 32),
        top: Math.round((win.top || 0) + 48),
      };
    }
  } catch (error) {
    // Fall through to the static default.
  }

  return { width: 560, height: 760 };
}

// Called when the standalone editor (or another window) rewrites the session
// list. Mirror the change into the open tabs and repaint, but never let a
// self-write bounce back (the JSON compare catches that).
function applyExternalSessions(sessions) {
  if (!Array.isArray(sessions)) return;
  if (JSON.stringify(sessions) === JSON.stringify(state.sessions)) return;

  const previous = new Map(state.sessions.map((item) => [item.id, item]));
  state.sessions = sessions;

  let activeChanged = false;
  let titlesChanged = false;

  for (const tab of state.tabs) {
    // A live reply owns tab.messages; do not swap them mid-stream.
    if (tab.id === state.activeTabId && state.generating) continue;

    const before = previous.get(tab.sessionId);
    const after = sessions.find((item) => item.id === tab.sessionId);
    if (!before || !after) continue;

    const title = after.title || "";
    if (title !== tab.title) {
      tab.title = title;
      titlesChanged = true;
    }

    if (
      JSON.stringify(after.messages || []) !==
      JSON.stringify(before.messages || [])
    ) {
      tab.messages = (after.messages || []).map((message) => ({ ...message }));
      if (tab.id === state.activeTabId) activeChanged = true;
    }
  }

  if (dom.historyPanel && !dom.historyPanel.hidden) renderHistoryList();
  if (activeChanged) renderChatFromState();
  if (titlesChanged || activeChanged) {
    renderTabs();
    scheduleTabsSave();
  }
}

function openHistoryEdit(sessionId) {
  const session = state.sessions.find((s) => s.id === sessionId);
  if (!session) return;

  state.editingSessionId = session.id;
  state.editingMessageCount = (session.messages || []).length;
  dom.historyEditInput.value = session.title || "";
  // Reveal first: textarea auto-sizing needs layout, so measuring while the
  // overlay is still hidden would clamp every bubble to its min-height.
  dom.historyEditOverlay.hidden = false;
  renderHistoryEditMessages(session.messages || []);
  dom.historyEditInput.focus();
  dom.historyEditInput.select();
}

function renderHistoryEditMessages(messages) {
  dom.historyEditMessages.innerHTML = "";

  if (!messages.length) {
    const empty = document.createElement("div");
    empty.className = "history-edit-role";
    empty.textContent = t("history.editNoMessages", "This chat has no messages.");
    dom.historyEditMessages.appendChild(empty);
    return;
  }

  messages.forEach((message, index) => {
    const row = document.createElement("div");
    row.className = "history-edit-msg";

    const head = document.createElement("div");
    head.className = "history-edit-msg-head";

    const role = document.createElement("div");
    role.className = "history-edit-role";
    role.textContent =
      message.role === "user"
        ? t("role.you", "You")
        : message.label || t("role.assistant", "Assistant");
    head.appendChild(role);

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "history-edit-clear";
    clearButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
    clearButton.title = t("history.editDelete", "Delete this message");
    clearButton.setAttribute(
      "aria-label",
      t("history.editDelete", "Delete this message")
    );
    head.appendChild(clearButton);
    row.appendChild(head);

    const textarea = document.createElement("textarea");
    textarea.className = "history-edit-textarea";
    textarea.rows = 2;
    textarea.spellcheck = false;
    textarea.value = typeof message.content === "string" ? message.content : String(message.content || "");
    textarea.dataset.messageIndex = String(index);
    // Enter inserts a newline here, so Esc must not bubble to the document
    // handler that would close the whole history panel.
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeHistoryEdit();
      }
    });
    textarea.addEventListener("input", () => autoSizeHistoryEditTextarea(textarea));
    clearButton.addEventListener("click", () => {
      // Delete the whole message (label, bubble and text), not just the text.
      row.remove();
      if (!dom.historyEditMessages.querySelector(".history-edit-msg")) {
        const empty = document.createElement("div");
        empty.className = "history-edit-role";
        empty.textContent = t(
          "history.editNoMessages",
          "This chat has no messages."
        );
        dom.historyEditMessages.appendChild(empty);
      }
    });
    row.appendChild(textarea);

    dom.historyEditMessages.appendChild(row);
    autoSizeHistoryEditTextarea(textarea);
  });
}

function autoSizeHistoryEditTextarea(textarea) {
  // Grow to fit the whole message: no inner scrollbar on the bubble itself.
  // scrollHeight excludes borders while the box is border-box, so add them
  // back or the last couple of pixels stay clipped.
  textarea.style.height = "auto";
  const borders = textarea.offsetHeight - textarea.clientHeight;
  textarea.style.height = `${textarea.scrollHeight + borders}px`;
}

function autoSizeHistoryEditTextareas() {
  dom.historyEditMessages
    .querySelectorAll(".history-edit-textarea")
    .forEach((textarea) => autoSizeHistoryEditTextarea(textarea));
}

// The messages list is the only scroll container in the popup. Wheel events on
// a textarea (or on the heading/title/action rows) scroll that list instead of
// doing nothing or scrolling a bubble.
function handleHistoryEditWheel(event) {
  const list = dom.historyEditMessages;
  if (!list || dom.historyEditOverlay.hidden) return;

  const target = event.target;
  const overTextarea =
    target instanceof HTMLElement && target.tagName === "TEXTAREA";
  if (list.contains(target) && !overTextarea) return;
  if (list.scrollHeight <= list.clientHeight) return;

  event.preventDefault();
  const lineHeight = 16;
  const delta =
    event.deltaMode === 1
      ? event.deltaY * lineHeight
      : event.deltaMode === 2
      ? event.deltaY * list.clientHeight
      : event.deltaY;
  list.scrollTop += delta;
}

// Drag the right edge / bottom edge / corner of the card to resize it. Sizes
// are clamped by CSS (min 240x200, max 100% of the overlay).
function initHistoryEditResize() {
  const card = dom.historyEditOverlay.querySelector(".history-edit-card");
  if (!card) return;

  card.querySelectorAll(".history-edit-resize").forEach((handle) => {
    const axis = handle.dataset.axis || "both";
    handle.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();

      const rect = card.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const startWidth = rect.width;
      const startHeight = rect.height;

      const onMove = (moveEvent) => {
        if (axis === "x" || axis === "both") {
          card.style.width = `${Math.round(
            startWidth + (moveEvent.clientX - startX)
          )}px`;
        }
        if (axis === "y" || axis === "both") {
          card.style.height = `${Math.round(
            startHeight + (moveEvent.clientY - startY)
          )}px`;
        }
        autoSizeHistoryEditTextareas();
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  });
}

function closeHistoryEdit() {
  state.editingSessionId = "";
  state.editingMessageCount = 0;
  dom.historyEditOverlay.hidden = true;
  dom.historyEditInput.value = "";
  dom.historyEditMessages.innerHTML = "";
}

function sessionById(sessionId) {
  return state.sessions.find((s) => s.id === sessionId) || null;
}

async function saveHistoryEdit() {
  const session = sessionById(state.editingSessionId);
  if (!session) {
    closeHistoryEdit();
    return;
  }

  const stored = session.messages || [];

  // The chat can grow underneath an open popup (a reply is still streaming).
  // Refuse rather than silently mismatching messages to indices. Rows the user
  // deleted are handled separately, hence the snapshot count.
  if (stored.length !== state.editingMessageCount) {
    closeHistoryEdit();
    appendSystemMessage(
      t(
        "history.editStale",
        "This chat changed while it was open for editing. Reopen it and try again."
      )
    );
    return;
  }

  const nextMessages = [];
  for (const row of dom.historyEditMessages.querySelectorAll(
    ".history-edit-msg"
  )) {
    const textarea = row.querySelector(".history-edit-textarea");
    const index = Number(textarea.dataset.messageIndex);
    const original = stored[index];
    if (!original) {
      closeHistoryEdit();
      appendSystemMessage(
        t(
          "history.editStale",
          "This chat changed while it was open for editing. Reopen it and try again."
        )
      );
      return;
    }
    nextMessages.push({ ...original, content: textarea.value });
  }

  // A tab can be streaming into this very session; stop it before swapping the
  // message array out from under the stream.
  const sessionTabs = state.tabs.filter((tab) => tab.sessionId === session.id);
  if (sessionTabs.some((tab) => tab.id === state.activeTabId) && state.generating) {
    stopGenerating();
  }

  const typedTitle = dom.historyEditInput.value.trim();
  const derivedTitle = sessionTitleFromMessages(nextMessages);
  const titleChanged =
    Boolean(typedTitle) && typedTitle !== (session.title || "");
  // Clearing the box hands the title back to auto-derivation.
  if (!typedTitle) session.titleLocked = false;
  else if (titleChanged) session.titleLocked = true;
  const nextTitle = session.titleLocked ? typedTitle : derivedTitle;

  session.messages = nextMessages;
  session.title = nextTitle;
  // Deliberately leave `updatedAt` (and the array order) alone: editing an old
  // chat should not push it to the top of the list.
  for (const tab of sessionTabs) {
    tab.title = nextTitle;
    tab.messages = nextMessages.map((message) => ({ ...message }));
  }

  closeHistoryEdit();
  await saveChatSessions();
  // Only the active tab is projected into the chat DOM; the others re-render
  // when they are switched to.
  if (sessionTabs.some((tab) => tab.id === state.activeTabId)) {
    renderChatFromState();
  }
  renderTabs();
  scheduleTabsSave();
  renderHistoryList();
}

async function deleteAllSessions() {
  closeHistoryEdit();
  state.sessions = [];

  for (const tab of state.tabs) {
    tab.sessionId = createSessionId();
    tab.messages = [];
    tab.attachments = [];
    tab.title = "";
  }

  dom.chat.innerHTML = "";
  renderAttachmentList();
  setStatus("Ready");
  updateSendButton();
  appendSystemMessage("All chat history deleted.");
  renderTabs();
  scheduleTabsSave();

  await saveChatSessions();
  renderHistoryList();
}

function toggleHistoryPanel() {
  if (dom.historyPanel.hidden) {
    showHistoryPanel();
  } else {
    hideHistoryPanel();
  }
}

async function showHistoryPanel() {
  // Flip the UI first so the button toggles immediately.
  if (isFindOpen()) closeFindBar();
  dom.historyPanel.hidden = false;
  dom.historyBtn.classList.add("active");
  dom.historyBtn.setAttribute("aria-expanded", "true");
  await saveCurrentSession();
  renderHistoryList();
}

function hideHistoryPanel() {
  closeHistoryEdit();
  dom.historyPanel.hidden = true;
  dom.historyBtn.classList.remove("active");
  dom.historyBtn.setAttribute("aria-expanded", "false");
}

function openSession(sessionId) {
  const session = state.sessions.find((s) => s.id === sessionId);
  if (!session) return;

  if (state.generating) stopGenerating();

  const tab = getActiveTab();
  if (tab) {
    tab.sessionId = session.id;
    tab.title = session.title || "";
    tab.messages = (session.messages || []).map((m) => ({ ...m }));
    tab.attachments = [];
    tab.draft = "";
  }
  renderAttachmentList();
  renderChatFromState();
  hideHistoryPanel();
  setStatus("Ready");
  updateSendButton();
  renderTabs();
  scheduleTabsSave();
}

// ---------- Quick model selection ----------

function serverTypeLabel(type) {
  return (
    {
      ollama: "Ollama",
      koboldcpp: "kobold.cpp",
      llamacpp: "llama.cpp",
      other: "Other",
    }[type] || "Server"
  );
}

function cloudProviderLabel(provider) {
  const builtInLabels = {
    deepseek: "DeepSeek",
    openai: "OpenAI",
    anthropic: "Anthropic Claude",
    gemini: "Google Gemini",
    mistral: "Mistral",
    cohere: "Cohere",
  };
  if (builtInLabels[provider]) return builtInLabels[provider];
  const custom = (state.customCloudProviders || []).find(
    (item) => item.id === provider
  );
  return custom ? custom.name : provider;
}

function displayModelName(model) {
  const raw = String(model || "").trim();
  if (!raw) return "";
  const parts = raw.split("/");
  let name = parts[parts.length - 1] || raw;
  name = name.replace(/\.(gguf|ggml|bin|safetensors)$/i, "");
  return name || raw;
}

function currentQuickModelId() {
  if (state.mode === "cloud") {
    const model = getCloudModelValue();
    return model
      ? `cloud::${dom.cloudProvider.value}::${model}`
      : "";
  }
  const model = dom.serverModel.value.trim();
  return model ? `server::${dom.serverType.value}::${model}` : "";
}

async function processRestoredActiveModel() {
  const raw = localStorage.getItem(RESTORED_MODEL_KEY);
  localStorage.removeItem(RESTORED_MODEL_KEY);
  if (!raw) return;

  const [kind, key, ...modelParts] = raw.split("::");
  const model = modelParts.join("::");
  if ((kind !== "server" && kind !== "cloud") || !key || !model) return;

  try {
    const readinessError = await getQuickModelReadinessError(kind, key, model);
    if (readinessError) {
      if (kind === "server") {
        dom.serverModel.value = "";
        await api.storage.local.remove([`server_model_${key}`]);
      } else {
        syncHiddenCloudModelSelect([], "");
        await api.storage.local.remove([`cloud_model_${key}`]);
      }
      await refreshUnifiedModelSelect();
      return;
    }

    await switchQuickModel(raw);
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    setStatus(`Could not restore model: ${message}`);
    await refreshUnifiedModelSelect();
  }
}

// Collects every fetched/custom model that is currently usable, in the same
// "server::<type>::<model>" / "cloud::<provider>::<model>" form used by the
// composer picker and by per-tool model overrides.
async function collectModelOptions() {
  const options = [];
  const seen = new Set();

  function addOption(id, label, group) {
    if (seen.has(id)) return;
    seen.add(id);
    options.push({ id, label, group: group || "Models" });
  }

  const serverTypes = ["ollama", "koboldcpp", "llamacpp", "other"];
  const serverKeys = [];
  for (const type of serverTypes) {
    serverKeys.push(
      `server_url_${type}`,
      `server_model_${type}`,
      `server_model_list_${type}`,
      `server_model_disabled_${type}`,
      `server_custom_models_${type}`
    );
  }
  const serverStore = await api.storage.local.get(serverKeys);

  for (const type of serverTypes) {
    const defaults = SERVER_DEFAULTS[type];
    const baseUrl = String(
      serverStore[`server_url_${type}`] || defaults.url || ""
    ).trim();

    // Fetched models and manually added custom models are both usable.
    // Defaults/placeholders like "local-model" are hidden until the user
    // connects/fetches or explicitly adds a custom model.
    const fetchedModels = Array.isArray(
      serverStore[`server_model_list_${type}`]
    )
      ? uniqueModels(serverStore[`server_model_list_${type}`])
      : [];
    const customModels = uniqueModels(
      serverStore[`server_custom_models_${type}`] || []
    );
    const modelList = uniqueModels([...fetchedModels, ...customModels]);
    const disabled = uniqueModels(
      serverStore[`server_model_disabled_${type}`] || []
    );
    if (!baseUrl || modelList.length === 0) continue;

    for (const model of modelList) {
      if (disabled.includes(model)) continue;
      addOption(
        `server::${type}::${model}`,
        `[L] ${displayModelName(model)}`,
        serverTypeLabel(type)
      );
    }
  }

  state.customCloudProviders = await getCustomCloudProviders();
  const cloudProviders = [
    ...BUILT_IN_CLOUD_PROVIDERS,
    ...(state.customCloudProviders || []).map((item) => item.id),
  ];
  const cloudKeys = [];
  for (const provider of cloudProviders) {
    cloudKeys.push(
      `cloud_api_url_${provider}`,
      `cloud_api_key_${provider}`,
      `cloud_model_${provider}`,
      `cloud_model_list_${provider}`,
      `cloud_model_disabled_${provider}`,
      `cloud_custom_models_${provider}`
    );
  }
  const cloudStore = await api.storage.local.get(cloudKeys);
  state.cloudStore = cloudStore;

  for (const provider of cloudProviders) {
    const defaults = cloudProviderDefaults(provider);
    const baseUrl = String(
      cloudStore[`cloud_api_url_${provider}`] || defaults.url || ""
    ).trim();
    const apiKey = String(
      cloudStore[`cloud_api_key_${provider}`] || ""
    ).trim();

    // A cloud provider is usable only when its API URL and API key are set.
    if (!baseUrl || !apiKey) continue;

    const fetchedModels = Array.isArray(
      cloudStore[`cloud_model_list_${provider}`]
    )
      ? uniqueModels(cloudStore[`cloud_model_list_${provider}`])
      : [];
    const customModels = uniqueModels(
      cloudStore[`cloud_custom_models_${provider}`] || []
    );
    const disabled = uniqueModels(
      cloudStore[`cloud_model_disabled_${provider}`] || []
    );

    // DeepSeek always exposes deepseek-chat once DeepSeek is connected,
    // even if the server model list has not been fetched yet.
    if (provider === "deepseek" && !fetchedModels.includes("deepseek-chat")) {
      fetchedModels.unshift("deepseek-chat");
    }
    const modelList = uniqueModels([...fetchedModels, ...customModels]);

    for (const model of modelList) {
      if (disabled.includes(model)) continue;
      addOption(
        `cloud::${provider}::${model}`,
        displayModelName(model),
        cloudProviderLabel(provider)
      );
    }
  }

  return options;
}

async function refreshUnifiedModelSelect() {
  const options = await collectModelOptions();
  state.customTtsProviders = await getCustomTtsProviders();
  renderTtsProviderOptions();
  if (state.ttsInitialized) {
    // The connection changed: refresh derived URL/key (the "same as chat"
    // provider and built-in cloud creds) but keep the selected TTS provider.
    syncDerivedTtsFields();
    refreshActiveTtsModel();
  }
  state.modelOptions = options;

  const current = currentQuickModelId();

  // Keep the active tab's remembered model in sync with the connection the
  // user actually sees in the picker (settings changes included).
  const activeTabForModel = getActiveTab();
  if (activeTabForModel) activeTabForModel.modelId = current;

  dom.quickModelSelect.innerHTML = "";
  dom.quickModelMenu.innerHTML = "";

  if (!options.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = t("composer.noModel", "No model selected");
    dom.quickModelSelect.appendChild(option);

    const empty = document.createElement("div");
    empty.className = "quick-model-empty";
    empty.textContent = t("composer.noModel", "No model selected");
    dom.quickModelMenu.appendChild(empty);
    updateQuickModelTrigger();
    renderToolModelMenu("primary");
    updateToolModelTrigger("primary");
    renderToolModelMenu("fallback");
    updateToolModelTrigger("fallback");
    return;
  }

  let currentGroup = null;
  let groupEl = null;
  for (const item of options) {
    if (item.group !== currentGroup) {
      groupEl = document.createElement("optgroup");
      groupEl.label = item.group;
      dom.quickModelSelect.appendChild(groupEl);
      currentGroup = item.group;
    }
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.label;
    if (groupEl) groupEl.appendChild(option);
  }

  if (current && options.some((item) => item.id === current)) {
    dom.quickModelSelect.value = current;
  } else {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = t("composer.noModel", "No model selected");
    dom.quickModelSelect.appendChild(placeholder);
    dom.quickModelSelect.value = "";
  }

  updateQuickModelTrigger();
  renderQuickModelMenu(options, current);
  renderToolModelMenu("primary");
  updateToolModelTrigger("primary");
  renderToolModelMenu("fallback");
  updateToolModelTrigger("fallback");
}

function quickModelKindFromId(id) {
  if (String(id).startsWith("server::")) return "local";
  if (String(id).startsWith("cloud::")) return "cloud";
  return "";
}

function cleanModelLabel(label) {
  return String(label || "").replace(/^\[L\]\s*/, "").trim();
}

function createModelIconElement(kind) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "quick-model-option-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  if (kind === "cloud") {
    const path = document.createElementNS(NS, "path");
    path.setAttribute(
      "d",
      "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
    );
    svg.appendChild(path);
  } else if (kind === "local") {
    const rect = document.createElementNS(NS, "rect");
    rect.setAttribute("x", "2");
    rect.setAttribute("y", "4");
    rect.setAttribute("width", "20");
    rect.setAttribute("height", "12");
    rect.setAttribute("rx", "2");
    svg.appendChild(rect);
    const base = document.createElementNS(NS, "path");
    base.setAttribute("d", "M8 20h8M12 16v4");
    svg.appendChild(base);
  }

  return svg;
}

function updateQuickModelTrigger() {
  const selected = dom.quickModelSelect.selectedOptions[0];
  const value = selected && selected.value ? selected.value : "";
  const label = cleanModelLabel(
    selected && selected.value ? selected.textContent : ""
  );

  dom.quickModelLabel.textContent = "";
  const kind = quickModelKindFromId(value);
  if (kind) dom.quickModelLabel.appendChild(createModelIconElement(kind));

  const text = document.createElement("span");
  text.textContent = label || t("composer.noModel", "No model selected");
  dom.quickModelLabel.appendChild(text);
  dom.quickModelTrigger.title = label || "Switch model";
}

function renderQuickModelMenu(options, current) {
  dom.quickModelMenu.innerHTML = "";

  let currentGroup = null;
  for (const item of options) {
    if (item.group !== currentGroup) {
      const title = document.createElement("div");
      title.className = "quick-model-group-title";
      title.textContent = item.group;
      dom.quickModelMenu.appendChild(title);
      currentGroup = item.group;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "quick-model-option" + (item.id === current ? " active" : "");
    button.dataset.value = item.id;
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(item.id === current));

    const kind = quickModelKindFromId(item.id);
    if (kind) button.appendChild(createModelIconElement(kind));

    const text = document.createElement("span");
    text.textContent = cleanModelLabel(item.label);
    button.appendChild(text);

    button.addEventListener("click", () => {
      selectQuickModelOption(item.id);
    });

    dom.quickModelMenu.appendChild(button);
  }
}

function selectQuickModelOption(value) {
  closeQuickModelMenu();
  if (!value) return;
  switchQuickModel(value);
}

function toggleQuickModelMenu() {
  if (dom.quickModelMenu.hidden) openQuickModelMenu();
  else closeQuickModelMenu();
}

function openQuickModelMenu() {
  dom.quickModelMenu.hidden = false;
  dom.quickModelTrigger.setAttribute("aria-expanded", "true");
}

function closeQuickModelMenu() {
  dom.quickModelMenu.hidden = true;
  dom.quickModelTrigger.setAttribute("aria-expanded", "false");
}

async function getQuickModelReadinessError(kind, key, model) {
  if (kind === "server") {
    const defaults = SERVER_DEFAULTS[key];
    if (!defaults) return "Unknown local server type.";
    const stored = await api.storage.local.get([`server_url_${key}`]);
    const baseUrl = (stored[`server_url_${key}`] || defaults.url).trim();
    if (!baseUrl) {
      return `${serverTypeLabel(key)} is not connected: endpoint URL is empty. Configure it in settings first.`;
    }
    return "";
  }

  if (kind === "cloud") {
    if (!isBuiltInCloudProvider(key)) {
      state.customCloudProviders = await getCustomCloudProviders();
    }
    const defaults = cloudProviderDefaults(key);
    const stored = await api.storage.local.get([
      `cloud_api_url_${key}`,
      `cloud_api_key_${key}`,
    ]);
    const baseUrl = (stored[`cloud_api_url_${key}`] || defaults.url).trim();
    const apiKey = String(stored[`cloud_api_key_${key}`] || "").trim();
    if (!baseUrl) {
      return `${cloudProviderLabel(key)} is not connected: API URL is empty. Configure it in settings first.`;
    }
    if (!apiKey) {
      return `${cloudProviderLabel(key)} is not ready: API key is missing. Add it in settings first.`;
    }
    return "";
  }

  return "Unknown model source.";
}

async function applyModelToConnection(value, options = {}) {
  const silent = !!options.silent;
  if (!value) return false;
  const [kind, key, ...modelParts] = value.split("::");
  const model = modelParts.join("::");
  if (!key || !model) return false;

  const modelLabel = displayModelName(model);

  try {
    const readinessError = await getQuickModelReadinessError(kind, key, model);
    if (readinessError) {
      if (!silent) {
        appendSystemMessage(`Cannot switch to ${modelLabel}: ${readinessError}`);
        await refreshUnifiedModelSelect();
      }
      return false;
    }

    if (kind === "server") {
      state.mode = "server";
      state.serverType = key;
      dom.serverType.value = key;
      localStorage.setItem("penguin_mode", "server");
      localStorage.setItem("penguin_server_type", key);
      await api.storage.local.set({
        penguin_mode: "server",
        penguin_server_type: key,
      });

      await setMode("server");
      dom.serverModel.value = model;
      await api.storage.local.set({ [`server_model_${key}`]: model });
      if (!silent) setStatus(`Model: ${displayModelName(model)}`);
    } else if (kind === "cloud") {
      state.mode = "cloud";
      dom.cloudProvider.value = key;
      localStorage.setItem("penguin_mode", "cloud");
      await api.storage.local.set({
        penguin_mode: "cloud",
        cloud_provider: key,
      });

      await setMode("cloud");

      const optionExists = [...dom.cloudModelSelect.options].some(
        (option) => option.value === model
      );
      if (!optionExists) {
        const option = document.createElement("option");
        option.value = model;
        option.textContent = model;
        dom.cloudModelSelect.appendChild(option);
      }
      dom.cloudModelSelect.value = model;
      await api.storage.local.set({
        cloud_provider: key,
        [`cloud_model_${key}`]: model,
      });
      if (!silent) setStatus(`Model: ${displayModelName(model)}`);
    }

    await refreshUnifiedModelSelect();
    return true;
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    if (!silent) {
      appendSystemMessage(`Failed to switch model: ${message}`);
      await refreshUnifiedModelSelect();
    }
    return false;
  }
}

async function switchQuickModel(value) {
  const ok = await applyModelToConnection(value, { silent: false });
  if (!ok) return;
  const tab = getActiveTab();
  if (tab) {
    tab.modelId = value;
    scheduleTabsSave();
    renderTabs();
  }
}

// ---------- File/image attachments ----------

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result || "");
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file);
  });
}

const TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "mdx", "json", "jsonl", "ndjson", "csv",
  "tsv", "log", "rst", "tex", "js", "mjs", "cjs", "jsx", "ts", "tsx", "vue",
  "svelte", "py", "rb", "php", "java", "kt", "kts", "scala", "c", "h", "cc",
  "cpp", "cxx", "hpp", "hh", "cs", "go", "rs", "swift", "dart", "pl", "pm",
  "lua", "r", "jl", "html", "htm", "xhtml", "css", "scss", "sass", "less",
  "styl", "xml", "svg", "yaml", "yml", "toml", "ini", "cfg", "conf", "config",
  "env", "properties", "sh", "bash", "zsh", "fish", "bat", "cmd", "ps1", "sql",
  "graphql", "gql", "proto", "diff", "patch", "srt", "vtt", "rtf", "gitignore",
  "editorconfig",
]);

const TEXT_MIME_TYPES = new Set([
  "application/json", "application/ld+json", "application/xml",
  "application/xhtml+xml", "application/javascript", "application/x-javascript",
  "application/ecmascript", "application/x-sh", "application/x-shellscript",
  "application/x-yaml", "application/yaml", "application/toml", "application/sql",
  "application/graphql", "application/x-ndjson", "application/x-httpd-php",
  "application/rtf", "application/x-tex",
]);

// Restricts the OS file picker to formats the attachment pipeline understands.
function applyFileInputAccept() {
  if (!dom.fileInput) return;
  const extensions = new Set([...TEXT_EXTENSIONS, ...ZIP_DOCUMENT_EXTENSIONS]);
  dom.fileInput.accept = [
    "image/*",
    ...TEXT_MIME_TYPES,
    ...[...extensions].sort().map((ext) => `.${ext}`),
  ].join(",");
}

const PICKER_IMAGE_EXTENSIONS = [
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif",
  "heic", "heif", "tif", "tiff",
];

// File System Access API types. Unlike the <input accept> attribute, these
// carry a label, so the native dialog shows proper filter names instead of the
// browser's generic "Custom Files" filter name.
function buildFilePickerTypes() {
  const imageExtensions = new Set(PICKER_IMAGE_EXTENSIONS);
  const textExtensions = [...new Set([...TEXT_EXTENSIONS, ...ZIP_DOCUMENT_EXTENSIONS])]
    .filter((ext) => !imageExtensions.has(ext))
    .map((ext) => `.${ext}`);
  // Note: a "*/*" accept entry is dropped by Chromium (it maps to no
  // extensions), so the all-files option comes from
  // excludeAcceptAllOption: false in openAttachmentPicker().
  return [
    {
      description: "Supported File Types",
      accept: {
        "image/*": PICKER_IMAGE_EXTENSIONS.map((ext) => `.${ext}`),
        "text/plain": textExtensions,
      },
    },
  ];
}

// Opens the native picker. Chromium exposes showOpenFilePicker(), whose custom
// types give us a proper filter label; Firefox lacks it, so fall back to the
// hidden <input accept> element.
async function openAttachmentPicker() {
  if (typeof window.showOpenFilePicker !== "function") {
    dom.fileInput.click();
    return;
  }
  let handles;
  try {
    handles = await window.showOpenFilePicker({
      multiple: true,
      // Keep the browser's "All Files" option available alongside our filter.
      excludeAcceptAllOption: false,
      types: buildFilePickerTypes(),
    });
  } catch (error) {
    if (error && error.name === "AbortError") return;
    dom.fileInput.click();
    return;
  }
  const files = [];
  for (const handle of handles) {
    try {
      files.push(await handle.getFile());
    } catch (error) {
      // Ignore handles the page can't read.
    }
  }
  if (files.length) await handleSelectedFiles(files);
}

function isTextFile(file) {
  const type = String(file.type || "").toLowerCase();
  if (type.startsWith("text/")) return true;
  if (TEXT_MIME_TYPES.has(type)) return true;
  const name = String(file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : name;
  return TEXT_EXTENSIONS.has(ext);
}

// Reads the first few KB so unknown files can be sniffed for text content.
function readFileSample(file, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file.slice(0, maxBytes));
  });
}

function looksLikeText(sample) {
  if (!sample) return false;
  if (sample.includes("\u0000")) return false;
  const replacement = (sample.match(/\uFFFD/g) || []).length;
  if (replacement > sample.length * 0.02) return false;
  let control = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code < 9 || (code > 13 && code < 32)) control++;
  }
  return control <= sample.length * 0.05;
}

// ---------- Office / OpenDocument text extraction (ZIP-based, no deps) ----------

const ZIP_DOCUMENT_EXTENSIONS = new Set([
  "docx", "docm", "dotx", "xlsx", "xlsm", "xltx", "pptx", "pptm", "potx",
  "odt", "ods", "odp", "odg",
]);

function isZipDocument(file) {
  const name = String(file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : name;
  return ZIP_DOCUMENT_EXTENSIONS.has(ext);
}

// Minimal ZIP reader: walks the central directory and inflates each entry.
async function readZipEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  const limit = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= limit; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;

  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries = new Map();

  for (let i = 0; i < count && offset + 46 <= bytes.length; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength)
    );

    if (localOffset + 30 <= bytes.length && view.getUint32(localOffset, true) === 0x04034b50) {
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      entries.set(name, {
        method,
        data: bytes.subarray(dataStart, dataStart + compressedSize),
      });
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateZipEntry(entry) {
  if (!entry) return null;
  if (entry.method === 0) return entry.data;
  if (entry.method === 8 && typeof DecompressionStream !== "undefined") {
    try {
      const stream = new Blob([entry.data])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      const buffer = await new Response(stream).arrayBuffer();
      return new Uint8Array(buffer);
    } catch (error) {
      return null;
    }
  }
  return null;
}

function decodeXmlEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmlToPlainText(xml) {
  if (!xml) return "";
  return decodeXmlEntities(
    xml
      .replace(/<(\/w:p|\/a:p|\/text:p|\/text:h|\/text:list-item)>/g, "\n")
      .replace(/<w:tab\b[^>]*\/?>/g, "\t")
      .replace(/<(w:br|a:br|text:line-break)\b[^>]*\/?>/g, "\n")
      .replace(/<[^>]+>/g, "")
  );
}

function extractSharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = re.exec(xml))) {
    const texts = match[1].match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || [];
    out.push(
      texts.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ""))).join("")
    );
  }
  return out;
}

function xlsxSheetToText(xml, sharedStrings) {
  if (!xml) return "";
  const lines = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let row;
  while ((row = rowRe.exec(xml))) {
    const cells = [];
    const cellRe = /<c\b([^>]*?)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cell;
    while ((cell = cellRe.exec(row[1]))) {
      const attrs = cell[1] || cell[2] || "";
      const inner = cell[3] || "";
      const type = (/t="([^"]+)"/.exec(attrs) || [])[1] || "";
      const value = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
      const inline = (/<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner) || [])[1];
      let text = "";
      if (type === "s" && value !== undefined) {
        text = sharedStrings[parseInt(value, 10)] || "";
      } else if (inline !== undefined) {
        text = decodeXmlEntities(inline);
      } else if (value !== undefined) {
        text = decodeXmlEntities(value);
      }
      cells.push(text);
    }
    const line = cells.join("\t").replace(/\t+$/, "");
    if (line.trim()) lines.push(line);
  }
  return lines.join("\n");
}

async function extractDocumentText(file) {
  const name = String(file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : name;
  const buffer = await file.arrayBuffer();
  const entries = await readZipEntries(buffer);
  if (!entries || !entries.size) return "";

  const readXml = async (entryName) => {
    const entry = entries.get(entryName);
    if (!entry) return "";
    const bytes = await inflateZipEntry(entry);
    return bytes ? new TextDecoder("utf-8").decode(bytes) : "";
  };

  const textParts = [];
  const addXmlText = async (entryName) => {
    const xml = await readXml(entryName);
    if (xml) textParts.push(xmlToPlainText(xml));
  };
  if (["docx", "docm", "dotx"].includes(ext)) {
    await addXmlText("word/document.xml");
    for (const entryName of [...entries.keys()].sort()) {
      if (/^word\/(header|footer)\d+\.xml$/.test(entryName)) {
        await addXmlText(entryName);
      }
    }
  } else if (["xlsx", "xlsm", "xltx"].includes(ext)) {
    const sharedStrings = extractSharedStrings(await readXml("xl/sharedStrings.xml"));
    for (const entryName of [...entries.keys()].sort()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) {
        const sheetText = xlsxSheetToText(await readXml(entryName), sharedStrings);
        if (sheetText) textParts.push(sheetText);
      }
    }
  } else if (["pptx", "pptm", "potx"].includes(ext)) {
    for (const entryName of [...entries.keys()].sort()) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(entryName)) {
        await addXmlText(entryName);
      }
    }
  } else if (["odt", "ods", "odp", "odg"].includes(ext)) {
    await addXmlText("content.xml");
  } else {
    return "";
  }

  return textParts
    .filter(Boolean)
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function handleSelectedFiles(pickedFiles) {
  const fromPicker = Array.isArray(pickedFiles);
  const files = fromPicker
    ? pickedFiles
    : Array.from(dom.fileInput.files || []);
  if (!fromPicker) dom.fileInput.value = "";

  for (const file of files) {
    if (file.size > 8 * 1024 * 1024) {
      appendSystemMessage(`"${file.name}" is too large. Maximum size is 8 MB.`);
      continue;
    }

    try {
      if (file.type.startsWith("image/")) {
        const dataUrl = await readFileAsDataUrl(file);
        state.attachments.push({
          id: createSessionId(),
          name: file.name,
          kind: "image",
          dataUrl,
          size: file.size,
        });
        continue;
      }

      let content = null;
      if (isTextFile(file)) {
        content = await readFileAsText(file);
      } else if (isZipDocument(file)) {
        content = await extractDocumentText(file);
      } else {
        const sample = await readFileSample(file);
        if (looksLikeText(sample)) content = await readFileAsText(file);
      }

      if (content === null) {
        appendSystemMessage(
          `Unsupported file type: ${file.name}. Attach images, text/code files, or documents (DOCX, XLSX, PPTX, ODT, ODS, ODP).`
        );
        continue;
      }

      if (!content.trim()) {
        appendSystemMessage(`Could not read any text from "${file.name}".`);
        continue;
      }

      if (content.length > 200000) {
        appendSystemMessage(
          `"${file.name}" is too long. Maximum text length is 200 KB.`
        );
        continue;
      }

      state.attachments.push({
        id: createSessionId(),
        name: file.name,
        kind: "text",
        content,
        size: file.size,
      });
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      appendSystemMessage(`Failed to attach "${file.name}": ${message}`);
    }
  }

  renderAttachmentList();
  updateSendButton();
}

function renderAttachmentList() {
  dom.attachmentList.innerHTML = "";

  if (!state.attachments.length) {
    dom.attachmentList.hidden = true;
    return;
  }

  dom.attachmentList.hidden = false;
  for (const attachment of state.attachments) {
    const chip = document.createElement("div");
    chip.className = "attachment-chip";

    const name = document.createElement("span");
    name.className = "attachment-chip-name";
    name.textContent =
      attachment.kind === "image"
        ? `Image: ${attachment.name}`
        : `File: ${attachment.name}`;
    chip.appendChild(name);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "attachment-chip-remove";
    remove.innerHTML =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
    remove.title = "Remove attachment";
    remove.addEventListener("click", () => {
      removeAttachment(attachment.id);
    });
    chip.appendChild(remove);

    dom.attachmentList.appendChild(chip);
  }
}

function removeAttachment(id) {
  state.attachments = state.attachments.filter((a) => a.id !== id);
  renderAttachmentList();
  updateSendButton();
}

function clearAttachments() {
  state.attachments = [];
  renderAttachmentList();
}

function buildUserRequestMessage(userText, selectedContext) {
  const textAttachments = state.attachments.filter((a) => a.kind === "text");
  const imageAttachments = state.attachments.filter((a) => a.kind === "image");

  const contextText = String(selectedContext || "").trim();
  let contentText = userText;
  if (contextText) {
    contentText = `[Selected text from the page]\n${contextText}\n\n${contentText}`;
  }
  for (const attachment of textAttachments) {
    contentText += `\n\n[Attached file: ${attachment.name}]\n${attachment.content}`;
  }

  if (!imageAttachments.length) {
    return { role: "user", content: contentText };
  }

  if (state.mode === "server" && dom.serverType.value === "ollama") {
    return {
      role: "user",
      content: contentText,
      images: imageAttachments.map((a) =>
        String(a.dataUrl).replace(/^data:[^;]+;base64,/, "")
      ),
    };
  }

  return {
    role: "user",
    content: [
      { type: "text", text: contentText },
      ...imageAttachments.map((a) => ({
        type: "image_url",
        image_url: { url: a.dataUrl },
      })),
    ],
  };
}

// ---------- History trimming ----------

function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 3.7);
}

function messagesTokens(messages) {
  return messages.reduce((sum, message) => sum + estimateTokens(message.content) + 8, 0);
}

// Returns the slice of `messages` that fits `contextSize`. Pure: the caller's
// transcript is never mutated, so trimming only affects the request payload.
function trimHistoryToFit(messages, newMessageTokens, contextSize) {
  const available = contextSize - 800;
  const history = [...messages];
  let removed = 0;

  while (history.length > 0 && messagesTokens(history) + newMessageTokens > available) {
    if (history[0].role === "user" && history[1] && history[1].role === "assistant") {
      history.splice(0, 2);
    } else {
      history.splice(0, 1);
    }
    removed += 1;
  }

  if (removed > 0) {
    appendSystemMessage(
      `Older messages (${removed}) are omitted from this request only to fit the selected context size. The full chat is still saved.`
    );
  }

  return history;
}

// ---------- Streaming ----------

async function streamCompletion({
  messages,
  signal,
  onDelta,
  onReasoning,
  override,
  tools = null,
  nativeSearch = false,
}) {
  const config = buildRequestConfig(messages, override, { tools, nativeSearch });
  const response = await fetch(config.url, {
    method: "POST",
    headers: config.headers,
    body: JSON.stringify(config.body),
    signal,
  });

  if (!response.ok) {
    const text = await response.text();
    const error = new Error(
      `HTTP ${response.status} - ${text || response.statusText}`
    );
    error.status = response.status;
    error.body = text;
    throw error;
  }

  return consumeStream(response, config.streamKind, onDelta, onReasoning);
}

function buildRequestConfig(messages, override, options = {}) {
  const tools = options.tools || null;
  const bodyMessages = Array.isArray(messages) ? messages : [];
  const useCloud = override ? override.mode === "cloud" : state.mode === "cloud";

  if (useCloud) {
    const provider = override ? override.provider : dom.cloudProvider.value;
    const endpoint = cloudProviderDefaults(provider);
    const kind = cloudProviderKind(provider);
    const baseUrl = String(
      override ? override.baseUrl : dom.cloudApiUrl.value.trim() || endpoint.url
    ).replace(/\/+$/, "");
    const model = override ? override.model : getCloudModelValue() || endpoint.model;
    const apiKey = override ? override.apiKey : dom.cloudApiKey.value.trim();

    if (kind === "anthropic") {
      const system = bodyMessages
        .filter((item) => item.role === "system")
        .map((item) => String(item.content || ""))
        .filter(Boolean)
        .join("\n\n");
      const anthropicMessages = bodyMessages
        .filter((item) => item.role !== "system")
        .map((item) => ({
          role: item.role === "assistant" ? "assistant" : "user",
          content: String(item.content || ""),
        }));
      return {
        url: `${baseUrl}/v1/messages`,
        streamKind: "anthropic-sse",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: {
          model,
          max_tokens: 4096,
          stream: true,
          ...(system ? { system } : {}),
          messages: anthropicMessages,
        },
      };
    }

    if (kind === "gemini") {
      const systemParts = bodyMessages
        .filter((item) => item.role === "system")
        .map((item) => String(item.content || ""))
        .filter(Boolean);
      const contents = bodyMessages
        .filter((item) => item.role !== "system")
        .map((item) => ({
          role: item.role === "assistant" ? "model" : "user",
          parts: [{ text: String(item.content || "") }],
        }));
      return {
        url: `${baseUrl}/v1beta/models/${encodeURIComponent(
          model
        )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
        streamKind: "gemini-sse",
        headers: { "Content-Type": "application/json" },
        body: {
          contents,
          ...(systemParts.length
            ? { systemInstruction: { parts: [{ text: systemParts.join("\n\n") }] } }
            : {}),
        },
      };
    }

    if (kind === "cohere") {
      const historyMessages = bodyMessages.filter(
        (item) => item.role !== "system"
      );
      const chatHistory = historyMessages.slice(0, -1).map((item) => ({
        role: item.role === "assistant" ? "CHATBOT" : "USER",
        message: String(item.content || ""),
      }));
      const lastMessage = historyMessages.length
        ? historyMessages[historyMessages.length - 1]
        : { role: "user", content: "" };
      const preamble = bodyMessages
        .filter((item) => item.role === "system")
        .map((item) => String(item.content || ""))
        .filter(Boolean)
        .join("\n\n");
      return {
        url: `${baseUrl}/v1/chat`,
        streamKind: "cohere-sse",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          message: String(lastMessage.content || ""),
          chat_history: chatHistory,
          ...(preamble ? { preamble } : {}),
          stream: true,
        },
      };
    }

    // OpenAI native web search uses the Responses API instead of chat
    // completions. Only OpenAI proper is mapped here; other OpenAI-compatible
    // providers use the client-side tool loop below.
    if (options.nativeSearch && provider === "openai") {
      const instructions = bodyMessages
        .filter((item) => item.role === "system")
        .map((item) => String(item.content || ""))
        .filter(Boolean)
        .join("\n\n");
      const input = bodyMessages
        .filter((item) => item.role !== "system")
        .map((item) => ({
          role: item.role === "assistant" ? "assistant" : "user",
          content: String(item.content || ""),
        }));
      return {
        url: `${baseUrl}/v1/responses`,
        streamKind: "responses-sse",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          input,
          ...(instructions ? { instructions } : {}),
          tools: [{ type: "web_search" }],
          tool_choice: "auto",
          stream: true,
          store: false,
          max_output_tokens: 4096,
        },
      };
    }

    // OpenAI-compatible: OpenAI, DeepSeek, Mistral, custom servers.
    return {
      url: `${baseUrl}/v1/chat/completions`,
      streamKind: "sse",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: {
        model,
        messages: bodyMessages,
        stream: true,
        ...(tools ? { tools } : {}),
      },
    };
  }

  const type = override ? override.serverType : dom.serverType.value;
  const baseUrl = String(
    override ? override.baseUrl : dom.serverUrl.value.trim()
  ).replace(/\/+$/, "");
  const model =
    (override ? override.model : dom.serverModel.value.trim()) || "local-model";

  if (type === "ollama") {
    return {
      url: `${baseUrl}/api/chat`,
      streamKind: "ndjson",
      headers: { "Content-Type": "application/json" },
      body: {
        model,
        messages: bodyMessages,
        stream: true,
        ...(tools ? { tools } : {}),
      },
    };
  }

  return {
    url: `${baseUrl}/v1/chat/completions`,
    streamKind: "sse",
    headers: { "Content-Type": "application/json" },
    body: {
      model,
      messages: bodyMessages,
      stream: true,
      ...(tools ? { tools } : {}),
    },
  };
}

async function consumeStream(response, kind, onDelta, onReasoning) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  // `terminated` records whether the provider actually ended the stream (an
  // end marker of some kind). A connection that just closes leaves it false,
  // which is how the caller detects a truncated reply.
  const result = {
    toolCalls: [],
    annotations: [],
    finishReason: "",
    refusal: "",
    blocked: "",
    stopReason: "",
    terminated: false,
  };

  const mergeToolCall = (toolCall) => {
    if (!toolCall) return;
    const index = Number.isInteger(toolCall.index)
      ? toolCall.index
      : result.toolCalls.length;
    let acc = result.toolCalls[index];
    if (!acc) {
      acc = { id: "", type: "function", function: { name: "", arguments: "" } };
      result.toolCalls[index] = acc;
    }
    if (toolCall.id) acc.id = String(toolCall.id);
    const fn = toolCall.function || {};
    if (fn.name) acc.function.name += String(fn.name);
    if (typeof fn.arguments === "string") {
      acc.function.arguments += fn.arguments;
    } else if (fn.arguments && typeof fn.arguments === "object") {
      acc.function.arguments += JSON.stringify(fn.arguments);
    }
  };

  const finalizeResult = (value) => {
    value.toolCalls = value.toolCalls.filter(Boolean);
    return value;
  };

  const handleNdjsonLine = (line) => {
    if (!line.trim()) return false;
    let data;
    try {
      data = JSON.parse(line);
    } catch (error) {
      return false;
    }
    const message = data.message || {};
    if (message.reasoning_content || message.reasoning) {
      if (onReasoning) onReasoning(message.reasoning_content || message.reasoning);
    }
    const delta = message.content ? message.content : "";
    if (delta) onDelta(delta);
    if (Array.isArray(message.tool_calls)) {
      message.tool_calls.forEach((toolCall) => mergeToolCall(toolCall));
    }
    if (data.done_reason || data.finish_reason) {
      result.finishReason = data.done_reason || data.finish_reason;
    }
    if (data.done) {
      result.terminated = true;
      return true;
    }
    return false;
  };

  const handleSseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") {
      result.terminated = true;
      return true;
    }
    try {
      const data = JSON.parse(payload);
      const first = (data.choices && data.choices[0]) || {};
      const delta = first.delta || {};
      if (first.finish_reason) {
        result.finishReason = first.finish_reason;
        result.terminated = true;
      }
      if ((delta.reasoning_content || delta.reasoning) && onReasoning) {
        onReasoning(delta.reasoning_content || delta.reasoning);
      }
      if (typeof delta.refusal === "string" && delta.refusal) {
        result.refusal += delta.refusal;
      }
      if (delta.content) onDelta(delta.content);
      if (Array.isArray(delta.tool_calls)) {
        delta.tool_calls.forEach((toolCall) => mergeToolCall(toolCall));
      }
    } catch (error) {
      // Ignore malformed SSE chunks.
    }
    return false;
  };

  const handleAnthropicSseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") return true;
    try {
      const data = JSON.parse(payload);
      if (data.type === "message_stop") {
        result.terminated = true;
        return true;
      }
      if (data.type === "message_delta" && data.delta && data.delta.stop_reason) {
        result.stopReason = data.delta.stop_reason;
        if (data.delta.stop_reason === "refusal") result.refusal += "refusal";
      }
      if (data.type === "error" && data.error) {
        if (
          data.error.type === "refusal" ||
          /refus/i.test(String(data.error.message || ""))
        ) {
          result.refusal += String(data.error.message || "refusal");
        }
      }
      if (data.type === "content_block_delta" && data.delta) {
        if (data.delta.type === "text_delta" && data.delta.text) {
          onDelta(data.delta.text);
        } else if (
          data.delta.type === "thinking_delta" &&
          data.delta.thinking &&
          onReasoning
        ) {
          onReasoning(data.delta.thinking);
        }
      }
    } catch (error) {
      // Ignore malformed SSE chunks.
    }
    return false;
  };

  const handleGeminiSseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") return true;
    try {
      const data = JSON.parse(payload);
      const parts =
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts;
      if (data.promptFeedback && data.promptFeedback.blockReason) {
        result.blocked = String(data.promptFeedback.blockReason);
      }
      if (data.candidates && data.candidates[0] && data.candidates[0].finishReason) {
        result.finishReason = data.candidates[0].finishReason;
        result.terminated = true;
      }
      if (data.error) {
        result.blocked = String(data.error.message || data.error.status || "error");
      }
      if (Array.isArray(parts)) {
        const text = parts.map((part) => part.text || "").join("");
        if (text) onDelta(text);
      }
    } catch (error) {
      // Ignore malformed SSE chunks.
    }
    return false;
  };

  const handleCohereSseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") return true;
    try {
      const data = JSON.parse(payload);
      if (data.text) onDelta(data.text);
      if (data.finish_reason) result.finishReason = String(data.finish_reason);
      if (data.event_type === "stream-end") {
        result.terminated = true;
        return true;
      }
    } catch (error) {
      // Ignore malformed SSE chunks.
    }
    return false;
  };

  const handleResponsesSseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return false;
    let data;
    try {
      data = JSON.parse(payload);
    } catch (error) {
      return false;
    }
    const type = data.type || "";
    if (type === "response.output_text.delta" && typeof data.delta === "string") {
      onDelta(data.delta);
    } else if (type === "response.refusal.delta" && typeof data.delta === "string") {
      result.refusal += data.delta;
    } else if (
      type === "response.reasoning_summary_text.delta" &&
      onReasoning &&
      typeof data.delta === "string"
    ) {
      onReasoning(data.delta);
    } else if (type === "response.output_text.annotation.added" && data.annotation) {
      result.annotations.push(data.annotation);
    } else if (type === "response.completed") {
      result.terminated = true;
      const completedResponse = data.response || {};
      if (completedResponse.incomplete_details && completedResponse.incomplete_details.reason) {
        result.finishReason = completedResponse.incomplete_details.reason;
        if (completedResponse.incomplete_details.reason === "content_filter") {
          result.blocked = "content_filter";
        }
      }
      const output = data.response && data.response.output;
      if (Array.isArray(output)) {
        for (const item of output) {
          if (Array.isArray(item.annotations)) result.annotations.push(...item.annotations);
          if (Array.isArray(item.content)) {
            for (const part of item.content) {
              if (Array.isArray(part.annotations)) {
                result.annotations.push(...part.annotations);
              }
            }
          }
        }
      }
      return true;
    } else if (type === "response.failed" || type === "response.incomplete") {
      const responseObj = data.response || {};
      const detail = responseObj.error || {};
      const reason =
        responseObj.incomplete_details && responseObj.incomplete_details.reason;
      if (
        reason === "content_filter" ||
        /content_policy|content_filter/i.test(String(detail.code || ""))
      ) {
        result.blocked = String(reason || detail.code);
        result.finishReason = String(reason || detail.code);
        result.terminated = true;
        return true;
      }
      const error = new Error(
        detail.message ||
          (reason ? `Response incomplete: ${reason}` : "OpenAI response failed")
      );
      error.status = 400;
      throw error;
    }
    return false;
  };

  const getHandler = () => {
    if (kind === "ndjson") return handleNdjsonLine;
    if (kind === "anthropic-sse") return handleAnthropicSseLine;
    if (kind === "gemini-sse") return handleGeminiSseLine;
    if (kind === "cohere-sse") return handleCohereSseLine;
    if (kind === "responses-sse") return handleResponsesSseLine;
    return handleSseLine;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split("\n");
    buffer = parts.pop();
    const handler = getHandler();

    // A provider can buffer the whole reply and deliver it in one burst. Yield
    // periodically so the coalesced renderer can paint and the sidebar stays
    // responsive instead of draining thousands of deltas in one task.
    let lastYield = performance.now();
    for (const part of parts) {
      if (handler(part)) return finalizeResult(result);
      if (performance.now() - lastYield >= 40) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
  }

  if (buffer.trim()) {
    getHandler()(buffer);
  }
  return finalizeResult(result);
}

// ---------- External run support (context menu / Alt+select) ----------

function handlePendingRun(payload) {
  if (!payload || !payload.toolId || !payload.text) return false;

  const tool = effectiveTools().find((item) => item.id === payload.toolId);
  if (!tool) {
    appendSystemMessage(`Tool "${payload.toolId}" is no longer available.`);
    return false;
  }

  const key = `${payload.toolId}|${payload.text}`;
  const now = Date.now();
  if (key === state.lastRunKey && now - state.lastRunAt < 3000) return true;
  state.lastRunKey = key;
  state.lastRunAt = now;

  if (state.generating) {
    appendSystemMessage("Wait for the current generation to finish first.");
    return true;
  }

  runToolRequest({ tool, userText: payload.text, clearComposer: false });
  return true;
}

async function processPendingRun() {
  try {
    const result = await api.storage.local.get([PENDING_KEY]);
    if (result && result[PENDING_KEY]) {
      handlePendingRun(result[PENDING_KEY]);
      await api.storage.local.remove([PENDING_KEY]);
    }
  } catch (error) {
    // No-op.
  }
}

// ---------- Panel state reporter ----------

function setupPanelStateReporter() {
  const KEY = "penguin_panel_state";

  function report(open) {
    try {
      api.runtime
        .sendMessage({
          type: open ? "penguin_panel_opened" : "penguin_panel_closed",
        })
        .catch(() => {});
    } catch (error) {
      // No-op.
    }
    try {
      api.storage.local.set({ [KEY]: { open, ts: Date.now() } });
    } catch (error) {
      // No-op.
    }
  }

  function reportCurrentVisibility() {
    let hidden = false;
    try {
      hidden =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden";
    } catch (error) {
      // No-op.
    }
    report(!hidden);
  }

  reportCurrentVisibility();
  document.addEventListener("visibilitychange", reportCurrentVisibility);
  window.addEventListener("pagehide", () => report(false));
  window.addEventListener("unload", () => report(false));
}
