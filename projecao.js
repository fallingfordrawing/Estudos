// projecao.js — projeção opcional até a prova (1.2.3): "se eu estudasse X minutos por dia, o que daria tempo de ver?"
// Usa o MESMO planejador do app (escolha das matérias, blocos, porta de novas, limites e agenda), dia a dia, numa cópia em memória.
// Nada é gravado: nem memória, nem agenda, nem meta. Sem DOM e sem banco: quem chama passa o cenário e as respostas já lidas.
import * as M from "./memoria.js";
import * as P from "./plano.js";
import * as SS from "./sessao.js";
import { entradas } from "./modulos.js";
export { entradas };
import { hash } from "./srs.js";

export const METAS = Object.freeze([30, 60, 90, 120]);
export const META_MAX = 240;                 // além de 4 h por dia o tempo necessário não é procurado
export const INTEGRAL = 1;                   // "todos" e "integral" só com 100% apresentado: um único conhecimento de fora já não conta
export const NIVEIS = Object.freeze([
  { id: "alta100", nome: "Todos os de relevância alta", rels: ["alta"], alvo: INTEGRAL },
  { id: "am80", nome: "80% dos de relevância alta e média", rels: ["alta", "media"], alvo: 0.8 },
  { id: "am90", nome: "90% dos de relevância alta e média", rels: ["alta", "media"], alvo: 0.9 },
  { id: "am100", nome: "Todos os de relevância alta e média", rels: ["alta", "media"], alvo: INTEGRAL },
  { id: "tudo", nome: "Cobertura integral (alta, média e baixa)", rels: ["alta", "media", "baixa"], alvo: INTEGRAL }]);
export const DESVIO = 0.8;                  // algumas questões são bem mais difíceis que outras (escala logit); sem isso a projeção fica otimista (conferido com o simulador independente)
const REL = ["alta", "media", "baixa"], relDe = r => REL.includes(r) ? r : "media";
/** Conhecimentos (núcleos) de TODO o conteúdo do app, liberado ou não: [{k, rel, mod}] */
export function conteudo(c) { const o = new Map(); for (const l of c.base.lacs) { const k = M.chave(c.m.id, l); let n = o.get(k); if (!n) o.set(k, n = { k, rel: l.relevancia, mod: c.o.modDe(l) }); if (!n.rel && l.relevancia) n.rel = l.relevancia; } return [...o.values()]; }
const cl = (x, a, b) => Math.min(Math.max(x, a), b), lgt = p => Math.log(p / (1 - p)), sig = x => 1 / (1 + Math.exp(-x));
const eRev = r => r.md === "rev" || r.md === "nova", lembrou = r => r.r === "acerto" || r.r === "duvida"; // chute conta como não lembrado, igual à memória

/** Desempenho de quem estuda, lido do log inteiro: tempo por questão e acerto no primeiro contato (por matéria) e quanto a memória estimada
 *  acerta nas revisões. Com poucos dados, cada valor fica perto da média geral. rel: Map u → relevância. */
export function desempenho(rows, rel) {
  const R = rows.filter(r => eRev(r) && r.u && r.d != null).sort((a, b) => a.t - b.t), mem = new Map(), por = new Map(), rev = [];
  const pega = m => { let x = por.get(m); if (!x) por.set(m, x = { ms: [], n: 0, ok: 0 }); return x; };
  let nLonga = 0;
  for (const r of R) {
    const m = pega(SS.materiaDe(r.u)), est = mem.get(r.k) || null; if (r.ms != null) m.ms.push((r.ms || 0) + (r.msc || 0));
    if (est && est.ultima === r.d) continue;                     // só a 1ª resposta do dia conta para a memória
    if (!est) { m.n++; if (lembrou(r)) m.ok++; }
    else { rev.push([cl(M.rNoDia(est, r.d), 0.02, 0.98), lembrou(r) ? 1 : 0]); if (r.d - est.ultima >= 7) nLonga++; }
    mem.set(r.k, M.responder(est, r.nt || M.notaDe(r.r) || 1, r.d, { ret: SS.retDe(rel.get(r.u)), variar: r.k }));
  }
  // correção da memória estimada (na escala logit), puxada para zero enquanto há poucas revisões
  let aj = 0, inf = 0; const PRIOR = 16; // ~ 100 revisões de peso a favor de "sem correção"
  for (let i = 0; i < 12; i++) { let g = -PRIOR * aj; inf = PRIOR; for (const [q, y] of rev) { const p = sig(lgt(q) + aj); g += y - p; inf += p * (1 - p); } aj += g / inf; }
  const T = [...por.values()], tn = T.reduce((s, x) => s + x.n, 0), tok = T.reduce((s, x) => s + x.ok, 0), p0 = (tok + 3) / (tn + 6);
  const media = a => { const s = a.slice().sort((x, y) => x - y), teto = 3 * s[s.length >> 1]; return a.reduce((t, x) => t + Math.min(x, teto), 0) / a.length; };
  const todos = T.flatMap(x => x.ms), sg = todos.length ? media(todos) / 1000 : 45, dias = R.length ? R[R.length - 1].d - R[0].d + 1 : 0;
  const de = m => por.get(m) || { ms: [], n: 0, ok: 0 };
  return { respostas: R.length, dias, revisoes: rev.length, longas: nLonga, ajuste: aj, erro: Math.sqrt(1 / inf + 0.0625), // 0,25 (logit) de incerteza própria do modelo
    seg: m => { const x = de(m); return (x.ms.length ? media(x.ms) / 1000 * x.ms.length : 0) / (x.ms.length + 10) + sg * 10 / (x.ms.length + 10); },
    p0: m => { const x = de(m); return cl((x.ok + 6 * p0) / (x.n + 6), 0.05, 0.98); },
    confianca: rev.length < 100 || dias < 14 ? "insuficiente" : rev.length < 400 || nLonga < 100 ? "preliminar" : "boa" };
}
/** Assinatura de TUDO o que entra na conta: histórico, memória, atividades (relevância, módulo, texto), incidência com os temas, datas da teoria e opções.
 *  Resultado guardado só vale enquanto ela for igual. É feita do conteúdo, não de contagens: trocar "alta" por "media" ou restaurar um backup do mesmo tamanho também muda. */
export function assinatura(cen, rows, extra) {
  const H = xs => hash(xs.map(x => hash(JSON.stringify(x) || "")).join()) + ":" + xs.length;
  return JSON.stringify([extra, H(rows), [...cen].map(([id, c]) => { const mods = [...new Set(conteudo(c).map(n => n.mod))].sort();
    return [id, c.m.nome, H(c.base.lacs), H([...c.base.mem]), H([...c.base.teoria]), H([...(c.base.lib || [])].sort()), H(c.ctx0.nucleos), H(mods.map(x => [x, c.o.incDe(x) || null])), c.o.limite, c.o.nMaterias]; })]);
}
/** Ritmo recente de módulos novos (datas de estudo da teoria nas últimas 4 semanas), por semana. */
export const ritmoModulos = (teorias, dia) => teorias.filter(t => t != null && t > dia - 28 && t <= dia).length / 4;

/** Cobertura do edital: por matéria, percentual das questões cujos temas têm módulo no app (pct) e, destes, o que já foi estudado na teoria (est). null = sem levantamento. */
export function edital(cen) {
  const out = [];
  for (const [id, c] of cen) {
    const temas = new Map(), T = new Map(), lib = c.base.lib; let com = false;
    for (const mod of new Set(conteudo(c).map(n => n.mod))) { const inc = c.o.incDe(mod); for (const t of (inc && inc.temas) || []) if (typeof t.pct === "number") { com = true; temas.set(t.rotulo, t.pct); if (!lib || lib.has(id + ":" + mod)) T.set(t.rotulo, t.pct); } }
    const soma = m => Math.min(100, [...m.values()].reduce((s, x) => s + x, 0));
    out.push({ id, nome: c.m.nome, questoes: P.QUESTOES_PROVA[id] ?? null, treinavel: P.TREINAVEL[id] ?? 1, pct: com ? soma(temas) : null, est: com ? soma(T) : null });
  }
  return out;
}

/** Conteúdo ESTIMADO para módulos que ainda não estão no app: do tamanho e com a mistura de relevâncias dos módulos atuais da matéria. */
function moduloNovo(c, id, i, dia) {
  const N = conteudo(c), nm = new Set(N.map(n => n.mod)).size || 1, tam = Math.max(5, Math.round(N.length / nm)), mod = "~" + i;
  const ord = N.slice().sort((a, b) => REL.indexOf(relDe(a.rel)) - REL.indexOf(relDe(b.rel)));
  return { mod, dia, lacs: Array.from({ length: tam }, (_, j) => ({ uid: `${id}:~${i}_${j}`, id: `~${i}_${j}`, nucleo: `~${i}_${j}`, assunto: mod, _mod: mod, ordem: j, relevancia: relDe(ord[Math.floor((j + 0.5) * ord.length / tam)].rel), enunciado: "x".repeat(350) })) };
}

/** Gerador: um passo por dia (yield = fração concluída); devolve o resultado da disponibilidade `o.meta`.
 *  cfg: {mats, dia, limite, minDe, ult:Map, diasSemana, entradas: [{k, dia, hip}], fim, depois, modulosSemana}; o: {meta, feito}; ds: desempenho().
 *  1.2.4: entradas = módulos ainda não estudados (reais, ou estimados quando hip); depois = minutos a mais por dia após `fim` (teoria concluída); modulosSemana = outros módulos, desconhecidos, até `fim`. */
export function* simular(cen0, cfg, o, ds) {
  const c0 = id => cen0.get(id), ini = cfg.dia, fimT = cfg.fim ?? cfg.limite - P.PADRAO.fimNovasAntes - 7, fila = (cfg.entradas || []).slice(); let meta = o.meta; const cen = new Map(), virt = new Map(), cont = new Map();
  for (const m of cfg.mats) { const c = cen0.get(m.id), mD = c.o.modDe;
    const b = Object.assign({}, c.base, { lacs: c.base.lacs, resp: c.base.resp.slice(), mem: new Map(c.base.mem), teoria: new Map(c.base.teoria), tam: new Map(c.base.tam || []), lib: c.base.lib && new Set(c.base.lib) });
    cen.set(m.id, { m: c.m, base: b, o: Object.assign({}, c.o, { modDe: l => l._mod || mD(l) }), ctx0: c.ctx0 }); virt.set(m.id, b); }
  const relU = new Map(); const esp = new Set(); // esp: do app, ainda sem teoria
  for (const [id, c] of cen) for (const n of conteudo(c)) { relU.set(n.k, relDe(n.rel)); if (SS.foraDaTeoria(c0(id).base, n.mod, n.k)) esp.add(n.k); }
  const aux = SS.historicoMaterias(cen, { mats: cfg.mats, ult: cfg.ult || new Map() }), ult = new Map(aux.ult), ultDe = id => ult.has(id) ? ult.get(id) : null, nuncaDe = id => aux.nuncaDe(id) && !ult.has(id);
  const seg = new Map(cfg.mats.map(m => [m.id, ds.seg(m.id)])), p0 = new Map(cfg.mats.map(m => [m.id, ds.p0(m.id)]));
  const sorte = (k, n) => SS.rng(k + "|" + n)();                   // mesma sorte em todas as disponibilidades: a diferença entre elas é só o tempo
  const dz = new Map(), desvio = k => { let v = dz.get(k); if (v === undefined) { const r = SS.rng(k + "|z"); dz.set(k, v = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) * DESVIO); } return v; };
  const gasto = new Map(cfg.mats.map(m => [m.id, 0])); let usado = 0, livre = 0, nDias = 0, nMod = 0, nReal = 0, credito = 0;
  const peso = new Map(cfg.mats.map(m => [m.id, 0])), QT = cfg.mats.reduce((s, m) => s + (P.QUESTOES_PROVA[m.id] ?? P.QUESTOES_PADRAO), 0);
  const bloco = (e, d) => {
    const id = e.id, b = virt.get(id), c = cen.get(id), s = seg.get(id); let t = 0, nb = 0, ctx = null, porK = null; const orc = e.minutos * 60;
    for (let v = 0; v < 200 && orc - t >= s / 2; v++) {            // como na sessão real, replaneja a cada 5 respostas (sessao.REPLANEJA) com o tempo que resta
      let n5 = 0;
      // do 3º planejamento em diante o contexto só recebe as respostas dadas (abaixo): dá o mesmo resultado de montá-lo de novo
      if (v < 2) { ctx = SS.montarCtx(Object.assign({}, b, { dia: d, tam: c.base.tam }), Object.assign({}, c.o, { minutos: 1 })); ctx.minutosBloco = Math.max(cfg.minDe(id), e.minutos); porK = new Map(ctx.nucleos.map(n => [n.k, n])); }
      ctx.minutos = (orc - t) / 60;
      ctx.novasBloco = nb;                                         // o limite de novas é do bloco inteiro, como na sessão real
      const itens = P.planejarSessao(ctx).itens; if (!itens.length) break;
      for (const it of itens) {
        if (orc - t < s / 2 || n5++ >= SS.REPLANEJA) break;
        const est = b.mem.get(it.k) || null, n = est ? est.reps || 1 : 0, p = est ? sig(lgt(cl(M.rNoDia(est, d), 0.02, 0.98)) + ds.ajuste + desvio(it.k)) : sig(lgt(p0.get(id)) + desvio(it.k)), nota = sorte(it.k, n) < p ? 3 : 1;
        b.mem.set(it.k, Object.assign({ k: it.k, materia: id }, M.responder(est, nota, d, { ret: SS.retDe(relU.get(it.k)), variar: it.k })));
        b.resp.push({ u: it.u, k: it.k, d, md: it.tipo === "nova" ? "nova" : "rev", pl: it.pool, r: nota === 1 ? "erro" : "acerto", ms: s * 1000, msc: 0, previsto: true }); t += s;
        const x = porK.get(it.k), pp = it.pool === "gar" || it.pool === "adi" ? "man" : it.pool; if (x.est ? x.est.ultima !== d : true) x.dias7++; x.est = b.mem.get(it.k); x.ultDia = d; const vs = x.versoes.find(y => y.u === it.u); if (vs) vs.ultDia = d; ctx.usoSemana[pp] += s;
        if (it.tipo === "nova") { nb++; ctx.novasHoje++; if (it.pool === "rec") ctx.novasHojeRec++; const r = relDe(x.rel); if (ctx.novasSemana[r] != null) ctx.novasSemana[r]++; }
      }
    }
    if (t) { ult.set(id, d); gasto.set(id, gasto.get(id) + t / 60); usado += t / 60; } return t / 60;
  };
  for (let d = ini; d <= cfg.limite; d++) {
    const i = d - ini;
    if (cfg.depois && d === fimT + 1) meta = o.meta + cfg.depois;
    const estimado = id => { const x = moduloNovo(cen0.get(id), id, nMod++, d), b = virt.get(id); b.lacs = b.lacs.concat(x.lacs); b.teoria.set(id + ":" + x.mod, d); if (b.lib) b.lib.add(id + ":" + x.mod); for (const l of x.lacs) { const k = M.chave(id, l); relU.set(k, l.relevancia); cont.set(k, id); } };
    // teoria prevista: o conteúdo real do módulo entra no dia (sem mexer no registro de verdade)
    while (fila.length && fila[0].dia <= d) { const e = fila.shift(), id = SS.materiaDe(e.k); if (!virt.has(id)) continue; if (e.hip) estimado(id); else { const b = virt.get(id); b.teoria.set(e.k, d); if (b.lib) b.lib.add(e.k); if (b.paus) b.paus = new Set([...b.paus].filter(k => k !== e.k)); nReal++; } }
    // outros módulos que ainda vão entrar, no ritmo informado e na proporção das questões da prova
    if (cfg.modulosSemana && i > 0 && d <= fimT) { credito += cfg.modulosSemana / 7;
      while (credito >= 1) { credito--; const id = cfg.mats.map(m => m.id).sort((a, b) => peso.get(a) - peso.get(b) || (a < b ? -1 : 1))[0]; peso.set(id, peso.get(id) + QT / (P.QUESTOES_PROVA[id] ?? P.QUESTOES_PADRAO));
        estimado(id); } }
    if (i % 7 >= (cfg.diasSemana || 6)) { yield i / (cfg.limite - ini + 1); continue; }
    let rest = i ? meta : Math.max(0, meta - (o.feito || 0)); if (rest < 5) continue; nDias++;
    for (const b of virt.values()) if (i % 7 === 0) b.resp = b.resp.filter(r => r.d > d - SS.JANELA);
    const cands = SS.candidatas(cen, { mats: cfg.mats, minDe: cfg.minDe }, d, virt, ultDe);
    for (const e of SS.escolherDia(cen, { meta: rest, metaDia: meta, minDe: cfg.minDe }, cands, d, virt, ult, nuncaDe)) rest -= bloco(e, d);
    if (rest >= 5) livre += rest;
    yield (i + 1) / (cfg.limite - ini + 1);
  }
  // situação na véspera da prova
  const novo = () => ({ total: 0, vistos: 0, antes: 0, praticados: 0, dominados: 0, lembrados: 0, lemMin: 0, lemMax: 0 }), rel = { alta: novo(), media: novo(), baixa: novo() }, futuros = novo(), espera = novo(), mats = new Map(cfg.mats.map(m => [m.id, novo()]));
  const soma = (x, e, k, a) => { x.total++; if (a) x.antes++; if (!e) return; x.vistos++; if (e.reps >= 3) x.praticados++; if (M.dominada(e)) x.dominados++; const q = lgt(cl(M.rNoDia(e, cfg.limite + 1), 0.02, 0.98)) + ds.ajuste + desvio(k); x.lembrados += sig(q); x.lemMin += sig(q - 1.64 * ds.erro); x.lemMax += sig(q + 1.64 * ds.erro); };
  for (const [k, r] of relU) { const id = SS.materiaDe(k.replace("#", ":")), e = virt.get(id).mem.get(k); if (cont.has(k)) { soma(futuros, e, k); soma(rel[r], e, k); } else { const a = !!cen0.get(id).base.mem.get(k); soma(rel[r], e, k, a); if (esp.has(k)) soma(espera, e, k); } if (r !== "baixa") soma(mats.get(id), e, k, false); }
  return { meta: o.meta, rel, futuros, espera, mats, modulos: nMod, liberados: nReal, usado, livre, dias: nDias, disponivel: usado + livre, gasto };
}
/** Fração apresentada até a prova, somando as relevâncias pedidas. */
export const fracao = (r, rels) => { const t = rels.reduce((s, k) => s + r.rel[k].total, 0); return t ? rels.reduce((s, k) => s + r.rel[k].vistos, 0) / t : 1; };
/** Próxima disponibilidade a simular para descobrir o tempo de um nível (busca por metades, de 5 em 5 min). `feitos`: Map meta → resultado.
 *  Devolve {meta} para simular, {minutos} (menor tempo que alcança), ou {fora: true, maximo} quando nem META_MAX basta (maximo = fração alcançada com META_MAX). */
export function procurar(nivel, feitos) {
  const ok = m => fracao(feitos.get(m), nivel.rels) >= nivel.alvo, ms = [...feitos.keys()].sort((a, b) => a - b), sim = ms.filter(ok);
  let hi = sim.length ? sim[0] : null; if (hi == null) return feitos.has(META_MAX) ? { fora: true, maximo: fracao(feitos.get(META_MAX), nivel.rels) } : { meta: META_MAX };
  const lo = Math.max(5, ...ms.filter(m => m < hi)); if (hi - lo <= 5 || hi <= 10) return { minutos: hi };
  return { meta: Math.round((lo + hi) / 10) * 5 };
}
