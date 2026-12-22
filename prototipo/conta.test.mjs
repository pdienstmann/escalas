import test from "node:test"; import assert from "node:assert/strict";
import * as E from "./engine.js"; import { criarExemplo } from "./seed.js";
const novo = () => structuredClone(criarExemplo()), D = "2026-11-26";
const alvo = (data) => { const cd = E.calcularDia(data, D); return cd.designacoes.find((d) => d.nat === "normal" && d.posto && d.fim - d.ini === 720 && cd.designacoes.filter((x) => x.gm === d.gm).length === 1); };
test("folga e BH+ no mesmo dia: conta a folga, soma no banco e não vira alerta", () => {
  const data = novo(), d = alvo(data), antes = E.saldoBH(data, d.gm, "2026-11"), f0 = E.resumoMes(data, "2026-11").get(d.gm).folgas;
  data.ocorrencias.push({ id: "f", tipo: "FOLGA", gm: d.gm, de: D }, { id: "b", tipo: "BH_MAIS", gm: d.gm, de: D, ini: "07:00", fim: "19:00", posto: d.posto, req: "" }); E.limparCache();
  const cd = E.calcularDia(data, D); assert.equal(cd.designacoes.filter((x) => x.gm === d.gm).length, 1); assert.equal(cd.afastados.find((a) => a.gm === d.gm).trabalha, "bh"); assert.ok(!cd.alertas.some((a) => /afastado/.test(a.texto)));
  assert.equal(E.saldoBH(data, d.gm, "2026-11") - antes, 720); assert.equal(E.resumoMes(data, "2026-11").get(d.gm).folgas, f0 + 1); });
test("atestado com hora extra continua avisando", () => { const data = novo(), d = alvo(data); data.ocorrencias.push({ id: "f", tipo: "ATESTADO", gm: d.gm, de: D, ate: D }, { id: "b", tipo: "HE", gm: d.gm, de: D, ini: "07:00", fim: "19:00", posto: d.posto, req: "" }); E.limparCache(); assert.ok(E.calcularDia(data, D).alertas.some((a) => /afastado/.test(a.texto))); });
test("quem está de folga pode ser chamado, mas só no fim da lista; quem faltou não", () => { const data = novo(), d = alvo(data), tem = (t) => { data.ocorrencias = data.ocorrencias.filter((o) => o.id !== "f"); data.ocorrencias.push({ id: "f", tipo: t, gm: d.gm, de: D }); E.limparCache(); return E.sugerir(data, D, d.posto, d.ini, d.fim).he; };
  const l = tem("FOLGA"), i = l.findIndex((x) => x.gm.id === d.gm); assert.ok(i >= 0 && l.slice(i).every((x) => x.folgaLancada)); assert.match(l[i].notas[0], /folga lançada/); assert.ok(!tem("FALTA").some((x) => x.gm.id === d.gm)); });
