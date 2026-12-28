// Lançamentos: cada tipo entra, tira a pessoa da escala, e ao mudar ou excluir ela volta; busca preservada; painel "o que mudou"
const { teste } = require("./base.cjs");
teste("lancamentos", async ({ ok, abre, dados, ir, dia, noQuadro, cmd, txt, tem, HOJE, mais, br }) => {
  const aba = async (p, t) => { await ir(p, "lancamentos"); await p.locator("[data-act=lanc-aba]", { hasText: t }).click(); await p.waitForTimeout(100); };
  const novas = (p, t) => dados(p, `(d, t) => d.ocorrencias.filter((o) => o.tipo === t && !/^x\\d+$/.test(o.id)).map((o) => ({ ...o, nome: d.gms.find((g) => g.id === o.gm)?.nome }))`, t);
  const naEscala = async (p, d, nome) => { await ir(p, "quadro"); await dia(p, d); return noQuadro(p, nome); }, D2 = mais(HOJE, 4);
  // PORTO trabalha dia sim, dia não: HOJE, +2, +4...
  let p = await abre(); ok(await noQuadro(p, "PORTO") && await naEscala(p, D2, "PORTO"), "ponto de partida: PORTO na escala nos dois dias");
  for (const [t, tipo, extra] of [["Férias", "FERIAS"], ["Atestados", "ATESTADO"], ["Atestados", "LICENCA", (q) => q.selectOption("#la-tipo", "LICENCA")], ["Cursos", "CURSO", (q) => q.fill("#lc-nome", "TIRO")]]) {
    p = await abre(); await aba(p, t); if (extra) await extra(p); await p.fill("#lg-gm", "PORTO"); await p.fill("#lg-de", HOJE); await p.fill("#lg-ate", mais(HOJE, 3)); await p.click("[data-act=lg-lancar]"); await p.waitForTimeout(150);
    const o = (await novas(p, tipo))[0]; ok(o?.nome === "PORTO" && o.de === HOJE && o.ate === mais(HOJE, 3), `lançar ${tipo}`, o); if (!o) continue;
    ok(!(await naEscala(p, HOJE, "PORTO")) && await naEscala(p, D2, "PORTO"), `${tipo}: sai no período e volta depois`);
    // encurtar o período devolve os dias que sobraram
    await aba(p, t); await p.locator(`input[data-oc="${o.id}"][data-campo=de]`).fill(mais(HOJE, 1)); await p.waitForTimeout(150); ok(await naEscala(p, HOJE, "PORTO"), `${tipo}: mudar a data devolve o dia`);
    await aba(p, t); await p.locator(`[data-act=pre-apagar][data-id="${o.id}"]`).click(); await p.locator(`[data-act=apagar][data-id="${o.id}"]`).click(); await p.waitForTimeout(150); ok((await novas(p, tipo)).length === 0 && await naEscala(p, mais(HOJE, 2), "PORTO"), `${tipo}: excluir devolve à escala`); await p.close();
  }
  // folga: lançar, mudar o dia (volta no dia antigo), busca preservada ao excluir
  p = await abre(); await aba(p, "Folgas"); await p.fill("#lg-gm", "PORTO"); await p.fill("#lg-de", HOJE); await p.click("[data-act=lg-lancar]"); await p.waitForTimeout(150); let f = (await novas(p, "FOLGA"))[0]; ok(f?.de === HOJE && !(await naEscala(p, HOJE, "PORTO")), "folga tira da escala");
  await aba(p, "Folgas"); await p.fill("#lf-busca", "porto"); await p.locator(`[data-act=oc-mudar][data-id="${f.id}"]`).click(); await p.waitForSelector("#md-dia"); const op = await p.locator("#md-dia option").evaluateAll((l) => l.map((x) => x.value).filter(Boolean)); ok(op.includes(D2) && !op.includes(HOJE), "só oferece dias em que a pessoa trabalha", op); await p.selectOption("#md-dia", D2); await p.click("[data-act=oc-mudar-ok]"); await p.waitForTimeout(200);
  ok((await novas(p, "FOLGA"))[0].de === D2, "folga muda de dia"); ok(await tem(p, "#oque"), "painel mostra o que mudou"); const painel = await txt(p, "#oque"); ok(painel.includes(br(HOJE)) && painel.includes(br(D2)) && /PORTO/.test(painel), "painel mostra os dois dias", painel.slice(0, 200));
  ok(await p.inputValue("#lf-busca") === "porto", "busca continua depois de mudar"); await p.locator(`[data-act=pre-apagar][data-id="${f.id}"]`).click(); ok(await p.inputValue("#lf-busca") === "porto" && await p.locator(`[data-act=apagar][data-id="${f.id}"]`).isVisible(), "busca continua e o Confirmar aparece ao excluir");
  ok(await naEscala(p, HOJE, "PORTO") && !(await naEscala(p, D2, "PORTO")), "CRÍTICO: volta para a escala no dia antigo e sai no novo");
  await aba(p, "Folgas"); await p.fill("#lf-busca", "porto"); if (!(await p.locator(`[data-act=apagar][data-id="${f.id}"]`).count())) await p.locator(`[data-act=pre-apagar][data-id="${f.id}"]`).click(); await p.locator(`[data-act=apagar][data-id="${f.id}"]`).click(); await p.waitForTimeout(150); ok((await novas(p, "FOLGA")).length === 0, "excluir a folga"); ok(await p.inputValue("#lf-busca") === "porto", "busca continua depois de excluir"); ok(await naEscala(p, D2, "PORTO"), "CRÍTICO: folga excluída devolve à escala");
  // folga repetida não duplica
  p = await abre(); await cmd(p, "folga porto hoje"); await cmd(p, "folga porto hoje"); ok((await novas(p, "FOLGA")).length === 1, "folga repetida não duplica");
  // troca: quem assume entra no lugar; excluir devolve
  p = await abre(); const livre = await dados(p, `(d) => { const noQ = new Set([...document.querySelectorAll("table.quadro button.chip .nm")].map((x) => x.innerText.trim())); return d.gms.find((g) => g.equipe === "D1" && !noQ.has(g.nome) && !d.ocorrencias.some((o) => o.gm === g.id && o.de <= "${HOJE}" && (o.ate || o.de) >= "${HOJE}"))?.nome || d.gms.find((g) => /^D/.test(g.equipe) && !noQ.has(g.nome) && !d.ocorrencias.some((o) => o.gm === g.id && o.de <= "${HOJE}" && (o.ate || o.de) >= "${HOJE}")).nome; }`);
  await aba(p, "Trocas"); await p.fill("#tr-a", "PORTO"); await p.fill("#tr-b", livre); await p.fill("#tr-dia1", HOJE); if (await p.locator("#tr-volta").isChecked()) await p.locator("#tr-volta").uncheck(); await p.click("[data-act=tr-lancar]"); await p.waitForTimeout(200); const t1 = (await novas(p, "TROCA"))[0]; ok(!!t1, "lançar troca", await txt(p, "#toast").catch(() => "")); 
  if (t1) { await ir(p, "quadro"); ok(!(await noQuadro(p, "PORTO")) && await noQuadro(p, livre), "na troca, o colega entra no lugar"); await aba(p, "Trocas"); await p.locator(`[data-act=pre-apagar][data-id="${t1.id}"]`).click(); await p.click("[data-act=tr-apagar]"); await p.waitForTimeout(150); await ir(p, "quadro"); ok(await noQuadro(p, "PORTO") && !(await noQuadro(p, livre)), "excluir a troca desfaz os dois lados"); }
  // aviso
  p = await abre(); await aba(p, "Avisos"); await p.locator("textarea").first().fill("REUNIAO GERAL"); await p.fill("#av-de", HOJE); await p.fill("#av-ate", HOJE); await p.click("[data-act=av-salvar]"); await p.waitForTimeout(150); await ir(p, "quadro"); ok(/REUNIAO GERAL/.test(await p.locator("main").innerText()), "aviso aparece no quadro"); await dia(p, mais(HOJE, 1)); ok(!/REUNIAO GERAL/.test(await p.locator("main").innerText()), "e só no dia dele");
  // por texto
  p = await abre(); await cmd(p, "ferias porto 28/11 a 5/12 req 77"); const fe = (await novas(p, "FERIAS"))[0]; ok(fe?.de === "2026-11-28" && fe.ate === "2026-12-05" && fe.req === "77", "férias por texto", fe); await cmd(p, "folga ninguemexiste 28/11"); ok(/Falta/.test(await txt(p, "#cmd-prev")) && (await novas(p, "FOLGA")).length === 0, "nome errado não lança nada");
  // todos os lançamentos: busca
  await aba(p, "Todos"); await p.fill("#lf-busca", "porto"); const vis = await p.locator("table.lanc tbody tr:visible").allInnerTexts(); ok(vis.length > 0 && vis.every((x) => /PORTO/i.test(x)), "busca filtra as linhas", vis.slice(0, 2));
});
