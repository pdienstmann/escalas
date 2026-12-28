// App aberto de um dia para o outro: "hoje" anda sozinho, sem tirar ninguém do meio de um trabalho; e a virada do mês
const { teste } = require("./base.cjs");
teste("virada", async ({ ok, abre, ir, dia, cmd, dados, muda, txt }) => {
  const hora = async (p, t) => { await p.clock.setFixedTime(new Date(`${t}:00-03:00`)); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(150); };
  const noDia = (p) => p.inputValue("#q-dia");
  let p = await abre("quadro"); await hora(p, "2026-11-26T23:55"); ok(await noDia(p) === "2026-11-26", "antes da meia-noite fica no dia");
  await p.locator("h1, .barra").first().click({ position: { x: 2, y: 2 } }); await hora(p, "2026-11-27T00:02"); ok(await noDia(p) === "2026-11-26", "mexeu há pouco: não troca o dia no meio do trabalho");
  await hora(p, "2026-11-27T00:20"); ok(await noDia(p) === "2026-11-27", "tela parada: passa para o dia novo", await noDia(p)); ok(/27\/11/.test(await txt(p, "#toast")), "e avisa", await txt(p, "#toast"));
  await cmd(p, "folga kraemer hoje"); ok((await dados(p, `(d) => d.ocorrencias.filter((o) => o.tipo === "FOLGA" && !/^x\\d+$/.test(o.id)).map((o) => o.de)`)).join() === "2026-11-27", "“hoje” digitado é o dia novo");
  await dia(p, "2026-12-05"); await hora(p, "2026-11-28T10:00"); ok(await noDia(p) === "2026-12-05", "quem olha outro dia de propósito continua nele"); await p.close();
  // virada do mês: o Resumo acompanha
  p = await abre("pendencias"); await hora(p, "2026-12-01T08:00"); ok(/Dezembro de 2026/.test(await txt(p, "main")), "Resumo passa para o mês novo"); await p.close();
  // outros perfis: a folha de ontem vale até a rendição das 7h
  p = await abre("quadro"); await muda(p, `(d) => { for (const dia of ["2026-11-26", "2026-11-27"]) if (!d.controle.some((c) => c.tipo === "FECHADO" && c.dia === dia)) d.controle.push({ id: "fz" + dia, tipo: "FECHADO", dia }); }`);
  await ir(p, "ajustes"); await p.locator("[data-act=perfil-ver]").first().click(); await ir(p, "ver"); const tit = () => txt(p, ".ver-tit h2"); ok(/26\/11/.test(await tit()), "inspetor vê hoje", await tit());
  await hora(p, "2026-11-27T03:00"); ok(/Ontem.*26\/11/.test(await tit()), "de madrugada continua na folha que está valendo", await tit());
  await hora(p, "2026-11-27T07:01"); ok(/Hoje.*27\/11/.test(await tit()), "às 7h passa para a folha nova", await tit());
});
