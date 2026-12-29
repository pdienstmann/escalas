// G2: retirada dos materiais dos postos no fim do serviço. Regras puras, usadas pela tela e pelo servidor.
// Fica à parte da escala: nada aqui muda a escala, e a lista é sempre montada em cima da escala do momento.
import { calcularDia, fmtHm, postoAtivoEm } from "./engine.js";

export const G2_MATERIAIS = ["Câmera", "HT", "Spark", "Chaves", "Talonário"];
export const G2_AREAS = ["CENTRO", "CANUDOS", "SANTO AFONSO", "BOA SAÚDE", "LOMBA GRANDE", "SÃO JORGE", "KEPHAS"];
export const G2_PODE = { // o que cada setor faz na lista
  escalante: ["marcar", "nao", "tirar", "mat", "vtr", "usando", "enviar", "dispensar", "area", "varea", "nunca", "sempre", "pedidos", "prazo"],
  sala: ["marcar", "nao", "tirar", "mat", "vtr", "usando", "enviar", "dispensar", "area", "varea", "nunca", "sempre", "pedidos", "prazo"],
  reserva: [], // só vê as viaturas e os postos da G2
  inspetor: ["marcar", "nao", "tirar", "mat"],
  gm: ["marcar", "tirar"],
  logistica: [], // só vê as viaturas designadas
};
const g2Norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const G2_TOKENS = { CENTRO: /\bCENTRO\b/, CANUDOS: /CANUDOS/, "SANTO AFONSO": /S(AN)?TO\.? ?AFON|S\. ?AFONSO/, "BOA SAÚDE": /BOA SAUDE|B\. ?SAUDE/, "LOMBA GRANDE": /LOMBA/, "SÃO JORGE": /S(AO|\.)? ?JORGE/, KEPHAS: /KEPHAS/ };
export const g2AreasDoTexto = (t) => { const x = g2Norm(t); return G2_AREAS.filter((a) => G2_TOKENS[a].test(x)); };
// pedidos pelo link: até quanto tempo antes de sair o GM pode pedir, e a sala pode abrir ou fechar um turno na mão
export const G2_PRAZOS = [[0, "a hora de sair"], [30, "30 minutos antes de sair"], [60, "1 hora antes de sair"], [90, "1 hora e meia antes de sair"], [120, "2 horas antes de sair"], [180, "3 horas antes de sair"]];
export const g2Prazo = (linhas) => (Number.isInteger(linhas.cfg?.prazo) ? linhas.cfg.prazo : 60);
export const g2ModoLink = (linhas, dia, turno) => linhas[`d|${dia}`]?.link?.[turno] || ""; // "fechado", "aberto" (vale até a hora de sair) ou "" (segue o prazo)
export const g2Ate = (linhas, dia, fim) => fim - (g2ModoLink(linhas, dia, g2Turno(fim)) === "aberto" ? 0 : g2Prazo(linhas));
export function g2Fechado(linhas, dia, fim, agora) { // por que o GM não pode mais pedir ("" = pode)
  if (g2ModoLink(linhas, dia, g2Turno(fim)) === "fechado") return "A sala de operações fechou os pedidos de G2 deste turno. Se precisar, fala com a sala.";
  const ate = g2Ate(linhas, dia, fim); return agora != null && agora > ate ? `Quem sai às ${fmtHm(fim)} podia pedir até as ${fmtHm(ate)}. Se ainda precisar, fala com a sala de operações.` : "";
}
// posto aberto na hora, que não está na escala: o nome vai no próprio código ("x:NOME")
export const g2PostoAvulso = (id) => (/^x:/.test(id || "") ? { id, nome: id.slice(2), tipo: "posto" } : null);
export const g2Id = (dia, posto, fim) => `${dia}|${posto}|${fim}`;
// postos em que se pode pedir G2 neste dia: os excluídos e os que só valem em outra data (evento, inscrição) ficam de fora
export function g2Postos(data, dia) {
  const insc = data.inscricoes || [], usado = (p) => !insc.some((x) => x.secao && x.secao === p.secao) || Object.values(p.vagas || {}).some(Boolean) || insc.some((x) => (x.vagas || []).some((v) => v.posto === p.id && v.dia === dia)) || data.ocorrencias.some((o) => o.posto === p.id && o.de <= dia && (o.ate || o.de) >= dia);
  return data.postos.filter((p) => !g2EhVtr(p) && p.tipo !== "reserva" && !p.apagado && postoAtivoEm(p, dia) && usado(p));
}
export const g2PedidoDoGm = (i) => (i && i.estado !== "cancelado" ? i.por?.find((x) => x.gm) || null : null); // foi o GM do posto que pediu?
// o GM pediu e a sala respondeu "não precisa": ele tem que ficar sabendo
export const g2Negado = (linhas, dia, gm) => { const nao = linhas[`d|${dia}`]?.nao || []; return Object.values(linhas).filter((i) => i?.posto && i.dia === dia && i.estado === "cancelado" && nao.includes(i.id) && i.por?.some((x) => x.gm === gm)).sort((a, b) => b.fim - a.fim)[0] || null; };
export const g2EhVtr = (p) => p?.tipo === "vtr" || p?.tipo === "moto";
export const g2NomePosto = (p, cd) => (p ? cd?.ajustesPosto?.get(p.id)?.prefixo?.nome || p.nome : "—");
const g2Sub = (p, cd) => cd?.ajustesPosto?.get(p.id)?.area?.sub ?? p.sub ?? "";

// quem sai de cada posto e a que horas. Intervalo de almoço (até 2 h) não conta como saída.
export function g2Saidas(data, dia) {
  const cd = calcularDia(data, dia), fora = new Set(["reserva"]), r = new Map();
  for (const p of data.postos) {
    if (g2EhVtr(p) || fora.has(p.tipo)) continue;
    const ds = cd.designacoes.filter((d) => d.posto === p.id).sort((a, b) => a.ini - b.ini), porGm = [];
    for (const d of ds) { const u = porGm.find((x) => x.gm === d.gm && d.ini - x.fim <= 120); if (u) u.fim = Math.max(u.fim, d.fim); else porGm.push({ gm: d.gm, ini: d.ini, fim: d.fim }); }
    for (const x of porGm) {
      const id = g2Id(dia, p.id, x.fim), s = r.get(id) || { id, posto: p.id, fim: x.fim, gms: [], rende: [] };
      s.gms.push(x.gm); r.set(id, s);
    }
    for (const s of r.values()) if (s.posto === p.id) s.rende = [...new Set(porGm.filter((x) => !s.gms.includes(x.gm) && x.ini <= s.fim && x.fim > s.fim).map((x) => x.gm))]; // alguém continua no posto: o material fica
  }
  return [...r.values()].sort((a, b) => a.fim - b.fim || data.postos.findIndex((p) => p.id === a.posto) - data.postos.findIndex((p) => p.id === b.posto));
}
// viaturas em serviço perto de um horário, já com a troca de prefixo e a guarnição do momento
export function g2Viaturas(data, dia, linhas = {}) {
  const cd = calcularDia(data, dia), nome = new Map(data.gms.map((g) => [g.id, g.nome]));
  // viatura que não está na escala, incluída pela sala: vale o turno inteiro
  const extras = Object.values(linhas).filter((x) => x?.dia === dia && /^x:/.test(x.slot || "") && x.usando?.nome).map((x) => { const [ini, fim] = /:noite$/.test(x.slot) ? [1080, 1920] : [360, 1200]; return { id: x.slot, tipo: "vtr", avulsa: true, escala: "", nome: x.usando.nome, sub: "", areas: [], fa: "", ini, fim, ds: [{ gm: "", ini, fim }], gente: () => x.usando.gente || "", daEscala: () => "" }; });
  return data.postos.filter(g2EhVtr).map((p) => {
    const ds = cd.designacoes.filter((d) => d.posto === p.id), u = linhas[`v|${dia}|${p.id}`]?.usando || {}, fa = cd.fa.find((o) => o.posto === p.id), sub = g2Sub(p, cd);
    return { id: p.id, tipo: p.tipo, escala: g2NomePosto(p, cd), nome: u.nome || g2NomePosto(p, cd).replace(/^(NOITE|DIA) /, ""), sub, areas: sub === (p.sub ?? "") && linhas.cfg?.varea?.[p.id] ? linhas.cfg.varea[p.id] : g2AreasDoTexto(sub), // área trocada no dia vale pelo texto do dia
      fa: fa && !u.nome ? (fa.tipo === "FA" ? "em FA" : "fora do serviço") : "",
      ini: ds.length ? Math.min(...ds.map((d) => d.ini)) : null, fim: ds.length ? Math.max(...ds.map((d) => d.fim)) : null, ds,
      gente(h) { return u.gente || this.daEscala(h); }, daEscala: (h) => [...new Map(ds.filter((d) => h == null || (d.ini < h && d.fim >= h)) // na rendição, vale quem está encerrando o turno
       .map((d) => [d.gm, d.funcao])).entries()].map(([g, f]) => `${nome.get(g) || "?"}${f === "Motorista" ? " (motorista)" : ""}`).join(" e ") };
  }).concat(extras);
}
// o material do dia é da viatura do dia e o da noite é da viatura da noite, buscado antes de o posto encerrar
export const g2Turno = (h) => (h > 420 && h <= 1140 ? "dia" : "noite");
export const g2DoTurno = (v, h) => { // trabalha pelo menos 3 h dentro do turno do posto (a da noite que entra às 18h não é do dia)
  if (v.avulsa) return v.id.endsWith(`:${g2Turno(h)}`); // incluída à mão: quem sabe até que horas ela vai é a sala
  const [a, b] = g2Turno(h) === "dia" ? [420, 1140] : h <= 420 ? [-300, 420] : [1140, 1860], n = new Map(); for (const d of v.ds) n.set(d.gm, (n.get(d.gm) || 0) + Math.max(0, Math.min(d.fim, b) - Math.max(d.ini, a))); return Math.max(0, ...n.values()) >= 180; };
// tem que ser do mesmo turno e estar em serviço até o posto encerrar: nem saiu antes, nem é a que está entrando
export const g2EmServico = (v, h) => g2DoTurno(v, h) && (v.avulsa || v.ds.some((d) => d.ini < h && d.fim >= h));
export const g2AreasPosto = (linhas, p) => { const a = linhas.cfg?.area?.[p.id]; return Array.isArray(a) ? a : a != null ? [a].filter(Boolean) : g2AreasDoTexto(p.nome); };
export const g2Nunca = (linhas, posto) => !!linhas.cfg?.nunca?.includes(posto);
// sugestão de viatura: a área do posto pesa mais; depois quem costuma buscar ali; depois quem tem menos paradas
export function g2Sugerir(data, dia, linhas, posto, fim, vtrs = g2Viaturas(data, dia, linhas)) {
  const p = data.postos.find((x) => x.id === posto) || g2PostoAvulso(posto); if (!p) return null;
  const areas = g2AreasPosto(linhas, p), hab = linhas.cfg?.hab?.[posto] || {}, carga = (id) => Object.values(linhas).filter((i) => i?.posto && i.dia === dia && i.vtr === id && i.fim === fim && i.estado === "pedido").length;
  const l = vtrs.filter((v) => v.tipo === "vtr" && !v.avulsa && !v.fa && g2EmServico(v, fim)).map((v) => { const a = areas.findIndex((x) => v.areas.includes(x)), h = Math.min(6, hab[v.id] || 0); return { v, a, n: a < 0 && !h ? 0 : (a >= 0 ? 10 : 0) + h + (/ESCOLA/.test(g2Norm(v.sub)) ? 0 : 2) }; })
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || carga(a.v.id) - carga(b.v.id) || a.a - b.a);
  return l[0]?.v || null;
}
// a chegada na reserva deixou de ser controlada: o que foi marcado antes volta a valer como pedido comum
export function g2Normal(linhas) { for (const i of Object.values(linhas)) if (i?.posto) { if (i.estado === "reserva") i.estado = "pedido"; delete i.falta; delete i.chegou; } return linhas; }
export const g2Itens = (linhas, dia) => Object.values(linhas).filter((i) => i?.posto && i.dia === dia && i.estado !== "cancelado").sort((a, b) => a.fim - b.fim);
// nomes de quem entrega o material: os da escala de agora mais quem pediu estando fora dela
export function g2Gente(data, item, saidas) {
  const s = saidas.find((x) => x.id === item.id), nome = new Map(data.gms.map((g) => [g.id, g.nome]));
  return [...new Set([...(s?.gms || []), ...(item.gms || [])])].map((g) => nome.get(g)).concat(item.quem || "").filter(Boolean);
}
// o que a viatura precisa saber, no formato que fica guardado quando a mensagem é enviada
export function g2Retrato(data, dia, linhas, slot, saidas = g2Saidas(data, dia), vtrs = g2Viaturas(data, dia, linhas)) {
  const v = vtrs.find((x) => x.id === slot), cd = calcularDia(data, dia), its = g2Itens(linhas, dia).filter((i) => i.vtr === slot && i.estado === "pedido");
  return { nome: v?.nome || "—", sub: v?.sub || "", gente: v ? v.gente(its[0]?.fim ?? null) || v.gente(null) : "",
    itens: its.map((i) => ({ id: i.id, posto: g2NomePosto(data.postos.find((p) => p.id === i.posto) || g2PostoAvulso(i.posto), cd), fim: i.fim, gente: g2Gente(data, i, saidas).join(" e "), mat: i.mat || [], obs: i.obs || "" })) };
}
// diferença entre o que foi enviado e como está agora (troca de viatura, de guarnição, de GM, posto a mais ou a menos)
export function g2Diferencas(antes, agora) {
  if (!antes) return [];
  const r = [], A = new Map(antes.itens.map((i) => [i.id, i])), B = new Map(agora.itens.map((i) => [i.id, i]));
  if (antes.nome !== agora.nome) r.push(`Viatura: ${antes.nome} → ${agora.nome}`);
  if (antes.gente !== agora.gente && agora.itens.length) r.push(`Guarnição: ${agora.gente || "sem guarnição"}`);
  for (const [id, i] of B) { const a = A.get(id);
    if (!a) r.push(`Entrou: ${i.posto}, ${fmtHm(i.fim)}`);
    else { if (a.gente !== i.gente) r.push(`${i.posto}: agora é ${i.gente || "sem GM"}`); if (a.mat.join() !== i.mat.join()) r.push(`${i.posto}: ${i.mat.join(", ") || "materiais a conferir"}`); if (a.obs !== i.obs) r.push(`${i.posto}: ${i.obs || "sem observação"}`); } }
  for (const [id, i] of A) if (!B.has(id)) r.push(`Saiu: ${i.posto}, ${fmtHm(i.fim)} (não precisa mais buscar)`);
  return r;
}
export function g2Mensagem(dia, r, mudou = []) {
  const d = new Date(dia + "T12:00:00Z"), sem = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][d.getUTCDay()], hs = [...new Set(r.itens.map((i) => i.fim))]; let n = 0;
  return [`*${mudou.length ? "CORREÇÃO · " : ""}G2 · RETIRADA DE MATERIAIS*`, `${sem.charAt(0).toUpperCase() + sem.slice(1)}, ${dia.slice(8)}/${dia.slice(5, 7)}`, "", `🚓 *${r.nome}*${r.sub ? ` · ${r.sub}` : ""}`, ...(r.gente ? [`Guarnição: ${r.gente}`] : []),
    ...(mudou.length ? ["", "*O que mudou:*", ...mudou.map((x) => `• ${x}`)] : []),
    ...(r.itens.length ? hs.flatMap((h) => ["", `⏰ *Buscar antes das ${fmtHm(h)}*`, ...r.itens.filter((i) => i.fim === h).flatMap((i) => [`${++n}. *${i.posto}*${i.gente ? ` · GM ${i.gente}` : ""}`, `    ${i.mat.length ? i.mat.join(", ") : "Conferir os materiais no posto"}`, ...(i.obs ? [`    Obs.: ${i.obs}`] : [])])]) : ["", "Nenhuma retirada para esta viatura agora."]),
    "", ...(mudou.length ? ["Vale esta lista. Desconsidere a anterior."] : []), ...(r.itens.length ? [`${n === 1 ? "1 posto" : `${n} postos`}. Entregar tudo na reserva de armamento.`] : [])].join("\n");
}
// postos que ficam sem ninguém e ainda não receberam resposta: nem "buscar", nem "não precisa"
export function g2SemResposta(linhas, dia, saidas) {
  const d = linhas[`d|${dia}`] || {}, nao = new Set(d.nao || []), horas = new Set(d.horas || []);
  return saidas.filter((s) => !s.rende.length && !g2Nunca(linhas, s.posto) && !nao.has(s.id) && !horas.has(s.fim) && !(linhas[s.id]?.posto && linhas[s.id].estado !== "cancelado"));
}
// lembrete: horários de saída nas próximas 3 h (ou já vencidos) que ainda têm G2 por resolver
export function g2Lembretes(data, dia, linhas, agora, saidas = g2Saidas(data, dia)) {
  if (agora == null) return [];
  const its = g2Itens(linhas, dia), semResp = g2SemResposta(linhas, dia, saidas);
  return [...new Set([...saidas.map((s) => s.fim), ...its.map((i) => i.fim)])].sort((a, b) => a - b).filter((h) => h - agora <= 180 && h - agora >= -60).map((h) => {
    const g = its.filter((i) => i.fim === h), ab = g.filter((i) => i.estado === "pedido"), sair = h < agora ? [] : semResp.filter((s) => s.fim === h); // encerrou sem resposta: não se cobra mais
    const semVtr = ab.filter((i) => !i.vtr).length, semMsg = ab.filter((i) => i.vtr && !linhas[`v|${dia}|${i.vtr}`]?.envio?.itens.some((x) => x.id === i.id)).length;
    return { h, falta: h - agora, pedidos: g.length, semVtr, semMsg, sair: sair.length, marcar: sair.length > 0 };
  }).filter((x) => x.semVtr || x.semMsg || x.marcar);
}
// folha do dia que está valendo para um GM: de madrugada (e até 2 h depois da saída) ainda é a de ontem
export function g2DoGm(data, gm, hoje, ontem, minuto) {
  const de = (dia, m) => { const cd = calcularDia(data, dia), l = []; for (const d of cd.designacoes.filter((x) => x.gm === gm && x.posto).sort((a, b) => a.ini - b.ini)) { const u = l.find((x) => x.posto === d.posto && d.ini - x.fim <= 120); if (u) u.fim = Math.max(u.fim, d.fim); else l.push({ posto: d.posto, ini: d.ini, fim: d.fim }); }
    return l.filter((x) => m <= x.fim + 120).map((x) => ({ dia, ...x })); };
  const o = de(ontem, minuto + 1440).filter((x) => x.fim > 1440); if (o.length && minuto < 720) return o[0];
  const h = de(hoje, minuto); return h.find((x) => x.ini <= minuto && x.fim >= minuto) || h[0] || null;
}

// aplica uma ação às linhas guardadas; devolve as chaves que mudaram (ou lança erro com texto para a tela)
export function g2Aplicar(linhas, op, { quem, setor, quando }) {
  if (!G2_PODE[setor]?.includes(op.a)) throw new Error("Seu acesso não permite isso.");
  const txt = (v, n) => String(v ?? "").trim().slice(0, n), diaOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d), mats = (m) => G2_MATERIAIS.filter((x) => Array.isArray(m) && m.includes(x)), cfg = () => (linhas.cfg ||= {});
  const anota = (i, t) => { i.log = [...(i.log || []), { q: quando, quem, setor, t }].slice(-30); };
  if (op.a === "marcar") {
    const fim = Number(op.fim), posto = txt(op.posto, 64); if (!diaOk(op.dia) || !posto || !Number.isInteger(fim) || fim < 0 || fim > 2880) throw new Error("Pedido inválido.");
    const nao = setor === "gm" && op.agora != null && g2Fechado(linhas, op.dia, fim, op.agora); if (nao) throw new Error(nao);
    const id = g2Id(op.dia, posto, fim), volta = setor !== "gm" && linhas[id]?.estado === "cancelado" && linhas[id].por?.some((x) => x.gm); if (volta) Object.assign(linhas[id], { estado: "pedido", vtr: "" }); // a sala voltou atrás: o pedido do GM volta inteiro
    const novo = !linhas[id] || linhas[id].estado === "cancelado", i = novo ? { id, dia: op.dia, posto, fim, gms: [], mat: cfg().mat?.[posto] || [], obs: "", vtr: "", estado: "pedido", por: [], criado: quando, log: linhas[id]?.log } : linhas[id], ch = [id];
    if (op.gm) { // cada GM tem um pedido por dia: o novo toma o lugar do anterior
      for (const o of Object.values(linhas)) if (o?.posto && o.id !== id && o.dia === op.dia && o.estado === "pedido" && o.por?.some((x) => x.gm === op.gm)) { o.por = o.por.filter((x) => x.gm !== op.gm); o.gms = (o.gms || []).filter((g) => g !== op.gm); if (!o.por.length) o.estado = "cancelado"; anota(o, "Mudou de posto ou horário"); ch.push(o.id); }
      if (!i.gms.includes(op.gm)) i.gms.push(op.gm);
    }
    if (op.avulso) i.avulso = 1; // incluído à mão pela sala: não depende da escala
    if (op.quem != null) i.quem = txt(op.quem, 60);
    const dn = linhas[`d|${op.dia}`]; if (dn?.nao?.includes(id)) { dn.nao = dn.nao.filter((x) => x !== id); ch.push(`d|${op.dia}`); } // mudou de "não precisa" para "buscar"
    if (op.mat) { i.mat = mats(op.mat); if (i.mat.length) { (cfg().mat ||= {})[posto] = i.mat; ch.push("cfg"); } }
    if (op.obs != null) i.obs = txt(op.obs, 160);
    if (!i.por.some((x) => x.setor === setor && (x.gm || "") === (op.gm || ""))) i.por.push({ setor, quem, q: quando, ...(op.gm ? { gm: op.gm } : {}) });
    anota(i, "Pediu"); linhas[id] = i; return [...new Set(ch)];
  }
  if (op.a === "usando" || op.a === "enviar") {
    const k = `v|${op.dia}|${txt(op.slot, 64)}`; if (!diaOk(op.dia) || !op.slot) throw new Error("Viatura inválida.");
    const v = (linhas[k] ||= { dia: op.dia, slot: op.slot });
    if (op.a === "usando") { v.usando = { nome: txt(op.nome, 40), gente: txt(op.gente, 120), quem, q: quando }; if (!v.usando.nome && !v.usando.gente) delete v.usando;
      const ch = [k]; if (/^x:/.test(op.slot) && !v.usando?.nome) { delete v.usando; for (const x of Object.values(linhas)) if (x?.posto && x.dia === op.dia && x.vtr === op.slot) { x.vtr = ""; ch.push(x.id); } } return ch; }
    const r = op.retrato || {}; v.envio = { q: quando, quem, nome: txt(r.nome, 60), sub: txt(r.sub, 120), gente: txt(r.gente, 160), itens: (Array.isArray(r.itens) ? r.itens : []).slice(0, 80).map((i) => ({ id: txt(i.id, 120), posto: txt(i.posto, 80), fim: Number(i.fim) || 0, gente: txt(i.gente, 160), mat: mats(i.mat), obs: txt(i.obs, 160) })) };
    for (const x of v.envio.itens) { const p = linhas[x.id]?.posto; if (p && !/^x:/.test(op.slot) && !linhas[x.id].contou) { const h = ((cfg().hab ||= {})[p] ||= {}); h[op.slot] = (h[op.slot] || 0) + 1; linhas[x.id].contou = 1; } } // aprende quem costuma buscar onde
    return [k, "cfg", ...v.envio.itens.map((x) => x.id).filter((id) => linhas[id])];
  }
  if (op.a === "dispensar") { if (!diaOk(op.dia)) throw new Error("Dia inválido."); const k = `d|${op.dia}`, h = Number(op.fim), l = new Set(linhas[k]?.horas || []); op.sim === false ? l.delete(h) : l.add(h); linhas[k] = { ...linhas[k], dia: op.dia, horas: [...l] }; return [k]; }
  if (op.a === "nao") { if (!diaOk(op.dia)) throw new Error("Dia inválido."); const k = `d|${op.dia}`, s = new Set(linhas[k]?.nao || []), por = { ...linhas[k]?.naoPor }; for (const y of (Array.isArray(op.ids) ? op.ids : []).slice(0, 200)) { const x = txt(y, 120); if (op.sim === false) { s.delete(x); delete por[x]; } else { s.add(x); por[x] = { quem, q: quando }; } } linhas[k] = { ...linhas[k], dia: op.dia, nao: [...s], naoPor: por }; return [k]; }
  if (op.a === "area" || op.a === "varea") { (cfg()[op.a] ||= {})[txt(op.posto, 64)] = (Array.isArray(op.areas) ? op.areas : []).filter((x, n, l) => G2_AREAS.includes(x) && l.indexOf(x) === n); return ["cfg"]; }
  if (op.a === "pedidos") { if (!diaOk(op.dia) || !["dia", "noite"].includes(op.turno)) throw new Error("Dia inválido."); const k = `d|${op.dia}`, link = { ...linhas[k]?.link }; if (["fechado", "aberto"].includes(op.modo)) link[op.turno] = op.modo; else delete link[op.turno]; linhas[k] = { ...linhas[k], dia: op.dia, link }; return [k]; }
  if (op.a === "prazo") { if (!G2_PRAZOS.some(([m]) => m === op.min)) throw new Error("Prazo inválido."); cfg().prazo = op.min; return ["cfg"]; }
  if (op.a === "nunca") { const s = new Set(cfg().nunca || []), p = txt(op.posto, 64); if (op.sim) { s.add(p); cfg().sempre = (cfg().sempre || []).filter((x) => x !== p); } else s.delete(p); cfg().nunca = [...s]; return ["cfg"]; }
  if (op.a === "sempre") { const s = new Set(cfg().sempre || []); op.sim ? s.add(txt(op.posto, 64)) : s.delete(op.posto); cfg().sempre = [...s]; return ["cfg"]; }
  const i = linhas[op.id]; if (!i?.posto || i.estado === "cancelado") throw new Error("Este pedido não existe mais. A lista foi atualizada.");
  if (op.a === "tirar") {
    if (setor === "gm") { if (!i.por.some((x) => x.gm === op.gm)) throw new Error("Pedido de outra pessoa."); i.por = i.por.filter((x) => x.gm !== op.gm); i.gms = i.gms.filter((g) => g !== op.gm); if (!i.por.length) i.estado = "cancelado"; }
    else i.estado = "cancelado";
    anota(i, "Tirou da lista");
  } else if (op.a === "mat") { i.mat = mats(op.mat); if (op.obs != null) i.obs = txt(op.obs, 160); if (i.mat.length) (cfg().mat ||= {})[i.posto] = i.mat; anota(i, "Materiais: " + (i.mat.join(", ") || "nenhum")); return [i.id, "cfg"]; }
  else if (op.a === "vtr") { i.vtr = txt(op.slot, 64); anota(i, i.vtr ? "Escolheu a viatura" : "Tirou a viatura"); }
  return [i.id];
}
