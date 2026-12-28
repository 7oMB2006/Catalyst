"use strict";

const dfsc = document.querySelector('meta[name="catalyst-mode"]').content === "dfsc";
let token = document.querySelector('meta[name="catalyst-setup"]').content;
const form = document.querySelector("#settings");
const editor = document.querySelector("#editor");
const settingsStatus = document.querySelector("#settings-status");
const routingForm = document.querySelector("#routing-settings");
const routingEditor = document.querySelector("#routing-editor");
const routingFields = document.querySelector("#routing-fields");
const routingStatus = document.querySelector("#routing-status");
const hostStatus = document.querySelector("#host-status");
const provider = form.elements.namedItem("CODEX_VIDEO_PROVIDER");
const checks = document.querySelector("#checks");
const snippet = document.querySelector("#snippet");
const copy = document.querySelector("#copy");
const hostButtons = [...document.querySelectorAll("[data-host]")];
const hostRepairButtons = [...document.querySelectorAll("[data-host-repair]")];
const authCards = [...document.querySelectorAll("[data-auth-platform]")];
const authForm = card => card.querySelector("[data-auth-form]");
const authFields = card => [...authForm(card).querySelectorAll("[name]")];
const authPending = new Set();
let authActionPending = false;
let authSequence = 0;
let authTimer;
let authPollFailures = 0;
const show = (target, message, state = "") => {
  if (target.textContent !== message) target.textContent = message;
  if (target.dataset.state !== state) target.dataset.state = state;
};
let current;
let loading = false;
let routingDirty = false;
const restartMessage = dfsc ? "已保存。请在 DFSC 重启当前会话以应用设置。" : "已保存。请点击「重载 Catalyst」应用。";

async function connectDfsc() {
  if (!dfsc) return;
  const ticket = new URLSearchParams(location.hash.slice(1)).get("dfsc-ticket");
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  if (ticket) {
    sessionStorage.removeItem("catalyst-dfsc-session");
    const response = await fetch("/.well-known/dfsc-webui/redeem", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket }),
    });
    if (response.ok) sessionStorage.setItem("catalyst-dfsc-session", (await response.json()).session);
  }
  token = sessionStorage.getItem("catalyst-dfsc-session") || "";
  if (!token) throw new Error("请从 DFSC 的 Catalyst 插件详情重新打开 WebUI。");
}

const STEPFUN_BASE_PRESETS = [
  { id: "api", label: "API 直调", url: "https://api.stepfun.com/v1", note: "开放平台默认地址", videoModel: "step-5", asrModel: "stepaudio-2.5-asr" },
  { id: "step_plan", label: "Step Plan", url: "https://api.stepfun.com/step_plan/v1", note: "Step Plan Credit 通道", videoModel: "step-5", asrModel: "stepaudio-2.5-asr" },
];
const STEPFUN_MODEL_PRESETS = {
  video: [
    { value: "step-5", label: "step-5", note: "正式版旗舰，API 与 Step Plan 均可", channels: ["api", "step_plan"] },
    { value: "step-5-preview", label: "step-5-preview", note: "预览版旗舰，API 与 Step Plan 均可", channels: ["api", "step_plan"] },
    { value: "step-3.7-flash", label: "step-3.7-flash", note: "高速多模态，API 与 Step Plan 均可", channels: ["api", "step_plan"] },
  ],
  asr: [
    { value: "stepaudio-2.5-asr", label: "stepaudio-2.5-asr", note: "默认转写模型，API 与 Step Plan 均可", channels: ["api", "step_plan"] },
    { value: "stepaudio-3-asr-max", label: "stepaudio-3-asr-max", note: "开放平台已验证的转写模型", channels: ["api"] },
  ],
};

// Project a series of terrain profiles from back to front. The opaque fill on
// each profile hides the lines behind the ridge, like a relief print.
function drawTerrain() {
  const canvas = document.querySelector("#terrain");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 1160;
  canvas.height = 400;
  ctx.scale(2, 2);
  const paper = "#232824";
  const copper = ctx.createLinearGradient(15, 0, 578, 0);
  copper.addColorStop(0, paper);
  copper.addColorStop(.2, "#656952");
  copper.addColorStop(.48, "#e89261");
  copper.addColorStop(.69, "#ffae79");
  copper.addColorStop(1, "#a26949");
  ctx.fillStyle = "#444b41";
  for (let x = 24; x < 580; x += 14) {
    for (let y = 8; y < 200; y += 14) ctx.fillRect(x, y, 1, 1);
  }
  for (let row = 0; row <= 81; row++) {
    const y = (row - 36) / 25;
    ctx.beginPath();
    for (let x = -12; x <= 592; x += 2) {
      const u = (x - 325) / 110 + y * .29;
      const peak = Math.exp(-((u + .72) ** 2 * 1.5 + (y + .28) ** 2 * 1.12));
      const ridge = Math.exp(-((u - .9) ** 2 * 1.05 + (y - .18) ** 2 * .95));
      const saddle = Math.exp(-((u - .04) ** 2 * 2.8 + y ** 2 * 1.3));
      const height = 121 * peak + 108 * ridge - 33 * saddle;
      const py = 132 + y * 52 - height + 6 * Math.sin(u * 2.1 + y * 2.6);
      if (x === -12) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.lineTo(592, 230);
    ctx.lineTo(-12, 230);
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.strokeStyle = copper;
    ctx.lineWidth = .85;
    ctx.stroke();
  }
}

async function api(route, body) {
  const headers = { "x-catalyst-setup": token };
  const options = { headers };
  if (body !== undefined) {
    options.method = "POST";
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch("/api/" + route, options);
  const result = await response.json();
  if (dfsc && response.status === 403) throw new Error("请从 DFSC 的 Catalyst 插件详情重新打开 WebUI。");
  if (!response.ok) throw new Error(result.error);
  return result;
}

function closePresetPanels() {
  for (const button of document.querySelectorAll("[data-preset-toggle]")) {
    button.setAttribute("aria-expanded", "false");
    document.getElementById(button.dataset.presetToggle).hidden = true;
  }
}

function stepfunChannel() {
  const value = form.elements.namedItem("STEPFUN_BASE_URL").value.trim().replace(/\/+$/, "");
  return STEPFUN_BASE_PRESETS.find((preset) => preset.url === value)?.id;
}

function renderPresetPanel(panel, items, selected, choose) {
  panel.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "preset-empty";
    empty.textContent = "当前地址没有匹配的预设，仍可手动填写模型名。";
    panel.append(empty);
    return;
  }
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preset-option";
    button.dataset.value = item.value;
    button.classList.toggle("is-active", item.value === selected);
    const label = document.createElement("strong");
    label.textContent = item.label;
    const note = document.createElement("span");
    note.textContent = item.note;
    button.append(label, note);
    button.addEventListener("click", () => choose(item));
    panel.append(button);
  }
}

function renderStepfunPresets() {
  const channel = stepfunChannel();
  const baseUrl = form.elements.namedItem("STEPFUN_BASE_URL");
  const videoModel = form.elements.namedItem("STEPFUN_VIDEO_MODEL");
  const asrModel = form.elements.namedItem("STEPFUN_ASR_MODEL");
  renderPresetPanel(document.querySelector("#stepfun-base-presets"), STEPFUN_BASE_PRESETS.map((preset) => ({
    value: preset.url, label: preset.label, note: preset.note, preset,
  })), baseUrl.value.trim().replace(/\/+$/, ""), (item) => {
    const preset = item.preset;
    baseUrl.value = preset.url;
    videoModel.value = preset.videoModel;
    asrModel.value = preset.asrModel;
    form.dispatchEvent(new Event("input", { bubbles: true }));
    renderStepfunPresets();
    closePresetPanels();
  });
  for (const [kind, input, panel] of [["video", videoModel, "#stepfun-video-presets"], ["asr", asrModel, "#stepfun-asr-presets"]]) {
    const items = STEPFUN_MODEL_PRESETS[kind].filter((preset) => !channel || preset.channels.includes(channel));
    renderPresetPanel(document.querySelector(panel), items, input.value.trim(), (item) => {
      input.value = item.value;
      form.dispatchEvent(new Event("input", { bubbles: true }));
      renderStepfunPresets();
      closePresetPanels();
    });
  }
}

function syncProvider() {
  document.querySelector("#provider-prompt").hidden = Boolean(provider.value);
  for (const name of ["gemini", "stepfun", "custom"]) {
    const group = document.querySelector("#" + name + "-fields");
    group.hidden = provider.value !== name;
    for (const field of group.querySelectorAll("input")) field.disabled = group.hidden;
  }
  form.elements.namedItem("GEMINI_VIDEO_MODEL").required = provider.value === "gemini";
  form.elements.namedItem("CUSTOM_BASE_URL").required = provider.value === "custom";
  form.elements.namedItem("CUSTOM_VIDEO_MODEL").required = provider.value === "custom";
  form.elements.namedItem("CUSTOM_ASR_MODEL").required = provider.value === "custom";
  renderStepfunPresets();
}

function fill(data) {
  syncAuthFields(data);
  current = data;
  editor.disabled = Boolean(data.readOnly);
  if (!routingDirty) renderRouting(data.routing);
  for (const [key, value] of Object.entries(data.values)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = value;
  }
  for (const name of ["gemini", "stepfun", "custom"]) {
    const key = name.toUpperCase() + "_API_KEY";
    form.elements.namedItem(key).value = "";
    document.querySelector("#" + name + "-key").textContent = data.configured[key] ? "已配置 · 留空保留" : "未配置";
  }
  syncProvider();
  document.querySelector("#draft").hidden = true;
  document.querySelector("#location").textContent = data.envFile;
  snippet.textContent = JSON.stringify({ mcpServers: { catalyst: data.launch } }, null, 2);
  if (data.hostTimeouts) {
    document.querySelector("#host-timeouts").textContent = `宿主启动超时 ${data.hostTimeouts.startupTimeoutSec} 秒 · 工具超时 ${data.hostTimeouts.toolTimeoutSec} 秒`;
  }
  renderPlatformAuth(data.platformAuth);
  if (!dfsc) refreshHostStatuses();
}

function renderRouting(routing) {
  routingForm.hidden = !routing;
  if (!routing) return;
  const { account, accountMatches, mode, models, independentCapabilities, capabilities } = routing;
  document.querySelector("#routing-account").textContent =
    `${account ? `${account.channel === "plan" ? "Step Plan" : "Step API"} · ${account.region}` : "没有可用的 DFSC 账户"}`
    + (Object.keys(models).length && !accountMatches ? " · 原模型来源账户已失效" : "")
    + (mode === "paused" ? " · 已暂停" : "");
  routingFields.replaceChildren(...capabilities.map(({ id, models: choices, independent }) => {
    const label = document.createElement("label");
    label.className = "field";
    label.textContent = { "model.text": "文本", "model.image": "图片理解", "model.video": "视频理解", "model.asr": "语音转写" }[id] ?? id;
    const select = document.createElement("select");
    select.name = id;
    select.add(new Option("不使用", ""));
    if (independent) select.add(new Option("独立 Provider", "independent"));
    for (const model of choices) select.add(new Option(`DFSC · ${model}`, `dfsc:${model}`));
    const saved = models[id];
    if (saved && !choices.includes(saved)) {
      const unavailable = new Option(`${saved} · 当前渠道不可用`, `dfsc:${saved}`);
      unavailable.disabled = true;
      select.add(unavailable);
    }
    const suggestAsr = id === "model.asr" && mode === "unconfigured"
      && account?.channel === "plan" && account.region === "cn"
      && !Object.keys(models).length && !independentCapabilities.length && choices.includes("stepaudio-3-asr");
    select.value = saved ? `dfsc:${saved}` : independentCapabilities.includes(id) ? "independent"
      : suggestAsr ? "dfsc:stepaudio-3-asr" : "";
    label.append(select);
    return label;
  }));
}

routingForm.addEventListener("change", () => { routingDirty = true; });
document.querySelector("#routing-refresh").addEventListener("click", async () => {
  if (!current || loading) return;
  routingEditor.disabled = true;
  try {
    const next = await api("config");
    routingDirty = false;
    if (next.revision !== current.revision && Object.keys(changedValues()).length)
      throw new Error("配置已在另一端更改。请重新打开设置页面。");
    if (next.revision !== current.revision) fill(next);
    else { current = next; renderRouting(next.routing); }
    editor.disabled = Boolean(current.readOnly);
    show(routingStatus, "");
  } catch (error) { show(routingStatus, error.message, "error"); }
  finally { routingEditor.disabled = false; }
});
routingForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!current?.routing || routingEditor.disabled) return;
  const models = {}, independentCapabilities = [];
  for (const select of routingFields.querySelectorAll("select")) {
    if (select.selectedOptions[0]?.disabled) {
      show(routingStatus, "请替换当前渠道无法使用的模型。", "error");
      return;
    }
    if (select.value.startsWith("dfsc:")) models[select.name] = select.value.slice(5);
    else if (select.value === "independent") independentCapabilities.push(select.name);
  }
  const { revision: selection, account } = current.routing;
  const routing = { selection, models, independentCapabilities,
    ...(Object.keys(models).length && { accountRevision: account?.revision }) };
  routingEditor.disabled = true;
  try {
    const next = await api("config", { revision: current.revision, values: {}, routing });
    current = next;
    routingDirty = false;
    renderRouting(next.routing);
    editor.disabled = Boolean(next.readOnly);
    show(routingStatus, restartMessage, "ok");
  } catch (error) { show(routingStatus, error.message, "error"); }
  finally { routingEditor.disabled = false; }
});

function renderHostStatus(host, status) {
  const meta = document.querySelector(`#${host}-host-meta`);
  const repair = document.querySelector(`[data-host-repair="${host}"]`);
  if (!status.configured) {
    meta.textContent = status.message || "尚未接入。";
    repair.hidden = true;
    return;
  }
  const timeout = status.toolTimeoutSec == null ? "未设置" : `${Math.round(status.toolTimeoutSec)} 秒`;
  meta.textContent = status.needsRepair
    ? `已接入，但工具超时 ${timeout}，低于推荐值。`
    : `已接入 · 启动超时 ${Math.round(status.startupTimeoutSec ?? 0)} 秒 · 工具超时 ${timeout}`;
  repair.hidden = !status.needsRepair;
}

async function refreshHostStatuses() {
  try {
    const statuses = await api("hosts");
    renderHostStatus("codex", statuses.codex);
    renderHostStatus("claude", statuses.claude);
  } catch (error) {
    show(hostStatus, error.message, "error");
  }
}

const authActive = status => status?.phase === "waiting" || status?.phase === "saving";
const authMessages = {
  idle: "", waiting: "请在专用窗口完成登录，确认后自动保存到本机。", saving: "正在保存登录态…",
  saved: dfsc ? "登录态已保存。请在 DFSC 重启当前会话以应用设置。" : "登录态已保存。请点击「重载 Catalyst」应用。",
  cancelled: "已取消，原有配置未更改。",
  expired: "未能在 3 分钟内确认登录。请重试。", error: "登录或保存未完成。请检查浏览器、网络或本地配置后重试。",
};

function authFieldValue(field, value) {
  return field.tagName === "SELECT" ? value.trim().toLowerCase() : value;
}

function setAuthField(field, value) {
  value = authFieldValue(field, value);
  if (field.tagName === "SELECT" && ![...field.options].some(option => option.value === value)) {
    field.add(new Option("现有配置（不支持）", value));
  }
  field.value = value;
}

function syncAuthFields(data, savedCard) {
  for (const card of authCards) for (const field of authFields(card)) {
    if (!current || card === savedCard || field.value.trim() === authFieldValue(field, current.values[field.name])) setAuthField(field, data.values[field.name]);
  }
}

function syncAuthChange(card, change) {
  if (!change || current.revision !== change.fromRevision || current.revision === change.revision) return;
  for (const field of authFields(card)) {
    const previous = current.values[field.name];
    if (field.value.trim() === authFieldValue(field, previous)) setAuthField(field, change.values[field.name]);
    current.values[field.name] = change.values[field.name];
  }
  current.revision = change.revision;
}

function renderPlatformAuth(statuses) {
  if (!statuses) return;
  current.platformAuth = statuses;
  const hasActive = Object.values(statuses).some(authActive);
  for (const card of authCards) {
    const platform = card.dataset.authPlatform;
    const status = statuses[platform];
    const active = authActive(status);
    const [file] = authFields(card);
    const overridden = current.overrides.includes(file.name);
    syncAuthChange(card, status.change);
    const state = card.querySelector("[data-auth-state]");
    show(state, active ? (status.phase === "saving" ? "正在保存" : "等待登录") : status.source ? "已配置" : "未配置", active ? "warning" : status.source ? "ok" : "");
    const start = card.querySelector('[data-auth-action="start"]');
    start.disabled = authActionPending || hasActive || overridden || authPending.has(card) || current.readOnly;
    const cancel = card.querySelector('[data-auth-action="cancel"]');
    cancel.hidden = status.phase !== "waiting";
    cancel.disabled = authActionPending;
    authForm(card).querySelector("fieldset").disabled = active || authPending.has(card) || current.readOnly;
    const fallback = overridden ? "启动环境指定了 Cookie 文件，需在宿主配置中更改。" : status.source === "file" ? "来源：本机 Cookie 文件。" : status.source === "browser" ? "来源：媒体下载时读取浏览器。" : "";
    const message = status.phase === "saved" && !status.source ? fallback : (authMessages[status.phase] || fallback);
    show(card.querySelector("[data-auth-message]"), message, ["expired", "error"].includes(status.phase) ? "error" : status.phase === "saved" ? "ok" : "");
  }
  scheduleAuthPoll();
}

function scheduleAuthPoll() {
  clearTimeout(authTimer);
  if (!authActionPending && Object.values(current.platformAuth ?? {}).some(authActive)) authTimer = setTimeout(pollAuth, 1_500);
}

async function pollAuth() {
  const sequence = authSequence;
  try {
    const result = await api("platform-auth");
    if (sequence !== authSequence) return;
    authPollFailures = 0;
    renderPlatformAuth(result);
  } catch {
    if (sequence !== authSequence) return;
    if (++authPollFailures < 4) scheduleAuthPoll();
    else for (const card of authCards) if (authActive(current.platformAuth[card.dataset.authPlatform])) {
      show(card.querySelector("[data-auth-message]"), "暂时无法读取状态。请刷新此页查看登录是否完成。", "error");
    }
  }
}

async function platformAction(card, action) {
  const message = card.querySelector("[data-auth-message]");
  if (action === "start" && Object.keys(changedValues(authForm(card))).length) {
    show(message, "请先保存或还原这张卡片中的配置，再开始登录。", "error");
    return;
  }
  authSequence++;
  authActionPending = true;
  renderPlatformAuth(current.platformAuth);
  show(message, action === "start" ? "正在打开登录窗口…" : "正在取消…");
  let failure;
  try { current.platformAuth = await api("platform-auth", { platform: card.dataset.authPlatform, action }); }
  catch (error) { failure = error.message; }
  finally {
    authActionPending = false;
    authPollFailures = 0;
    renderPlatformAuth(current.platformAuth);
    if (failure) show(message, failure, "error");
  }
}

function changedValues(target = form) {
  const values = {};
  for (const [name, value] of new FormData(target)) {
    const text = value.trim();
    const previous = name.endsWith("_COOKIES_FROM_BROWSER") ? current.values[name].trim().toLowerCase() : current.values[name];
    if (name.endsWith("_API_KEY") ? text : previous !== text) values[name] = text;
  }
  return values;
}

form.addEventListener("input", event => {
  if (event.target.name === "CODEX_VIDEO_PROVIDER") syncProvider();
  if (["STEPFUN_BASE_URL", "STEPFUN_VIDEO_MODEL", "STEPFUN_ASR_MODEL"].includes(event.target.name)) renderStepfunPresets();
  document.querySelector("#draft").hidden = !Object.keys(changedValues()).length;
});

for (const button of document.querySelectorAll("[data-preset-toggle]")) {
  button.addEventListener("click", () => {
    const panel = document.getElementById(button.dataset.presetToggle);
    const open = panel.hidden;
    closePresetPanels();
    if (open) {
      renderStepfunPresets();
      panel.hidden = false;
      button.setAttribute("aria-expanded", "true");
    }
  });
}

document.addEventListener("click", event => {
  if (!event.target.closest(".preset-field")) closePresetPanels();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closePresetPanels();
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const values = changedValues();
  if (!Object.keys(values).length) { show(settingsStatus, "没有需要保存的更改。"); return; }
  editor.disabled = true;
  show(settingsStatus, "正在保存…");
  try {
    fill(await api("config", { revision: current.revision, values }));
    checks.hidden = true;
    show(settingsStatus, restartMessage, "ok");
  } catch (error) { show(settingsStatus, error.message, "error"); }
  finally { editor.disabled = Boolean(current.readOnly); }
});

document.querySelector("#doctor").addEventListener("click", async () => {
  editor.disabled = true;
  checks.hidden = true;
  show(settingsStatus, "正在检查本地工具和凭据状态…");
  try {
    const report = await api("doctor", {});
    const state = { ok: "通过", warning: "提醒", error: "异常" };
    checks.replaceChildren(...report.checks.map(check => {
      const item = document.createElement("li");
      item.dataset.state = check.status;
      item.textContent = check.id + " · " + state[check.status] + "　" + check.message + (check.hint ? " " + check.hint : "");
      return item;
    }));
    checks.hidden = false;
    show(settingsStatus, (report.ok ? "本地检查完成。" : "有本地项需要处理。")
      + "此检查不会请求模型。" + (current.overrides.length ? "启动环境中的设置会覆盖文件中的同名设置。" : ""), report.ok ? "ok" : "error");
  } catch (error) { show(settingsStatus, error.message, "error"); }
  finally { editor.disabled = false; }
});

document.querySelector("#reload").addEventListener("click", async () => {
  const button = document.querySelector("#reload");
  const status = document.querySelector("#reload-status");
  button.disabled = true;
  show(status, "正在发送重载请求…");
  try {
    await api("reload", {});
    show(status, "重载请求已发送。运行中的 Catalyst 会自动应用新配置，宿主连接无需重启。", "ok");
  } catch (error) {
    show(status, error.message, "error");
  } finally {
    button.disabled = false;
  }
});

async function hostAction(host, repair = false) {
  const name = host === "codex" ? "Codex" : "Claude Code";
  for (const button of [...hostButtons, ...hostRepairButtons]) button.disabled = true;
  show(hostStatus, repair ? `正在修复 ${name} 超时…` : `正在接入 ${name}…`);
  try {
    const result = await api("hosts", { host, repair });
    if (result.status === "already-registered") show(hostStatus, `${name} 已指向这份配置，超时设置正常。`, "ok");
    else if (result.status === "needs-repair") show(hostStatus, `${name} 已接入，但需要修复宿主超时。`, "error");
    else show(hostStatus, `${name} 配置已更新。请在宿主中重新连接 Catalyst。`, "ok");
    await refreshHostStatuses();
  } catch (error) { show(hostStatus, error.message, "error"); }
  finally { for (const button of [...hostButtons, ...hostRepairButtons]) button.disabled = false; }
}

for (const button of hostButtons) button.addEventListener("click", () => hostAction(button.dataset.host));
for (const button of hostRepairButtons) button.addEventListener("click", () => hostAction(button.dataset.hostRepair, true));
for (const card of authCards) {
  for (const button of card.querySelectorAll("[data-auth-action]")) {
    button.addEventListener("click", () => platformAction(card, button.dataset.authAction));
  }
  const settings = authForm(card);
  settings.addEventListener("submit", async event => {
    event.preventDefault();
    const message = card.querySelector("[data-auth-config-message]");
    const values = changedValues(settings);
    if (!Object.keys(values).length) { show(message, "没有需要保存的更改。"); return; }
    authPending.add(card);
    renderPlatformAuth(current.platformAuth);
    show(message, "正在保存…");
    try {
      const data = await api("config", { revision: current.revision, values });
      syncAuthFields(data, card);
      current = data;
      show(message, restartMessage, "ok");
    } catch (error) { show(message, error.message, "error"); }
    finally { authPending.delete(card); renderPlatformAuth(current.platformAuth); }
  });
}

copy.addEventListener("click", async () => {
  const status = document.querySelector("#copy-status");
  try {
    await navigator.clipboard.writeText(snippet.textContent);
    show(status, "已复制。", "ok");
  } catch {
    show(status, "请选中上面的 JSON 手动复制。");
    const range = document.createRange();
    range.selectNodeContents(snippet);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    snippet.focus();
  }
});

if (dfsc) {
  document.querySelector("#setup-title").textContent = "Catalyst 设置";
  document.querySelector("#setup-summary").textContent = "DFSC 插件配置";
  document.querySelector(".workspace").dataset.mode = "dfsc";
  document.querySelector("#settings-heading").textContent = "独立模型连接";
  document.querySelector("#model-source-description").textContent = "独立连接仅用于显式选择独立 Provider 的能力。";
  document.querySelector("#runtime-notice").hidden = false;
  document.querySelector(".side").hidden = true;
  document.querySelector("#reload").hidden = true;
  for (const field of document.querySelectorAll("[data-dfsc-only]")) {
    field.hidden = false;
    field.querySelector("input").disabled = false;
  }
  for (const card of authCards) {
    const select = authFields(card)[1];
    select.disabled = true;
    select.closest("label").hidden = true;
    authForm(card).querySelector("p").textContent = "也可以指定已有 Cookie 文件。不要将 Cookie 正文粘贴到这里。";
  }
  window.addEventListener("hashchange", () => {
    if (!location.hash) return;
    void connectDfsc().then(() => {
      if (!current) location.reload();
    }).catch(error => show(settingsStatus, error.message, "error"));
  });
  window.addEventListener("focus", async () => {
    if (!current || loading || editor.disabled || authActionPending || authPending.size
      || Object.values(current.platformAuth ?? {}).some(authActive)
      || Object.keys(changedValues()).length || authCards.some(card => Object.keys(changedValues(authForm(card))).length)) return;
    loading = true;
    const previous = current;
    try {
      const data = await api("config");
      if (current === previous && data.revision !== previous.revision && !editor.disabled && !authActionPending && !authPending.size
        && !Object.keys(changedValues()).length && !authCards.some(card => Object.keys(changedValues(authForm(card))).length)) fill(data);
    } catch (error) { show(settingsStatus, error.message, "error"); }
    finally { loading = false; }
  });
}
drawTerrain();
if (location.protocol === "file:") {
  show(settingsStatus, "在 Catalyst 目录运行 npm run setup，然后打开终端显示的本地地址。", "error");
} else {
  connectDfsc().then(() => api("config")).then(data => {
    fill(data);
    const endpoint = document.querySelector("#endpoint");
    endpoint.textContent = location.host;
    endpoint.hidden = false;
    editor.disabled = Boolean(current.readOnly);
    for (const button of [...hostButtons, copy]) button.disabled = false;
    show(settingsStatus, dfsc && data.readOnly
      ? data.routing ? "模型来源已失效，请先重新保存来源。" : "当前宿主不支持在此保存。请使用支持 Catalyst 设置的 DFSC 版本。"
      : data.overrides.length ? "启动环境中的设置会覆盖文件中的同名设置。" : "");
  }).catch(error => show(settingsStatus, error.message, "error"));
}
