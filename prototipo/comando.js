// Lançamento rápido por texto: "folga kraemer 28/11", "ferias lang 1/12 a 30/12",
// "he couto hoje 19-01 vtr 1317 req 1504", "troca castro por lang 29/11", "fa vtr 1281 26/11 a 30/11".
import { somaDias, hm } from "./engine.js";

export const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PALAVRAS = [
  [/\bbh\s*\+|\bcredito\b/, "BH_MAIS"],
  [/\bcompensa\w*|\bbh\s*-|\bbh\b/, "BH_COMP"],
  [/\bhe\b|\bhora extra\b|\bextra\b/, "HE"],
  [/\bfolga\b/, "FOLGA"],
  [/\bfalta\b|\bfaltou\b/, "FALTA"],
  [/\bferias\b/, "FERIAS"],
  [/\blicenca\b/, "LICENCA"],
  [/\batestado\b/, "ATESTADO"],
  [/\bcurso\b/, "CURSO"],
  [/\bdispensa\w*|\bteste psicologico\b/, "DISPENSA"],
  [/\btroca\b/, "TROCA"],
  [/\bremaneja\w*/, "REMANEJ"],
  [/\bfa\b|\bfora de atividade\b|\bbaixada\b/, "FA"],
];
const PRECISA_POSTO = ["HE", "BH_MAIS", "REMANEJ", "FA"];
const PERIODO = ["FERIAS", "LICENCA", "ATESTADO", "CURSO", "DISPENSA", "REMANEJ", "FA"];
const VAZIAS = new Set(["de", "da", "do", "das", "dos", "no", "na", "em", "para", "pra", "por", "com", "o", "a", "e", "vtr", "posto", "ate", "as", "hoje", "amanha", "ontem", "noite", "dia", "turno"]);

const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const SEM_POSTO = ["FOLGA", "FALTA", "FERIAS", "LICENCA", "ATESTADO", "CURSO", "DISPENSA", "TROCA"];
const existe = (d) => { const x = new Date(`${d}T12:00:00Z`); return !Number.isNaN(+x) && x.toISOString().slice(0, 10) === d; };

// aberto = dia que está na tela (vale quando não se escreve data); hoje = o dia de verdade, para "hoje", "amanhã", "sexta"
export function interpretar(texto, data, aberto, hoje = aberto) {
  let t = " " + norm(texto).replace(/\s+/g, " ") + " ";
  const r = { faltando: [] };

  // REQ
  const mReq = t.match(/\breq\.?\s*([\w/-]+)/);
  if (mReq) { r.req = mReq[1].toUpperCase(); t = t.replace(mReq[0], " "); }

  // tipo
  for (const [re, tipo] of PALAVRAS) { const m = t.match(re); if (m) { r.tipo = tipo; t = t.replace(m[0], " "); break; } }

  // "15 dias", "por 3 dias"
  let quantos = 0;
  t = t.replace(/\b(?:por )?(\d{1,3}) dias?\b/, (_, n) => { quantos = Number(n); return " "; });

  // curso ou dispensa em parte do turno: "de manhã", "à tarde", "a partir da meia-noite", "a partir das 10h", "até as 12h"
  if (["CURSO", "DISPENSA"].includes(r.tipo)) {
    if (/teste psicologico/.test(norm(texto))) { r.obs = "Teste psicológico"; t = t.replace(/\bteste\b|\bpsicologico\b/g, " "); }
    const h = (x) => `${String(Number(x) % 24).padStart(2, "0")}:00`, poe = (a, b) => { if (r.ini) return; r.ini = a; r.fim = b; };
    t = t.replace(/ (?:a partir )?(?:da |de |a |na )?(meia[ -]noite|manha|tarde)\b/, (_, q) => { poe(...(q === "manha" ? ["07:00", "13:00"] : q === "tarde" ? ["13:00", "19:00"] : ["00:00", "07:00"])); return " "; });
    t = t.replace(/ a partir d?[aeo]s? (\d{1,2})(?::00)?h?\b(?![/:])/, (m, x) => { if (Number(x) > 24) return m; poe(h(x), Number(x) % 24 < 7 || Number(x) >= 19 ? "07:00" : "19:00"); return " "; });
    t = t.replace(/ (\d{1,2})h? ate as (\d{1,2})h?\b/, " $1-$2 "); // "das 8 até as 12"
    if (!/ \d{1,2}h? ate /.test(t)) t = t.replace(/ ate (?:as (\d{1,2})|(\d{1,2})h)(?::00)?h?\b(?![/:])/, (m, x, y) => { const n = Number(x || y); if (n > 24) return m; poe(n > 7 && n <= 19 ? "07:00" : "19:00", h(n)); return " "; });
  }

  // datas
  const datas = [];
  t = t.replace(/(?<![\d/])(\d{1,2}) (a|ate) (\d{1,2})\/(\d{1,2})\b/, (m, a, l, b, mes) => (Number(a) <= Number(b) ? `${a}/${mes} ${l} ${b}/${mes}` : m)); // "1 a 10/12"
  const ano = Number(hoje.slice(0, 4)), mesHoje = Number(hoje.slice(5, 7));
  t = t.replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, (_, d, m, a) => {
    let y = a ? Number(a.length === 2 ? "20" + a : a) : ano;
    if (!a && Number(m) < mesHoje - 6) y++;
    if (!a && Number(m) > mesHoje + 6) y--;
    datas.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    return " ";
  });
  t = t.replace(/\b(hoje|amanha|ontem)\b/g, (w) => { datas.push(somaDias(hoje, { hoje: 0, amanha: 1, ontem: -1 }[w])); return " "; });
  t = t.replace(/\b(?:proxim[ao] )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[ -]feira)?( que vem)?\b/g, (_, d, vem) => { const n = (DIAS.indexOf(d) - new Date(`${hoje}T12:00:00Z`).getUTCDay() + 7) % 7; datas.push(somaDias(hoje, n || !vem ? n : 7)); return " "; });
  const noMes = (n) => { for (let i = 0, d = hoje; i < 62; i++, d = somaDias(d, 1)) if (Number(d.slice(8)) === n) return d; return ""; }; // "dia 30": o próximo dia 30
  t = t.replace(/\bdia (\d{1,2})\b(?!\s*(?:h|:))/g, (m, n) => { const d = noMes(Number(n)); if (!d) return m; datas.push(d); return " "; });
  if (!datas.length && SEM_POSTO.includes(r.tipo)) t = t.replace(/ (\d{1,2}) (?!(?:-|–|as|ate|a) ?\d)/, (m, n) => { const d = noMes(Number(n)); if (!d) return m; datas.push(d); return " "; });

  // horário
  const mH = t.match(/\b(\d{1,2})(?:[:h](\d{2}))?h?\s*(?:-|–|as|ate|a)\s*(\d{1,2})(?:[:h](\d{2}))?h?\b/);
  if (mH && Number(mH[1]) <= 24 && Number(mH[3]) <= 24) {
    const f = (h, m) => `${String(Number(h) % 24).padStart(2, "0")}:${m || "00"}`;
    r.ini = f(mH[1], mH[2]); r.fim = f(mH[3], mH[4]);
    t = t.replace(mH[0], " ");
  }

  // GMs (nome inteiro; depois prefixo com 4+ letras)
  const achados = [];
  const nomes = [...data.gms].sort((a, b) => b.nome.length - a.nome.length);
  for (const g of nomes) {
    const re = new RegExp(`(^|\\s)${escRe(norm(g.nome))}(?=\\s|$)`);
    const m = t.match(re);
    if (m) { achados.push({ g, pos: m.index }); t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length); }
  }
  if (!achados.length || (r.tipo === "TROCA" && achados.length < 2)) {
    for (const w of t.split(" ").filter((x) => x.length >= 4 && /^[a-z]+$/.test(x) && !VAZIAS.has(x))) {
      const c = data.gms.filter((g) => norm(g.nome).split(" ").some((p) => p.startsWith(w)));
      if (c.length === 1 && !achados.some((a) => a.g === c[0])) { achados.push({ g: c[0], pos: t.indexOf(w) }); t = t.replace(w, " "); }
      else if (c.length > 1) r.ambiguo = { termo: w, opcoes: c.slice(0, 5).map((g) => g.nome) };
    }
  }
  achados.sort((a, b) => a.pos - b.pos);
  if (achados[0]) r.gm = achados[0].g.id;
  if (r.tipo === "TROCA" && achados[1]) r.substituto = achados[1].g.id;

  // posto
  const resto = t.split(" ").filter((w) => w && !VAZIAS.has(w));
  if (resto.length) {
    const noturno = r.ini ? (hm(r.ini) >= 19 * 60 || hm(r.ini) < 7 * 60) : null;
    let melhor = null;
    for (const p of data.postos) {
      const palavras = new Set(norm(`${p.nome} ${p.sub || ""}`).split(/[^a-z0-9]+/).filter(Boolean));
      let s = 0;
      for (const w of resto) if (palavras.has(w)) s += /^\d+$/.test(w) ? 3 : 1;
      if (!s) continue;
      const ehNoite = /noite/.test(norm(p.nome));
      if (noturno !== null && ehNoite === noturno) s += 0.5;
      if (!melhor || s > melhor.s) melhor = { p, s };
    }
    if (melhor) r.posto = melhor.p.id;
  }

  // datas e padrões
  if (datas[0]) r.de = datas[0];
  if (datas[1]) r.ate = datas[1];
  if (!r.de) { r.de = aberto; r.dataPresumida = true; }
  const invalida = datas.find((d) => !existe(d));
  if (quantos && !r.ate && !invalida && PERIODO.includes(r.tipo)) r.ate = somaDias(r.de, quantos - 1);
  const semFim = r.tipo === "FERIAS" && !r.ate;
  if (PERIODO.includes(r.tipo) && !r.ate) r.ate = r.de;

  if (r.ini && ["CURSO", "DISPENSA"].includes(r.tipo)) { if (r.tipo === "CURSO") r.curso = "CURSO"; r.tipo = "PARTE"; delete r.posto; } // com horário, é só aquele pedaço
  if (r.tipo === "BH_COMP" && r.posto && r.ini && !/\bcompensa|\bbh\s*-/.test(norm(texto))) r.tipo = "BH_MAIS"; // "bh fulano upa 19-01": com posto e horário, é serviço em banco de horas
  if (!r.tipo) r.faltando.push("tipo");
  if (r.tipo !== "FA" && !r.gm) r.faltando.push("GM");
  if (r.tipo === "TROCA" && !r.substituto) r.faltando.push("substituto");
  if (r.tipo && r.tipo !== "TROCA" && achados.length > 1) r.faltando.push(`lançar um GM por vez (${achados.map((a) => a.g.nome).join(", ")})`);
  if (invalida) r.faltando.push(`uma data que exista (${invalida.slice(8)}/${invalida.slice(5, 7)} não existe)`);
  if (semFim) r.faltando.push("até quando (ex.: 01/12 a 15/12, ou 15 dias)");
  if (PRECISA_POSTO.includes(r.tipo) && !r.posto) r.faltando.push(r.tipo === "FA" ? "viatura" : "posto");
  if ((r.tipo === "HE" || r.tipo === "BH_MAIS") && !r.ini) r.faltando.push("horário");
  if (!invalida && r.ate && r.ate < r.de) r.faltando.push("data final depois da inicial");
  r.completo = !r.faltando.length;
  return r;
}
