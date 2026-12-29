import { connectFrontendHost } from "./dfsc-frontend.mjs";

if (document.querySelector('meta[name="catalyst-mode"]')?.content === "dfsc") {
  const panel = document.createElement("section");
  panel.className = "dfsc-host-panel";
  panel.setAttribute("aria-label", "DFSC 账户与 Agent");
  panel.innerHTML = `
    <div class="dfsc-host-heading">
      <strong>DFSC 账户与 Agent</strong>
      <span id="dfsc-host-state">正在连接…</span>
    </div>
    <div id="dfsc-agent-request" class="dfsc-agent-request" hidden>
      <label class="field">Agent 请求标题<input id="dfsc-agent-title" type="text"></label>
      <button type="button" id="dfsc-agent-return" disabled>返回结果给 Agent</button>
    </div>
    <div class="dfsc-model-row">
      <button id="read-models" type="button">读取账户模型</button>
      <output id="dfsc-account-models">尚未读取</output>
    </div>
    <div class="dfsc-agent-actions">
      <button type="button" id="dfsc-agent-review" disabled>让 Agent 检查 Catalyst 配置</button>
      <output id="dfsc-agent-progress" aria-live="polite"></output>
      <output id="dfsc-agent-result" aria-live="polite"></output>
    </div>`;
  document.querySelector(".banner").insertAdjacentElement("afterend", panel);

  const state = panel.querySelector("#dfsc-host-state");
  const models = panel.querySelector("#dfsc-account-models");
  const modeModels = document.querySelector("#mode-broker-models");
  const request = panel.querySelector("#dfsc-agent-request");
  const title = panel.querySelector("#dfsc-agent-title");
  const returnButton = panel.querySelector("#dfsc-agent-return");
  const reviewButton = panel.querySelector("#dfsc-agent-review");
  const progress = panel.querySelector("#dfsc-agent-progress");
  const result = panel.querySelector("#dfsc-agent-result");
  let job;

  const clearPrivate = () => {
    models.textContent = "尚未读取";
    if (modeModels) modeModels.textContent = "正在读取…";
    progress.textContent = result.textContent = "";
    title.value = "";
    request.hidden = true;
    returnButton.disabled = reviewButton.disabled = true;
  };

  void connectFrontendHost().then(async host => {
    let current = true;
    const apply = document.querySelector("#apply-binding");
    const reload = document.querySelector("#reload-binding");
    const badge = document.querySelector("#binding-state");
    const feedback = document.querySelector("#binding-result");
    const fields = document.querySelector("#binding-models");
    let binding, dirty = false, saving = false;
    const render = value => {
      binding = value;
      dirty = false;
      const direct = value.capabilities.every(item => item.source === "independent");
      const hosted = value.capabilities.every(item => item.source === "host");
      const mode = direct ? "原生配置" : hosted ? "DFSC Broker" : value.mode === "paused" ? "已暂停" : "未配置";
      badge.textContent = `${mode} · ${value.status === "connected" ? "已连接" : value.status === "restart-required" ? "待重启" : "未连接"}`;
      window.dispatchEvent(new CustomEvent("catalyst-binding", { detail: direct ? "native" : "broker" }));
      fields.replaceChildren();
      for (const row of value.capabilities) {
        const label = document.createElement("label");
        label.className = "field";
        label.textContent = ({ "model.text": "文本", "model.image": "图片", "model.video": "视频", "model.asr": "语音识别" })[row.id];
        const select = document.createElement("select");
        select.dataset.capability = row.id;
        for (const model of row.candidates) select.add(new Option(model, model));
        if (row.model) select.value = row.model;
        else if (row.id === "model.asr" && value.mode === null
          && value.account?.channel === "plan" && value.account.region === "cn"
          && value.capabilities.every(item => item.source === "off" && !item.model)
          && row.candidates.includes("stepaudio-3-asr")) select.value = "stepaudio-3-asr";
        else if (row.candidates.includes("step-3.7-flash")) select.value = "step-3.7-flash";
        select.addEventListener("change", () => { dirty = true; });
        label.append(select);
        fields.append(label);
      }
      feedback.textContent = value.account ? `Step ${value.account.channel} · ${value.account.region}` : "未连接 DFSC 账户";
      apply.disabled = false;
    };
    const readBinding = async () => {
      if (!current || saving) return;
      if (!host.bindings) { badge.textContent = "请在宿主配置"; return; }
      try {
        const value = await host.bindings.read();
        if (current && !dirty && !saving) render(value);
        else if (dirty) feedback.textContent = "来源已变更。重新读取将丢弃当前来源草稿。";
      } catch (error) { feedback.textContent = error.code; }
    };
    for (const card of document.querySelectorAll("[data-mode-view]"))
      card.addEventListener("click", () => { dirty = true; });
    reload.addEventListener("click", () => { dirty = false; void readBinding(); });
    apply.addEventListener("click", async () => {
      if (!current || !binding || saving) return;
      const native = document.querySelector('[data-mode-view="native"]').getAttribute("aria-pressed") === "true";
      if (native && !binding.independentConfigured) { feedback.textContent = "请先保存原生配置。"; return; }
      const selected = [...fields.querySelectorAll("select")];
      if (!native && (!binding.account || selected.some(item => !item.value))) { feedback.textContent = "请先连接账户并选择全部模型。"; return; }
      const proposal = { revision: binding.revision,
        mode: native || binding.independentConfigured ? "routed" : "account",
        models: native ? {} : Object.fromEntries(selected.map(item => [item.dataset.capability, item.value])) };
      if (proposal.mode === "routed") proposal.independentCapabilities = native ? binding.capabilities.map(item => item.id) : [];
      saving = apply.disabled = true;
      try {
        const saved = await host.bindings.request(proposal);
        if (!current) return;
        render(saved);
        feedback.textContent = "已保存。重启当前 DFSC 会话后生效。";
        window.dispatchEvent(new Event("catalyst-settings-changed"));
      } catch (error) {
        feedback.textContent = error.code === "CONFLICT" ? "配置已更改，请重新读取。" :
          error.code === "INCOMPLETE" ? "部分保存失败，请在插件中心核对来源。" : error.code;
      } finally { saving = false; apply.disabled = !current; }
    });
    const update = event => {
      if (event.status === "invalidated") {
        current = false;
        apply.disabled = true;
        fields.replaceChildren();
        clearPrivate();
        state.textContent = "授权已失效，请重新打开页面。";
      }
      if (current && event.status === "bindings-changed" && !saving) {
        window.dispatchEvent(new Event("catalyst-settings-changed"));
        void readBinding();
      }
      if (current && event.status === "request") {
        job = event.id;
        title.value = String(event.fields.title ?? "Catalyst 配置检查");
        request.hidden = false;
        returnButton.disabled = false;
      }
    };
    host.subscribe(update);
    const context = await host.context();
    if (context.instruction) update(context.instruction);
    state.textContent = "已连接";
    reviewButton.disabled = false;
    void readBinding();
    panel.querySelector("#read-models").addEventListener("click", async () => {
      if (!current) return;
      try {
      const catalog = await host.begin("account.models").result;
      if (!current) return;
      models.textContent = catalog.accountModels.join(", ") || "账户未返回模型";
      if (modeModels) modeModels.textContent = catalog.accountModels.join(", ") || "账户未返回模型";
      reviewButton.disabled = false;
    } catch (error) {
      if (current) {
        models.textContent = error.code ?? "UNAVAILABLE";
        if (modeModels) modeModels.textContent = error.code ?? "UNAVAILABLE";
      }
      }
    });
    returnButton.addEventListener("click", async () => {
      returnButton.disabled = true;
      try {
        await host.begin("agent.frontend", { job, status: "complete", text: title.value }).result;
        returnButton.textContent = "已返回 Agent";
      } catch (error) { returnButton.textContent = error.code ?? "UNAVAILABLE"; }
    });
    reviewButton.addEventListener("click", async () => {
      reviewButton.disabled = true;
      progress.textContent = "正在提交…";
      const operation = host.begin("agent.task", { title: "检查 Catalyst 配置", fields: { section: "provider" } });
      const events = [];
      const stop = host.subscribe(event => {
        if (event.id !== operation.id) return;
        events.push(event.status);
        progress.textContent = events.join(" → ");
      });
      try { result.textContent = JSON.stringify(await operation.result); }
      catch (error) { result.textContent = error.code ?? "UNAVAILABLE"; }
      finally { stop(); reviewButton.disabled = false; }
    });
  }).catch(error => {
    state.textContent = error.code ?? "UNAVAILABLE";
    models.textContent = "当前页面未绑定 DFSC 前端宿主。";
    if (modeModels) modeModels.textContent = "当前页面未绑定 DFSC 前端宿主。";
  });
}
