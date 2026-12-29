// Toda ação do quadro precisa ter efeito de verdade: passa por cada opção dos menus, do arrastar e do cartão, em 12 situações de serviço,
// e confere que (1) se gravou, a escala mudou; (2) desfazer volta exatamente ao que era e refazer repete; (3) ninguém fica em dois lugares ao mesmo tempo;
// (4) mudar de lugar não some com as horas de ninguém.
const { teste } = require("./base.cjs");
const PREPARA = (()=>{const T=window.__testeFolgas;window.K={};const id=()=>"zz"+Math.random().toString(36).slice(2,8);const d=T.data,dia="2026-11-27";
K.nome=g=>d.gms.find(x=>x.id===g)?.nome;K.p=x=>d.postos.find(y=>y.id===x)?.nome||"-";
const q=document.querySelector("#q-dia");q.value=dia;q.dispatchEvent(new Event("change",{bubbles:true}));
const cd=T.calcularDia(d,dia),us=new Set(),pega=(f)=>{const x=cd.designacoes.find(y=>y.posto&&!us.has(y.gm)&&cd.designacoes.filter(z=>z.gm===y.gm).length===1&&f(y));if(x)us.add(x.gm);return x};const tp=x=>d.postos.find(y=>y.id===x).tipo;
const base=y=>y.nat==="normal"||y.origem==="base";
const C={};C["normal posto"]=pega(y=>base(y)&&!y.remanejado&&!["vtr","moto","reserva"].includes(tp(y.posto)));C["normal vtr"]=pega(y=>base(y)&&!y.remanejado&&tp(y.posto)==="vtr");
const livre=d.gms.filter(g=>g.ativo!==false&&!g.naoFazHE&&!cd.designacoes.some(y=>y.gm===g.id)&&!cd.afastados.some(y=>y.gm===g.id));
const up="upacan",add=o=>d.ocorrencias.push({id:id(),de:dia,...o});let k=0;
add({tipo:"HE",gm:livre[k].id,ini:"07:00",fim:"19:00",posto:up,req:""});C["HE posto"]={gm:livre[k++].id};add({tipo:"BH_MAIS",gm:livre[k].id,ini:"19:00",fim:"07:00",posto:up,req:""});C["BH posto"]={gm:livre[k++].id};
const vt=d.postos.find(y=>y.tipo==="vtr"&&y.ativo!==false).id;add({tipo:"HE",gm:livre[k].id,ini:"07:00",fim:"19:00",posto:vt,funcao:"Motorista",req:""});C["HE vtr"]={gm:livre[k++].id};
let r=pega(y=>base(y)&&!y.remanejado&&tp(y.posto)!=="vtr"&&y.ini===420);add({tipo:"REMANEJ",gm:r.gm,ate:dia,posto:up});C["remanejado"]=r;
r=pega(y=>base(y)&&!y.remanejado&&y.ini===420&&y.fim===1140);add({tipo:"REMANEJ",gm:r.gm,ate:dia,posto:up,ini:"07:00",fim:"13:00"});C["remanej parcial"]=r;
r=pega(y=>base(y)&&!y.remanejado&&y.ini===420&&y.fim===1140);add({tipo:"TROCA",gm:r.gm,substituto:livre[k].id});C["troca (quem cobre)"]={gm:livre[k++].id};
r=pega(y=>base(y)&&!y.remanejado&&y.ini===420&&y.fim===1140);add({tipo:"HORARIO",gm:r.gm,alvo:"420-1140",ini:"07:00",fim:"22:00"});C["horario mudado"]=r;
r=pega(y=>y.recorrente||y.fixa);if(!r)r=cd.designacoes.find(y=>(y.fixa||y.recorrente)&&y.posto);if(r)C["HE fixa"]=r;
r=pega(y=>base(y)&&!y.remanejado&&y.ini===420&&y.fim===1140);add({tipo:"HE",gm:r.gm,ini:"19:00",fim:"01:00",posto:r.posto,req:""});C["normal + HE"]=r;
r=cd.designacoes.find(y=>y.ini===1140&&y.posto&&base(y)&&!us.has(y.gm));C["normal noite"]=r;
d._versao=(d._versao||0)+1;T.render();K.C=Object.fromEntries(Object.entries(C).filter(([,v])=>v).map(([a,v])=>[a,v.gm]));K.dia=dia;K.foto=JSON.stringify(d);
K.volta=()=>{document.activeElement?.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));document.activeElement?.blur();getSelection().removeAllRanges();const u=JSON.parse(K.foto),v=(d._versao||0)+1;for(const k in d)if(!(k in u))delete d[k];Object.assign(d,u);d._versao=v;if(K.hash){location.hash=K.hash;T.ui.view=K.hash}T.ui.drawer=null;T.ui.pop=null;document.querySelector("#menu").hidden=true;const t=document.querySelector("#toast");if(t)t.innerText="";T.render()};
const h=m=>String(Math.floor(m/60)%24).padStart(2,"0")+(m%60?":"+m%60:"");
K.sig=(dd=dia)=>{const x=T.calcularDia(d,dd),l=new Set(x.designacoes.map(y=>`${K.nome(y.gm)} ${h(y.ini)}-${h(y.fim)} ${K.p(y.posto)} ${y.nat}${y.funcao?" "+y.funcao:""}${y.req?" REQ"+y.req:""}`));for(const y of x.furos)l.add(`FURO ${K.p(y.posto)} ${y.turno} x${y.faltam}`);for(const y of x.afastados)l.add(`FORA ${K.nome(y.gm)} ${y.tipo}`);for(const y of x.fa)l.add(`${y.tipo}${y.oculto?" oculto":""} ${K.p(y.posto)}`);return l};
K.dif=(a,z)=>[...[...a].filter(x=>!z.has(x)).map(x=>"−"+x),...[...z].filter(x=>!a.has(x)).map(x=>"+"+x)].join("; ");
K.abre=(cl)=>{const g=K.C[cl],ds=[...document.querySelectorAll("table.quadro button.chip[data-des]")].filter(e=>e.querySelector(".nm")?.innerText.trim().startsWith(K.nome(g)));const e=ds[cl==="normal + HE"?ds.length-1:0];if(!e)return false;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.left+5,clientY:r.top+5}));return true};
});
const VER = () => {
  const T = window.__testeFolgas, oc = () => JSON.stringify(T.data.ocorrencias), tecla = (key) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true }));
  const duplo = () => { const l = T.calcularDia(T.data, K.dia).designacoes; return l.filter((a, i) => l.some((b, j) => j > i && a.gm === b.gm && Math.min(a.fim, b.fim) > Math.max(a.ini, b.ini))).map((a) => K.nome(a.gm)); };
  const horas = (cl) => T.calcularDia(T.data, K.dia).designacoes.filter((x) => x.gm === K.C[cl]).reduce((n, x) => n + x.fim - x.ini, 0);
  K.pausa = (ms = 20) => new Promise((z) => setTimeout(z, ms));
  K.confere = async (cl, faz, lugar) => { // devolve a lista de problemas
    K.volta(); const a = oc(), sa = K.sig(), da = duplo(), ha = horas(cl), r = []; const nada = await faz(); await K.pausa(); if (nada) return [nada];
    const b = oc(); if (a === b) return []; const sb = K.sig(), dif = K.dif(sa, sb); K.feitas = (K.feitas || 0) + 1;
    if (!dif) r.push("gravou, mas a escala não mudou");
    const db = duplo().filter((x) => !da.includes(x)); if (db.length) r.push(`em dois lugares ao mesmo tempo: ${db}`);
    if (lugar && horas(cl) !== ha) r.push(`horas mudaram de ${ha / 60} para ${horas(cl) / 60}: ${dif}`);
    tecla("z"); await K.pausa(); if (oc() !== a) r.push("desfazer não voltou ao que era"); tecla("y"); await K.pausa(); if (oc() !== b) r.push("refazer não repetiu");
    return r;
  };
  K.turno = { t1: 1500, t2: 420, t3: 780, t4: 1140 };
  K.solta = (cl, alvo, turno, cop) => {
    const d = [...T.ui.desMap.values()].find((x) => x.gm === K.C[cl] && (cl !== "normal + HE" || x.nat === "he")); if (!d) return [];
    const posto = alvo === "MESMO" ? d.posto : alvo === "VTR" ? T.data.postos.filter((y) => y.tipo === "vtr" && y.ativo !== false)[2].id : alvo, m = K.turno[turno];
    K.s = { des: d, drop: { posto, turno, des: [...T.ui.desMap.values()].find((x) => x.posto === posto && x.gm !== d.gm && x.ini <= m && x.fim > m) } };
    return T.opcoesSoltar(d, K.s.drop, cop);
  };
};
const PULA = "mn-copiar|mn-msg|mn-hist|mn-ficha|mn-busca|dr-cancelar|ed-nada|imprimir|mn-req|desfazer|refazer";
teste("efeitos", async ({ ok, abre }) => {
  const pagina = async () => { const p = await abre(); await p.evaluate(PREPARA); await p.evaluate(VER); return p; };
  const conta = (p) => p.evaluate(() => K.feitas || 0), diz = (r, onde) => ok(!r.length, onde, r.join(" | "));
  const menu = async () => {
    const p = await pagina(), cls = await p.evaluate(() => { K.hash = "quadro"; return Object.keys(K.C); }); ok(cls.length === 12, "12 situações montadas", cls);
    for (const cl of cls) {
      const its = await p.evaluate(async ([cl, pula]) => { K.volta(); if (!K.abre(cl)) return null; await K.pausa(); return [...document.querySelectorAll("#menu button")].map((e, i) => ({ i, t: e.innerText.trim().split("\n")[0], act: e.dataset.act || "", fora: e.disabled || !e.dataset.act || new RegExp(pula).test(e.dataset.act) })).filter((x) => !x.fora); }, [cl, PULA]);
      ok(its?.length > 3, `${cl}: menu do nome abre`);
      for (const x of its || []) diz(await p.evaluate(([cl, i, act]) => K.confere(cl, async () => { K.abre(cl); await K.pausa(); const e = document.querySelectorAll("#menu button")[i]; if (e?.dataset.act !== act) return "o menu mudou"; e.click(); }), [cl, x.i, x.act]), `menu · ${cl} · ${x.t}`);
    }
    ok(await conta(p) > 70, "menu: ações conferidas", await conta(p));
  };
  const arrasta = async (metade) => {
    const p = await pagina(), cls = (await p.evaluate(() => Object.keys(K.C))).filter((_, i) => i % 2 === metade);
    for (const cl of cls) for (const [alvo, turno, cop] of [["upac", "t2", false], ["upac", "t4", false], ["MESMO", "t4", false], ["upac", "t1", true], ["VTR", "t2", false]]) {
      const its = await p.evaluate(([cl, a, t, c]) => { K.volta(); return K.solta(cl, a, t, c).map((x) => ({ t: x.t, act: x.act, desab: x.desab })); }, [cl, alvo, turno, cop]);
      for (const [i, x] of its.entries()) if (x.act && x.act !== "dr-cancelar" && !x.desab) diz(await p.evaluate(([cl, a, t, c, i, lugar]) => K.confere(cl, async () => {
        const its = K.solta(cl, a, t, c), T = window.__testeFolgas; T.abrirMenu([its[i]], 300, 300, document.querySelector("table.quadro button.chip"), K.s); const e = document.querySelector("#menu button[data-act^=dr-], #menu button[data-act^=mn-]"); if (!e) return "sem botão"; e.click();
      }, lugar), [cl, alvo, turno, cop, i, /^Remanejar/.test(x.t)]), `arrastar · ${cl} → ${alvo} ${turno} · ${x.t}`);
    }
    ok(await conta(p) > 40, "arrastar: ações conferidas", await conta(p));
  };
  const cartao = async () => {
    const p = await pagina();
    for (const cl of await p.evaluate(() => Object.keys(K.C))) for (const [a, z] of [[-60, 0], [60, 0], [0, -60], [0, 60]]) diz(await p.evaluate(([cl, a, z]) => K.confere(cl, async () => {
      K.abre(cl); document.querySelector("#menu [data-act=mn-card]").click(); await K.pausa(); const I = document.querySelector("#p-ini"), F = document.querySelector("#p-fim");
      const m = (v, x) => { const [h, k] = v.split(":").map(Number), t = (h * 60 + k + x + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
      I.value = m(I.value, a); F.value = m(F.value, z); document.querySelector("#pop [data-act=card-salvar]").click();
    }), [cl, a, z]), `cartão · ${cl} · ${a ? `entrada ${a}` : `saída ${z}`} min`);
    ok(await conta(p) === 47, "cartão: 47 mudanças gravadas (a HE por cima do próprio serviço é recusada)", await conta(p));
    // a vaga ao lado de quem já trabalha em outro posto naquele horário não oferece "começa mais cedo"
    const mais = await p.evaluate(async () => { K.volta(); const e = document.querySelector("td[data-turno=t2] .furo"); e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); await K.pausa(); return document.querySelector("#menu").innerText; });
    ok(/Escolher quem cobre/.test(mais) && !/começa mais cedo/.test(mais), "vaga: não oferece quem já está em outro posto", mais.slice(0, 200));
  };
  // remanejamento de vários dias, só na madrugada: mudar um dia não mexe nos outros (nem pede para abrir dia finalizado)
  const noite = async () => {
    const p = await abre(); const ver = (x) => p.evaluate((x) => { const T = window.__testeFolgas, g = T.data.gms.find((y) => y.nome === "TOLEDO"); return T.calcularDia(T.data, x).designacoes.filter((y) => y.gm === g.id).sort((a, b) => a.ini - b.ini).map((y) => `${y.ini}-${y.fim} ${y.posto} ${y.nat}`).join("; "); }, x);
    await p.evaluate(() => { const T = window.__testeFolgas, d = T.data; d.ocorrencias.push({ id: "r1", tipo: "REMANEJ", gm: d.gms.find((x) => x.nome === "TOLEDO").id, de: "2026-11-25", ate: "2026-11-29", posto: "upac", ini: "01:00", fim: "07:00" }); d._versao = (d._versao || 0) + 1; T.render(); });
    await p.fill("#q-dia", "2026-11-27"); await p.waitForTimeout(120); const antes = await ver("2026-11-25"); ok(antes === "1140-1500 sala normal; 1500-1860 upac normal", "madrugada remanejada", antes);
    for (const [posto, a, z, quer] of [["upac", "02:00", "07:00", "1140-1560 sala normal; 1560-1860 upac normal"], ["sala", "19:00", "03:00", "1140-1620 sala normal; 1620-1860 upac normal"], ["upac", "01:00", "08:00", "1140-1500 sala normal; 1500-1860 upac normal; 1860-1920 upac he"], ["sala", "19:00", "07:00", "1140-1860 sala normal"]]) {
      await p.locator(`table.quadro td[data-posto=${posto}] button.chip[data-des]`, { hasText: "TOLEDO" }).first().click({ button: "right" }); await p.locator("#menu [data-act=mn-card]").click(); await p.fill("#p-ini", a); await p.fill("#p-fim", z); await p.click("#pop [data-act=card-salvar]"); await p.waitForTimeout(120);
      const v = await ver("2026-11-27"); ok(v === quer, `serviço da noite dividido: ${posto} ${a}–${z}`, v); ok(await ver("2026-11-25") === antes, "o outro dia fica igual"); await p.keyboard.press("Control+z"); await p.waitForTimeout(100);
    }
  };
  await Promise.all([menu(), arrasta(0), arrasta(1), cartao().then(noite)]);
});
