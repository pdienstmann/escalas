// Apoio dos testes de tela: abre a versão de demonstração (dados fictícios) com o relógio parado em 26/11/2026.
let pw; try { pw = require("playwright"); } catch { pw = require("/opt/node22/lib/node_modules/playwright"); }
const path = require("path");
const HOJE = "2026-11-26", PAGINA = "file://" + path.join(__dirname, "..", "escala-gm.html");
const mais = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const br = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

function teste(nome, fn) {
  (async () => {
    const b = await pw.chromium.launch(), erros = []; let falhas = 0, n = 0;
    const ok = (x, t, extra = "") => { n++; if (!x) { falhas++; console.log(`FALHOU ${nome}: ${t}${extra === "" ? "" : ` → ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`); } else if (process.env.DETALHE) console.log(`ok     ${nome}: ${t}`); };
    // página nova, com os dados de exemplo intactos
    const abre = async (aba = "quadro", { w = 1366, h = 800, url = PAGINA, cel = false, contexto } = {}) => {
      const c = contexto || await b.newContext({ viewport: cel ? { width: 390, height: 844 } : { width: w, height: h }, hasTouch: cel, timezoneId: "America/Sao_Paulo", locale: "pt-BR", reducedMotion: "reduce", acceptDownloads: true, permissions: url.startsWith("file:") ? [] : ["clipboard-read", "clipboard-write"] });
      const p = await c.newPage(); p.setDefaultTimeout(5000); await p.clock.setFixedTime(new Date(`${HOJE}T10:00:00-03:00`));
      p.on("pageerror", (e) => erros.push(e.message)); p.on("dialog", (d) => d.accept());
      if (url) { await p.goto(`${url}${url.startsWith("file:") ? `#${aba}` : ""}`); if (url.startsWith("file:")) await p.waitForSelector("main > *"); }
      return p;
    };
    const u = {
      dados: (p, f, a) => p.evaluate(`(() => { const d = window.__testeFolgas.data; return (${f})(d, ${JSON.stringify(a ?? null)}); })()`),
      muda: (p, f, a) => p.evaluate(`(() => { const t = window.__testeFolgas, d = t.data; (${f})(d, ${JSON.stringify(a ?? null)}); d._versao = (d._versao || 0) + 1; t.render(); })()`), // mexe nos dados por fora, sem passar pela tela
      ir: async (p, aba) => { await p.evaluate((x) => { location.hash = x; }, aba); await p.waitForTimeout(120); },
      dia: async (p, d) => { await p.fill("#q-dia", d); await p.waitForTimeout(120); },
      menu: async (p, alvo, texto) => { await alvo.click({ button: "right" }); await p.waitForSelector("#menu:not([hidden])"); if (texto) await u.item(p, texto); },
      item: async (p, texto) => { // clica num item do menu, abrindo o submenu se precisar
        for (const t of [].concat(texto)) await p.locator("#menu button", { hasText: t }).first().click();
        await p.waitForTimeout(100);
      },
      topo: async (p, menu, texto) => { await p.locator(".menubar button", { hasText: menu }).click(); await u.item(p, texto); },
      cmd: async (p, txt) => { await p.fill("#cmd", txt); await p.press("#cmd", "Enter"); await p.waitForTimeout(150); },
      chip: (p, nome) => p.locator("table.quadro button.chip[data-des]", { hasText: nome }).first(),
      noQuadro: async (p, nome) => (await p.locator("table.quadro button.chip .nm").allInnerTexts()).some((x) => x.trim() === nome),
      tem: (p, sel) => p.locator(sel).first().isVisible(),
      txt: (p, sel) => p.locator(sel).first().innerText(),
    };
    try { await fn({ b, ok, abre, ...u, HOJE, mais, br }); } catch (e) { falhas++; console.log(`FALHOU ${nome}: parou em ${(e.stack.match(/testes\/(?!base)[^)\n]*/) || [""])[0]} → ${e.message.split("\n").slice(0, 4).join(" | ").slice(0, 400)}`); }
    if (erros.length) { falhas++; console.log(`FALHOU ${nome}: erro na página → ${[...new Set(erros)].join(" | ").slice(0, 400)}`); }
    console.log(`${falhas ? "✗" : "✓"} ${nome}: ${n} verificações, ${falhas} ${falhas === 1 ? "falha" : "falhas"}`);
    await b.close(); process.exit(falhas ? 1 : 0);
  })();
}
module.exports = { teste, HOJE, mais, br, pw };
