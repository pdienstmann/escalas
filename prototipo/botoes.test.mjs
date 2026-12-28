// Nenhum botão sem função: toda ação que aparece na tela (data-act) precisa ter quem a trate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const s = ["app.js", "inscricao.js", "g2.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
const pega = (re) => [...s.matchAll(re)].map((m) => m[1]);
test("todo botão tem quem trate o clique", () => {
  const usados = new Set([...pega(/data-act="([a-z][\w-]*)"/g), ...pega(/\bact: "([a-z][\w-]*)"/g), ...pega(/\bbt\("([a-z]+-[\w-]*)"/g)]);
  const tratados = new Set([...pega(/case "([\w-]+)"/g), ...pega(/act === "([\w-]+)"/g), ...pega(/data-act=([\w-]+)\]/g)]);
  assert.ok(usados.size > 150, `só ${usados.size} ações encontradas`);
  assert.deepEqual([...usados].filter((a) => !tratados.has(a) && !(a.startsWith("sn-") && s.includes('startsWith("sn-")'))), []);
});
