// Servidor do piloto da escala: entrega a página e guarda os dados no D1.
// - Login por senha com cookie assinado (segredo SEGREDO). Senha principal (segredo SENHA) = escalante;
//   os outros perfis (inspetor, logística, reserva) têm senha definida pelo escalante em Ajustes.
// - Cada alteração é um comando com a revisão esperada; o banco recusa se outra pessoa salvou antes.
// - Histórico de alterações append-only (tabela eventos).
import pagina from "./pagina.html";
import paginaGm from "./g2-gm.html";
import paginaInsc from "./inscricao-gm.html";
import { ICONE_PNG } from "./icone.js";
import { inscAplicar, inscEntrar, inscSair, inscVisao } from "../inscricao.js";
import { g2Aplicar, g2DoGm, g2Itens, g2Normal, g2NomePosto, g2EhVtr, g2Postos, g2Negado, g2Ate, g2Fechado, G2_MATERIAIS } from "../g2.js";
import { calcularDia, foraDoQuadro } from "../engine.js";
const ICONE = paginaGm.match(/<link rel="icon"[^>]*><link rel="apple-touch-icon"[^>]*>/)?.[0] || "";

const COLECOES = ["gms", "ocorrencias", "controle"];
const DOCS = ["postos", "secoes", "equipes", "config", "requerimentos", "inspetores", "frota", "folgasSync", "inscricoes"];
const DIA_SEG = 60 * 60 * 24;
const enc = new TextEncoder();

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const agora = () => new Date().toISOString();

// ---------- sessão ----------
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function assinar(texto, segredo) {
  const k = await crypto.subtle.importKey("raw", enc.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(texto)));
}
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function criarSessao(nome, env, perfil = "escalante", ver = "") {
  const corpo = b64u(enc.encode(JSON.stringify({ nome, perfil, ver, exp: Date.now() + 30 * DIA_SEG * 1000 })));
  return `${corpo}.${await assinar(corpo, env.SEGREDO)}`;
}
async function lerSessao(req, env) {
  const c = (req.headers.get("cookie") || "").match(/(?:^|;\s*)sessao=([^;]+)/);
  if (!c) return null;
  const [corpo, ass] = c[1].split(".");
  if (!corpo || !ass || !iguais(ass, await assinar(corpo, env.SEGREDO))) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(corpo.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0))));
    if (!(s.exp > Date.now())) return null;
    s.perfil = PERFIS[s.perfil] ? s.perfil : "escalante"; // sessões antigas (antes dos perfis) eram do escalante
    // senha trocada = sai (antes de recusar, confere no banco: a cópia na memória pode ser a antiga)
    for (const novo of [false, true]) { if (novo) cacheAcesso.delete(s.perfil); const a = await (s.perfil === "escalante" ? senhaMestra(env) : lerAcesso(env, s.perfil)); if (s.perfil === "escalante" ? (a?.hash.slice(0, 12) || "") === (s.ver || "") : a && a.hash.slice(0, 12) === s.ver) return s; }
    return null;
  } catch { return null; }
}

// ---------- perfis de acesso ----------
// O escalante entra com a senha principal (segredo SENHA) e define, em Ajustes, uma senha para cada perfil.
// As senhas ficam só como hash (PBKDF2) na tabela "acessos", que nunca vai para a tela.
const PERFIS = {
  escalante: { nome: "Escalante", edita: "tudo" },
  inspetor: { nome: "Inspetor de serviço", edita: "" },
  sala: { nome: "Sala de operações", edita: "" },
  logistica: { nome: "Logística", edita: "frota" },
  reserva: { nome: "Reserva de armamento", edita: "" },
};
let tabelaPronta = false;
async function garantirTabela(env) {
  if (tabelaPronta) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS acessos (perfil TEXT PRIMARY KEY, hash TEXT NOT NULL, sal TEXT NOT NULL, atualizado TEXT NOT NULL, quem TEXT NOT NULL)").run();
  tabelaPronta = true;
}
const cacheAcesso = new Map(); // perfil -> { a, ate }
async function lerAcesso(env, perfil) {
  const c = cacheAcesso.get(perfil); if (c && c.ate > Date.now()) return c.a;
  await garantirTabela(env);
  const a = await env.DB.prepare("SELECT perfil, hash, sal, atualizado, quem FROM acessos WHERE perfil = ?").bind(perfil).first();
  cacheAcesso.set(perfil, { a, ate: Date.now() + 60000 });
  return a;
}
async function hashSenha(senha, sal) {
  const k = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
  return b64u(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sal), iterations: 100000 }, k, 256));
}
// Senha do escalante: a trocada pelo app fica como hash em "acessos" e vale no lugar do segredo SENHA. Se depois
// alguém mudar o SENHA na Cloudflare, a marca não bate mais e volta a valer a de lá (é a saída de emergência).
const marcaSenha = async (env) => (await assinar(`senha:${env.SENHA}`, env.SEGREDO)).slice(0, 12);
async function senhaMestra(env, fresca) { if (fresca) cacheAcesso.delete("escalante"); const a = await lerAcesso(env, "escalante"); return a && a.sal.endsWith("." + await marcaSenha(env)) ? a : null; }
async function ehEscalante(env, senha) { const a = await senhaMestra(env, true); return a ? iguais(await hashSenha(senha, a.sal), a.hash) : iguais(await assinar(senha, env.SEGREDO), await assinar(env.SENHA, env.SEGREDO)); }
async function trocarSenha(env, nova, quem) { // devolve o erro, ou "" se trocou
  if (nova.length < 6) return "A senha precisa ter pelo menos 6 caracteres."; if (nova.length > 100) return "Senha comprida demais.";
  for (const p of Object.keys(PERFIS)) if (p !== "escalante") { const a = await lerAcesso(env, p); if (a && iguais(await hashSenha(nova, a.sal), a.hash)) return `Essa senha já é a de ${PERFIS[p].nome}. Use outra.`; }
  await garantirTabela(env); const sal = `${b64u(crypto.getRandomValues(new Uint8Array(16)))}.${await marcaSenha(env)}`;
  await env.DB.prepare("INSERT INTO acessos (perfil, hash, sal, atualizado, quem) VALUES ('escalante', ?, ?, ?, ?) ON CONFLICT (perfil) DO UPDATE SET hash = excluded.hash, sal = excluded.sal, atualizado = excluded.atualizado, quem = excluded.quem").bind(await hashSenha(nova, sal), sal, agora(), quem).run();
  cacheAcesso.delete("escalante"); return "";
}
// "Esqueci a senha": um Apps Script da conta Google do dono manda o e-mail (só para ele mesmo; o endereço não fica aqui).
const lerMeta = (env, k) => env.DB.prepare("SELECT valor FROM meta WHERE chave = ?").bind(k).first("valor");
const gravarMeta = (env, k, v) => env.DB.prepare("INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").bind(k, v).run();
const chaveCorreio = (env) => assinar("correio:v1", env.SEGREDO);
const codigoCorreio = async (env) => `// Escala GM: manda para o MEU Gmail o link de trocar a senha. Não compartilhe este código.
const CHAVE = "${await chaveCorreio(env)}";
function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.chave !== CHAVE) return ContentService.createTextOutput("negado");
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), d.assunto, d.texto, { name: "Escala GM" });
  return ContentService.createTextOutput("ok");
}
`;
async function mandarEmail(env, url, assunto, texto) { // devolve o erro, ou "" se mandou
  try {
    const r = await fetch(env.CORREIO_TESTE || url, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ chave: await chaveCorreio(env), assunto, texto }), signal: AbortSignal.timeout(20000) }), t = (await r.text()).trim();
    if (t === "ok") return ""; if (t === "negado") return "O código colado no Google não é o deste app. Copie e cole de novo, e implante uma nova versão.";
    return "O Google não deixou o app usar o script. Confira se em “Quem pode acessar” está “Qualquer pessoa”.";
  } catch { return "O Google não respondeu. Tente de novo em um minuto."; }
}
const versaoSenha = async (env) => { const a = await senhaMestra(env, true); return a ? a.hash : await marcaSenha(env); };
const assinarTroca = async (env, exp) => assinar(`trocar-senha|${exp}|${await versaoSenha(env)}`, env.SEGREDO); // depois de trocar, o link não vale mais
async function pedirTroca(env, url) {
  const correio = await lerMeta(env, "correio"); if (!correio) return telaLogin("A recuperação pelo Gmail ainda não foi ligada.");
  const t = Date.now(), [ult, dia, n] = String((await lerMeta(env, "correio_uso")) || "0|0|0").split("|").map(Number), hj = Math.floor(t / 864e5), q = dia === hj ? n : 0;
  if (t - ult < 120000) return telaLogin("", "", "Já mandei um e-mail há pouco. Olhe a caixa de entrada e o spam."); if (q >= 8) return telaLogin("Muitos pedidos hoje. Tente amanhã.");
  await gravarMeta(env, "correio_uso", `${t}|${hj}|${q + 1}`); const exp = t + 1200000;
  const erro = await mandarEmail(env, correio, "Trocar a senha do Escala GM", `Alguém pediu para trocar a senha da escalante no Escala GM.\n\nPara criar uma nova, abra este link (vale por 20 minutos e uma vez só):\n${url.origin}/senha?t=${exp}.${await assinarTroca(env, exp)}\n\nSe não foi você, ignore: a senha continua a mesma.`);
  return erro ? telaLogin(erro) : telaLogin("", "", "Pronto. Mandei o link para o Gmail cadastrado. Vale por 20 minutos.");
}
async function rotaSenha(req, env, url) {
  const f = req.method === "POST" ? await req.formData() : null; if (url.pathname === "/senha/pedir") return f ? pedirTroca(env, url) : telaLogin();
  const t = String((f ? f.get("t") : url.searchParams.get("t")) || ""), [exp, ass] = t.split("."); if (!ass || !(Number(exp) > Date.now()) || !iguais(ass, await assinarTroca(env, exp))) return telaLogin("Este link venceu ou já foi usado. Peça outro em “Esqueci a senha”.");
  if (!f) return telaNovaSenha(t); const nova = String(f.get("nova") || ""); if (nova !== String(f.get("nova2") || "")) return telaNovaSenha(t, "As duas senhas não são iguais.");
  const erro = await trocarSenha(env, nova, "e-mail"); return erro ? telaNovaSenha(t, erro) : telaLogin("", "", "Senha trocada. Entre com a nova.");
}
async function apiSenha(req, env, sessao) { // só o escalante, já dentro do app
  if (req.method === "GET") return json({ correio: !!(await lerMeta(env, "correio")), codigo: await codigoCorreio(env) });
  const c = await req.json();
  if (c.correio !== undefined) {
    const u = String(c.correio).trim(); if (!u) { await env.DB.prepare("DELETE FROM meta WHERE chave = 'correio'").run(); return json({ ok: true }); }
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(u)) return json({ erro: "O endereço começa com https://script.google.com e termina com /exec." }, 400);
    const erro = await mandarEmail(env, u, "Escala GM: recuperação ligada", "Deu certo! Se esquecer a senha, toque em “Esqueci a senha” na tela de entrada e o link chega neste e-mail."); if (erro) return json({ erro }, 400);
    await gravarMeta(env, "correio", u); return json({ ok: true });
  }
  if (!(await ehEscalante(env, String(c.atual || "")))) return json({ erro: "A senha atual não está certa." }, 400);
  const erro = await trocarSenha(env, String(c.nova || ""), sessao.nome); if (erro) return json({ erro }, 400);
  const r = json({ ok: true }); r.headers.set("set-cookie", cookieSessao(await criarSessao(sessao.nome, env, "escalante", (await senhaMestra(env, true)).hash.slice(0, 12)))); return r;
}
const cookieSessao = (v) => `sessao=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * DIA_SEG}`;
async function perfilDaSenha(env, senha) {
  if (await ehEscalante(env, senha)) return { perfil: "escalante", ver: (await senhaMestra(env))?.hash.slice(0, 12) || "" };
  for (const p of Object.keys(PERFIS)) {
    if (p === "escalante") continue;
    const a = await lerAcesso(env, p);
    if (a && iguais(await hashSenha(senha, a.sal), a.hash)) return { perfil: p, ver: a.hash.slice(0, 12) };
  }
  return null;
}
async function listarAcessos(env) {
  await garantirTabela(env);
  const r = await env.DB.prepare("SELECT perfil, atualizado, quem FROM acessos").all();
  const m = new Map(r.results.map((x) => [x.perfil, x]));
  return json({ perfis: Object.entries(PERFIS).filter(([k]) => k !== "escalante").map(([k, v]) => ({ perfil: k, nome: v.nome, definido: m.has(k), atualizado: m.get(k)?.atualizado || "", quem: m.get(k)?.quem || "" })) });
}
async function definirAcesso(env, sessao, corpo) {
  const perfil = String(corpo?.perfil || ""), senha = String(corpo?.senha ?? "");
  if (!PERFIS[perfil] || perfil === "escalante") return json({ erro: "Perfil inválido." }, 400);
  await garantirTabela(env);
  cacheAcesso.delete(perfil);
  if (!senha) { await env.DB.prepare("DELETE FROM acessos WHERE perfil = ?").bind(perfil).run(); return json({ ok: true }); }
  if (senha.length < 6) return json({ erro: "A senha precisa ter pelo menos 6 caracteres." }, 400);
  if (await ehEscalante(env, senha)) return json({ erro: "Use uma senha diferente da senha do escalante." }, 400);
  for (const p of Object.keys(PERFIS)) if (p !== perfil && p !== "escalante") { const a = await lerAcesso(env, p); if (a && iguais(await hashSenha(senha, a.sal), a.hash)) return json({ erro: `Essa senha já é a de ${PERFIS[p].nome}. Use outra.` }, 400); }
  const sal = b64u(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare("INSERT INTO acessos (perfil, hash, sal, atualizado, quem) VALUES (?, ?, ?, ?, ?) ON CONFLICT (perfil) DO UPDATE SET hash = excluded.hash, sal = excluded.sal, atualizado = excluded.atualizado, quem = excluded.quem")
    .bind(perfil, await hashSenha(senha, sal), sal, agora(), sessao.nome).run();
  return json({ ok: true });
}
// Quem só visualiza não recebe o que não precisa: controle de HE, requerimentos, ligação com o sistema de folgas
// e o texto livre de atestados e licenças.
function estadoParaPerfil(r, perfil) {
  if (perfil === "escalante") return r;
  const e = { ...r.estado, controle: r.estado.controle.filter((c) => c.tipo === "FECHADO").map((c) => ({ id: c.id, tipo: c.tipo, dia: c.dia, ...(c.cel ? { cel: c.cel } : {}) })), requerimentos: {}, folgasSync: {}, inscricoes: [] }; // só quais dias foram finalizados
  e.ocorrencias = e.ocorrencias.map((o) => ["ATESTADO", "LICENCA"].includes(o.tipo) ? { id: o.id, tipo: o.tipo, gm: o.gm, de: o.de, ate: o.ate } : ["DISPENSA", "PARTE"].includes(o.tipo) ? (({ obs, req, evento, ...x }) => x)(o) : o); // o motivo da dispensa (teste, consulta…) fica só com a escalante
  return { ...r, estado: e };
}

// ---------- páginas ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const telaLogin = (erro = "", nome = "", ok = "") => paginaEntrada(`<form method="post" action="/login"><h1>Escala GM</h1><p>Entre com seu nome e a senha do seu setor (escalante, inspetor, sala de operações, logística ou reserva de armamento).</p>
${erro ? `<p class="erro">${esc(erro)}</p>` : ""}${ok ? `<p class="ok">${esc(ok)}</p>` : ""}
<label>Seu nome <input name="nome" autocomplete="name" required value="${esc(nome)}" autofocus></label>
<label>Senha <input name="senha" type="password" autocomplete="current-password" required></label>
<button type="submit">Entrar</button>
<button class="esq" type="submit" formaction="/senha/pedir" formnovalidate>Sou escalante e esqueci a senha</button></form>`, erro ? 401 : 200);
const telaNovaSenha = (t, erro = "") => paginaEntrada(`<form method="post" action="/senha"><h1>Nova senha</h1><p>É a senha da escalante. Quem já estava dentro com a antiga vai precisar entrar de novo.</p>
${erro ? `<p class="erro">${esc(erro)}</p>` : ""}<input type="hidden" name="t" value="${esc(t)}">
<label>Nova senha <input name="nova" type="password" minlength="6" autocomplete="new-password" required autofocus></label>
<label>Repita <input name="nova2" type="password" minlength="6" autocomplete="new-password" required></label>
<button type="submit">Trocar a senha</button></form>`, erro ? 400 : 200);
function paginaEntrada(corpo, status) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${ICONE}<title>Entrar · Escala GM</title><style>
:root{--bg:#eef1f5;--s:#fff;--i:#17212d;--m:#5a6778;--l:#b9c3cf;--a:#1d4f91;--r:#b8232a;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0e131a;--s:#161d27;--i:#e5eaf1;--m:#95a2b4;--l:#3a4657;--a:#82b2f2;--r:#ff8086;color-scheme:dark}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--i);font:17px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
form{background:var(--s);border:1px solid var(--l);border-radius:12px;padding:28px;width:min(380px,100%);display:grid;gap:14px}
h1{margin:0;font-size:1.4rem}p{margin:0;color:var(--m)}label{display:grid;gap:4px;font-weight:600}
input{font:inherit;padding:10px 12px;border:1px solid var(--l);border-radius:8px;background:var(--s);color:var(--i)}
button{font:inherit;font-weight:700;padding:12px;border:0;border-radius:8px;background:var(--a);color:var(--s);cursor:pointer}
.erro{color:var(--r);font-weight:600}.ok{color:var(--i);font-weight:600;border-left:4px solid #2e9d4a;padding-left:10px}.esq{background:none;color:var(--a);font-weight:400;text-decoration:underline;padding:6px}</style></head><body>
${corpo}</body></html>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY" } });
}

// ---------- dados ----------
async function lerRevisao(env) {
  const v = await env.DB.prepare("SELECT valor FROM meta WHERE chave = 'revisao'").first("valor");
  return { bruto: v, numero: Number(String(v).split(":")[0]) };
}
async function lerEstado(env) {
  // tudo na mesma transação: os dados lidos são exatamente os desta revisão, mesmo com gente salvando
  const [regs, docs, rv] = await env.DB.batch([
    env.DB.prepare("SELECT colecao, valor FROM registros ORDER BY rowid"),
    env.DB.prepare("SELECT chave, valor FROM docs"),
    env.DB.prepare("SELECT valor FROM meta WHERE chave = 'revisao'"),
  ]), rev = { numero: Number(String(rv.results[0].valor).split(":")[0]) };
  const estado = { gms: [], ocorrencias: [], controle: [], postos: [], secoes: [], equipes: [], config: {}, requerimentos: {}, inspetores: {}, frota: [], folgasSync: {}, inscricoes: [] };
  for (const r of regs.results) estado[r.colecao].push(JSON.parse(r.valor));
  for (const d of docs.results) estado[d.chave] = JSON.parse(d.valor);
  return { revisao: rev.numero, estado, vazio: !estado.gms.length };
}

// ---------- G2 (retirada de materiais) ----------
// Fica numa tabela própria, com contador próprio: pedir ou distribuir G2 nunca mexe na revisão da escala.
let g2Pronta = false;
async function garantirG2(env) {
  if (g2Pronta) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS g2 (k TEXT PRIMARY KEY, dia TEXT NOT NULL, valor TEXT NOT NULL, pend INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS g2_dia ON g2 (dia)"), env.DB.prepare("CREATE INDEX IF NOT EXISTS g2_pend ON g2 (pend) WHERE pend = 1"),
    env.DB.prepare("INSERT OR IGNORE INTO meta (chave, valor) VALUES ('g2', '0:inicio')"),
  ]);
  g2Pronta = true;
}
const g2Versao = async (env) => (await env.DB.prepare("SELECT valor FROM meta WHERE chave = 'g2'").first("valor")) || "0:inicio";
const g2Chave = async (env) => (await env.DB.prepare("SELECT valor FROM meta WHERE chave = 'g2chave'").first("valor")) || "";
async function g2Ler(env, dia) { // o dia pedido e a configuração
  const r = await env.DB.prepare("SELECT k, valor FROM g2 WHERE dia = ? OR k = 'cfg'").bind(dia).all();
  return g2Normal(Object.fromEntries(r.results.map((x) => [x.k, JSON.parse(x.valor)])));
}
async function g2Gravar(env, dia, ops, quem, setor) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 120) throw new Error("Pedido inválido.");
  for (let t = 0; t < 6; t++) { // duas pessoas ao mesmo tempo: relê e aplica de novo em cima do que a outra fez
    const v = await g2Versao(env), linhas = await g2Ler(env, dia), mudou = new Set();
    for (const op of ops) for (const k of g2Aplicar(linhas, op, { quem, setor, quando: agora() })) mudou.add(k);
    const novo = `${(parseInt(v, 10) || 0) + 1}:${crypto.randomUUID()}`, G = "(SELECT valor FROM meta WHERE chave = 'g2') = ?";
    const st = [env.DB.prepare("UPDATE meta SET valor = ? WHERE chave = 'g2' AND valor = ?").bind(novo, v)];
    for (const k of mudou) { const x = linhas[k]; st.push(env.DB.prepare(`INSERT INTO g2 (k, dia, valor, pend) SELECT ?, ?, ?, ? WHERE ${G} ON CONFLICT (k) DO UPDATE SET valor = excluded.valor, pend = excluded.pend`).bind(k, x.dia || "", JSON.stringify(x), 0, novo)); }
    await env.DB.batch(st);
    if (await env.DB.prepare("SELECT valor FROM meta WHERE chave = 'g2'").first("valor") === novo || (await env.DB.prepare("SELECT valor FROM g2 WHERE k = ?").bind([...mudou][0]).first("valor")) === JSON.stringify(linhas[[...mudou][0]])) return { v: novo, linhas };
  }
  throw new Error("Muita gente salvando ao mesmo tempo. Tente de novo.");
}
// Página do GM: sem senha, só pelo link com a chave (que a sala pode trocar). Mostra nomes e o posto de quem se escolheu, nada mais da escala.
const agoraBrasil = () => { const d = new Date(Date.now() - 3 * 3600e3); return { hoje: d.toISOString().slice(0, 10), ontem: new Date(d - 864e5).toISOString().slice(0, 10), minuto: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
let estadoGuardado = null;
async function estadoDaRevisao(env) { // evita reler o banco inteiro a cada GM
  const r = await lerRevisao(env); if (estadoGuardado?.revisao !== r.numero) { const e = await lerEstado(env); estadoGuardado = { revisao: e.revisao, estado: { ...e.estado, _versao: `r${e.revisao}` } }; }
  return estadoGuardado.estado;
}
async function rotaGm(req, env, url) {
  await garantirG2(env);
  const chave = await g2Chave(env), k = url.searchParams.get("k") || "";
  if (!chave || !iguais(k, chave)) return url.pathname === "/g2" ? new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><p style='font:18px system-ui;padding:24px'>Este link não vale mais. Peça o novo para a sala de operações.</p>", { status: 404, headers: { "content-type": "text/html; charset=utf-8" } }) : json({ erro: "Este link não vale mais. Peça o novo para a sala de operações." }, 404);
  if (url.pathname === "/g2") return new Response(paginaGm, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } });
  const data = await estadoDaRevisao(env), { hoje, ontem, minuto } = agoraBrasil();
  if (url.pathname === "/g2/nomes") return json({ gms: data.gms.map((g) => ({ id: g.id, nome: g.nome })).sort((a, b) => a.nome.localeCompare(b.nome)), materiais: G2_MATERIAIS });
  const corpo = req.method === "POST" ? await req.json() : null, gm = String((corpo ? corpo.gm : url.searchParams.get("gm")) || ""), g = data.gms.find((x) => x.id === gm);
  if (!g) return json({ erro: "GM não encontrado." }, 400);
  const lugar = g2DoGm(data, gm, hoje, ontem, minuto), dia = lugar?.dia || (minuto < 420 ? ontem : hoje), agora = dia === ontem ? minuto + 1440 : minuto, cd = calcularDia(data, dia), nomeP = (id) => g2NomePosto(data.postos.find((p) => p.id === id), cd);
  const situacao = (linhas) => { const i = g2Itens(linhas, dia).find((x) => x.por.some((y) => y.gm === gm)), env0 = i && linhas[`v|${dia}|${i.vtr}`]?.envio;
    return { gm: { id: g.id, nome: g.nome }, dia, lugar: lugar && { posto: lugar.posto, nome: nomeP(lugar.posto), ini: lugar.ini, fim: lugar.fim, vtr: g2EhVtr(data.postos.find((p) => p.id === lugar.posto)) }, mat: linhas.cfg?.mat || {},
      postos: g2Postos(data, dia).map((p) => ({ id: p.id, nome: nomeP(p.id), hoje: cd.designacoes.some((d) => d.posto === p.id) })), // primeiro onde tem gente hoje
      ate: lugar && g2Ate(linhas, dia, lugar.fim), fechado: i ? g2Fechado(linhas, dia, i.fim, agora) : lugar ? g2Fechado(linhas, dia, lugar.fim, agora) : "",
      negado: i ? null : ((n) => n && { posto: nomeP(n.posto), fim: n.fim })(g2Negado(linhas, dia, gm)),
      pedido: i ? { id: i.id, posto: i.posto, nome: nomeP(i.posto), fim: i.fim, mat: i.mat, obs: i.obs, etapa: env0?.itens.some((x) => x.id === i.id) ? 2 : 1, viatura: env0?.itens.some((x) => x.id === i.id) ? env0.nome : "" } : null }; };
  if (!corpo) return json(situacao(await g2Ler(env, dia)));
  if (corpo.a === "tirar") return json(situacao((await g2Gravar(env, dia, [{ a: "tirar", id: String(corpo.id || ""), gm }], g.nome, "gm")).linhas));
  const p = data.postos.find((x) => x.id === corpo.posto); if (!p || (p.id !== lugar?.posto && !g2Postos(data, dia).includes(p)) || g2EhVtr(p)) return json({ erro: "Escolha o posto." }, 400);
  if (!Array.isArray(corpo.mat) || !corpo.mat.some((m) => G2_MATERIAIS.includes(m))) return json({ erro: "Marque pelo menos um material." }, 400);
  return json(situacao((await g2Gravar(env, dia, [{ a: "marcar", dia, posto: p.id, fim: corpo.fim, agora, gm, mat: corpo.mat, obs: corpo.obs }], g.nome, "gm")).linhas));
}

// ---------- INSCRIÇÕES ----------
// Página dos GMs: sem senha, só pelo link com a chave de cada página (a escalante pode trocar). O GM escolhe o nome e se inscreve.
// Cada aparelho tem um número sorteado; a escala guarda só o HMAC dele, para que só o mesmo aparelho possa tirar o nome.
const inscPagina = (data, k) => (data.inscricoes || []).find((p) => p.chave && !p.apagada && iguais(p.chave, k));
async function rotaInsc(req, env, url) {
  const k = url.searchParams.get("k") || "", rota = url.pathname.slice("/inscricao".length).replace(/^\//, "");
  let data = await estadoDaRevisao(env), p = k && inscPagina(data, k); const fora = "Este link não vale mais. Peça o novo para a escalante.";
  if (!p) return rota ? json({ erro: fora }, 404) : new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><p style='font:18px system-ui;padding:24px'>${fora}</p>`, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  if (!rota) return new Response(paginaInsc, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } });
  const { hoje } = agoraBrasil(), acha = (id) => data.gms.find((g) => g.id === id && !foraDoQuadro(g, hoje)), ap = req.headers.get("x-aparelho") || "";
  if (rota === "nomes") return json({ pagina: { nome: p.nome }, gms: data.gms.filter((g) => !foraDoQuadro(g, hoje)).map((g) => ({ id: g.id, nome: g.nome })).sort((a, b) => a.nome.localeCompare(b.nome)) });
  const corpo = req.method === "POST" ? await req.json() : null, g = acha(String((corpo ? corpo.gm : url.searchParams.get("gm")) || "")); if (!g && (corpo || url.searchParams.get("gm"))) return json({ erro: "GM não encontrado." }, 400); // sem nome, dá para olhar o painel
  const disp = /^[\w-]{16,64}$/.test(ap) ? (await assinar(`insc:${ap}`, env.SEGREDO)).slice(0, 16) : "";
  const v = () => `${estadoGuardado.revisao}.${Math.floor(Date.now() / 600e3)}`, ver = (x) => ({ v: v(), ...inscVisao(data, p, x, Date.now(), disp) });
  if (rota === "ver") return json(v() === url.searchParams.get("v") ? { igual: true } : ver(g));
  if (rota !== "mudar" || !corpo) return json({ erro: "Não encontrado." }, 404);
  if (!disp) return json({ erro: "Abre a página de novo pelo link, por favor." }, 400);
  for (let t = 0; t < 10; t++) { // alguém salvou no meio: relê a escala e confere tudo de novo (a última vaga é de quem gravou primeiro)
    if (t) { await new Promise((ok) => setTimeout(ok, Math.random() * 120 * t)); data = await estadoDaRevisao(env); p = inscPagina(data, k); if (!p) return json({ erro: fora }, 404); }
    const rev = Number(data._versao.slice(1)), eu = acha(g.id); if (!eu) return json({ erro: "Fala com a escalante." }, 400);
    const x = corpo.a === "sair" ? inscSair(data, p, String(corpo.vaga || ""), eu, Date.now(), disp) : inscEntrar(data, p, String(corpo.vaga || ""), Number(corpo.h) || 0, eu, Date.now(), "i" + crypto.randomUUID().slice(0, 13), { disp });
    const r = await aplicarComando(env, { nome: `${g.nome} (inscrição)`, perfil: "escalante" }, { revisao: rev, cmd: "i" + crypto.randomUUID(), resumo: x.resumo, ops: x.ops, celulas: x.celulas });
    if (r.status === 409) continue; if (r.status !== 200) return r;
    data = { ...inscAplicar(data, x.ops), _versao: `r${rev + 1}` }; estadoGuardado = { revisao: rev + 1, estado: data }; return json(ver(eu));
  }
  return json({ erro: "Muita gente se inscrevendo ao mesmo tempo. Tenta de novo." }, 503);
}

// Sistema de Folgas (outro app da mesma conta): só leitura, e só quando o escalante pede.
// Lê a competência e os nomes no D1 dele e as folgas no Durable Object da competência (GET /dashboard, que não grava nada).
async function lerSistemaFolgas(env, mes) {
  if (!env.FOLGAS_DB || !env.FOLGAS_COORD) return json({ erro: "Ligação com o Sistema de Folgas não configurada." }, 501);
  if (!/^\d{4}-\d{2}$/.test(mes)) return json({ erro: "Mês inválido." }, 400);
  const comp = await env.FOLGAS_DB.prepare("SELECT id, month, label, status, selection_starts_at, selection_ends_at FROM competencies WHERE month = ?").bind(mes).first();
  if (!comp) return json({ erro: `O Sistema de Folgas não tem a competência ${mes}.` }, 404);
  const [nomes, arquivados] = await Promise.all([
    env.FOLGAS_DB.prepare("SELECT id, name FROM users WHERE role = 'GM'").all(),
    env.FOLGAS_DB.prepare("SELECT id, name FROM archived_gms").all().catch(() => ({ results: [] })),
  ]);
  const nome = new Map([...arquivados.results, ...nomes.results].map((u) => [u.id, u.name]));
  const stub = env.FOLGAS_COORD.get(env.FOLGAS_COORD.idFromName(`competency:${comp.id}`));
  const r = await stub.fetch("https://coordinator/dashboard");
  if (!r.ok) return json({ erro: "O Sistema de Folgas não respondeu. Tente de novo." }, 502);
  const d = await r.json();
  const porGm = (lista, id) => (lista || []).filter((x) => x.gm_id === id).map((x) => x.date).sort();
  const linhas = (d.requests || []).map((q) => ({ fgId: q.gm_id, versao: q.version || 1, nome: nome.get(q.gm_id) || "", folgas: porGm(d.leaveDays, q.gm_id), ferias: !!q.vacation_declared, he: porGm(d.overtime, q.gm_id), protocolo: q.receipt_id || "" })).filter((x) => x.nome);
  // quem só marcou disponibilidade de HE, sem pedido de folga
  for (const id of new Set((d.overtime || []).map((x) => x.gm_id))) if (!(d.requests || []).some((q) => q.gm_id === id) && nome.get(id)) linhas.push({ fgId: id, versao: 0, nome: nome.get(id), folgas: [], ferias: false, he: porGm(d.overtime, id), protocolo: "" });
  // situação efetiva: o status pode estar "SCHEDULED" com a janela de escolha já aberta ou já encerrada
  const agora = new Date().toISOString(), ini = comp.selection_starts_at || "", fim = comp.selection_ends_at || "";
  const efetiva = comp.status === "OPEN" || (comp.status === "SCHEDULED" && ini && ini <= agora && (!fim || agora < fim)) ? "OPEN"
    : comp.status === "SCHEDULED" && fim && agora >= fim ? "CLOSED" : comp.status;
  return json({ competencia: { mes: comp.month, rotulo: comp.label, situacao: efetiva, abre: ini, fecha: fim }, linhas });
}

const GUARDA = "(SELECT valor FROM meta WHERE chave = 'revisao') = ?";
async function aplicarComando(env, sessao, corpo) {
  const { revisao, cmd, resumo, ops } = corpo || {};
  const celulas = Array.isArray(corpo?.celulas) ? corpo.celulas.slice(0, 200) : [];
  if (!Number.isInteger(revisao) || typeof cmd !== "string" || !/^[\w-]{6,64}$/.test(cmd) || !Array.isArray(ops) || ops.length > 2000) return json({ erro: "Comando inválido." }, 400);
  const pode = PERFIS[sessao.perfil]?.edita;
  if (pode !== "tudo" && !(pode === "frota" && ops.every((op) => op.t === "doc" && op.k === "frota"))) return json({ erro: "Seu acesso é só para visualizar." }, 403);
  const atual = await lerRevisao(env);
  if (atual.bruto.endsWith(":" + cmd)) return json({ revisao: atual.numero, repetido: true }); // mesmo comando reenviado
  if (atual.numero !== revisao) return json({ erro: "conflito", revisao: atual.numero }, 409);
  const novo = `${atual.numero + 1}:${cmd}`, quando = agora();
  const db = env.DB, st = [db.prepare("UPDATE meta SET valor = ? WHERE chave = 'revisao' AND valor = ?").bind(novo, atual.bruto)];
  for (const op of ops) {
    if (op.t === "put" && COLECOES.includes(op.c) && typeof op.id === "string" && op.v && typeof op.v === "object")
      st.push(db.prepare(`INSERT INTO registros (colecao, id, valor, atualizado) SELECT ?, ?, ?, ? WHERE ${GUARDA}
        ON CONFLICT (colecao, id) DO UPDATE SET valor = excluded.valor, atualizado = excluded.atualizado`).bind(op.c, op.id, JSON.stringify(op.v), quando, novo));
    else if (op.t === "del" && COLECOES.includes(op.c) && typeof op.id === "string")
      st.push(db.prepare(`DELETE FROM registros WHERE colecao = ? AND id = ? AND ${GUARDA}`).bind(op.c, op.id, novo));
    else if (op.t === "doc" && DOCS.includes(op.k))
      st.push(db.prepare(`INSERT INTO docs (chave, valor) SELECT ?, ? WHERE ${GUARDA} ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor`).bind(op.k, JSON.stringify(op.v ?? null), novo));
    else return json({ erro: "Operação inválida." }, 400);
  }
  st.push(db.prepare(`INSERT INTO eventos (quando, quem, resumo, revisao, alteracoes) SELECT ?, ?, ?, ?, ? WHERE ${GUARDA}`)
    .bind(quando, sessao.nome, String(resumo || "Alteração").slice(0, 300), atual.numero + 1, ops.length, novo));
  // histórico por célula do quadro (quem mudou o quê, em cada posto/turno do dia)
  const txt = (v, n) => String(v ?? "").slice(0, n);
  for (const c of celulas) {
    if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(c.dia) || !/^t[1-4]$/.test(c.turno) || typeof c.posto !== "string") continue;
    st.push(db.prepare(`INSERT INTO celulas_hist (revisao, quando, quem, dia, posto, turno, resumo, antes, depois) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${GUARDA}`)
      .bind(atual.numero + 1, quando, sessao.nome, c.dia, txt(c.posto, 64), c.turno, txt(c.resumo || resumo, 300), txt(c.antes, 400), txt(c.depois, 400), novo));
  }
  await db.batch(st);
  const depois = await lerRevisao(env);
  if (depois.bruto !== novo) return json({ erro: "conflito", revisao: depois.numero }, 409);
  return json({ revisao: depois.numero });
}

async function importar(env, sessao, estado) {
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM registros").first("n");
  if (n > 0) return json({ erro: "O banco já tem dados." }, 409);
  if (!estado || !Array.isArray(estado.gms) || !Array.isArray(estado.ocorrencias)) return json({ erro: "Dados inválidos." }, 400);
  const db = env.DB, st = [], quando = agora();
  for (const c of COLECOES) {
    const linhas = (estado[c] || []).map((v) => [c, String(v.id), JSON.stringify(v), quando]);
    for (let i = 0; i < linhas.length; i += 24) {
      const lote = linhas.slice(i, i + 24);
      st.push(db.prepare(`INSERT INTO registros (colecao, id, valor, atualizado) VALUES ${lote.map(() => "(?, ?, ?, ?)").join(", ")}`).bind(...lote.flat()));
    }
  }
  for (const k of DOCS) st.push(db.prepare("INSERT INTO docs (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").bind(k, JSON.stringify(estado[k] ?? (k === "requerimentos" || k === "config" || k === "inspetores" || k === "folgasSync" ? {} : []))));
  st.push(db.prepare("UPDATE meta SET valor = '1:importacao' WHERE chave = 'revisao'"));
  st.push(db.prepare("INSERT INTO eventos (quando, quem, resumo, revisao, alteracoes) VALUES (?, ?, ?, 1, ?)").bind(quando, sessao.nome, `Carga inicial: ${estado.gms.length} GMs e ${estado.ocorrencias.length} lançamentos`, estado.gms.length + estado.ocorrencias.length));
  await db.batch(st);
  return json({ revisao: 1 });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.SENHA || !env.SEGREDO) return new Response("Servidor sem senha configurada.", { status: 500 });
    if (url.pathname === "/icone.png" || url.pathname === "/favicon.ico") return new Response(Uint8Array.from(atob(ICONE_PNG), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/png", "cache-control": "public, max-age=604800" } });
    if (url.pathname === "/login") {
      if (req.method === "POST") {
        const f = await req.formData();
        const nome = String(f.get("nome") || "").trim().slice(0, 60), senha = String(f.get("senha") || "");
        const acesso = nome && senha ? await perfilDaSenha(env, senha) : null;
        if (!acesso) return telaLogin("Senha incorreta. Tente de novo.", nome);
        return new Response(null, { status: 303, headers: { location: "/", "set-cookie": cookieSessao(await criarSessao(nome, env, acesso.perfil, acesso.ver)) } });
      }
      return telaLogin();
    }
    if (url.pathname === "/senha" || url.pathname === "/senha/pedir") return await rotaSenha(req, env, url);
    if (url.pathname === "/sair") return new Response(null, { status: 303, headers: { location: "/login", "set-cookie": "sessao=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" } });
    if (url.pathname === "/g2" || url.pathname.startsWith("/g2/")) { try { return await rotaGm(req, env, url); } catch (e) { return json({ erro: String(e?.message || "Tente de novo.").slice(0, 160) }, 400); } }
    if (url.pathname === "/inscricao" || url.pathname.startsWith("/inscricao/")) { try { return await rotaInsc(req, env, url); } catch (e) { const m = String(e?.message || ""), nosso = e?.constructor === Error && m && !/D1_|SQL/.test(m); if (!nosso) console.error(e); return json({ erro: nosso ? m.slice(0, 200) : "Não deu certo. Tenta de novo." }, nosso ? 400 : 500); } }
    const sessao = await lerSessao(req, env);
    if (!sessao) return url.pathname.startsWith("/api/") ? json({ erro: "Entre novamente." }, 401) : Response.redirect(new URL("/login", url), 303);

    try {
      if (url.pathname === "/" && req.method === "GET") {
        const html = pagina.replace("</head>", `<script>window.ESCALA_SERVIDOR = ${JSON.stringify({ nome: sessao.nome, perfil: sessao.perfil })};</script></head>`);
        return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin" } });
      }
      if (url.pathname === "/api/estado" && req.method === "GET") return json(estadoParaPerfil(await lerEstado(env), sessao.perfil));
      if (url.pathname === "/api/revisao" && req.method === "GET") return json({ revisao: (await lerRevisao(env)).numero });
      if (url.pathname === "/api/g2") {
        if (["logistica", "reserva"].includes(sessao.perfil) && req.method !== "GET") return json({ erro: "Seu acesso não permite isso." }, 403); // logística e reserva só veem as viaturas designadas
        await garantirG2(env); const link = async () => (["escalante", "sala"].includes(sessao.perfil) ? { chave: await g2Chave(env) } : {});
        if (req.method === "GET") { const dia = url.searchParams.get("dia") || ""; if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return json({ erro: "Dia inválido." }, 400); const v = await g2Versao(env); return json(v === url.searchParams.get("v") ? { v, igual: true } : { v, linhas: await g2Ler(env, dia), ...await link() }); }
        const c = await req.json();
        if (c.chave) { if (!["escalante", "sala"].includes(sessao.perfil)) return json({ erro: "Seu acesso não permite isso." }, 403); const n = b64u(crypto.getRandomValues(new Uint8Array(9))); await env.DB.prepare("INSERT INTO meta (chave, valor) VALUES ('g2chave', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").bind(n).run(); return json({ chave: n }); }
        try { return json(await g2Gravar(env, String(c.dia || ""), c.ops, sessao.nome, sessao.perfil)); } catch (e) { return json({ erro: String(e?.message || e).slice(0, 160) }, 400); }
      }
      if (url.pathname === "/api/comandos" && req.method === "POST") return await aplicarComando(env, sessao, await req.json());
      if (sessao.perfil !== "escalante") return json({ erro: "Seu acesso não permite isso." }, 403);
      if (url.pathname === "/api/senha") return await apiSenha(req, env, sessao);
      if (url.pathname === "/api/acessos" && req.method === "GET") return await listarAcessos(env);
      if (url.pathname === "/api/acessos" && req.method === "POST") return await definirAcesso(env, sessao, await req.json());
      if (url.pathname === "/api/importar" && req.method === "POST") return await importar(env, sessao, (await req.json()).estado);
      if (url.pathname === "/api/folgas" && req.method === "GET") return await lerSistemaFolgas(env, url.searchParams.get("mes") || "");
      if (url.pathname === "/api/historico-celula" && req.method === "GET") {
        const q = url.searchParams, dia = q.get("dia") || "", posto = q.get("posto") || "", turno = q.get("turno") || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^t[1-4]$/.test(turno)) return json({ erro: "Célula inválida." }, 400);
        const r = await env.DB.prepare("SELECT quando, quem, resumo, antes, depois FROM celulas_hist WHERE dia = ? AND posto = ? AND turno = ? ORDER BY id DESC LIMIT 40").bind(dia, posto, turno).all();
        return json({ itens: r.results });
      }
      if (url.pathname === "/api/eventos" && req.method === "GET") {
        const r = await env.DB.prepare("SELECT quando, quem, resumo, revisao, alteracoes FROM eventos ORDER BY id DESC LIMIT 60").all();
        return json({ eventos: r.results });
      }
      return json({ erro: "Não encontrado." }, 404);
    } catch (e) {
      console.error(JSON.stringify({ rota: url.pathname, erro: String(e?.message || e) }));
      return json({ erro: "Erro no servidor. Tente de novo." }, 500);
    }
  },
};
