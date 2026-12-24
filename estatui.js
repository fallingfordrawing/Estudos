// estatui.js — Etapa 4.5, refeita na 1.2.2: Estatísticas (só o sistema novo) e resumo da cobertura no Plano. Só leitura; nada é calculado no Início.
import * as DB from "./db.js";
import * as M from "./memoria.js";
import * as E from "./estatisticas.js";
import { today } from "./srs.js";
import * as SS from "./sessao.js";
import * as MO from "./modulos.js";

const FAIXA = { firme: "Firme", estavel: "Estável", consolidando: "Em consolidação", reforcar: "Para reforçar" };
const IND = { inicial: "dificuldade inicial", esquecimento: "possível esquecimento", confusao: "possível confusão recorrente" };

/** `respostas`: quais ler. As Estatísticas usam todas; o Plano, só as recentes. */
export async function carregar(H, respostas = () => DB.getAll("respostas")) {
  const [rows, lacs, memL, sinal, marc] = await Promise.all([respostas(), DB.getAll("lacunas", "geracao", 2), DB.getAll("memoria"), DB.getAll("sinalizacoes"), DB.getAllKeys("marcadas")]);
  const lac = new Map(), nuc = [], relK = new Map(), esp = new Set();
  for (const l of lacs) {
    const Mt = H.MATS.get(l.materia), a = Mt && Mt._ass.get(l.assunto);
    lac.set(l.uid, { mod: a ? a.modulo : "", ass: a ? a.nome || l.assunto : l.assunto, ref: l.pagina != null ? "p. " + [].concat(l.pagina).join("–") : null, rel: l.relevancia });
    const k = M.chave(l.materia, l); if (l.relevancia && !relK.has(k)) relK.set(k, l.relevancia);
    if (!a || H.liberado(l.materia + ":" + a.modulo)) nuc.push({ k, materia: l.materia, mod: a ? a.modulo : "" }); else esp.add(l.materia + ":" + a.modulo); // 1.2.4: módulo que espera a teoria não é pendência nem dificuldade
  }
  nuc.forEach(n => { n.rel = relK.get(n.k); });
  return { lacs, rows, lac, nuc, mem: new Map(memL.map(r => [r.k, r])), sinal, marc, esp };
}
const { plural, materiaDe } = SS, pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
const barra = (v, t) => `<i style="width:${t ? Math.max(v ? 2 : 0, Math.round(v / t * 100)) : 0}%"></i>`;
/** Barra única com as 4 faixas da memória (um só tom, do mais firme ao mais frágil) sobre o total de apresentados. */
const faixas = f => `<span class="fx" role="img" aria-label="${Object.entries(FAIXA).map(([k, n]) => `${n}: ${f[k]}`).join(", ")}">${Object.keys(FAIXA).map(k => f[k] ? `<i class="fx-${k}" style="flex:${f[k]}"></i>` : "").join("")}</span>`;
const legenda = f => `<ul class="fxl">${Object.entries(FAIXA).map(([k, n]) => `<li><i class="fx-${k}"></i>${n} <b>${f[k]}</b></li>`).join("")}</ul>`;
const nomeMod = (Mt, id) => { const x = Mt && Mt._mods.get(id); return x ? x.nome : ""; };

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
function cartaoAtencao(H, D, hoje, textos, pers) {
  const { esc, fmt } = H, dg = E.diagnostico(D.esp.size ? D.rows.filter(r => { const l = D.lac.get(r.u); return !l || !D.esp.has(materiaDe(r.u) + ":" + l.mod); }) : D.rows, D.lac, hoje);
  const mods = dg.map(x => { const m = materiaDe(x.id), mod = MO.moduloDaChave(x.id), Mt = H.MATS.get(m);
    return `<div class="aten"><h3>${esc(Mt ? Mt.nome : m)} · ${esc(mod)} ${esc(nomeMod(Mt, mod))}</h3><p>${plural(x.resp, "resposta", "respostas")} em ${plural(x.dias, "dia", "dias")}.${x.umDia ? " Houve bastante dificuldade logo no primeiro contato; a recorrência só pode ser avaliada com mais dias." : ""}${x.assuntos.length ? ` Principais assuntos: ${x.assuntos.map(a => `${esc(a.ass)}${a.paginas.length ? " (" + esc(a.paginas.join(", ")) + ")" : ""}`).join("; ")}.` : ""}</p>
    ${x.indicios.length ? `<p class="hint">Indício${x.indicios.length > 1 ? "s" : ""}: ${x.indicios.map(i => IND[i]).join(", ")}. ${x.indicios.map(i => E.ORIENTACAO[i]).join(" ")}</p>` : ""}<button class="sec dgRev" data-m="${esc(m)}" data-mod="${esc(mod)}">Revisar este módulo</button></div>`; }).join("");
  const itens = pers.map((x, i) => { const l = textos[i], Mt = H.MATS.get(x.materia); if (!l) return "";
    return `<details class="pers"><summary>${esc((l.enunciado || "").replace(/_{2,}/g, "…").replace(/\*\*/g, ""))}<small>${esc(Mt ? Mt.nome : x.materia)} · ${esc(x.mod)} ${esc(nomeMod(Mt, x.mod))}</small></summary><p><b>Resposta:</b> ${fmt(l.resposta || "")}</p>${l.explicacao ? `<p>${fmt(l.explicacao)}</p>` : ""}<p class="hint">${(D.lac.get(x.u) || {}).ref ? `Apostila, ${esc(D.lac.get(x.u).ref)}. ` : ""}Difícil em ${x.dias} dias diferentes. ${x.volta <= hoje ? "Já pode voltar na próxima sessão da matéria." : `Pode voltar a partir de ${SS.fmtDia(x.volta)}: o intervalo ajuda a fixar mais do que repetir em seguida.`}</p></details>`; }).join("");
  return `<div class="box"><h2>O que pede atenção</h2>${mods || `<p>Ainda não há respostas suficientes para indicar um módulo. Continue estudando normalmente.</p>`}
  ${itens ? `<h3>Conhecimentos que valem uma releitura</h3><p class="hint">Voltaram a ser difíceis em dias diferentes. Toque para reler a explicação antes da próxima prática.</p>${itens}` : ""}${mods || itens ? `<p class="hint">São indícios para orientar a revisão, não conclusões.</p>` : ""}</div>`;
}
function cartaoMemoria(H, D, hoje) {
  const { esc } = H, por = E.porMateria(D.nuc, D.mem, D.rows.filter(r => { const l = D.lac.get(r.u); return l && !D.esp.has(materiaDe(r.u) + ":" + l.mod); }), D.lac, hoje); if (!por.size) return `<div class="box"><h2>Cobertura e memória estimada</h2><p>${D.esp.size ? "Nenhum módulo liberado ainda. Registre a teoria estudada na aba Módulos." : "O sistema novo ainda não tem atividades neste aparelho."}</p></div>`;
  const T = { total: 0, vistos: 0, firme: 0, estavel: 0, consolidando: 0, reforcar: 0 }; for (const p of por.values()) { T.total += p.total; T.vistos += p.vistos; for (const k in FAIXA) T[k] += p.faixas[k]; }
  const cont = p => p.resp ? `${p.normais} ${p.normais === 1 ? "acerto" : "acertos"} em ${plural(p.resp, "resposta", "respostas")}` : "ainda sem respostas";
  const lin = [...por].map(([m, p]) => { const Mt = H.MATS.get(m), ord = new Map(((Mt && Mt.modulos) || []).map((x, i) => [x.id, i]));
    return `<details class="pmat"><summary><span><b>${esc(Mt ? Mt.nome : m)}</b><em>${p.vistos} de ${p.total}</em></span>${p.vistos >= 5 ? faixas(p.faixas) : ""}<small>${cont(p)}</small></summary>${[...p.mods].sort((a, b) => (ord.get(a[0]) ?? 99) - (ord.get(b[0]) ?? 99)).map(([id, y]) => `<div class="pmod"><p><b>${esc(id)}</b> ${esc(nomeMod(Mt, id))}<em>${y.vistos} de ${y.total}</em></p>${y.vistos >= 5 ? faixas(y.faixas) : ""}<small>${cont(y)}${y.resp ? `${y.duvidas ? ` · ${plural(y.duvidas, "dúvida", "dúvidas")}` : ""}${y.chutes ? ` · ${plural(y.chutes, "chute", "chutes")}` : ""}${y.erros ? ` · ${plural(y.erros, "erro", "erros")}` : ""}` : ""}</small></div>`).join("")}</details>`; }).join("");
  return `<div class="box"><h2>Cobertura e memória estimada</h2><p><b>${T.vistos}</b> de ${T.total} conhecimentos já apresentados. Destes, quanto você provavelmente lembra hoje:</p>${T.vistos ? faixas(T) + legenda(T) : ""}<p class="hint">É uma estimativa, não uma certeza nem uma previsão de nota. Conta núcleos únicos: versões do mesmo conhecimento contam uma vez.${D.esp.size ? ` Só entram os módulos que você já estudou; ${plural(D.esp.size, "outro aguarda", "outros aguardam")} a teoria.` : ""}</p><h3>Por matéria e módulo</h3><p class="hint">Quantos conhecimentos já foram apresentados; a barra mostra quanto você lembra deles (a partir de 5).</p>${lin}</div>`;
}
function cartaoRevisoes(D, hoje) {
  const a = E.agenda(D.nuc, D.mem, D.rows, hoje); if (!D.nuc.length) return "";
  const mx = Math.max(1, ...a.dias.map(x => x.n));
  return `<div class="box"><h2>Suas revisões</h2><p>Revisões disponíveis hoje: <b>${a.agora}</b>. Não é preciso zerar: o plano escolhe as mais importantes para o seu tempo, e as outras esperam.</p>
  <h3>Chegam nos próximos dias</h3><div class="bars">${a.dias.map((x, i) => `<div><span>${i === 0 ? "amanhã" : SS.fmtDia(x.d)}</span>${barra(x.n, mx)}<b>${x.n}</b></div>`).join("")}</div>${a.depois ? `<p class="hint">Mais adiante: ${a.depois}.</p>` : ""}<p class="hint">Conta o que você já viu e muda conforme as respostas.</p></div>`;
}
export async function viewEstat(H, D) {
  const hoje = today(), pers = E.persistentes(D.nuc, D.mem, D.rows, hoje), txt = pers.length ? await DB.getMany("lacunas", pers.map(x => x.u)) : [];
  return cartaoEvolucao(D, hoje) + cartaoAtencao(H, D, hoje, txt, pers) + cartaoMemoria(H, D, hoje) + cartaoRevisoes(D, hoje)
    + `<div class="box"><h2>Relatório para o Claude</h2><p class="hint">Gerado só neste aparelho, sem enunciados. Você decide se envia.</p><div class="hrow"><button id="btRelat">Gerar relatório</button></div></div>`;
}
export function ligar(H, D) {
  document.querySelectorAll(".dgRev").forEach(b => b.onclick = () => H.iniciarSessao({ modo: "tempo", blocos: [{ materia: b.dataset.m, minutos: 15, modulos: [b.dataset.mod] }] }));
  const bt = document.getElementById("btRelat");
  if (bt) bt.onclick = () => {
    const rel = E.relatorio(D.rows, D.lac, D.sinal, D.marc, today()), blob = new Blob([JSON.stringify(rel)], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "relatorio-" + new Date().toISOString().slice(0, 10) + ".json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
/** Plano: o que já foi apresentado, por matéria, sem cobrança. A estimativa até a prova fica na projeção (1.2.3): a anterior somava o tempo de cada matéria em separado e prometia mais do que cabia. */
export async function planoCobertura(H, vale) {
  const D = await carregar(H, SS.lerRecentes), hoje = today(), cob = E.cobertura(D.nuc, D.mem, hoje), mats = Object.keys(cob), pend = E.semRevisao(D.rows, mats, E.janela(hoje));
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
