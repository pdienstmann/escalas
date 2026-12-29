import test from "node:test";
import assert from "node:assert/strict";
import { pendencias, limparCache, somaDias, limitarExtensao, calcularDia, livroMes, resumoMes, intervalo, sugerir, saldoBH, minutosNoturnos, planejarCobertura } from "./engine.js";
import { criarExemplo } from "./seed.js";

const base = () => ({
  config: { tetoHE: 60, mesInicial: "2026-11" },
  equipes: [
    { id: "D1", tipo: "alternado", paridade: 0, periodo: "dia" }, { id: "D2", tipo: "alternado", paridade: 1, periodo: "dia" },
    { id: "N1", tipo: "alternado", paridade: 0, periodo: "noite" }, { id: "SEM", tipo: "semanal" },
  ],
  postos: [
    { id: "vtr", nome: "VTR 1317", vagas: { t2: 2, t3: 2 } },
    { id: "noite", nome: "NOITE VTR 1318", vagas: { t4: 1, t1: 1 } },
    { id: "hosp", nome: "HOSPITAL", vagas: { t2: 1, t3: 1 } },
  ],
  gms: [
    { id: "a", nome: "A", equipe: "D1", lotacao: { posto: "vtr", funcao: "Motorista", segmentos: [{ ini: "07:00", fim: "19:00" }] } },
    { id: "b", nome: "B", equipe: "D1", lotacao: { posto: "vtr", funcao: "Patrulheiro", segmentos: [{ ini: "07:00", fim: "19:00" }] } },
    { id: "c", nome: "C", equipe: "D2", lotacao: { posto: "vtr", funcao: "Motorista", segmentos: [{ ini: "07:00", fim: "19:00" }] } },
    { id: "n", nome: "N", equipe: "N1", lotacao: { posto: "noite", segmentos: [{ ini: "19:00", fim: "07:00" }] } },
    { id: "h", nome: "H", equipe: "SEM", lotacao: { posto: "hosp", segmentos: [{ ini: "07:00", fim: "12:00" }, { ini: "13:00", fim: "16:00" }, { ini: "16:00", fim: "18:00", tipo: "he" }] } },
  ],
  ocorrencias: [], _versao: 0,
});
// 2026-11-26 tem índice par? descobre o dia de D1
function diaDe(data, eq) { for (let d = 1; d < 5; d++) { const s = `2026-11-0${d}`; if (calcularDia(data, s).designacoes.some((x) => data.gms.find((g) => g.id === x.gm).equipe === eq)) return s; } }

test("intervalos atravessam a meia-noite", () => {
  assert.deepEqual(intervalo("19:00", "07:00"), [1140, 1860]);
  assert.deepEqual(intervalo("19:00", "01:00"), [1140, 1500]);
  assert.deepEqual(intervalo("01:00", "07:00"), [1500, 1860]);
  assert.deepEqual(intervalo("06:00", "12:00"), [360, 720]);
  assert.deepEqual(intervalo("18:00", "06:00"), [1080, 1800]);
  assert.equal(minutosNoturnos(1140, 1860), 420); // 22h–05h
});

test("12x36 alterna dias e folga retira o GM e abre furo", () => {
  const data = base();
  const d = diaDe(data, "D1");
  let cd = calcularDia(data, d);
  assert.equal(cd.furos.filter((f) => f.posto === "vtr").length, 0);
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: "a", de: d }); data._versao++;
  cd = calcularDia(data, d);
  assert.ok(!cd.designacoes.some((x) => x.gm === "a"));
  assert.deepEqual(cd.furos.filter((f) => f.posto === "vtr").map((f) => f.turno), ["t2", "t3"]);
  assert.equal(cd.afastados[0].tipo, "FOLGA");
});

test("HE cobre o furo, conta só no turno certo e soma no livro", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: "a", de: d }, { id: "he", tipo: "HE", gm: "c", de: d, ini: "07:00", fim: "13:00", posto: "vtr" });
  data._versao++;
  const cd = calcularDia(data, d);
  assert.deepEqual(cd.furos.filter((f) => f.posto === "vtr").map((f) => f.turno), ["t3"]);
  const l = livroMes(data, "2026-11").get("c");
  assert.equal(l.he, 360);
});

test("HE fixa da escala semanal: 2h por dia útil", () => {
  const data = base();
  const r = resumoMes(data, "2026-11").get("h");
  assert.equal(r.servicos, 21);            // dias úteis de nov/2026
  assert.equal(r.heFixa, 21 * 120);
  assert.equal(r.normal, 21 * 8 * 60);
});

test("teto de 60h pagas: excedente vai para o mês seguinte", () => {
  const data = base();
  for (let i = 1; i <= 10; i++) data.ocorrencias.push({ id: "h" + i, tipo: "HE", gm: "n", de: `2026-11-${String(i * 2).padStart(2, "0")}`, ini: "07:00", fim: "15:00", posto: "vtr" });
  data._versao++;
  const nov = livroMes(data, "2026-11").get("n");
  assert.equal(nov.he, 80 * 60); assert.equal(nov.paga, 60 * 60); assert.equal(nov.proximo, 20 * 60);
  const dez = livroMes(data, "2026-12").get("n");
  assert.equal(dez.transporte, 20 * 60); assert.equal(dez.paga, 20 * 60); assert.equal(dez.proximo, 0);
});

test("troca: substituto assume o serviço sem gerar HE", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "t", tipo: "TROCA", gm: "a", substituto: "c", de: d }); data._versao++;
  const cd = calcularDia(data, d);
  const x = cd.designacoes.find((x) => x.gm === "c");
  assert.equal(x.nat, "troca"); assert.equal(x.posto, "vtr");
  assert.equal(livroMes(data, "2026-11").get("c").he, 0);
});

test("viatura em FA manda a guarnição para à disposição", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "fa", tipo: "FA", posto: "vtr", de: d }); data._versao++;
  const cd = calcularDia(data, d);
  assert.equal(cd.disposicao.length, 2);
  assert.ok(!cd.furos.some((f) => f.posto === "vtr"));
});

test("sugestão: reserva técnica primeiro (remanejar), depois HE por menos horas", () => {
  const data = base();
  data.postos.push({ id: "res", nome: "RESERVA TÉCNICA", tipo: "reserva" });
  data.gms.push({ id: "r", nome: "R", equipe: "D1", lotacao: { posto: "res", segmentos: [{ ini: "07:00", fim: "19:00" }] } });
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: "a", de: d }); data._versao++;
  assert.ok(!calcularDia(data, d).furos.some((f) => f.posto === "res"), "reserva não gera furo");
  const s = sugerir(data, d, "vtr", 420, 780);
  assert.deepEqual(s.remanejar.map((x) => x.gm.id), ["r"]);
  assert.ok(!s.he.some((x) => ["b", "r"].includes(x.gm.id)));
  assert.equal(s.he.at(-1).gm.id, "a", "quem está de folga lançada fica por último");
  assert.equal(s.he[0].gm.id, "c"); // mesmo posto, outra equipe
  data.ocorrencias.push({ id: "rm", tipo: "REMANEJ", gm: "r", de: d, ate: d, posto: "vtr" }); data._versao++;
  assert.ok(!calcularDia(data, d).furos.some((f) => f.posto === "vtr"));
  assert.equal(livroMes(data, "2026-11").get("r").he, 0);
});

test("alternância definida por um único dia de referência", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.config.ancora = { data: d, equipes: ["D2"] }; data._versao++;
  const eq = calcularDia(data, d).designacoes.map((x) => data.gms.find((g) => g.id === x.gm).equipe);
  assert.ok(eq.includes("D2") && !eq.includes("D1"));
  const amanha = calcularDia(data, d.slice(0, 8) + String(Number(d.slice(8)) + 1).padStart(2, "0")).designacoes.map((x) => data.gms.find((g) => g.id === x.gm).equipe);
  assert.ok(amanha.includes("D1") && !amanha.includes("D2"));
});

test("banco de horas: crédito menos compensação", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "bh", tipo: "BH_MAIS", gm: "c", de: d, ini: "19:00", fim: "01:00", posto: "noite" }, { id: "bc", tipo: "BH_COMP", gm: "c", de: "2026-11-20" });
  data._versao++;
  assert.equal(saldoBH(data, "c", "2026-11"), 360 - (calcularDia(data, "2026-11-20").afastados.find((a) => a.gm === "c")?.minutos || 0));
});

test("dados de exemplo geram escala consistente", () => {
  const t0 = Date.now();
  const data = criarExemplo();
  const ms = Date.now() - t0;
  const cd = calcularDia(data, "2026-11-26");
  assert.ok(cd.designacoes.length > 40);
  const livro = livroMes(data, "2026-11");
  const acima = [...livro.values()].filter((l) => l.total > 3600);
  assert.ok(acima.length >= 1, "algum GM passa do teto");
  console.log(`seed ${ms}ms, ${data.gms.length} GMs, ${data.ocorrencias.length} ocorrências, furos 26/11: ${cd.furos.length}, alertas: ${cd.alertas.length}`);
});

test("horário alterado: o que passa do normal vira HE sozinho", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "h1", tipo: "HORARIO", gm: "a", de: d, alvo: "420-1140", ini: "07:00", fim: "21:00" }); data._versao++;
  const des = calcularDia(data, d).designacoes.filter((x) => x.gm === "a");
  assert.deepEqual(des.map((x) => [x.ini, x.fim, x.nat]), [[420, 1140, "normal"], [1140, 1260, "he"]]);
  assert.equal(livroMes(data, "2026-11").get("a").he, 120);
  data.ocorrencias[0].ini = "09:00"; data.ocorrencias[0].fim = "19:00"; data._versao++;
  const r = calcularDia(data, d).designacoes.filter((x) => x.gm === "a");
  assert.deepEqual(r.map((x) => [x.ini, x.fim, x.nat]), [[540, 1140, "normal"]]);
});

test("falta retira o GM e o planejador cobre a semana sem repetir pessoas", () => {
  const data = base();
  data.postos.push({ id: "res", nome: "RESERVA", tipo: "reserva" });
  data.gms.push({ id: "r", nome: "R", equipe: "D1", lotacao: { posto: "res", segmentos: [{ ini: "07:00", fim: "19:00" }] } });
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "f1", tipo: "FALTA", gm: "a", de: d }, { id: "f2", tipo: "FOLGA", gm: "b", de: d }); data._versao++;
  const plano = planejarCobertura(data, [d]).filter((x) => x.posto === "vtr");
  // primeiro quem é do posto e está de folga (escala oposta); reserva técnica só por último
  assert.deepEqual([plano[0].tipo, plano[0].gm], ["HE", "c"]);
  assert.ok(plano.every((x) => x.tipo === "HE"));
  assert.equal(plano.reduce((t, x) => t + x.fim - x.ini, 0), 24 * 60); // as duas vagas de 12h cobertas
  assert.ok(plano.every((x) => x.fim - x.ini <= 360 || !calcularDia(data, d).designacoes.some((y) => y.gm === x.gm))); // quem já trabalha hoje só estende 6h
  // sem ninguém livre para HE, aí sim a reserva técnica
  for (const g of data.gms) if (!["r", "a", "b"].includes(g.id)) g.naoFazHE = true;
  data._versao++;
  const p2 = planejarCobertura(data, [d]).filter((x) => x.posto === "vtr");
  assert.equal(p2[0].tipo, "REMANEJ"); assert.equal(p2[0].gm, "r");
});

test("lotação com vigência: mudar de posto não reescreve o passado", () => {
  const data = base();
  const d = diaDe(data, "D1");
  const depois = d.slice(0, 8) + String(Number(d.slice(8)) + 2).padStart(2, "0");
  const a = data.gms.find((g) => g.id === "a");
  a.historico = [{ ate: d, equipe: "D1", lotacao: a.lotacao }];
  a.lotacao = { posto: "hosp", funcao: "", segmentos: [{ ini: "07:00", fim: "19:00" }] };
  data._versao++;
  assert.equal(calcularDia(data, d).designacoes.find((x) => x.gm === "a").posto, "vtr");
  assert.equal(calcularDia(data, depois).designacoes.find((x) => x.gm === "a").posto, "hosp");
});

test("ajustes do dia no posto: fechado, vagas e viatura substituta", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "v", tipo: "VAGAS", posto: "vtr", de: d, ate: d, vagas: { t2: 3, t3: 2 } },
    { id: "p", tipo: "PREFIXO", posto: "vtr", de: d, ate: d, nome: "VTR 1290" }); data._versao++;
  let cd = calcularDia(data, d);
  assert.deepEqual(cd.furos.filter((f) => f.posto === "vtr").map((f) => [f.turno, f.faltam]), [["t2", 1]]);
  assert.equal(cd.ajustesPosto.get("vtr").prefixo.nome, "VTR 1290");
  data.ocorrencias.push({ id: "f", tipo: "FECHADO", posto: "vtr", de: d, ate: d }); data._versao++;
  cd = calcularDia(data, d);
  assert.equal(cd.disposicao.length, 2);
  assert.ok(!cd.furos.some((f) => f.posto === "vtr"));
  data.postos.find((p) => p.id === "hosp").ativo = false; data._versao++;
  assert.ok(!calcularDia(data, d).furos.some((f) => f.posto === "hosp"));
});

test("saída antecipada com REQ de banco de horas desconta do banco; observação acompanha", () => {
  const data = base();
  data.requerimentos = { "12345": { tipo: "BH" } };
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "h", tipo: "HORARIO", gm: "a", de: d, alvo: "420-1140", ini: "07:00", fim: "17:00", req: "12345", obs: "consulta médica" }); data._versao++;
  const x = calcularDia(data, d).designacoes.find((y) => y.gm === "a");
  assert.deepEqual([x.fim, x.req, x.obs, x.bhDebito], [1020, "12345", "consulta médica", 120]);
  assert.equal(saldoBH(data, "a", "2026-11"), -120);
  data.requerimentos["12345"].tipo = "OUTRO"; data._versao++;
  assert.equal(saldoBH(data, "a", "2026-11"), 0);
});

test("inspetor do dia pode ser trocado só naquele dia", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "i", tipo: "INSPETOR", equipe: "D1", de: d, ate: d, nome: "INSP. X" }); data._versao++;
  assert.equal(calcularDia(data, d).inspetores.get("D1"), "INSP. X");
});

test("remanejamento parcial: só o trecho escolhido muda de posto", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "r", tipo: "REMANEJ", gm: "a", de: d, ate: d, posto: "hosp", ini: "13:00", fim: "19:00" }); data._versao++;
  const x = calcularDia(data, d).designacoes.filter((y) => y.gm === "a").map((y) => [y.posto, y.ini, y.fim]);
  assert.deepEqual(x, [["vtr", 420, 780], ["hosp", 780, 1140]]);
  assert.equal(livroMes(data, "2026-11").get("a").he, 0);
});

test("REQ e observação gravados no remanejamento aparecem no trecho remanejado", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "r", tipo: "REMANEJ", gm: "a", de: d, ate: d, posto: "hosp", ini: "13:00", fim: "19:00", req: "777", obs: "pedido da SMS" }); data._versao++;
  const x = calcularDia(data, d).designacoes.filter((y) => y.gm === "a");
  const rem = x.find((y) => y.posto === "hosp");
  assert.equal(rem.req, "777"); assert.equal(rem.obs, "pedido da SMS"); assert.equal(rem.remanej, "r");
  assert.equal(x.find((y) => y.posto === "vtr").req || "", "");
  data.ocorrencias[data.ocorrencias.length - 1].obs = "Da reserva técnica"; data._versao++;
  assert.ok(!calcularDia(data, d).designacoes.find((y) => y.posto === "hosp" && y.gm === "a").obs);
});

test("horário que alterna conforme o padrão do dia", () => {
  const data = base();
  const h = data.gms.find((g) => g.id === "h");
  h.lotacao.alternativa = { quando: ["D2"], segmentos: [{ ini: "11:00", fim: "12:00" }, { ini: "13:00", fim: "20:00" }, { ini: "20:00", fim: "23:00", tipo: "he" }] };
  data._versao++;
  const dias = ["2026-11-02", "2026-11-03"]; // seg e ter: um é dia da D1, o outro da D2
  const r = dias.map((d) => calcularDia(data, d).designacoes.filter((x) => x.gm === "h").map((x) => `${x.ini}-${x.fim}`).join(","));
  assert.notEqual(r[0], r[1]);
  assert.ok(r.some((x) => x.startsWith("660-720")));
});

test("HE recorrente em dias úteis, mesmo para quem é 12x36; pode ser suspensa num dia", () => {
  const data = base();
  const n = data.gms.find((g) => g.id === "n");
  n.heRecorrente = [{ posto: "hosp", dias: [1, 2, 3, 4, 5], segmentos: [{ ini: "07:00", fim: "08:00" }, { ini: "11:00", fim: "13:00" }] }];
  data._versao++;
  const seg = calcularDia(data, "2026-11-02").designacoes.filter((x) => x.gm === "n" && x.recorrente);
  assert.equal(seg.length, 2);
  assert.equal(calcularDia(data, "2026-11-01").designacoes.filter((x) => x.recorrente).length, 0); // domingo
  assert.equal(resumoMes(data, "2026-11").get("n").heFixa, 21 * 180);
  data.ocorrencias.push({ id: "s", tipo: "SEM_HE_REC", gm: "n", de: "2026-11-02" }); data._versao++;
  assert.equal(calcularDia(data, "2026-11-02").designacoes.filter((x) => x.recorrente).length, 0);
});

test("mudar só o horário (sem HE): 07–19 vira 13–01 normal", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "h1", tipo: "HORARIO", gm: "a", de: d, alvo: "420-1140", ini: "13:00", fim: "01:00", semHE: true }); data._versao++;
  const x = calcularDia(data, d).designacoes.filter((y) => y.gm === "a");
  assert.deepEqual(x.map((y) => [y.ini, y.fim, y.nat]), [[780, 1500, "normal"]]);
  assert.equal(livroMes(data, "2026-11").get("a").he, 0);
});

test("vaga de reforço (EJA) é coberta só no horário do reforço", () => {
  const data = base();
  data.postos.push({ id: "eja", nome: "EMEF EJA", vagas: { t4: 1 }, dias: [1, 2, 3, 4, 5], reforco: { ini: "19:00", fim: "23:00" } });
  data._versao++;
  const p = planejarCobertura(data, ["2026-11-02"]).find((x) => x.posto === "eja");
  assert.deepEqual([p.ini, p.fim], [1140, 1380]);
  assert.equal(planejarCobertura(data, ["2026-11-01"]).filter((x) => x.posto === "eja").length, 0); // domingo não
});

test("sugestão de HE: mesmo turno primeiro (escala oposta do posto), quem está no posto estende 6h, turno oposto por último", () => {
  const data = base();
  data.equipes.push({ id: "N2", tipo: "alternado", paridade: 1, periodo: "noite" });
  data.gms.push(
    { id: "m", nome: "M", equipe: "N2", lotacao: { posto: "noite", segmentos: [{ ini: "19:00", fim: "07:00" }] } },
    { id: "o", nome: "O", equipe: "N2", lotacao: { posto: "hosp", segmentos: [{ ini: "19:00", fim: "07:00" }] } },
    { id: "q", nome: "Q", equipe: "D2", lotacao: { posto: "noite", segmentos: [{ ini: "07:00", fim: "19:00" }] } },
  );
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: "n", de: d }); data._versao++;
  const s = sugerir(data, d, "noite", 1140, 1860).he; // vaga da noite inteira (19–07)
  const ids = s.map((x) => x.gm.id);
  assert.equal(ids[0], "m"); // do posto, padrão oposto, mesmo turno (noite)
  assert.ok(ids.indexOf("o") < ids.indexOf("q")); // outro GM da noite antes de quem é do posto mas do dia
  assert.ok(ids.indexOf("o") < ids.indexOf("b") && ids.indexOf("o") < ids.indexOf("c")); // GMs do dia (de folga ou trabalhando) depois
  assert.match(s.find((x) => x.gm.id === "b").notas.join(), /estende 19:00–01:00/); // quem sai às 19h estende só 6h
  assert.deepEqual(limitarExtensao(data, d, "b", 1140, 1860), [1140, 1500]);
  assert.deepEqual(limitarExtensao(data, d, "m", 1140, 1860), [1140, 1860]);
});

test("horário fixo: faixas + horas de HE fixa viram segmentos como no padrão, e voltam", async () => {
  const { montarSegmentos, lerFaixas, descreverSegmentos } = await import("./engine.js");
  const segs = montarSegmentos(lerFaixas("07-12 13-19"), 180);
  assert.deepEqual(segs, [{ ini: "07:00", fim: "12:00", tipo: "normal" }, { ini: "13:00", fim: "16:00", tipo: "normal" }, { ini: "16:00", fim: "19:00", tipo: "he" }]);
  assert.deepEqual(descreverSegmentos(segs), { faixas: "07:00-12:00 13:00-19:00", heMin: 180 });
  assert.deepEqual(montarSegmentos(lerFaixas("18h às 0h e 0h às 7h"), 60).map((s) => s.ini + "-" + s.fim + s.tipo), ["18:00-06:00normal", "06:00-07:00he"]);
  assert.equal(lerFaixas("7-12 13"), null);
});

test("HE fixa estendida no dia continua HE fixa (3HE → 4HE) e pode ser removida no dia", () => {
  const data = base();
  const d = "2026-11-02";
  data.ocorrencias.push({ id: "x", tipo: "HORARIO", gm: "h", de: d, alvo: "960-1080", ini: "16:00", fim: "19:00", semHE: true }); data._versao++;
  const he = calcularDia(data, d).designacoes.filter((x) => x.gm === "h" && x.fixa);
  assert.deepEqual(he.map((x) => [x.ini, x.fim, x.nat]), [[960, 1140, "he"]]);
  data.ocorrencias[0] = { id: "x", tipo: "HORARIO", gm: "h", de: d, alvo: "960-1080", ini: "16:00", fim: "17:00", remover: true }; data._versao++;
  assert.equal(calcularDia(data, d).designacoes.filter((x) => x.gm === "h" && x.fixa).length, 0);
});

test("controle de HE: horas saem da escala até hoje, correção do dia vale por cima, resto é previsão", async () => {
  const { controleMes, horasDoMes } = await import("./engine.js");
  const data = base(), d = diaDe(data, "D1"), mes = d.slice(0, 7), fim = mes + "-31";
  data.ocorrencias.push({ id: "he1", tipo: "HE", gm: "c", de: d, ini: "19:00", fim: "01:00", posto: "noite" }); data._versao++;
  const antes = mes + "-00";
  assert.equal(controleMes(data, mes, antes).get("c").he, 0); assert.equal(controleMes(data, mes, antes).get("c").prevista, 360);
  assert.equal(controleMes(data, mes, fim).get("c").he, 360); assert.equal(controleMes(data, mes, fim).get("c").prevista, 0);
  data.controle = [{ id: "x", tipo: "HEDIA", dia: d, gm: "c", min: 0, obs: "faltou" }]; data._versao++;
  assert.equal(controleMes(data, mes, fim).get("c").he, 0); assert.equal(horasDoMes(data, mes).get("c")[d].auto, 360);
  data.controle.push({ id: "aj", tipo: "HE", manual: true, ajusteMes: mes, dia: mes + "-01", gm: "c", min: 70 * 60 }); data._versao++;
  const l = controleMes(data, mes, fim).get("c");
  assert.equal(l.paga, 60 * 60); assert.equal(l.proximo, 10 * 60);
});

test("GM novo só conta a partir da entrada; quem sai continua nos dias que passaram", async () => {
  const { controleMes, somaDias } = await import("./engine.js");
  const data = base(), g = data.gms.find((x) => x.id === "h"), mes = "2026-11", tot = () => { data._versao++; return controleMes(data, mes, "2026-11-30").get("h").he; };
  const cheio = tot(); assert.ok(cheio > 0);
  g.entrada = "2026-11-16"; const metade = tot(); assert.ok(metade > 0 && metade < cheio);
  assert.equal(calcularDia(data, "2026-11-13").designacoes.filter((x) => x.gm === "h").length, 0);
  delete g.entrada; g.ativo = false; g.saida = "2026-11-16"; assert.equal(tot(), cheio - metade);
  delete g.saida; assert.equal(tot(), 0); void somaDias;
});

test("EJA: primeiro os GMs do dia que estendem, começando quando o serviço deles termina; depois a noite", async () => {
  const { horarioEja } = await import("./engine.js");
  const data = base();
  data.postos.push({ id: "eja", nome: "EMEF · EJA", vagas: { t4: 1 }, reforco: { ini: "19:00", fim: "23:00" } });
  data.gms.push({ id: "s6", nome: "S6", equipe: "D1", lotacao: { posto: "hosp", segmentos: [{ ini: "06:00", fim: "18:00" }] } });
  data.equipes.push({ id: "N2", tipo: "alternado", paridade: 1, periodo: "noite" });
  data.gms.push({ id: "nn", nome: "NN", equipe: "N2", lotacao: { posto: "noite", segmentos: [{ ini: "19:00", fim: "07:00" }] } });
  data._versao++;
  const d = diaDe(data, "D1");
  assert.deepEqual(horarioEja(data, d, "s6", "eja", 1140, 1380), [1080, 1320]); // 06–18 → EJA 18–22
  assert.deepEqual(horarioEja(data, d, "a", "eja", 1140, 1380), [1140, 1380]); // 07–19 → EJA 19–23
  assert.equal(horarioEja(data, d, "nn", "eja", 1140, 1380), null); // noturno de folga: horário normal da vaga
  const ids = sugerir(data, d, "eja", 1140, 1380).he.map((x) => x.gm.id);
  assert.ok(["a", "b", "s6"].every((g) => ids.indexOf(g) < ids.indexOf("nn")));
  assert.ok(ids.indexOf("nn") < ids.indexOf("c")); // noturno de folga antes do diurno de folga
});

test("função no dia e inspetor da escala mensal", () => {
  const data = base();
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "fx", tipo: "FUNCAO", gm: "b", de: d, funcao: "Motorista" }); data._versao++;
  const cd = calcularDia(data, d);
  assert.equal(cd.designacoes.find((x) => x.gm === "b").funcao, "Motorista");
  assert.equal(calcularDia(data, "2026-11-20").designacoes.find((x) => x.gm === "b")?.funcao ?? "Patrulheiro", "Patrulheiro");
  data.equipes.find((e) => e.id === "D1").inspetor = "FIXO";
  data.inspetores = { [d]: { dia: "MENSAL" } }; data._versao++;
  assert.equal(calcularDia(data, d).inspetores.get("D1"), "MENSAL");
  data.ocorrencias.push({ id: "in", tipo: "INSPETOR", equipe: "D1", de: d, ate: d, nome: "DO DIA" }); data._versao++;
  assert.equal(calcularDia(data, d).inspetores.get("D1"), "DO DIA");
});

test("operador do videomonitoramento só faz HE lá; guarda pode cobrir o videomonitoramento", () => {
  const data = base();
  data.postos.push({ id: "video", nome: "VIDEOMONITORAMENTO", vagas: { t2: 1, t3: 1 } });
  data.equipes.push({ id: "D3", tipo: "alternado", paridade: 1, periodo: "dia" });
  data.gms.push({ id: "op", nome: "OP", equipe: "D3", lotacao: { posto: "video", segmentos: [{ ini: "07:00", fim: "19:00" }] } });
  data._versao++;
  const d = diaDe(data, "D1");
  assert.ok(!sugerir(data, d, "vtr", 420, 1140).he.some((x) => x.gm.id === "op"));
  const v = sugerir(data, d, "video", 420, 1140).he.map((x) => x.gm.id);
  assert.ok(v.includes("op") && v.includes("c"));
  assert.ok(!planejarCobertura(data, [d]).some((x) => x.gm === "op" && x.posto !== "video"));
});

test("quem se ofereceu para HE no sistema de folgas vem antes no mesmo grupo", () => {
  const data = base();
  data.equipes.push({ id: "N2", tipo: "alternado", paridade: 1, periodo: "noite" });
  data.gms.push({ id: "o1", nome: "AAA", equipe: "N2", lotacao: { posto: "hosp", segmentos: [{ ini: "19:00", fim: "07:00" }] } },
    { id: "o2", nome: "ZZZ", equipe: "N2", lotacao: { posto: "hosp", segmentos: [{ ini: "19:00", fim: "07:00" }] } });
  const d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: "n", de: d }, { id: "dh", tipo: "DISP_HE", gm: "o2", de: d }); data._versao++;
  const s = sugerir(data, d, "noite", 1140, 1860).he;
  const ids = s.map((x) => x.gm.id);
  assert.ok(ids.indexOf("o2") < ids.indexOf("o1"));
  assert.match(s.find((x) => x.gm.id === "o2").notas.join(), /se ofereceu/);
});

test("serviço noturno com HE fixa depois da meia-noite (18–06 + 06–07): a HE é na manhã seguinte", () => {
  const data = base();
  data.gms.find((g) => g.id === "n").lotacao.segmentos = [{ ini: "18:00", fim: "06:00" }, { ini: "06:00", fim: "07:00", tipo: "he" }];
  data._versao++;
  const d = diaDe(data, "N1");
  const ds = calcularDia(data, d).designacoes.filter((x) => x.gm === "n").map((x) => [x.ini, x.fim, x.nat]);
  assert.deepEqual(ds, [[1080, 1800, "normal"], [1800, 1860, "he"]]);
});

test("vaga de grupamento: os GMs do grupamento aparecem primeiro nas sugestões", async () => {
  const { grupoDoPosto } = await import("./engine.js");
  const data = base();
  data.secoes = [{ id: "s1", nome: "MOTOS · GESCOM", grupamento: true }];
  data.postos.push({ id: "mt", nome: "MT 631", tipo: "moto", secao: "s1", vagas: { t2: 1, t3: 1 } });
  data.gms.find((g) => g.id === "n").grupos = ["GESCOM"];
  data._versao++;
  const d = diaDe(data, "D1");
  assert.equal(grupoDoPosto(data, "mt"), "MOTOS · GESCOM");
  const s = sugerir(data, d, "mt", 420, 1140).he;
  assert.equal(s[0]?.gm.id, "n");
  assert.match(s[0].notas.join(), /do MOTOS · GESCOM/);
});

test("posto só de um padrão: nos dias do outro padrão não existe (sem furo)", () => {
  const data = base();
  data.postos.push({ id: "so1", nome: "VTR SÓ D1", vagas: { t2: 1, t3: 1 }, equipes: ["D1"] });
  data._versao++;
  const d1 = diaDe(data, "D1"), d2 = diaDe(data, "D2");
  assert.ok(calcularDia(data, d1).furos.some((f) => f.posto === "so1"));
  assert.ok(!calcularDia(data, d2).furos.some((f) => f.posto === "so1"));
});

test("viatura da escala levada para a operação: guarnição vai no horário e volta; origem sem furo", () => {
  const data = base();
  data.secoes = [{ id: "op", nome: "JOGO", operacao: { de: "", ate: "", ini: "21:00", fim: "03:00" } }];
  data.postos.push({ id: "opv", secao: "op", nome: "VTR 1318", tipo: "vtr", vagas: { t4: 1, t1: 1 }, reforco: { ini: "21:00", fim: "03:00" } });
  const d = diaDe(data, "N1");
  data.secoes[0].operacao.de = d; data.secoes[0].operacao.ate = d; data.postos.at(-1).de = d; data.postos.at(-1).ate = d;
  const noite = calcularDia(data, d).designacoes.filter((x) => x.posto === "noite");
  assert.ok(noite.length);
  for (const x of noite) data.ocorrencias.push({ id: "r" + x.gm, tipo: "REMANEJ", gm: x.gm, de: d, ate: d, posto: "opv", ini: "21:00", fim: "03:00", levaVtr: "noite" });
  data._versao++;
  const cd = calcularDia(data, d), g = noite[0].gm;
  const doGm = cd.designacoes.filter((x) => x.gm === g).sort((a, b) => a.ini - b.ini).map((x) => [x.posto, x.ini, x.fim]);
  assert.deepEqual(doGm.map((x) => x[0]), ["noite", "opv", "noite"]);
  assert.ok(!cd.furos.some((f) => f.posto === "noite"), "origem não vira furo");
});

test("HE em viatura: função escolhida aparece; extensão herda a função do próprio GM", () => {
  const data = base(), d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "h1", tipo: "HE", gm: "c", de: d, ini: "07:00", fim: "19:00", posto: "vtr", funcao: "Patrulheiro" });
  data.ocorrencias.push({ id: "h2", tipo: "HE", gm: "a", de: d, ini: "19:00", fim: "23:00", posto: "vtr" });
  data._versao++;
  const des = calcularDia(data, d).designacoes;
  assert.equal(des.find((x) => x.origem === "h1").funcao, "Patrulheiro");
  assert.equal(des.find((x) => x.origem === "h2").funcao, "Motorista");
});

test("vaga de 6h colada no fim do dia: quem termina às 19h aparece primeiro para estender", () => {
  const data = base(), d = diaDe(data, "D1");
  const s = sugerir(data, d, "noite", 1140, 1500).he; // 19:00–01:00
  const primeiro = s.find((x) => !x.bloqueado);
  assert.ok(["a", "b"].includes(primeiro.gm.id), "GM do dia (termina 19h) em primeiro: " + primeiro.gm.id);
  assert.match(primeiro.notas.join(), /termina às 19:00 · estende até 01:00/);
  const s12 = sugerir(data, d, "noite", 1140, 1860).he; // 12h: continua dando prioridade ao turno da noite
  assert.ok(!s12[0].estende);
});

test("vaga de 6h de manhã: quem trabalhou a noite anterior e sai às 07h aparece para estender", () => {
  const data = base(), d = diaDe(data, "D1");
  data.equipes.push({ id: "N2", tipo: "alternado", paridade: 1, periodo: "noite" });
  data.gms.push({ id: "z", nome: "Z", equipe: "N2", lotacao: { posto: "noite", segmentos: [{ ini: "19:00", fim: "07:00" }] } });
  data._versao++;
  const s = sugerir(data, d, "hosp", 420, 780).he; // 07:00–13:00
  const x = s.find((y) => y.gm.id === "z");
  assert.ok(x, "GM da noite anterior entra nas sugestões");
  assert.ok(x.estende); assert.match(x.notas.join(), /trabalhou a noite · sai às 07:00/);
  assert.equal(s.filter((y) => !y.bloqueado)[0].gm.id, "z");
});

test("posto de todos os dias com GM da semanal: no fim de semana a vaga dele aparece para cobrir", () => {
  const data = base();
  data.postos.push({ id: "cit", nome: "CIT", vagas: { t2: 0, t3: 0, t4: 1, t1: 1 } });
  data.gms.push({ id: "w", nome: "W", equipe: "SEM", lotacao: { posto: "cit", segmentos: [{ ini: "07:00", fim: "12:00" }, { ini: "13:00", fim: "19:00" }] } });
  data._versao++;
  let sab = "2026-11-28", seg = "2026-11-30"; // sábado e segunda
  const fs = calcularDia(data, sab).furos.filter((f) => f.posto === "cit").map((f) => f.turno);
  assert.ok(fs.includes("t2") && fs.includes("t3"), "sábado: 2º e 3º turno a cobrir");
  const fg = calcularDia(data, seg).furos.filter((f) => f.posto === "cit" && ["t2", "t3"].includes(f.turno));
  assert.equal(fg.length, 0, "segunda: ele cobre");
});

test("vaga de viatura: GMs lotados em viatura aparecem antes dos de posto fixo", () => {
  const data = base(), d = diaDe(data, "D1");
  data.postos.find((p) => p.id === "vtr").tipo = "vtr"; data.postos.find((p) => p.id === "noite").tipo = "vtr";
  data._versao++;
  const s = sugerir(data, d, "vtr", 420, 1140).he.filter((x) => !x.bloqueado);
  const i = s.findIndex((x) => x.foraVtr);
  assert.ok(i === -1 || s.slice(i).every((x) => x.foraVtr), "depois do primeiro de posto fixo, só vem posto fixo");
  assert.ok(s.some((x) => !x.foraVtr));
});

test("GM das 18h às 06h não cobre o 3º turno (13–19) por 1h: o turno vira furo e a vaga fica com 12h", () => {
  const data = base(), d = diaDe(data, "D1");
  data.postos.push({ id: "lar", nome: "LAR", vagas: { t2: 1, t3: 1, t4: 1, t1: 1 } });
  data.gms.find((g) => g.equipe === "N1").lotacao = { posto: "lar", segmentos: [{ ini: "18:00", fim: "06:00" }] };
  data._versao++;
  const fs = calcularDia(data, d).furos.filter((f) => f.posto === "lar").map((f) => f.turno).sort();
  assert.deepEqual(fs, ["t2", "t3"]);
});

test("posto com habilitação: quem tem a tag aparece primeiro (HE e remanejar)", () => {
  const data = base(), d = diaDe(data, "D1");
  data.postos.find((p) => p.id === "hosp").habilitacao = "SALA";
  const z = data.gms.find((g) => g.equipe === "D2"); z.grupos = ["SALA"];
  data._versao++;
  const s = sugerir(data, d, "hosp", 420, 1140).he.filter((x) => !x.bloqueado);
  assert.equal(s[0].gm.id, z.id);
  assert.match(s[0].notas.join(), /habilitado: SALA/);
});

test("GM da semanal com o serviço em pedaços (12:30–15:30 + 15:30–18:00) cobre o 3º turno", () => {
  const data = base();
  data.postos.push({ id: "dgp", nome: "DGP", vagas: { t2: 1, t3: 1, t4: 0, t1: 0 }, dias: [1, 2, 3, 4, 5] });
  data.gms.push({ id: "v", nome: "V", equipe: "SEM", lotacao: { posto: "dgp", segmentos: [{ ini: "07:00", fim: "12:00" }, { ini: "12:30", fim: "15:30" }, { ini: "15:30", fim: "18:00" }] } });
  data._versao++;
  assert.equal(calcularDia(data, "2026-11-30").furos.filter((f) => f.posto === "dgp").length, 0);
});

test("departamento seg–sex só com GMs da semanal: sem furo mesmo com um a menos", () => {
  const data = base();
  data.postos.push({ id: "dep", nome: "DEP", vagas: { t2: 2, t3: 2, t4: 0, t1: 0 }, dias: [1, 2, 3, 4, 5] });
  data.gms.push({ id: "w1", nome: "W1", equipe: "SEM", lotacao: { posto: "dep", segmentos: [{ ini: "07:00", fim: "18:00" }] } });
  data._versao++;
  assert.equal(calcularDia(data, "2026-11-30").furos.filter((f) => f.posto === "dep").length, 0);
});

test("vaga de 12h de dia: quem é do turno da noite no mesmo posto não passa na frente do mesmo turno", () => {
  const data = base(), d = diaDe(data, "D1");
  data.equipes.push({ id: "N2", tipo: "alternado", paridade: 0, periodo: "noite" });
  data.gms.push({ id: "nn", nome: "NN", equipe: "N2", lotacao: { posto: "hosp", segmentos: [{ ini: "19:00", fim: "07:00" }] } });
  data._versao++;
  const s = sugerir(data, d, "hosp", 420, 1140).he.filter((x) => !x.bloqueado);
  const iN = s.findIndex((x) => x.gm.id === "nn"), iMesmo = s.findIndex((x) => x.mesmoPeriodo);
  assert.ok(iMesmo >= 0 && iN > iMesmo, `mesmo turno (${iMesmo}) antes do GM da noite (${iN})`);
});

test("viatura sempre em dupla: 1 GM só abre falta, salvo logística, liberada no dia ou com o inspetor", () => {
  const D = "2026-11-10", furo = (mexe) => {
    const d = criarExemplo(), p = d.postos.find((x) => x.id === "v1317"); p.vagas = undefined; mexe?.(p, d);
    const cd0 = calcularDia(d, D), gm = cd0.designacoes.find((x) => x.posto === "v1317").gm;
    for (const x of cd0.designacoes.filter((y) => y.posto === "v1317" && y.gm !== gm)) d.ocorrencias.push({ id: "t" + x.gm, tipo: "ATESTADO", gm: x.gm, de: D, ate: D });
    d._versao = (d._versao || 0) + 1; limparCache();
    return calcularDia(d, D).furos.filter((f) => f.posto === "v1317" && f.turno === "t2");
  };
  assert.deepEqual(furo().map((f) => [f.faltam, f.tem]), [[1, 1]]);
  assert.equal(furo((p) => { p.nome = "VTR 524"; }).length, 0);
  assert.equal(furo((p) => { p.nome = "VTR 522"; p.umGm = false; }).length, 1);
  assert.equal(furo((p) => { p.umGm = true; }).length, 0);
  assert.equal(furo((p) => { p.umGm = true; p.vagas = { t2: 2, t3: 2 }; }).length, 0);
  assert.equal(furo((p, d) => { d.ocorrencias.push({ id: "v", tipo: "VAGAS", posto: p.id, de: D, ate: D, vagas: { t2: 1, t3: 1 }, obs: "vaga dispensada" }); }).length, 0);
  assert.equal(furo((p, d) => { p.sub = "B3 DIA · INSPETOR DE SERVIÇO"; d.inspetores = { [D]: { dia: "FULANO", noite: "" } }; }).length, 0);
  assert.equal(furo((p, d) => { p.sub = "B3 DIA · INSPETOR DE SERVIÇO"; d.inspetores = { [D]: { dia: "", noite: "" } }; }).length, 1);
});

test("remanejado da viatura para um posto deixa de ser motorista; entre viaturas continua", () => {
  const D = "2026-11-10", d = criarExemplo(), g = calcularDia(d, D).designacoes.find((x) => x.funcao === "Motorista" && x.nat === "normal" && d.postos.find((p) => p.id === x.posto)?.tipo === "vtr");
  const vai = (posto) => { d.ocorrencias = d.ocorrencias.filter((o) => o.id !== "rm"); d.ocorrencias.push({ id: "rm", tipo: "REMANEJ", gm: g.gm, de: D, ate: D, posto }); d._versao = (d._versao || 0) + 1; limparCache(); return calcularDia(d, D).designacoes.find((x) => x.gm === g.gm); };
  const a = vai("hosp"); assert.equal(a.posto, "hosp"); assert.equal(a.funcao, ""); assert.equal(a.remanejDe, g.posto);
  assert.equal(vai(d.postos.find((p) => p.tipo === "vtr" && p.id !== g.posto && p.ativo !== false).id).funcao, "Motorista");
});

test("quem cobriria uma troca e falta (ou está de atestado) deixa a vaga aberta; o titular continua fora", () => {
  const D = "2026-11-10", d = criarExemplo(), cd = calcularDia(d, D), a = cd.designacoes.find((x) => x.nat === "normal" && x.posto), livre = d.gms.find((g) => !cd.designacoes.some((x) => x.gm === g.id) && !cd.afastados.some((x) => x.gm === g.id));
  d.ocorrencias.push({ id: "tr", tipo: "TROCA", gm: a.gm, substituto: livre.id, de: D });
  const ver = (tipo) => { d.ocorrencias = d.ocorrencias.filter((o) => o.id !== "af"); if (tipo) d.ocorrencias.push({ id: "af", tipo, gm: livre.id, de: D }); d._versao = (d._versao || 0) + 1; limparCache(); const x = calcularDia(d, D); return [x.designacoes.some((y) => y.gm === livre.id), x.designacoes.some((y) => y.gm === a.gm), x.afastados.filter((y) => y.gm === livre.id).length]; };
  assert.deepEqual(ver(""), [true, false, 0]);
  for (const t of ["FALTA", "ATESTADO", "FERIAS", "FOLGA"]) assert.deepEqual(ver(t), [false, false, 1], t);
});

test("férias em boa parte do mês dão preferência na hora extra, abaixo da escala oposta e só até a metade do limite", () => {
  const data = base(), d = diaDe(data, "D1");
  for (const id of ["f1", "f2", "f3"]) data.gms.push({ id, nome: id.toUpperCase(), equipe: "D2", lotacao: { posto: "outro", segmentos: [{ ini: "07:00", fim: "19:00" }] } });
  data.postos.push({ id: "outro", nome: "OUTRO", vagas: {} });
  const ordem = (ocs) => { data.ocorrencias = ocs; data._versao++; limparCache(); return sugerir(data, d, "vtr", 420, 1140).he.filter((x) => !x.bloqueado).map((x) => x.gm.id); };
  const fer = (gm, de, ate) => ({ id: "x" + gm, tipo: "FERIAS", gm, de, ate }), he = (gm, dias) => dias.map((x, i) => ({ id: `h${gm}${i}`, tipo: "HE", gm, de: x, ini: "07:00", fim: "19:00", posto: "outro" }));
  assert.equal(ordem([]).indexOf("c"), 0); assert.ok(ordem([]).indexOf("f1") < ordem([]).indexOf("f3"));
  let o = ordem([fer("f3", "2026-11-16", "2026-11-30"), ...he("f3", ["2026-11-14"])]);
  assert.equal(o[0], "c", "escala oposta do posto continua na frente"); assert.ok(o.indexOf("f3") < o.indexOf("f1"), "férias passam na frente mesmo com 12h");
  o = ordem([fer("f3", "2026-11-24", "2026-12-10"), ...he("f3", ["2026-11-14"])]); assert.ok(o.indexOf("f3") > o.indexOf("f1"), "poucos dias no mês não contam"); assert.equal(sugerir(data, d, "vtr", 420, 1140).he.find((x) => x.gm.id === "f3").ferias.dias, 7, "mas o período aparece");
  o = ordem([fer("f3", "2026-11-16", "2026-11-30"), ...he("f3", ["2026-11-10", "2026-11-12", "2026-11-14"])]); assert.ok(o.indexOf("f3") > o.indexOf("f1"), "com 30h ou mais volta para a fila normal");
});

test("remanejar leva junto a continuação do serviço (horário estendido, HE fixa), mas não a HE lançada à parte", () => {
  const data = base(), d = diaDe(data, "D1");
  const alvo = calcularDia(data, d).designacoes.find((x) => x.gm === "a"), k = `${alvo.ini}-${alvo.fim}`;
  data.ocorrencias.push({ id: "h", tipo: "HORARIO", gm: "a", de: d, alvo: k, ini: "07:00", fim: "21:00" }, { id: "x1", tipo: "HE", gm: "a", de: d, ini: "22:00", fim: "23:00", posto: "vtr" }, { id: "r", tipo: "REMANEJ", gm: "a", de: d, ate: d, posto: "hosp" });
  data._versao++;
  const l = calcularDia(data, d).designacoes.filter((x) => x.gm === "a").sort((x, y) => x.ini - y.ini).map((x) => `${x.ini}-${x.fim} ${x.posto} ${x.nat}`);
  assert.deepEqual(l, ["420-1140 hosp normal", "1140-1260 hosp he", "1320-1380 vtr he"]);
});
test("remanejamento de meio turno: cada pedaço lembra o serviço inteiro", () => {
  const data = base(), d = diaDe(data, "D1");
  data.ocorrencias.push({ id: "r", tipo: "REMANEJ", gm: "a", de: d, ate: d, posto: "hosp", ini: "07:00", fim: "13:00" }); data._versao++;
  const l = calcularDia(data, d).designacoes.filter((x) => x.gm === "a");
  assert.equal(l.length, 2); for (const x of l) { assert.deepEqual(x.partido, [420, 1140]); assert.equal(x.alvo, "420-1140"); }
});

test("habilitação exigida: só sugere quem tem, também na sugestão principal; preferência vale nas duas", () => {
  const data = base(), d = diaDe(data, "D1"), vaga = data.postos.find((p) => p.id === "hosp");
  const livres = sugerir(data, d, "hosp", 420, 1140).he.filter((x) => !x.bloqueado), z = livres.at(-1).gm; z.grupos = ["arma longa"];
  data.ocorrencias.push(...calcularDia(data, d).designacoes.filter((x) => x.posto === "hosp").map((x, i) => ({ id: `fh${i}`, tipo: "FOLGA", gm: x.gm, de: d })));
  for (const so of [false, true]) {
    data.config = { ...data.config, habs: [{ nome: "ARMA LONGA", so, postos: [vaga.id], secoes: [] }] }; data._versao++; limparCache();
    const s = sugerir(data, d, "hosp", 420, 1140).he.filter((x) => !x.bloqueado); assert.equal(s[0].gm.id, z.id); assert.equal(!!s[1].semExigida, so);
    const pl = planejarCobertura(data, [d]).filter((x) => x.posto === "hosp"); assert.ok(pl.length); assert.equal(pl[0].gm, z.id, "a sugestão principal respeita a habilitação");
  }
  z.grupos = []; data._versao++; limparCache();
  assert.ok(planejarCobertura(data, [d]).filter((x) => x.posto === "hosp").every((x) => !x.gm), "ninguém habilitado: não sugere ninguém");
});

test("operação que pega só um pedaço do turno: com a equipe completa não pede mais ninguém", () => {
  for (const [ini, fim, v] of [["19:00", "03:00", { t4: 2, t1: 2 }], ["14:00", "22:00", { t3: 2, t4: 2 }], ["18:00", "02:00", { t3: 2, t4: 2, t1: 2 }], ["20:00", "00:00", { t4: 2 }]]) {
    const data = base(), d = diaDe(data, "D1"); data.secoes = [...(data.secoes || []), { id: "sop", nome: "TESTE", operacao: { de: d, ate: d, ini, fim } }];
    data.postos.push({ id: "eq", secao: "sop", nome: "EQUIPE", vagas: v, reforco: { ini, fim }, de: d, ate: d }); data._versao++; limparCache();
    const pend = () => pendencias(data, d).filter((x) => x.posto === "eq"); assert.equal(pend().length, 1, `${ini}: uma vaga só`); assert.equal(pend()[0].faltam, 2);
    const livres = sugerir(data, d, "eq", ...intervalo(ini, fim)).he.filter((x) => !x.bloqueado).slice(0, 2); assert.equal(livres.length, 2);
    livres.forEach((x, i) => { data.ocorrencias.push({ id: `op${i}`, tipo: "HE", gm: x.gm.id, de: d, ini, fim, posto: "eq" }); data._versao++; limparCache(); assert.equal(pend()[0]?.faltam || 0, 1 - i, `${ini}–${fim} com ${i + 1}`); });
    if (ini === "19:00") { data.ocorrencias.at(-1).fim = "01:00"; data._versao++; limparCache(); assert.deepEqual([pend()[0].ini, pend()[0].fim, pend()[0].faltam], [1500, 1620, 1], "quem sai antes deixa só o resto"); }
  }
});

// ---------- curso ou dispensa em parte do turno ----------
const parte = (o, extra = []) => { const data = base(), d = diaDe(data, o.eq || "D1"); data.ocorrencias.push({ id: "p", tipo: "PARTE", gm: o.gm || "a", de: d, ate: d, ini: o.ini, fim: o.fim, ...(o.mais || {}) }, ...extra.map((x) => ({ de: d, ate: d, ...x }))); data._versao++; return { data, d, cd: calcularDia(data, d) }; };
test("curso de manhã: trabalha à tarde no próprio posto e a vaga abre só de manhã", () => {
  const { data, d, cd } = parte({ ini: "07:00", fim: "13:00", mais: { curso: "TIRO" } });
  assert.deepEqual(cd.designacoes.filter((x) => x.gm === "a").map((x) => [x.posto, x.ini, x.fim, x.nat]), [["vtr", 780, 1140, "normal"]]);
  assert.ok(!cd.afastados.some((x) => x.gm === "a")); assert.equal(cd.partes[0].tipo, "CURSO"); assert.equal(cd.partes[0].minutos, 360);
  const sem = base(), f0 = calcularDia(sem, d).furos.filter((x) => x.posto === "vtr"), f = cd.furos.filter((x) => x.posto === "vtr"); assert.equal(f.reduce((t, x) => t + x.faltam, 0), f0.reduce((t, x) => t + x.faltam, 0) + 1); assert.ok(f.some((x) => x.turno === "t2")); assert.ok(!f.some((x) => x.turno === "t3") || f0.some((x) => x.turno === "t3"));
  limparCache(); assert.ok(!sugerir(data, d, "hosp", 420, 780).he.some((x) => x.gm.id === "a"), "não é sugerido no horário do curso");
  const l = livroMes(data, d.slice(0, 7)).get("a").normal; limparCache(); assert.equal(l, livroMes(base(), d.slice(0, 7)).get("a").normal, "as horas contam como trabalhadas");
});
test("dispensa a partir da meia-noite: a vaga vale da 00:00 às 07:00, sem perder a hora entre 00h e 01h", () => {
  const data = criarExemplo(); data.ocorrencias = []; data._versao = 1; const D = "2026-11-26", c0 = calcularDia(data, D);
  const a = c0.designacoes.find((x) => x.nat === "normal" && x.ini === 1140 && x.fim === 1860 && x.posto && data.postos.find((p) => p.id === x.posto).tipo !== "vtr" && !c0.furos.some((f) => f.posto === x.posto) && c0.designacoes.filter((y) => y.posto === x.posto && y.fim > 1140 && y.ini >= 1080).length === 1);
  data.ocorrencias.push({ id: "p", tipo: "PARTE", gm: a.gm, de: D, ate: D, ini: "00:00", fim: "07:00", obs: "Teste psicológico", evento: somaDias(D, 1) }); data._versao++;
  const cd = calcularDia(data, D), fs = cd.furos.filter((f) => f.posto === a.posto); assert.deepEqual(fs.map((f) => [f.turno, f.ini, f.fim, f.faltam]), [["t4", 1440, 1500, 1], ["t1", 1500, 1860, 1]]);
  const p = pendencias(data, D).filter((x) => x.posto === a.posto); assert.equal(p.length, 1); assert.deepEqual([p[0].ini, p[0].fim], [1440, 1860]);
  const outro = sugerir(data, D, a.posto, 1440, 1860).he[0].gm.id; data.ocorrencias.push({ id: "h", tipo: "HE", gm: outro, de: D, posto: a.posto, ini: "00:00", fim: "07:00" }); data._versao++;
  const c2 = calcularDia(data, D); assert.ok(!c2.furos.some((f) => f.posto === a.posto), "coberta com hora extra das 00 às 07, fecha a vaga"); assert.ok(!c2.alertas.some((x) => x.nivel === "erro"));
});
test("dispensa no meio do turno, turno inteiro em pedaço único e hora extra por cima", () => {
  const m = parte({ ini: "09:00", fim: "11:00" }).cd.designacoes.filter((x) => x.gm === "a"); assert.deepEqual(m.map((x) => [x.ini, x.fim]), [[420, 540], [660, 1140]]);
  assert.equal(m.filter((x) => x.partes).length, 1);
  const t = parte({ ini: "07:00", fim: "19:00" }).cd; assert.ok(!t.designacoes.some((x) => x.gm === "a") && t.afastados.some((x) => x.gm === "a" && x.tipo === "DISPENSA"));
  const h = parte({ ini: "07:00", fim: "13:00" }, [{ id: "h", tipo: "HE", gm: "a", posto: "hosp", ini: "08:00", fim: "12:00" }]).cd; assert.ok(h.alertas.some((x) => x.nivel === "erro"));
  const r = parte({ ini: "13:00", fim: "19:00" }, [{ id: "r", tipo: "REMANEJ", gm: "a", posto: "hosp" }]).cd.designacoes.filter((x) => x.gm === "a"); assert.deepEqual(r.map((x) => [x.posto, x.ini, x.fim]), [["hosp", 420, 780]]);
});
test("dispensa do turno inteiro tira da escala e conta como trabalhada", () => {
  const data = base(), d = diaDe(data, "D1"), n = livroMes(data, d.slice(0, 7)).get("a").normal; data.ocorrencias.push({ id: "p", tipo: "DISPENSA", gm: "a", de: d, ate: d }); data._versao++;
  assert.ok(!calcularDia(data, d).designacoes.some((x) => x.gm === "a")); assert.equal(livroMes(data, d.slice(0, 7)).get("a").normal, n); assert.ok(!sugerir(data, d, "hosp", 1140, 1500).he.some((x) => x.gm.id === "a"));
});
