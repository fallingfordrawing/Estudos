// estatui.js — Etapa 4.5, refeita na 1.2.2: Estatísticas (só o sistema novo) e resumo da cobertura no Plano, só leitura; Revisão Semanal do Início (1.2.13).
import * as DB from "./db.js";
import * as M from "./memoria.js";
import * as E from "./estatisticas.js";
import { today } from "./srs.js";
import * as SS from "./sessao.js";
import * as MO from "./modulos.js";

const FAIXA = { firme: "Firme", estavel: "Estável", consolidando: "Em consolidação", reforcar: "Para reforçar" };
const IND = { inicial: "dificuldade inicial", esquecimento: "possível esquecimento", confusao: "possível confusão recorrente" };

/** `respostas`: quais ler. As Estatísticas usam todas; o Plano, só as recentes. `lido`: {lacs, mem} que a tela já leu. */
export async function carregar(H, respostas = () => DB.getAll("respostas"), lido = {}) {
  const [rows, lacs, memL, sinal, marc] = await Promise.all([respostas(), lido.lacs || DB.getAll("lacunas", "geracao", 2), lido.mem || DB.getAll("memoria"), DB.getAll("sinalizacoes"), DB.getAllKeys("marcadas")]);
  const lac = new Map(), nuc = [], relK = new Map(), esp = new Set();
  for (const l of lacs) {
    const Mt = H.MATS.get(l.materia), a = Mt && Mt._ass.get(l.assunto);
    lac.set(l.uid, { mod: a ? a.modulo : "", ass: a ? a.nome || l.assunto : l.assunto, ref: l.pagina != null ? "p. " + [].concat(l.pagina).join("–") : null, rel: l.relevancia });
    const k = M.chave(l.materia, l); if (l.relevancia && !relK.has(k)) relK.set(k, l.relevancia);
    if (!a || H.liberado(l.materia + ":" + a.modulo)) nuc.push({ k, materia: l.materia, mod: a ? a.modulo : "" }); else esp.add(l.materia + ":" + a.modulo); // 1.2.4: módulo que espera a teoria não é pendência nem dificuldade
  }
  nuc.forEach(n => { n.rel = relK.get(n.k); });
  return { rows, lac, nuc, mem: new Map(memL.map(r => [r.k, r])), sinal, marc, esp };
}
/** Respostas sem as dos módulos que ainda esperam a teoria (1.2.4). As de atividades que saíram do app ficam: ainda contam para o conhecimento. */
const respLiberadas = D => D.rows.filter(r => { const l = D.lac.get(r.u); return !l || !D.esp.has(materiaDe(r.u) + ":" + l.mod); });
const { plural, materiaDe, nomeModulo } = SS, pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
const barra = (v, t) => `<i style="width:${t ? Math.max(v ? 2 : 0, Math.round(v / t * 100)) : 0}%"></i>`;
/** Barra única com as 4 faixas da memória (um só tom, do mais firme ao mais frágil) sobre o total de apresentados. */
const faixas = f => `<span class="fx" role="img" aria-label="${Object.entries(FAIXA).map(([k, n]) => `${n}: ${f[k]}`).join(", ")}">${Object.keys(FAIXA).map(k => f[k] ? `<i class="fx-${k}" style="flex:${f[k]}"></i>` : "").join("")}</span>`;
const legenda = f => `<ul class="fxl">${Object.entries(FAIXA).map(([k, n]) => `<li><i class="fx-${k}"></i>${n} <b>${f[k]}</b></li>`).join("")}</ul>`;

function cartaoEvolucao(D, hoje) {
  const j = E.janela(hoje), sem = E.resumo(D.rows, j), acu = E.resumo(D.rows), ev = E.evolucao(D.rows, hoje), rec = E.recuperados(D.rows, j).length, dom = [...D.mem.values()].filter(e => M.dominada(e)).length;
  const diasMes = new Set(D.rows.filter(r => E.REG(r.md) && r.d >= hoje - 29).map(r => r.d)).size, mx = Math.max(1, ...ev.pontos.map(p => p.vistos)), ult = ev.pontos.length - 1;
  const rot = p => SS.fmtDia(p.ate), cada = ev.pontos.length > 8 ? 2 : 1;
  const graf = ev.pontos.length > 1 ? `<h3>Conhecimentos ao longo do tempo</h3><ul class="fxl"><li><i class="c-ok"></i>acertou com segurança na última vez</li><li><i class="c-vis"></i>apresentado, ainda em aprendizagem</li></ul>
    <div class="cols" role="img" aria-label="Conhecimentos apresentados: de ${ev.pontos[0].vistos} para ${ev.pontos[ult].vistos}. Com acerto seguro na última vez: de ${ev.pontos[0].lembrados} para ${ev.pontos[ult].lembrados}.">${ev.pontos.map((p, i) => `<div title="${rot(p)}: ${p.lembrados} de ${p.vistos}"><b>${i === ult || i === 0 ? p.vistos : ""}</b><span style="height:${Math.round(p.vistos / mx * 110)}px"><i style="height:${p.vistos ? p.lembrados / p.vistos * 100 : 0}%"></i></span><small>${(ult - i) % cada === 0 ? rot(p) : ""}</small></div>`).join("")}</div>
    <details class="ming"><summary>Ver os números</summary><table class="rep"><tr><th>${ev.passo === 1 ? "Dia" : "Semana até"}</th><th class="n">Respostas</th><th class="n">Apresentados</th><th class="n">Acerto seguro</th></tr>${ev.pontos.map(p => `<tr><td>${rot(p)}</td><td class="n">${p.resp}</td><td class="n">${p.vistos}</td><td class="n">${p.lembrados}</td></tr>`).join("")}</table></details>` : "";
  const tipo = (n, k) => `<tr><td>${n}</td><td class="n">${sem[k]}</td><td class="n">${acu[k]}</td></tr>`;
  return `<div class="box"><h2>Minha evolução</h2><p><b>Últimos 7 dias:</b> ${plural(sem.dias, "dia", "dias")} de estudo · ${Math.round(sem.ms / 60000)} min · ${plural(sem.resp, "resposta", "respostas")}. Nos últimos 30: ${plural(diasMes, "dia", "dias")} de estudo.</p>
  ${acu.resp ? `<div class="duo"><p><b>${pct(ev.primeiro.ok, ev.primeiro.n)}</b><span>de acerto no primeiro contato</span><small>${ev.primeiro.ok} de ${ev.primeiro.n}</small></p>${ev.revisao.n ? `<p><b>${pct(ev.revisao.ok, ev.revisao.n)}</b><span>de acerto nas revisões</span><small>${ev.revisao.ok} de ${ev.revisao.n}</small></p>` : ""}</div>` : ""}
  ${graf}${rec || dom ? `<p>${rec ? `<b>${rec}</b> ${rec === 1 ? "conhecimento recuperado" : "conhecimentos recuperados"} nesta semana (antes havia erro; em outro dia, acerto sem dúvida).` : ""}${dom ? ` <b>${dom}</b> ${dom === 1 ? "já é dominado" : "já são dominados"}.` : ""}</p>` : ""}
  ${acu.resp || acu.livre ? `<details class="ming"><summary>Respostas por tipo</summary><table class="rep"><tr><th></th><th class="n">7 dias</th><th class="n">Total</th></tr>${tipo("Acertos seguros", "normais")}${tipo("Acertos com dúvida", "duvidas")}${tipo("Chutes", "chutes")}${tipo("Erros", "erros")}${tipo("Total", "resp")}</table>${acu.livre ? `<p class="hint">Treino livre e repescagem: ${acu.livre} (fora destes números).</p>` : ""}</details><p class="hint">Acerto = certo, sem dúvida nem chute.</p>` : `<p class="hint">Os números aparecem depois das primeiras respostas.</p>`}</div>`;
}
/* ---------- 1.2.13: Revisão Semanal (sábado e domingo, no Início; substitui “O que pede atenção” e “Conhecimentos que valem uma releitura”) ---------- */
/** {v, sab, mods, pers, feitos}: escolhida na primeira abertura do fim de semana e mantida até domingo. Vai no backup. Só guarda a lista e as marcas de releitura: nada de memória ou agenda. */
export const REVISAO = "pref:revisaoSemanal";
const daSemana = (g, sab) => g && g.v === 1 && g.sab === sab && [g.mods, g.pers, g.feitos].every(Array.isArray) ? g : null;
async function escolherRevisao(H, cen, sab, hoje) {
  const B = cen && [...cen.values()].map(c => c.base), D = await carregar(H, undefined, B ? { lacs: B.flatMap(b => b.lacs), mem: B.flatMap(b => [...b.mem.values()]) } : {}); // atividades e memória já vêm do Início
  const idsDe = (id, nome) => ((H.MATS.get(materiaDe(id)) || {}).assuntos || []).filter(t => t.modulo === MO.moduloDaChave(id) && (t.nome || t.id) === nome).map(t => t.id);
  const mods = E.prioritarios(respLiberadas(D), D.lac, hoje).map(x => ({ id: x.id, resp: x.resp, dias: x.dias, umDia: x.umDia, indicios: x.indicios, assuntos: x.assuntos.map(a => ({ ass: a.ass, ids: idsDe(x.id, a.ass), paginas: a.paginas })) }));
  const pers = E.persistentes(D.nuc, D.mem, D.rows, hoje).map(x => ({ k: x.k, u: x.u, materia: x.materia, mod: x.mod, dias: x.dias, ref: (D.lac.get(x.u) || {}).ref || null }));
  return { v: 1, sab, mods, pers, feitos: [] };
}
const paginas = L => L.map(p => p.replace(/^p\. /, "")).sort((a, b) => parseInt(a) - parseInt(b)).join(", ");
/** Questões só dos assuntos indicados: o mesmo planejador da sessão; se ele não tiver nada para agora (revisões ainda no intervalo), treino livre do que já foi visto, que não muda memória nem agenda. */
function questoesDe(c, x) {
  const as = new Set(x.assuntos.flatMap(a => a.ids)); if (!c || !as.size) return null;
  const n = SS.planejar(c.base, Object.assign({}, c.o, { assuntos: as, minutos: SS.PADRAO_MIN, minutosBloco: SS.PADRAO_MIN })).plano.itens.length;
  if (n) return { n, cfg: { modo: "tempo", blocos: [{ materia: materiaDe(x.id), minutos: SS.PADRAO_MIN, modulos: [MO.moduloDaChave(x.id)], assuntos: [...as] }] } };
  const ja = new Set(), L = c.base.lacs.filter(l => { const k = M.chave(l.materia, l); return as.has(l.assunto) && c.base.mem.has(k) && !ja.has(k) && ja.add(k); });
  return L.length ? { n: L.length, livre: true, cfg: { modo: "livre", blocos: [{ materia: "*", fila: SS.listaLivre(L, Date.now()) }] } } : null;
}
/** Quadro do Início no fim de semana. cen e rows: o que o Início já leu (planejador e respostas recentes). Devolve {html, ligar} ou null (dia de semana, ou nenhum módulo liberado). */
export async function revisaoSemanal(H, cen, rows, adicional) {
  const { esc, fmt, PREF } = H, hoje = today(), sab = E.sabadoDe(hoje); if (sab == null) return null;
  let g = daSemana(PREF.get(REVISAO), sab);
  if (!g) { const x = await escolherRevisao(H, cen, sab, hoje); g = daSemana(PREF.get(REVISAO), sab) || x; if (g === x && (x.mods.length || x.pers.length)) H.setPref(REVISAO, x); } // lista vazia não é guardada: ela aparece assim que houver indícios suficientes
  const mods = g.mods.filter(x => H.MATS.has(materiaDe(x.id)) && H.liberado(x.id)), [txt, mem] = await Promise.all([DB.getMany("lacunas", g.pers.map(x => x.u)), DB.getMany("memoria", g.pers.map(x => x.k))]), dr = E.diasRecentes(rows, hoje);
  const pers = g.pers.map((x, i) => ({ x, l: txt[i], e: mem[i] })).filter(({ x, l }) => l && H.MATS.has(x.materia) && (!x.mod || H.liberado(x.materia + ":" + x.mod)));
  const titulo = (m, mod) => { const Mt = H.MATS.get(m); return `${esc(Mt.nome)} · ${esc(mod)} ${esc(nomeModulo(Mt, mod))}`; };
  if (!mods.length && !pers.length) return { html: `<div class="box" id="rsem"><h2>Revisão Semanal</h2><p class="hint">Ainda não há indícios suficientes para recomendar uma releitura. Siga o plano de hoje normalmente.</p></div>`, ligar() {} };
  const chaves = [], marca = k => { chaves.push(k); return `<input type="checkbox" data-rs="${esc(k)}" ${g.feitos.includes(k) ? "checked" : ""}`; }, qs = mods.map(x => questoesDe(cen && cen.get(materiaDe(x.id)), x));
  const blocos = mods.map((x, i) => { const q = qs[i], tipos = x.indicios.map(t => IND[t]); // sem indício de erro: a dificuldade veio de dúvidas, chutes ou erros isolados
    return `<section class="rsm"><h3>${titulo(materiaDe(x.id), MO.moduloDaChave(x.id))}</h3><p class="rst">${esc((tipos.join(", ") || "respostas ainda inseguras").replace(/^./, c => c.toUpperCase()))}</p>
    ${x.assuntos.map(a => `<label class="pkc">${marca("a:" + x.id + "|" + a.ass)}><span>${esc(a.ass)}<small>${a.paginas.length ? `Apostila, p. ${esc(paginas(a.paginas))}` : "Página não informada: procure o assunto no módulo"}</small></span></label>`).join("")}
    <details class="ming"><summary>Por que este módulo</summary><p class="hint">${plural(x.resp, "resposta", "respostas")} em ${plural(x.dias, "dia", "dias")}.${x.umDia ? " Houve bastante dificuldade logo no primeiro contato; a recorrência só pode ser avaliada com mais dias." : ""} ${x.indicios.map(t => E.ORIENTACAO[t]).join(" ")} São indícios para orientar a revisão, não conclusões.</p></details>
    ${q ? `<div class="hrow"><button class="sec" data-rsq="${i}">${q.livre ? "Treinar" : "Praticar"} estes assuntos<small>${q.livre ? `${plural(q.n, "questão", "questões")} · treino livre: a revisão deles ainda está no intervalo` : `até ${SS.PADRAO_MIN} min · cerca de ${plural(q.n, "questão", "questões")}`}</small></button></div>` : ""}</section>`; }).join("");
  const itens = pers.map(({ x, l, e }) => { const v = e ? E.voltaEm(e, l.relevancia, dr.get(x.k), hoje) : null, en = (l.enunciado || "").replace(/_{2,}/g, "…").replace(/\*\*/g, "");
    return `<div class="rsp"><label class="pkc">${marca("k:" + x.k)} aria-label="${esc("Já reli: " + en)}"></label><details class="pers"><summary>${esc(en)}<small>${titulo(x.materia, x.mod)}</small></summary><p><b>Resposta:</b> ${fmt(l.resposta || "")}</p>${l.explicacao ? `<p>${fmt(l.explicacao)}</p>` : ""}<p class="hint">${x.ref ? `Apostila, ${esc(x.ref)}. ` : ""}Difícil em ${x.dias} dias diferentes.${v == null ? "" : v <= hoje ? " Já pode voltar na próxima sessão da matéria." : ` Pode voltar a partir de ${SS.fmtDia(v)}: o intervalo ajuda a fixar mais do que repetir em seguida.`}</p></details></div>`; }).join("");
  const feitas = () => chaves.filter(k => g.feitos.includes(k)).length, conta = () => { const n = feitas(); return n === chaves.length ? "✓ concluída" : `${n} de ${chaves.length}`; };
  return {
    html: `<details class="box" id="rsem" ${feitas() < chaves.length ? "open" : ""}><summary><span>Revisão Semanal<small>Fim de semana de ${SS.fmtDia(sab)} e ${SS.fmtDia(sab + 1)}</small></span><em id="rsN" role="status">${conta()}</em></summary>
    <p class="hint">Releituras para marcar no seu ritmo, até domingo. No próximo fim de semana vem uma lista nova. Marcar não muda sua memória nem seu plano.</p>${blocos}
    ${itens ? `<h3 class="rsh">Dificuldades recorrentes</h3><p class="hint">Voltaram a ser difíceis em dias diferentes. Toque para reler a explicação.</p>${itens}` : ""}</details>`,
    ligar(el) {
      el.querySelectorAll("[data-rs]").forEach(c => c.onchange = () => {
        const k = c.dataset.rs, a = daSemana(PREF.get(REVISAO), sab) || g; g = Object.assign({}, a, { feitos: a.feitos.filter(z => z !== k).concat(c.checked ? [k] : []) });
        H.setPref(REVISAO, g); el.querySelector("#rsN").textContent = conta();
      });
      el.querySelectorAll("[data-rsq]").forEach(b => b.onclick = () => { const q = qs[+b.dataset.rsq]; H.iniciarSessao(Object.assign({ adicional: !q.livre && adicional([q.cfg.blocos[0].materia]) }, q.cfg)); });
    }
  };
}
function cartaoMemoria(H, D, hoje) {
  const { esc } = H, por = E.porMateria(D.nuc, D.mem, respLiberadas(D), D.lac, hoje); if (!por.size) return `<div class="box"><h2>Cobertura e memória estimada</h2><p>${D.esp.size ? "Nenhum módulo liberado ainda. Registre a teoria estudada na aba Módulos." : "O sistema novo ainda não tem atividades neste aparelho."}</p></div>`;
  const T = { total: 0, vistos: 0, firme: 0, estavel: 0, consolidando: 0, reforcar: 0 }; for (const p of por.values()) { T.total += p.total; T.vistos += p.vistos; for (const k in FAIXA) T[k] += p.faixas[k]; }
  const cont = p => p.resp ? `${p.normais} ${p.normais === 1 ? "acerto" : "acertos"} em ${plural(p.resp, "resposta", "respostas")}` : "ainda sem respostas";
  const lin = [...por].map(([m, p]) => { const Mt = H.MATS.get(m), ord = new Map(((Mt && Mt.modulos) || []).map((x, i) => [x.id, i]));
    return `<details class="pmat"><summary><span><b>${esc(Mt ? Mt.nome : m)}</b><em>${p.vistos} de ${p.total}</em></span>${p.vistos >= 5 ? faixas(p.faixas) : ""}<small>${cont(p)}</small></summary>${[...p.mods].sort((a, b) => (ord.get(a[0]) ?? 99) - (ord.get(b[0]) ?? 99)).map(([id, y]) => `<div class="pmod"><p><b>${esc(id)}</b> ${esc(nomeModulo(Mt, id))}<em>${y.vistos} de ${y.total}</em></p>${y.vistos >= 5 ? faixas(y.faixas) : ""}<small>${cont(y)}${y.resp ? `${y.duvidas ? ` · ${plural(y.duvidas, "dúvida", "dúvidas")}` : ""}${y.chutes ? ` · ${plural(y.chutes, "chute", "chutes")}` : ""}${y.erros ? ` · ${plural(y.erros, "erro", "erros")}` : ""}` : ""}</small></div>`).join("")}</details>`; }).join("");
  return `<div class="box"><h2>Cobertura e memória estimada</h2><p><b>${T.vistos}</b> de ${T.total} conhecimentos já apresentados. Destes, quanto você provavelmente lembra hoje:</p>${T.vistos ? faixas(T) + legenda(T) : ""}<p class="hint">É uma estimativa, não uma certeza nem uma previsão de nota. Conta núcleos únicos: versões do mesmo conhecimento contam uma vez.${D.esp.size ? ` Só entram os módulos que você já estudou; ${plural(D.esp.size, "outro aguarda", "outros aguardam")} a teoria.` : ""}</p><h3>Por matéria e módulo</h3><p class="hint">Quantos conhecimentos já foram apresentados; a barra mostra quanto você lembra deles (a partir de 5).</p>${lin}</div>`;
}
function cartaoRevisoes(D, hoje) {
  const a = E.agenda(D.nuc, D.mem, D.rows, hoje); if (!D.nuc.length) return "";
  const mx = Math.max(1, ...a.dias.map(x => x.n));
  return `<div class="box"><h2>Suas revisões</h2><p>Revisões disponíveis hoje: <b>${a.agora}</b>. Não é preciso zerar: o plano escolhe as mais importantes para o seu tempo, e as outras esperam.</p>
  <h3>Chegam nos próximos dias</h3><div class="bars">${a.dias.map((x, i) => `<div><span>${i === 0 ? "amanhã" : SS.fmtDia(x.d)}</span>${barra(x.n, mx)}<b>${x.n}</b></div>`).join("")}</div>${a.depois ? `<p class="hint">Mais adiante: ${a.depois}.</p>` : ""}<p class="hint">Conta o que você já viu e muda conforme as respostas.</p></div>`;
}
export function viewEstat(H, D) {
  const hoje = today();
  return cartaoEvolucao(D, hoje) + cartaoMemoria(H, D, hoje) + cartaoRevisoes(D, hoje)
    + `<div class="box"><h2>Relatório para o Claude</h2><p class="hint">Gerado só neste aparelho, sem enunciados. Você decide se envia.</p><div class="hrow"><button id="btRelat">Gerar relatório</button></div></div>`;
}
export function ligar(D) {
  const bt = document.getElementById("btRelat");
  if (bt) bt.onclick = () => {
    const rel = E.relatorio(D.rows, D.lac, D.sinal, D.marc, today()), blob = new Blob([JSON.stringify(rel)], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "relatorio-" + new Date().toISOString().slice(0, 10) + ".json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
/** Plano: o que já foi apresentado, por matéria, sem cobrança. A estimativa até a prova fica na projeção (1.2.3): a anterior somava o tempo de cada matéria em separado e prometia mais do que cabia. */
export async function planoCobertura(H, vale, lacs) {
  const D = await carregar(H, SS.lerRecentes, { lacs }), hoje = today(), cob = E.cobertura(D.nuc, D.mem, hoje), mats = Object.keys(cob), pend = E.semRevisao(D.rows, mats, E.janela(hoje));
  const lin = [], rel = new Map(D.nuc.map(n => [n.k, n]));
  for (const m of mats) {
    const Mt = H.MATS.get(m), falta = [...rel.values()].filter(n => n.materia === m && n.rel !== "baixa" && !D.mem.get(n.k)).length;
    const det = `<p class="hint">${falta ? `${falta} de relevância alta ou média ainda não ${falta === 1 ? "apresentado" : "apresentados"}. Para estimar quanto cabe até a prova, use “Simular outras disponibilidades até a prova”.` : "Todos os de relevância alta e média já foram apresentados."}</p>`;
    lin.push(`<details><summary>${H.esc(Mt ? Mt.nome : m)}: ${cob[m].total - cob[m].nunca} de ${cob[m].total} núcleos apresentados</summary>${det}</details>`);
  }
  const el = document.createElement("div"); el.className = "box";
  el.innerHTML = `<h2>Conteúdo já apresentado</h2>${lin.join("") || `<p>${D.esp.size ? "Nenhum módulo liberado ainda." : "O sistema novo ainda não tem atividades neste aparelho."}</p>`}${D.esp.size && lin.length ? `<p class="hint">Conta só os módulos cuja teoria você já estudou.</p>` : ""}${pend.length ? `<p class="hint">Sem revisão esta semana: ${pend.map(m => H.esc((H.MATS.get(m) || {}).nome || m)).join(", ")}. Quando quiser.</p>` : ""}`;
  if (vale()) H.$("view").appendChild(el);
}
