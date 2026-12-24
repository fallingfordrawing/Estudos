// modulosui.js — aba Módulos (1.2.4): o que já foi estudado na teoria, o que espera e o que pede revisão; registro da teoria em um toque.
// Sem cobranças: "aguardando a teoria" é só uma informação, nunca atraso.
import * as SS from "./sessao.js";
import * as MO from "./modulos.js";
import { today } from "./srs.js";
import { chips, incMeter, incHTML, ha } from "./inicio.js";

const { isoDeDia: iso, diaDeISO: deISO, plural: pl, materiaDe, minutosDe } = SS, { moduloDaChave } = MO;
const UI = { filtro: null, abertos: new Set(), multi: false, sel: new Set() }; // só em memória: a tela volta como estava
const FILTROS = [["aguarda", "Aguardando"], ["estudado", "Estudados"], ["revisar", "Para revisar"]];
const nomeDe = (H, k) => { const Mt = H.MATS.get(materiaDe(k)), x = Mt && Mt._mods.get(moduloDaChave(k)); return x ? x.nome : ""; };
const matDe = (H, k) => (H.MATS.get(materiaDe(k)) || {}).nome || "";

/** Todos os módulos do app (sistema novo), na ordem da apostila: [{id, nome, ks}] */
const porMateria = H => [...H.MATS.values()].map(M => ({ id: M.id, nome: M.nome, ks: (M.modulos || []).map(x => M.id + ":" + x.id).filter(k => H.MODN.has(k)) })).filter(m => m.ks.length);
/** Próximos da teoria: a primeira semana do cronograma com algo por estudar ou, sem cronograma, o próximo módulo de cada matéria. */
export function proximosTeoria(H) {
  const s = MO.pendentes(H.PREF.get(MO.CRONO), H.liberado).map(x => ({ semana: x.semana, ks: x.ks.filter(k => H.MODN.has(k)) })).find(x => x.ks.length);
  if (s) return { semana: s.semana, ks: s.ks };
  return { semana: null, ks: porMateria(H).map(m => { const i = m.ks.map(H.liberado).lastIndexOf(true); return m.ks.slice(i + 1).find(k => !H.liberado(k)) || m.ks.find(k => !H.liberado(k)); }).filter(Boolean) };
}
const botoes = k => `<div class="hrow"><button type="button" class="sec" data-hoje="${k}">Estudei hoje</button><button type="button" class="sec" data-abrir="${k}" aria-expanded="false">Outra data</button></div><div class="tdata" data-painel="${k}" hidden></div>`;
const painelHTML = (k, r, lib) => { const t = r && r.teoria != null && r.teoria <= today() ? r.teoria : null;
  return `<label class="pl">Data em que estudei<span><input type="date" class="tdt" max="${iso(today())}" value="${t != null ? iso(t) : ""}"></span></label>
    <div class="hrow"><button type="button" class="pri" data-salvar="${k}">Salvar data</button></div>
    <div class="hrow"><button type="button" class="sec" data-ontem="${k}">Ontem</button><button type="button" class="sec" data-sem="${k}">Já estudei, sem lembrar a data</button>${lib ? `<button type="button" class="sec" data-tirar="${k}">Ainda não estudei</button>` : ""}</div>
    ${lib ? `<p class="hint">“Ainda não estudei” retira o módulo do planejamento. O que você já praticou fica guardado e volta quando registrar a teoria.</p>` : ""}<p class="hmsg er" role="alert" hidden></p>`; };

/** Liga os botões de registro dentro de `raiz`. pronto(ks) é chamado depois de gravar. */
function ligar(H, raiz, pronto) {
  const gravar = async (ks, v, el) => {
    try { const antes = v.situacao !== "aguarda" && !ks.some(H.liberado) ? await MO.linhas(ks) : null; // toque por engano: Desfazer devolve o registro como estava
      await H.teoria(ks, v); await pronto(ks, v, antes); }
    catch (e) { const m = el && el.closest("[data-painel]") && el.closest("[data-painel]").querySelector(".hmsg"); if (m) { m.textContent = e.message || String(e); m.hidden = false; } else alert("Não consegui salvar: " + (e.message || e)); }
  };
  const em = (s, f) => raiz.querySelectorAll(s).forEach(f);
  em("[data-hoje]", b => b.onclick = () => gravar([b.dataset.hoje], { teoria: today() }, b));
  em("[data-abrir]", b => b.onclick = () => {
    const k = b.dataset.abrir, p = b.closest(".tmod").querySelector("[data-painel]"); p.hidden = !p.hidden; b.setAttribute("aria-expanded", String(!p.hidden)); if (p.hidden) return;
    p.innerHTML = painelHTML(H.esc(k), H.EST.get(k), H.liberado(k)); const q = s => p.querySelector(s), dt = q(".tdt");
    // 1.2.6: só grava no botão. No iPhone, abrir o calendário vazio já preenche "hoje" e dispara `change`: gravar ali redesenhava a tela antes da escolha.
    dt.onchange = () => { q(".hmsg").hidden = true; };
    q("[data-salvar]").onclick = e => { const d = deISO(dt.value); if (d == null) { const m = q(".hmsg"); m.textContent = "Escolha a data antes de salvar."; m.hidden = false; return; } gravar([k], { teoria: d }, e.target); };
    q("[data-ontem]").onclick = e => gravar([k], { teoria: today() - 1 }, e.target); q("[data-sem]").onclick = e => gravar([k], { situacao: "estudado" }, e.target);
    if (q("[data-tirar]")) q("[data-tirar]").onclick = e => gravar([k], { situacao: "aguarda" }, e.target);
  });
  return gravar;
}

/* ---------- Início: aviso da passagem para a 1.2.4 e registro rápido ---------- */
export function teoriaInicio(H) {
  const { esc, PREF } = H; if (!H.MODN.size) return "";
  const av = PREF.get(MO.AVISO), algum = [...H.MODN.keys()].some(H.liberado), P = proximosTeoria(H); let h = "";
  if (av && ((av.aguarda || []).length || (av.praticado || []).length)) { const a = (av.aguarda || []).filter(k => H.MODN.has(k) && !H.liberado(k)), p = (av.praticado || []).filter(k => H.MODN.has(k)), lista = ks => ks.slice(0, 6).map(k => `${esc(matDe(H, k))} ${esc(moduloDaChave(k))}`).join(", ") + (ks.length > 6 ? ` e mais ${ks.length - 6}` : "");
    h += `<div class="banner info discreto" id="tAviso"><b>Agora cada módulo entra no plano quando você registra a teoria.</b>${a.length ? `<br>${pl(a.length, "módulo sem data aguarda", "módulos sem data aguardam")} o registro: ${lista(a)}.` : ""}${p.length ? `<br>${pl(p.length, "módulo já praticado continua liberado", "módulos já praticados continuam liberados")}, sem data: ${lista(p)}.` : ""}<div class="hrow"><button data-irmod>Conferir módulos</button><button data-okmod>Entendi</button></div></div>`; }
  if (!P.ks.length) return h;
  const cab = P.semana ? `Próximos do cronograma (semana ${P.semana})` : "Próximo módulo de cada matéria";
  const lista = P.ks.map(k => `<div class="tmod"><p><b>${esc(matDe(H, k))}</b> · ${esc(moduloDaChave(k))} ${esc(nomeDe(H, k))}</p>${botoes(esc(k))}</div>`).join("");
  return h + (algum ? `<details class="box" id="tIni"><summary>Estudou teoria hoje?</summary><p class="hint">${cab}. Registrar libera a prática na hora, inclusive hoje.</p>${lista}<div class="hrow"><button class="sec" data-irmod>Ver todos os módulos</button></div></details>`
    : `<div class="box acolhe" id="tIni"><h2>Qual módulo você já estudou?</h2><p>As atividades entram no plano depois que você estuda a teoria na apostila. Registre o que já estudou e o app começa por aí.</p>${lista}<div class="hrow"><button class="pri" data-irmod>Ver todos os módulos</button></div></div>`);
}
export function ligarTeoria(H, refazer) {
  const v = H.$("view"); v.querySelectorAll("[data-irmod]").forEach(b => b.onclick = () => H.go({ v: "modulos" }));
  const ok = v.querySelector("[data-okmod]"); if (ok) ok.onclick = () => { H.setPref(MO.AVISO, null); v.querySelector("#tAviso").remove(); };
  const el = v.querySelector("#tIni"); if (el) ligar(H, el, async () => { // o quadro continua aberto e no mesmo lugar, para registrar o próximo
    const y = scrollY, aberto = el.tagName !== "DETAILS" || el.open; await refazer(); const n = v.querySelector("#tIni"); if (n && aberto) n.open = true; scrollTo(0, y);
  });
}

/* ---------- aba Módulos ---------- */
export async function viewModulos(H, r = {}) {
  const { $, esc, MATS, PREF } = H, hoje = today(), M = porMateria(H);
  if (!M.length) { $("view").innerHTML = `<div class="box"><h2>Módulos</h2><p>As atividades ainda não foram importadas neste aparelho.</p><div class="hrow"><button class="pri" id="moImp">Ir para Ajustes</button></div></div>`; $("moImp").onclick = () => H.go({ v: "manage", open: "lacunas" }); return; }
  const info = new Map(), minDe = minutosDe(PREF), vale = H.tela();
  try { // o mesmo planejador da sessão, só leitura: última prática, motivos e recomendação
    const cen = await SS.carregarCenario({ mats: H.matsLiberadas().map(x => ({ id: x.id, nome: x.nome, Mt: x })), dia: hoje, limite: H.limite(), nMaterias: H.nMateriasG2() });
    for (const [id, c] of cen) { const { ctx, plano } = SS.planejarMateria(c, minDe(id)); for (const [mod, e] of SS.estadoModulos(ctx, plano)) info.set(id + ":" + mod, e); }
  } catch (e) { console.error(e); }
  if (!vale()) return;
  const todos = M.flatMap(m => m.ks), n = { aguarda: 0, estudado: 0, revisar: 0 }, pede = k => { const e = info.get(k); return !!(H.liberado(k) && e && (e.vencidos || e.dif)); };
  todos.forEach(k => { if (H.liberado(k)) n.estudado++; else n.aguarda++; if (pede(k)) n.revisar++; });
  if (r.filtro) UI.filtro = r.filtro; if (!UI.filtro) UI.filtro = n.aguarda ? "aguarda" : "estudado";
  desenharModulos(H, { M, info, todos, n, pede, minDe, hoje });
}
/** Desenha a aba com o que viewModulos leu. Trocar o filtro ou a seleção não muda os dados: só redesenha (relê se o dia virou). */
function desenharModulos(H, D) {
  const { $, esc, MATS } = H, { M, info, todos, n, pede, minDe, hoje } = D, trocar = () => today() === hoje ? desenharModulos(H, D) : viewModulos(H);
  const passa = k => UI.filtro === "aguarda" ? !H.liberado(k) : UI.filtro === "estudado" ? H.liberado(k) : pede(k);
  const datas = k => { const e = info.get(k), x = H.EST.get(k), s = MO.estado(x, hoje);
    return [s === "aguarda" ? "Aguardando a teoria" : x.teoria != null ? `Teoria ${SS.fmtDia(x.teoria)} (${ha(x.teoria)})` : s === "praticado" ? "Já praticado; data da teoria não registrada" : "Teoria estudada, sem data", s === "aguarda" ? (x && x.situacao === "aguarda" ? "prática anterior guardada" : "") : e && e.ultima != null ? `prática ${SS.fmtDia(e.ultima)} (${ha(e.ultima)})` : "ainda sem prática"].filter(Boolean).join(" · "); };
  const linha = (k, cm) => { const id = moduloDaChave(k), Mt = MATS.get(materiaDe(k)), mo = Mt._mods.get(id), e = info.get(k), lib = H.liberado(k), ind = lib && e ? e.indic.filter(x => x !== "hoje") : [], ek = esc(k);
    return `<div class="tmod${lib && e && e.plano ? " rec" : ""}" data-k="${ek}">${UI.multi ? `<label class="pkc"><input type="checkbox" class="tsel" value="${ek}" ${UI.sel.has(k) ? "checked" : ""}> <span>` : ""}<p class="tnm"><span><b>${lib && e && e.plano ? "★ " : ""}${cm ? esc(Mt.nome) + " · " : ""}${esc(id)}</b> ${esc(mo ? mo.nome : "")}</span>${incMeter(mo && mo.incidencia, esc)}</p>
      <p class="mdt">${esc(datas(k))}${lib && e ? ` · ${e.total - e.nunca} de ${pl(e.total, "conhecimento", "conhecimentos")} já vistos` : ` · ${pl(H.MODN.get(k), "atividade", "atividades")}`}</p>${ind.length || (lib && e && e.plano) ? `<p class="mchs">${lib && e && e.plano ? `<span class="mrec">${esc(SS.MOTIVOS.hoje)}</span> ` : ""}${chips(ind, esc, 3)}</p>` : ""}${UI.multi ? "</span></label>" : lib
      ? `<div class="hrow"><button type="button" class="sec" data-est="${ek}">Estudar</button><button type="button" class="sec" data-abrir="${ek}" aria-expanded="false">Corrigir data</button></div><div class="tdata" data-painel="${ek}" hidden></div>` : botoes(ek)}
      ${mo && mo.incidencia && !UI.multi ? `<details class="ming"><summary>Incidência na VUNESP</summary>${incHTML(mo.incidencia, esc, Mt.id)}</details>` : ""}</div>`; };
  const P = proximosTeoria(H), grupos = M.map(m => ({ m, ks: m.ks.filter(passa), nl: m.ks.filter(H.liberado).length })).filter(g => g.ks.length);
  if (UI.filtro === "revisar") grupos.forEach(g => g.ks.sort((a, b) => { const x = info.get(a), y = info.get(b); return (y.plano ? 1 : 0) - (x.plano ? 1 : 0) || (y.vencidos + y.dif) - (x.vencidos + x.dif); }));
  const vazio = { aguarda: "Você já registrou a teoria de todos os módulos do app.", estudado: "Nenhum módulo registrado ainda. Toque em “Aguardando” e marque o que já estudou.", revisar: "Nada pede revisão agora." }[UI.filtro];
  $("view").innerHTML = `<div class="box"><p class="hn2"><b>${n.estudado}</b> de ${pl(todos.length, "módulo estudado", "módulos estudados")}${n.aguarda ? ` · ${n.aguarda} aguardando a teoria` : ""}</p><p class="hint">Um módulo entra no plano, nas sessões e nas revisões quando você registra que estudou a teoria. Até lá, fica guardado aqui, sem pressa.</p>
    <div class="seg s3" role="group" aria-label="Mostrar">${FILTROS.map(([v, t]) => `<button data-f="${v}" aria-pressed="${UI.filtro === v}" class="${UI.filtro === v ? "on" : ""}">${t}<small>${n[v]}</small></button>`).join("")}</div>
    ${UI.filtro === "aguarda" && n.aguarda > 1 ? `<div class="hrow"><button class="sec" id="moMulti">${UI.multi ? "Cancelar seleção" : "Marcar vários de uma vez"}</button></div>` : ""}</div>
    ${UI.filtro === "aguarda" && !UI.multi && P.ks.length ? `<div class="box" id="moProx"><h2>${P.semana ? `Próximos do cronograma · semana ${P.semana}` : "Próximos da teoria"}</h2><p class="hint">${P.semana ? "É só a ordem prevista: nada é liberado pela data, só quando você registra." : "O próximo módulo de cada matéria."}</p>${P.ks.map(k => linha(k, true)).join("")}</div>` : ""}
    <div class="box" id="moLista" ${UI.filtro === "aguarda" && !UI.multi && P.ks.length === n.aguarda ? "hidden" : ""}><h2>${UI.filtro === "aguarda" ? "Todos os que aguardam" : UI.filtro === "estudado" ? "Módulos estudados" : "Pedem revisão"}</h2>${grupos.map(g => `<details class="tmat" data-m="${esc(g.m.id)}" ${UI.abertos.has(UI.filtro + g.m.id) || grupos.length === 1 ? "open" : ""}><summary><b>${esc(g.m.nome)}</b><small>${UI.filtro === "revisar" ? pl(g.ks.length, "módulo", "módulos") : `${g.nl} de ${g.m.ks.length} estudados`}</small></summary>${UI.multi ? `<div class="hrow"><button type="button" class="sec" data-tudo="${esc(g.m.id)}">Marcar todos</button></div>` : ""}${g.ks.map(k => linha(k)).join("")}</details>`).join("") || `<p class="hint">${vazio}</p>`}</div>
    ${UI.multi ? `<div class="box tbar" id="moBar"><p><b id="moN">0 marcados</b></p><label class="pl">Data em que estudei<span><input type="date" id="moDt" max="${iso(hoje)}"></span></label><div class="hrow"><button class="pri" id="moOk">Registrar</button></div><p class="hint">Sem data, ficam como “já estudei, sem lembrar a data”.</p></div>` : ""}
    <div class="aviso-mo" id="moMsg" role="status" hidden></div>`;
  const v = $("view"), de = () => { const y = scrollY; return viewModulos(H).then(() => scrollTo(0, y)); };
  v.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { UI.filtro = b.dataset.f; UI.multi = false; UI.sel.clear(); trocar(); });
  v.querySelectorAll(".tmat").forEach(d => d.addEventListener("toggle", () => UI.abertos[d.open ? "add" : "delete"](UI.filtro + d.dataset.m)));
  v.querySelectorAll("[data-est]").forEach(b => b.onclick = () => { const k = b.dataset.est, m = materiaDe(k); H.iniciarSessao({ modo: "tempo", blocos: [{ materia: m, minutos: minDe(m), modulos: [moduloDaChave(k)] }] }); });
  const msg = (ks, x, antes) => { const e = $("moMsg"); if (!e) return; const q = ks.length === 1 ? `${matDe(H, ks[0])} ${moduloDaChave(ks[0])}` : pl(ks.length, "módulo", "módulos");
    e.innerHTML = `<span>${esc(x.situacao === "aguarda" ? `${q}: fora do plano até registrar a teoria. A prática ficou guardada.` : `${q}: teoria registrada. Já pode praticar.`)}</span>${antes ? `<button type="button" class="sec" id="moDesf">Desfazer</button>` : ""}`; e.hidden = false;
    if (antes) $("moDesf").onclick = async () => { await H.desfazerTeoria(ks, antes); await de(); };
    setTimeout(() => { if (e.isConnected) e.hidden = true; }, 8000); };
  const gravar = ligar(H, v, async (ks, x, antes) => { UI.multi = false; UI.sel.clear(); await de(); msg(ks, x, antes); });
  if ($("moMulti")) $("moMulti").onclick = () => { UI.multi = !UI.multi; UI.sel.clear(); trocar(); };
  if (UI.multi) {
    const conta = () => { $("moN").textContent = pl(UI.sel.size, "marcado", "marcados"); $("moOk").disabled = !UI.sel.size; };
    v.querySelectorAll(".tsel").forEach(c => c.onchange = () => { UI.sel[c.checked ? "add" : "delete"](c.value); conta(); });
    v.querySelectorAll("[data-tudo]").forEach(b => b.onclick = () => { b.closest(".tmat").querySelectorAll(".tsel").forEach(c => { c.checked = true; UI.sel.add(c.value); }); conta(); });
    // a seleção só é limpa depois de gravar: se a data for recusada, basta corrigir e tocar de novo
    $("moOk").onclick = async () => { const b = $("moOk"), d = deISO($("moDt").value), ks = [...UI.sel]; if (!ks.length) return; b.disabled = true; await gravar(ks, d != null ? { teoria: d } : { situacao: "estudado" }, b); if (b.isConnected) conta(); }; conta();
  }
}

/* ---------- Ajustes: cronograma previsto (opcional) ---------- */
export const cronogramaTexto = c => `Guardado: ${c.nome || "cronograma"} · ${pl(c.semanas.length, "semana", "semanas")}, ${pl(c.semanas.flat().length, "módulo", "módulos")}.`;
export const cronogramaHTML = H => { const c = H.PREF.get(MO.CRONO); return `<p>Arquivo <span class="mono">tj-cronograma</span>, opcional: diz em que ordem você pretende estudar a teoria. Serve para sugerir o próximo módulo e para a simulação até a prova. <b>Nunca libera um módulo</b>: isso só acontece quando você registra a teoria. Fica só neste aparelho e no seu backup.</p><p class="hint" id="croSt">${c ? H.esc(cronogramaTexto(c)) : "Nenhum cronograma guardado."}</p><div class="hrow"><button id="btCro">Escolher arquivo</button>${c ? `<button id="btCroX">Retirar</button>` : ""}</div><div id="croOut"></div>`; };
export function importarCronograma(H, f, out) {
  try { if (f.erro) throw new Error(f.erro); const c = MO.lerCronograma(f.obj); H.setPref(MO.CRONO, c); out.innerHTML = `<p class="ok">Cronograma guardado: ${pl(c.semanas.length, "semana", "semanas")} e ${pl(c.semanas.flat().length, "módulo", "módulos")}. Nenhum módulo foi liberado.</p>`; return true; }
  catch (e) { out.innerHTML = `<div class="banner err"><b>${H.esc(f.nome || "Arquivo")}</b>${H.esc(e.message || e)}</div>`; return false; }
}
