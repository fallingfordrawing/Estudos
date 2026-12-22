// planoui.js — aba Plano mínima (meta, minutos por matéria, data da prova, datas de estudo da teoria) e ajustes. Etapa 4.4.
// O restante do Plano (cobertura, déficit, sugestões) é da 4.5.
import * as DB from "./db.js";
import { today } from "./srs.js";
import * as SS from "./sessao.js";
import * as PJ from "./projecao.js";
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
  <div class="box"><h2>Minutos por matéria</h2><p class="hint">Usados quando você começa uma sessão por tempo. Padrão: 15 min. No plano do dia, o bloco encolhe quando a matéria tem pouco a praticar e cresce quando a meta tem tempo sobrando.</p>${[...MATS.values()].map(M => `<label class="pl">${esc(M.nome)}<span><input class="pMin" data-m="${esc(M.id)}" type="number" inputmode="numeric" min="5" max="180" step="5" value="${num(PREF.get("pref:min:" + M.id), 5, 180, 15)}"> min</span></label>`).join("")}</div>
  <div class="box"><h2>Quando estudei a teoria</h2><p class="hint">Marque o módulo que você estudou na apostila. Módulos estudados nos últimos 7 dias entram primeiro no planejamento. Com “Data desconhecida”, o módulo não é tratado como recente.</p>`;
  for (const M of MATS.values()) {
    if (!(M.modulos || []).length) continue;
    h += `<details><summary>${esc(M.nome)}</summary>${M.modulos.map(Mo => {
      const k = M.id + ":" + Mo.id, r = E.get(k) || {}, p = r.teoria == null ? "" : r.teoria === today() ? "hoje" : r.teoria === today() - 1 ? "ontem" : "exata";
      return `<div class="pt2" data-k="${esc(k)}"><b>Módulo ${esc(Mo.id)} · ${esc(Mo.nome)}</b><div class="pt2r"><select class="pSel" aria-label="Quando estudei o módulo ${esc(Mo.id)}">${Object.entries(PRECISAO).map(([v, n]) => `<option value="${v}" ${p === v ? "selected" : ""}>${n}</option>`).join("")}</select><input class="pData" type="date" value="${r.teoria != null && p === "exata" ? isoDeDia(r.teoria) : ""}" ${p === "exata" ? "" : "hidden"} aria-label="Data de estudo do módulo ${esc(Mo.id)}"></div></div>`;
    }).join("")}</details>`;
  }
  $("view").innerHTML = h + `</div><details class="box" id="pjBox"><summary><b>Simular outras disponibilidades até a prova</b></summary><div id="pjCorpo"></div></details>`;
  const pj = $("pjBox"), ver = () => { if (!pj.isConnected) document.removeEventListener("visibilitychange", ver); else if (document.visibilityState === "visible") conferirProjecao(H); };
  pj.ontoggle = e => { if (e.target === pj) conferirProjecao(H); }; document.addEventListener("visibilitychange", ver); // ao voltar ao app (outro dia, por exemplo) confere de novo
  cronograma(H);
  $("pMeta").onchange = e => { const v = num(e.target.value, 10, 600, 60); e.target.value = v; H.setPref("pref:meta", v); cronograma(H); conferirProjecao(H, true); };
  $("pProva").onchange = e => { const v = diaDeISO(e.target.value) != null ? e.target.value : ""; H.setPref("pref:prova", v); cronograma(H); conferirProjecao(H, true); };
  $("view").querySelectorAll(".pMin").forEach(i => i.onchange = () => { const v = num(i.value, 5, 180, 15); i.value = v; H.setPref("pref:min:" + i.dataset.m, v); cronograma(H); conferirProjecao(H, true); });
  $("view").querySelectorAll(".pt2").forEach(box => {
    const k = box.dataset.k, sel = box.querySelector(".pSel"), dt = box.querySelector(".pData");
    const salvar = async () => {
      const p = sel.value; dt.hidden = p !== "exata"; const teoria = teoriaDe(p, dt.value);
      try { const ant = (await DB.get("estudos", k)) || {}; await DB.run(["estudos"], t => t.put("estudos", Object.assign({}, ant, { k, materia: k.slice(0, k.indexOf(":")), teoria, precisao: teoria == null ? null : "exata" }))); conferirProjecao(H, true); } catch (e) { alert("Não consegui salvar: " + (e.message || e)); }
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

/* ---------- 1.2.3: projeção opcional até a prova (projecao.js) ---------- */
let PJC = null; // último cálculo, só em memória: {sig, feitos, ds, r...}
const pausa = () => new Promise(r => setTimeout(r, 0)), pc = (v, t) => t ? v >= t ? 100 : Math.min(99, Math.round(100 * v / t)) : 100;
const TR = { alta: "alta", media: "média", baixa: "baixa" }, RELS = ["alta", "media", "baixa"], minH = m => m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
/** Redesenha a projeção aberta, conferindo se o último cálculo ainda vale. mudou: algo do Plano foi alterado, então um cálculo em andamento é cancelado. */
function conferirProjecao(H, mudou) {
  const { $ } = H, box = $("pjBox"), go = $("pjGo"); if (!box || !box.open) return;
  if (go && go._vez) { if (!mudou) return; go._vez = null; }
  if (mudou || !go || !PJC || !PJC.pronto || !$("pjOut").innerHTML) return telaProjecao(H);
  valeAinda(H, PJC).then(ok => { if (go.isConnected && !go._vez && !ok) telaProjecao(H); }).catch(() => {}); // igual: a tela fica como está
}
const lerForm = $ => ({ dias: num($("pjDias").value, 3, 7, 6), outra: num($("pjMeta").value || 0, 10, 600, 0), mods: num($("pjMod").value, 0, 12, 0) });
const valeAinda = async (H, J) => { const L = await lerProjecao(H, J.form); return PJC === J && L.sig === J.sig && L.meta === J.meta; };
const AVISO = t => `<p class="hint" id="pjVelho">${t} Toque em Simular para calcular de novo.</p>`;
/** Lê tudo o que a projeção usa e a assinatura desses dados. */
async function lerProjecao(H, form) {
  const { MATS, G2N, PREF } = H, dia = today(), limite = H.limite(), mats = [...MATS.values()].filter(M => (G2N.get(M.id) || 0) > 0).map(M => ({ id: M.id, nome: M.nome, Mt: M })), semNovo = [...MATS.values()].filter(M => !(G2N.get(M.id) > 0)).map(M => M.nome);
  const minDe = id => num(PREF.get("pref:min:" + id), 5, 180, 15), [r, cen, rows] = await Promise.all([SS.resumoInicio(dia), SS.carregarCenario({ mats, dia, limite, nMaterias: H.nMateriasG2() }), DB.getAll("respostas")]);
  return { dia, limite, mats, semNovo, minDe, r, cen, rows, meta: num(PREF.get("pref:meta"), 10, 600, 60), sig: PJ.assinatura(cen, rows, [dia, limite, form.dias, form.mods, r.minutos, mats.map(m => minDe(m.id)), semNovo]) };
}
/** Formulário. Só calcula quando a pessoa pede; nada é gravado e a meta não muda. */
function telaProjecao(H) {
  const { $, PREF } = H, el = $("pjCorpo"), lim = H.limite();
  if (lim == null || lim - today() < 7) { el.innerHTML = `<p class="hint">${lim == null ? "Preencha a data da prova, em “Meta e prova”, para usar esta simulação." : "Faltam poucos dias para a prova: a simulação só faz sentido com uma semana ou mais pela frente."}</p>`; return; }
  const c = $("pjDias") ? lerForm($) : PJC && PJC.form;
  el.innerHTML = `<p class="hint">Repete o planejador do app dia a dia até a prova, com o seu ritmo e os seus acertos, para comparar tempos de estudo. É só uma consulta: nada é gravado e a sua meta não muda.</p>
    <label class="pl">Dias de estudo por semana<span><select id="pjDias">${[3, 4, 5, 6, 7].map(n => `<option ${n === (c ? c.dias : 6) ? "selected" : ""}>${n}</option>`).join("")}</select></span></label>
    <label class="pl">Outro tempo para comparar<span><input id="pjMeta" type="number" inputmode="numeric" min="10" max="600" step="5" placeholder="—" value="${c && c.outra ? c.outra : ""}"> min</span></label>
    <label class="pl">Módulos novos por semana no app<span><input id="pjMod" type="number" inputmode="numeric" min="0" max="12" step="1" value="${c ? c.mods : 0}"></span></label>
    <p class="hint" id="pjRit">Com 0, a simulação considera só o conteúdo que já está no app.</p>
    <div class="hrow"><button class="qprim" id="pjGo">Simular</button></div><div id="pjOut" aria-live="polite"></div>`;
  DB.getAll("estudos").then(E => { const r = PJ.ritmoModulos(E.map(x => x.teoria), today()), e = $("pjRit"); if (e && r >= 0.5) e.textContent += ` Nas últimas 4 semanas, você marcou a teoria de cerca de ${Math.round(r)} ${Math.round(r) === 1 ? "módulo" : "módulos"} por semana.`; }).catch(() => {});
  $("pjGo").onclick = () => calcular(H).catch(e => { const o = $("pjOut"); if (o) o.innerHTML = `<p class="hint">Não foi possível simular agora (${H.esc(e && e.message || e)}). O restante do Plano continua funcionando.</p>`; });
  // opção alterada: o resultado na tela deixa de corresponder ao formulário
  ["pjDias", "pjMeta", "pjMod"].forEach(id => $(id).onchange = () => { const go = $("pjGo"), o = $("pjOut"); if (go._vez) go._vez = null; if (o.innerHTML) o.innerHTML = AVISO("As opções mudaram."); });
  if (!PJC || !PJC.pronto) return;
  const J = PJC, go = $("pjGo"); // o último cálculo só reaparece se nada do que ele usou mudou
  if (JSON.stringify(lerForm($)) !== JSON.stringify(J.form)) { $("pjOut").innerHTML = AVISO("As opções mudaram."); return; }
  valeAinda(H, J).then(ok => { if (!go.isConnected || go._vez || $("pjOut").innerHTML) return; if (ok) mostrar(H); else $("pjOut").innerHTML = AVISO("Os seus dados ou configurações mudaram desde a última simulação."); }).catch(() => {});
}
async function calcular(H) {
  const { $ } = H, go = $("pjGo"), out = $("pjOut");
  if (go._vez) { go._vez = null; return; }                              // segundo toque: parar
  const form = lerForm($), vez = go._vez = {};
  go.textContent = "Parar"; out.innerHTML = `<div class="hbar"><i id="pjBar" style="width:0"></i></div><p class="hint" id="pjTxt">Lendo o seu histórico…</p>`;
  const vivo = () => go.isConnected && go._vez === vez, fim = () => { if (!go._vez || go._vez === vez) { go._vez = null; go.textContent = "Simular"; } };
  try {
    const L = await lerProjecao(H, form), { mats, dia, limite, minDe, r, cen, rows, meta } = L; if (!vivo()) return parou();
    if (!mats.length) { out.innerHTML = `<p class="hint">O sistema novo ainda não tem atividades neste aparelho.</p>`; return; }
    const rel = new Map(); for (const c of cen.values()) for (const l of c.base.lacs) rel.set(l.uid, l.relevancia);
    if (!PJC || PJC.sig !== L.sig) PJC = { sig: L.sig, feitos: new Map(), ds: PJ.desempenho(rows, rel), edital: PJ.edital(cen) };
    const J = Object.assign(PJC, { form, meta, dia, pronto: false, mats, semNovo: L.semNovo, tempo: null });
    const cfg = { mats, dia, limite, minDe, ult: r.ult, diasSemana: form.dias, modulosSemana: form.mods }; let feitas = 0, total = 0, t0 = performance.now();
    const roda = async m => {
      if (J.feitos.has(m)) return true; const g = PJ.simular(cen, cfg, { meta: m, feito: r.minutos }, J.ds); let x;
      while (!(x = g.next()).done) if (performance.now() - t0 > 40) { const b = $("pjBar"); if (b) b.style.width = Math.min(98, 100 * (feitas + x.value) / total) + "%"; await pausa(); t0 = performance.now(); if (!vivo()) return false; }
      J.feitos.set(m, x.value); feitas++; return true;
    };
    J.lista = [...new Set(PJ.METAS.concat(meta, form.outra || []))].sort((a, b) => a - b); if (!J.lista.includes(J.sel)) J.sel = form.outra || meta; total = J.lista.length + 7;
    for (const m of J.lista) { $("pjTxt").textContent = `Simulando ${minH(m)} por dia…`; if (!await roda(m) || !vivo()) return parou(); }
    out.innerHTML = `<div id="pjRes"></div><div class="hbar"><i id="pjBar" style="width:60%"></i></div><p class="hint" id="pjTxt"></p>`; mostrar(H, $("pjRes")); // a comparação já aparece; o tempo por nível vem em seguida
    const tempo = []; for (const n of PJ.NIVEIS) for (;;) { const q = PJ.procurar(n, J.feitos); if (q.meta == null) { tempo.push(Object.assign({ n }, q)); break; } const tx = $("pjTxt"); if (tx) tx.textContent = "Procurando o tempo necessário para cada nível…"; if (feitas >= total - 1) total = feitas + 2; if (!await roda(q.meta)) return parou(); }
    J.tempo = tempo; if (!vivo()) return parou(); J.pronto = true; mostrar(H);
  } finally { fim(); }
  function parou() { if (out.isConnected && !go._vez && !$("pjVelho")) { if ($("pjRes")) mostrar(H); else out.innerHTML = `<p class="hint">Simulação interrompida.</p>`; } }
}
function mostrar(H, alvo) {
  const { $, esc } = H, out = alvo || $("pjOut"), J = PJC; if (!out) return;
  const cel = (r, k) => { const x = r.rel[k]; return x.total ? pc(x.vistos, x.total) + "%" : "–"; }, tot = r => RELS.reduce((s, k) => [s[0] + r.rel[k].vistos, s[1] + r.rel[k].total, s[2] + r.rel[k].antes], [0, 0, 0]), base = J.feitos.get(J.meta), hj = tot(base);
  const linha = m => { const r = J.feitos.get(m), t = tot(r); return `<tr class="${m === J.sel ? "on" : ""}"><td><button type="button" class="lnk" data-pj="${m}" aria-pressed="${m === J.sel}">${minH(m)}</button>${m === J.meta ? "<small>sua meta</small>" : ""}</td>${RELS.map(k => `<td>${cel(r, k)}</td>`).join("")}<td><b>${pc(t[0], t[1])}%</b></td></tr>`; };
  const r = J.feitos.get(J.sel), t = tot(r), prat = RELS.reduce((s, k) => s + r.rel[k].praticados, 0), sobra = r.livre / Math.max(1, r.dias), d = k => r.rel[k].vistos - base.rel[k].vistos;
  const barra = (n, v, tt) => `<div><span>${n}</span><i style="width:${pc(v, tt)}%"></i><b>${tt ? pc(v, tt) + "%" : "–"}</b></div>`, sinal = x => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x);
  const lem = J.ds.confianca === "insuficiente" ? `<p class="hint"><b>Lembrança no dia da prova:</b> ainda sem base para estimar. Aparece quando houver pelo menos 100 revisões ao longo de 14 dias (hoje: ${J.ds.revisoes} em ${J.ds.dias} ${J.ds.dias === 1 ? "dia" : "dias"}).</p>`
    : `<p><b>Lembrança no dia da prova</b>${J.ds.confianca === "preliminar" ? " (estimativa preliminar)" : ""}</p>${RELS.map(k => { const x = r.rel[k]; return x.vistos ? `<p class="hint">Relevância ${TR[k]}: de ${pc(x.lemMin, x.vistos)}% a ${pc(x.lemMax, x.vistos)}% do que foi apresentado.</p>` : ""; }).join("")}`;
  const ed = J.edital.filter(x => x.pct != null && x.questoes), qs = ed.reduce((s, x) => s + x.questoes, 0), ep = qs ? pc(ed.reduce((s, x) => s + x.questoes * x.pct, 0), 100 * qs) : null, semDado = J.edital.filter(x => x.pct == null).map(x => x.nome);
  out.innerHTML = `<h3>Conteúdo apresentado até a prova</h3><p class="hint">Quanto do conteúdo ${J.form.mods ? "(o atual e o que ainda entraria)" : "atual do app"} você veria pelo menos uma vez, por relevância. Hoje: ${pc(hj[2], hj[1])}%. Toque num tempo para ver os detalhes.</p>
    <table class="rep pjt"><tr><th>Por dia</th><th>Alta</th><th>Média</th><th>Baixa</th><th>Total</th></tr>${J.lista.map(linha).join("")}</table>
    <div class="pjd"><h3>Com ${minH(J.sel)} por dia</h3>${J.sel === J.meta ? "" : `<p>Em relação à sua meta (${minH(J.meta)}): ${RELS.map(k => `<b>${sinal(d(k))}</b> de relevância ${TR[k]}`).join(", ")}.</p>`}
    <div class="bars pjb">${barra("Apresentado", t[0], t[1])}${barra("Praticado em 3 dias ou mais", prat, t[1])}</div>${r.futuros.total ? `<p class="hint">Dos ${r.modulos} módulos novos simulados: ${pc(r.futuros.vistos, r.futuros.total)}% apresentados.</p>` : ""}
    <p class="hint">${t[0] >= t[1] ? `Todos os ${t[1]} conhecimentos seriam apresentados.` : `Ficariam sem apresentação: ${RELS.filter(k => r.rel[k].total > r.rel[k].vistos).map(k => `${r.rel[k].total - r.rel[k].vistos} de relevância ${TR[k]}`).join(", ")}.`}</p>
    <p class="hint">Ver uma vez não é aprender: a segunda barra mostra o que teria prática repetida, em dias diferentes.</p>${lem}
    ${sobra >= 5 ? `<p class="hint">Em média, cerca de ${Math.round(sobra)} min por dia ficariam sem uso: não haveria mais nada pedindo prática.</p>` : ""}
    <details><summary>Por matéria (relevância alta e média)</summary><div class="bars pjb">${J.mats.map(m => { const x = r.mats.get(m.id); return barra(esc(m.nome), x.vistos, x.total); }).join("")}</div></details></div>
    ${!J.tempo ? "" : `<h3>Tempo por dia para cada nível</h3><table class="rep">${J.tempo.map(x => `<tr><td>${esc(x.n.nome)}</td><td class="n">${x.fora ? x.n.alvo === 1 ? `${pc(x.maximo, 1)}% com ${minH(PJ.META_MAX)}; 100% não alcançado` : `mais de ${minH(PJ.META_MAX)}` : `cerca de ${minH(x.minutos)}`}</td></tr>`).join("")}</table><p class="hint">Na prática, pode ser preciso uns 15 min a mais ou a menos.</p>`}
    <h3>Cobertura do edital</h3><p>${ep == null ? "Ainda sem percentuais de incidência importados para estimar." : `Os temas que já têm módulo no app respondem por cerca de <b>${ep}%</b> das questões dessas matérias. Estudar mais tempo não muda este número: só módulos novos mudam.`}</p>
    <details><summary>Por matéria</summary>${ed.map(x => `<p class="hint">${esc(x.nome)}: ${pc(x.pct, 100)}%</p>`).join("")}${semDado.length ? `<p class="hint">Sem levantamento por tema: ${esc(semDado.join(", "))}.</p>` : ""}${J.semNovo.length ? `<p class="hint">Ainda sem atividades do sistema novo: ${esc(J.semNovo.join(", "))}.</p>` : ""}</details>
    <p class="hint">Estimativa com ${J.form.dias} dias de estudo por semana e ${J.ds.respostas} respostas suas; cada percentual pode variar de 10 a 15 pontos. Fica melhor com o uso. Não é previsão de nota nem cobrança: o tempo de estudo é decisão sua.</p>`;
  out.querySelectorAll("[data-pj]").forEach(b => b.onclick = () => { if (J.dia !== today()) return conferirProjecao(H, true); J.sel = +b.dataset.pj; mostrar(H, alvo); });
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
