// modulos.js — situação de cada módulo (1.2.4): estudado na teoria, aguardando a teoria ou praticado sem data. Sem DOM.
// Regra: só o registro da pessoa libera um módulo. A data prevista, o cronograma e a importação nunca liberam nada.
// Guardado na store `estudos` (k = "materia:modulo"): {teoria: dia|null, precisao, situacao?}. Sem linha, ou linha sem data e sem situação = aguardando.
import * as DB from "./db.js";
import * as M from "./memoria.js";
import { today } from "./srs.js";

export const FEITA = "pref:teoriaV", AVISO = "pref:teoriaAviso", CRONO = "pref:cronograma", FIM = "pref:teoriaFim";
/** estudado (com data ou "sem lembrar a data") · praticado (anterior à 1.2.4, com aprendizado e sem data: segue liberado) · aguarda */
export const estado = (r, hoje) => !r ? "aguarda" : r.teoria != null && r.teoria <= hoje ? "estudado" : r.situacao === "estudado" || r.situacao === "praticado" ? r.situacao : "aguarda";
export const liberado = (r, hoje) => estado(r, hoje) !== "aguarda";
/** Partes de "matéria:módulo" (materiaDe serve também para o uid "matéria:id"). */
export const materiaDe = k => k.slice(0, k.indexOf(":")), moduloDaChave = k => k.slice(k.indexOf(":") + 1);

/** Registra a teoria. v: {teoria: dia} (hoje ou passado), {situacao:"estudado"} (sem lembrar a data) ou {situacao:"aguarda"} (retira o registro: o aprendizado fica guardado e pausado). */
export async function registrar(ks, v, hoje = today()) {
  if (v.teoria != null && !(Number.isInteger(v.teoria) && v.teoria <= hoje && v.teoria > 0)) throw new Error("A data da teoria não pode ser futura.");
  if (v.teoria == null && !["estudado", "aguarda"].includes(v.situacao)) throw new Error("Escolha uma data.");
  const ant = await DB.getMany("estudos", ks), novas = ks.map((k, i) => {
    const r = Object.assign({}, ant[i] || {}, { k, materia: materiaDe(k), teoria: v.teoria ?? null, precisao: v.teoria == null ? null : "exata" });
    if (v.teoria != null) delete r.situacao; else r.situacao = v.situacao; return r;
  });
  await DB.run(["estudos"], t => novas.forEach(r => t.put("estudos", r)));
  return novas;
}

/** Desfazer: devolve as linhas como estavam. ant[i]: linha anterior de ks[i], ou undefined se não havia registro (a linha criada sai). */
export const linhas = ks => DB.getMany("estudos", ks);
export const restaurar = (ks, ant) => DB.run(["estudos"], t => ks.forEach((k, i) => ant[i] ? t.put("estudos", ant[i]) : t.del("estudos", k)));

/** Passagem para a 1.2.4 (uma vez por conjunto de dados; repete depois de restaurar um backup antigo). Não inventa datas:
 *  módulo sem data mas com aprendizado → "praticado" (continua liberado, para conferir); sem data e sem aprendizado → aguardando; data futura → vira só previsão.
 *  Devolve {praticado:[k], aguarda:[k]} ou null se já foi feita. lacs: atividades ativas da geração 2; modDe(l) → id do módulo. */
export async function migrar(lacs, modDe, hoje = today()) {
  const flag = await DB.getMeta(FEITA, null); if (flag === 1) return null;
  const [est, mem, arq] = await Promise.all([DB.getAll("estudos"), DB.getAllKeys("memoria"), DB.getAll("arquivadas")]);
  const E = new Map(est.map(r => [r.k, r])), MEM = new Set(mem), ativos = new Set(), com = new Set(), grava = [], out = { praticado: [], aguarda: [] };
  for (const [L, ativa] of [[lacs, true], [arq.filter(l => l.geracao === 2), false]]) for (const l of L) {
    const mod = modDe(l); if (mod == null) continue; const k = l.materia + ":" + mod; if (ativa) ativos.add(k); if (MEM.has(M.chave(l.materia, l))) com.add(k);
  }
  for (const r of est) if (r.teoria != null && r.teoria > hoje) { const x = Object.assign({}, r, { teoria: null, precisao: null, prevista: r.teoria }); E.set(r.k, x); grava.push(x); }
  for (const k of ativos) {
    const r = E.get(k); if (liberado(r, hoje) || (r && r.situacao === "aguarda")) continue;
    if (com.has(k)) { const x = Object.assign({}, r || {}, { k, materia: materiaDe(k), teoria: null, precisao: null, situacao: "praticado" }); grava.push(x); out.praticado.push(k); }
    else out.aguarda.push(k);
  }
  const avisar = flag == null && ativos.size > 0 && (out.praticado.length || out.aguarda.length);
  await DB.run(["estudos", "meta"], t => { grava.forEach(r => t.put("estudos", r)); t.put("meta", { k: FEITA, v: 1 }); if (avisar) t.put("meta", { k: AVISO, v: { praticado: out.praticado, aguarda: out.aguarda } }); });
  return out;
}

/* ---------- cronograma previsto (opcional): só para a projeção e para ordenar a lista; nunca libera ---------- */
export const RX_MOD = /^[a-z][a-z0-9_-]{0,38}:[A-Za-z0-9_-]{1,20}$/;
/** Arquivo `tj-cronograma`: {formato, versaoFormato: 1, nome?, semanas: [["dc:07", "adm:09"], …]}. Devolve o que guardar ou lança o motivo. */
export function lerCronograma(o) {
  if (!o || o.formato !== "tj-cronograma") throw new Error("Este arquivo não é de cronograma (formato tj-cronograma).");
  if ((o.versaoFormato || 0) > 1) throw new Error("Arquivo de uma versão mais nova do app. Atualize o app antes.");
  if (!Array.isArray(o.semanas) || !o.semanas.length || o.semanas.length > 80) throw new Error("O cronograma precisa da lista “semanas”.");
  const vistos = new Set();
  o.semanas.forEach((s, i) => { if (!Array.isArray(s) || s.length > 60) throw new Error(`Semana ${i + 1}: lista de módulos inválida.`); s.forEach(k => { if (typeof k !== "string" || !RX_MOD.test(k)) throw new Error(`Semana ${i + 1}: módulo inválido (${String(k).slice(0, 40)}). Use “materia:módulo”.`); if (vistos.has(k)) throw new Error(`Semana ${i + 1}: ${k} aparece mais de uma vez.`); vistos.add(k); }); });
  return { nome: typeof o.nome === "string" ? o.nome.slice(0, 80) : null, semanas: o.semanas };
}
/** Ainda por estudar, na ordem do cronograma: [{semana (1…), ks}] só com o que não está liberado. */
export const pendentes = (crono, lib) => ((crono && crono.semanas) || []).map((ks, i) => ({ semana: i + 1, ks: ks.filter(k => !lib(k)) })).filter(s => s.ks.length);

/** Quando cada módulo ainda não estudado entraria, terminando a teoria em `fim`. Só para a projeção.
 *  aguarda: módulos do app sem teoria, na ordem da matéria; crono: cronograma ou null; existe(k): está no app; materia(id): a matéria tem conteúdo no app.
 *  Módulo do cronograma que não está no app entra como estimativa (hip); quando for importado, o real toma o lugar dele. Fora do cronograma: proporcional por matéria. */
export function entradas({ aguarda, crono, lib, existe, materia, dia, fim }) {
  const N = Math.max(1, fim - dia + 1), quando = f => Math.min(fim, dia + Math.floor(f * N)), out = [], ja = new Set(), sem = pendentes(crono, lib);
  sem.forEach((s, i) => { const ks = s.ks.filter(k => existe(k) || materia(materiaDe(k))); ks.forEach((k, j) => { ja.add(k); out.push({ k, dia: quando((i + (j + 0.5) / ks.length) / sem.length), hip: !existe(k) }); }); });
  const por = new Map(); for (const k of aguarda) if (!ja.has(k)) { const m = materiaDe(k); if (!por.has(m)) por.set(m, []); por.get(m).push(k); }
  for (const ks of por.values()) ks.forEach((k, j) => out.push({ k, dia: quando((j + 0.5) / ks.length), hip: false }));
  return out.sort((a, b) => a.dia - b.dia || (a.k < b.k ? -1 : 1));
}
/** Data sugerida para concluir a teoria quando a pessoa ainda não escolheu: 70% do caminho até a prova. */
export const fimPadrao = (dia, limite) => dia + Math.round((limite - dia) * 0.7);
