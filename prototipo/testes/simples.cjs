// Telas enxutas: topo do quadro numa linha, Resumo da semana em diante e a frase da ficha
const { teste } = require("./base.cjs");
teste("simples", async ({ ok, abre, ir, dia, item, cmd, txt, muda, dados }) => {
  const passo = (p) => p.locator(".passo-dia").getAttribute("data-act");
  let p = await abre("quadro");
  // quadro: o botão principal acompanha a situação do dia
  ok(await passo(p) === "ps-abrir" && /faltam 5/.test(await txt(p, ".passo-dia")), "com vagas, o próximo passo é Montar", await txt(p, ".passo-dia"));
  await p.click("[data-act=qd-pend]"); const its = await p.locator("#menu [data-act=at-ir]").allInnerTexts(), n = its.reduce((t, x) => t + Number(x.match(/\d+/)?.[0] || 1), 0);
  ok(n === Number((await txt(p, "[data-act=qd-pend]")).match(/\d+/)[0]), "a lista soma o número do botão", its.join()); await p.locator("#menu [data-act=at-ir]").first().click(); await p.waitForTimeout(150); ok(await p.locator(".pisca-cel").count() === 1, "tocar numa pendência leva até ela no quadro");
  await p.click("[data-act=qd-mais]"); ok(/O que mudou/.test(await txt(p, "#menu")) && /Imprimir/.test(await txt(p, "#menu")), "o resto está no ⋯"); await item(p, "Conferir e finalizar"); await p.click("[data-act=fin-ok]"); await p.waitForTimeout(200);
  ok(/Finalizada/.test(await txt(p, ".pts")) && await passo(p) === "imprimir-folha", "finalizada: o passo vira Imprimir"); await p.click("[data-act=qd-mais]"); ok(await p.locator("#menu [data-act=tr-editar]").count() === 1, "e o ⋯ deixa editar mesmo assim"); await p.locator("#menu [data-act=tr-editar]").click(); await p.waitForTimeout(150); ok(await p.locator("#tranca").isVisible(), "pedindo confirmação"); await p.close();
  p = await abre("quadro"); ok(await p.locator(".disposicao .chip").count() === 2, "à disposição continua com os nomes"); await p.locator(".disposicao .chip").first().click(); ok(/Mandar para|Voltar para/.test(await txt(p, "#menu")), "e o clique manda a uma vaga"); await p.close();
  // celular: duas faixas antes da escala, e a barra de lançar abre pela lupa
  p = await abre("quadro", { cel: true }); const alt = await p.evaluate(() => { const b = document.querySelector("main > .barra").getBoundingClientRect(); return b.height; }); ok(alt < 125, "topo com duas faixas no celular", alt);
  ok(!(await p.locator("#cmd").isVisible()), "a barra de lançar fica recolhida"); await p.click("[data-act=qd-busca]"); await p.fill("#cmd", "folga kraemer 27/11"); await p.press("#cmd", "Enter"); ok(await dados(p, `(d) => d.ocorrencias.some((o) => o.tipo === "FOLGA" && o.de === "2026-11-27" && !/^x\\d+$/.test(o.id))`), "a lupa abre e lança");
  await dia(p, "2026-11-28"); ok(/s[áa]b 28\/11/.test(await txt(p, ".dt-t")), "a data mostra o dia da semana", await txt(p, ".dt-t")); await p.close();
  // resumo: da semana atual em diante
  p = await abre("pendencias"); const d1 = () => p.locator(".cal-mes .cal-d").first().getAttribute("data-dia"); ok(await d1() === "2026-11-22", "começa no domingo desta semana", await d1());
  await p.click("[data-act=pn-antes]"); ok(await d1() === "2026-11-01", "dá para ver os dias que passaram"); await p.click("[data-act=pn-antes]"); ok(await d1() === "2026-11-22", "e esconder de novo");
  await p.click("[data-act=pn-modo][data-m=he]"); ok(await d1() === "2026-11-01", "horas extras mostra o mês todo"); await p.click("[data-act=pn-modo][data-m=falta]"); await p.locator("[data-act=pn-mes]").last().click(); ok(await d1() === "2026-12-01", "outro mês aparece inteiro"); await p.locator("[data-act=pn-mes]").first().click();
  const v = await p.locator("[data-act=vg-mais]").count(); await p.locator("[data-act=vg-mais]").first().click(); await item(p, "Não precisa cobrir"); await p.waitForTimeout(150); ok(await p.locator("[data-act=vg-mais]").count() === v - 1, "“Não precisa cobrir” tira a vaga da lista"); await p.close();
  p = await abre("pendencias"); await p.locator("[data-act=vg-mais]").first().click(); await ir(p, "mes"); ok(!(await p.locator("#menu").isVisible()), "trocar de tela fecha o menu aberto"); await p.close();
  // ficha: a primeira frase bate com a escala
  p = await abre("ficha"); const abreGm = async (nome) => { await p.fill("#fi-gm", nome); await p.press("#fi-gm", "Enter"); await p.waitForTimeout(200); return txt(p, ".fi-frase"); };
  const r = await p.evaluate(() => { const T = window.__testeFolgas, d = T.data, cd = T.calcularDia(d, "2026-11-26"), nome = (g) => d.gms.find((x) => x.id === g).nome, a = cd.designacoes.find((x) => x.posto && cd.designacoes.filter((y) => y.gm === x.gm).length === 1), fe = d.ocorrencias.find((o) => o.tipo === "FERIAS" && o.de <= "2026-11-26" && o.ate > "2026-11-26"), l = d.gms.find((g) => g.ativo !== false && !cd.designacoes.some((x) => x.gm === g.id) && !cd.afastados.some((x) => x.gm === g.id) && !d.ocorrencias.some((o) => o.gm === g.id && (o.ate || o.de) >= "2026-11-26" && o.tipo !== "HE")); return { tr: nome(a.gm), posto: d.postos.find((x) => x.id === a.posto).nome, fe: nome(fe.gm), livre: l && nome(l.id) }; });
  const t1 = await abreGm(r.tr); ok(/Trabalha hoje/.test(t1) && t1.includes(r.posto), "quem trabalha: diz onde", t1); const t2 = await abreGm(r.fe); ok(/Hoje: férias até/.test(t2), "de férias: diz até quando", t2);
  if (r.livre) { const t3 = await abreGm(r.livre); ok(/Não trabalha hoje. Próximo serviço: .*\d\d\/\d\d/.test(t3), "de folga da escala: diz o próximo serviço", t3); }
  ok(/Última que fez/.test(await txt(p, ".fi-dl")) && /Banco de horas/.test(await txt(p, ".fi-dl")), "os números continuam em Horas extras"); await p.locator(".ficha-cab, .cols-ficha").last().locator("[data-act=hr-gm]").click(); await p.waitForTimeout(150); ok(/#mes/.test(p.url()), "corrigir abre as horas do GM");
});
