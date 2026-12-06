/**
 * Página do formulário de lançamentos (HTML + JS puros, celular primeiro).
 * O código do link vem da própria URL (?c=…) e é reenviado nas chamadas;
 * a página nunca recebe a chave do dono nem dados fora dos lançamentos do link.
 */

const STYLE = `
:root{--p:#1e3a8a;--pd:#0f1f4d;--bg:#f2f5fb;--ink:#0f172a;--mut:#64748b;--ok:#059669;--warn:#d97706;--bad:#dc2626;--line:#e2e8f0}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
header{background:linear-gradient(135deg,var(--pd),var(--p));color:#fff;padding:18px 16px 54px}
header h1{margin:0;font-size:20px}header p{margin:4px 0 0;opacity:.75;font-size:13px}
main{max-width:560px;margin:-40px auto 40px;padding:0 12px}
.tabs{display:flex;gap:4px;background:#fff;border-radius:16px;padding:4px;box-shadow:0 8px 30px -20px #0f172a}
.tabs button{flex:1;border:0;background:none;padding:10px;border-radius:12px;font-weight:600;color:var(--mut);font-size:14px}
.tabs button[aria-selected=true]{background:var(--p);color:#fff}
.card{background:#fff;border-radius:20px;padding:16px;margin-top:12px;box-shadow:0 8px 30px -24px #0f172a}
label{display:block;font-size:12px;font-weight:600;color:#334155;margin:12px 0 4px}
input,select,textarea{width:100%;font:inherit;padding:11px 12px;border:1px solid var(--line);border-radius:12px;background:#fff;color:var(--ink)}
input:focus,select:focus,textarea:focus{outline:2px solid #93c5fd;border-color:#93c5fd}
textarea{min-height:64px;resize:vertical}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.seg{display:flex;flex-wrap:wrap;gap:6px}.seg button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 12px;font:inherit;font-size:13px;font-weight:600;color:#334155}
.seg button[aria-pressed=true]{background:var(--p);border-color:var(--p);color:#fff}
.btn{display:block;width:100%;border:0;border-radius:14px;padding:14px;font:inherit;font-weight:700;background:var(--p);color:#fff;margin-top:16px}
.btn[disabled]{opacity:.5}.btn.sec{background:#e8eefc;color:var(--p)}
.hint{font-size:12px;color:var(--mut);margin-top:4px}.err{color:var(--bad);font-size:13px;font-weight:600;margin-top:8px}
.ok{text-align:center;padding:8px 0}.ok b{display:block;font-size:22px;color:var(--ok)}
.photo{display:flex;gap:8px;align-items:center}.photo img{width:56px;height:56px;object-fit:cover;border-radius:10px}
.list{list-style:none;margin:0;padding:0}.list li{display:flex;justify-content:space-between;gap:10px;padding:12px 0;border-top:1px solid var(--line)}
.list li:first-child{border-top:0}.who{font-weight:700}.meta{font-size:12px;color:var(--mut)}.amt{font-weight:800;text-align:right;white-space:nowrap}
.pill{display:inline-block;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;margin-top:4px}
.s-pending{background:#fef3c7;color:#92400e}.s-late{background:#fee2e2;color:#991b1b}.s-partial{background:#dbeafe;color:#1e40af}
.s-paid{background:#d1fae5;color:#065f46}.s-cancelled{background:#f1f5f9;color:#475569;text-decoration:line-through}
.filters{display:flex;gap:6px;margin-bottom:6px}.empty{color:var(--mut);text-align:center;padding:16px 0}
.hidden{display:none}
`;

const SCRIPT = `
const code = new URLSearchParams(location.search).get("c") || "";
const api = (p, init) => fetch(p + (p.includes("?") ? "&" : "?") + "c=" + encodeURIComponent(code), init);
const $ = (s) => document.querySelector(s);
const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pad = (n) => String(n).padStart(2, "0");
const todayISO = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const dmy = (iso) => iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "";
const KIND = { supplier: "Fornecedor", employee: "Funcionário", freelancer: "Freelancer" };
const METHOD = { pix: "Pix", boleto: "Boleto", dinheiro: "Dinheiro", transferencia: "Transferência" };
let payees = [], kind = "supplier", method = "pix", photo = null, filter = "open", autoKey = "";

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function setSeg(sel, value) { document.querySelectorAll(sel + " button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === value))); }

function renderPayees() {
  const list = payees.filter((p) => p.kind === kind);
  const sel = $("#payee");
  sel.innerHTML = (kind === "supplier" ? '<option value="">— Fornecedor novo (digitar) —</option>' : '<option value="">Escolha…</option>')
    + list.map((p) => '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>").join("");
  $("#newNameWrap").classList.toggle("hidden", kind !== "supplier");
  $("#noStaff").classList.toggle("hidden", kind === "supplier" || list.length > 0);
  onPayee();
}

function onPayee() {
  const p = payees.find((x) => x.id === $("#payee").value);
  $("#newNameWrap").classList.toggle("hidden", kind !== "supplier" || Boolean(p));
  if (p && p.preferredMethod) { method = p.preferredMethod; setSeg("#method", method); }
  // Troca a chave preenchida automaticamente; nunca a que a pessoa digitou.
  const field = $("#pixKey");
  if (!field.value || field.value === autoKey) { autoKey = (p && p.pixKey) || ""; field.value = autoKey; }
  onMethod();
}

function onMethod() {
  // Chave Pix de funcionário/freelancer vem do cadastro do dono, não do link.
  $("#pixWrap").classList.toggle("hidden", method !== "pix" || kind !== "supplier");
  $("#staffPix").classList.toggle("hidden", method !== "pix" || kind === "supplier");
  $("#boletoWrap").classList.toggle("hidden", method !== "boleto");
}

async function compress(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const q of [0.72, 0.6, 0.45, 0.35]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length < 540000) return url;
  }
  throw new Error("Foto muito grande. Tente de novo mais longe da nota.");
}

async function loadPayees() {
  try { const r = await api("/api/payees"); payees = r.ok ? (await r.json()).payees : []; } catch { payees = []; }
  renderPayees();
}

async function loadEntries() {
  const box = $("#entries");
  box.innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const r = await api("/api/entries");
    if (!r.ok) throw new Error();
    const { entries } = await r.json();
    const today = todayISO();
    const shown = entries.filter((e) => filter === "all" || (filter === "open" ? (e.status === "pending" || e.status === "partial") : e.status === "paid"));
    $("#countOpen").textContent = entries.filter((e) => e.status === "pending" || e.status === "partial").length;
    if (!shown.length) { box.innerHTML = '<p class="empty">' + (filter === "open" ? "Nada pendente. ✓" : "Nada por aqui ainda.") + "</p>"; return; }
    box.innerHTML = '<ul class="list">' + shown.map((e) => {
      const late = (e.status === "pending" || e.status === "partial") && e.dueDate < today;
      const pill = e.status === "paid" ? '<span class="pill s-paid">Pago' + (e.paidAt ? " em " + esc(dmy(e.paidAt.slice(0, 10))) : "") + "</span>"
        : e.status === "partial" ? '<span class="pill s-partial">Pago em parte · ' + brl(e.paidAmount) + "</span>"
        : e.status === "cancelled" ? '<span class="pill s-cancelled">Cancelado</span>'
        : late ? '<span class="pill s-late">Atrasado</span>' : '<span class="pill s-pending">Pendente</span>';
      return "<li><div><div class=\\"who\\">" + esc(e.payeeName) + '</div><div class="meta">' + KIND[e.kind] + " · " + METHOD[e.method]
        + " · vence " + dmy(e.dueDate) + (e.description ? " · " + esc(e.description) : "") + (e.submittedBy ? " · por " + esc(e.submittedBy) : "")
        + "</div>" + pill + '</div><div class="amt">' + brl(e.amount) + "</div></li>";
    }).join("") + "</ul>";
  } catch { box.innerHTML = '<p class="empty">Sem conexão. Tente de novo.</p>'; }
}

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $("#tab-new").classList.toggle("hidden", name !== "new");
  $("#tab-list").classList.toggle("hidden", name !== "list");
  if (name === "list") loadEntries();
}

async function submit(ev) {
  ev.preventDefault();
  const err = $("#err"); err.textContent = "";
  const p = payees.find((x) => x.id === $("#payee").value);
  const body = {
    submittedBy: $("#by").value.trim(), kind, payeeId: p ? p.id : null,
    payeeName: p ? p.name : $("#newName").value.trim(), amount: $("#amount").value, dueDate: $("#due").value,
    method, pixKey: $("#pixKey").value, boletoCode: $("#boleto").value, description: $("#desc").value, photo,
  };
  if (kind !== "supplier" && !p) { err.textContent = "Escolha a pessoa na lista."; return; }
  if (!body.payeeName) { err.textContent = "Diga para quem é o pagamento."; return; }
  localStorage.setItem("clezio.by", body.submittedBy);
  const btn = $("#send"); btn.disabled = true; btn.textContent = "Enviando…";
  try {
    const r = await api("/api/inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = { amount: "Confira o valor.", dueDate: "Confira o vencimento.", payeeId: "Essa pessoa não está na lista.", payeeName: "Diga para quem é o pagamento.", photo: "A foto ficou grande demais." };
      throw new Error(msg[data.field] || "Não deu para enviar. Tente de novo.");
    }
    $("#okText").textContent = data.entry.payeeName + " · " + brl(data.entry.amount) + " · vence " + dmy(data.entry.dueDate);
    $("#form").classList.add("hidden"); $("#done").classList.remove("hidden");
  } catch (e) { err.textContent = e.message || "Sem conexão. Tente de novo."; }
  finally { btn.disabled = false; btn.textContent = "Enviar"; }
}

function resetForm() {
  ["#amount", "#desc", "#pixKey", "#boleto", "#newName"].forEach((s) => ($(s).value = ""));
  $("#due").value = todayISO(); photo = null; autoKey = ""; $("#preview").innerHTML = ""; $("#photo").value = "";
  $("#done").classList.add("hidden"); $("#form").classList.remove("hidden");
  renderPayees();
}

document.addEventListener("DOMContentLoaded", () => {
  $("#by").value = localStorage.getItem("clezio.by") || "";
  $("#due").value = todayISO();
  document.querySelectorAll("#kind button").forEach((b) => b.addEventListener("click", () => { kind = b.dataset.v; setSeg("#kind", kind); renderPayees(); }));
  document.querySelectorAll("#method button").forEach((b) => b.addEventListener("click", () => { method = b.dataset.v; setSeg("#method", method); onMethod(); }));
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  document.querySelectorAll("#filters button").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.v; setSeg("#filters", filter); loadEntries(); }));
  $("#payee").addEventListener("change", onPayee);
  $("#photo").addEventListener("change", async (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    try { photo = await compress(file); $("#preview").innerHTML = '<img alt="Foto da nota" src="' + photo + '"><span class="hint">Foto anexada</span>'; }
    catch (e) { photo = null; $("#err").textContent = e.message; }
  });
  $("#form").addEventListener("submit", submit);
  $("#again").addEventListener("click", resetForm);
  setSeg("#kind", kind); setSeg("#method", method); setSeg("#filters", filter); onMethod();
  loadPayees(); loadEntries();
});
`;

export function formPage() {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>Lançar conta · Clézio</title>
<style>${STYLE}</style></head>
<body>
<header><h1>Lançar conta</h1><p>Contas de fornecedores e da equipe para o Clézio pagar.</p></header>
<main>
  <div class="tabs" role="tablist">
    <button type="button" role="tab" data-tab="new" aria-selected="true">Lançar</button>
    <button type="button" role="tab" data-tab="list" aria-selected="false">Lançamentos (<span id="countOpen">0</span> pendentes)</button>
  </div>

  <section id="tab-new">
    <form id="form" class="card" autocomplete="off">
      <label for="by">Seu nome</label>
      <input id="by" maxlength="60" placeholder="Quem está lançando">

      <label>Para quem é o pagamento</label>
      <div class="seg" id="kind">
        <button type="button" data-v="supplier">Fornecedor</button>
        <button type="button" data-v="employee">Funcionário</button>
        <button type="button" data-v="freelancer">Freelancer</button>
      </div>
      <select id="payee" aria-label="Quem recebe" style="margin-top:8px"></select>
      <p id="noStaff" class="hint hidden">Ninguém cadastrado ainda. Peça para cadastrarem no Clézio.</p>
      <div id="newNameWrap"><label for="newName">Nome do fornecedor</label><input id="newName" maxlength="80" placeholder="Ex.: Distribuidora Boa Safra"></div>

      <div class="row">
        <div><label for="amount">Valor (R$)</label><input id="amount" inputmode="decimal" placeholder="0,00" required></div>
        <div><label for="due">Vencimento</label><input id="due" type="date" required></div>
      </div>

      <label>Forma de pagamento</label>
      <div class="seg" id="method">
        <button type="button" data-v="pix">Pix</button>
        <button type="button" data-v="boleto">Boleto</button>
        <button type="button" data-v="dinheiro">Dinheiro</button>
        <button type="button" data-v="transferencia">Transferência</button>
      </div>
      <div id="pixWrap"><label for="pixKey">Chave Pix do fornecedor</label><input id="pixKey" maxlength="120" placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"></div>
      <p id="staffPix" class="hint hidden">A chave Pix de funcionários e freelancers fica no cadastro do Clézio.</p>
      <div id="boletoWrap" class="hidden"><label for="boleto">Linha digitável do boleto</label><input id="boleto" inputmode="numeric" maxlength="120"></div>

      <label for="desc">Descrição</label>
      <textarea id="desc" maxlength="200" placeholder="O que foi entregue ou feito"></textarea>

      <label for="photo">Foto da nota (opcional)</label>
      <div class="photo"><input id="photo" type="file" accept="image/*" capture="environment"><span id="preview"></span></div>

      <p id="err" class="err" role="alert"></p>
      <button id="send" class="btn" type="submit">Enviar</button>
    </form>

    <div id="done" class="card ok hidden">
      <b>Enviado ✓</b><p id="okText"></p>
      <button id="again" class="btn" type="button">Lançar outro</button>
    </div>
  </section>

  <section id="tab-list" class="card hidden">
    <div class="seg filters" id="filters">
      <button type="button" data-v="open">Pendentes</button>
      <button type="button" data-v="paid">Pagos</button>
      <button type="button" data-v="all">Todos</button>
    </div>
    <div id="entries"></div>
    <p class="hint">Atualiza quando o pagamento é registrado no Clézio.</p>
  </section>
</main>
<script>${SCRIPT}</script>
</body></html>`;
}

export function errorPage() {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Link inválido · Clézio</title><style>${STYLE}</style></head>
<body><header><h1>Link inválido</h1><p>Este link de lançamentos não vale mais.</p></header>
<main><div class="card">Peça um link novo para quem usa o Clézio.</div></main></body></html>`;
}
