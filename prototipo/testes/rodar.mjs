// Roda a bateria inteira: monta as páginas, testes de regras (node --test) e testes de tela em paralelo.
// Uso: npm test (tudo)  |  node testes/rodar.mjs quadro g2 (só alguns)  |  DETALHE=1 mostra cada verificação
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { cpus } from "node:os";
const raiz = new URL("..", import.meta.url).pathname, so = process.argv.slice(2), t0 = Date.now();
const roda = (cmd, args, ms = 150000) => new Promise((fim) => {
  let s = ""; const p = spawn(cmd, args, { cwd: raiz }), t = setTimeout(() => { s += `FALHOU ${args.at(-1)}: passou de ${ms / 1000} s\n`; p.kill(); }, ms);
  p.stdout.on("data", (d) => { s += d; }); p.stderr.on("data", (d) => { s += d; }); p.on("close", (c) => { clearTimeout(t); fim({ ok: c === 0, s }); });
});
const mont = await roda("sh", ["-c", "node build.mjs && cp escala-gm.html servidor/pagina.html"]); if (!mont.ok) { console.log(mont.s); process.exit(1); }
let ruins = 0;
if (!so.length) { const r = await roda("node", ["--test"]), n = (k) => (r.s.match(new RegExp(`^\\S+ ${k} (\\d+)`, "m")) || [])[1]; if (!r.ok) { ruins++; console.log(r.s); } console.log(`${r.ok ? "✓" : "✗"} regras: ${n("pass")} passaram, ${n("fail")} falharam`); }
// os mais demorados primeiro; no máximo 3 navegadores por vez
const ORDEM = ["servidor", "efeitos", "lancamentos", "quadro", "abas", "finalizar", "hora-extra"], peso = (f) => (ORDEM.indexOf(f) + 1) || 99;
const fila = readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".cjs") && f !== "base.cjs").map((f) => f.slice(0, -4)).filter((f) => !so.length || so.includes(f)).sort((a, b) => peso(a) - peso(b) || a.localeCompare(b));
const total = fila.length; if (!total) { console.log("Nenhum teste com esse nome."); process.exit(1); }
await Promise.all(Array.from({ length: Math.max(1, Math.min(3, cpus().length - 1)) }, async () => { for (let f; (f = fila.shift());) { let r = await roda("node", [`testes/${f}.cjs`]); if (!r.ok) ruins++; process.stdout.write(r.s); } }));
console.log(`\n${ruins ? `✗ ${ruins} com falha` : "✓ tudo certo"} · ${total} testes de tela · ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(ruins ? 1 : 0);
