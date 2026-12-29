// Gera versões de arquivo único: escala-gm.html (abre direto no navegador) e dist/artifact.html.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const dir = new URL(".", import.meta.url);
const ler = (f) => readFileSync(new URL(f, dir), "utf8");
const limpar = (src) => src.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "").replace(/^export\s+/gm, "");
const js = ["engine.js", "inscricao.js", "seed.js", "comando.js", "g2.js", "app.js"].map((f) => `// ---- ${f} ----\n${limpar(ler(f))}`).join("\n");
const insc = JSON.stringify(ler("servidor/inscricao-gm.html")).replace(/<(?=[/!])/g, "\\u003c").replace(/<script/g, "\\u003cscript"); // a página do GM vai junto para o exemplo
const html = ler("index.html").replace('<script type="module" src="app.js"></script>', () => `<script>\n(() => {\nconst __INSC_PAGINA__ = ${insc};\n${js}\n})();\n</script>`);
const icone = ler("servidor/g2-gm.html").match(/<link rel="icon"[^>]*><link rel="apple-touch-icon"[^>]*>/)[0]; // o mesmo em todas as páginas
mkdirSync(new URL("dist/", dir), { recursive: true });
writeFileSync(new URL("dist/artifact.html", dir), html);
writeFileSync(new URL("escala-gm.html", dir), `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content, viewport-fit=cover">\n${icone}\n</head>\n<body>\n${html}\n</body>\n</html>\n`);
console.log("ok", html.length, "bytes");
