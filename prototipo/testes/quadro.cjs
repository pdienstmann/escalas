// Quadro do dia: cobrir, trocar, tirar, estender, remanejar, arrastar, desfazer, fechar posto, copiar e colar
const { teste } = require("./base.cjs");
teste("quadro", async ({ ok, abre, dados, menu, item, chip, noQuadro, dia, tem, txt, topo, cmd, HOJE, mais }) => {
  const FURO = "table.quadro td > .furo:not(.oferecida)", novas = (p, t) => dados(p, `(d, t) => d.ocorrencias.filter((o) => o.tipo === t && !/^x\\d+$/.test(o.id)).map((o) => ({ ...o, nome: d.gms.find((g) => g.id === o.gm)?.nome }))`, t);
  const linha = (p, nome) => p.evaluate((n) => [...document.querySelectorAll("table.quadro button.chip")].filter((c) => c.innerText.includes(n)).map((c) => c.innerText.replace(/\s+/g, " ")).join(" "), nome);
  const linhaPosto = (p, nome) => p.evaluate((n) => [...document.querySelectorAll("table.quadro tbody tr")].find((t) => t.querySelector(".posto-btn")?.innerText.includes(n)).innerText, nome);
  let p = await abre();
  const furos = await p.locator(FURO).count(); ok(furos > 0, "mostra as vagas abertas", furos);
  // cobrir pelo teclado
  await p.locator(FURO).first().click(); const nome = (await txt(p, "#ed-lista li b")).trim(); await p.keyboard.press("Enter"); await item(p, "Já confirmou: lançar HE");
  let he = await novas(p, "HE"); ok(he.length === 1 && he[0].nome === nome && he[0].de === HOJE, "Enter e 'Já confirmou' lança a HE", he); ok(await noQuadro(p, nome), "quem cobriu aparece no quadro"); ok(await p.locator(FURO).count() < furos, "a vaga fecha");
  // desfazer e refazer
  await p.keyboard.press("Escape"); await p.locator("body").press("Control+z"); ok((await novas(p, "HE")).length === 0 && await p.locator(FURO).count() === furos, "Ctrl+Z desfaz"); await p.locator("body").press("Control+y"); ok((await novas(p, "HE")).length === 1, "Ctrl+Y refaz"); await p.click("#btn-desfazer"); ok((await novas(p, "HE")).length === 0, "botão Desfazer");
  // cobrir digitando
  await p.locator(FURO).first().click(); const alvo = (await p.locator("#ed-lista li[role=option] b").nth(3).innerText()).trim(); await p.fill("#ed-in", alvo.toLowerCase()); ok((await txt(p, "#ed-lista li b")).trim() === alvo, "digitar filtra a lista"); await p.fill("#ed-in", "zzzz"); ok(/Ninguém/.test(await txt(p, "#ed-lista")), "nome que não existe avisa"); await p.keyboard.press("Escape");
  // tirar do dia: cada motivo abre a vaga e guarda o tipo certo
  for (const [t, tipo] of [["Folga", "FOLGA"], ["Faltou", "FALTA"], ["Atestado", "ATESTADO"], ["Compensação", "BH_COMP"]]) {
    p = await abre(); await menu(p, chip(p, "PORTO"), ["Tirar do dia", t]); await p.waitForTimeout(200); if (await p.locator("#pop:not([hidden]) [data-act*=salvar], #drawer [data-act*=salvar]").count()) await p.locator("#pop:not([hidden]) [data-act*=salvar], #drawer [data-act*=salvar]").first().click();
    const o = await novas(p, tipo); ok(o.length === 1 && o[0].nome === "PORTO" && o[0].de === HOJE && !(await noQuadro(p, "PORTO")), `tirar do dia: ${t}`, o); await p.close();
  }
  // estender
  p = await abre(); await menu(p, chip(p, "PORTO"), ["Estender horário", "+2h"]); he = await novas(p, "HORARIO"); ok(he.length === 1 && he[0].nome === "PORTO" && he[0].fim === "21:00" && he[0].de === HOJE, "estender +2h leva o horário até as 21h", he); ok(/2h de hora extra/.test(await txt(p, "#toast")) && /19:00\/21:00 HE/.test(await linha(p, "PORTO")), "e conta 2h de hora extra", await linha(p, "PORTO"));
  // conta como hora extra
  p = await abre(); await menu(p, chip(p, "PORTO"), ["Conta como", "Hora extra"]); ok((await novas(p, "HE")).some((o) => o.nome === "PORTO"), "conta como hora extra"); ok(await noQuadro(p, "PORTO"), "e a pessoa continua na escala");
  // trocar a pessoa
  p = await abre(); await menu(p, chip(p, "PORTO"), "Trocar o GM"); const novo = (await txt(p, "#ed-lista li b")).trim(); await p.keyboard.press("Enter"); await p.waitForTimeout(200); if (await tem(p, "#menu")) await p.locator("#menu button:not([disabled])").first().click(); await p.waitForTimeout(150); ok(!(await noQuadro(p, "PORTO")) && await noQuadro(p, novo), "trocar o GM", novo);
  // editar horário e observação
  p = await abre(); await menu(p, chip(p, "PORTO"), "Editar horário"); await p.fill("#p-fim", "17:00"); await p.fill("#c-obs", "sai mais cedo"); await p.click("[data-act=card-salvar]"); await p.waitForTimeout(150); ok(/17:00/.test(await linha(p, "PORTO")), "horário só deste dia"); await dia(p, mais(HOJE, 2)); ok(!/17:00/.test(await linha(p, "PORTO")), "os outros dias não mudam");
  // remanejar arrastando para uma vaga
  p = await abre("quadro", { h: 1100 }); const f = p.locator(FURO).first(); await f.scrollIntoViewIfNeeded(); const a = await chip(p, "PORTO").boundingBox(), b = await f.boundingBox();
  await p.mouse.move(a.x + 20, a.y + 6); await p.mouse.down(); await p.mouse.move(a.x + 40, a.y + 30, { steps: 4 }); await p.mouse.move(b.x + 40, b.y + 8, { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(300); if (await tem(p, "#menu")) await p.locator("#menu button:not([disabled])").first().click(); await p.waitForTimeout(150);
  ok((await novas(p, "REMANEJ")).some((o) => o.nome === "PORTO"), "arrastar remaneja para a vaga", await novas(p, "REMANEJ"));
  // deixar sem GM
  p = await abre(); const n0 = await p.locator(FURO).count(); await menu(p, p.locator(FURO).first(), "Deixar sem GM"); ok(await p.locator(FURO).count() < n0 && (await novas(p, "VAGAS")).length === 1, "deixar sem GM neste dia"); await dia(p, mais(HOJE, 7)); ok((await dados(p, `(d) => d.postos.find((x) => x.id === "rodov").vagas.t2`)) === 1, "o padrão do posto não muda");
  // fechar e reabrir posto
  p = await abre(); const pb = () => p.locator("table.quadro .posto-btn", { hasText: "ACESSO PRINCIPAL" }).first(); await menu(p, pb(), ["Fechar o posto hoje", "Mostrar como FECHADO"]); ok(/FECHADO/i.test(await linhaPosto(p, "ACESSO PRINCIPAL")), "posto fechado aparece como FECHADO"); await menu(p, pb(), "Voltar a funcionar"); ok(!/FECHADO/i.test(await linhaPosto(p, "ACESSO PRINCIPAL")), "reabrir o posto");
  // navegar entre dias
  p = await abre(); await p.locator("[data-act=dia][data-n='1']").click(); ok(await p.inputValue("#q-dia") === mais(HOJE, 1), "seta vai para o dia seguinte"); await p.click("[data-act=ir-hoje]"); ok(await p.inputValue("#q-dia") === HOJE, "botão Hoje volta");
  // inspetor
  await p.click("[data-act=pop-insp]"); await p.fill("#in-nome", "BUENO"); await p.click("[data-act=insp-salvar]"); await p.waitForTimeout(150); ok(/BUENO/.test(await txt(p, "[data-act=pop-insp]")), "trocar o inspetor do dia");
  // só os furos e página inteira
  const linhas = await p.locator("table.quadro tbody tr:visible").count(); await topo(p, "Exibir", "Só os furos"); ok(await p.locator("table.quadro tbody tr:visible").count() < linhas, "mostrar só os furos"); await topo(p, "Exibir", /Só os furos/); await topo(p, "Exibir", "Página inteira"); await p.waitForTimeout(200); ok(await p.locator(".inteira").count() > 0, "página inteira abre");
  // barra: nome do posto leva até ele; Montar conta pessoas, igual ao Resumo
  p = await abre(); await cmd(p, "rodoviaria"); ok(await p.locator("th.pisca-cel", { hasText: "RODOVIÁRIA" }).count() === 1, "digitar o posto leva até ele");
  await dia(p, mais(HOJE, 1)); const fm = Number((await txt(p, "[data-act=ps-abrir]")).match(/\d+/)[0]); await p.click("[data-act=ps-abrir]"); ok(new RegExp(`Faltam ${fm} vagas`).test(await txt(p, "#drawer")), "Montar mostra o mesmo número do botão", [fm, (await txt(p, ".ps-cont"))]);
  // operação
  p = await abre(); await topo(p, "Inserir", "Operação"); await p.fill("#op-nome", "OPERACAO TESTE"); await p.fill("#op-local", "PRACA"); await p.fill("#op-ini", "18:00"); await p.fill("#op-fim", "23:00"); await p.fill("#op-outra", "9999"); await p.click("[data-act=op-add-outra]"); await p.click("[data-act=op-salvar]"); await p.waitForTimeout(200); ok(/OPERACAO TESTE/.test(await txt(p, "table.quadro >> xpath=..")) || /OPERACAO TESTE/.test(await txt(p, "main")), "operação nova aparece no quadro"); await dia(p, mais(HOJE, 1)); ok(!/OPERACAO TESTE/.test(await txt(p, "main")), "e só no dia dela");
});
