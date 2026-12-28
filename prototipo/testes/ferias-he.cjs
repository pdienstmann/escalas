// Sugestões de hora extra: etiqueta de férias em qualquer período do mês; preferência só para férias longas
const { teste } = require("./base.cjs");
teste("ferias-he", async ({ ok, abre, dados, muda, ir, HOJE }) => {
  const FURO = "table.quadro td > .furo:not(.oferecida)", p = await abre(), lista = async () => { await p.locator(FURO).first().click(); await p.waitForTimeout(100); const l = await p.locator("#ed-lista li[role=option]").allInnerTexts(); await p.keyboard.press("Escape"); return l; };
  const l = await lista(), nome = (x) => x.split("\n")[0].trim(), i0 = l.findIndex((x, i) => i > 5 && !/férias/.test(x) && Number((x.match(/(\d+)h HE/) || [])[1]) < 30), alvo = nome(l[i0]);
  const poe = (de, ate) => muda(p, `(d, a) => { const g = d.gms.find((x) => x.nome === a[0]); d.ocorrencias = d.ocorrencias.filter((o) => o.id !== "tf"); d.ocorrencias.push({ id: "tf", tipo: "FERIAS", gm: g.id, de: a[1], ate: a[2] }); }`, [alvo, de, ate]);
  await poe("2026-11-02", "2026-11-13"); const l2 = await lista(), i2 = l2.findIndex((x) => nome(x) === alvo); ok(i2 >= 0 && i2 < i0, `férias longas sobem na lista (${i0 + 1}º → ${i2 + 1}º)`); ok(/férias 02\/11 a 13\/11/.test(l2[i2]), "mostra o período", l2[i2]); ok(nome(l2[0]) === nome(l[0]), "quem é do posto no dia oposto continua em primeiro", [l[0], l2[0]]);
  await poe("2026-11-28", "2026-12-05"); const l3 = await lista(), i3 = l3.findIndex((x) => nome(x) === alvo); ok(i3 < 0 || i3 >= i0 - 1, "férias curtas não passam na frente", [i0, i3]); ok(i3 < 0 || /férias 28\/11 a 05\/12/.test(l3[i3]), "mas o período aparece");
  await poe("2026-11-02", "2026-11-13"); await ir(p, "mes"); await p.selectOption("#m-mais", "fer"); ok((await p.locator(".hr-r tbody tr").allInnerTexts()).some((x) => x.includes(alvo)), "filtro 'Férias em boa parte do mês'"); void HOJE; void dados;
});
