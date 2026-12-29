// sessao.js — sessões de estudo da Etapa 4.4: contexto do planejador, cronômetro, retomada e gravação atômica.
// A lógica é pura (sem DOM); só carregarBase/gravar* tocam o banco. Os mesmos módulos memoria.js e plano.js da 4.3.
import * as M from "./memoria.js";
import * as P from "./plano.js";
import * as DB from "./db.js";
import { hash, today } from "./srs.js";
import { liberado, materiaDe } from "./modulos.js";
import { listaFixa, apresentavel, ordemGarantida, altId, PLANO_DIA } from "./data.js";
export { apresentavel, altId, materiaDe };

export const CHAVE = "sessao:atual";
export const EXPIRA_MS = 12 * 3600 * 1000;   // sessão aberta há mais de 12 h é encerrada sem prejuízo
export const JANELA = 28;                    // dias de respostas lidos: cobre 7 dias (limites e cotas), 28 dias (frequência e tempo)
export const JURIDICAS = ["ncgj", "penal", "pp", "adm", "pc", "dc", "pcd"];
const CAP_AMOSTRA = 10000;                   // um intervalo sem eventos nunca soma mais de 10 s de uma vez
export const PADRAO_MIN = 15, PADRAO_META = 60;
/** Número digitado ou guardado: inteiro entre min e max; fora disso, o padrão. */
export const num = (v, min, max, padrao) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : padrao; };
export const minutosOk = v => num(v, 5, 180, PADRAO_MIN), metaOk = v => num(v, 10, 600, PADRAO_META);
/** Preferências da pessoa: bloco padrão de cada matéria e meta do dia, em minutos. */
export const minutosDe = PREF => id => minutosOk(PREF.get("pref:min:" + id)), metaDe = PREF => metaOk(PREF.get("pref:meta"));

/* ---------- utilidades ---------- */
export const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const h32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export function rng(semente) {
  let a = h32(String(semente));
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function embaralharDet(arr, semente) {
  const r = rng(semente), a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const inicioDoDiaMs = dia => dia * 86400000 + new Date(dia * 86400000 + 43200000).getTimezoneOffset() * 60000;

/**
 * Alternativas de uma atividade da geração 2 (resposta + 4 erradas).
 * embaralhar !== false: ordem sorteada pela semente (guardada na sessão, para a retomada).
 * embaralhar === false: ordem fixa do arquivo; a resposta entra numa posição estável (hash do id) e
 * "Nenhuma das…"/"Todas as…" ficam por último. [DECISÃO PENDENTE: a especificação não define a posição da resposta.]
 */
export function alternativas(L, semente) {
  const certa = { id: altId(L.resposta), texto: L.resposta, correta: true };
  const outras = (L.opcoes || []).map(t => ({ id: altId(t), texto: t, correta: false }));
  if (!ordemGarantida(L)) return null; // cita letras/posições sem ordem fixa garantida: nunca apresentar
  const fixa = L.embaralhar === false ? listaFixa(L) : null;
  if (fixa) return fixa.map(t => t === L.resposta ? certa : outras.find(o => o.texto === t)); // ordem exatamente a do arquivo
  if (L.embaralhar !== false) return embaralharDet([certa].concat(outras), semente);
  const fim = outras.filter(o => /^(nenhuma|todas)\b/i.test(o.texto)), meio = outras.filter(o => !fim.includes(o));
  meio.splice(h32(String(L.id)) % (meio.length + 1), 0, certa);
  return meio.concat(fim);
}

/* ---------- cronômetro (relógio injetado: testável) ---------- */
export function amostrar(s, agora) {
  if (!s.rodando || s.ult == null) { s.ult = s.rodando ? agora : null; return 0; }
  const dt = Math.max(0, Math.min(agora - s.ult, CAP_AMOSTRA)); s.ult = agora;
  const a = s.atual;
  if (a && dt) { const b = s.blocos[a.bi]; if (b) b.gastoMs += dt; if (a.fase === "c") a.tc += dt; else a.tq += dt; s.totalMs += dt; }
  return dt;
}
export function pausar(s, agora) { amostrar(s, agora); s.rodando = false; s.ult = null; }
export function retomar(s, agora) { if (!s.rodando) { s.rodando = true; s.ult = agora; } }
export const restanteMs = (s, bi) => { const b = s.blocos[bi]; return b && b.orcMs != null ? Math.max(0, b.orcMs - b.gastoMs) : null; };
export const fmtTempo = ms => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

/* ---------- contexto do planejador (idêntico ao do simulador da 4.3) ---------- */
/** Módulo de uma atividade (null se o assunto não existir) e as opções do planejador: as MESMAS na prévia (Início, Plano) e na sessão. */
export const moduloDe = (Mt, l) => { const a = Mt && Mt._ass.get(l.assunto); return a ? a.modulo : null; };
export const opcoesDe = (Mt, limite, nMaterias) => ({ modulos: null, modDe: l => moduloDe(Mt, l), incDe: id => { const x = Mt._mods.get(id); return x && x.incidencia; }, limite, nMaterias });
export async function carregarBase(materia, o = {}) {
  const dia = o.dia ?? today(), desde = Date.now() - JANELA * 86400000;
  const [lacs, mem, resp, est] = await Promise.all([
    o.lacs ? Promise.resolve(o.lacs) : DB.getAll("lacunas", "materia", materia).then(L => L.filter(apresentavel)),
    DB.getAll("memoria", "materia", materia),
    o.resp ? Promise.resolve(o.resp.filter(r => r.t >= desde)) : DB.getAll("respostas", "t", IDBKeyRange.lowerBound(desde)), // o.resp: linhas já lidas (evita reler o log inteiro por matéria)
    DB.getAll("estudos", "materia", materia)]);
  // 1.2.4: lib = módulos liberados pela teoria; paus = teoria retirada pela pessoa (nada do módulo aparece até registrar de novo)
  return { materia, dia, lacs, mem: new Map(mem.map(r => [r.k, r])), resp: resp.filter(r => r.u && materiaDe(r.u) === materia), teoria: new Map(est.map(r => [r.k, r.teoria == null || r.teoria > dia ? null : r.teoria])),
    lib: new Set(est.filter(r => liberado(r, dia)).map(r => r.k)), paus: new Set(est.filter(r => r.situacao === "aguarda").map(r => r.k)) };
}
const eRev = r => M.regular(r.md);

/** 1.2.4: módulo que ainda espera a teoria fica fora de tudo. Um conhecimento já aprendido que uma correção levou para um módulo sem registro continua em revisão (não some em silêncio). */
export const foraDaTeoria = (base, mod, k) => !!base.lib && mod != null && !base.lib.has(base.materia + ":" + mod) && (base.paus.has(base.materia + ":" + mod) || !base.mem.has(k));
/** Peso do tema por conhecimento, relativo à média da matéria (1 = média): Map módulo → valor. Conta TODOS os conhecimentos do app, liberados ou não, para o tamanho do módulo não distorcer. */
const DENS = new WeakMap();
export function densidades(base, o) {
  if (!o.incDe || !o.modDe) return new Map(); let g = DENS.get(base.lacs); if (g && g.f === o.incDe) return g.d;
  const nM = new Map(), ja = new Set(), T = new Map(), de = new Map(); let sp = 0, sn = 0;
  for (const l of base.lacs) { const k = M.chave(base.materia, l); if (ja.has(k)) continue; ja.add(k); const m = o.modDe(l); nM.set(m, (nM.get(m) || 0) + 1); }
  for (const [m, n] of nM) for (const t of ((o.incDe(m) || {}).temas) || []) if (typeof t.pct === "number") { let x = T.get(t.rotulo); if (!x) T.set(t.rotulo, x = { p: t.pct, n: 0, ms: new Set() }); if (!x.ms.has(m)) { x.ms.add(m); x.n += n; } }
  for (const t of T.values()) { sp += t.p; for (const m of t.ms) de.set(m, (de.get(m) || 0) + t.p / t.n); }
  for (const m of de.keys()) sn += nM.get(m);
  for (const [m, v] of de) de.set(m, v / (sp / sn));
  DENS.set(base.lacs, { f: o.incDe, d: de }); return de;
}
const tamDe = (base, l) => { const c = base.tam || (base.tam = new Map()); let t = c.get(l.uid); if (t === undefined) c.set(l.uid, t = (l.enunciado || "").length + (l.resposta || "").length + (l.opcoes || []).join("").length); return t; };
/** Contadores da semana. Garantia e adiantamento usam o tempo da manutenção; as novas de relevância baixa não têm cota. */
const somarUso = (uso, pool, seg) => { const p = pool === "gar" || pool === "adi" ? "man" : pool; if (uso[p] != null) uso[p] += seg; };
const somarNova = (nov, n) => { const rel = P.relDe(n); if (nov[rel] != null) nov[rel]++; };
/** Atualiza o contexto com uma resposta prevista (projeção), como se montarCtx tivesse lido essa resposta. it: item do plano; est: memória depois dela; seg: tempo gasto. */
export function responderNoCtx(ctx, n, it, est, seg) {
  if (!n.est || n.est.ultima !== ctx.dia) n.dias7++;
  n.est = est; n.ultDia = ctx.dia; const v = n.versoes.find(x => x.u === it.u); if (v) v.ultDia = ctx.dia;
  somarUso(ctx.usoSemana, it.pool, seg);
  if (it.tipo === "nova") { ctx.novasHoje++; if (it.pool === "rec") ctx.novasHojeRec++; somarNova(ctx.novasSemana, n); }
}
/** o: {minutos, minutosBloco, limite, modulos:Set|null, assuntos:Set|null (Revisão Semanal), modDe(l), incDe(mod), nMaterias, diasSemana, params}. Tudo é relativo a base.dia (hoje ou um dia da projeção). */
export function montarCtx(base, o) {
  const { materia, dia } = base, jur = JURIDICAS.includes(materia), porK = new Map(), tamU = new Map(), ULT = new Map(), DN = densidades(base, o);
  for (const r of base.resp) if (r.d != null && (ULT.get(r.u) ?? -1e9) < r.d) ULT.set(r.u, r.d);
  for (const l of base.lacs) {
    const mod = o.modDe ? o.modDe(l) : null;
    if (o.modulos && !o.modulos.has(mod) || o.assuntos && !o.assuntos.has(l.assunto)) continue;
    const k = M.chave(materia, l); if (foraDaTeoria(base, mod, k)) continue; const tam = tamDe(base, l);
    tamU.set(l.uid, tam);
    let n = porK.get(k);
    if (!n) {
      const inc = (o.incDe && o.incDe(mod)) || {};
      n = { k, rel: l.relevancia, inc: inc.nivel, incNat: inc.natureza, dens: DN.get(mod) ?? null, mod, ordem: l.ordem ?? 0, teoria: base.teoria.get(materia + ":" + mod) ?? null, est: base.mem.get(k) || null, ultDia: null, dias7: 0, tam: 0, versoes: [], atu: materia === "atu", prova: 5, _v: 0 };
      porK.set(k, n);
    }
    if (!n.rel && l.relevancia) n.rel = l.relevancia;
    if (l.cobranca && l.cobranca.nivel < n.prova) n.prova = l.cobranca.nivel; // vale a cobrança mais forte entre as versões
    n.versoes.push({ u: l.uid, ultDia: ULT.get(l.uid) ?? null, ordem: l.ordem ?? 0 });
    n.ordem = Math.min(n.ordem, l.ordem ?? 0); n.tam += tam; n._v++;
  }
  const nucleos = [...porK.values()];
  for (const n of nucleos) { n.tam = Math.round(n.tam / n._v); delete n._v; n.ultDia = n.est ? n.est.ultima : null; } // só respostas que alteram a memória contam (treino livre e repescagem não)
  const tams = nucleos.map(n => n.tam).sort((a, b) => a - b), tamRef = tams[tams.length >> 1] || 350;
  const d7 = new Map(), diasEstudo = new Set(), nov = { alta: 0, media: 0 }, uso = { rec: 0, man: 0, dif: 0 }; let novasHoje = 0, novasHojeRec = 0; // Rec: da teoria recente; as demais são de conteúdo antigo nunca visto
  for (const r of base.resp) {
    if (!eRev(r) || r.d > dia) continue;
    if (r.md === "nova" && r.d === dia) { novasHoje++; if (r.pl === "rec") novasHojeRec++; }
    diasEstudo.add(r.d);
    if (r.d > dia - 7) {
      if (!d7.has(r.k)) d7.set(r.k, new Set()); d7.get(r.k).add(r.d);
      somarUso(uso, r.pl, ((r.ms || 0) + (r.msc || 0)) / 1000);
      if (r.md === "nova") { const n = porK.get(r.k); if (n) somarNova(nov, n); }
    }
  }
  for (const [k, ds] of d7) { const n = porK.get(k); if (n) n.dias7 = ds.size; }
  const tempos = base.resp.filter(r => eRev(r) && r.ms != null && !r.previsto).slice(-80).map(r => ((r.ms || 0) + (r.msc || 0)) / 1000 / P.fatorTam(tamU.get(r.u), tamRef)).sort((a, b) => a - b);
  const segResp = tempos.length < 10 ? (jur ? 45 : 30) : tempos[Math.floor(tempos.length * 0.75)], segMedio = tempos.length < 10 ? null : tempos[tempos.length >> 1];
  const dias = [...diasEstudo], jan = dias.length ? Math.min(JANELA, dia - Math.min(...dias) + 1) : 0;
  const f = jan ? dias.filter(d => d > dia - jan).length * 7 / jan : 0, nMat = Math.max(o.nMaterias || 1, 1);
  const sessoesSemana = dias.length >= 6 ? Math.max(f, 0.5) : Math.max(0.5, (o.diasSemana || 6) * Math.min(4, nMat) / nMat);
  return { dia, novasSemana: nov, novasHoje, novasHojeRec, novasBloco: o.novasBloco || 0, minutos: o.minutos, minutosBloco: o.minutosBloco, segResp, segMedio, sessoesSemana, limite: o.limite ?? null, usoSemana: uso, params: Object.assign({}, o.params || {}, { tamRef }), nucleos };
}
export function planejar(base, o) { const ctx = montarCtx(base, o); return { ctx, plano: P.planejarSessao(ctx) }; }
const primeiraVersao = n => n.versoes.slice().sort((a, b) => (a.ultDia ?? -1e9) - (b.ultDia ?? -1e9) || a.ordem - b.ordem)[0].u;
/** Estudo sequencial: núcleos ainda não vistos do(s) módulo(s), em ordem pedagógica. */
export function listaSequencial(base, o) {
  return montarCtx(base, o).nucleos.filter(n => !n.est && !P.bloqueado(n, base.dia)).sort((a, b) => a.ordem - b.ordem || (a.k < b.k ? -1 : 1)).map(n => ({ u: primeiraVersao(n), k: n.k, pool: "man", tipo: "nova" }));
}
export const listaLivre = (lacs, semente) => embaralharDet(lacs.map(l => ({ u: l.uid, k: M.chave(materiaDe(l.uid), l), pool: "man", tipo: "livre" })), semente);

/** Todas as atividades do(s) módulo(s) na ordem pedagógica (módulo → assunto → ordem); entram como treino livre (sem memória nem agenda). */
export function listaOrdenada(lacs, Mt) {
  const mi = new Map((Mt.modulos || []).map((m, i) => [m.id, i])), ass = id => (Mt._ass && Mt._ass.get(id)) || {};
  const chave = l => { const x = ass(l.assunto); return [mi.get(x.modulo) ?? 1e6, x.ordem ?? 1e6, l.ordem ?? 0]; };
  return lacs.slice().sort((p, q) => { const a = chave(p), b = chave(q); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return p.id < q.id ? -1 : 1; })
    .map(l => ({ u: l.uid, k: M.chave(materiaDe(l.uid), l), pool: "man", tipo: "livre" }));
}
/** "Mais 15 minutos" (opcional): 15 min no total, divididos entre as matérias da sessão (no máximo 3; mínimo de 5 min cada). Não muda a meta. */
export const EXTRA_MIN = 15;
export function blocosExtra(blocos) {
  const bs = blocos.length > 3 ? blocos.slice(0, 3) : blocos, per = EXTRA_MIN / bs.length;
  return bs.map(b => ({ materia: b.materia, modulos: b.modulos || null, minutos: per }));
}

/* ---------- estado da sessão ---------- */
/** cfg: {modo: tempo|quantidade|sequencial|livre|repescagem, blocos:[{materia, minutos?, qtd?, modulos?:[ids], fila?:[itens]}]} */
export function novaSessao(cfg, agora, dia) {
  return {
    v: 1, id: "s" + agora.toString(36), iniciada: agora, atualizada: agora, dia, modo: cfg.modo, cfg,
    blocos: cfg.blocos.map(b => ({ materia: b.materia, modulos: b.modulos || null, assuntos: b.assuntos || null, orcMs: b.minutos ? Math.round(b.minutos * 60000) : null, blocoMin: b.bloco || b.minutos || null, qtd: b.qtd || null, gastoMs: 0, fila: b.fila ? b.fila.slice() : [], feitas: 0, desdePlano: 0, tempoDesdePlano: 0, replans: 0, segRef: null, planejado: !!b.fila, replanejar: false, fim: false })),
    rr: 0, pos: 0, atual: null, feitas: [], totalMs: 0, rodando: false, ult: null
  };
}
/** Quantas questões desta sessão já foram respondidas (a que está na correção conta: já foi gravada). */
export const respondidas = s => s.feitas.length + (s.atual && s.atual.fase === "c" ? 1 : 0);
/** Sessão aberta sem nenhuma resposta nem alternativa escolhida: não há progresso a retomar (não esconde o plano do dia). */
export const sessaoVazia = s => respondidas(s) === 0 && !(s.atual && s.atual.sel);
/** Depois de personalizar o dia: uma sessão aberta com matéria fora da nova escolha é encerrada (as respostas já estão gravadas). */
export async function encerrarSeDivergente(ids) {
  const s = await lerSessao(); if (!s || s.modo !== "tempo" || !Array.isArray(s.blocos)) return false;
  if (!s.blocos.some(b => !b.fim && !ids.includes(b.materia))) return false;
  await apagarSessao(); return true;
}
/** 1.2.4: a teoria de `ks` mudou. Blocos por tempo, quantidade ou sequência se replanejam (o tempo já usado e as respostas ficam);
 *  filas de treino livre perdem só o que deixou de estar liberado; a questão aberta sai apenas se o módulo dela foi retirado e ela ainda não foi respondida. */
export async function ajustarSessao(modDe, lib, ks) {
  const s = await lerSessao(); if (!s || !Array.isArray(s.blocos)) return false;
  const mats = new Set(ks.map(materiaDe)), us = [...new Set(s.blocos.filter(b => b.materia === "*").flatMap(b => b.fila.map(i => i.u)).concat(s.atual ? [s.atual.u] : []))].filter(u => mats.has(materiaDe(u)));
  const L = us.length ? await DB.getMany("lacunas", us) : [], fora = new Set(us.filter((u, i) => { const m = L[i] && modDe(L[i]); return m != null && !lib(materiaDe(u) + ":" + m); }));
  for (const b of s.blocos) {
    if (b.materia === "*") b.fila = b.fila.filter(i => !fora.has(i.u));
    else if (mats.has(b.materia) && !b.fim) { b.fila = []; b.planejado = false; }
  }
  if (s.atual && s.atual.fase === "q" && fora.has(s.atual.u)) s.atual = null;
  await salvarSessao(s); return true;
}
export const sessaoValida = (s, agora, dia) => !!s && s.v === 1 && agora - s.atualizada < EXPIRA_MS && s.dia === dia && Array.isArray(s.blocos);
export function proximoBloco(s) {
  const n = s.blocos.length;
  for (let i = 0; i < n; i++) { const bi = (s.rr + i) % n; if (!s.blocos[bi].fim) return bi; }
  return -1;
}
export const modoDoItem = (s, it) => s.modo === "livre" || s.modo === "repescagem" ? s.modo : it.tipo === "nova" ? "nova" : "rev";
export const REPLANEJA = 5;
/** Depois de cada resposta: replanejar a cada 5 respostas ou quando o ritmo real divergir mais de 25% do tempo típico. */
export function precisaReplanejar(b) {
  if (b.desdePlano >= REPLANEJA) return true;
  if (b.desdePlano >= 2 && b.segRef) { const med = b.tempoDesdePlano / b.desdePlano / 1000; return Math.abs(med / b.segRef - 1) > 0.25; }
  return false;
}

/* ---------- respostas e memória ---------- */
export const retDe = rel => P.retencaoDe({ rel });
/** Aplica a resposta declarada ao estado de memória de ANTES da resposta (sem contar duas vezes ao trocar dúvida/chute). */
export function memoriaApos(a, r, dia) {
  if (!a.aplicou) return null;
  return Object.assign({ k: a.k, materia: materiaDe(a.u) }, M.responder(a.estAntes || null, M.notaDe(r), dia, { ret: retDe(a.rel), variar: a.k }));
}
/** Confirmação: define o acerto e prepara a linha do log e o novo estado da memória. Idempotente: a 2ª chamada não faz nada. */
export function confirmar(s, correta, agora, dia) {
  const a = s.atual; if (!a || a.fase !== "q" || !a.sel) return false;
  a.fase = "c"; a.c = correta ? 1 : 0; a.r = correta ? "acerto" : "erro";
  a.aplicou = eRev(a) && !(a.estAntes && a.estAntes.ultima === dia);
  a.memRow = memoriaApos(a, a.r, dia);
  a.row = { u: a.u, k: a.k, t: agora, d: dia, r: a.r, c: a.c, ms: a.tq, msc: 0, a: a.sel, md: a.md, s: s.id, pos: a.pos, pl: a.pool, tp: a.tipo };
  if (a.memRow) a.row.nt = M.notaDe(a.r);
  return true;
}
/** Dúvida/chute só depois de um acerto; troca a nota sobre o estado de ANTES, na mesma linha do log. */
export function marcar(s, r) {
  const a = s.atual; if (!a || a.fase !== "c" || a.c !== 1 || !["acerto", "duvida", "chute"].includes(r)) return false;
  a.r = r; a.row.r = r; a.memRow = memoriaApos(a, r, a.row.d);
  if (a.memRow) a.row.nt = M.notaDe(r); else delete a.row.nt;
  return true;
}
/** Fecha a questão: tempo lendo a correção; registra no histórico curto da sessão. */
export function concluirQuestao(s) {
  const a = s.atual; if (!a || a.fase !== "c") return null;
  a.row.msc = a.tc; const b = s.blocos[a.bi];
  b.feitas++; b.desdePlano++; b.tempoDesdePlano += a.tq + a.tc;
  s.feitas.push({ u: a.u, k: a.k, r: a.r, c: a.c, pos: a.pos, bi: a.bi, md: a.md });
  if (b.qtd && b.feitas >= b.qtd) b.fim = true;
  if (s.modo === "tempo" && precisaReplanejar(b)) b.replanejar = true;
  s.atual = null; s.rr = (a.bi + 1) % s.blocos.length;
  return a; // quem chama grava a linha (com o tempo de leitura) e a sessão já sem questão atual, na mesma transação
}

/* ---------- gravação (uma transação por operação) ---------- */
let fila = Promise.resolve();
const enfileirar = fn => (fila = fila.catch(() => {}).then(fn));
const copia = o => JSON.parse(JSON.stringify(o));
export function salvarSessao(s) {
  s.atualizada = Date.now(); // a cópia é feita na vez dela: se uma resposta ainda estava sendo gravada, a sessão já leva o número da linha e a resposta não entra duas vezes
  return enfileirar(() => DB.run(["meta"], t => t.put("meta", { k: CHAVE, v: copia(s) })));
}
/** Grava a linha da resposta (inclusão ou atualização), a memória e a sessão na MESMA transação. */
export function gravarResposta(s, a = s.atual) {
  s.atualizada = Date.now();
  return enfileirar(() => DB.run(["respostas", "memoria", "meta"], t => {
    const rq = a.row.n == null ? t.add("respostas", a.row) : t.put("respostas", a.row);
    if (a.memRow) t.put("memoria", a.memRow);
    rq.onsuccess = () => { a.row.n = rq.result; t.put("meta", { k: CHAVE, v: copia(s) }); };
  }));
}
export const apagarSessao = () => enfileirar(() => DB.run(["meta"], t => t.del("meta", CHAVE)));
export const lerSessao = () => DB.getMeta(CHAVE, null);
/** Respostas sem memória (treino livre e repescagem não passam por aqui para a memória): um registro simples no log. */

/* ---------- resumo do dia (só tempo e matérias: nada de erros ou percentuais) ---------- */
export async function resumoDoDia(dia = today()) {
  const rows = await DB.getAll("respostas", "t", IDBKeyRange.lowerBound(inicioDoDiaMs(dia)));
  const mats = new Set(); let ms = 0, n = 0;
  for (const r of rows) { if (r.d !== dia || !r.u) continue; mats.add(materiaDe(r.u)); ms += (r.ms || 0) + (r.msc || 0); n++; }
  return { minutos: Math.round(ms / 60000), materias: mats.size, questoes: n };
}

/** Início: resumo do dia e último dia de estudo por matéria (uma única leitura de 28 dias). */
/** Respostas das últimas 4 semanas (JANELA): bastam para o plano e para os avisos da semana. */
export const lerRecentes = () => DB.getAll("respostas", "t", IDBKeyRange.lowerBound(Date.now() - JANELA * 86400000));
export async function resumoInicio(dia = today()) {
  const rows = await lerRecentes();
  const ult = new Map(), ultAntes = new Map(), mats = new Set(), porMat = new Map(); let ms = 0, n = 0;
  for (const r of rows) {
    if (!r.u || r.d == null) continue; const m = materiaDe(r.u);
    if (eRev(r)) { ult.set(m, Math.max(ult.get(m) ?? -1e9, r.d)); ultAntes.set(m, r.d < dia ? Math.max(ultAntes.get(m) ?? -1e9, r.d) : ultAntes.get(m) ?? null); }
    if (r.d === dia) {
      const t = (r.ms || 0) + (r.msc || 0); mats.add(m); ms += t; n++;
      let p = porMat.get(m); if (!p) porMat.set(m, p = { min: 0, n: 0, livres: 0 }); p.min += t / 60000; p.n++; if (!eRev(r)) p.livres++;
    }
  }
  return { minutos: Math.round(ms / 60000), materias: mats.size, questoes: n, ult, ultAntes, porMat, rows };
}

/* ---------- 1.2.1: prévia da sessão, sugestão do dia, estado dos módulos e cronograma (SOMENTE LEITURA) ----------
   Usam exatamente montarCtx/planejarSessao: nada aqui grava memória, agenda, respostas ou progresso. */
export const DIAS_RETORNO_MATERIA = 7;       // uma matéria sem prática há 7 dias ou mais volta a ser sugerida (garantia de retorno entre matérias)
export const MOTIVOS = { hoje: "Recomendado para hoje", recente: "Teoria estudada recentemente", revisar: "Momento de revisar", reforco: "Reforço recomendado",
  novo: "Conteúdo ainda não apresentado", consolidado: "Conhecimento consolidado", alta: "Alta incidência na VUNESP", retomar: "Boa hora de retomar esta matéria", primeira: "Matéria ainda sem prática" };
const ORDEM_MOTIVOS = ["recente", "revisar", "reforco", "novo", "alta"];
/** Dia (número) ↔ data AAAA-MM-DD; diaDeISO devolve null se não for uma data. */
export const isoDeDia = d => new Date(d * 86400000).toISOString().slice(0, 10);
export const diaDeISO = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; };
export const fmtDia = d => { if (d == null) return ""; const [, m, dd] = isoDeDia(d).split("-"); return `${dd}/${m}`; };
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"], SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const rotuloDia = (d, hoje) => { const t = new Date(d * 86400000); return d === hoje ? "Hoje" : d === hoje + 1 ? "Amanhã" : `${SEM[t.getUTCDay()]}, ${t.getUTCDate()} ${MESES[t.getUTCMonth()]}`; };

/** Lê o necessário uma única vez (respostas de 28 dias + atividades da geração 2 de cada matéria). cfg: {mats:[{id,nome,Mt}], dia, limite, nMaterias} */
export async function carregarCenario(cfg) {
  const resp = cfg.resp || await lerRecentes(), bases = await Promise.all(cfg.mats.map(m => carregarBase(m.id, { dia: cfg.dia, resp, lacs: cfg.lacs && cfg.lacs.filter(l => l.materia === m.id && apresentavel(l)) }))), cen = new Map();
  for (const [i, m] of cfg.mats.entries()) {
    const base = bases[i], o = opcoesDe(m.Mt, cfg.limite, cfg.nMaterias);
    cen.set(m.id, { m, base, o, ctx0: montarCtx(base, Object.assign({}, o, { minutos: 1 })) });
  }
  return cen;
}
/** Plano de uma matéria para `minutos`, num dia (hoje ou da projeção). extra: {dia, bloco: minutos do bloco inteiro, modulos:Set, base: base com respostas previstas} */
export function planejarMateria(c, minutos, extra = {}) {
  const base = extra.base || c.base, dia = extra.dia ?? base.dia;
  const ctx = base === c.base && dia === c.ctx0.dia ? Object.assign({}, c.ctx0) : montarCtx(Object.assign({}, base, { dia, tam: c.base.tam }), Object.assign({}, c.o, { minutos }));
  ctx.minutos = minutos; ctx.minutosBloco = extra.bloco || minutos;
  if (extra.modulos) ctx.nucleos = ctx.nucleos.filter(n => extra.modulos.has(n.mod));
  return { ctx, plano: P.planejarSessao(ctx) };
}
/** Quantas questões esperar no ritmo típico da pessoa (o plano usa um tempo conservador e se completa durante a sessão). */
function estimativa(ctx) {
  const ritmo = ctx.segMedio || ctx.segResp, it = ritmo < ctx.segResp ? P.planejarSessao(Object.assign({}, ctx, { segResp: ritmo })).itens : P.planejarSessao(ctx).itens;
  return { n: it.length, novas: it.filter(x => x.tipo === "nova").length, itens: it, seg: ritmo };
}
/** Módulos previstos e motivos. "Comece por aqui" considera revisões em risco e dificuldades antes de conteúdo novo. */
export function resumirPlano(ctx, plano) {
  const porK = new Map(ctx.nucleos.map(n => [n.k, n])), mods = new Map();
  for (const it of plano.itens) {
    const n = porK.get(it.k); if (!n) continue;
    let m = mods.get(n.mod); if (!m) mods.set(n.mod, m = { id: n.mod, n: 0, novas: 0, flags: new Set(), inc: n.inc ? { nivel: n.inc, natureza: n.incNat } : null });
    m.n++; if (it.tipo === "nova") m.novas++;
    const rec = P.recente(n, ctx.dia, P.PADRAO);
    if (rec) m.flags.add("recente");
    if (it.tipo === "rev") m.flags.add(it.pool === "dif" ? "reforco" : "revisar");
    if (it.tipo === "nova" && !rec) m.flags.add("novo");
    if (n.inc === "alta") m.flags.add("alta");
    const peso = P.PADRAO.pesoRel[P.relDe(n)];
    if (P.dificil(n, ctx.dia, P.PADRAO)) m.dif = (m.dif || 0) + 1;
    m.peso = (m.peso || 0) + peso * (it.tipo === "nova" ? (rec ? 0.4 : 0.15) : Math.min(1, (1 - M.rNoDia(n.est, ctx.dia)) / 0.3) + (P.persistente(n, ctx.dia) ? 1 : P.dificil(n, ctx.dia, P.PADRAO) ? 0.5 : 0));
  }
  const lista = [...mods.values()].sort((a, b) => a.id < b.id ? -1 : 1);
  lista.forEach(m => {
    m.motivos = ORDEM_MOTIVOS.filter(k => m.flags.has(k)); m.teoria = null; m.ultima = null;
    for (const n of ctx.nucleos) if (n.mod === m.id) { if (n.teoria != null) m.teoria = n.teoria; if (n.est && n.est.ultima != null && (m.ultima == null || n.est.ultima > m.ultima)) m.ultima = n.est.ultima; }
  });
  // "Comece por aqui": só quando um módulo se destaca (≥ 10% acima do segundo)
  const ps = lista.slice().sort((a, b) => b.peso - a.peso), comece = ps.length > 1 && ps[0].peso > 0 && ps[0].peso >= ps[1].peso * 1.1 ? ps[0].id : null;
  return { modulos: lista, itens: plano.itens.length, comece };
}
/** Estado de cada módulo (para a escolha manual): indicadores, datas da teoria e da última prática. */
export function estadoModulos(ctx, plano) {
  const rp = resumirPlano(ctx, plano), pl = new Map(rp.modulos.map(m => [m.id, Object.assign(m, { comece: rp.comece === m.id })])), out = new Map();
  for (const n of ctx.nucleos) {
    let e = out.get(n.mod); if (!e) out.set(n.mod, e = { id: n.mod, total: 0, nunca: 0, vencidos: 0, dif: 0, baixaR: 0, teoria: n.teoria, ultima: null, inc: n.inc ? { nivel: n.inc, natureza: n.incNat } : null, plano: pl.get(n.mod) || null });
    e.total++;
    if (!n.est) { e.nunca++; continue; }
    if (ctx.dia >= n.est.prox) e.vencidos++;
    if (P.dificil(n, ctx.dia, P.PADRAO)) e.dif++;
    if (M.rNoDia(n.est, ctx.dia) < P.retencaoDe(n)) e.baixaR++;
    if (n.est.ultima != null && (e.ultima == null || n.est.ultima > e.ultima)) e.ultima = n.est.ultima;
  }
  for (const e of out.values()) {
    const r = [];
    if (e.plano) r.push("hoje");
    if (e.teoria != null && ctx.dia - e.teoria >= 0 && ctx.dia - e.teoria <= P.PADRAO.diasRecente) r.push("recente");
    if (e.vencidos) r.push("revisar");
    if (e.dif) r.push("reforco");
    if (e.nunca === e.total) r.push("novo");
    if (!e.nunca && !e.vencidos && !e.dif && !e.baixaR) r.push("consolidado");
    if (e.inc && e.inc.nivel === "alta") r.push("alta");
    e.indic = r;
  }
  return out;
}
/** Escolhe as matérias do dia: necessidade da matéria (P.avaliarMateria); matérias paradas há ≥ 7 dias têm garantia de retorno (no máximo metade das vagas). */
export function escolherMaterias(cands, o) {
  const nunca = id => o.nunca ? o.nunca(id) : !o.ult.has(id), dias = id => o.ult.has(id) ? o.dia - o.ult.get(id) : 0, nome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR");
  // garantia de retorno só para quem JÁ foi praticada e está parada; matéria sem histórico não tem "retorno": compete pela urgência (nada de ordem alfabética)
  const forcadas = cands.filter(c => !nunca(c.id) && dias(c.id) >= DIAS_RETORNO_MATERIA).sort((a, b) => dias(b.id) - dias(a.id) || nome(a, b));
  const livres = cands.slice().sort((a, b) => b.score - a.score || nome(a, b));
  const med = cands.length ? cands.reduce((s, c) => s + o.minDe(c.id), 0) / cands.length : 15;
  const maxF = Math.max(1, Math.ceil(Math.max(1, Math.round(o.orcamento / med)) / 2));
  let rest = o.orcamento; const out = [], usados = new Set();
  const pega = (c, f) => { const mn = Math.min(o.minDe(c.id), Math.floor(rest)); if (mn < 5 || usados.has(c.id)) return false; usados.add(c.id); out.push({ id: c.id, minutos: mn, retomar: f }); rest -= mn; return true; };
  let nf = 0; for (const c of forcadas) { if (nf >= maxF) break; if (pega(c, true)) nf++; }
  for (const c of livres) { if (rest < 5) break; pega(c, false); }
  return out;
}
/* ---------- 1.2.3: tempo além de um bloco por matéria ----------
   Cada matéria entra no máximo uma vez por dia. Com meta maior que a soma dos blocos, o tempo restante não era usado (com 8 matérias de 15 min, nada mudava acima de 120 min).
   E um bloco que acabava cedo por falta do que praticar devolvia o tempo a ninguém. A sobra agora alonga os blocos, de 5 em 5 min, para as matérias com maior necessidade que ainda têm o que praticar. Metas que cabem nos blocos não mudam em nada. */
export const BLOCO_MAX = 60;
/** blocos: [{id, minutos}] ainda não iniciados; sobra: minutos; score(id); absorve(id): minutos que o planejador consegue ocupar hoje. Devolve {id: minutos a mais}. */
export function alongar(blocos, sobra, score, absorve) {
  const ext = {}, L = blocos.map(b => ({ id: b.id, min: b.minutos, s: Math.max(score(b.id), 0.01), teto: Math.min(BLOCO_MAX, absorve(b.id)) }));
  while (sobra >= 5) {
    const b = L.filter(x => x.min + 5 <= x.teto + 1e-9).sort((a, c) => c.s / c.min - a.s / a.min || (a.id < c.id ? -1 : 1))[0]; if (!b) break;
    b.min += 5; sobra -= 5; ext[b.id] = (ext[b.id] || 0) + 5;
  }
  return ext;
}
/** Minutos a menos quando a matéria não tem prática para encher o bloco padrão hoje (ex.: só 6 min de revisão): o resto fica livre para outra matéria. */
export const encurtar = (cabe, padrao) => cabe < padrao - 4 ? Math.max(5, Math.ceil(cabe)) - padrao : 0;
/** Só vale quando a meta comporta o bloco padrão de TODAS as matérias com algo a praticar. Abaixo disso o tempo já vai para outra matéria, e encurtar só picaria o dia em blocos de 5 min. */
export const metaCobreTudo = (cands, minDe, meta) => { const L = cands.filter(c => c.itens); return L.length > 0 && meta >= L.reduce((s, c) => s + minDe(c.id), 0); };
const absorveDe = (cen, dia, virt) => id => planejarMateria(cen.get(id), BLOCO_MAX, { dia, base: virt && virt.get(id) }).plano.seg / 60;

/* ---------- 1.2.2: blocos do dia ----------
   O dia é lido do log de respostas (não importa o caminho: Estudar agora, Estudar esta, Escolher matérias, sequência ou treino livre). */
export const CHAVE_DIA = PLANO_DIA;    // {d, sig, meta, ids, alvos}: matérias sugeridas hoje; mantém a sugestão estável ao longo do dia
/* alvos[matéria] = {a, c, i}: duração planejada de verdade HOJE (pode ser menor que a padrão da matéria).
   a = alvo que conclui o bloco; c = bloco completo combinado; i = já iniciado (não muda mais com a meta nem com o tempo padrão). */
const doDia = (g, d) => g && g.d === d && Array.isArray(g.ids) ? g : null;
/** Ao iniciar uma sessão por tempo: a duração escolhida passa a ser o alvo do bloco, se a matéria ainda não começou hoje. Devolve o que guardar (ou null). */
export function registrarInicio(guardado, cfg, dia) {
  if (cfg.modo !== "tempo") return null;
  const g = doDia(guardado, dia) || { d: dia, sig: null, meta: 0, ids: [] }, alvos = Object.assign({}, g.alvos); let mudou = false;
  for (const b of cfg.blocos) if (b.minutos && b.materia !== "*" && !(alvos[b.materia] && alvos[b.materia].i)) { alvos[b.materia] = { a: b.minutos, c: b.minutos, i: 1 }; mudou = true; }
  return mudou ? Object.assign({}, g, { alvos }) : null;
}
/** Bloco concluído: faltam menos de 5 min E já foram ≥ 2/3 do previsto (um bloco de 15 min conclui aos 10; um de 5, aos 3 min 20 s). */
export const minutosParaConcluir = alvo => Math.max(alvo - 5, alvo * 2 / 3);
export const estadoBloco = (min, alvo) => min <= 0 ? "pendente" : min >= minutosParaConcluir(alvo) ? "concluido" : "parcial";
const faltaDe = (min, alvo) => Math.max(5, Math.round(alvo - min));
const TEM = { min: 0, n: 0, livres: 0 };

/** Questões da prova que o conteúdo já disponível costuma render: questões da matéria × soma dos percentuais dos temas cobertos (cada tema conta uma vez).
    Módulo sem percentual vale a média dos que têm; matéria sem nenhum percentual vale todas as suas questões ao alcance do app (P.TREINAVEL). */
export function valorProva(c, ctx) {
  const q = P.questoesApp(c.m.id), temas = new Map(), com = new Map(); let n = 0;
  for (const x of ctx.nucleos) {
    if (!com.has(x.mod)) { const inc = c.o.incDe && c.o.incDe(x.mod), ts = ((inc && inc.temas) || []).filter(t => typeof t.pct === "number"); com.set(x.mod, ts.length > 0); ts.forEach(t => temas.set(t.rotulo, t.pct)); }
    if (com.get(x.mod)) n++;
  }
  if (!n) return q;
  return q * Math.min(1, [...temas.values()].reduce((s, p) => s + p, 0) / 100 * ctx.nucleos.length / n);
}
/** Tempo dos últimos 14 dias (antes de `dia`) de cada matéria ÷ a sua fatia das questões da prova: 1 = proporcional. Com pouco histórico, fica perto de 1. */
export function fatiaTempo(cen, mats, dia, virt) {
  const tm = new Map(), q = P.questoesApp, PREVIO = 120 * 60000; let T = 0, Q = 0;
  for (const m of mats) if (cen.has(m.id)) {
    let t = 0; for (const r of ((virt && virt.get(m.id)) || cen.get(m.id).base).resp) if (eRev(r) && r.d < dia && r.d >= dia - 14) t += (r.ms || 0) + (r.msc || 0);
    tm.set(m.id, t); T += t; Q += q(m.id);
  }
  return id => { const s = q(id) / Q; return (tm.get(id) + PREVIO * s) / (T + PREVIO) / s; };
}
/** Lista de matérias com nota e estado no dia. `virt`: Map de bases com respostas previstas (projeção). */
export function candidatas(cen, cfg, dia, virt, ultDe) {
  const fatia = fatiaTempo(cen, cfg.mats, dia, virt);
  return cfg.mats.filter(m => cen.has(m.id)).map(m => {
    const c = cen.get(m.id), alvo = cfg.minDe(m.id), base = virt && virt.get(m.id), { ctx, plano } = planejarMateria(c, alvo, { dia, base });
    const av = P.avaliarMateria(ctx, { valor: valorProva(c, ctx), fatia: fatia(m.id), ultima: ultDe(m.id), minutos: alvo });
    return { id: m.id, nome: m.nome, score: av.score, av, itens: plano.itens.length, cabe: plano.seg / 60 };
  });
}
/** Motivos da matéria, do que mais pesou para o que menos pesou (só o que contribuiu de verdade). */
export const motivosMateria = av => Object.keys(P.PESOS_MATERIA).map(k => ({ k, v: P.PESOS_MATERIA[k] * av.partes[k] })).filter(x => x.v >= 0.03).sort((a, b) => b.v - a.v).map(x => x.k);

function montarItem(cen, cfg, cand, e, dia, virt, ultDe, nuncaDe) {
  const c = cen.get(e.id), alvo = cfg.minDe(e.id), { ctx, plano } = planejarMateria(c, e.minutos, { dia, base: virt && virt.get(e.id), bloco: Math.max(alvo, e.minutos) }), r = resumirPlano(ctx, plano), est = estimativa(ctx), u = ultDe(e.id), prim = nuncaDe(e.id);
  const porMod = new Map(); const mk = new Map(ctx.nucleos.map(n => [n.k, n.mod])); est.itens.forEach(it => { const id = mk.get(it.k), x = porMod.get(id) || { n: 0, novas: 0 }; x.n++; if (it.tipo === "nova") x.novas++; porMod.set(id, x); });
  r.modulos.forEach(m => { const x = porMod.get(m.id); if (x && x.n > m.n) { m.n = x.n; m.novas = x.novas; } });
  return { id: e.id, nome: c.m.nome, minutos: e.minutos, retomar: !!e.retomar && !prim, nunca: prim, diasParada: u != null ? dia - u : null, modulos: r.modulos, comece: r.comece, nItens: r.itens, nPrev: Math.max(est.n, r.itens), score: cand ? cand.score : 0, av: cand ? cand.av : null, porque: cand ? motivosMateria(cand.av) : [], parcial: !!e.parcial, feitoMin: e.feitoMin || 0, _est: est };
}
/** Assinatura do que muda a escolha no meio do dia: data da prova, datas da teoria e conteúdo. Meta e minutos só ajustam o tamanho. */
export function assinaturaDia(cen, cfg) {
  const p = []; for (const m of cfg.mats) { const c = cen.get(m.id); if (c) p.push(m.id, c.ctx0.nucleos.length, [...c.base.teoria].map(x => x.join("=")).sort().join(",")); }
  return hash(p.concat(cen.size && cen.values().next().value.o.limite).join("|"));
}
/** Plano de HOJE: o que já foi feito (feitas), o que falta (itens) e, com o plano ou a meta cumpridos, sugestões opcionais (voluntario).
    cfg: {mats, dia, meta, feito?, minDe(id), ult:Map, porMat?:Map(id→{min,n}), over(dia), alem(dia), guardado?} */
export function planoDoDia(cen, cfg, aux) {
  const d = cfg.dia, porMat = cfg.porMat || new Map(), { ultDe, nuncaDe } = aux || historicoMaterias(cen, cfg);
  const nomeDe = id => { const m = cfg.mats.find(x => x.id === id); return m ? m.nome : cfg.nomeDe ? cfg.nomeDe(id) : id; };
  const total = cfg.feito ?? Math.round([...porMat.values()].reduce((s, x) => s + x.min, 0)), restante = Math.max(0, cfg.meta - total), metaOk = restante < 5;
  const over = cfg.over && cfg.over(d), alem = !!(cfg.alem && cfg.alem(d));
  // a necessidade usa a última prática ANTES de hoje: começar uma matéria não a tira do plano
  const antes = id => { const n = cfg.ultAntes && cfg.ultAntes.has(id) ? cfg.ultAntes.get(id) : ultDe(id); return n; };
  const cands = candidatas(cen, cfg, d, null, antes), porId = new Map(cands.map(c => [c.id, c]));
  const feito = id => porMat.get(id) || TEM;
  const g = doDia(cfg.guardado, d), alvos = (g && g.alvos) || {}, comecou = id => feito(id).n > 0;
  let ext = (!over && g && g.ext) || {}; const minDia = id => cfg.minDe(id) + (ext[id] || 0); // bloco de hoje: o padrão da matéria mais o tempo alongado
  const alvoDe = id => comecou(id) && alvos[id] ? alvos[id].a : minDia(id), cheioDe = id => comecou(id) && alvos[id] ? alvos[id].c : minDia(id);
  const pede = id => estado(id) === "parcial" ? faltaDe(feito(id).min, cheioDe(id)) : minDia(id); // minutos que o bloco ainda pede hoje
  const estado = id => { const e = estadoBloco(feito(id).min, alvoDe(id)), c = porId.get(id); return e === "parcial" && !(c && c.itens) ? "concluido" : e; }; // parou porque nada mais pedia prática: concluído
  const livre = c => c.itens && estado(c.id) !== "concluido", ordem = (a, b) => b.score - a.score || a.nome.localeCompare(b.nome, "pt-BR");
  const sig = assinaturaDia(cen, cfg);
  let ids, guardar = null, retomar = new Set();
  const escolher = (cs, orc) => escolherMaterias(cs, { orcamento: orc, dia: d, ult: { has: id => antes(id) != null, get: antes }, nunca: nuncaDe, minDe: pede });
  if (over) ids = over.filter(id => porId.has(id)).sort((a, b) => ordem(porId.get(a), porId.get(b)));
  else {
    ids = g ? g.ids.filter(id => porId.has(id)) : [];
    const mudou = !g || g.sig !== sig;
    if (mudou || cfg.meta !== g.meta) { ext = {}; if (metaCobreTudo(cands, cfg.minDe, cfg.meta)) for (const c of cands) if (c.itens && !comecou(c.id)) { const e = encurtar(c.cabe, cfg.minDe(c.id)); if (e < 0) ext[c.id] = e; } }
    if (mudou) ids = ids.filter(id => estado(id) !== "pendente"); // o que já começou fica; o resto é escolhido de novo
    if (mudou || cfg.meta > g.meta) {
      const pend = ids.filter(id => estado(id) === "parcial").concat(mudou ? [] : ids.filter(id => estado(id) === "pendente")), usado = pend.reduce((s, id) => s + pede(id), 0);
      const nov = metaOk ? [] : escolher(cands.filter(c => livre(c) && !ids.includes(c.id)), restante - usado);
      ids = ids.concat(nov.map(x => x.id));
    }
    if (mudou || cfg.meta !== g.meta) {
      const falta = ids.filter(id => livre(porId.get(id))), sobra = restante - falta.reduce((s, id) => s + pede(id), 0);
      if (sobra >= 5) for (const [id, e] of Object.entries(alongar(falta.filter(id => estado(id) === "pendente").map(id => ({ id, minutos: minDia(id) })), sobra, id => porId.get(id).score, absorveDe(cen, d)))) ext[id] = (ext[id] || 0) + e;
      guardar = { d, sig, meta: cfg.meta, ids, ext };
    }
  }
  cands.forEach(c => { const u = antes(c.id); if (!nuncaDe(c.id) && u != null && d - u >= DIAS_RETORNO_MATERIA) retomar.add(c.id); });
  // o que falta, dentro do que resta da meta (ou além dela, se a pessoa escolheu)
  let rest = over && (alem || metaOk) ? Infinity : restante, pedido = 0, ajustado = false; const pend = [], fora = [];
  for (const id of ids) {
    if (!livre(porId.get(id))) continue;
    const parcial = estado(id) === "parcial", q = pede(id), mn = Math.min(q, Math.floor(rest)); pedido += q;
    if (mn < 5) { ajustado = true; fora.push(id); continue; } if (mn < q) ajustado = true;
    pend.push({ id, minutos: mn, parcial, feitoMin: feito(id).min, retomar: retomar.has(id) }); rest -= mn;
  }
  const completo = !pend.length && (metaOk || ids.some(id => estado(id) === "concluido")); let voluntario = metaOk, sel = pend;
  if (!over && !pend.length) { // plano do dia concluído: no máximo 30 min de sugestões, sempre opcionais e nunca de matéria já concluída hoje
    voluntario = metaOk || completo;
    if (voluntario) { const cs = cands.filter(livre), pri = cs.filter(c => fora.includes(c.id)); sel = escolher(pri.length ? pri.concat(cs.filter(c => !pri.includes(c)).map(c => Object.assign({}, c, { score: c.score - 1 }))) : cs, 30).map(e => Object.assign(e, { parcial: estado(e.id) === "parcial", feitoMin: feito(e.id).min })); }
  }
  const itens = sel.map(e => montarItem(cen, cfg, porId.get(e.id), e, d, null, antes, nuncaDe));
  // duração planejada de cada bloco: a dos pendentes acompanha o plano; a dos iniciados fica (só encolhe se a meta não comporta o que resta)
  const nv = {}; for (const [id, x] of porMat) if (x.n > 0) { const c = cheioDe(id); nv[id] = { a: alvoDe(id), c, i: 1 }; }
  for (const e of sel) { if (!nv[e.id]) nv[e.id] = { a: e.minutos, c: e.minutos }; else { const c = nv[e.id].c; nv[e.id].a = e.minutos < faltaDe(feito(e.id).min, c) ? Math.round(feito(e.id).min + e.minutos) : c; } }
  if (guardar || JSON.stringify(nv) !== JSON.stringify(alvos)) guardar = Object.assign(guardar || Object.assign({}, g || { d, sig: null, meta: 0, ids: [] }), { alvos: nv });
  const feitas = [...porMat].filter(([, x]) => x.n > 0).map(([id, x]) => { const alvo = Math.round(alvoDe(id)), est = porId.has(id) ? estado(id) : "concluido"; return { id, nome: nomeDe(id), min: x.min, n: x.n, alvo, estado: est, noPlano: ids.includes(id), extra: est === "concluido" && x.min - alvo >= 5 ? Math.round(x.min - alvo) : 0 }; });
  return { dia: d, voluntario, completo, personalizado: !!over, minutos: itens.reduce((s, x) => s + x.minutos, 0), itens, feitas, fora: fora.map(id => ({ id, nome: nomeDe(id) })), restante, total,
    ajustado: !!over && ajustado && !alem, pedido, alem: !!over && alem && !metaOk ? Math.max(0, pedido - restante) : 0, ids, guardar, cands };
}
/** Última prática de cada matéria: do que está gravado nos núcleos (não só da janela de 28 dias) e do log. */
export function historicoMaterias(cen, cfg) {
  const ult = new Map(), tem = new Set();
  for (const m of cfg.mats) {
    let u = null, algum = false; for (const n of cen.get(m.id).ctx0.nucleos) if (n.est) { algum = true; if (n.est.ultima != null && (u == null || n.est.ultima > u)) u = n.est.ultima; }
    const r = cfg.ult.get(m.id); if (r != null && (u == null || r > u)) u = r;
    if (u != null) ult.set(m.id, u); if (algum || r != null) tem.add(m.id);
  }
  return { ult, ultDe: id => ult.has(id) ? ult.get(id) : null, nuncaDe: id => !tem.has(id) && !ult.has(id), tem };
}
/** Matérias e minutos de um dia futuro: a mesma escolha de hoje, com o mesmo alongamento dos blocos. */
export function escolherDia(cen, cfg, cands, d, virt, ult, nuncaDe) {
  const cabe = new Map(cands.map(c => [c.id, c.cabe])), curto = metaCobreTudo(cands, cfg.minDe, cfg.metaDia || cfg.meta), minDe = id => cfg.minDe(id) + (curto ? encurtar(cabe.get(id), cfg.minDe(id)) : 0);
  const L = escolherMaterias(cands.filter(c => c.itens), { orcamento: cfg.meta, dia: d, ult, nunca: nuncaDe, minDe }), sobra = cfg.meta - L.reduce((s, e) => s + e.minutos, 0);
  if (sobra >= 5) { const ext = alongar(L, sobra, id => cands.find(c => c.id === id).score, absorveDe(cen, d, virt)); L.forEach(e => e.minutos += ext[e.id] || 0); }
  return L;
}
/** Hoje (exato) e projeção dos próximos dias. A projeção supõe que cada dia previsto foi feito, com o resultado mais provável de cada conhecimento
    (lembra se a chance estimada é ≥ 50%), numa CÓPIA em memória: revisões voltam, limites semanais vencem e nada é gravado. */
export function projetar(cen, cfg) {
  const aux = historicoMaterias(cen, cfg), hoje = planoDoDia(cen, cfg, aux), res = [hoje], virt = new Map(), ult = new Map(aux.ult);
  const ultDe = id => ult.has(id) ? ult.get(id) : null, nuncaDe = id => aux.nuncaDe(id) && !ult.has(id);
  const simular = (x, dia) => {
    const c = cen.get(x.id); let b = virt.get(x.id); if (!b) virt.set(x.id, b = Object.assign({}, c.base, { resp: c.base.resp.slice(), mem: new Map(c.base.mem) }));
    const rel = new Map(c.ctx0.nucleos.map(n => [n.k, n.rel]));
    for (const it of x._est.itens) {
      const est = b.mem.get(it.k) || null, nota = est && M.rNoDia(est, dia) < 0.5 ? 1 : 3;
      b.mem.set(it.k, Object.assign({ k: it.k, materia: x.id }, M.responder(est, nota, dia, { ret: retDe(rel.get(it.k)), variar: it.k })));
      b.resp.push({ u: it.u, k: it.k, d: dia, md: it.tipo === "nova" ? "nova" : "rev", pl: it.pool, ms: x._est.seg * 1000, msc: 0, previsto: true });
    }
    ult.set(x.id, dia);
  };
  if (!hoje.voluntario) hoje.itens.forEach(x => simular(x, cfg.dia));
  for (let i = 1; i < (cfg.dias || 1); i++) {
    const d = cfg.dia + i, over = cfg.over && cfg.over(d), alem = !!(cfg.alem && cfg.alem(d)), cands = candidatas(cen, cfg, d, virt, ultDe), porId = new Map(cands.map(c => [c.id, c]));
    let escolha, pedido = 0, ajustado = false;
    if (over) {
      let rest = alem ? Infinity : cfg.meta; escolha = [];
      for (const id of over.filter(id => porId.has(id)).sort((a, b) => porId.get(b).score - porId.get(a).score)) {
        const q = cfg.minDe(id), mn = Math.min(q, Math.floor(rest)); pedido += q;
        if (mn < 5) { ajustado = true; continue; } if (mn < q) ajustado = true; escolha.push({ id, minutos: mn }); rest -= mn;
      }
    } else escolha = escolherDia(cen, cfg, cands, d, virt, ult, nuncaDe);
    const itens = escolha.map(e => montarItem(cen, cfg, porId.get(e.id), e, d, virt, ultDe, nuncaDe)); itens.forEach(x => simular(x, d));
    res.push({ dia: d, voluntario: false, personalizado: !!over, minutos: itens.reduce((s, x) => s + x.minutos, 0), itens, feitas: [], fora: [], restante: cfg.meta, ajustado: !!over && ajustado && !alem, pedido, alem: !!over && alem ? Math.max(0, pedido - cfg.meta) : 0 });
  }
  return res;
}
export const chaveAlem = d => "pref:cra:" + isoDeDia(d);   // "ultrapassar a meta" neste dia (escolha explícita)
export const chaveDia = d => "pref:cr:" + isoDeDia(d);   // personalização de um dia do cronograma
