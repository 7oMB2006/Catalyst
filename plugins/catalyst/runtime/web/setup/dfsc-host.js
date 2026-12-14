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
      <span>账户模型</span>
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
  const request = panel.querySelector("#dfsc-agent-request");
  const title = panel.querySelector("#dfsc-agent-title");
  const returnButton = panel.querySelector("#dfsc-agent-return");
  const reviewButton = panel.querySelector("#dfsc-agent-review");
  const progress = panel.querySelector("#dfsc-agent-progress");
  const result = panel.querySelector("#dfsc-agent-result");
  let job;

  const clearPrivate = () => {
    models.textContent = "尚未读取";
    progress.textContent = result.textContent = "";
    title.value = "";
    request.hidden = true;
    returnButton.disabled = reviewButton.disabled = true;
  };

  void connectFrontendHost().then(async host => {
    let current = true;
    const update = event => {
      if (event.status === "invalidated") {
        current = false;
        clearPrivate();
        state.textContent = "授权已失效，请重新打开页面。";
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
    try {
      const catalog = await host.begin("account.models").result;
      if (!current) return;
      models.textContent = catalog.accountModels.join(", ") || "账户未返回模型";
      reviewButton.disabled = false;
    } catch (error) {
      if (current) models.textContent = error.code ?? "UNAVAILABLE";
    }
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
  });
}
