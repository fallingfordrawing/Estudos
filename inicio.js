// inicio.js — tela Início (acolhedora: sem erros, percentuais, atrasos ou cobranças) e montagem da sessão. Etapa 4.4; plano do dia na 1.2.2.
import * as DB from "./db.js";
import * as SS from "./sessao.js";
import { today } from "./srs.js";
import { teoriaInicio, ligarTeoria } from "./modulosui.js";

const MODOS = [["tempo", "Por tempo", "Padrão: o app escolhe o que estudar em cada matéria."], ["quantidade", "Por quantidade", "Uma rodada com o número de questões que você escolher."], ["sequencial", "Módulo em sequência", "Na ordem da apostila. Escolha abaixo: só as inéditas, ou todas as atividades do módulo (treino livre)."], ["livre", "Treino livre", "Tudo embaralhado. Não muda sua memória nem sua agenda."]];
const num = (v, d, a = 1, b = 999) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= a && n <= b ? n : d; };


/* ---------- 1.2.1: blocos visuais compartilhados (Início e Plano) ---------- */
const pct1 = p => String(p).replace(".", ",");
const CORR = { equivalente: "o módulo corresponde a este tema", abrange: "o módulo inclui este tema", contido: "o módulo é uma parte deste tema (correspondência inferida)" };
const EXPLICA = { hoje: "Entra no plano de hoje: combina o que mais precisa voltar com o que costuma ser mais cobrado.", recente: "Você estudou a teoria há pouco; praticar logo ajuda a fixar.",
  revisar: "Já é um bom momento para rever o que você praticou.", reforco: "Alguns pontos pedem um pouco mais de prática.", novo: "Você ainda não praticou este conteúdo.",
  consolidado: "Você lembra bem deste conteúdo; ele volta no ritmo normal.", alta: "Tema que costuma aparecer bastante nas provas da VUNESP.", retomar: "Faz alguns dias que você não pratica esta matéria.", primeira: "Você ainda não praticou esta matéria: um bom momento para começar." };
export const chips = (ks, esc, max = 3) => (ks.includes("alta") && ks.length > max ? ks.filter(k => k !== "alta").slice(0, max - 1).concat("alta") : ks.slice(0, max)).map(k => `<span class="mch2 k-${k}">${esc(SS.MOTIVOS[k])}</span>`).join("");
/** Três barras discretas: alta = 3, média = 2, baixa = 1. Texto para leitor de tela. */
export const incMeter = (inc, esc) => !inc ? "" : `<span class="imt" role="img" aria-label="Incidência na VUNESP: ${inc.nivel === "media" ? "média" : esc(inc.nivel)}${inc.natureza === "inferencia" ? " (estimada)" : ""}">${[1, 2, 3].map(i => `<i class="${i <= (inc.nivel === "alta" ? 3 : inc.nivel === "media" ? 2 : 1) ? "on" : ""}"></i>`).join("")}</span>`;
/** Fonte e detalhes da incidência. Nunca apresenta o percentual do tema como o do módulo. */
export function incHTML(inc, esc, materia) {
  if (materia === "atu") return `<p class="hint">Atualidades: a incidência na VUNESP é por eixo (político, econômico, social…), não por mês. Por isso não há peso por módulo.</p>`;
  if (!inc) return `<p class="hint">Sem dado de incidência para este módulo (peso neutro).</p>`;
  const niv = inc.nivel === "media" ? "média" : inc.nivel, temas = (inc.temas || []).map(t => `<li><b>${esc(t.rotulo)}</b>${t.pct != null ? `<br>Professor: ${pct1(t.pct)}% das questões da matéria${t.questoes ? ` (${t.questoes} questões, ${t.provas || 14} provas)` : ""}` : t.nivelProfessor ? `<br>Professor: incidência ${esc(t.nivelProfessor.toLowerCase())}` : ""}${t.correspondencia ? `<br><span class="hint">${esc(CORR[t.correspondencia] || "")}</span>` : ""}</li>`).join("");
  return `<div class="incd"><p><b>Incidência ${esc(niv)}</b> · ${inc.natureza === "inferencia" ? "nível estimado a partir do mapeamento (inferência)" : "nível indicado pelo professor"}</p><ul>${temas}</ul><p class="hint">O percentual é do tema, não do módulo.${inc.fonte ? ` Fonte: ${esc(inc.fonte)}.` : ""}</p></div>`;
}
/** "há 3 dias", "hoje", "ontem" (dias reais desde a data). */
const ha = d => { if (d == null) return ""; const n = today() - d; return n <= 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`; };
/** Módulo de incidência inferida abaixo da alta que é só PARTE de um tema de alta incidência (não herda o peso nem o percentual do tema). */
export const parteDeTemaAlto = inc => !!(inc && inc.nivel !== "alta" && (inc.temas || []).some(t => t.nivelDoTema === "alta" && t.correspondencia === "contido"));
const PARTE = `<small class="parte">Parte de um tema de alta incidência</small>`;
const quando = m => { const a = [m.teoria != null ? `Teoria estudada ${ha(m.teoria)}` : "", m.ultima != null ? `última prática ${ha(m.ultima)}` : "ainda sem prática neste módulo"].filter(Boolean).join(" · "); return a ? `${a}. ` : ""; };
const datasMod = e => [e.teoria != null ? `Teoria ${SS.fmtDia(e.teoria)} (${ha(e.teoria)})` : "", e.ultima != null ? `Prática ${SS.fmtDia(e.ultima)} (${ha(e.ultima)})` : ""].filter(Boolean).join(" · ");
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;
/** "Por que hoje": até 3 motivos, do que mais pesou para o que menos pesou na escolha desta matéria. */
export function porQueHoje(it) {
  const n = it.av && it.av.n; if (!n) return "";
  const t = { revisao: n.vencidos ? pl(n.vencidos, "conhecimento no momento de rever", "conhecimentos no momento de rever") : "",
    dificuldade: n.frageis ? pl(n.frageis, "ponto pede reforço", "pontos pedem reforço") : "", recente: "teoria estudada há pouco",
    prova: it.av.partes.prova >= 0.7 ? "conteúdo com bom peso na prova" : "", volta: it.nunca ? "matéria ainda sem prática" : it.diasParada > 1 ? `última prática há ${it.diasParada} dias` : "" };
  return it.porque.slice().sort((a, b) => (a === "prova") - (b === "prova")).map(k => t[k]).filter(Boolean).slice(0, 3).join(" · "); // o peso na prova muda pouco de um dia para outro: fica por último
}
/** Cartão de uma matéria na sugestão (ou no cronograma): nome, tempo, módulos, motivos; detalhes expansíveis. */
export function cartaoMateria(it, H, o = {}) {
  const { esc } = H, Mt = H.MATS.get(it.id), nomes = new Map((Mt.modulos || []).map(x => [x.id, x.nome]));
  const mots = [...(it.nunca ? ["primeira"] : it.retomar ? ["retomar"] : [])]; it.modulos.forEach(m => m.motivos.forEach(k => { if (!mots.includes(k)) mots.push(k); }));
  const ord = ["primeira", "retomar", "recente", "reforco", "revisar", "novo", "alta"], top = ord.filter(k => mots.includes(k)), porque = porQueHoje(it);
  const inc = id => Mt._mods.get(id) && Mt._mods.get(id).incidencia, mods = it.modulos.map(m => `<p class="smod"><b>${esc(m.id)}</b> ${esc(nomes.get(m.id) || "")}${it.comece === m.id ? ` <small class="aqui">Comece por aqui</small>` : ""}</p>`).join("");
  const det = it.modulos.map(m => `<div class="sdet"><p><b>Módulo ${esc(m.id)} · ${esc(nomes.get(m.id) || "")}</b> ${incMeter(m.inc, esc)}${it.comece === m.id ? ` <small class="aqui">Comece por aqui</small>` : ""}</p>${parteDeTemaAlto(inc(m.id)) ? `<p>${PARTE}</p>` : ""}<p class="hint">${quando(m)}Cerca de ${pl(m.n, "questão", "questões")}${m.novas ? `, ${m.novas === 1 ? "1 nova" : m.novas + " novas"}` : ""}</p>${m.motivos.map(k => `<p class="hint">• ${esc(SS.MOTIVOS[k])}: ${esc(EXPLICA[k])}</p>`).join("")}${m.inc ? `<details class="ming"><summary>Incidência na VUNESP</summary>${incHTML(Mt._mods.get(m.id) && Mt._mods.get(m.id).incidencia, esc, it.id)}</details>` : ""}</div>`).join("");
  return `<article class="sug" data-m="${esc(it.id)}"><header><b>${esc(it.nome)}</b><em>${it.parcial ? "mais " : ""}${it.minutos} min</em></header>${it.parcial ? `<p class="hint">Você já fez ${Math.max(1, Math.round(it.feitoMin))} min hoje; este é o restante do bloco.</p>` : ""}${porque ? `<p class="spq"><b>Por que ${o.futuro ? "neste dia" : "hoje"}:</b> ${esc(porque)}</p>` : ""}${mods}<p class="schips">${chips(top, esc, 3)}</p>
    <details class="sdt"><summary>Detalhes · cerca de ${pl(it.nPrev || it.nItens, "questão", "questões")}</summary>${it.nunca ? `<p class="hint">• ${esc(EXPLICA.primeira)}</p>` : it.retomar ? `<p class="hint">• ${it.diasParada != null ? `Faz ${it.diasParada} dias que você não pratica esta matéria.` : esc(EXPLICA.retomar)}</p>` : ""}${det}</details>${o.semBotoes ? "" : `<div class="hrow"><button class="sec" data-go="${esc(it.id)}">Estudar esta</button><button class="sec" data-pers="${esc(it.id)}">Escolher módulos</button></div>`}</article>`;
}
/** O que já foi estudado hoje, por qualquer caminho: concluído (✓) ou em parte (meio círculo), com o tempo real. */
export function feitasHTML(feitas, esc) {
  if (!feitas || !feitas.length) return "";
  return `<ul class="feitas" aria-label="Estudado hoje">${feitas.slice().sort((a, b) => b.min - a.min).map(f => { const mn = Math.max(1, Math.round(f.min)), c = f.estado === "concluido";
    return `<li class="${c ? "fc" : "fp"}"><i aria-hidden="true">${c ? "✓" : ""}</i><span>${esc(f.nome)}</span><em>${c ? `${mn} min${f.extra ? ` <small>(${f.extra} adicionais)</small>` : ""}<span class="so"> · concluída</span>` : `${mn} de ${f.alvo} min`}</em></li>`; }).join("")}</ul>`;
}
/** Aviso discreto sobre a meta numa sugestão personalizada (ajustada ao que falta ou ultrapassando por escolha). */
export const avisoMeta = (dia, esc) => dia.alem ? `<p class="hs aviso">Sua escolha passa da meta em ${dia.alem} min, por decisão sua. <button type="button" class="lnk" data-alem="${dia.dia}" data-v="0">Voltar a caber na meta</button></p>`
  : dia.ajustado ? `<p class="hs aviso">Ajustado para caber nos ${dia.restante} min que ainda cabem na meta${dia.fora && dia.fora.length ? ` (${esc(dia.fora.map(x => x.nome).join(", "))} ${dia.fora.length === 1 ? "ficou" : "ficaram"} de fora)` : ""}. <button type="button" class="lnk" data-alem="${dia.dia}" data-v="1">Ultrapassar a meta (opcional)</button></p>` : "";
export const alemDe = PREF => d => PREF.get(SS.chaveAlem(d)) === true;
export const sobrescrita = (PREF, d) => { const v = PREF.get(SS.chaveDia(d)); return Array.isArray(v) && v.length ? v : null; };
export const minutosDe = PREF => id => num(PREF.get("pref:min:" + id), SS.PADRAO_MIN, 5, 180);

/** Plano de hoje (e projeção de `dias`): uma única montagem para Início, Plano e fim de sessão. Só grava a lista de matérias do dia (pref:planoDia). */
export async function montarPlano(H, dias = 1, res) {
  const { MATS, PREF } = H, dia = today(), mats = H.matsLiberadas().map(M => ({ id: M.id, nome: M.nome, Mt: M }));
  if (!mats.length) return null;
  const [r, cen] = await Promise.all([res || SS.resumoInicio(dia), SS.carregarCenario({ mats, dia, limite: H.limite(), nMaterias: H.nMateriasG2() })]);
  const pj = SS.projetar(cen, { mats, dia, dias, meta: num(PREF.get("pref:meta"), SS.PADRAO_META, 10, 600), feito: r.minutos, minDe: minutosDe(PREF), ult: r.ult, ultAntes: r.ultAntes, porMat: r.porMat,
    over: d => sobrescrita(PREF, d), alem: alemDe(PREF), guardado: PREF.get(SS.CHAVE_DIA), nomeDe: id => (MATS.get(id) || {}).nome || id });
  if (pj[0].guardar) H.setPref(SS.CHAVE_DIA, pj[0].guardar);
  return { cen, dias: pj, hoje: pj[0], mats, res: r };
}
/** Blocos de uma sessão a partir dos itens do plano (`bloco`: tamanho do bloco inteiro, mesmo quando só resta uma parte). */
const blocosDe = (itens, minDe) => itens.map(x => ({ materia: x.id, minutos: x.minutos, bloco: Math.max(x.minutos, minDe(x.id)) }));
/** Botões "ultrapassar a meta" e "voltar ao automático" de um dia; depois chama refazer(dia). */
export function ligarDia(H, el, refazer) {
  const liga = (nome, grava) => el.querySelectorAll(`[data-${nome}]`).forEach(b => b.onclick = () => { const d = +b.dataset[nome]; grava(d, b); refazer(d); });
  liga("alem", (d, b) => H.setPref(SS.chaveAlem(d), b.dataset.v === "1" ? true : null)); liga("auto", d => H.setPref(SS.chaveDia(d), null));
}
/** Editor das matérias de um dia (Início e Plano usam o mesmo). As já concluídas hoje aparecem marcadas e não voltam ao plano. */
export function editorDia(H, el, d, mats, pronto) {
  if (!el.hidden) { el.hidden = true; return; }
  const { esc, PREF } = H, minDe = minutosDe(PREF), sel = new Set((sobrescrita(PREF, d.dia) || []).concat(d.itens.map(x => x.id))), fc = new Set((d.feitas || []).filter(f => f.estado === "concluido").map(f => f.id));
  el.innerHTML = `<p class="hint">Marque as matérias deste dia (o tempo de cada uma é o definido em “Minutos por matéria”).</p>` + mats.map(M => fc.has(M.id) ? `<p class="pkc feito"><span>✓ ${esc(M.nome)} <small>já concluída hoje</small></span></p>`
    : `<label class="pkc"><input type="checkbox" value="${esc(M.id)}" ${sel.has(M.id) ? "checked" : ""}> <span>${esc(M.nome)} <small>${minDe(M.id)} min</small></span></label>`).join("") + `<div class="hrow"><button class="pri">Salvar</button></div>`;
  el.hidden = false;
  el.querySelector("button.pri").onclick = async () => {
    const v = [...el.querySelectorAll("input:checked")].map(x => x.value); H.setPref(SS.chaveDia(d.dia), v.length ? v : null);
    if (d.dia === today() && v.length) await SS.encerrarSeDivergente(v).catch(() => {});
    pronto();
  };
}

export async function viewInicio(H) {
  const vale = H.tela();
  const { $, esc, MATS, PREF, G2N } = H, plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const algumG2 = [...G2N.values()].some(n => n > 0), mats2 = H.matsLiberadas(), temG2 = mats2.length > 0; // 1.2.4: só matérias com módulo já estudado
  if (!MATS.size) {
    $("view").innerHTML = H.banners() + `<div class="box"><h2>Bem-vindo</h2><p>Nenhuma matéria importada ainda. O aplicativo não traz as atividades dentro dele: elas ficam nos arquivos do seu banco, guardados no seu iCloud.</p><div class="hrow"><button class="pri" id="goMan">Ir para o Gerenciamento</button></div></div>`;
    H.bindBanners(); $("goMan").onclick = () => H.go({ v: "manage", open: "lacunas" }); return;
  }
  let res = { minutos: 0, materias: 0, questoes: 0, ult: new Map(), ultAntes: new Map(), porMat: new Map() }, snap = null;
  try { [res, snap] = await Promise.all([SS.resumoInicio(), SS.lerSessao()]); } catch (e) { /* sem histórico ainda */ }
  // uma sessão aberta sem nenhuma resposta não tem progresso a retomar: some, e o plano do dia continua à vista
  const valida = SS.sessaoValida(snap, Date.now(), today()) && !SS.sessaoVazia(snap);
  if (snap && !valida) SS.apagarSessao().catch(() => {});
  const meta = num(PREF.get("pref:meta"), SS.PADRAO_META, 10, 600), pct = Math.min(100, Math.round(res.minutos / meta * 100)), minDe = minutosDe(PREF);
  // só se o planejador falhar: ordem simples, da matéria estudada há mais tempo para a mais recente
  const ordem = mats2.slice().sort((a, b) => (res.ult.get(a.id) ?? -1e9) - (res.ult.get(b.id) ?? -1e9) || a.nome.localeCompare(b.nome, "pt-BR")), simples = ordem.slice(0, 4);
  // a sugestão usa o MESMO planejador da sessão (somente leitura) e desconta o que já foi estudado hoje, por qualquer caminho
  let sug = null, cen = null;
  if (temG2) try { const p = await montarPlano(H, 1, res); sug = p.hoje; cen = p.cen; } catch (e) { sug = null; cen = null; }
  const usaSug = !!(sug && sug.itens.length), concl = new Set(sug ? sug.feitas.filter(f => f.estado === "concluido").map(f => f.id) : []);
  const adicional = ids => !!(sug && (sug.voluntario || ids.every(id => concl.has(id))));
  let h = H.banners({ backup: false });
  h += `<section class="hoje"><p class="hl">Hoje</p><p class="hn"><b>${res.minutos}</b> min · ${plural(res.materias, "matéria", "matérias")}</p><div class="hbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Meta do dia"><i style="width:${pct}%"></i></div><p class="hs">${pct >= 100 ? "Meta do dia concluída. Bom trabalho! Continuar é opcional." : sug && sug.voluntario && sug.restante > 0 && sug.restante < 5 ? `Faltam ${sug.restante} min para a meta. Continuar é opcional.` : sug && sug.completo ? "Plano de hoje concluído. Bom trabalho! Continuar é opcional." : `Meta: ${meta} min`}</p>${sug ? feitasHTML(sug.feitas, esc) : ""}`;
  if (valida) {
    const ms = [...new Set(snap.blocos.map(b => b.materia).filter(m => m !== "*"))].map(m => (MATS.get(m) || {}).nome).filter(Boolean);
    h += `<button class="qprim" id="hCont">Continuar sessão</button><p class="hs">Sessão aberta: ${esc(ms.join(" · ") || "Treino livre")} · ${plural(SS.respondidas(snap), "questão feita", "questões feitas")}</p>`;
  }
  if (temG2) {
    const semNada = cen && !usaSug;
    h += `${semNada ? "" : `<button class="${valida ? "sec" : "qprim"}" id="hGo">${valida ? "Começar pelo plano de hoje" : sug && sug.voluntario ? "Continuar estudando" : "Estudar agora"}</button>`}<button class="${semNada && !valida ? "qprim" : "sec"}" id="hPick">Escolher matérias</button>`;
  }
  h += `</section>`;
  h += H.bannerBackup().replace('class="banner info"', 'class="banner info discreto"');  // aviso de backup: discreto, abaixo do cartão Hoje
  h += teoriaInicio(H);
  if (temG2) {
    const feitoPlano = sug && sug.feitas.length > 0;
    const tit = !sug ? "Sugestão para hoje" : sug.voluntario ? "Se quiser continuar" : sug.personalizado ? "Seu plano para hoje" : feitoPlano ? "Ainda no plano de hoje" : "Sugestão para hoje";
    const ed = sug ? `<div class="hrow hdia"><button class="sec" id="hDia">Personalizar o dia</button>${sug.personalizado ? `<button class="sec" data-auto="${sug.dia}">Voltar ao automático</button>` : ""}</div><div class="box dped" id="hDped" hidden></div>` : "";
    const pers = sug && sug.personalizado ? `<p class="hs">Personalizado por você.</p>` : "";
    if (usaSug) h += `<div class="hjl"><p class="hl">${tit} · ${sug.minutos} min</p>${pers}${sug.itens.map(it => cartaoMateria(it, H)).join("")}${avisoMeta(sug, esc)}<p class="hs">É só uma sugestão: você escolhe o que estudar. Ela vem do mesmo plano da sessão, que pode se ajustar durante o estudo, conforme suas respostas.</p>${ed}</div>`;
    else if (cen) h += `<div class="hjl"><p class="hl">${tit}</p>${pers}<p class="hs">${sug.completo ? "Você concluiu o que estava previsto. Se quiser mais, escolha uma matéria: é estudo adicional." : "Nada pede revisão agora. Se quiser, escolha uma matéria para praticar."}</p>${ed}</div>`;
    else h += `<div class="hjl"><p class="hl">${tit}</p><div class="chipl">${simples.map(M => `<span class="chip2">${esc(M.nome)} <em>${minDe(M.id)} min</em></span>`).join("")}</div><p class="hs">É só uma sugestão: você escolhe o que estudar.</p></div>`;
  }
  if (!algumG2) h += `<div class="box acolhe"><h2>Seu novo plano está a caminho</h2><p>As atividades reformuladas ainda não chegaram ao aplicativo. Enquanto isso, você pode praticar à vontade com as atividades do sistema anterior no treino livre: nada do que você fizer ali muda sua agenda.</p></div>`;
  h += `<div class="box" id="pk" hidden></div>`;
  const antigas = [...MATS.values()].map(M => [M, (H.ACTIVE.get(M.id) || new Set()).size]).filter(x => x[1] > 0);
  if (antigas.length) h += `<details class="box" id="dAnt" ${!algumG2 ? "open" : ""}><summary>Treino livre · sistema anterior</summary><p class="hint">Atividades antigas ficam só aqui, sem memória nova e sem agenda.</p><div class="mats">${antigas.map(([M, n]) => `<button class="mat" data-m="${esc(M.id)}"><span class="mn">${esc(M.nome)}</span><span class="ms"><span><b>${n}</b> atividades</span></span></button>`).join("")}</div><div class="hrow"><button id="hAnt">Todas juntas, embaralhadas</button></div></details>`;
  if (!vale()) return;
  $("view").innerHTML = h; H.bindBanners(); ligarTeoria(H, () => viewInicio(H));
  const q = s => $("view").querySelector(s), blocos = L => blocosDe(L, minDe), opc = { ordem, minDe, cen, concl, adicional };
  if (q("#hCont")) q("#hCont").onclick = () => H.retomarSessao(snap);
  if (q("#hGo")) q("#hGo").onclick = () => H.iniciarSessao({ modo: "tempo", adicional: !!(sug && sug.voluntario), blocos: usaSug ? blocos(sug.itens) : simples.map(M => ({ materia: M.id, minutos: minDe(M.id) })) });
  $("view").querySelectorAll("[data-go]").forEach(b => b.onclick = () => { const it = sug.itens.find(x => x.id === b.dataset.go); H.iniciarSessao({ modo: "tempo", adicional: sug.voluntario, blocos: blocos([it]) }); });
  $("view").querySelectorAll("[data-pers]").forEach(b => b.onclick = () => { const it = sug.itens.find(x => x.id === b.dataset.pers); const bx = $("pk"); if (bx) bx.hidden = true; painel(H, opc, { materia: it.id, modulos: it.modulos.map(m => m.id), minutos: it.minutos }); });
  ligarDia(H, $("view"), () => viewInicio(H));
  if (q("#hDia")) q("#hDia").onclick = () => editorDia(H, $("hDped"), sug, mats2, () => viewInicio(H));
  if (q("#hPick")) q("#hPick").onclick = () => painel(H, opc);
  $("view").querySelectorAll(".mat").forEach(b => b.onclick = () => H.go({ v: "mat", m: b.dataset.m }));
  if (q("#hAnt")) q("#hAnt").onclick = () => H.go({ v: "multi", ids: antigas.map(x => x[0].id), modo: "free" });
}


/** Módulos de uma matéria com recomendações individuais (somente leitura; o mesmo plano da sessão). `sel`: módulos marcados (padrão: todos). */
function listaModulos(H, cen, m, minDe, sel) {
  const { esc } = H, Mt = H.MATS.get(m), c = cen.get(m), { ctx, plano } = SS.planejarMateria(c, minDe(m)), est = SS.estadoModulos(ctx, plano);
  const nomes = new Map((Mt.modulos || []).map(x => [x.id, x.nome])), ids = [...est.keys()].sort((a, b) => (est.get(b).plano ? 1 : 0) - (est.get(a).plano ? 1 : 0) || (a < b ? -1 : 1));
  if (!ids.length) return "<p class='hint'>Sem módulos.</p>";
  const nRec = ids.filter(i => est.get(i).plano).length;
  return `<div class="mtools"><button type="button" class="sec" data-sel="rec"${nRec ? "" : " hidden"}>Só os recomendados</button><button type="button" class="sec" data-sel="todos">Todos</button></div>` + ids.map(id => {
    const e = est.get(id), rec = !!e.plano, ind = e.indic.filter(k => k !== "hoje");
    return `<div class="mrow${rec ? " rec" : ""}" data-rec="${rec ? 1 : 0}"><label class="pkc"><input type="checkbox" class="pkmod" value="${esc(id)}" ${!sel || sel.has(id) ? "checked" : ""}> <span class="mtx"><b>${rec ? "★ " : ""}Módulo ${esc(id)} · ${esc(nomes.get(id) || "")}</b>${rec ? `<small class="mrec">${esc(SS.MOTIVOS.hoje)}${e.plano.comece ? ` · <span class="aqui">Comece por aqui</span>` : ""}</small>` : ""}${parteDeTemaAlto(Mt._mods.get(id) && Mt._mods.get(id).incidencia) ? PARTE : ""}<span class="mchs">${chips(ind, esc, rec ? 2 : 3)}</span>${datasMod(e) ? `<small class="mdt">${esc(datasMod(e))}</small>` : ""}</span>${incMeter(e.inc, esc)}</label>
      <details class="ming"><summary>Por quê?</summary>${e.indic.map(k => `<p class="hint">• ${esc(SS.MOTIVOS[k])}: ${esc(EXPLICA[k])}</p>`).join("") || `<p class="hint">Nada em destaque neste módulo.</p>`}<details class="ming"><summary>Incidência na VUNESP</summary>${incHTML(Mt._mods.get(id) && Mt._mods.get(id).incidencia, esc, m)}</details></details></div>`;
  }).join("");
}
function bindModulos(div) {
  div.querySelectorAll("[data-sel]").forEach(b => b.onclick = () => div.querySelectorAll(".mrow").forEach(r => { r.querySelector(".pkmod").checked = b.dataset.sel === "todos" || r.dataset.rec === "1"; }));
}

/** Treino livre e sequência completa também só usam módulos já estudados. */
const atividadesLivres = async (H, { materia: m, modulos }) => {
  const Mt = H.MATS.get(m), set = modulos && new Set(modulos), modDe = l => (Mt._ass.get(l.assunto) || {}).modulo;
  return (await DB.getAll("lacunas", "materia", m)).filter(l => SS.apresentavel(l) && (!Mt._ass.has(l.assunto) || H.liberado(m + ":" + modDe(l))) && (!set || set.has(modDe(l))));
};
/** Painel "Escolher matérias": modo, matérias, minutos ou questões, módulos. Seleção sempre manual. */
function painel(H, { ordem, minDe, cen, concl, adicional }, pre) {
  const { $, esc, PREF } = H, box = $("pk"); if (!box.hidden) { box.hidden = true; return; }
  let seqTodas = PREF.get("pref:seqTodas") === true, modo = PREF.get("pref:modoSessao") || "tempo"; if (!MODOS.some(m => m[0] === modo)) modo = "tempo";
  const desenhar = () => {
    box.innerHTML = `<h2>Escolher matérias</h2><div class="seg" role="group" aria-label="Forma de estudar">${MODOS.map(([v, n]) => `<button data-v="${v}" aria-pressed="${modo === v}" class="${modo === v ? "on" : ""}">${n}</button>`).join("")}</div><p class="hint">${esc(MODOS.find(m => m[0] === modo)[2])}</p>${modo === "sequencial" ? `<div class="seg" role="group" aria-label="Quais atividades"><button data-q="ineditas" aria-pressed="${!seqTodas}" class="${!seqTodas ? "on" : ""}">Só as inéditas</button><button data-q="todas" aria-pressed="${seqTodas}" class="${seqTodas ? "on" : ""}">Todas do módulo<br><small>treino livre: não muda memória nem agenda</small></button></div>` : ""}
    <div class="pkl">${ordem.map(M => `<div class="pkm" data-m="${esc(M.id)}"><label class="pkc"><input type="checkbox" class="pkx"> <span>${esc(M.nome)}${concl.has(M.id) ? ` <small class="jah">✓ concluída hoje</small>` : ""}</span></label>${modo === "tempo" || modo === "quantidade" ? `<span class="pkn"><input class="pkv" type="number" inputmode="numeric" min="1" max="${modo === "tempo" ? 180 : 200}" value="${modo === "tempo" ? minDe(M.id) : 10}" aria-label="${modo === "tempo" ? "Minutos" : "Questões"} em ${esc(M.nome)}"> ${modo === "tempo" ? "min" : "questões"}</span>` : ""}<button class="pkb" type="button">Módulos</button><div class="pkmods" hidden></div></div>`).join("")}</div>
    <p class="hint" id="pkErro" role="alert" hidden></p><div class="hrow"><button class="qprim" id="pkGo">Começar</button></div>`;
    box.querySelectorAll(".seg button").forEach(b => b.onclick = () => { modo = b.dataset.v; H.setPref("pref:modoSessao", modo); desenhar(); });
    box.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { seqTodas = b.dataset.q === "todas"; H.setPref("pref:seqTodas", seqTodas); desenhar(); });
    box.querySelectorAll(".pkb").forEach(b => b.onclick = async () => {
      const row = b.closest(".pkm"), div = row.querySelector(".pkmods"), m = row.dataset.m;
      if (!div.hidden) { div.hidden = true; return; }
      if (!div.dataset.pronto) {
        if (cen && cen.has(m)) { div.innerHTML = listaModulos(H, cen, m, minDe, pre && pre.materia === m ? new Set(pre.modulos) : null); bindModulos(div); }
        else {
          const Mt = H.MATS.get(m), ids = new Set((await DB.getAll("lacunas", "materia", m)).filter(SS.apresentavel).map(l => (Mt._ass.get(l.assunto) || {}).modulo));
          div.innerHTML = (Mt.modulos || []).filter(x => ids.has(x.id) && H.liberado(m + ":" + x.id)).map(x => `<label class="pkc"><input type="checkbox" class="pkmod" value="${esc(x.id)}" checked> <span>Módulo ${esc(x.id)} · ${esc(x.nome)}</span></label>`).join("") || "<p class='hint'>Sem módulos.</p>";
        }
        div.dataset.pronto = 1;
      }
      div.hidden = false;
    });
    box.querySelector("#pkGo").onclick = comecar;
    if (pre) { // vindo do cartão da sugestão: matéria, tempo e módulos já marcados (o clique lê `pre`, então só depois ele é esquecido)
      const row = box.querySelector(`.pkm[data-m="${pre.materia}"]`), v = row && row.querySelector(".pkv");
      if (v && modo === "tempo") v.value = v.dataset.sug = pre.minutos;
      if (row) { row.querySelector(".pkx").checked = true; row.querySelector(".pkb").click(); }
      pre = null;
    }
  };
  async function comecar() {
    const erro = t => { const e = box.querySelector("#pkErro"); e.textContent = t; e.hidden = false; };
    const sel = [...box.querySelectorAll(".pkm")].filter(r => r.querySelector(".pkx").checked).map(r => {
      const mods = [...r.querySelectorAll(".pkmod")], marc = mods.filter(x => x.checked).map(x => x.value);
      return { materia: r.dataset.m, modulos: mods.length && marc.length < mods.length ? marc : null, vazio: mods.length > 0 && !marc.length, v: r.querySelector(".pkv") ? num(r.querySelector(".pkv").value, modo === "tempo" ? 15 : 10, 1, modo === "tempo" ? 180 : 200) : 0, sug: r.querySelector(".pkv") && +r.querySelector(".pkv").dataset.sug };
    });
    if (!sel.length) return erro("Marque pelo menos uma matéria.");
    if (sel.some(x => x.vazio)) return erro("Marque pelo menos um módulo nas matérias com módulos abertos.");
    // não mudam o tempo padrão da matéria: estudo adicional de uma já concluída (o bloco de hoje continua concluído) e o tempo que só veio da sugestão
    if (modo === "tempo") sel.forEach(x => { if (!concl.has(x.materia) && x.v !== x.sug) H.setPref("pref:min:" + x.materia, x.v); });
    if (modo === "livre") {
      const todas = []; for (const x of sel) todas.push(...await atividadesLivres(H, x));
      if (!todas.length) return erro("Não há atividades nesta seleção.");
      return H.iniciarSessao({ modo: "livre", blocos: [{ materia: "*", fila: SS.listaLivre(todas, Date.now()) }] });
    }
    if (modo === "sequencial" && seqTodas) {
      const todas = []; for (const x of sel) todas.push(...SS.listaOrdenada(await atividadesLivres(H, x), H.MATS.get(x.materia)));
      if (!todas.length) return erro("Não há atividades nesta seleção.");
      return H.iniciarSessao({ modo: "livre", ordenado: true, blocos: [{ materia: "*", fila: todas }] });
    }
    H.iniciarSessao({ modo, adicional: adicional(sel.map(x => x.materia)), blocos: sel.map(x => ({ materia: x.materia, modulos: x.modulos, minutos: modo === "tempo" ? x.v : null, qtd: modo === "quantidade" ? x.v : null })) });
  }
  desenhar(); box.hidden = false; box.scrollIntoView({ behavior: "smooth", block: "start" });
}
