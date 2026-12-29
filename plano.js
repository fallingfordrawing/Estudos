// plano.js — planejador das sessões (Etapa 4.3). Decide o que entra em cada sessão de uma matéria.
// Funções puras: sem DOM, sem banco e sem relógio próprio. As mesmas funções rodam no app e no simulador.
// Todos os números de PADRAO são [EXPERIMENTAL] até a aprovação dos resultados da 4.3.
import * as M from "./memoria.js";

export const PADRAO = Object.freeze({
  ret: { alta: 0.9, media: 0.85, baixa: 0.8 },         // retenção-alvo por relevância (aprovada como inicial em 18/12/2026)
  pesoRel: { alta: 1, media: 0.7, baixa: 0.35 },
  pesoInc: { alta: 1.15, media: 1, baixa: 0.9 },       // inferência usa metade do efeito; sem dado = 1
  garantia: { alta: 21, media: 35, baixa: 60 },        // dias de atraso DEPOIS do vencimento (decisão A)
  fracGarantia: 0.3,                                   // teto de tempo para garantias na sessão
  cotas: { normal: [0.5, 0.3, 0.2], d30: [0.3, 0.4, 0.3], d7: [0.1, 0.4, 0.5] }, // recentes, manutenção, dificuldades
  diasRecente: 7, horizonteNec: 45, janelaAlfa: 30, alfaMin: 0.5, formaNecessidade: "mista",
  dLim: 8, janelaLapsos: 30,                           // pool de dificuldades
  limiteSemana: 3, baixaErros: 3, baixaIntervaloMin: 7, // limites de frequência (por núcleo)
  reforcoLapsos: 2, reforcoSMax: 7, reforcoEspaco: 2, reforcoSemana: 4, // 1.2.2: dificuldade persistente (≥ 2 lapsos em 30 dias e memória ainda frágil) volta em dias alternados, até 4×/semana
  fracCapacidade: 0.8, semanasPrevisao: 4, pFalhaNova: 0.3, // porta de entrada das novas
  novasMaxBloco: 20,                                   // 1.2.2: no máximo ~20 conhecimentos novos por bloco de 15 min (matérias de questões rápidas)
  fracFolga: 1.0,                                      // sessão que acabaria cedo: novas extras até 100% da capacidade prevista
  pisoNovasRecentes: 0.35,                             // reserva flexível às novas da semana (sobra redistribuída)
  fracCobertura: 0.3,                                  // parte das novas reservada a núcleos antigos nunca vistos
  pisoCobertura: 0.15,                                 // 1.2.4: ~15% do bloco para núcleos antigos nunca vistos, além das novas da semana (era 8%, e as da semana o ocupavam inteiro)
  pesoProva: { 1: 2, 2: 1.5, 3: 1.4, 4: 1.15, 5: 1 },
  expDens: 0.5, limDens: [0.5, 2],                     // 1.2.4: peso do tema por conhecimento (percentual do tema ÷ nº de conhecimentos que o cobrem), suavizado
  fimAltaAntes: 7,                                     // 1.2.4: relevância alta nunca apresentada, de teoria mais antiga, entra até 7 dias antes (as demais param nos 14)
  fimNovasAntes: 14, pNova: 0.3, adiantarDias: 2, adiantarFracao: 0.66, tamRef: 0, // 1.2.2: só adianta revisão que já cumpriu ~2/3 do intervalo
  fracNovasMedia: 0.2,                                 // parte das novas reservada à relevância média (aprovado: 20%), medida na semana
  novasFolgaReta: true,                                // reta final: sobra de tempo também para novas de relevância alta (aprovado)
  diasConsolidacao: 1                                  // na véspera: nenhuma nova, só consolidação
});
const REL = ["alta", "media", "baixa"];
const rank = r => Math.max(REL.indexOf(r || "media"), 0);
/** Relevância que falta ou é desconhecida vale "media". */
export const relDe = n => REL.includes(n.rel) ? n.rel : "media";
/** Quanto uma questão deste tamanho demora em relação à típica da matéria (0,75 a 1,6). O mesmo fator normaliza os tempos medidos e estima o custo. */
export const fatorTam = (tam, ref) => ref && tam ? Math.min(Math.max(tam / ref, 0.75), 1.6) : 1;
export const retencaoDe = (n, P = PADRAO) => P.ret[relDe(n)];

// Período das cotas pela distância até a data-limite (véspera da prova)
export function periodo(dia, limite) {
  if (limite == null) return "normal";
  const d = limite - dia;
  return d < 7 ? "d7" : d < 30 ? "d30" : "normal";
}
// 1.2.4: `dens` (sessao.densidades) compara, na mesma matéria, quanto cada conhecimento "rende" na prova: um tema de 10% com 20 conhecimentos vale mais por questão que um de 10% com 100.
// Sem percentual (Português, Atualidades, tema sem levantamento), vale o nível, como antes.
export const pesoInc = (n, P) => {
  if (n.dens != null) return Math.min(P.limDens[1], Math.max(P.limDens[0], Math.pow(n.dens, P.expDens)));
  const w = n.inc ? P.pesoInc[n.inc] ?? 1 : 1;
  return n.incNat === "inferencia" ? 1 + (w - 1) / 2 : w;
};
/** 1.2.11: como a Vunesp já cobrou o conhecimento (data.js › cobranca.nivel). Ordena o conteúdo NOVO dentro da mesma relevância; não entra nas revisões, na escolha da matéria nem nos limites. MANUAL_TECNICO §16. */
export const pesoProva = (n, P) => P.pesoProva[n.prova] ?? 1;
export const pesoNova = (n, P) => pesoInc(n, P) * pesoProva(n, P);
// Urgência: combina R de hoje com R num alvo (véspera, limitada ao horizonte). Atraso maior → R menor → urgência maior.
export function necessidade(n, dia, limite, P = PADRAO) {
  const est = n.est; if (!est) return 0;
  const rh = M.rNoDia(est, dia);
  const alvo = limite != null && limite > dia ? Math.min(limite, dia + P.horizonteNec) : dia + P.horizonteNec;
  const ra = M.rNoDia(est, alvo);
  if (P.formaNecessidade === "horizonte") return limite != null ? 1 - ra : 1 - rh;
  let a = 1;
  if (limite != null) { const d = limite - dia; if (d < P.janelaAlfa) a = P.alfaMin + (1 - P.alfaMin) * Math.max(d, 0) / P.janelaAlfa; }
  return a * (1 - rh) + (1 - a) * (1 - ra);
}
export const prioridade = (n, dia, limite, P = PADRAO) =>
  (n.est ? necessidade(n, dia, limite, P) : P.pNova) * P.pesoRel[relDe(n)] * pesoInc(n, P);

export const recente = (n, dia, P) => n.teoria != null && dia - n.teoria >= 0 && dia - n.teoria <= P.diasRecente;
export function dificil(n, dia, P) {
  const e = n.est; if (!e) return false;
  return M.lapsosNaJanela(e, dia, P.janelaLapsos) >= 2 || e.nota === 1 || e.D >= P.dLim;
}
// Dificuldade persistente: errou de novo em ≥ 2 dias diferentes (30 dias) e a memória continua frágil. Vale para relevância alta e média.
export const persistente = (n, dia, P = PADRAO) => !!n.est && relDe(n) !== "baixa" && M.lapsosNaJanela(n.est, dia, P.janelaLapsos) >= P.reforcoLapsos && n.est.S < P.reforcoSMax;
// Limites de frequência por núcleo (valem para todas as versões juntas)
export function bloqueado(n, dia, P = PADRAO) {
  if (n.ultDia === dia) return "hoje";
  // 1.2.2: em vez de três dias seguidos e depois uma pausa longa, a dificuldade persistente volta em dias alternados
  if (persistente(n, dia, P)) return n.ultDia != null && dia - n.ultDia < P.reforcoEspaco ? "espaco" : (n.dias7 || 0) >= P.reforcoSemana ? "semana" : null;
  if ((n.dias7 || 0) >= P.limiteSemana) return "semana";
  if (relDe(n) === "baixa" && n.est && M.lapsosNaJanela(n.est, dia, 60) >= P.baixaErros && dia - n.ultDia < P.baixaIntervaloMin) return "baixa";
  return null;
}

// Respostas esperadas por semana de uma atividade nova (inclui a 1ª apresentação), por retenção
const cachePerfil = new Map();
export function perfilNova(ret, P = PADRAO, espera = 0) {
  const ch = ret + "|" + P.semanasPrevisao + "|" + P.pFalhaNova + "|" + espera;
  if (cachePerfil.has(ch)) return cachePerfil.get(ch);
  const sem = P.semanasPrevisao, out = new Array(sem).fill(0), H = sem * 7;
  const rec = (est, d, w, prof) => {
    if (d >= H || w < 1e-3 || prof > 10) return;
    out[Math.floor(d / 7)] += w;
    const pf = est ? 1 - M.rNoDia(est, d) : P.pFalhaNova;
    const ok = M.responder(est, 3, d, { ret }), er = M.responder(est, 1, d, { ret });
    rec(ok, ok.prox + espera, w * (1 - pf), prof + 1); rec(er, er.prox + espera, w * pf, prof + 1);
  };
  rec(null, 0, 1, 0);
  cachePerfil.set(ch, out);
  return out;
}
// Respostas esperadas por semana dos núcleos já vistos (caminho de acertos + custo médio dos erros)
// espera: dias médios entre o vencimento e a próxima sessão da matéria (matérias escolhidas poucas vezes por semana revisam com atraso)
const CARGA = new WeakMap();
export function previsaoCarga(nucleos, dia, P = PADRAO, semanas = P.semanasPrevisao, espera = 0) {
  const out = new Array(semanas).fill(0), H = semanas * 7;
  for (const n of nucleos) {
    let est = n.est; if (!est) continue;
    const ret = retencaoDe(n, P), chave = `${dia}|${semanas}|${espera}|${ret}`, g = CARGA.get(est); // a conta de cada memória só se refaz quando ela muda (replanejamento e projeção)
    if (g && g.chave === chave) { for (let i = 0; i < semanas; i++) out[i] += g.v[i]; continue; }
    const v = new Array(semanas).fill(0), est0 = est;
    let d = Math.max(est.prox + espera, dia), passos = 0;
    while (d < dia + H && passos++ < 8) {
      const w = Math.floor((d - dia) / 7);
      v[w] += 1;
      const pf = 1 - M.rNoDia(est, d);
      v[w] += pf * 0.4; if (w + 1 < semanas) v[w + 1] += pf * 0.3; // reaprendizagem depois de um erro
      est = M.responder(est, 3, d, { ret }); d = est.prox + espera;
    }
    CARGA.set(est0, { chave, v }); for (let i = 0; i < semanas; i++) out[i] += v[i];
  }
  return out;
}
// Porta de entrada: quantas novas cabem por semana sem passar de fracCapacidade da capacidade real
export function portaNovas(ctx, ativos, P, frac = P.fracCapacidade) {
  const cap = (ctx.minutosBloco || ctx.minutos) * 60 * Math.max(ctx.sessoesSemana, 0.25); // capacidade = bloco inteiro; ctx.minutos é só o que resta num replanejamento
  let sem = P.semanasPrevisao;
  if (ctx.limite != null) sem = Math.max(1, Math.min(sem, Math.ceil((ctx.limite - ctx.dia + 1) / 7)));
  const espera = Math.round(Math.max(0, 7 / Math.max(ctx.sessoesSemana, 0.25) - 1) / 2);
  const carga = previsaoCarga(ativos, ctx.dia, P, sem, espera);
  const ret = ativos.length ? ativos.reduce((s, n) => s + retencaoDe(n, P), 0) / ativos.length : P.ret.media;
  const perf = perfilNova(Math.round(ret * 100) / 100, P, espera);
  // pico (1ª semana) e média (semanas acumuladas): Σ carga + N·Σ perfil ≤ fração da capacidade acumulada
  // na previsão semanal usa o tempo típico (mediana); o percentil conservador fica para montar a sessão
  const sr = ctx.segMedio || ctx.segResp;
  let novas = Infinity, sc = 0, sp = 0;
  for (let w = 0; w < sem; w++) { sc += carga[w]; sp += perf[w]; novas = Math.min(novas, (frac * cap * (w + 1) - sc * sr) / (sp * sr)); }
  const novasSemana = Math.max(0, Math.floor(novas));
  const hoje = ctx.novasHoje || 0; // já apresentadas hoje nesta matéria: descontadas da parte desta sessão (a carga prevista já as inclui na semana)
  return { novasSemana, novasSessao: Math.max(0, Math.round((novasSemana + hoje) / Math.max(ctx.sessoesSemana, 1)) - hoje), carga, cap };
}

// 1.2.2: conteúdo antigo nunca visto reveza entre os módulos, dentro de cada relevância: primeiro o módulo com a menor fração já apresentada, ponderada pela incidência.
// Antes, um módulo inteiro era esgotado antes de o seguinte começar, e alguns nunca começavam.
function porModulo(lista, ativos, P) {
  const mods = new Map(), id = n => relDe(n) + "|" + n.mod;
  for (const n of ativos) { let x = mods.get(id(n)); if (!x) mods.set(id(n), x = { tot: 0, vis: 0 }); x.tot++; if (n.est) x.vis++; }
  const vez = new Map(lista.map(x => { const q = mods.get(id(x.n)); return [x, ++q.vis / q.tot / pesoNova(x.n, P)]; }));
  return lista.slice().sort((a, b) => rank(a.n.rel) - rank(b.n.rel) || vez.get(a) - vez.get(b)); // empates seguem a ordem anterior
}

// Reserva uma fração das novas para a relevância média, contada na semana (não só na sessão) e arredondada ao mais próximo:
// com 10%, a 1ª nova de média entra por volta da 5ª nova da semana e depois a cada ~10. Sem alta disponível, a média segue normalmente.
function intercalar(lista, frac, feitas = { alta: 0, media: 0 }) {
  const alta = lista.filter(x => relDe(x.n) === "alta"), media = lista.filter(x => relDe(x.n) === "media"), resto = lista.filter(x => relDe(x.n) === "baixa");
  const out = []; let a = 0, m = 0;
  const tot0 = (feitas.alta || 0) + (feitas.media || 0), m0 = feitas.media || 0;
  while (a < alta.length || m < media.length) {
    const vez = m0 + m + 1 <= Math.floor(frac * (tot0 + out.length + 1) + 0.5);
    if (m < media.length && (a >= alta.length || vez)) out.push(media[m++]); else out.push(alta[a++]);
  }
  return out.concat(resto);
}

/**
 * Monta uma sessão de uma matéria.
 * ctx = { dia, minutos (o que resta), minutosBloco (bloco inteiro; opcional), novasHoje e novasBloco (opcionais), segResp (percentil 75), segMedio (mediana; opcional), sessoesSemana, novasSemana: {alta, media} (opcional), limite (véspera ou null), usoSemana: {rec, man, dif} (segundos nos últimos 6 dias),
 *         params, nucleos: [{k, rel, inc, incNat, mod, ordem, teoria, est, ultDia, dias7, tam, versoes: [{u, ultDia, ordem}], atu}] }
 * Devolve { itens: [{u, k, pool, tipo}], seg, porta, info }.
 */
export function planejarSessao(ctx) {
  const P = { ...PADRAO, ...(ctx.params || {}) };
  const { dia, limite } = ctx, B = ctx.minutos * 60, seg = ctx.segResp;
  const custo = n => seg * fatorTam(n.tam, P.tamRef);
  const per = periodo(dia, limite), q = P.cotas[per];
  const ativos = ctx.nucleos;
  const porta = portaNovas(ctx, ativos, P);
  const fimNovas = limite != null && dia > limite - P.fimNovasAntes;
  const consolidacao = limite != null && limite - dia < P.diasConsolidacao;
  const c = { rec: [], man: [], dif: [], gar: [], adi: [], novRec: [], novCob: [] };
  let bloq = 0, nunca = 0;
  for (const n of ativos) {
    if (!n.est) nunca++;
    if (bloqueado(n, dia, P)) { bloq++; continue; }
    const rel = relDe(n), pr = prioridade(n, dia, limite, P);
    if (!n.est) {
      if (consolidacao) continue;
      if (recente(n, dia, P)) { if (!fimNovas || rel !== "baixa" || n.atu) c.novRec.push({ n, pr }); }
      else if (!fimNovas || (rel === "alta" && dia <= limite - P.fimAltaAntes)) c.novCob.push({ n, pr });
      continue;
    }
    if (dia < n.est.prox) {
      // adiantar: revisões próximas; na reta final (30 dias), também o que chegaria à véspera abaixo da retenção-alvo
      const reta = limite != null && limite - dia < P.janelaAlfa && n.ultDia != null && dia - n.ultDia >= 3 && M.rNoDia(n.est, limite) < retencaoDe(n, P);
      const maduro = n.est.prox - dia <= P.adiantarDias && dia - n.est.ultima >= P.adiantarFracao * (n.est.prox - n.est.ultima);
      if (maduro || reta) c.adi.push({ n, pr: reta ? necessidade(n, limite, limite, P) * P.pesoRel[rel] * pesoInc(n, P) : pr });
      continue;
    }
    if (dia - n.est.prox > P.garantia[rel]) { c.gar.push({ n, pr }); continue; }
    if (recente(n, dia, P)) c.rec.push({ n, pr });
    else if (dificil(n, dia, P) && !(per === "d7" && rel === "baixa")) c.dif.push({ n, pr });
    else c.man.push({ n, pr });
  }
  const porPr = (a, b) => b.pr - a.pr || rank(a.n.rel) - rank(b.n.rel) || M.rNoDia(a.n.est, dia) - M.rNoDia(b.n.est, dia)
    || (a.n.ultDia ?? -1e9) - (b.n.ultDia ?? -1e9) || (a.n.ordem ?? 0) - (b.n.ordem ?? 0) || (a.n.k < b.n.k ? -1 : 1);
  // novas (decisão C): relevância → peso do tema por conhecimento (1.2.4) → teoria mais recente → ordem pedagógica
  for (const l of [c.novRec, c.novCob]) for (const x of l) { x.rk = rank(x.n.rel); x.pi = pesoNova(x.n, P); }
  const chN = x => x.rk ?? rank(x.n.rel), piN = x => x.pi ?? pesoNova(x.n, P);
  const porNova = (a, b) => chN(a) - chN(b) || piN(b) - piN(a) || (b.n.teoria ?? -1e9) - (a.n.teoria ?? -1e9) || (a.n.ordem ?? 0) - (b.n.ordem ?? 0) || (a.n.k < b.n.k ? -1 : 1);
  for (const l of ["rec", "man", "dif", "gar", "adi"]) { c[l].sort(porPr); for (const x of c[l]) x.pool = l; }
  for (const x of c.novRec) x.pool = "rec"; for (const x of c.novCob) x.pool = "man";
  c.novRec.sort(porNova); c.novCob = porModulo(c.novCob.sort(porNova), ativos, P);
  if (P.fracNovasMedia > 0) {
    const fs = ctx.novasSemana || { alta: 0, media: 0 }; // novas já apresentadas na matéria nos últimos 6 dias
    c.novRec = intercalar(c.novRec, P.fracNovasMedia, fs); c.novCob = intercalar(c.novCob, P.fracNovasMedia, fs);
  }
  // quantas novas: porta (repartida entre recentes e cobertura) + piso para as da semana
  let nCob = Math.min(c.novCob.length, Math.ceil(porta.novasSessao * P.fracCobertura));
  let nRec = Math.min(c.novRec.length, porta.novasSessao - nCob);
  nCob = Math.min(c.novCob.length, porta.novasSessao - nRec);
  // 1.2.4: cada piso desconta só as novas do próprio tipo já vistas hoje. Antes, a cada replanejamento da sessão (5 respostas) as da semana gastavam a parte do conteúdo antigo
  const hojeRec = ctx.novasHojeRec ?? ctx.novasHoje ?? 0, hojeCob = ctx.novasHojeRec == null ? hojeRec : (ctx.novasHoje || 0) - ctx.novasHojeRec;
  const piso = Math.max(0, Math.min(Math.floor(P.pisoNovasRecentes * B / seg), Math.floor(P.pisoNovasRecentes * (ctx.minutosBloco || ctx.minutos) * 60 / seg) - hojeRec));
  nRec = Math.max(nRec, Math.min(piso, c.novRec.length));
  const pisoCob = Math.min(c.novCob.length, Math.max(0, Math.min(Math.round(P.pisoCobertura * B / seg), Math.round(P.pisoCobertura * (ctx.minutosBloco || ctx.minutos) * 60 / seg) - hojeCob)));
  nCob = Math.max(nCob, pisoCob);
  const maxNovas = Math.max(0, Math.ceil(P.novasMaxBloco * Math.max(ctx.minutosBloco || ctx.minutos, 5) / 15) - (ctx.novasBloco || 0));
  const escolhidos = [], usados = new Set(); let t = 0;
  const nNovas = () => escolhidos.filter(e => e.tipo === "nova").length;
  const pega = (x, pool, tipo, teto) => {
    if (usados.has(x.n.k) || (tipo === "nova" && nNovas() >= maxNovas)) return false; const cs = custo(x.n);
    if (t + cs > teto + 1e-9) return false;
    usados.add(x.n.k); t += cs; escolhidos.push({ n: x.n, pool, tipo }); return true;
  };
  // (1) garantias de retorno, com teto
  for (const x of c.gar) pega(x, "gar", "rev", B * P.fracGarantia);
  // (2) cotas por tempo, medidas na semana (usoSemana) e não só nesta sessão
  const u = ctx.usoSemana || { rec: 0, man: 0, dif: 0 }, tot = B + u.rec + u.man + u.dif;
  const alvo = { rec: Math.max(0, q[0] * tot - u.rec), man: Math.max(0, q[1] * tot - u.man), dif: Math.max(0, q[2] * tot - u.dif) };
  const somaAlvo = alvo.rec + alvo.man + alvo.dif || 1;
  const filas = {
    rec: [...c.rec, ...c.novRec.slice(0, nRec).map(x => (x.nova = 1, x))].sort((a, b) => b.pr - a.pr),
    man: [...c.man, ...c.novCob.slice(0, nCob).map(x => (x.nova = 1, x))].sort((a, b) => b.pr - a.pr),
    dif: c.dif
  };
  // as novas da semana dentro do piso vêm antes das revisões menos urgentes do pool de recentes
  const tetoPiso = t + B * P.pisoNovasRecentes;
  for (const x of c.novRec.slice(0, Math.min(piso, c.novRec.length))) pega(x, "rec", "nova", tetoPiso);
  const tetoCob = t + B * P.pisoCobertura + seg; for (const x of c.novCob.slice(0, pisoCob)) pega(x, "man", "nova", tetoCob);
  const livre = B - t;
  for (const pool of ["rec", "dif", "man"]) {
    const teto = Math.min(B, t + livre * alvo[pool] / somaAlvo);
    for (const x of filas[pool]) { if (t >= teto) break; pega(x, pool, x.nova ? "nova" : "rev", teto); }
  }
  // (3) sobra: o que restou de todos os pools por prioridade; depois, adiantar revisões próximas
  const resto = [...filas.rec, ...filas.man, ...filas.dif, ...c.gar].filter(x => !usados.has(x.n.k)).sort((a, b) => b.pr - a.pr);
  for (const x of resto) pega(x, x.pool, x.nova ? "nova" : "rev", B);
  // (4) folga: se a sessão acabaria cedo, mais novas, desde que a carga prevista não passe de fracFolga da capacidade
  if (B - t > seg && !consolidacao && (!fimNovas || P.novasFolgaReta)) {
    const extra = Math.max(0, portaNovas(ctx, ativos, P, P.fracFolga).novasSemana - nNovas());
    let k = 0;
    const cand = fimNovas ? ativos.filter(n => !n.est && relDe(n) === "alta" && !usados.has(n.k) && !bloqueado(n, dia, P)).map(n => ({ n, pool: "man" }))
      : [...c.novRec, ...c.novCob].filter(x => !usados.has(x.n.k));
    for (const x of cand.sort(porNova)) { if (k >= extra) break; if (pega(x, x.pool, "nova", B)) k++; }
  }
  for (const x of c.adi) pega(x, "adi", "rev", B);
  // ordem na sessão: novas espalhadas entre as revisões; uma versão por núcleo (a mostrada há mais tempo)
  const rev = escolhidos.filter(e => e.tipo !== "nova"), nov = escolhidos.filter(e => e.tipo === "nova");
  const seq = []; const passo = nov.length ? (rev.length + nov.length) / nov.length : 1;
  let iN = 0, iR = 0;
  for (let i = 0; i < escolhidos.length; i++) {
    if (iN < nov.length && (iR >= rev.length || i >= Math.floor(iN * passo + passo / 2))) seq.push(nov[iN++]); else seq.push(rev[iR++]);
  }
  const itens = seq.map(e => {
    const v = (e.n.versoes || [{ u: e.n.k }]).slice().sort((a, b) => (a.ultDia ?? -1e9) - (b.ultDia ?? -1e9) || (a.ordem ?? 0) - (b.ordem ?? 0))[0];
    return { u: v.u, k: e.n.k, pool: e.pool, tipo: e.tipo };
  });
  const garFora = c.gar.filter(x => !usados.has(x.n.k)).length;
  return { itens, seg: t, porta, info: { periodo: per, bloqueados: bloq, nuncaVistos: nunca, garantiasForaDaSessao: garFora,
    vencidosForaDaSessao: [...c.rec, ...c.man, ...c.dif].filter(x => !usados.has(x.n.k)).length, fimNovas, consolidacao } };
}

/**
 * Estimativa de cobertura até a data-limite (usada pelos testes e pelo simulador; o Plano usa projecao.js): quantos núcleos nunca vistos cabem, por relevância.
 * Devolve { cabem, nunca: {alta, media, baixa}, cobertura: fração estimada (0–1) dos de relevância alta+média }.
 */
export function estimarCobertura(ctx) {
  const P = { ...PADRAO, ...(ctx.params || {}) };
  const ativos = ctx.nucleos;
  const nunca = { alta: 0, media: 0, baixa: 0 }; for (const n of ativos) if (!n.est) nunca[relDe(n)]++;
  if (ctx.limite == null) return { cabem: null, nunca, cobertura: null };
  const semanas = Math.max(0, (ctx.limite - P.fimNovasAntes - ctx.dia) / 7);
  const porta = portaNovas(ctx, ativos, P);
  const cabem = Math.floor(porta.novasSemana * semanas);
  const rel = nunca.alta + nunca.media;
  return { cabem, nunca, cobertura: rel ? Math.min(1, cabem / rel) : 1 };
}

/* ---------- 1.2.2: necessidade de cada MATÉRIA (qual estudar hoje) ----------
   A soma das prioridades ÷ minutos favorecia matérias de questões rápidas e conteúdo novo (cada nova vale 0,30; uma revisão no vencimento, 0,10).
   Aqui cada critério vai de 0 a 1, medido em TEMPO de estudo, e tem peso máximo próprio: nenhum domina os demais. Não muda memória, agenda nem o que entra na sessão. */
export const PESOS_MATERIA = Object.freeze({ revisao: 0.3, prova: 0.3, volta: 0.2, dificuldade: 0.15, recente: 0.05 });
export const REF_MATERIA = Object.freeze({ risco: 0.3, volta: 7, provaRef: 2.8e-4, fatiaLivre: 1.5, fragilMin: 8 });
// 1.2.4: Matemática e Raciocínio Lógico entram com as questões da prova de 2025.
// Questões por matéria na última prova (2025), confirmadas pela previsão do professor (MAPEAMENTO_VUNESP §1). Matéria fora da lista: peso neutro.
export const QUESTOES_PROVA = Object.freeze({ lp: 16, info: 9, adm: 6, pp: 5, pc: 5, dc: 5, ncgj: 5, penal: 4, atu: 2.5, pcd: 1.5, mat: 4, rl: 7 }); // Atualidades e Estatuto da PCD dividem 4 questões: 2 a 3 + 1 a 2
export const QUESTOES_PADRAO = 5;
// Parte das questões que a memorização consegue decidir. Português: 147 das 306 questões do banco tratam de tópico gramatical identificável (≈ 0,5; o resto é interpretação e uso).
// Matemática e Raciocínio Lógico: sem medida ainda; 0,3 é HIPÓTESE declarada (fórmulas, propriedades e reconhecimento; o cálculo é treinado fora do app). As demais: 1.
export const TREINAVEL = Object.freeze({ lp: 0.5, mat: 0.3, rl: 0.3 });
/** Questões da matéria na prova e quantas delas estão ao alcance do app. */
export const questoesDe = id => QUESTOES_PROVA[id] ?? QUESTOES_PADRAO;
export const questoesApp = id => questoesDe(id) * (TREINAVEL[id] ?? 1);
/** o: {valor: questões da prova que o conteúdo rende (SS.valorProva), fatia: tempo recente ÷ fatia da prova (fatiaTempo), ultima: dia da última prática ou null, minutos: bloco}. Devolve {score, partes, n}. */
export function avaliarMateria(ctx, o = {}) {
  const P = { ...PADRAO, ...(ctx.params || {}) }, R = REF_MATERIA, { dia } = ctx, B = (o.minutos || 15) * 60, seg = ctx.segMedio || ctx.segResp;
  const peso = n => P.pesoRel[relDe(n)] * pesoInc(n, P), cl = x => Math.max(0, Math.min(1, x));
  const n = { vencidos: 0, dificeis: 0, persistentes: 0, recentes: 0, nunca: 0, vistos: 0, frageis: 0, diasParada: o.ultima == null ? null : dia - o.ultima };
  let rev = 0, dif = 0; const mods = new Map();
  for (const x of ctx.nucleos) {
    const rc = recente(x, dia, P); let m = null;
    if (rc) { m = mods.get(x.mod); if (!m) mods.set(x.mod, m = { tot: 0, falta: 0, novo: 1 - (dia - x.teoria) / (P.diasRecente + 1) }); m.tot += peso(x); }
    if (!x.est) { if (relDe(x) !== "baixa") n.nunca++; if (rc) { n.recentes++; m.falta += peso(x); } continue; }
    n.vistos++; const dc = dificil(x, dia, P), pe = persistente(x, dia, P); if (dc) n.frageis++; if (pe) n.persistentes++;
    if (dia < x.est.prox || bloqueado(x, dia, P)) continue;
    n.vencidos++; rev += seg * peso(x) * cl((1 - M.rNoDia(x.est, dia)) / R.risco);
    if (dc) { n.dificeis++; dif += seg * peso(x) * (pe ? 2 : 1); }
    if (rc) { n.recentes++; m.falta += peso(x); }
  }
  const partes = {
    revisao: cl(rev / B),                                            // tempo de revisões em risco que já podem ser feitas ÷ bloco
    dificuldade: (cl(dif / B) + n.frageis / Math.max(n.vistos, R.fragilMin)) / 2, // dificuldades prontas para voltar + parcela do que foi visto que segue frágil
    recente: Math.max(0, ...[...mods.values()].map(m => m.novo * m.falta / m.tot)), // teoria de até 7 dias: quanto mais nova e menos praticada, maior
    volta: n.diasParada == null ? 1 : cl(n.diasParada / R.volta),
    prova: cl((o.valor || 0) / Math.max(ctx.nucleos.length, 1) / seg / R.provaRef) * cl((n.nunca + n.vencidos) * seg / B) * cl(R.fatiaLivre - (o.fatia ?? 1) / 2) }; // questões que o conteúdo disponível costuma render por tempo de estudo, enquanto houver o que praticar; perde força quando a matéria já recebeu bem mais tempo do que a sua fatia da prova
  let score = 0; for (const k in PESOS_MATERIA) score += PESOS_MATERIA[k] * partes[k];
  return { score, partes, n };
}
