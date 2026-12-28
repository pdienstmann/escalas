import test from "node:test";
import assert from "node:assert/strict";
import { criarExemplo } from "./seed.js";
import { controleMes, calcularDia, somaDias } from "./engine.js";
import { inscAplicar, inscEntrar, inscHoras, inscLivres, inscMotivo, inscPrazo, inscSair, inscSituacao, inscSoDoGm, inscVisao } from "./inscricao.js";

const D = "2026-12-10", T = (s) => Date.parse(`${s}:00-03:00`), AGORA = T("2026-12-01T10:00");
const pag = (regras = {}, vaga = {}) => ({ id: "p1", nome: "NATAL", aberta: true, regras: { teto: false, maxSeguidas: 0, ...regras }, vagas: [{ id: "v1", dia: D, posto: "parcao", hs: [["15:00", "01:00"], ["19:00", "01:00"]], qtd: 1, ...vaga }] });
const base = () => { const d = criarExemplo(); d._versao = 1; return d; };
const livresNoDia = (d, dia = D) => { const oc = new Set(calcularDia(d, dia).designacoes.map((x) => x.gm)); const fora = new Set(d.ocorrencias.filter((o) => o.gm && o.de <= dia && (o.ate || o.de) >= dia).map((o) => o.gm)); return d.gms.filter((g) => !oc.has(g.id) && !fora.has(g.id) && !g.naoFazHE); };
const doDia = (d) => { const x = calcularDia(d, D).designacoes.find((y) => y.ini === 420 && y.fim === 1140 && y.nat === "normal" && y.posto) || calcularDia(d, D).designacoes.find((y) => y.ini === 420 && y.fim === 1140 && y.posto); return d.gms.find((g) => g.id === x.gm); };
const entra = (d, p, gm, h = 0, quando = AGORA, id = "n" + gm.id) => ({ ...inscAplicar(d, inscEntrar(d, p, "v1", h, gm, quando, id, { disp: "cel" }).ops), _versao: Math.random() });

test("inscrição vira HE na escala e ocupa a vaga; a segunda pessoa não entra", () => {
  const d = base(), p = pag(), [a, b] = d.gms.filter((g) => !inscMotivo(d, p, p.vagas[0], 0, g, AGORA)); const e = entra(d, p, a);
  assert.ok(calcularDia(e, D).designacoes.some((x) => x.gm === a.id && x.posto === "parcao" && x.nat === "he" && x.ini === 900 && x.fim === 1500));
  assert.equal(inscLivres(e, p.vagas[0]), 0); assert.throws(() => inscEntrar(e, p, "v1", 0, b, AGORA, "z"), /última vaga/);
});
test("horários diferentes dividem as mesmas vagas", () => { const d = base(), p = pag({}, { qtd: 2 }), l = d.gms.filter((g) => !inscMotivo(d, p, p.vagas[0], 0, g, AGORA)); const e = entra(entra(d, p, l[0], 0), p, l[1], 1); assert.equal(inscLivres(e, p.vagas[0]), 0); });
test("prazo para sair: em dias vale até o fim do dia; em horas conta do começo do serviço", () => {
  assert.equal(inscPrazo(pag({ cancela: 5 }), D, "15:00", "01:00"), T("2026-12-06T00:00") - 1); assert.equal(inscPrazo(pag({ cancela: 12, cancelaUn: "horas" }), D, "15:00", "01:00"), T("2026-12-10T03:00")); assert.equal(inscPrazo(pag({ cancela: null }), D, "15:00", "01:00"), null);
  assert.equal(inscPrazo(pag({ cancela: 0 }), D, "15:00", "01:00"), T("2026-12-10T15:00"));
  const d = base(), p = pag({ cancela: 5 }), g = d.gms.find((x) => !inscMotivo(d, p, p.vagas[0], 0, x, AGORA)), e = entra(d, p, g);
  assert.throws(() => inscSair(e, p, "v1", g, T("2026-12-06T00:00"), "cel"), /prazo/); const f = inscAplicar(e, inscSair(e, p, "v1", g, T("2026-12-05T23:59"), "cel").ops); assert.equal(f.ocorrencias.length, d.ocorrencias.length);
  assert.throws(() => inscSair(e, pag({ cancela: null }), "v1", g, AGORA), /prazo/); assert.throws(() => inscSair(e, p, "v1", d.gms.find((x) => x.id !== g.id), AGORA), /não está/);
});
test("só sai pelo mesmo aparelho", () => { const d = base(), p = pag(), g = d.gms.find((x) => !inscMotivo(d, p, p.vagas[0], 0, x, AGORA)), e = entra(d, p, g); for (const x of ["outro", ""]) { assert.throws(() => inscSair(e, p, "v1", g, AGORA, x), /outro aparelho/); assert.equal(inscVisao(e, p, g, AGORA, x).minhas[0].pode, false); } assert.equal(inscVisao(e, p, g, AGORA, "cel").minhas[0].pode, true); });
test("abre e fecha na hora marcada", () => { const p = pag({ abre: "2026-12-01T08:00", fecha: "2026-12-05T18:00" }); assert.equal(inscSituacao(p, T("2026-12-01T07:59")), "espera"); assert.equal(inscSituacao(p, AGORA), "aberta"); assert.equal(inscSituacao(p, T("2026-12-05T18:00")), "encerrada"); assert.equal(inscSituacao({ ...p, aberta: false }, AGORA), "fechada"); });
test("quem está de serviço, de férias ou marcado sem HE não entra; dia fechado também não", () => {
  const d = base(), p = pag(), v = p.vagas[0], g = doDia(d); assert.match(inscMotivo(d, p, v, 0, g, AGORA), /de serviço/); assert.equal(inscMotivo(d, p, v, 1, g, AGORA), "");
  const l = livresNoDia(d).find((x) => !inscMotivo(d, p, v, 0, x, AGORA)); assert.equal(inscMotivo(d, p, v, 0, l, AGORA), ""); assert.match(inscMotivo({ ...d, ocorrencias: [...d.ocorrencias, { id: "f", tipo: "FERIAS", gm: l.id, de: "2026-12-01", ate: "2026-12-20" }] }, p, v, 0, l, AGORA), /férias/);
  assert.match(inscMotivo(d, p, v, 0, { ...l, naoFazHE: true }, AGORA), /não fazes/); assert.match(inscMotivo({ ...d, controle: [...(d.controle || []), { id: "x", tipo: "FECHADO", dia: D }] }, p, v, 0, l, AGORA), /fechada/); assert.match(inscMotivo(d, p, v, 0, l, T("2026-12-10T13:01")), /prazo/);
});
test("horas seguidas: 12h de serviço + 6h pode com 18, não com 16", () => { const d = base(), g = doDia(d), v = pag().vagas[0]; assert.equal(inscMotivo(d, pag({ maxSeguidas: 18 }), v, 1, g, AGORA), ""); assert.match(inscMotivo(d, pag({ maxSeguidas: 16 }), v, 1, g, AGORA), /18h seguidas/); });
test("limites por pessoa, por dia, por habilitação e de horas no mês", () => {
  const d = base(), p = pag({ maxPessoa: 1, umPorDia: false }); p.vagas.push({ id: "v2", dia: "2026-12-14", posto: "parcao", hs: [["15:00", "01:00"]], qtd: 3 }, { id: "v3", dia: D, posto: "ceu", hs: [["02:00", "06:00"]], qtd: 3 });
  const g = d.gms.find((x) => p.vagas.every((v) => !inscMotivo(d, p, v, 0, x, AGORA))), e = entra(d, p, g); assert.match(inscMotivo(e, p, p.vagas[1], 0, g, AGORA), /máximo de 1/);
  assert.match(inscMotivo(e, { ...p, regras: { ...p.regras, maxPessoa: 0, umPorDia: true } }, p.vagas[2], 0, g, AGORA), /neste dia/); assert.match(inscMotivo(d, pag({ grupo: "GRUPO X" }), p.vagas[0], 0, g, AGORA), /GRUPO X/);
  const x = inscHoras(inscSoDoGm(d, g.id), g.id)("2026-12"), t = (h) => ({ ...d, _versao: "t" + h, controle: [...(d.controle || []), { id: "aj", tipo: "HE", ajusteMes: "2026-12", gm: g.id, min: h * 60 - x }] }); assert.equal(inscMotivo(t(50), pag({ teto: true }), p.vagas[0], 0, g, AGORA), ""); assert.match(inscMotivo(t(51), pag({ teto: true }), p.vagas[0], 0, g, AGORA), /extras no mês/);
});
test("as contas só com o GM dão o mesmo que as contas com todo mundo", () => {
  const d = base(); for (const mes of ["2026-11", "2026-12"]) { const todos = controleMes(d, mes); const esp = new Map(d.gms.map((g) => { const l = todos.get(g.id); return [g.id, l.he + l.prevista + l.transporte]; })); for (const g of d.gms) assert.equal(inscHoras(inscSoDoGm(d, g.id), g.id)(mes), esp.get(g.id), g.nome); }
});
test("vaga trazida do quadro some quando a escalante cobre por fora", () => {
  const d = base(); let f, dia = D; for (let i = 0; i < 10 && !f; i++) { dia = somaDias(D, i); f = calcularDia(d, dia).furos.find((x) => x.turno === "t2"); } const v = { id: "v1", dia, posto: f.posto, hs: [["07:00", "13:00"]], qtd: f.faltam, furo: true }; assert.equal(inscLivres(d, v), f.faltam);
  const e = { ...d, _versao: 9, ocorrencias: [...d.ocorrencias, ...livresNoDia(d, dia).slice(0, f.faltam).map((g, i) => ({ id: "h" + i, tipo: "HE", gm: g.id, de: dia, ini: "07:00", fim: "13:00", posto: f.posto }))] }; assert.equal(inscLivres(e, v), 0);
});
test("a visão do GM não leva dados de outras pessoas além dos nomes, e nem isso se a regra mandar", () => {
  const d = base(), p = pag({ nomes: false }), [a, b] = d.gms.filter((g) => !inscMotivo(d, p, p.vagas[0], 0, g, AGORA)), e = entra(d, p, a); assert.ok(!JSON.stringify(inscVisao(e, p, b, AGORA)).includes(a.nome)); const v = inscVisao(e, { ...p, regras: { ...p.regras, nomes: true } }, b, AGORA); assert.match(v.dias[0].vagas[0].nomes[0], new RegExp(a.nome)); assert.ok(!JSON.stringify(v).includes(a.id)); assert.equal(inscVisao(e, p, a, AGORA).minhas.length, 1);
});
