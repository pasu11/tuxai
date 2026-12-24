// TuxAI - tiny shared i18n helper (English / Chinese).
// Loaded as a classic script so both the sidebar and the content script can
// use it through the global `TuxAIi18n`.
(function (root) {
  "use strict";

  const LANG_KEY = "penguin_language";

  const MESSAGES = {
    en: {
      "app.title": "Tux AI Sidebar",
      "status.ready": "Ready",
      "header.toggleTheme": "Toggle theme",
      "header.toggleLanguage": "Switch language",
      "header.toggleSettings": "Toggle settings",

      "find.toggle": "Find in chat",
      "find.placeholder": "Find in this chat",
      "find.prev": "Previous match",
      "find.next": "Next match",
      "find.close": "Close",

      "tab.cloud": "Cloud Server",
      "tab.local": "Local Server",
      "tab.ui": "UI",
      "tab.embedded": "Built-in",
      "tab.tools": "Tools",
      "tab.misc": "Misc",

      "cloud.provider": "Provider",
      "cloud.addServer": "Add server",
      "cloud.remove": "Remove",
      "cloud.serverNamePlaceholder": "Server name, e.g. Groq",
      "cloud.add": "Add",
      "cloud.cancel": "Cancel",
      "cloud.apiUrl": "API URL",
      "cloud.apiKey": "API key",
      "cloud.models": "Models",
      "cloud.addCustomModel": "Add custom model",
      "cloud.fetch": "Fetch",
      "cloud.customModelPlaceholder": "Custom model name",
      "cloud.modelsHint":
        "Fetched models are enabled by default. Disable any model you don't want in the model dropdown above the chat box. Custom models are kept when you Fetch again.",
      "cloud.keyHint":
        "Your key is stored only in this extension's local browser storage.",

      "consent.title": "Cloud permission",
      "consent.hint":
        "Firefox asks for your consent before TuxAI can send text to a cloud provider.",
      "consent.grant": "Grant permission",
      "consent.granted": "Permission granted.",
      "consent.denied":
        "Permission was not granted. You can also manage it in about:addons → Permissions and data.",

      "local.backend": "Backend",
      "local.endpointUrl": "Endpoint URL",
      "local.privacyHint":
        "Requests go directly to the local server you configure. Nothing is sent to TuxAI servers.",

      "ui.display": "Display",
      "ui.textSize": "Text size: 10–24",
      "ui.reset": "Reset",
      "ui.contextSize": "Context size (History sent to the model.)",
      "ui.interfaceSize": "Interface size",
      "ui.chatFont": "Chat font",
      "ui.interfaceFont": "Interface font",
      "ui.fontSystem": "System default",
      "ui.language": "Language",
      "ui.langAuto": "Auto (follow browser)",
      "ui.langEn": "English",
      "ui.langZh": "中文",
      "ui.languageHint": "Language of the sidebar and page popup.",
      "ui.popupShortcut": "Popup shortcut",
      "ui.quickToolShortcut": "Quick tool shortcut",
      "ui.shortcutKey": "Shortcut key",
      "ui.quickTool": "Tool",
      "ui.quickToolNoTools": "No tools available",
      "ui.shortcutDisabled": "Disabled",

      "sound.title": "Text to speech",
      "sound.provider": "TTS provider",
      "sound.sameAsChat": "Same as chat provider",
      "sound.localServer": "Local server",
      "sound.addProvider": "Add TTS provider",
      "sound.removeProvider": "Remove",
      "sound.providerNamePlaceholder": "Provider name, e.g. Kokoro",
      "sound.addProviderConfirm": "Add",
      "sound.model": "TTS model",
      "sound.use": "Use",
      "sound.fetch": "Fetch",
      "sound.fetching": "Fetching...",
      "sound.activeModel": "Active TTS model",
      "sound.reset": "Reset",
      "sound.apiUrl": "TTS API URL",
      "sound.apiKey": "TTS API key",
      "sound.optionalOverride": "(optional override)",
      "sound.voice": "Voice",
      "sound.test": "Test",
      "sound.notSupported": "TTS not supported",
      "sound.hint":
        "The TTS provider/model is independent of the chat model, so you can chat with DeepSeek and speak with OpenAI at the same time: pick OpenAI as the TTS provider (it reuses the OpenAI key stored in the Cloud Server tab), then set the TTS model to gpt-4o-mini-tts. Leave the provider as “Same as chat provider” to reuse the chat connection. For a local or self-hosted OpenAI-compatible speech server (for example Kokoro-FastAPI on http://localhost:5001), choose Local server to reuse the Local Server tab URL, or add a custom provider with the + button. Switching a provider restores that provider's saved model/voice, re-fills its URL/key, and fetches its model and voice lists; Fetch does the same on demand, and Use applies the typed model. Local/custom endpoints accept any model name. The active model is shown below the voice picker, and while reading the sidebar and page popup show which model is speaking.",

      "tools.title": "Manage Tools",
      "tools.new": "New tool",
      "tools.resetDefaults": "Reset defaults",
      "tools.tool": "Tool",
      "tools.noTools": "No tools",
      "tools.moveUp": "Move up",
      "tools.moveDown": "Move down",
      "tools.name": "Name",
      "tools.namePlaceholder": "Tool name",
      "tools.model": "Model",
      "tools.modelHint":
        "Defaults to the model selected in the chat window. Pick another fetched model to always use it for this tool.",
      "tools.primaryModel": "Primary model",
      "tools.primaryModelHint":
        "Defaults to the model selected in the chat window. Pick another fetched model to always use it for this tool.",
      "tools.fallbackModel": "Fallback model",
      "tools.fallbackModelHint":
        "Used only when the primary model refuses or returns an empty response. Leave empty to never switch.",
      "tools.fallbackNone": "No fallback (do not switch)",
      "tools.autoSwitch": "Auto-switch model on refusal or empty reply",
      "tools.autoSwitchHint":
        "When on, a refusal or empty reply retries the request with the fallback model. The fallback model must be set for a tool.",
      "tools.fallbackSwitched":
        "Primary model refused or returned an empty response. Retried with the fallback model.",
      "tools.fallbackSwitching":
        "Model {from} failed ({reason}); retrying with {to}.",
      "tools.fallbackFailed":
        "Both the primary and fallback models failed. Tried: {models}",
      "tools.sameAsChatModel": "Same as chat",
      "tools.modelUnavailable": "Unavailable",
      "tools.systemPrompt": "System prompt",
      "tools.promptPlaceholder": "Describe what this tool should do...",
      "tools.save": "Save tool",
      "tools.delete": "Delete",

      "search.title": "Web search",
      "search.on": "Web search on",
      "search.off": "Web search off",
      "search.toggleTip":
        "Turn web search on/off with the globe button above the chat. The model decides when to search.",
      "search.fetchPages": "Also read the top result pages for better answers",
      "search.fetchPagesTip":
        "Fetch the top result pages and add them as context for the answer.",
      "search.nativeOpenai":
        "Use OpenAI's built-in web search when available (OpenAI only)",
      "search.nativeOpenaiTip":
        "OpenAI only. Uses your API key; otherwise queries go to DuckDuckGo (Bing fallback).",
      "search.deepseek":
        "Use DeepSeek's own Search API when available (DeepSeek only)",
      "search.deepseekTip":
        "DeepSeek only. Uses your DeepSeek API key and DeepSeek's in-house search engine. DeepSeek bills it per successful search (failed and empty searches are not billed); otherwise queries go to DuckDuckGo/Bing.",
      "search.searchingDeepseek": "Searching with DeepSeek",
      "search.tabFallback":
        "Retry in a background tab if the extension's search request is blocked",
      "search.tabFallbackTip":
        "Some browsers and blockers reject requests made from an extension page but allow the same search in a normal tab. The temporary tab is closed as soon as its results are read.",
      "search.searchingTab": "Searching in a background tab",
      "search.sources": "Sources",
      "search.searching": "Searching the web",
      "search.test": "Test search",
      "search.testRunning": "Testing search...",
      "search.testOk": "Search works",
      "search.testFailed": "Search failed",

      "misc.title": "Backup/Restore settings",
      "misc.export": "Export settings backup",
      "misc.import": "Import settings backup",
      "misc.hint":
        "Export saves all settings, including API keys, models, and every tool (name, prompt, and model). Chat history is not included. Import restores them and reloads the sidebar.",
      "misc.historyTitle": "Backup/Restore chat history",
      "misc.historyExport": "Export chat history",
      "misc.historyImport": "Import chat history",
      "misc.historyHint":
        "Export saves every chat session and open tab. Import replaces the current chat history and reloads the sidebar.",

      "selection.from": "From your selected text",
      "selection.clear": "Clear selected text",

      "composer.noModel": "No model selected",
      "composer.switchModel": "Switch model",
      "composer.webSearch": "Web search (off by default)",
      "composer.attach": "Attach file/image",
      "composer.history": "Previous chat sessions",
      "composer.newChat": "New chat",
      "composer.newTab": "New tab",
      "composer.tabLimit": "Tab limit reached (4 tabs)",
      "composer.resizeHint": "Drag to resize · double-click to reset",
      "composer.ask": "Ask TuxAI...",
      "composer.message": "Message",
      "composer.send": "Send message",
      "composer.scrollToBottom": "Scroll to latest",
      "composer.jumpPrevUser": "Jump to previous message",
      "composer.jumpNextUser": "Jump to next message",

      "tab.untitled": "New chat",
      "tab.close": "Close tab",

      "history.title": "Previous chat sessions",
      "history.deleteAll": "Delete all",
      "history.close": "Close history",
      "history.back": "Back",
      "history.edit": "Edit chat",
      "history.editTitle": "Edit chat",
      "history.editPlaceholder": "Chat title",
      "history.editNoMessages": "This chat has no messages.",
      "history.editDelete": "Delete this message",
      "history.editStale":
        "This chat changed while it was open for editing. Reopen it and try again.",
      "history.editLoading": "Loading chat…",
      "history.editSaved": "Saved",
      "history.editMissing": "This chat no longer exists.",
      "history.messages": "messages",
      "history.editSave": "Save",
      "history.editCancel": "Cancel",

      "role.you": "You",
      "role.assistant": "Assistant",
      "msg.thinking": "Thinking...",
      "msg.reasoning": "Reasoning",
      "msg.copy": "Copy message",
      "msg.copyCode": "Copy code",
      "msg.copied": "Copied!",
      "msg.copyFailed": "Copy failed",
      "msg.readAloud": "Read aloud",
      "msg.readingWith": "Reading with",
      "msg.stopReading": "Stop reading",
      "msg.ttsFailed": "Text-to-speech failed",
      "msg.audioFailed": "Audio playback failed",
      "msg.clickExpand": "Click to expand",
      "msg.clickCollapse": "Click to collapse",
      "msg.nothingToSpeak": "There is nothing to read aloud.",
      "msg.incomplete":
        "The connection ended before the reply finished - this answer may be incomplete.",

      "status.connecting": "Connecting...",
      "status.generating": "Generating...",
      "status.reasoning": "Reasoning...",
      "status.done": "Done",
      "status.stopped": "Stopped",
      "status.error": "Error",
      "status.noResponse": "No response content",

      "popup.pickTool": "Pick a tool",
      "popup.toolMissing": "This tool is no longer available.",
      "popup.result": "Result",
      "popup.unchanged": "Same as the original — nothing to change.",
      "popup.error": "Error",
      "popup.working": "Working...",
      "popup.back": "Back",
      "popup.close": "Close",
      "popup.more": "More",
      "popup.less": "Less",
      "popup.replace": "Replace original",
      "popup.replaced": "Replaced!",
      "popup.replaceFailed": "Replace failed",
      "popup.alreadyReplaced": "Already replaced",
      "popup.undoReplace": "Restore original",
      "popup.restored": "Restored",
      "popup.restoreFailed": "Restore failed",
      "popup.generating": "Generating speech...",
      "popup.stopReading": "Stop reading",
      "popup.failed": "Text-to-speech failed",
      "popup.noTools": "No tools available.",
      "popup.pin": "Pin",
      "popup.unpin": "Unpin",
      "popup.noText": "No text to speak.",
      "popup.ttsNotSupported": "TTS not supported",
    },

    zh: {
      "app.title": "Tux AI 侧边栏",
      "status.ready": "就绪",
      "header.toggleTheme": "切换主题",
      "header.toggleLanguage": "切换语言",
      "header.toggleSettings": "切换设置",

      "find.toggle": "在聊天中查找",
      "find.placeholder": "在此聊天中查找",
      "find.prev": "上一处",
      "find.next": "下一处",
      "find.close": "关闭",

      "tab.cloud": "云端服务",
      "tab.local": "本地服务",
      "tab.ui": "界面",
      "tab.embedded": "内嵌功能",
      "tab.tools": "工具",
      "tab.misc": "其他",

      "cloud.provider": "服务商",
      "cloud.addServer": "添加服务商",
      "cloud.remove": "移除",
      "cloud.serverNamePlaceholder": "服务商名称，例如 Groq",
      "cloud.add": "添加",
      "cloud.cancel": "取消",
      "cloud.apiUrl": "API 地址",
      "cloud.apiKey": "API 密钥",
      "cloud.models": "模型",
      "cloud.addCustomModel": "添加自定义模型",
      "cloud.fetch": "获取",
      "cloud.customModelPlaceholder": "自定义模型名称",
      "cloud.modelsHint":
        "获取到的模型默认启用。可在聊天框上方的模型下拉里禁用不需要的模型。再次获取会保留自定义模型。",
      "cloud.keyHint": "密钥只保存在此扩展的本地浏览器存储中。",

      "consent.title": "云端权限",
      "consent.hint": "Firefox 需要你授权后，TuxAI 才能把内容发送到云端服务商。",
      "consent.grant": "授予权限",
      "consent.granted": "已授予权限。",
      "consent.denied": "未授予权限。你也可以在 about:addons → 权限与数据 中管理。",

      "local.backend": "后端",
      "local.endpointUrl": "服务地址",
      "local.privacyHint":
        "请求直接发往你配置的本地服务，不会发送到 TuxAI 服务器。",

      "ui.display": "显示",
      "ui.textSize": "文字大小：10–24",
      "ui.reset": "重置",
      "ui.contextSize": "上下文长度（发送给模型的历史长度）",
      "ui.interfaceSize": "界面缩放",
      "ui.chatFont": "聊天字体",
      "ui.interfaceFont": "界面字体",
      "ui.fontSystem": "系统默认",
      "ui.language": "语言",
      "ui.langAuto": "自动（跟随浏览器）",
      "ui.langEn": "English",
      "ui.langZh": "中文",
      "ui.languageHint": "侧边栏和页面弹窗的语言。",
      "ui.popupShortcut": "弹窗快捷键",
      "ui.quickToolShortcut": "快捷工具快捷键",
      "ui.shortcutKey": "快捷键",
      "ui.quickTool": "工具",
      "ui.quickToolNoTools": "暂无可用工具",
      "ui.shortcutDisabled": "禁用",

      "sound.title": "语音朗读",
      "sound.provider": "TTS 服务商",
      "sound.sameAsChat": "与聊天服务商相同",
      "sound.localServer": "本地服务器",
      "sound.addProvider": "添加 TTS 服务商",
      "sound.removeProvider": "移除",
      "sound.providerNamePlaceholder": "服务商名称，例如 Kokoro",
      "sound.addProviderConfirm": "添加",
      "sound.model": "TTS 模型",
      "sound.use": "使用",
      "sound.fetch": "抓取",
      "sound.fetching": "抓取中...",
      "sound.activeModel": "当前 TTS 模型",
      "sound.reset": "重置",
      "sound.apiUrl": "TTS API 地址",
      "sound.apiKey": "TTS API 密钥",
      "sound.optionalOverride": "（可选覆盖）",
      "sound.voice": "音色",
      "sound.test": "测试",
      "sound.notSupported": "不支持 TTS",
      "sound.hint":
        "TTS 的服务商/模型与聊天模型相互独立，所以可以一边用 DeepSeek 聊天、一边用 OpenAI 朗读：把 TTS 服务商选为 OpenAI（复用它存在云端服务里的密钥），再把 TTS 模型设为 gpt-4o-mini-tts。服务商保持“与聊天服务商相同”则沿用聊天连接。若使用本地或自建的 OpenAI 兼容语音服务（例如运行在 http://localhost:5001 的 Kokoro-FastAPI），可选“本地服务器”复用本地服务器标签页的地址，或点 + 添加自定义服务商。切换服务商会恢复该服务商上次的模型/音色、重新填充 URL/密钥，并自动抓取模型与音色列表；“抓取”按钮可随时手动抓取，“使用”则应用输入的模型；本地/自定义服务商接受任意模型名。当前使用的模型显示在音色选择下方，朗读时侧边栏与页面弹窗都会显示正在使用的模型。",

      "tools.title": "管理工具",
      "tools.new": "新建工具",
      "tools.resetDefaults": "恢复默认",
      "tools.tool": "工具",
      "tools.noTools": "没有工具",
      "tools.moveUp": "上移",
      "tools.moveDown": "下移",
      "tools.name": "名称",
      "tools.namePlaceholder": "工具名称",
      "tools.model": "模型",
      "tools.modelHint":
        "默认使用聊天窗口中选中的模型。也可以选择其它已获取的模型，让这个工具始终使用它。",
      "tools.primaryModel": "主要模型",
      "tools.primaryModelHint":
        "默认使用聊天窗口中选中的模型。也可以选择其它已获取的模型，让这个工具始终使用它。",
      "tools.fallbackModel": "后备模型",
      "tools.fallbackModelHint":
        "仅当主要模型拒答或返回空内容时使用。留空表示不自动换模型。",
      "tools.fallbackNone": "不换模型（留空）",
      "tools.autoSwitch": "拒答或空返回时自动换模型",
      "tools.autoSwitchHint":
        "开启后，主要模型拒答或空返回时会改用后备模型重试；需要先在工具里设置后备模型。",
      "tools.fallbackSwitched":
        "主要模型拒答或返回空内容，已改用后备模型重试。",
      "tools.fallbackSwitching":
        "模型 {from} 失败（{reason}），正改用 {to} 重试。",
      "tools.fallbackFailed":
        "主要模型和后备模型都失败了。已尝试：{models}",
      "tools.sameAsChatModel": "与聊天相同",
      "tools.modelUnavailable": "不可用",
      "tools.systemPrompt": "系统提示词",
      "tools.promptPlaceholder": "描述这个工具应该做什么……",
      "tools.save": "保存工具",
      "tools.delete": "删除",

      "search.title": "网页搜索",
      "search.on": "网页搜索已开启",
      "search.off": "网页搜索已关闭",
      "search.toggleTip":
        "用聊天框上方的地球按钮开启或关闭网页搜索，由模型自行决定何时搜索。",
      "search.fetchPages": "同时读取前几个结果页面，以获得更好的回答",
      "search.fetchPagesTip": "抓取前几个结果页面的内容，作为回答的补充上下文。",
      "search.nativeOpenai": "可用时使用 OpenAI 内置网页搜索（仅 OpenAI）",
      "search.nativeOpenaiTip":
        "仅 OpenAI。会使用你的 API key；否则查询会发送到 DuckDuckGo（失败时改用 Bing）。",
      "search.deepseek": "可用时使用 DeepSeek 自己的搜索 API（仅 DeepSeek）",
      "search.deepseekTip":
        "仅 DeepSeek。使用你的 DeepSeek API key 和 DeepSeek 自家搜索引擎；DeepSeek 按成功搜索次数计费（失败和空结果不计费），否则查询会走 DuckDuckGo/Bing。",
      "search.searchingDeepseek": "正在使用 DeepSeek 搜索",
      "search.tabFallback": "如果扩展的搜索请求被拦截，则在后台标签页重试",
      "search.tabFallbackTip":
        "有些浏览器或拦截插件会拒绝从扩展页面发出的请求，却允许在普通标签页中打开同一个搜索。读完结果后会立即关闭这个临时标签页。",
      "search.searchingTab": "正在后台标签页中搜索",
      "search.sources": "来源",
      "search.searching": "正在搜索网页",
      "search.test": "测试搜索",
      "search.testRunning": "正在测试搜索……",
      "search.testOk": "搜索可用",
      "search.testFailed": "搜索失败",

      "misc.title": "备份 / 恢复设置",
      "misc.export": "导出设置备份",
      "misc.import": "导入设置备份",
      "misc.hint":
        "导出会保存所有设置（含 API 密钥、模型，以及每个工具的名称、提示词和模型），但不包含聊天记录。导入会恢复这些设置并重新加载侧边栏。",
      "misc.historyTitle": "备份 / 恢复聊天记录",
      "misc.historyExport": "导出聊天记录",
      "misc.historyImport": "导入聊天记录",
      "misc.historyHint":
        "导出会保存全部聊天会话和当前打开的标签页。导入会替换现有聊天记录并重新加载侧边栏。",

      "selection.from": "来自你选中的文本",
      "selection.clear": "清除选中的文本",

      "composer.noModel": "未选择模型",
      "composer.switchModel": "切换模型",
      "composer.webSearch": "网页搜索（默认关闭）",
      "composer.attach": "附加文件/图片",
      "composer.history": "历史会话",
      "composer.newChat": "新对话",
      "composer.newTab": "新标签页",
      "composer.tabLimit": "标签页已达上限（4 个）",
      "composer.resizeHint": "拖动调整高度 · 双击复位",
      "composer.ask": "向 TuxAI 提问……",
      "composer.message": "消息",
      "composer.send": "发送消息",
      "composer.scrollToBottom": "滚动到最新",
      "composer.jumpPrevUser": "跳到上一条消息",
      "composer.jumpNextUser": "跳到下一条消息",

      "tab.untitled": "新对话",
      "tab.close": "关闭标签页",

      "history.title": "历史会话",
      "history.deleteAll": "全部删除",
      "history.close": "关闭历史",
      "history.back": "返回",
      "history.edit": "修改聊天",
      "history.editTitle": "修改聊天",
      "history.editPlaceholder": "聊天标题",
      "history.editNoMessages": "这个聊天还没有消息。",
      "history.editDelete": "删除这条消息",
      "history.editStale": "编辑期间这个聊天发生了变化，请重新打开后再改。",
      "history.editLoading": "正在载入聊天…",
      "history.editSaved": "已保存",
      "history.editMissing": "这个聊天已经被删除了。",
      "history.messages": "条消息",
      "history.editSave": "保存",
      "history.editCancel": "取消",

      "role.you": "你",
      "role.assistant": "助手",
      "msg.thinking": "思考中……",
      "msg.reasoning": "推理过程",
      "msg.copy": "复制消息",
      "msg.copyCode": "复制代码",
      "msg.copied": "已复制！",
      "msg.copyFailed": "复制失败",
      "msg.readAloud": "朗读",
      "msg.readingWith": "正在使用",
      "msg.stopReading": "停止朗读",
      "msg.ttsFailed": "语音朗读失败",
      "msg.audioFailed": "音频播放失败",
      "msg.clickExpand": "点击展开",
      "msg.clickCollapse": "点击收起",
      "msg.nothingToSpeak": "没有可朗读的内容。",
      "msg.incomplete": "连接在回复结束前中断，这段回答可能不完整。",

      "status.connecting": "连接中……",
      "status.generating": "生成中……",
      "status.reasoning": "推理中……",
      "status.done": "完成",
      "status.stopped": "已停止",
      "status.error": "错误",
      "status.noResponse": "无回复内容",

      "popup.pickTool": "选择工具",
      "popup.toolMissing": "这个工具已不可用。",
      "popup.result": "结果",
      "popup.unchanged": "结果与原文相同，未发现需要修改的地方。",
      "popup.error": "错误",
      "popup.working": "处理中……",
      "popup.back": "返回",
      "popup.close": "关闭",
      "popup.more": "更多",
      "popup.less": "收起",
      "popup.replace": "替换原文",
      "popup.replaced": "已替换！",
      "popup.replaceFailed": "替换失败",
      "popup.alreadyReplaced": "已替换",
      "popup.undoReplace": "撤销替换",
      "popup.restored": "已还原",
      "popup.restoreFailed": "撤销失败",
      "popup.generating": "正在生成语音……",
      "popup.stopReading": "停止朗读",
      "popup.failed": "语音朗读失败",
      "popup.noTools": "没有可用的工具。",
      "popup.pin": "固定",
      "popup.unpin": "取消固定",
      "popup.noText": "没有可朗读的内容。",
      "popup.ttsNotSupported": "不支持 TTS",
    },
  };

  function detectLang() {
    try {
      const nav = (root.navigator && root.navigator.language) || "en";
      return String(nav).toLowerCase().startsWith("zh") ? "zh" : "en";
    } catch (error) {
      return "en";
    }
  }

  function resolveLang(pref) {
    if (pref === "zh" || pref === "en") return pref;
    return detectLang();
  }

  function translate(lang, key, fallback) {
    const table = MESSAGES[lang] || MESSAGES.en;
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
    if (Object.prototype.hasOwnProperty.call(MESSAGES.en, key)) {
      return MESSAGES.en[key];
    }
    return fallback !== undefined ? fallback : key;
  }

  // Translates every element under `root` carrying data-i18n* attributes.
  function apply(lang, root) {
    const doc = root || (typeof document !== "undefined" ? document : null);
    if (!doc) return;
    doc.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = translate(lang, key, el.textContent);
    });
    doc.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", translate(lang, key));
    });
    doc.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (key) el.setAttribute("title", translate(lang, key));
    });
    doc.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
      const key = el.getAttribute("data-i18n-aria-label");
      if (key) el.setAttribute("aria-label", translate(lang, key));
    });
    doc.querySelectorAll("[data-i18n-tooltip]").forEach((el) => {
      const key = el.getAttribute("data-i18n-tooltip");
      if (key) el.setAttribute("data-tooltip", translate(lang, key));
    });
  }

  const api = {
    LANG_KEY,
    MESSAGES,
    detectLang,
    resolveLang,
    t: translate,
    apply,
  };

  // Expose as a sandbox global. Content scripts share `globalThis`/`self`
  // across files in both Chrome and Firefox, whereas `window` differs in
  // Firefox content scripts (it is the page's Xray-wrapped window).
  root.TuxAIi18n = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})(
  typeof globalThis !== "undefined"
    ? globalThis
    : typeof self !== "undefined"
      ? self
      : this
);
