// planoui.js — aba Plano mínima (meta, minutos por matéria, data da prova, datas de estudo da teoria) e ajustes. Etapa 4.4.
// O restante do Plano (cobertura, déficit, sugestões) é da 4.5.
import * as DB from "./db.js";
import { today } from "./srs.js";
import * as SS from "./sessao.js";
import { cartaoMateria, avisoMeta, feitasHTML, montarPlano, editorDia } from "./inicio.js";

export const diaDeISO = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; };
export const isoDeDia = d => new Date(d * 86400000).toISOString().slice(0, 10);
const num = (v, min, max, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
export const PRECISAO = { hoje: "Hoje", ontem: "Ontem", exata: "Escolher data", "": "Data desconhecida" };
/** Data desconhecida (ou "Escolher data" sem data) = null: nenhuma recência é atribuída automaticamente. */
export const teoriaDe = (precisao, iso, hoje = today()) => precisao === "hoje" ? hoje : precisao === "ontem" ? hoje - 1 : precisao === "exata" ? diaDeISO(iso) : null;

export async function viewPlano(H) {
  const { $, esc, MATS, PREF } = H, hoje = today();
  const linhas = await DB.getAll("estudos"), E = new Map(linhas.map(r => [r.k, r]));
  const prova = PREF.get("pref:prova") || "", dias = prova ? diaDeISO(prova) - hoje : null;
  let h = `<div class="box" id="cro" hidden></div><div class="box"><h2>Meta e prova</h2>
    <label class="pl">Meta diária<span><input id="pMeta" type="number" inputmode="numeric" min="10" max="600" step="5" value="${num(PREF.get("pref:meta"), 10, 600, 60)}"> min</span></label>
    <label class="pl">Data da prova<span><input id="pProva" type="date" value="${esc(prova)}"></span></label>
    <p class="hint">${dias != null && dias >= 0 ? "A data da prova ajusta o ritmo do planejamento." : "Sem a data da prova, o planejamento usa o ritmo normal."} Tudo fica só neste aparelho.</p></div>
  <div class="box"><h2>Minutos por matéria</h2><p class="hint">Usados quando você começa uma sessão por tempo. Padrão: 15 min.</p>${[...MATS.values()].map(M => `<label class="pl">${esc(M.nome)}<span><input class="pMin" data-m="${esc(M.id)}" type="number" inputmode="numeric" min="5" max="180" step="5" value="${num(PREF.get("pref:min:" + M.id), 5, 180, 15)}"> min</span></label>`).join("")}</div>
  <div class="box"><h2>Quando estudei a teoria</h2><p class="hint">Marque o módulo que você estudou na apostila. Módulos estudados nos últimos 7 dias entram primeiro no planejamento. Com “Data desconhecida”, o módulo não é tratado como recente.</p>`;
  for (const M of MATS.values()) {
    if (!(M.modulos || []).length) continue;
    h += `<details><summary>${esc(M.nome)}</summary>${M.modulos.map(Mo => {
      const k = M.id + ":" + Mo.id, r = E.get(k) || {}, p = r.teoria == null ? "" : r.teoria === today() ? "hoje" : r.teoria === today() - 1 ? "ontem" : "exata";
      return `<div class="pt2" data-k="${esc(k)}"><b>Módulo ${esc(Mo.id)} · ${esc(Mo.nome)}</b><div class="pt2r"><select class="pSel" aria-label="Quando estudei o módulo ${esc(Mo.id)}">${Object.entries(PRECISAO).map(([v, n]) => `<option value="${v}" ${p === v ? "selected" : ""}>${n}</option>`).join("")}</select><input class="pData" type="date" value="${r.teoria != null && p === "exata" ? isoDeDia(r.teoria) : ""}" ${p === "exata" ? "" : "hidden"} aria-label="Data de estudo do módulo ${esc(Mo.id)}"></div></div>`;
    }).join("")}</details>`;
  }
  $("view").innerHTML = h + `</div>`;
  cronograma(H);
  $("pMeta").onchange = e => { const v = num(e.target.value, 10, 600, 60); e.target.value = v; H.setPref("pref:meta", v); cronograma(H); };
  $("pProva").onchange = e => { const v = diaDeISO(e.target.value) != null ? e.target.value : ""; H.setPref("pref:prova", v); cronograma(H); };
  $("view").querySelectorAll(".pMin").forEach(i => i.onchange = () => { const v = num(i.value, 5, 180, 15); i.value = v; H.setPref("pref:min:" + i.dataset.m, v); cronograma(H); });
  $("view").querySelectorAll(".pt2").forEach(box => {
    const k = box.dataset.k, sel = box.querySelector(".pSel"), dt = box.querySelector(".pData");
    const salvar = async () => {
      const p = sel.value; dt.hidden = p !== "exata"; const teoria = teoriaDe(p, dt.value);
      try { const ant = (await DB.get("estudos", k)) || {}; await DB.run(["estudos"], t => t.put("estudos", Object.assign({}, ant, { k, materia: k.slice(0, k.indexOf(":")), teoria, precisao: teoria == null ? null : "exata" }))); } catch (e) { alert("Não consegui salvar: " + (e.message || e)); }
    };
    sel.onchange = salvar; dt.onchange = salvar;
  });
}


/** Próximos 7 dias: hoje é o plano real (o mesmo do Início); os demais são uma projeção do mesmo planejador, numa cópia em memória. */
async function cronograma(H, abrir) {
  const { $, esc, MATS } = H, box = $("cro"); if (!box) return;
  const mats2 = [...MATS.values()].filter(M => (H.G2N.get(M.id) || 0) > 0); if (!mats2.length) return;
  const hoje = today();
  const vez = box._vez = (box._vez || 0) + 1; box.hidden = false; if (!box.querySelector(".dia")) box.innerHTML = `<h2>Próximos 7 dias</h2><p class="hint">Calculando…</p>`;
  let dias;
  try { dias = (await montarPlano(H, 7)).dias; }
  catch (e) { box.innerHTML = `<h2>Próximos 7 dias</h2><p class="hint">Não foi possível montar a visão agora. O restante do Plano continua funcionando.</p>`; return; }
  if (vez !== box._vez) return; // outra mudança já pediu um cálculo mais novo
  const situacao = (d, i) => i > 0 ? " <small>(estimativa)</small>" : d.restante < 5 ? " <small>(meta cumprida; continuar é opcional)</small>" : d.completo ? " <small>(plano concluído; continuar é opcional)</small>" : d.feitas.length ? ` <small>(${d.total} min já estudados)</small>` : "";
  box.innerHTML = `<h2>Próximos 7 dias</h2><p class="hint">Hoje é o mesmo plano do Início. Os outros dias são uma estimativa: supõem que cada dia previsto foi estudado e se refazem com o que você realmente estudar. Você escolhe o que fazer em cada dia.</p>` + dias.map((d, i) => `<details class="dia" data-d="${d.dia}" ${i === 0 || d.dia === abrir ? "open" : ""}><summary><b>${esc(SS.rotuloDia(d.dia, hoje))}</b> · ${d.itens.length ? `${d.minutos} min` : i === 0 && d.completo ? "concluído" : "livre"}${situacao(d, i)}<span class="dnm">${esc(d.itens.map(x => x.nome).join(" · "))}</span></summary>
    ${i === 0 && d.feitas.length ? `<p class="hl">Já estudado hoje</p>${feitasHTML(d.feitas, esc)}${d.itens.length ? `<p class="hl">${d.voluntario ? "Se quiser continuar" : "Ainda no plano"}</p>` : ""}` : ""}${d.itens.length ? d.itens.map(x => cartaoMateria(x, H, { semBotoes: true, futuro: i > 0 })).join("") : i === 0 && d.completo ? "" : `<p class="hint">Nada pede revisão neste dia. Estude o que preferir.</p>`}
    ${d.personalizado ? `<p class="hint">Dia personalizado por você.</p>` : ""}${avisoMeta(d, esc)}<div class="hrow"><button class="sec" data-pers="${d.dia}">Personalizar o dia</button>${d.personalizado ? `<button class="sec" data-auto="${d.dia}">Voltar ao automático</button>` : ""}</div><div class="dped" id="dp${d.dia}" hidden></div></details>`).join("");
  box.querySelectorAll("[data-alem]").forEach(b => b.onclick = () => { H.setPref(SS.chaveAlem(+b.dataset.alem), b.dataset.v === "1" ? true : null); cronograma(H, +b.dataset.alem); });
  box.querySelectorAll("[data-auto]").forEach(b => b.onclick = () => { H.setPref(SS.chaveDia(+b.dataset.auto), null); cronograma(H, +b.dataset.auto); });
  box.querySelectorAll("[data-pers]").forEach(b => b.onclick = () => { const dia = +b.dataset.pers; editorDia(H, $("dp" + dia), dias.find(x => x.dia === dia), mats2, () => cronograma(H, dia)); });
}

const OPC_TEMA = [["auto", "Automático"], ["claro", "Claro"], ["escuro", "Escuro"]];
export const ajustesHTML = H => {
  const P = H.PREF, tema = P.get("pref:tema") || "auto", fs = P.get("pref:fs") || 1, auto = P.get("pref:autoAv") || 0;
  return `<p><b>Tema</b></p><div class="hrow" id="ajTema">${OPC_TEMA.map(([v, n]) => `<button data-v="${v}" aria-pressed="${tema === v}" class="${tema === v ? "pri" : ""}">${n}</button>`).join("")}</div>
  <p><b>Tamanho da letra</b> · ${Math.round(fs * 100)}%</p><div class="hrow" id="ajFs"><button data-d="-1" aria-label="Diminuir a letra">A−</button><button data-d="1" aria-label="Aumentar a letra">A+</button></div>
  <p><b>Cronômetro</b></p><div class="hrow"><button id="ajCron" aria-pressed="${!!P.get("pref:cron")}" class="${P.get("pref:cron") ? "pri" : ""}">${P.get("pref:cron") ? "Visível" : "Oculto"}</button></div>
  <p><b>Avanço automático após acerto</b></p><div class="hrow" id="ajAuto">${[[0, "Desligado"], [5, "5 s"], [8, "8 s"], [12, "12 s"]].map(([v, n]) => `<button data-v="${v}" aria-pressed="${auto === v}" class="${auto === v ? "pri" : ""}">${n}</button>`).join("")}</div>
  <p class="hint">O avanço automático nunca vale depois de um erro, de uma dúvida ou de um chute, e qualquer toque o cancela.</p>`;
};
export function bindAjustes(H, root, refazer) {
  const q = s => root.querySelector(s);
  q("#ajTema").querySelectorAll("button").forEach(b => b.onclick = () => { H.setPref("pref:tema", b.dataset.v); refazer(); });
  q("#ajFs").querySelectorAll("button").forEach(b => b.onclick = () => { const L = H.FS, i = Math.max(0, L.indexOf(H.PREF.get("pref:fs") || 1)); H.setPref("pref:fs", L[Math.min(L.length - 1, Math.max(0, i + +b.dataset.d))]); refazer(); });
  q("#ajCron").onclick = () => { H.setPref("pref:cron", !H.PREF.get("pref:cron")); refazer(); };
  q("#ajAuto").querySelectorAll("button").forEach(b => b.onclick = () => { H.setPref("pref:autoAv", +b.dataset.v); refazer(); });
}
