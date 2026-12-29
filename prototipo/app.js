import {
  TURNOS, TIPOS, limparCache, AFASTAMENTOS, calcularDia, sugerir, livroMes, resumoMes, saldoBH, somaDias, diaSemana, diasDoMes,
  mesDe, mesSeguinte, fmtHm, fmtHoras, intervalo, sobrepoe, trabalhaNoDia, hm, planejarCobertura, vigente, TIPOS_REQ, montarSegmentos, lerFaixas, descreverSegmentos,
  limitarExtensao, cargoProprio, parseData, horasParaSugestao, postoAtivoEm, podeUmGm, viaturaDoInspetor, secaoOperacao, horarioEja, horarioProposto, pendencias, diaFinalizado, afastamentoNoDia, heDoDia, controleMes, previstaMes, horasDoMes, definirHoje, feriasNoMes, preferePorFerias, FERIAS_LONGAS, listaHabs, habsDoPosto, habExigida, habsDaOperacao, temHab, mesmaHab, gmDoGrupo, LONGOS, foraEmParte,
} from "./engine.js";
import { INSC_REGRAS, inscAplicar, inscDia, inscEntrar, inscInicio, inscInscritos, inscLivres, inscMotivo, inscTemLocal, inscRegras, inscSair, inscSituacao, inscTextoRegras, inscVisao } from "./inscricao.js";
import { criarExemplo } from "./seed.js";
import { interpretar, norm } from "./comando.js";
import { G2_MATERIAIS, G2_AREAS, G2_PODE, G2_PRAZOS, g2Prazo, g2Ate, g2ModoLink, g2Postos, g2PedidoDoGm, g2Aplicar, g2AreasPosto, g2Nunca, g2Turno, g2DoTurno, g2PostoAvulso, g2SemResposta, g2Normal, g2Diferencas, g2EmServico, g2Gente, g2Itens, g2Lembretes, g2Mensagem, g2Retrato, g2Saidas, g2Sugerir, g2Viaturas } from "./g2.js";

const CHAVE = "escala-gm-prototipo-v2";
const SEMANA = ["DOMINGO", "SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const VIEWS = ["pendencias", "quadro", "padroes", "lancamentos", "mes", "ficha", "folha", "frota", "ajustes", "ver", "g2", "inscricoes"];

// ---------- estado ----------
let data = carregar();
const dataDeHoje = () => { const d = new Date(), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
let hojeReal = dataDeHoje(); // conferirVirada() atualiza quando passa da meia-noite com o app aberto
const hojeBase = () => ((typeof window !== "undefined" && window.ESCALA_SERVIDOR) || (hojeReal >= "2026-10-01" && hojeReal <= "2026-12-31") ? hojeReal : "2026-11-26"); // o exemplo fictício só tem dados de out a dez/2026
definirHoje(hojeBase);
const ui = {
  view: VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "pendencias",
  dia: hojeBase(),
  mes: null, gm: null, drawer: null, soFuros: false,
  filtroMes: { equipe: "", so: "", mais: "", q: "", ordem: "nome", desc: false }, filtroLanc: { tipo: "", mes: null, req: "" },
  form: { tipo: "FOLGA" }, confirmar: null,
};
ui.mes = mesDe(ui.dia); ui.filtroLanc.mes = ui.mes;
const desfazer = [];

function carregar() {
  if (typeof window !== "undefined" && window.ESCALA_SERVIDOR) return { config: { tetoHE: 60, mesInicial: "2026-10", cabecalho: "" }, equipes: [], secoes: [], postos: [], gms: [], ocorrencias: [], controle: [], requerimentos: {}, inspetores: {}, frota: [], _versao: 0 };
  try {
    const s = localStorage.getItem(CHAVE);
    if (s) { const d = JSON.parse(s); d._versao = 1; return d; }
  } catch { /* sem armazenamento: usa exemplo */ }
  return criarExemplo();
}
function salvar() { if (SERVIDOR) { sincronizar(); return; } try { localStorage.setItem(CHAVE, JSON.stringify({ ...data, _versao: undefined })); } catch { /* ignora */ } }
const CAB_CFG = ["cabecalhoLinhas", "cabecalho", "inspetorChefe", "rotulosCab", "brasoes", "papel", "habs"]; // o cabeçalho da folha também volta ao desfazer
const guardarEstado = () => JSON.stringify({ o: data.ocorrencias, p: data.postos, s: data.secoes, g: data.gms, r: data.requerimentos || {}, e: data.equipes, c: data.controle || [], i: data.inspetores || {}, f: data.frota || [], fs: data.folgasSync || {}, n: data.inscricoes || [], cb: CAB_CFG.map((k) => data.config[k] ?? null) });
function porEstado(txt) {
  const u = JSON.parse(txt); data.ocorrencias = u.o; data.postos = u.p; data.secoes = u.s; data.gms = u.g; data.requerimentos = u.r; data.equipes = u.e; data.controle = u.c || []; data.inspetores = u.i || {}; data.frota = u.f || []; data.folgasSync = u.fs || {}; data.inscricoes = u.n || []; (u.cb || []).forEach((v, i) => { if (v == null) delete data.config[CAB_CFG[i]]; else data.config[CAB_CFG[i]] = v; }); data._versao = (data._versao || 0) + 1;
}
const refazer = []; // o que foi desfeito e ainda dá para trazer de volta (Ctrl+Y)
function voltarNoTempo(de, para, frase) {
  if (!de.length) return;
  const { e, msg } = de.pop(), hist = fotoHistorico(), nota = `${frase}: ${msg}`;
  if (SERVIDOR) srv.resumos.push(nota);
  fecharEfeito(); para.push({ e: guardarEstado(), msg }); porEstado(e); ui.plano = null; registrarHistorico(nota, hist); salvar();
  const pos = fotoPosicoes(); render(); animarDe(pos); toast(nota, false, de === desfazer ? { t: "Refazer", act: "refazer" } : { t: "Desfazer", act: "desfazer" });
}
function mudar(msg, fn) {
  if (typeof somenteLeitura === "function" && somenteLeitura() && !editaFrota()) { toast("Seu acesso é só para visualizar a escala."); return false; }
  const antes = guardarEstado(), hist = fotoHistorico(), fech = diasTrancados(), ass = new Map(fech.map((d) => [d, JSON.stringify(assinaturaDia(calcularDia(data, d)))]));
  fn();
  const rep = arrumarSobras(antes); arrumarPapeis(JSON.parse(antes).o);
  data._versao = (data._versao || 0) + 1;
  if (rep && guardarEstado() === antes) { render(); toast(`${nomeGm(rep.gm)} já tinha ${TIPOS[rep.tipo].toLowerCase()} em ${ddmm(rep.de)}. Nada mudou.`); return false; }
  const presos = fech.length ? trancadosAtingidos(JSON.parse(antes), ass) : [];
  const semHab = semHabNovos(JSON.parse(antes));
  if (presos.length || semHab.length) { // escala já finalizada, ou GM sem a habilitação exigida: só vale se a pessoa confirmar
    const depois = guardarEstado(); porEstado(antes); const v = data._versao; render();
    const vale = () => {
      if (data._versao !== v) { render(); toast("A escala mudou enquanto isso. Faça de novo, por favor."); return; }
      porEstado(depois); concluirMudanca(msg, antes, hist);
    }, tranca = () => (presos.length ? perguntarTranca(presos, msg, vale) : vale());
    if (semHab.length) perguntarHab(semHab, tranca); else tranca();
    return false;
  }
  concluirMudanca(msg, antes, hist);
  return true;
}
function concluirMudanca(msg, antes, hist) {
  desfazer.push({ e: antes, msg }); if (desfazer.length > 30) desfazer.shift(); refazer.length = 0;
  if (SERVIDOR) srv.resumos.push(msg);
  registrarHistorico(msg, hist);
  salvar();
  const pos = fotoPosicoes(), nv = () => (ui.view === "quadro" ? document.querySelectorAll("table.quadro td > .furo:not(.oferecida)").length : 0), v0 = nv();
  onde.mudando = true; try { render(); } finally { onde.mudando = false; }
  animarDe(pos);
  if (mostrarEfeito(msg, antes)) $("#toast").hidden = true;
  else toast(msg, true, v0 > nv() && nv() ? { t: "Próxima vaga →", act: "prox-vaga" } : null);
}
// ---------- O QUE MUDOU: depois de cada mudança, confere se sobrou alguma ponta e mostra como ficaram os dias afetados ----------
const UM_DIA = ["FOLGA", "FALTA", "BH_COMP"], TIRA_DA_ESCALA = [...UM_DIA, ...LONGOS, "TROCA"], ATE = (o) => o.ate || o.de;
// Lançamentos que andam juntos (troca de dois dias; "conta como HE", que é folga + hora extra) saem juntos, e nada entra repetido.
function arrumarSobras(antesTxt) {
  const antes = JSON.parse(antesTxt).o, ids = new Set(antes.map((o) => o.id)); let rep = null;
  for (const c of new Set(antes.filter((o) => o.conv).map((o) => o.conv))) {
    const g = data.ocorrencias.filter((o) => o.conv === c); if (!g.length) continue;
    if (!g.some((o) => o.tipo === "FOLGA") || g.every((o) => o.tipo === "FOLGA")) data.ocorrencias = data.ocorrencias.filter((o) => o.conv !== c); // sobrou só a folga ou só a HE: volta a ser serviço normal
  }
  // dispensa da noite anterior a um curso ou teste: acompanha o dia dele, e sai junto
  data.ocorrencias = data.ocorrencias.filter((o) => { if (!o.junto) return true; const pai = data.ocorrencias.find((x) => x.id === o.junto); if (!pai) return !ids.has(o.junto); if (o.evento !== pai.de) { o.evento = pai.de; o.de = o.ate = somaDias(pai.de, -1); } return true; });
  const chave = (o) => TIRA_DA_ESCALA.includes(o.tipo) && !o.conv ? [o.tipo, o.gm, o.substituto || "", o.de, ATE(o)].join("|") : o.tipo === "PARTE" ? [o.tipo, o.gm, o.de, ATE(o), o.ini, o.fim].join("|") : "", vistos = new Map();
  for (const o of data.ocorrencias) { const k = chave(o); if (k && (!vistos.has(k) || ids.has(o.id))) vistos.set(k, o.id); }
  data.ocorrencias = data.ocorrencias.filter((o) => { const k = chave(o); if (!k || ids.has(o.id) || vistos.get(k) === o.id) return true; rep = o; return false; });
  return rep;
}
// tira um lançamento com tudo o que veio junto dele
const tirarOc = (o) => { data.ocorrencias = data.ocorrencias.filter((x) => x.id !== o.id && !(o.tipo === "TROCA" && o.par && x.par === o.par) && !(o.conv && x.conv === o.conv)); };
// curso ou dispensa em parte do turno: o nome e o horário como aparecem nas listas
const nomeTipo = (o) => o.tipo === "PARTE" ? (o.curso ? "Curso" : "Dispensa") : TIPOS[o.tipo] || o.tipo;
const horaParte = (o) => o.fim === "07:00" && o.ini !== "06:00" ? (o.ini === "00:00" ? "a partir da meia-noite" : `a partir das ${o.ini}`) : `das ${o.ini} às ${o.fim}`;
const motivoParte = (o) => esc((soVer() ? "" : o.curso && o.curso !== "CURSO" ? o.curso : o.obs) || "");
// quem está fora só em parte do turno neste dia: "SILVA (curso das 07:00 às 13:00)"
const partesTxt = (cd) => (cd.partes || []).map((p) => `${esc(nomeGm(p.gm))} (${nomeTipo(p.oc).toLowerCase()} ${horaParte(p.oc)})`);
const perOc = (o) => ATE(o) !== o.de ? `${ddmm(o.de)} a ${ddmm(ATE(o))}` : ddmm(o.de);
function excluirOc(o) {
  const par = o.tipo === "TROCA" && o.par && data.ocorrencias.filter((x) => x.par === o.par).length > 1;
  return mudar(o.tipo === "TROCA" ? `Troca entre ${nomeGm(o.gm)} e ${nomeGm(o.substituto)} desfeita${par ? " (os dois dias)" : ""}` : `${nomeTipo(o) || "Lançamento"}${o.gm ? ` de ${nomeGm(o.gm)}` : o.posto ? ` de ${postoPorId(o.posto)?.nome || ""}` : ""} em ${perOc(o)}: excluído`, () => { tirarOc(o); ui.confirmar = null; });
}
function diasDe(o, r = new Set()) { for (let d = o.de, i = 0; d <= ATE(o) && i < 92; i++, d = somaDias(d, 1)) r.add(d); return r; }
function mudadas(antesTxt) { // pares [como era, como ficou] dos lançamentos que mudaram
  const ant = new Map(JSON.parse(antesTxt).o.map((o) => [o.id, o])), l = [];
  for (const o of data.ocorrencias) { const a = ant.get(o.id); ant.delete(o.id); if (!a || JSON.stringify(a) !== JSON.stringify(o)) l.push([a || null, o]); }
  return [...l, ...[...ant.values()].map((a) => [a, null])];
}
// Perguntas quando a mudança deixou uma ponta solta (outra folga no mês, alguém ainda cobrindo, HE em dia de atestado…)
function pontasSoltas(mud) {
  const qs = [], hj = hojeBase(), novos = new Set(mud.filter(([, b]) => b).map(([, b]) => b.id)), B = (g) => `<b>${esc(nomeGm(g))}</b>`, vivo = (o) => data.ocorrencias.includes(data.ocorrencias.find((x) => x.id === o.id));
  const acha = (o) => data.ocorrencias.find((x) => x.id === o.id), por = (k, q) => { if (!qs.some((x) => x.k === k)) qs.push({ k, ...q }); };
  for (const [a, b] of mud) {
    if (b && !a && b.tipo === "FOLGA" && !b.conv) { // folga nova de quem já tinha outra: é mudança de dia ou é a mais?
      const o2 = data.ocorrencias.filter((o) => o !== b && o.tipo === "FOLGA" && o.gm === b.gm && !o.conv && mesDe(o.de) === mesDe(b.de) && (o.de >= hj || b.de < hj) && !novos.has(o.id) && (!b.origem || !o.origem)).sort((x, y) => x.de.localeCompare(y.de));
      if (o2.length) por(`folga${b.id}`, { vale: () => vivo(b) && o2.some(vivo), t: `${B(b.gm)} já tem folga em ${juntarE(o2.map((o) => ddmm(o.de)))}. A do dia <b>${ddmm(b.de)}</b> é no lugar de outra?`, nao: "Não, é mais uma",
        ops: o2.slice(0, 4).map((o) => ({ t: `No lugar da de ${ddmm(o.de)}`, msg: `Folga de ${nomeGm(b.gm)}: de ${ddmm(o.de)} para ${ddmm(b.de)}`, fn: () => { const n = acha(b), v = acha(o); if (!n || !v) return; if (v.origem) Object.assign(n, { origem: v.origem, eraDe: v.eraDe || v.de, ...(v.req ? { req: v.req } : {}) }); tirarOc(v); } })) });
    }
    if (b && LONGOS.includes(b.tipo)) for (const o of data.ocorrencias) if (o !== b && o.gm === b.gm && o.tipo === b.tipo && !novos.has(o.id) && o.de <= ATE(b) && ATE(o) >= b.de) { // dois períodos por cima um do outro
      const de = [o.de, b.de].sort()[0], ate = [ATE(o), ATE(b)].sort()[1], tp = TIPOS[b.tipo].toLowerCase();
      por(`per${b.id}${o.id}`, { vale: () => vivo(b) && vivo(o), t: `${B(b.gm)} já tinha ${tp} de ${perOc(o)}. Os dois períodos estão valendo.`, nao: "Deixar os dois", ops: [{ t: `Só o novo: ${perOc(b)}`, msg: `${TIPOS[b.tipo]} de ${nomeGm(b.gm)}: só ${perOc(b)}`, fn: () => tirarOc(o) }, ...(de !== b.de || ate !== ATE(b) ? [{ t: `Juntar: ${ddmm(de)} a ${ddmm(ate)}`, msg: `${TIPOS[b.tipo]} de ${nomeGm(b.gm)}: ${ddmm(de)} a ${ddmm(ate)}`, fn: () => { const n = acha(b); n.de = de; n.ate = ate; tirarOc(o); } }] : [])] });
    }
    if (b && [...LONGOS, "FALTA"].includes(b.tipo)) { // saiu da escala, mas tem hora extra marcada nesses dias
      const jaEra = a && TIRA_DA_ESCALA.includes(a.tipo) ? diasDe(a) : new Set();
      for (const o of data.ocorrencias) if (["HE", "BH_MAIS"].includes(o.tipo) && o.gm === b.gm && !novos.has(o.id) && o.de >= b.de && o.de <= ATE(b) && !jaEra.has(o.de)) por(`he${o.id}`, { vale: () => vivo(b) && vivo(o), t: `${B(b.gm)} tem ${o.tipo === "HE" ? "hora extra" : "banco de horas"} em ${ddmm(o.de)}, das ${o.ini} às ${o.fim}, em ${esc(postoPorId(o.posto)?.nome || "")}. Tirar também?`, nao: "Deixar", ops: [{ t: "Tirar", msg: `Hora extra de ${nomeGm(b.gm)} em ${ddmm(o.de)} removida`, fn: () => tirarOc(o) }] });
      for (const o of data.ocorrencias) if (o.tipo === "OFERTA" && !o.fechada && o.de >= b.de && o.de <= ATE(b) && aguardando(o).some((x) => x.gm === b.gm)) por(`of${o.id}${b.gm}`, { vale: () => vivo(b) && !!acha(o) && aguardando(acha(o)).some((x) => x.gm === b.gm), t: `${B(b.gm)} ainda tem hora extra oferecida em ${ddmm(o.de)}. Cancelar?`, nao: "Deixar", ops: [{ t: "Cancelar a oferta", msg: `Oferta a ${nomeGm(b.gm)} cancelada`, fn: () => { const x = acha(o); x.gms.find((y) => y.gm === b.gm).estado = "cancelada"; if (!aguardando(x).length) x.fechada = true; } }] });
    }
    if (b?.tipo === "PARTE" && !a) for (const o of data.ocorrencias) if (["HE", "BH_MAIS"].includes(o.tipo) && o.gm === b.gm && !novos.has(o.id) && o.de >= somaDias(b.de, -1) && o.de <= somaDias(ATE(b), 1) && foraEmParte({ ocorrencias: [b] }, b.gm, o.de).some(([x, y]) => sobrepoe(...intervalo(o.ini, o.fim), x, y) > 0))
      por(`he${o.id}`, { vale: () => vivo(b) && vivo(o), t: `${B(b.gm)} tem hora extra em ${ddmm(o.de)}, das ${o.ini} às ${o.fim}, no mesmo horário. Tirar?`, nao: "Deixar", ops: [{ t: "Tirar", msg: `Hora extra de ${nomeGm(b.gm)} em ${ddmm(o.de)} removida`, fn: () => tirarOc(o) }] });
    if (a && !a.conv && [...TIRA_DA_ESCALA, "PARTE"].includes(a.tipo)) { // voltou para a escala nestes dias
      const g = gmPorId(a.gm), ficou = b && [...TIRA_DA_ESCALA, "PARTE"].includes(b.tipo) ? diasDe(b) : new Set(); if (!g) continue;
      for (const dia of diasDe(a)) {
        if (ficou.has(dia) || !trabalhaNoDia(data, g, dia)) continue;
        const cd = calcularDia(data, dia), af = cd.afastados.find((x) => x.gm === g.id);
        if (af) { if (!novos.has(af.oc.id)) por(`fora${af.oc.id}`, { vale: () => vivo(af.oc), t: `${B(g.id)} continua fora em ${ddmm(dia)}: também tem ${esc(TIPOS[af.tipo].toLowerCase())}${ATE(af.oc) !== af.oc.de ? ` de ${perOc(af.oc)}` : ""}.`, nao: "Está certo", ops: ATE(af.oc) !== af.oc.de ? [] : [{ t: "Tirar também", msg: `${TIPOS[af.tipo]} de ${nomeGm(g.id)} em ${ddmm(dia)}: excluído`, fn: () => tirarOc(af.oc) }] }); continue; }
        for (const p of new Set(cd.designacoes.filter((x) => x.gm === g.id && x.posto && x.nat !== "he").map((x) => x.posto))) {
          const meus = cd.designacoes.filter((x) => x.gm === g.id && x.posto === p), noT = (t) => new Set(cd.designacoes.filter((x) => x.posto === p && sobrepoe(x.ini, x.fim, t.ini, t.fim) >= Math.min(180, (t.fim - t.ini) / 2)).map((x) => x.gm));
          for (const y of cd.designacoes.filter((x) => x.posto === p && x.gm !== g.id)) {
            const o = data.ocorrencias.find((x) => x.id === (y.remanej || y.origem) && ["HE", "BH_MAIS", "REMANEJ"].includes(x.tipo) && x.de === dia && ATE(x) === dia && !x.conv && !novos.has(x.id)); if (!o) continue;
            if (!TURNOS.some((t) => meus.some((x) => sobrepoe(x.ini, x.fim, y.ini, y.fim) > 0 && sobrepoe(x.ini, x.fim, t.ini, t.fim) > 0) && noT(t).has(y.gm) && noT(t).size > (cd.vagasDia.get(p)?.[t.id] ?? 99))) continue;
            por(`cob${o.id}`, { vale: () => vivo(o), t: `${B(g.id)} voltou em ${ddmm(dia)}, mas ${B(y.gm)} ainda está no lugar em ${esc(postoPorId(p).nome)} (${o.tipo === "REMANEJ" ? "remanejado" : o.tipo === "HE" ? "hora extra" : "BH+"}).`, nao: "Ficam os dois", ops: [{ t: `Tirar ${nomeGm(y.gm)}`, msg: o.tipo === "REMANEJ" ? `${nomeGm(y.gm)} voltou ao posto dele em ${ddmm(dia)}` : `Hora extra de ${nomeGm(y.gm)} em ${ddmm(dia)} removida`, fn: () => tirarOc(o) }] });
          }
          for (const o of ofertasAbertas(dia)) if (o.posto === p && aguardando(o).length && !cd.furos.some((f) => { const t = TURNOS.find((x) => x.id === f.turno); return f.posto === p && sobrepoe(...intervalo(o.ini, o.fim), t.ini, t.fim) > 0; }))
            por(`ofv${o.id}`, { vale: () => !!acha(o) && !acha(o).fechada, t: `${B(g.id)} voltou em ${ddmm(dia)} e a vaga em ${esc(postoPorId(p).nome)} fechou, mas ela ainda está oferecida a ${juntarE(aguardando(o).map((x) => nomeGm(x.gm))).replace(/[<>&]/g, "")}.`, nao: "Deixar", ops: [{ t: "Cancelar a oferta", msg: "Oferta encerrada", fn: () => { const x = acha(o); for (const y of aguardando(x)) y.estado = "cancelada"; x.fechada = true; } }] });
        }
      }
    }
  }
  return qs;
}
const juntarE = (l) => l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l.at(-1)}` : l[0] || "";
// Quem saiu e quem entrou em cada dia, comparando a escala de antes com a de agora
const IMPACTO = new Set([...TIRA_DA_ESCALA, "PARTE", "HE", "BH_MAIS", "REMANEJ", "HORARIO", "FA", "FECHADO", "VAGAS", "SEM_HE_REC"]);
function diasAfetados(antesTxt, mud) {
  const ds = new Set(); for (const p of mud) for (const o of p) if (o && IMPACTO.has(o.tipo)) diasDe(o, ds);
  const dias = [...ds].sort().slice(0, 93); if (!dias.length) return [];
  const u = JSON.parse(antesTxt), A = { ...data, ocorrencias: u.o, postos: u.p, secoes: u.s, gms: u.g, equipes: u.e, requerimentos: u.r, inspetores: u.i || {} };
  const foto = (dt, dia) => { const cd = calcularDia(dt, dia), m = new Map(); for (const x of cd.designacoes) { if (!m.has(x.gm)) m.set(x.gm, new Map()); const h = m.get(x.gm), k = x.posto || ""; h.set(k, [Math.min(h.get(k)?.[0] ?? 9999, x.ini), Math.max(h.get(k)?.[1] ?? 0, x.fim)]); } return { m, f: (p, ts) => quantos(furosDe(cd, { id: p }, ts)) }; };
  const era = dias.map((d) => foto(A, d));
  return dias.map((dia, i) => {
    const a = era[i], b = foto(data, dia), postos = new Set(), mov = [], hs = new Map(), marca = (k, h) => h && k && hs.set(k, [...(hs.get(k) || []), h]);
    for (const g of new Set([...a.m.keys(), ...b.m.keys()])) {
      const x = a.m.get(g) || new Map(), y = b.m.get(g) || new Map(), sai = [...x.keys()].filter((k) => !y.has(k)), vem = [...y.keys()].filter((k) => !x.has(k)), hora = [...y].filter(([k, h]) => x.has(k) && String(x.get(k)) !== String(h)).map(([k]) => k);
      if (!sai.length && !vem.length && !hora.length) continue; [...sai, ...vem, ...hora].forEach((k) => { if (k) postos.add(k); marca(k, x.get(k)); marca(k, y.get(k)); }); mov.push({ g, sai, vem, hora });
    }
    for (const [x, y] of mud) for (const o of [x, y]) if (o?.posto && o.de <= dia && ATE(o) >= dia && ["FA", "FECHADO", "VAGAS"].includes(o.tipo)) postos.add(o.posto);
    const ps = [...postos].filter((id) => postoPorId(id)).map((id) => { // só o período (dia ou noite) em que alguém entrou ou saiu
      const toca = (ts, [i0, f0]) => ts.some((t) => { const x = TURNOS.find((y) => y.id === t); return sobrepoe(i0, f0, x.ini, x.fim) >= 120; }), pr = PERIODOS.filter(([, ts]) => !hs.has(id) || hs.get(id).some((h) => toca(ts, h)));
      return { id, per: pr.map(([k, ts]) => ({ k, ts, era: a.f(id, ts), f: b.f(id, ts) })), gente: [...b.m].filter(([, h]) => h.has(id) && pr.some(([, ts]) => toca(ts, h.get(id)))).map(([g, h]) => ({ g, h: h.get(id) })) };
    });
    return { dia, mov, ps, falta: ps.reduce((t, p) => t + p.per.reduce((s, x) => s + x.f, 0), 0), abriu: ps.some((p) => p.per.some((x) => x.f > x.era)) };
  }).filter((x) => x.mov.length || x.ps.length);
}
function mostrarEfeito(msg, antes) {
  const seg = ui.oque?.respondendo ? ui.oque : null, base = seg ? seg.base : antes, mud = mudadas(antes);
  const pergs = [...(seg?.pergs || []), ...pontasSoltas(mud)].filter((q) => q.vale());
  if (ui.view !== "lancamentos" && !pergs.length && !seg) { fecharEfeito(); return false; }
  const todas = seg ? mudadas(base) : mud, dias = diasAfetados(base, todas), nada = todas.map(([, b]) => b).filter((b) => b && TIRA_DA_ESCALA.includes(b.tipo) && !dias.length);
  if (!dias.length && !pergs.length && !nada.length && !seg) { fecharEfeito(); return false; }
  ui.oque = { msg, base, pergs, dias, nada, view: ui.view, todos: false }; desenharEfeito(true); return true;
}
function fecharEfeito() { ui.oque = null; const el = $("#oque"); if (el) el.hidden = true; }
function desenharEfeito(novo) {
  const q = ui.oque; let el = $("#oque"); if (!q) { if (el) el.hidden = true; return; }
  if (!el) { el = document.createElement("section"); el.id = "oque"; el.setAttribute("aria-label", "O que mudou"); el.setAttribute("aria-live", "polite"); document.body.append(el); }
  const comVaga = q.dias.filter((x) => x.falta), LIM = 3, ord = q.dias.length > LIM ? [...comVaga, ...q.dias.filter((x) => !x.falta)].slice(0, q.todos ? 93 : LIM) : q.dias, vis = ord.sort((a, b) => a.dia.localeCompare(b.dia)), nm = (id) => esc(postoPorId(id)?.nome || "À disposição");
  const quem = ({ g, sai, vem, hora }) => { const n = `<b>${esc(nomeGm(g))}</b>`; return sai.length && vem.length ? `${n} vai de ${nm(sai[0])} para ${nm(vem[0])}` : sai.length ? `<i class="sai">−</i>${n} sai de ${nm(sai[0])}` : vem.length ? `<i class="vem">+</i>${n} entra em ${nm(vem[0])}` : `${n}: horário mudou em ${nm(hora[0])}`; };
  const linhaDia = (x) => `<li><div class="oq-d"><b>${SEMANA[diaSemana(x.dia)].toLowerCase()} ${ddmm(x.dia)}</b><button class="link" data-act="oq-dia" data-dia="${x.dia}">ver o dia</button></div>${x.mov.slice(0, 4).map((y) => `<p>${quem(y)}</p>`).join("")}${x.mov.length > 4 ? `<p class="meta">e mais ${x.mov.length - 4} GMs</p>` : ""}
    ${x.ps.slice(0, 4).map((p) => { const per = p.per.filter((y) => y.f || y.era), ok = !per.some((y) => y.f); return `<div class="oq-p ${ok ? "ok" : "ruim"}"><div><b>${nm(p.id)}</b><small>${p.gente.length ? p.gente.sort((a, b) => a.h[0] - b.h[0]).slice(0, 5).map((y) => `${esc(nomeGm(y.g))} ${horaCurta(y.h[0])}–${horaCurta(y.h[1])}`).join(", ") : "ninguém"}</small></div>${ok ? `<span class="oq-ok">✓ completo</span>` : per.filter((y) => y.f).map((y) => !semOferta(x.dia).some((z) => z.posto.id === p.id && z.per === y.k) ? `<span class="meta">⏳ aguardando resposta</span>` : `<button class="btn pri" data-act="oq-cobrir" data-dia="${x.dia}" data-posto="${p.id}" data-per="${y.k}">${y.f === 1 ? "Falta 1" : `Faltam ${y.f}`} ${y.k === "dia" ? "de dia" : "à noite"} · cobrir</button>`).join("")}</div>`; }).join("")}</li>`;
  el.innerHTML = `<header data-act="oq-abre"><b>✓ ${esc(q.msg)}<small>${[q.pergs.length ? "falta responder" : "", q.dias.length ? `${q.dias.length} ${plural(q.dias.length, "dia mudou", "dias mudaram")}${comVaga.length ? `, ${comVaga.length} com vaga` : ""}` : ""].filter(Boolean).join(" · ")} · clique para ver</small></b><span>${desfazer.length ? `<button class="link" data-act="desfazer">Desfazer</button>` : ""}<button class="ic" data-act="oq-fechar" aria-label="Fechar">×</button></span></header>
    ${q.pergs.slice(0, 6).map((p, i) => `<div class="oq-q"><p>${p.t}</p><div>${p.ops.map((o, j) => `<button class="btn pri" data-act="oq-sim" data-i="${i}" data-j="${j}">${esc(o.t)}</button>`).join("")}<button class="btn" data-act="oq-nao" data-i="${i}">${esc(p.nao)}</button></div></div>`).join("")}
    ${q.dias.length > LIM ? `<p class="oq-r"><b>${q.dias.length} dias</b> mudaram na escala${comVaga.length ? `, <b class="ruim">${comVaga.length} com vaga aberta</b>` : ", nenhum com vaga aberta"}.</p>` : ""}${vis.length ? `<ul>${vis.map(linhaDia).join("")}</ul>` : ""}${q.dias.length > LIM ? `<button class="link oq-mais" data-act="oq-todos">${q.todos ? "Mostrar menos" : `Ver os ${q.dias.length} dias`}</button>` : ""}
    ${!q.dias.length && q.nada.length ? `<p class="oq-r">${juntarE([...new Set(q.nada.map((b) => esc(nomeGm(b.gm))))].slice(0, 5))} já não ${new Set(q.nada.map((b) => b.gm)).size > 1 ? "trabalhavam" : "trabalhava"} ${ATE(q.nada[0]) !== q.nada[0].de ? "nesses dias" : `em ${ddmm(q.nada[0].de)}`}. A escala continua igual.</p>` : ""}`;
  el.classList.toggle("pergunta", !!q.pergs.length); if (novo) el.classList.remove("dobrado"); el.hidden = false; el.scrollTop = novo ? 0 : el.scrollTop; if (novo && !semAnim()) el.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
}
const horaCurta = (m) => fmtHm(m).replace(":00", "h");
// ---------- MUDAR O DIA de uma folga, falta, troca ou o período de férias/atestado (em vez de lançar outra e esquecer a antiga) ----------
function drawerMudaDia(d) {
  const o = data.ocorrencias.find((x) => x.id === d.id); if (!o) return "";
  const longo = LONGOS.includes(o.tipo), quem = o.gm, cab = `<div class="dw-head"><div><p class="eyebrow">${esc(TIPOS[o.tipo])} · ${perOc(o)}</p><h2>${esc(nomeGm(quem))}</h2>${o.tipo === "TROCA" ? `<p class="meta">${esc(nomeGm(o.substituto))} cobre</p>` : ""}</div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>`;
  if (o.tipo === "PARTE") return `${cab.replace(esc(TIPOS.PARTE), nomeTipo(o))}<div class="dw-body tq"><label>De <input type="date" id="md-de" value="${o.de}"></label><label>Até <input type="date" id="md-ate" value="${ATE(o)}"></label><label>Das <input type="time" id="md-ini" value="${o.ini}"></label><label>Às <input type="time" id="md-fim" value="${o.fim}"></label><button class="btn pri grande" data-act="oc-mudar-ok">Salvar</button></div>`;
  if (longo) return `${cab}<div class="dw-body tq"><label>De <input type="date" id="md-de" value="${o.de}"></label><label>Até <input type="date" id="md-ate" value="${ATE(o)}"></label><button class="btn pri grande" data-act="oc-mudar-ok">Mudar o período</button></div>`;
  const op = [], ini = o.de < hojeBase() ? `${mesDe(o.de)}-01` : [hojeBase(), `${mesDe(o.de)}-01`].sort()[1]; for (let x = ini, i = 0; i < 62 && op.length < 40; i++, x = somaDias(x, 1)) { const s = x === o.de ? [] : servicoDe(quem, x); if (s.length && !(o.tipo === "TROCA" && calcularDia(data, x).designacoes.some((y) => y.gm === o.substituto && s.some((z) => sobrepoe(y.ini, y.fim, z.ini, z.fim) > 0)))) op.push([x, postoPorId(s[0].posto)?.nome || "À disposição"]); }
  return `${cab}<div class="dw-body tq"><label>Mudar para qual dia? <select id="md-dia" data-foco="1"><option value="">escolha…</option>${op.map(([x, p]) => `<option value="${x}">${SEMANA[diaSemana(x)].toLowerCase()} ${ddmm(x)} · ${esc(p)}</option>`).join("")}</select></label>
    <p class="dica">Só aparecem os dias em que ${esc(nomeGm(quem))} trabalha. Em ${ddmm(o.de)} volta para a escala.</p><button class="btn pri grande" data-act="oc-mudar-ok">Mudar o dia</button></div>`;
}
// ---------- ESCALA FINALIZADA: fica trancada até alguém dizer que quer editar ----------
const liberados = new Set(); // dias finalizados que a pessoa pediu para editar (vale até finalizar de novo ou recarregar)
const diaTrancado = (dia) => diaFinalizado(data, dia) && !liberados.has(dia);
const trancado = () => ui.view === "quadro" && diaTrancado(ui.dia);
const diasTrancados = () => [...new Set((data.controle || []).filter((c) => c.tipo === "FECHADO" && !liberados.has(c.dia)).map((c) => c.dia))];
function trancadosAtingidos(antes, ass) {
  const ja = new Map(antes.o.map((o) => [o.id, JSON.stringify(o)])), mex = [];
  for (const o of data.ocorrencias) { const a = ja.get(o.id); if (a !== JSON.stringify(o)) { mex.push(o); if (a) mex.push(JSON.parse(a)); } ja.delete(o.id); }
  for (const a of ja.values()) mex.push(JSON.parse(a));
  // remanejamento de vários dias que só foi separado em pedaços: nos dias em que continua igual, não conta como mudança
  const remNoDia = (l, d) => l.filter((o) => o.tipo === "REMANEJ" && o.de <= d && (o.ate || o.de) >= d).map((o) => JSON.stringify([o.gm, o.posto, o.ini || "", o.fim || "", o.funcao || "", o.req || "", o.obs || ""])).sort().join();
  const mudouNoDia = (o, d) => o.tipo !== "REMANEJ" || remNoDia(antes.o, d) !== remNoDia(data.ocorrencias, d);
  const so = new Set(TIPOS_DO_DIA), fin = new Set(diasTrancados()), hoje = hojeBase(); // mudança de cadastro/padrão não pergunta pelos dias que já passaram
  return [...ass].filter(([d, a]) => fin.has(d) && (mex.some((o) => so.has(o.tipo) && o.de <= d && (o.ate || o.de) >= d && mudouNoDia(o, d)) || (d >= hoje || mex.some((o) => o.de <= d && (o.ate || o.de) >= d)) && JSON.stringify(assinaturaDia(calcularDia(data, d))) !== a)).map(([d]) => d).sort();
}
function perguntar({ tit, corpo, nao, sim }, fazer) {
  let el = $("#tranca"); if (!el) { el = document.createElement("div"); el.id = "tranca"; document.body.append(el); }
  el.innerHTML = `<div class="tr-cx" role="alertdialog" aria-modal="true" aria-labelledby="tr-t" aria-describedby="tr-d"><h2 id="tr-t">${tit}</h2>${corpo}
    <div class="tr-b"><button class="btn grande" data-tr="nao">${nao}</button><button class="btn grande tr-sim" data-tr="sim">${sim}</button></div></div>`;
  const foco = document.activeElement; el.hidden = false; $("#toast").hidden = true;
  const fim = (ok) => { el.hidden = true; el.innerHTML = ""; if (ok) fazer(); else if (foco?.isConnected) foco.focus(); };
  el.onclick = (e) => { e.stopPropagation(); const b = e.target.closest("[data-tr]"); if (b) fim(b.dataset.tr === "sim"); else if (e.target === el) fim(false); };
  el.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); fim(false); } else if (e.key === "Tab" || e.key.startsWith("Arrow")) { e.preventDefault(); [...el.querySelectorAll("[data-tr]")].find((b) => b !== document.activeElement)?.focus(); } };
  el.querySelector("[data-tr=nao]").focus();
}
function perguntarTranca(dias, msg, sim) {
  const nomes = dias.slice(0, 5).map((d) => `${SEMANA[diaSemana(d)].toLowerCase()} ${ddmm(d)}`).join(", ") + (dias.length > 5 ? ` e mais ${dias.length - 5}` : "");
  perguntar({ tit: `🔒 ${dias.length === 1 ? "Escala já finalizada" : "Escalas já finalizadas"}`, nao: "Não, deixar como está", sim: "Editar mesmo assim",
    corpo: `<p id="tr-d">${dias.length === 1 ? `A escala de <b>${nomes}</b> já foi finalizada.` : `Isto mexe em ${dias.length} escalas finalizadas: <b>${nomes}</b>.`} Quer editar mesmo assim?</p>${msg ? `<p class="tr-m">Mudança: ${esc(msg.replace(/^Lançado: /, ""))}</p>` : ""}` }, () => { dias.forEach((d) => liberados.add(d)); sim(); });
}
const pedirEdicao = () => perguntarTranca([ui.dia], "", () => { render(); toast(`Escala de ${ddmm(ui.dia)} liberada para editar. Quando terminar, finalize de novo.`); });
// ---------- ANIMAÇÃO: cada mudança desliza do lugar antigo para o novo ----------
const onde = { view: "", dia: "", passo: "", aba: "" }; // o que estava na tela, para saber o que animar
const semAnim = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const zoomDe = (el) => Number(getComputedStyle(el.closest(".folha-zoom") || document.body).zoom) || 1;
function fotoPosicoes() {
  const tab = document.querySelector("table.quadro"); if (!tab || semAnim()) return null;
  const linhas = new Map(), chips = new Map();
  for (const tr of tab.querySelectorAll("tbody tr")) { const k = chaveLinha(tr); if (k) linhas.set(k, tr.getBoundingClientRect()); }
  for (const c of tab.querySelectorAll("button.chip[data-des]")) { const k = chaveChip(c); if (k) chips.set(k, { r: c.getBoundingClientRect(), cel: celDe(c) }); }
  if (arr.pouso) { const k = `${arr.pouso.gm}|${arr.pouso.turno}`, r = arr.pouso.el.getBoundingClientRect(); chips.set(k, { r, cel: "solto" }); arr.pouso.el.remove(); arr.pouso = null; } // sai de onde o mouse soltou
  const cels = new Map(); for (const td of tab.querySelectorAll("td[data-turno]")) cels.set(td.dataset.posto + td.dataset.turno, td.innerText);
  return { view: ui.view, dia: ui.dia, linhas, chips, cels };
}
const chaveLinha = (tr) => { const b = tr.querySelector(".posto-btn[data-posto], .secao-btn[data-secao]"); return b ? b.dataset.posto || "s:" + b.dataset.secao : ""; };
const celDe = (c) => { const td = c.closest("td[data-posto]"); return td ? td.dataset.posto + td.dataset.turno : "fora"; };
const chaveChip = (c) => { const d = ui.desMap?.get(c.dataset.des), t = c.closest("td[data-turno]")?.dataset.turno; return d ? `${d.gm}|${t || ""}` : ""; };
function animarDe(antes) {
  if (!antes || antes.view !== ui.view || antes.dia !== ui.dia) return;
  const tab = document.querySelector("table.quadro"); if (!tab) return;
  const z = zoomDe(tab), curva = "cubic-bezier(.2,.8,.2,1)", visivel = (r) => r.bottom > -200 && r.top < innerHeight + 200;
  const mudas = [], mudou = [...tab.querySelectorAll("td[data-turno]")].filter((td) => { const a = antes.cels.get(td.dataset.posto + td.dataset.turno); return a !== undefined && a !== td.innerText && visivel(td.getBoundingClientRect()); });
  if (mudou.length <= 40) for (const td of mudou) td.animate([{ outline: "3px solid rgba(26,86,184,.85)", outlineOffset: "-3px" }, { outline: "3px solid rgba(26,86,184,.85)", outlineOffset: "-3px", offset: 0.35 }, { outline: "3px solid rgba(26,86,184,0)", outlineOffset: "-3px" }], { duration: 1300, easing: "ease-out" }); // onde mudou
  for (const tr of tab.querySelectorAll("tbody tr")) { const a = antes.linhas.get(chaveLinha(tr)); if (!a) continue; const b = tr.getBoundingClientRect(), dy = a.top - b.top; if (Math.abs(dy) > 2 && (visivel(a) || visivel(b))) mudas.push([tr, dy]); }
  for (const c of tab.querySelectorAll("button.chip[data-des]")) {
    const k = chaveChip(c), a = antes.chips.get(k), b = c.getBoundingClientRect(); if (!k || !visivel(b)) continue;
    if (!a) { c.animate([{ opacity: 0, transform: "scale(.85)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: curva }); continue; }
    if (a.cel === celDe(c)) continue;
    c.classList.add("voando");
    c.animate([{ transform: `translate(${(a.r.left - b.left) / z}px, ${(a.r.top - b.top) / z}px)`, boxShadow: "0 8px 18px rgba(0,0,0,.3)" }, { transform: "none", boxShadow: "0 0 0 rgba(0,0,0,0)" }], { duration: 380, easing: curva }).finished.catch(() => {}).then(() => c.classList.remove("voando"));
  }
  for (const [tr, dy] of mudas) tr.animate([{ transform: `translateY(${dy / z}px)` }, { transform: "none" }], { duration: 300, easing: curva });
}
// Cópia fiel de um quadradinho ou de uma linha do quadro, para andar junto com o mouse
function copiaSolta(el) {
  const r = el.getBoundingClientRect(), z = zoomDe(el), f = document.createElement("div"), linha = el.matches("tr"), fz = el.closest(".folha-zoom");
  f.className = `fantasma ${linha ? "linha" : ""}`;
  const c = el.cloneNode(true); c.classList.remove("origem-drag", "voando"); c.removeAttribute("id");
  if (linha) [...el.children].forEach((x, i) => { const w = x.getBoundingClientRect().width / z; Object.assign(c.children[i].style, { width: w + "px", minWidth: w + "px", maxWidth: w + "px", boxSizing: "border-box", position: "static" }); });
  const t = document.createElement("table"); t.className = document.querySelector("table.quadro")?.className || "quadro"; t.style.cssText = `width:${r.width / z}px;min-width:0;margin:0;table-layout:fixed;border-collapse:collapse`;
  const tb = document.createElement("tbody"); t.append(tb);
  if (linha) tb.append(c); else { const tr = document.createElement("tr"), td = document.createElement("td"); td.style.cssText = "padding:0;border:0;height:auto"; c.style.width = "100%"; td.append(c); tr.append(td); tb.append(tr); }
  const dentro = document.createElement("div"); dentro.className = "fant-in"; dentro.style.cssText = `zoom:${z};--z:${z};--letra:${fz ? getComputedStyle(fz).getPropertyValue("--letra") || 1 : 1}`; dentro.append(t); f.append(dentro);
  f.style.width = r.width + "px"; f.style.transform = `translate(${r.left}px, ${r.top}px)`;
  f.querySelectorAll("button").forEach((b) => { b.tabIndex = -1; b.removeAttribute("data-act"); }); f.setAttribute("aria-hidden", "true");
  document.body.append(f); return f;
}
function voltarFantasma(f, el) { // soltou fora: volta para o lugar de onde saiu
  const fim = () => { f.remove(); el?.classList.remove("origem-drag"); };
  if (semAnim() || !el?.isConnected) return fim();
  const r = el.getBoundingClientRect();
  f.classList.add("solto"); f.animate([{ transform: getComputedStyle(f).transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" }).finished.catch(() => {}).then(fim);
}
// ---------- histórico por célula ----------
// Antes de cada mudança no quadro, guarda como estava cada célula do dia; depois, registra as que mudaram.
const HIST_LOCAL = "escala-hist-celulas";
function fotoHistorico() {
  if (typeof ui === "undefined" || ui.view !== "quadro" || !data?.postos) return null;
  return { dia: ui.dia, cel: assinaturaDia(calcularDia(data, ui.dia)) };
}
function textoAssinatura(v) {
  return v ? v.split(",").map((x) => { const [g, h] = x.split("@"); const [a, b] = h.split("-").map(Number); return `${nomeGm(g)} ${fmtHm(a)}–${fmtHm(b)}`; }).join(", ") : "vazia";
}
function registrarHistorico(msg, foto) {
  if (!foto) return;
  const depois = assinaturaDia(calcularDia(data, foto.dia)), ks = new Set([...Object.keys(foto.cel), ...Object.keys(depois)]);
  const cels = [...ks].filter((k) => (foto.cel[k] || "") !== (depois[k] || "")).slice(0, 60)
    .map((k) => { const [posto, turno] = k.split("|"); return { dia: foto.dia, posto, turno, resumo: msg, antes: textoAssinatura(foto.cel[k]), depois: textoAssinatura(depois[k]) }; });
  if (!cels.length) return;
  if (SERVIDOR) { srv.celulas.push(...cels); return; }
  try { const h = JSON.parse(localStorage.getItem(HIST_LOCAL) || "[]"); const quando = new Date().toISOString();
    localStorage.setItem(HIST_LOCAL, JSON.stringify([...h, ...cels.map((c) => ({ ...c, quando, quem: "você" }))].slice(-500))); } catch { /* sem armazenamento */ }
}
async function historicoCelula(dia, posto, turno) {
  if (SERVIDOR) { const { status, corpo } = await api(`/api/historico-celula?dia=${dia}&posto=${encodeURIComponent(posto)}&turno=${turno}`); if (status !== 200) throw new Error(corpo.erro || "erro"); return corpo.itens; }
  try { return JSON.parse(localStorage.getItem(HIST_LOCAL) || "[]").filter((c) => c.dia === dia && c.posto === posto && c.turno === turno).reverse(); } catch { return []; }
}
function popHistCel(s) {
  const p = postoPorId(s.posto), t = TURNOS.find((x) => x.id === s.turno);
  return `${cabPop(`Histórico · ${esc(p ? nomeNoDia(p, calcularDia(data, s.dia)) : "")}`, `${t.nome.toLowerCase()} (${fmtHm(t.ini)}–${fmtHm(t.fim)}) · ${SEMANA[diaSemana(s.dia)].toLowerCase()} ${ddmm(s.dia)}`)}<div class="pop-corpo">
    <div id="hc-lista">${s.itens ? listaHistCel(s.itens) : `<p class="dica">Carregando…</p>`}</div>
    <p class="dica">Mostra quem mudou esta célula, do mais recente para o mais antigo. Vale para as mudanças feitas no Quadro do dia a partir de 22/12/2026.</p></div>`;
}
function listaHistCel(itens) {
  if (!itens.length) return `<p class="meta">Nenhuma mudança registrada nesta célula.</p>`;
  return `<ol class="hist-cel">${itens.map((h) => { const q = new Date(h.quando);
    return `<li><div class="hc-cab"><b>${esc(h.quem)}</b><span class="meta">${ddmm(q.toISOString().slice(0, 10))} ${q.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span></div>
      <p class="hc-res">${esc(h.resumo)}</p><p class="hc-dif"><span class="antes">${esc(h.antes)}</span> → <span class="depois">${esc(h.depois)}</span></p></li>`; }).join("")}</ol>`;
}
async function abrirHistCel(alvo, dia, posto, turno) {
  abrirPop("histcel", alvo, { dia, posto, turno });
  try { const itens = await historicoCelula(dia, posto, turno); if (ui.pop?.modo === "histcel" && ui.pop.posto === posto && ui.pop.turno === turno) { ui.pop.itens = itens; desenharPop(); } }
  catch { const el = $("#hc-lista"); if (el) el.innerHTML = `<p class="dica">Não consegui carregar o histórico.</p>`; }
}
const novoId = () => "u" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);

// ---------- utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const gmPorId = (id) => data.gms.find((g) => g.id === id);
const postoPorId = (id) => data.postos.find((p) => p.id === id);
const nomeGm = (id) => gmPorId(id)?.nome || "—";
const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const ddmmaaaa = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const nomeMes = (m) => { const n = MESES[Number(m.slice(5, 7)) - 1]; return `${n[0].toUpperCase()}${n.slice(1)} de ${m.slice(0, 4)}`; };
const mesAnterior = (m) => { const [y, mm] = m.split("-").map(Number); return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`; };
const equipe = (id) => data.equipes.find((e) => e.id === id);
const opcoesGm = (sel = "", filtro = () => true) => [...data.gms].filter(filtro).sort((a, b) => a.nome.localeCompare(b.nome))
  .map((g) => `<option value="${g.id}" ${g.id === sel ? "selected" : ""}>${esc(g.nome)} · ${g.equipe}</option>`).join("");
function opcoesRemanejar(cd, minhas) { // as vagas abertas no horário dele vêm primeiro; o posto onde já está não aparece
  const meus = new Set(minhas.map((d) => d.posto)), v = new Map();
  for (const f of cd.furos) { const t = TURNOS.find((x) => x.id === f.turno); if (!meus.has(f.posto) && minhas.some((d) => sobrepoe(d.ini, d.fim, t.ini, t.fim) >= 60)) v.set(f.posto, [...(v.get(f.posto) || []), t.nome.split(" ")[0]]); }
  const usados = new Set([...meus, ...v.keys()]), nome = (id) => esc(nomeNoDia(postoPorId(id), cd));
  return `<option value="">escolha…</option>${v.size ? `<optgroup label="Vagas abertas neste horário">${[...v].map(([id, ts]) => `<option value="${id}">${nome(id)} · falta no ${ts.join(" e ")} turno</option>`).join("")}</optgroup>` : ""}${data.secoes.map((s) => [s, data.postos.filter((p) => p.secao === s.id && !usados.has(p.id) && postoAtivoEm(p, ui.dia))]).filter(([, l]) => l.length).map(([s, l]) => `<optgroup label="${esc(s.nome)}">${l.map((p) => `<option value="${p.id}">${nome(p.id)}</option>`).join("")}</optgroup>`).join("")}`;
}
const opcoesPosto = (sel = "") => data.secoes.map((s) => `<optgroup label="${esc(s.nome)}">${data.postos.filter((p) => p.secao === s.id && !p.apagado && (p.ativo !== false || p.id === sel))
  .map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.nome)}${p.sub ? " · " + esc(p.sub) : ""}${p.ativo === false ? " (excluído)" : ""}</option>`).join("")}</optgroup>`).join("");
function rotuloLotacao(g) {
  if (!g.lotacao) return "sem lotação";
  const p = postoPorId(g.lotacao.posto);
  const seg = g.lotacao.segmentos.map((s) => `${s.ini}–${s.fim}${s.tipo === "he" ? " (HE)" : ""}`).join(" + ");
  return `${p?.nome || "?"}${g.lotacao.funcao ? " · " + g.lotacao.funcao : ""} · ${seg}`;
}
const BADGE = { he: ["HE+", "he"], bh: ["BH+", "bh"], troca: ["TROCA", "troca"] };

// ---------- shell ----------
// Na folha, nome (coluna GM) e horário ficam em colunas separadas: cada GM precisa ter a mesma altura
// nas duas, senão um nome que quebra linha (ou um REQ embaixo) desencontra o horário.
// Nome comprido encolhe só o necessário para ficar numa linha; muito comprido, quebra em duas
function caberNomes(els) {
  els = [...els]; for (const e of els) { e.style.removeProperty("--nm"); e.classList.remove("duas"); }
  els.map((e) => (e.scrollWidth > e.clientWidth && e.clientWidth ? Math.floor((e.clientWidth / (e.scrollWidth + 1)) * 100) / 100 : 1))
    .forEach((k, i) => { if (k < 1) { els[i].style.setProperty("--nm", Math.max(k, 0.7)); els[i].classList.toggle("duas", k < 0.72); } });
  const ds = els.filter((e) => e.classList.contains("duas")); // em duas linhas, a palavra maior ainda precisa caber
  ds.map((e) => e.clientWidth / (e.scrollWidth + 1)).forEach((k, i) => { if (k < 0.98) ds[i].style.setProperty("--nm", Math.max(0.55, Math.floor(k * 80) / 100)); });
}
// No Quadro cada GM ocupa o quadradinho inteiro: a altura que sobra na célula é dividida entre eles
function preencherCelulas() {
  const tb = $("table.quadro:not(.padrao)"); if (!tb || !document.body.classList.contains("modo-folha")) return;
  caberNomes(tb.querySelectorAll(".chip .nm, .ver-pn"));
  const tds = [...tb.querySelectorAll("td[data-turno]")].map((td) => [td, [...td.children].filter((x) => x.matches(".chip, .rondas"))]).filter(([, l]) => l.length);
  for (const [, l] of tds) for (const x of l) x.style.minHeight = "";
  tds.map(([td, l]) => { const cs = [...td.children].filter((x) => x.offsetHeight && getComputedStyle(x).position !== "absolute"), livre = td.clientHeight - cs.reduce((n, x) => n + x.offsetHeight, 0); return cs.length === l.length && livre > 0 ? l.map((x) => x.offsetHeight + livre / l.length) : []; })
    .forEach((hs, i) => hs.forEach((v, j) => { tds[i][1][j].style.minHeight = v + "px"; }));
}
if (typeof window !== "undefined") window.addEventListener("resize", () => ["quadro", "ver"].includes(ui.view) && preencherCelulas());
function alinharFolha(raiz = document) {
  const prs = [];
  raiz.querySelectorAll(".pt td.gn").forEach((gn) => { const gh = gn.nextElementSibling; if (gh?.classList.contains("gh")) [...gn.children].forEach((x, i) => { const y = gh.children[i]; if (y) prs.push([x, y]); }); });
  for (const [x, y] of prs) x.style.minHeight = y.style.minHeight = "";
  caberNomes(raiz.querySelectorAll(".pt td.gn .nmf"));
  const hs = prs.map(([x, y]) => Math.max(x.offsetHeight, y.offsetHeight));
  prs.forEach(([x, y], i) => { x.style.minHeight = y.style.minHeight = hs[i] + "px"; });
}
// Frente (postos) e verso (viaturas, operações e afastamentos): cada lado cabe exatamente numa página.
// A letra é a maior que couber, igual em todo o lado; o espaço que sobra é dividido entre as linhas.
const PAPEIS = { a4: ["A4", 196, 282.5], oficio: ["216mm 330mm", 202, 315.5] };
function ajustarFolha() {
  const papel = document.querySelector(".papel.fl"); if (!papel) return;
  const [tam, L, A] = PAPEIS[data.config.papel] || PAPEIS.a4;
  let st = $("#fl-pagina"); if (!st) { st = document.createElement("style"); st.id = "fl-pagina"; document.body.append(st); }
  st.textContent = `@page { size: ${tam}; margin: 7mm; }`;
  papel.style.setProperty("--fl-w", L + "mm"); papel.style.setProperty("--fl-h", A + "mm");
  papel.parentElement.style.zoom = 1;
  for (const p of papel.querySelectorAll(".fl-p")) {
    const c = p.querySelector(".fl-c"), alt = p.clientHeight - 16; p.classList.remove("livre"); p.style.setProperty("--fl-pad", "0px");
    const cabe = (f) => { p.style.setProperty("--fl-f", f + "px"); alinharFolha(p); return c.offsetHeight <= alt && ![...p.querySelectorAll(".gh > div")].some((x) => x.scrollWidth > x.clientWidth + 1); };
    let a = 24, b = 40; // em quartos de pixel: de 6 a 10px
    if (!cabe(a / 4)) { p.classList.add("livre"); p.style.setProperty("--fl-f", "7px"); alinharFolha(p); continue; } // dia fora do comum: segue em outra página
    while (a < b) { const m = Math.ceil((a + b) / 2); if (cabe(m / 4)) a = m; else b = m - 1; }
    cabe(a / 4);
    const n = p.querySelectorAll(".pt tr").length || 1; let pad = Math.min(6, Math.floor(((alt - c.offsetHeight) / n / 2) * 10) / 10);
    for (; pad > 0; pad = Math.round((pad - 0.1) * 10) / 10) { p.style.setProperty("--fl-pad", pad + "px"); if (c.offsetHeight <= alt) break; }
    if (pad <= 0) p.style.setProperty("--fl-pad", "0px");
    // o que sobra na célula vira altura das linhas: a cor de HE preenche o quadradinho todo
    [...p.querySelectorAll(".pt td.gn")].map((gn) => { const l = [...gn.children], livre = gn.clientHeight - l.reduce((n, x) => n + x.offsetHeight, 0); return [gn, l, l.map((x) => x.offsetHeight + Math.max(0, livre - 0.5) / l.length)]; })
      .forEach(([gn, l, hs]) => l.forEach((x, i) => { x.style.minHeight = hs[i] + "px"; const y = gn.nextElementSibling?.children[i]; if (y) y.style.minHeight = hs[i] + "px"; }));
  }
  papel.parentElement.style.zoom = Math.min(1.35, papel.closest(".papel-wrap").clientWidth / (papel.offsetWidth + 2));
}
// impressa a folha, volta ao quadro (no celular a impressão ainda usa a tela, então fica o botão Voltar)
if (typeof window !== "undefined") window.addEventListener("afterprint", () => { if (ui.imprimindo && ui.view === "folha" && matchMedia("(pointer: fine)").matches) location.hash = ["ver", "g2", "frota"].includes(ui.imprimindo) ? ui.imprimindo : somenteLeitura() ? "ver" : "quadro"; ui.imprimindo = false; });
if (typeof window !== "undefined") { window.addEventListener("beforeprint", () => ui.view === "folha" && ajustarFolha()); window.addEventListener("resize", () => ui.view === "folha" && ajustarFolha()); }
// No Quadro (modo folha) o campo "Lançar" fica na barra da data; nas outras telas ele mora no topo e abre com "/"
function moverLancar(paraBarra) {
  const c = document.querySelector(".cmd"), dest = paraBarra ? document.querySelector("#formula.com-cmd") : null, topo = document.querySelector("header.app .ferr");
  if (!c || !topo || (paraBarra && !dest)) return;
  if (dest) dest.prepend(c); else if (!c.closest("header.app")) topo.before(c);
}
function render() {
  if (onde.semRender) return;
  if (!["ficha", "config"].includes(ui.view)) ui.deOnde = ui.view;
  const cmdFoco = document.activeElement?.id === "cmd"; moverLancar(false);
  document.querySelectorAll("[data-nav]").forEach((a) => a.setAttribute("aria-current", a.dataset.nav === ui.view ? "page" : "false"));
  if (SERVIDOR && (!ui.pronto || ui.vazio)) { $("#main").innerHTML = telaServidor(); $("#drawer").hidden = true; $("#veu").hidden = true; return; }
  if (!podeView(ui.view)) { ui.view = (P().views || VIEWS)[0]; ui.drawer = null; history.replaceState(null, "", "#" + ui.view); }
  limitarDia();
  document.querySelectorAll("header.app [data-nav]").forEach((a) => { a.hidden = !podeView(a.dataset.nav) || (a.dataset.nav === "folha" && !somenteLeitura()); });
  document.body.dataset.perfil = perfilAtual(); document.body.classList.toggle("so-ver", somenteLeitura()); document.body.classList.toggle("trancada", !somenteLeitura() && trancado()); document.body.classList.toggle("edita-frota", P().edita === "frota");
  desenharPerfil();
  if (ui.drawer?.so && !semOferta(ui.drawer.dia).some((x) => chaveVaga(x) === ui.drawer.so)) ui.drawer = null; // o próximo já foi chamado: fecha
  const main = $("#main");
  const html = { padroes: vPadroes, pendencias: vPendencias, ajustes: vAjustes, quadro: vQuadro, lancamentos: vLancamentos, mes: vMes, ficha: vFicha, folha: vFolha, frota: vFrota, ver: vVer, g2: vG2, inscricoes: vInscricoes }[ui.view]();
  const rm = main.querySelector("[data-rola]"), pm = rm && [rm.dataset.rola + ui.mes, rm.scrollTop, rm.scrollLeft];
  const lb = main.querySelector("#lf-busca"), q0 = lb?.value && onde.aba === ui.lanc?.aba ? lb.value : "", lbF = lb && document.activeElement === lb; onde.aba = ui.lanc?.aba;
  main.innerHTML = html;
  if (q0) { const n = main.querySelector("#lf-busca"); if (n) { n.value = q0; n.dispatchEvent(new Event("input", { bubbles: true })); if (lbF) n.focus(); } } // o nome buscado continua depois de excluir, mudar ou desfazer
  if (pm) { const n = main.querySelector("[data-rola]"); if (n && n.dataset.rola + ui.mes === pm[0]) { n.scrollTop = pm[1]; n.scrollLeft = pm[2]; } }
  { const t = main.querySelector(".ver-dias"), on = t?.querySelector(".on"); if (on) t.scrollLeft = on.offsetLeft - t.offsetLeft - (t.clientWidth - on.offsetWidth) / 2; }
  const dw = $("#drawer"), rola = dw.querySelector("[data-rola]"), ondeRola = rola && [rola.dataset.rola, rola.scrollTop];
  dw.innerHTML = ui.drawer ? vDrawer() : ""; dw.dataset.tipo = ui.drawer?.tipo || "";
  dw.hidden = !ui.drawer;
  if (ui.drawer?.tipo === "passo") { const k = ui.drawer.chave; if (onde.passo && k && onde.passo !== k && !semAnim()) dw.querySelector(".dw-body")?.animate([{ opacity: 0, transform: "translateX(26px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" }); onde.passo = k; } else onde.passo = "";
  if (ondeRola) { const n = dw.querySelector(`[data-rola="${ondeRola[0]}"]`); if (n) n.scrollTop = ondeRola[1]; }
  dw.querySelector("[data-foco]")?.focus({ preventScroll: true });
  $("#veu").hidden = !ui.drawer; if (ui.oque?.respondendo === "cobrir" && !ui.drawer && !onde.mudando) ui.oque.respondendo = false; // desistiu de cobrir
  $("#btn-desfazer").disabled = !desfazer.length; $("#btn-desfazer").title = desfazer.length ? `Desfazer: ${desfazer.at(-1).msg} (Ctrl+Z)` : "Nada para desfazer";
  if (SERVIDOR && ui.view === "ajustes") { carregarHistorico(); carregarAcessos(); }
  document.body.dataset.view = ui.view;
  document.body.classList.toggle("modo-folha", modoFolha());
  if (ui.view === "folha") ajustarFolha(); else if (["quadro", "ver"].includes(ui.view)) preencherCelulas();
  if (!soVer()) document.querySelectorAll("table.quadro .secao-btn[data-secao], table.quadro .posto-btn[data-posto]").forEach((x) => { // alça para arrastar e reordenar
    if (x.previousElementSibling?.classList.contains("alca")) return;
    const a = document.createElement("span"); a.className = "alca"; a.textContent = "⠿"; a.setAttribute("aria-hidden", "true");
    a.title = "Segure e arraste para mudar a ordem"; if (x.dataset.secao) a.dataset.secao = x.dataset.secao; else a.dataset.posto = x.dataset.posto;
    x.before(a);
  });
  desenharPlanilha();
  moverLancar(true); if (cmdFoco) $("#cmd").focus();
  const esc0 = $("#marca-escudo"); if (esc0 && data.config?.brasoes?.esq && !esc0.querySelector("img")) esc0.innerHTML = `<img src="${data.config.brasoes.esq}" alt="">`;
  const hdr = document.querySelector("header.app"); if (hdr) document.documentElement.style.setProperty("--hdr", hdr.offsetHeight + "px");
  if (modoFolha()) ajustarCongelar();
  document.body.classList.toggle("inteiro", modoInteira()); ajustarInteira(); desenharDica();
  if (ui.pop) desenharPop(); else fecharPop();
  animarTroca(main);
  if (ui.oque && !ui.oque.respondendo && ui.oque.view !== ui.view) fecharEfeito();
}
// Trocar de aba: a tela nova aparece suave. Trocar de dia: a escala entra pelo lado para onde se andou.

function animarTroca(main) {
  const v = onde.view, d = onde.dia; onde.view = ui.view; onde.dia = ui.dia;
  if ((v !== ui.view || d !== ui.dia || (ui.drawer && !onde.gaveta)) && Date.now() - (onde.aviso || 0) > 600) $("#toast").hidden = true; // aviso da tela anterior não fica sobrando
  onde.gaveta = !!ui.drawer; if (!v || semAnim() || !main.animate) return;
  if (v !== ui.view) { main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" }); return; }
  if (d === ui.dia || !["quadro", "ver", "folha"].includes(ui.view)) return;
  const x = ui.dia > d ? 22 : -22; for (const b of main.querySelectorAll("table.quadro > tbody, .folha")) b.animate([{ opacity: 0.2, transform: `translateX(${x}px)` }, { opacity: 1, transform: "none" }], { duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" });
}
// modo folha: a linha dos turnos fica parada logo abaixo da barra de cima (como "congelar painéis")
function ajustarCongelar() {
  const b = document.querySelector("main > .barra:first-child, .pad-fixo"), h = document.querySelector("header.app");
  // sem barra fixa (tela Escala), a linha dos turnos encosta no próprio topo
  const top = b ? (parseFloat(getComputedStyle(b).top) || 0) + b.offsetHeight : h && getComputedStyle(h).position === "sticky" ? h.offsetHeight : 0;
  document.documentElement.style.setProperty("--cong-top", top + "px");
}
if (typeof window !== "undefined") window.addEventListener("resize", () => { if (modoFolha()) ajustarCongelar(); if (ui.view === "quadro" && document.body.classList.contains("inteiro") !== modoInteira()) render(); else ajustarInteira(); });

let toastTimer;
function toast(msg, comDesfazer, extra) {
  if ($("#tranca") && !$("#tranca").hidden) return; // esperando a resposta sobre a escala finalizada
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>${comDesfazer && desfazer.length ? `<button data-act="desfazer">Desfazer</button>` : ""}${extra ? `<button data-act="${extra.act}">${esc(extra.t)}</button>` : ""}`;
  t.hidden = false;
  onde.aviso = Date.now(); clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 6000);
}

// ---------- QUADRO DO DIA ----------
// Em que coluna(s) cada serviço aparece, como no PDF: serviço de 8h ou mais é dividido no meio
// (06–18 → 06–12 | 12–18; 18–06 → 18–00 | 00–06); serviço curto fica só na coluna que mais ocupa.
const cachePartes = new WeakMap();
function partesVisuais(d) {
  if (cachePartes.has(d)) return cachePartes.get(d);
  if (d.posto && secaoOperacao(data, d.posto)) { // operação: o nome aparece em cada turno que ela pega, igual às vagas
    const ps = TURNOS.filter((x) => sobrepoe(d.ini, d.fim, x.ini, x.fim) >= 60).map((x) => ({ t: x, ini: x.ini, fim: x.fim }));
    if (ps.length) { ps[0].ini = d.ini; ps.at(-1).fim = d.fim; cachePartes.set(d, ps); return ps; }
  }
  const meio = Math.round((d.ini + d.fim) / 2 / 30) * 30;
  const pedacos = d.fim - d.ini >= 8 * 60 ? [[d.ini, meio], [meio, d.fim]] : [[d.ini, d.fim]];
  const partes = [];
  for (const [a, b] of pedacos) {
    let t = null, ov = 0;
    for (const x of TURNOS) { const o = sobrepoe(a, b, x.ini, x.fim); if (o > ov) { ov = o; t = x; } }
    t ||= a < TURNOS[0].ini ? TURNOS[0] : TURNOS[3];
    const ja = partes.find((p) => p.t === t);
    if (ja) ja.fim = b; else partes.push({ t, ini: a, fim: b });
  }
  cachePartes.set(d, partes);
  return partes;
}
const naColuna = (d, t) => partesVisuais(d).some((p) => p.t === t);
function textoCelula(d, t) {
  const pt = partesVisuais(d).find((p) => p.t === t);
  if (pt) return `${fmtHm(pt.ini)}/${fmtHm(pt.fim)}`;
  const idx = TURNOS.indexOf(t);
  const prev = TURNOS[idx - 1], next = TURNOS[idx + 1];
  const a = d.ini < t.ini && !(prev && sobrepoe(d.ini, d.fim, prev.ini, prev.fim) > 0) ? d.ini : Math.max(d.ini, t.ini);
  const b = d.fim > t.fim && !(next && sobrepoe(d.ini, d.fim, next.ini, next.fim) > 0) ? d.fim : Math.min(d.fim, t.fim);
  return `${fmtHm(a)}/${fmtHm(b)}`;
}
function chip(d, t, junto, u) {
  const g = gmPorId(d.gm);
  const [txt, cls] = BADGE[d.nat] || [];
  const extras = [];
  if (u) { extras.push(`<span class="he-num" title="${esc(u.cadeia.map(rotuloTrecho).join(" + "))}">${fmtHE(u.he)}</span>`); for (const x of u.resto) if (x.req && !x.fixa && x.req !== d.req) extras.push(`<span class="req">REQ ${esc(x.req)}</span>`); }
  else if (d.recorrente) extras.push(`<span class="he-num">HE+</span>`);
  else if (d.fixa) extras.push(`<span class="he-num">${fmtHE(d.fim - d.ini)}</span>`);
  else if (d.extensao) extras.push(`<span class="tag he">HE+</span>`);
  else if (txt) extras.push(`<span class="tag ${cls}">${txt}</span>`);
  if (d.remanejado) extras.push(`<span class="tag rem">REMANEJ.</span>`);
  const ultimo = partesVisuais(d).at(-1).t === t; // detalhes só na coluna onde o serviço termina
  for (const p of (d.partes || []).map((id) => data.ocorrencias.find((o) => o.id === id)).filter(Boolean)) { // onde o serviço foi cortado: na primeira ou na última coluna
    const fimP = intervalo(p.ini, p.fim)[1], antes = (d.ini - fimP) % 1440 === 0; if (antes ? partesVisuais(d)[0].t === t : ultimo) extras.push(`<span class="tag disp" title="${nomeTipo(p)} ${horaParte(p)}${motivoParte(p) ? ` · ${motivoParte(p)}` : ""}">${nomeTipo(p).toUpperCase()} ${antes ? `ATÉ ${p.fim}` : p.ini}</span>`); }
  if (d.bhDebito && ultimo) extras.push(`<span class="tag bhc">BH−${fmtHoras(d.bhDebito)}</span>`);
  if (d.req && !d.fixa) extras.push(`<span class="req">REQ ${esc(d.req)}</span>`);
  const reserva = postoPorId(d.posto)?.tipo === "reserva" ? "reserva" : "";
  const remj = d.remanejado || data.secoes.find((x) => x.id === postoPorId(d.posto)?.secao)?.operacao ? "remj" : "";
  return `<button class="chip ${cls || ""} ${reserva} ${remj} ${d.conflito ? "conflito" : ""} ${d.alterado && ultimo ? "alterado" : ""}" data-act="card" data-des="${d.id}"${u ? ` data-trechos="${u.resto.map((x) => x.id).join(",")}"${u.direto ? ` data-direto="1"` : ""}` : ""} title="Clique para mudar horário, REQ, observação ou trocar o GM">
    <span class="nm">${esc(g?.nome)}${tagPapel(d.gm, d.posto)}</span>${d.funcao && (emVtr(d.posto) || !ICO_FUNCAO[d.funcao]) ? `<span class="fn${ICO_FUNCAO[d.funcao] ? " fn-ico" : ""}" title="${esc(d.funcao)} · botão direito › Função para mudar">${ICO_FUNCAO[d.funcao] || esc(d.funcao.slice(0, 3).toUpperCase())}</span>${ICO_FUNCAO[d.funcao] && emVtr(d.posto) ? `<span class="fn-letra ${d.funcao === "Motorista" ? "mot" : ""}" aria-hidden="true">${d.funcao[0]}</span>` : ""}` : ""}
    <span class="hr" ${junto ? `data-junto="${junto.he.id}"` : ""}>${u ? u.hr : junto ? `${textoCelula(d, t).split("/")[0]}/${fmtHm(junto.he.fim)}` : textoCelula(d, t)}</span>${(() => { const n = d.nat === "he" || u ? 0 : numeroHeNaColuna(d, t, junto, [...(ui.desMap?.values() || [])]); return n ? `<span class="he-num" title="${fmtHoras(n)} de hora extra fixa">${fmtHE(n)}</span>` : ""; })()}${extras.join("")}${d.obs && ultimo ? `<span class="obs" title="${esc(d.obs)}">${esc(d.obs.length > 34 ? d.obs.slice(0, 33) + "…" : d.obs)}</span>` : ""}</button>`;
}
function painelAvisos() {
  const as = avisosDoDia(ui.dia), novos = as.filter((o) => !avisoLido(o, ui.dia)), lidos = as.filter((o) => avisoLido(o, ui.dia));
  if (!as.length) return "";
  return `${novos.map((o) => `<section class="aviso-dia" role="note"><span class="av-ico" aria-hidden="true">📌</span><div><b>Aviso${o.ate && o.ate !== o.de ? ` · ${ddmm(o.de)} a ${ddmm(o.ate)}` : ""}</b><p>${esc(o.texto).replace(/\n/g, "<br>")}</p></div>
      <button class="btn" data-act="av-lido" data-id="${o.id}">Marcar como lido</button></section>`).join("")}
    ${lidos.length ? `<p class="av-lidos"><button class="link" data-act="av-ver-lidos">${ui.verLidos ? "esconder" : `${lidos.length} aviso${lidos.length === 1 ? "" : "s"} lido${lidos.length === 1 ? "" : "s"} neste dia`}</button></p>
      ${ui.verLidos ? lidos.map((o) => `<section class="aviso-dia lido"><div><p>${esc(o.texto).replace(/\n/g, "<br>")}</p></div><button class="link" data-act="av-naolido" data-id="${o.id}">marcar como não lido</button></section>`).join("") : ""}` : ""}`;
}
// Viatura: dupla com horários diferentes no mesmo turno (ex.: um 07–19 e o outro 06–18) — só aviso na tela
function horarioNoPosto(cd, posto, gm) { const ds = cd.designacoes.filter((d) => d.posto === posto && d.gm === gm); return ds.length ? [Math.min(...ds.map((d) => d.ini)), Math.max(...ds.map((d) => d.fim))] : null; }
function duplaDesigual(cd, p, t) {
  if (p.tipo !== "vtr") return null;
  const gms = [...new Set(cd.designacoes.filter((d) => d.posto === p.id && naColuna(d, t)).map((d) => d.gm))];
  if (gms.length < 2) return null;
  const hs = gms.map((g) => [g, horarioNoPosto(cd, p.id, g)]), dif = new Set(hs.map(([, h]) => h.join("-")));
  return dif.size > 1 ? hs.map(([g, h]) => `${nomeGm(g)} ${fmtHm(h[0])}–${fmtHm(h[1])}`).join(" · ") : null;
}
// Viatura com gente escalada, mas sem ninguém como motorista naquele turno
function semMotorista(cd) {
  const r = [];
  for (const p of data.postos) {
    if (p.tipo !== "vtr" || p.ativo === false || cd.fa.some((o) => o.posto === p.id)) continue;
    const ts = TURNOS.filter((t) => { const aqui = cd.designacoes.filter((d) => d.posto === p.id && naColuna(d, t)); return aqui.some((d) => d.funcao === "Patrulheiro") && !aqui.some((d) => d.funcao === "Motorista"); }); // só quando há patrulheiro e falta o motorista
    if (ts.length) r.push({ p, turnos: ts.map((t) => t.id) });
  }
  return r;
}
// No celular o quadro mostra só o dia ou só a noite (duas colunas legíveis), em vez da folha inteira encolhida
const TURNO_NOITE = ["t4", "t1"];
function mostrarPeriodo(turno) { if (celular() && turno) ui.celPer = TURNO_NOITE.includes(turno) ? "noite" : "dia"; }
function vQuadro() {
  const cp = celular() ? (ui.celPer ||= ui.dia === hojeBase() && new Date().getHours() >= 19 || ui.dia === somaDias(hojeBase(), -1) && new Date().getHours() < 7 ? "noite" : "dia") : "", nC = cp ? 2 : 4;
  const cd = calcularDia(data, ui.dia);
  ui.desMap = new Map(cd.designacoes.map((d) => [d.id, d]));
  const amanha = somaDias(ui.dia, 1);



  const faPostos = new Map(cd.fa.map((o) => [o.posto, o]));
  let linhas = "";
  for (const s of data.secoes) {
    if (!opNoDia(s, ui.dia)) continue;
    const postos = data.postos.filter((p) => p.secao === s.id && postoDoDia(p, ui.dia));
    let corpo = "";
    let nLinha = 0;
    for (const p of postos) {
      const furosP = cd.furos.filter((f) => f.posto === p.id);
      if (ui.soFuros && !furosP.length) continue;
      const desP = cd.designacoes.filter((d) => d.posto === p.id);
      if (faPostos.get(p.id)?.oculto && !desP.length) continue; // fechado e ocultado: só aparece na linha "ocultos"
      const naoHoje = p.dias && !p.dias.includes(diaSemana(ui.dia));
      let cels;
      if (faPostos.has(p.id)) {
        const o = faPostos.get(p.id);
        const voltaram = desP.filter((d) => d.ficaNaFA);
        cels = `<td colspan="${nC}" class="fa-cel"><button class="link" data-act="pop-posto" data-posto="${p.id}">${o.tipo === "FA" ? "Viatura em manutenção (FA)" : "Posto fechado"}${o.ate && o.ate !== o.de ? ` até ${ddmm(o.ate)}` : " neste dia"}</button>${o.obs ? " · " + esc(o.obs) : ""}${voltaram.length ? ` — guarnição mantida no posto: <span class="fa-guarn">${voltaram.map((d) => chip(d, TURNOS.find((t) => naColuna(d, t)) || TURNOS[0])).join("")}</span>` : " — quem estava aqui foi para <b>À disposição</b>"}</td>`;
      } else {
        cels = TURNOS.map((t) => {
          const aqui = desP.filter((d) => naColuna(d, t)).sort((a, b) => a.ini - b.ini);
          const furo = furosP.find((f) => f.turno === t.id);
          const ajV = cd.ajustesPosto.get(p.id)?.vagas, gmsAqui = new Set(aqui.map((d) => d.gm)).size, doPer = PERIODOS.find(([, ts]) => ts.includes(t.id))[1].join(",");
          const soUm = p.tipo === "vtr" && furo?.tem === 1, liberada = p.tipo === "vtr" && !furo && gmsAqui === 1 && ajV?.obs === "vaga dispensada" && !podeUmGm(p, nomeNoDia(p, cd));
          const { mostrar: m0, junto } = juntarHeFixa(aqui, t, cd.designacoes), { mostrar, uniao } = unirTrechos(m0, junto, t, cd.designacoes);
          let h = mostrar.map((d) => chip(d, t, junto.get(d), uniao.get(d))).join("");
          const of = ofertaDaVaga(p.id, t.id, ui.dia), hx = furo && trechoFuro(cd.furos, p.id, t.id), hTxt = hx ? `${fmtHm(hx[0])} às ${fmtHm(hx[1])}` : "";
          if (of && furo) h += `<button class="furo oferecida" data-act="oferta-abrir" data-id="${of.id}" title="Clique para marcar quem confirmou"><span><b>⏳ HE oferecida:</b> ${esc(aguardando(of).map((g) => nomeGm(g.gm)).join(", ") || `${of.gms.length} GMs`)}</span> <small>${of.ini}–${of.fim} · aguardando</small></button>`;
          else if (furo) h += `<button class="furo g${gravidade(p, furo.tem)} ${soUm ? "um-gm" : ""}" data-act="pop-add" data-posto="${p.id}" data-turno="${t.id}">${soUm ? "⚠ Só 1 GM na viatura" : hTxt ? `Cobrir ${hTxt}` : "Cobrir"} · falta ${furo.faltam}${hTxt ? "" : p.reforco ? ` · ${p.reforco.ini}–${p.reforco.fim}` : ""}</button>${soUm && !soVer() ? `<button class="deixar-um" data-act="pend-semgm" data-posto="${p.id}" data-turnos="${doPer}" data-dia="${ui.dia}" title="A viatura sai com 1 GM neste dia, sem contar como falta">deixar com 1</button>` : ""}`;
          else if (liberada) h += `<${soVer() ? "span" : "button"} class="um-ok" data-act="posto-vagas-reset" data-oc="${ajV.id}" title="Liberada para sair com 1 GM neste dia. Clique para voltar a pedir a dupla">1 GM · liberada</${soVer() ? "span" : "button"}>`;
          if (!aqui.length && !furo) h = p.rondas ? `<span class="rondas">VTR/RONDAS FREQUENTES</span>` : naoHoje && p.vagas ? `<span class="vazio">não funciona hoje</span>` : "";
          if (of && !furo && aguardando(of).length) h += `<button class="oferta-pend" data-act="oferta-abrir" data-id="${of.id}" title="Clique para marcar quem confirmou"><b>⏳ HE oferecida:</b> ${esc(aguardando(of).map((g) => nomeGm(g.gm)).join(", "))} <small>${of.ini}–${of.fim} · aguardando</small></button>`;
          if (!furo) h += `<button class="add" data-act="pop-add" data-posto="${p.id}" data-turno="${t.id}" aria-label="Pôr GM em ${esc(p.nome)}, ${t.nome}">+ pôr GM</button>`;
          if (p.tipo === "vtr" && aqui.some((d) => d.funcao === "Patrulheiro") && !aqui.some((d) => d.funcao === "Motorista")) h += `<span class="sem-mot" title="Ninguém como motorista neste turno · botão direito no GM › Função">sem motorista</span>`;
          const dd = duplaDesigual(cd, p, t); if (dd) h += `<span class="sem-mot dif-h" title="${esc(dd)}">horários diferentes</span>`;
          // no modo folha, os avisos viram um triângulo no canto da célula (como comentário de planilha)
          const avs = [furo ? `${soUm ? "Viatura com 1 GM só" : "Vaga sem GM"}${hTxt ? ` das ${hTxt}` : ""}: falta ${furo.faltam} (digite um nome ou clique em Cobrir)` : "", of && aguardando(of).length ? `HE oferecida, aguardando: ${aguardando(of).map((g) => nomeGm(g.gm)).join(", ")}` : "",
            p.tipo === "vtr" && aqui.some((d) => d.funcao === "Patrulheiro") && !aqui.some((d) => d.funcao === "Motorista") ? "Sem motorista neste turno" : "", dd ? `Horários diferentes: ${dd}` : ""].filter(Boolean);
          const disp = !aqui.length && !furo && ajV?.obs === "vaga dispensada" && (ajV.vagas?.[t.id] || 0) < (p.vagas?.[t.id] || 0);
          const alt = celulaAlterada(cd, p.id, t);
          if (alt) avs.push("Mudou depois que a escala foi finalizada");
          const cls = [t.id === "t2" || t.id === "t3" ? "dia" : "noite", t.id === "t4" ? "div-noite" : "", avs.length ? "tem-av" : "", furo ? `av-furo av-g${gravidade(p, furo.tem)}` : "", of && aguardando(of).length ? "av-of" : "", disp ? "dispensada" : "", alt ? "alterada" : ""].filter(Boolean).join(" ");
          return `<td class="${cls}" data-posto="${p.id}" data-turno="${t.id}" tabindex="-1"${avs.length ? ` data-av="${esc(avs.join(" · "))}"` : ""}${disp ? ` title="Vaga dispensada neste dia"` : ""}>${h}</td>`;
        }).join("");
      }
      const aj = cd.ajustesPosto.get(p.id) || {};
      const ninguem = !p.rondas && !faPostos.has(p.id) && !cd.designacoes.some((d) => d.posto === p.id);
      corpo += `<tr class="${s.grupamento ? "em-grupo" : ""} ${s.operacao ? "em-op" : ""} ${ninguem ? "ninguem" : ""} ${nLinha++ % 2 ? "alt" : ""} tipo-${p.tipo || "posto"}"><th scope="row" class="posto${(() => { const fv = viaturaNaFrota(numeroDe(nomeNoDia(p, cd))); return fv && fv.situacao !== "QAP" && !faPostos.has(p.id) ? " fa-log" : ""; })()}"><button class="posto-btn" data-act="pop-posto" data-posto="${p.id}" title="Clique para mudar este ${ehViatura(p) ? "viatura" : "posto"}">
        <span class="pn">${iconePosto(p)}${nomeCel(esc(nomeNoDia(p, cd)))}</span>${subNoDia(p, cd) ? `<span class="ps ${aj.area ? "dia" : ""}">${esc(subNoDia(p, cd))}</span>` : ""}${p.so ? `<span class="tag rem">só neste dia</span>` : ""}${obsNoDia(p) ? `<span class="po">(${esc(obsNoDia(p))})</span>` : ""}
        ${aj.vagas ? `<span class="tag rem" title="Clique no nome para voltar ao normal">${aj.vagas.obs === "vaga dispensada" ? "vaga dispensada hoje" : "vagas do dia alteradas"}</span>` : ""}${(() => { const fv = viaturaNaFrota(numeroDe(nomeNoDia(p, cd))); if (!fv || fv.situacao === "QAP" || faPostos.has(p.id)) return ""; const alt = (data.frota || []).filter((x) => x.situacao === "QAP" && x.modelo === fv.modelo && !guarnicaoNaEscala(x.prefixo, cd)).map((x) => x.prefixo); return `<span class="tag fa-log" title="A logística marcou a ${esc(fv.prefixo)} como ${SIT[fv.situacao][0]}.${alt.length ? ` Livres do mesmo modelo: ${alt.join(", ")}.` : ""} Botão direito › Usar outra viatura hoje.">logística: ${fv.situacao === "FAP" ? "FA perm." : "FA"}</span>`; })()}${ninguem ? `<span class="tag vazio" title="Ninguém escalado neste dia. Botão direito: excluir ou mudar as vagas.">ninguém escalado</span>` : ""}<span class="lapis" aria-hidden="true">✎</span></button></th>${cels}</tr>`;
    }
    const vazioGrupo = s.grupamento && !cd.designacoes.some((d) => postos.some((p) => p.id === d.posto));
    if (vazioGrupo) continue; // grupamento sem ninguém escalado no dia não aparece
    if (s.operacao && (corpo || !ui.soFuros)) { linhas += `<tr class="secao operacao" id="op-${s.id}"><th colspan="${nC + 1}" scope="rowgroup"><span class="op-f"><button class="secao-btn" data-act="op-editar" data-secao="${s.id}" title="Clique para editar a operação · arraste para mudar de lugar"><span class="op-selo">OPERAÇÃO</span> ${esc(s.nome)} <span class="lapis" aria-hidden="true">✎</span></button><span class="op-info">${esc(infoOp(s.operacao))}</span>${selosOp(s, ui.dia, cd)}${soVer() ? "" : `<button class="link add-sec" data-act="op-editar" data-secao="${s.id}">+ equipe / viatura</button>`}</span></th></tr>${corpo}`; continue; }
    if (corpo || !ui.soFuros) { const ct = contagemSecao(cd, postos.filter((p) => !faPostos.get(p.id)?.oculto));
      linhas += `<tr class="secao ${s.grupamento ? "grupo" : ""}"><th scope="rowgroup" class="sec-nome"><button class="secao-btn" data-act="secao-nome" data-secao="${s.id}" title="Clique para renomear · botão direito: mais opções">${esc(s.nome)}</button></th>${TURNOS.map((t) => { const c = ct[t.id]; return `<td class="sec-cont ${t.id === "t4" ? "div-noite" : ""} ${c.f ? "falta" : ""}" title="${c.n} escalado(s)${c.f ? `, falta ${c.f}` : ""} em ${t.nome.toLowerCase()}">${c.n + c.f ? `${c.n}/${c.n + c.f}` : "—"}</td>`; }).join("")}</tr>${corpo}`; continue; }
    if (corpo || !ui.soFuros) linhas += `<tr class="secao ${s.grupamento ? "grupo" : ""}"><th colspan="${nC + 1}" scope="rowgroup"><button class="secao-btn" data-act="secao-nome" data-secao="${s.id}" title="Clique para renomear · botão direito: mais opções">${s.grupamento ? ICONES.grupo : ""}${esc(s.nome)} <span class="lapis" aria-hidden="true">✎</span></button>${s.grupamento ? `<span class="selo-grupo">GRUPAMENTO</span>` : ""}<button class="link add-sec" data-act="pad-novo" data-secao="${s.id}">+ posto/viatura</button></th></tr>${corpo}`;
  }

  // efetivo fora da escala
  const grupos = {};
  for (const a of cd.afastados) if (!a.trabalha) (grupos[a.tipo] ||= []).push(a);
  const disp = cd.disposicao.length ? `<section class="disposicao" title="Sem posto neste dia (viatura parada ou posto fechado). Clique no nome para mandar a uma vaga, ou arraste até o posto."><h3>À disposição <span class="n">${new Set(cd.disposicao.map((d) => d.gm)).size}</span></h3><div class="chips">
    ${[...new Set(cd.disposicao.map((d) => d.gm))].map((id) => { const ds = cd.disposicao.filter((x) => x.gm === id), d = ds.find((x) => x.nat !== "he") || ds[0], he = ds.filter((x) => x.nat === "he").reduce((t, x) => t + x.fim - x.ini, 0), or = postoPorId(d.postoOriginal);
      return `<button class="chip" data-act="disp-mandar" data-des="${d.id}" title="${esc(`Estava em ${or?.nome || "outro posto"}${or?.ativo === false ? " (excluída)" : ""}`)} · clique para mandar a uma vaga, ou arraste até o posto"><span class="nm">${esc(nomeGm(id))}</span><span class="hr">${fmtHm(Math.min(...ds.map((x) => x.ini)))}/${fmtHm(Math.max(...ds.map((x) => x.fim)))}</span>${he ? `<span class="tag he" title="Hora extra sem posto: mande para uma vaga ou desfaça pelo botão direito">HE ${fmtHoras(he)}</span>` : ""}</button>`; }).join("")}
    </div></section>` : "";

  const topo = `
  <div class="barra">
    <div class="datas">
      <button class="ic" data-act="dia" data-n="-1" aria-label="Dia anterior">‹</button>
      <span class="dt"><span class="dt-t" aria-hidden="true">${SEMANA[diaSemana(ui.dia)].slice(0, 3).toLowerCase()} ${ddmm(ui.dia)}</span><input type="date" id="q-dia" value="${ui.dia}" aria-label="Data do serviço"></span>
      <button class="ic" data-act="dia" data-n="1" aria-label="Próximo dia">›</button>${ui.dia === hojeBase() ? "" : `<button class="btn bt-hoje" data-act="ir-hoje" title="Voltar para hoje, ${ddmm(hojeBase())}">Hoje</button>`}
      <span class="selo-dia" title="Mudanças aqui valem só para este dia">Escala do dia</span><div class="periodo" title="Das 07h de ${ddmm(ui.dia)} às 07h de ${ddmm(amanha)}"><b>${SEMANA[diaSemana(ui.dia)]}</b></div>
    </div>
    ${`<div class="formula ${somenteLeitura() ? "" : "com-cmd"}" id="formula"><span id="formula-txt" aria-live="polite">${somenteLeitura() ? "Clique numa célula para ver os detalhes" : ""}</span></div>`}
    ${somenteLeitura() ? `<button class="btn bt-imp" data-act="imprimir-folha" title="Imprimir ou salvar em PDF a folha deste dia (Ctrl+P)">🖨 Imprimir</button>` : ""}
    ${cp ? `<div class="cel-per" role="group" aria-label="Período">${[["dia", "Dia"], ["noite", "Noite"]].map(([k, t]) => { const f = cd.furos.filter((x) => TURNO_NOITE.includes(x.turno) === (k === "noite")).length; return `<button data-act="cel-per" data-p="${k}" class="${cp === k ? "on" : ""}" aria-pressed="${cp === k}">${t}${f ? ` <b>${f}</b>` : ""}</button>`; }).join("")}</div>` : ""}
    ${faixaPontos()}
  </div>
  ${painelPlano()}
  ${(() => { const oc = cd.fa.filter((o) => o.oculto && !cd.designacoes.some((d) => d.posto === o.posto)); return oc.length ? `<p class="ocultos">Ocultos hoje (não saem na escala nem na folha): ${oc.map((o) => `<button class="link" data-act="pop-posto" data-posto="${o.posto}" title="Clique para mostrar de novo ou reabrir">${esc(postoPorId(o.posto)?.nome || "")} <span class="meta">(${o.tipo === "FA" ? "FA" : "fechado"})</span></button>`).join(", ")}</p>` : ""; })()}
  ${(() => { const rs = reservadasNoDia(ui.dia); return rs.length ? `<p class="ocultos reservadas">${rs.length ? `Viaturas reservadas hoje: ${rs.map(({ v, r }) => `<b>${esc(v.prefixo)}</b> <span class="meta">(${esc(r.motivo || "sem motivo")})</span>`).join(", ")}` : ""} ${soVer() ? "" : `<button class="link" data-act="rv-abrir">${rs.length ? "+ reservar outra" : "Reservar viatura…"}</button>`}</p>` : ""; })()}
  ${painelAvisos()}
  ${faixaOps(cd)}
  ${disp}`;
  if (modoInteira()) return topo + vInteira(cd);
  return topo + `
  <div class="folha-zoom" style="zoom:${zoomFolha()};--z:${zoomFolha()};--letra:${letraFolha()}"><article class="papel papel-ed">${cabecalhoFolha(cd, true)}
    ${avisosDoDia(ui.dia).filter((o) => o.folha).map((o) => `<p class="pt-aviso"><b>OBSERVAÇÃO:</b> ${esc(o.texto).replace(/\n/g, "<br>")}</p>`).join("")}
  <div class="tabela-wrap"><table class="quadro ${cp && `cel-${cp}`}">
    <colgroup><col class="c-posto"><col><col><col><col></colgroup>
    <thead><tr><th scope="col">POSTO</th>${TURNOS.map((t) => `<th scope="col" data-turno="${t.id}" class="${t.id === "t2" || t.id === "t3" ? "dia" : "noite"} ${t.id === "t4" ? "div-noite" : ""}">${t.nome}<small>${fmtHm(t.ini)}–${fmtHm(t.fim)}</small></th>`).join("")}</tr></thead>
    <tbody>${linhas || `<tr><td colspan="${nC + 1}" class="vazio-geral">Nenhum furo neste dia.</td></tr>`}</tbody>
    ${rodapeTotais(cd)}
  </table></div>
  ${afastadosFolha(cd)}</article></div>`;
}

// ---------- DRAWER ----------
function vDrawer() {
  const d = ui.drawer;
  if (d.tipo === "passo") return drawerPasso(d);
  if (d.tipo === "lote") return drawerLote(d);
  if (d.tipo === "msgs") return drawerMsgs();
  if (d.tipo === "cabec") return drawerCabec(d);
  if (d.tipo === "mudou") return drawerMudou(d);
  if (d.tipo === "mtroca") return drawerTroca(d);
  if (d.tipo === "mudadia") return drawerMudaDia(d);
  if (d.tipo === "gm") return drawerGm(d);
  if (d.tipo === "finalizar") return drawerFinalizar(d);
  if (d.tipo === "mini") return drawerMini(d);
  if (d.tipo === "senha") return drawerSenha(d);
  if (d.tipo === "inscver") return `<div class="dw-head"><h2>Painel dos GMs</h2><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div><iframe id="in-quadro" title="Painel dos GMs"></iframe>`;
  if (d.tipo === "gmnovo") return drawerGmNovo(d);
  if (d.tipo === "resetdia") return drawerResetDia(d);
  if (d.tipo === "hab") return drawerHab(d);
  if (d.tipo === "operacao") return drawerOperacao(d);
  if (d.tipo === "excluidos") return drawerExcluidos(d);
  if (d.tipo === "folgasmud") return drawerFolgasMud();
  return "";
}
// ---------- OPERAÇÕES (seção anexa à escala) ----------
// Uma operação é uma seção com período e horário próprios; cada equipe é um posto (viatura da frota, viatura nova ou equipe a pé)
// que só existe nesses dias. O efetivo vem da escala do dia (remanejado no horário da operação), de HE, BH+ ou troca.
const ehMoto = (modelo) => /XRE|NX|MOTO|CG|BROS|TITAN/i.test(modelo || "");
function vagaDoReforco(ini, fim, n) { // reforço = uma vaga só, no turno em que ele mais cai
  const [a, b] = intervalo(ini, fim), v = {}; let melhor = null, m = -1;
  for (const t of TURNOS) { v[t.id] = 0; const x = sobrepoe(a, b, t.ini, t.fim); if (x > m) { m = x; melhor = t.id; } }
  v[melhor] = n; return v;
}
function vagasDoHorario(ini, fim, n) {
  const [a, b] = intervalo(ini, fim), v = {};
  const q = TURNOS.map((t) => [t.id, sobrepoe(a, b, t.ini, t.fim)]), maior = Math.max(...q.map((x) => x[1]));
  for (const [t, m] of q) v[t] = m >= 60 || (maior < 60 && m && m === maior && !Object.values(v).some(Boolean)) ? n : 0; // operação curta (12:30–13:30) também pede gente
  return v;
}
// Viatura da escala levada para a operação: quem está nela no horário da operação, em cada dia
function guarnicaoNaOperacao(postoId, dia, ini, fim) {
  const [a, b] = intervalo(ini, fim);
  return calcularDia(data, dia).designacoes.filter((x) => x.posto === postoId && x.nat !== "he" && x.nat !== "bh" && sobrepoe(x.ini, x.fim, a, b) > 0);
}
// posto da escala com esse número que tem gente no horário da operação (a NOITE VTR 1319, não a VTR 1319 do dia)
function postoDaEscalaNaOp(num, dia, ini, fim) {
  if (!num) return null;
  const cd = calcularDia(data, dia), cands = data.postos.filter((p) => p.ativo !== false && !secaoOperacao(data, p.id) && numeroDe(nomeNoDia(p, cd)) === String(num) && cd.designacoes.some((x) => x.posto === p.id));
  return cands.find((p) => guarnicaoNaOperacao(p.id, dia, ini, fim).length) || cands[0] || null;
}
function diasDaOperacao(de, ate) { const r = []; for (let d = de; d <= ate && r.length < 62; d = somaDias(d, 1)) r.push(d); return r; }
// Só o que interessa na escala do dia: horário primeiro; as datas só quando dura mais de um dia
const infoOp = (o) => [`${o.ini} às ${o.fim}`, o.de !== o.ate ? `de ${ddmm(o.de)} a ${ddmm(o.ate)}` : "", o.local, o.obs].filter(Boolean).join(" · ");
const deInscricao = (s) => (data.inscricoes || []).some((x) => x.secao === s.id); // seção criada pela página de inscrições
const opsDoDia = (dia) => data.secoes.filter((s) => s.operacao && opNoDia(s, dia));
function contaOp(s, cd) { // GMs lançados e quantos a operação pede no dia
  let n = 0, falta = 0;
  for (const p of data.postos) if (p.secao === s.id && postoDoDia(p, cd.dia)) { n += new Set(cd.designacoes.filter((d) => d.posto === p.id).map((d) => d.gm)).size; falta += Math.max(0, ...cd.furos.filter((f) => f.posto === p.id).map((f) => f.faltam)); }
  return { n, falta, total: n + falta };
}
function faixaOps(cd) { // aviso no topo do dia: a operação costuma ficar lá embaixo na folha
  const l = opsDoDia(cd.dia); if (!l.length) return "";
  return `<div class="ops-dia">${l.map((s) => { const c = contaOp(s, cd); return `<button data-act="op-ver" data-secao="${s.id}" title="Mostrar a operação na escala"><span class="op-selo">OPERAÇÃO</span><b>${esc(s.nome)}</b><span>${esc(infoOp({ ...s.operacao, obs: "" }))}</span>${c.falta ? `<span class="op-tem falta">${c.falta === 1 ? "falta 1 GM" : `faltam ${c.falta} GMs`}</span>` : c.n ? `<span class="op-tem">✓ equipe completa</span>` : ""}</button>`; }).join("")}</div>`;
}
// PAPEL NA OPERAÇÃO: etiqueta livre ao lado do nome (comandante, segurança…). Fica na operação: operacao.papeis = { gm: "COMANDANTE" }
const PAPEIS_OP = ["COMANDANTE", "SEGURANÇA", "PATRULHA", "ABORDAGEM", "TRÂNSITO", "RÁDIO", "APOIO"];
const papeisDe = (posto) => secaoOperacao(data, posto)?.operacao.papeis || {};
const papelOp = (gm, posto) => (posto && papeisDe(posto)[gm]) || "";
const tagPapel = (gm, posto) => { const t = papelOp(gm, posto); return t ? ` <i class="papel-op" title="Papel na operação">${esc(t)}</i>` : ""; };
const listaPapeis = () => [...new Set([...PAPEIS_OP, ...data.secoes.flatMap((s) => Object.values(s.operacao?.papeis || {}))])];
const limpaPapel = (t) => String(t || "").trim().replace(/\s+/g, " ").toUpperCase().slice(0, 20);
function gmsDaOperacao(s, ocs) { const ps = new Set(data.postos.filter((p) => p.secao === s.id).map((p) => p.id)); return new Set(ocs.filter((o) => o.gm && ps.has(o.posto) && ["HE", "BH_MAIS", "REMANEJ"].includes(o.tipo)).map((o) => o.gm)); }
// quem sai da operação deixa o papel; se foi só trocado por outro GM, o papel passa para quem entrou
function arrumarPapeis(ocsAntes) {
  for (const s of data.secoes) { const pp = s.operacao?.papeis; if (!pp) continue;
    const era = gmsDaOperacao(s, ocsAntes), e = gmsDaOperacao(s, data.ocorrencias), sai = [...era].filter((g) => !e.has(g)), vem = [...e].filter((g) => !era.has(g));
    if (sai.length === 1 && vem.length === 1 && pp[sai[0]] && !pp[vem[0]]) pp[vem[0]] = pp[sai[0]];
    for (const g of sai) delete pp[g]; if (!Object.keys(pp).length) delete s.operacao.papeis; }
}
function porPapel(s, gm, papel) { const o = s.operacao, pp = { ...(o.papeis || {}) }; if (papel) pp[gm] = papel; else delete pp[gm]; if (Object.keys(pp).length) o.papeis = pp; else delete o.papeis; }
function itensPapel(d) {
  const s = secaoOperacao(data, d.posto); if (!s) return []; const at = papelOp(d.gm, d.posto), i = (t, p) => ({ t: `${at === p ? "✓ " : ""}${t}`, act: "op-papel", d: { secao: s.id, gm: d.gm, papel: p } });
  return [{ t: `Papel na operação${at ? ` (${at.toLowerCase()})` : ""}`, sub: [...listaPapeis().map((x) => i(x[0] + x.slice(1).toLowerCase(), x)), { sep: true }, { t: "Escrever outro…", act: "op-papel-outro", d: { secao: s.id, gm: d.gm } }, i("Sem papel", "")] }];
}
const nVagas = (p) => Math.max(0, ...Object.values(p.vagas || {}));
// Onde a viatura já está nesse dia: outra operação ou a escala normal
function usoDaViatura(pref, f, secao) {
  const dia = f.de || ui.dia, cd = calcularDia(data, dia);
  const op = data.postos.find((p) => p.ativo !== false && p.secao !== secao && secaoOperacao(data, p.id) && postoDoDia(p, dia) && numeroDe(nomeNoDia(p, cd)) === String(pref)); if (op) return { op: secaoOperacao(data, op.id).nome };
  const p = postoDaEscalaNaOp(pref, dia, f.ini || "19:00", f.fim || "03:00"); return p ? { posto: p } : null;
}
function abrirOperacao(secao, copia) {
  const s = data.secoes.find((x) => x.id === secao), o = s?.operacao || {}, ps = s ? data.postos.filter((p) => p.secao === s.id && p.ativo !== false) : [];
  const eq = ps.map((p) => ({ id: copia ? "" : p.id, nome: p.nome, tipo: p.tipo || "posto", n: nVagas(p), insc: !copia && !nVagas(p) })), dia = copia ? somaDias(o.ate, 1) : o.de || ui.dia;
  ui.drawer = { tipo: "operacao", secao: copia ? "" : secao || "", eq, fora: [], papeis: copia ? {} : { ...(o.papeis || {}) }, precisa: (o.precisa || []).map((x) => ({ ...x })),
    f: { nome: s?.nome || "", local: o.local || "", de: dia, ate: copia ? dia : o.ate || dia, ini: o.ini || "19:00", fim: o.fim || "03:00", obs: o.obs || "" } };
  render(); if (!s) $("#op-nome")?.focus();
}
function equipesOp(d) {
  const f = d.f, ocs = data.ocorrencias;
  return d.eq.map((n, i) => { const g = n.usoPosto ? guarnicaoNaOperacao(n.usoPosto, f.de || ui.dia, f.ini, f.fim) : [], tem = n.id ? [...new Set(ocs.filter((o) => o.posto === n.id && o.gm && ["HE", "BH_MAIS", "REMANEJ"].includes(o.tipo)).map((o) => o.gm))].sort((a, b) => nomeGm(a).localeCompare(nomeGm(b))) : [];
    return `<div class="op-nova"><b>${esc(n.nome)}</b>${n.uso ? ` <span class="aviso-mini">está na escala em ${esc(n.uso)}</span>` : ""}${n.op ? ` <span class="aviso-mini">também está na operação ${esc(n.op)}</span>` : ""}${n.insc ? `<span class="meta op-n">vagas pelas inscrições</span>` : `<label class="op-n">GMs <input type="number" min="1" max="30" value="${n.n || 1}" data-opn="${i}"></label>`}<button class="link" data-act="op-tirar" data-i="${i}" aria-label="Tirar ${esc(n.nome)}">tirar</button>
      ${tem.length ? `<div class="op-quem">${tem.map((g) => `<label><span>${esc(nomeGm(g))}</span><input data-oppapel="${g}" list="op-papeis" maxlength="20" value="${esc(d.papeis[g] || "")}" placeholder="papel (opcional)" aria-label="Papel de ${esc(nomeGm(g))}"></label>`).join("")}</div>` : ""}
      ${n.usoPosto ? `<label class="toggle op-levar"><input type="checkbox" data-oplevar="${i}" ${n.levar !== false ? "checked" : ""}> <span>Levar a guarnição junto: ${g.length ? `<b>${g.map((x) => esc(nomeGm(x.gm))).join(", ")}</b> ${g.length === 1 ? "vai" : "vão"}` : "quem estiver nela vai"} no horário da operação e depois volta para ${esc(n.uso)}, sem abrir falta lá</span></label>` : ""}</div>`; }).join("") || `<p class="dica">Nenhuma ainda. Adicione a primeira aqui embaixo.</p>`;
}
function frotaOp(d) {
  const ja = new Set(d.eq.map((x) => String(numeroDe(x.nome)))), l = (data.frota || []).filter((v) => v.situacao === "QAP" && !ja.has(String(v.prefixo))).map((v) => ({ v, u: usoDaViatura(v.prefixo, d.f, d.secao) })).sort((a, b) => !!a.u - !!b.u || String(a.v.prefixo).localeCompare(String(b.v.prefixo)));
  return `<option value="">escolha…</option>${l.map(({ v, u }) => `<option value="${esc(v.prefixo)}">${esc(v.prefixo)} · ${esc(v.modelo)}${u ? ` (${u.op ? `na operação ${esc(u.op)}` : `na escala: ${esc(u.posto.nome)}`})` : " (livre)"}</option>`).join("")}`;
}
function drawerOperacao(d) {
  const s = d.secao ? data.secoes.find((x) => x.id === d.secao) : null, f = d.f, habs = listaHabs(data).map((h) => h.nome);
  return `<div class="dw-head op-dw"><div><p class="eyebrow">Operação</p><h2>${s ? esc(s.nome) : "Nova operação"}</h2></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body"><div class="form-lanc">
    <label>Nome <input id="op-nome" value="${esc(f.nome)}" placeholder="ex.: VERÃO 2027, JOGO NO ESTÁDIO"></label>
    <div class="linha"><label>Dia <input type="date" id="op-de" value="${f.de}"></label><label>Até <input type="date" id="op-ate" value="${f.ate}"></label></div>
    <div class="linha"><label>Início <input type="time" id="op-ini" value="${f.ini}"></label><label>Fim <input type="time" id="op-fim" value="${f.fim}"></label></div>
    <label>Local <input id="op-local" value="${esc(f.local)}" placeholder="opcional"></label>
    <label>Observação <input id="op-obs" value="${esc(f.obs)}" placeholder="ex.: briefing às 18h na sede"></label>
    <h3>Equipes e viaturas</h3>
    <div id="op-eqs">${equipesOp(d)}</div><datalist id="op-papeis">${listaPapeis().map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <div class="linha op-add"><label class="cresce">Viatura da frota <select id="op-frota">${frotaOp(d)}</select></label></div>
    <div class="linha op-add"><label class="cresce">Outra viatura ou equipe <input id="op-outra" placeholder="ex.: VTR 1399, EQUIPE A PÉ 1"></label><button class="btn" data-act="op-add-outra">Adicionar</button></div>
    <h3>Precisa de gente habilitada?</h3>
    ${d.precisa.map((x, i) => `<div class="linha op-hab"><input type="number" min="1" max="30" value="${x.n}" data-opp="${i}" data-c="n" aria-label="Quantos"><span>com</span><select data-opp="${i}" data-c="hab" aria-label="Habilitação">${[...new Set([x.hab, ...habs])].map((n) => `<option ${n === x.hab ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><button class="link" data-act="op-hab-tirar" data-i="${i}">tirar</button></div>`).join("")}
    ${habs.length ? `<button class="link" data-act="op-hab-por">+ ${d.precisa.length ? "outra habilitação" : "pedir uma habilitação (ex.: arma longa)"}</button>` : `<p class="dica">Primeiro crie a habilitação em Padrões › Mais › Habilitações.</p>`}
    <button class="btn pri largo" data-act="op-salvar">${s ? "Salvar" : "Criar operação"}</button>
    ${s ? "" : `<p class="dica">Depois de criar, clique em <b>Cobrir</b> em cada equipe para escolher os GMs. O papel de cada um (comandante, segurança…) se marca com o botão direito no nome.</p>`}
  </div></div>`;
}
function salvarOperacao(d) {
  const nome = d.f.nome.trim().toUpperCase(), { de, ini, fim } = d.f, ate = d.f.ate || de, falha = (t, id) => { toast(t); $(id)?.focus(); };
  if (!nome) return falha("Dê um nome à operação.", "#op-nome"); if (!de || ate < de) return falha("O “até” não pode ser antes do dia de início.", "#op-ate");
  if (!ini || !fim || ini === fim) return falha("Confira o horário de início e fim.", "#op-ini"); if (!d.eq.length) return falha("Adicione pelo menos uma viatura ou equipe.", "#op-frota");
  const s0 = d.secao ? data.secoes.find((x) => x.id === d.secao) : null, o0 = s0?.operacao || {}, precisa = d.precisa.filter((x) => x.hab && x.n > 0);
  const meta = { de, ate, ini, fim, local: d.f.local.trim(), obs: d.f.obs.trim(), ...(precisa.length ? { precisa } : {}) };
  const pp = Object.fromEntries(Object.entries(d.papeis).map(([g, t]) => [g, limpaPapel(t)]).filter(([, t]) => t)); if (Object.keys(pp).length) meta.papeis = pp;
  const saiu = new Set(d.fora), da = new Set(s0 ? data.postos.filter((p) => p.secao === s0.id).map((p) => p.id) : []);
  const perde = (o) => saiu.has(o.posto) || (da.has(o.posto) && (o.de < de || o.de > ate)), gms = [...new Set(data.ocorrencias.filter((o) => o.gm && perde(o)).map((o) => nomeGm(o.gm)))].sort();
  // guarnições da escala que vão junto com a viatura (remanejamento só no horário da operação; depois voltam)
  const novas = d.eq.filter((n) => !n.id).map((n) => ({ ...n, id: "p" + novoId() + Math.random().toString(36).slice(2, 5) })), vistos = new Set();
  const mov = novas.filter((n) => n.usoPosto && n.levar !== false).flatMap((n) => diasDaOperacao(de, ate).flatMap((dia) => guarnicaoNaOperacao(n.usoPosto, dia, ini, fim).map((x) => ({ gm: x.gm, dia, posto: n.id, origem: n.usoPosto, funcao: x.funcao || "" })))).filter((x) => { const k = x.gm + x.dia; if (vistos.has(k)) return false; vistos.add(k); return true; });
  const gravar = () => mudar(`Operação ${nome}${s0 ? " atualizada" : " criada"}: ${textoOp(meta)}${mov.length ? ` · ${new Set(mov.map((x) => x.gm)).size} GM(s) da escala vão junto` : ""}`, () => {
    let s = s0 && data.secoes.find((x) => x.id === s0.id); if (s) { s.nome = nome; s.operacao = meta; }
    else { s = { id: "s" + novoId(), nome, operacao: meta }; const ult = data.secoes.findLastIndex((x) => x.operacao && !deInscricao(x)); if (ult >= 0) data.secoes.splice(ult + 1, 0, s); else data.secoes.push(s); } // fica onde a última operação ficou
    data.ocorrencias = data.ocorrencias.filter((o) => !perde(o)); data.postos = data.postos.filter((p) => !saiu.has(p.id));
    for (const x of data.inscricoes || []) if (x.vagas) x.vagas = x.vagas.filter((v) => !saiu.has(v.posto));
    if (s0 && (o0.ini !== ini || o0.fim !== fim)) for (const o of data.ocorrencias) if (da.has(o.posto) && o.ini === o0.ini && o.fim === o0.fim) { o.ini = ini; o.fim = fim; } // quem estava no horário todo acompanha
    const lugar = meta.local.toUpperCase();
    for (const n of d.eq) if (n.id) { const p = postoPorId(n.id); if (!p) continue; Object.assign(p, { de, ate }); if (!n.insc) Object.assign(p, { reforco: { ini, fim }, vagas: vagasDoHorario(ini, fim, Number(n.n) || 1) }); if ((p.sub || "") === (o0.local || "").toUpperCase()) { if (lugar) p.sub = lugar; else delete p.sub; } }
    for (const x of mov) data.ocorrencias.push({ id: novoId() + Math.random().toString(36).slice(2, 5), tipo: "REMANEJ", gm: x.gm, de: x.dia, ate: x.dia, posto: x.posto, ini, fim, levaVtr: x.origem, ...(x.funcao ? { funcao: x.funcao } : {}), obs: `Operação ${nome}` });
    for (const n of novas) data.postos.push({ id: n.id, secao: s.id, nome: n.nome, ...(n.tipo !== "posto" ? { tipo: n.tipo } : {}), vagas: vagasDoHorario(ini, fim, Number(n.n) || 1), reforco: { ini, fim }, de, ate, ...(lugar ? { sub: lugar } : {}) });
    ui.drawer = null; if (ui.dia < de || ui.dia > ate) ui.dia = de; ui.mes = mesDe(ui.dia);
  });
  if (!gms.length) { gravar(); return; }
  perguntar({ tit: `${gms.length} ${plural(gms.length, "GM sai", "GMs saem")} da operação`, nao: "Voltar", sim: "Salvar assim", corpo: `<p id="tr-d">Com essa mudança, ${gms.length === 1 ? "este GM deixa" : "estes GMs deixam"} de estar na operação: <b>${esc(gms.slice(0, 10).join(", "))}</b>${gms.length > 10 ? ` e mais ${gms.length - 10}` : ""}.</p>` }, gravar);
}
function porNaOperacao(nome, tipo) {
  const d = ui.drawer, num = numeroDe(nome), u = num && usoDaViatura(num, d.f, d.secao);
  if (d.eq.some((x) => norm(x.nome) === norm(nome))) { toast(`${nome} já está na operação.`); return; }
  tipo ||= /^(VTR|VIATURA)/.test(nome) ? "vtr" : /^(MT|MOTO)/.test(nome) ? "moto" : "posto";
  d.eq.push({ id: "", nome, tipo, n: tipo === "moto" ? 1 : 2, uso: u?.posto?.nome || "", usoPosto: u?.posto?.id || "", op: u?.op || "" }); render();
}
function verOperacao(id) {
  const o = data.secoes.find((x) => x.id === id)?.operacao, per = o && Object.entries(vagasDoHorario(o.ini, o.fim, 1)).filter(([, n]) => n).map(([t]) => t), mudou = !modoInteira() && (ui.soFuros || celular());
  if (mudou) { ui.soFuros = false; if (per?.length && !per.some((t) => TURNO_NOITE.includes(t) === (ui.celPer === "noite"))) mostrarPeriodo(per[0]); render(); }
  const el = document.getElementById(`op-${id}`); if (!el) return; el.scrollIntoView({ block: "center", behavior: semAnim() ? "auto" : "smooth" }); piscarCel(el.querySelector("th") || el);
}
// ---------- POSTOS EXCLUÍDOS ----------
// Reativar, passar os GMs que ainda estão lotados nele para outro posto, ou tirar da lista de vez
const postosExcluidos = () => data.postos.filter((p) => p.ativo === false && !p.apagado && !p.so && !p.de);
const lotadosEm = (postoId, dia) => data.gms.filter((g) => g.ativo !== false && vigente(g, dia).lotacao?.posto === postoId);
function drawerExcluidos() {
  const dia = ui.padrao?.desde || ui.dia, ex = postosExcluidos();
  const ativos = data.postos.filter((p) => p.ativo !== false && !p.so && !p.de);
  return `<div class="dw-head"><div><p class="eyebrow">Cadastro</p><h2>Postos e viaturas excluídos</h2>
    <p class="meta">Excluídos não aparecem na escala. Quem ainda estiver lotado num deles fica "sem posto" — passe para outro posto ou reative.</p></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">${ex.length ? `<ul class="ex-lista">${ex.map((p) => { const lot = lotadosEm(p.id, dia), igual = ativos.find((x) => norm(x.nome) === norm(p.nome));
    return `<li><div class="ex-cab"><b>${esc(p.nome)}</b>${p.sub ? ` <span class="meta">${esc(p.sub)}</span>` : ""} <span class="meta">· ${esc(data.secoes.find((x) => x.id === p.secao)?.nome || "")}</span></div>
      ${lot.length ? `<p class="aviso-mini">${lot.length} GM${lot.length === 1 ? "" : "s"} ainda lotado${lot.length === 1 ? "" : "s"} aqui: ${lot.map((g) => esc(g.nome)).join(", ")}</p>
        <div class="linha"><select data-ex-dest="${p.id}">${ativos.map((x) => `<option value="${x.id}" ${igual?.id === x.id ? "selected" : ""}>${esc(x.nome)}${x.sub ? " · " + esc(x.sub) : ""}</option>`).join("")}</select><button class="btn" data-act="ex-passar" data-posto="${p.id}">Passar para este posto</button></div>` : `<p class="meta">Ninguém lotado aqui.</p>`}
      <div class="linha"><button class="btn" data-act="ex-reativar" data-posto="${p.id}">Reativar</button>${lot.length ? "" : `<button class="link perigo-txt" data-act="ex-apagar" data-posto="${p.id}">Apagar da lista</button>`}</div></li>`; }).join("")}</ul>`
    : `<p class="tudo-ok">Nenhum posto excluído.</p>`}</div>`;
}
// ---------- RESET DAS ALTERAÇÕES DO DIA ----------
// Só o que foi mexido no próprio dia (HE, BH+, horário, remanejamento, função, ajustes do posto, inspetor, extras).
// Folgas, afastamentos, trocas lançadas, FA e o que veio do Sistema de Folgas ficam.
const TIPOS_DO_DIA = ["HE", "BH_MAIS", "HORARIO", "REMANEJ", "FUNCAO", "PREFIXO", "VAGAS", "AREA", "INSPETOR", "SEM_HE_REC"];
function alteracoesDoDia(dia) {
  const ocs = data.ocorrencias.filter((o) => TIPOS_DO_DIA.includes(o.tipo) && o.de === dia && (!o.ate || o.ate === dia) && o.origem !== "folgas-gmnh");
  const extras = data.postos.filter((p) => p.so === dia);
  const insp = data.inspetores?.[dia] ? Object.keys(data.inspetores[dia]).filter((k) => ["dia", "noite"].includes(k)) : [];
  return { ocs, extras, insp };
}
// ---------- mensagem da escala para o GM ----------
// Quem tem algo diferente do normal no dia: hora extra, BH+, troca, remanejamento, horário mudado ou viatura/área trocada.
function gmsComMudanca(dia) {
  const cd = calcularDia(data, dia), aj = (p) => cd.ajustesPosto.get(p) || {};
  const ids = new Set(cd.designacoes.filter((d) => d.posto && (((d.nat === "he" || d.nat === "bh") && !d.fixa) || d.nat === "troca" || d.remanejado || d.alterado || aj(d.posto).prefixo || aj(d.posto).area)).map((d) => d.gm));
  return [...ids].sort((a, b) => nomeGm(a).localeCompare(nomeGm(b)));
}
function servicosMsg(dia, gm) {
  const cd = calcularDia(data, dia);
  return cd.designacoes.filter((d) => d.gm === gm && d.posto).sort((a, b) => a.ini - b.ini).map((d) => { const p = postoPorId(d.posto), sub = subNoDia(p, cd); return { d, nome: nomeNoDia(p, cd), sub }; });
}
const resumoServico = ({ d, nome, sub }) => { // uma linha, para as listas da tela
  const nat = d.nat === "he" && !d.fixa ? `hora extra${d.req ? ` (REQ ${d.req})` : ""}` : d.nat === "bh" ? `banco de horas BH+${d.req ? ` (REQ ${d.req})` : ""}` : d.nat === "troca" ? `troca no lugar de ${nomeGm(d.titular)}` : d.remanejado ? "remanejado" : "";
  return `${nome}${sub ? ` (${sub})` : ""} · ${fmtHm(d.ini)}–${fmtHm(d.fim)}${d.funcao ? ` · ${d.funcao.toLowerCase()}` : ""}${papelOp(d.gm, d.posto) ? ` · ${papelOp(d.gm, d.posto).toLowerCase()}` : ""}${nat ? ` · ${nat}` : ""}`;
};
function mensagemGm(dia, gm) {
  const quando = (d) => { const x = somaDias(dia, 1), dd = `${SEMANA[diaSemana(x)].toLowerCase()}, ${ddmm(x)}`; return d.ini >= 1440 ? `das ${fmtHm(d.ini)} às ${fmtHm(d.fim)} (madrugada de ${dd})` : `das ${fmtHm(d.ini)} às ${fmtHm(d.fim)}${d.fim > 1440 ? ` (${dd})` : ""}`; };
  const blocos = servicosMsg(dia, gm).map(({ d, nome, sub }) => { const de = d.remanejado && d.remanejDe && d.remanejDe !== d.posto ? postoPorId(d.remanejDe) : null;
    return [`*${nome}*${sub ? ` (${sub})` : ""}`, `• Horário: ${quando(d)}`, d.funcao ? `• Função: ${d.funcao.toLowerCase()}` : "", papelOp(d.gm, d.posto) ? `• Papel na operação: ${papelOp(d.gm, d.posto).toLowerCase()}` : "",
      d.nat === "he" && !d.fixa ? `• Hora extra: ${fmtHoras(d.fim - d.ini)}${d.req ? ` (REQ ${d.req})` : ""}` : d.nat === "bh" ? `• Banco de horas (BH+): ${fmtHoras(d.fim - d.ini)}${d.req ? ` (REQ ${d.req})` : ""}` : d.nat === "troca" ? `• Troca de serviço: no lugar de ${nomeGm(d.titular)}` : "",
      d.remanejado ? `• Remanejamento: ${de ? `neste dia o serviço é aqui, e não em ${de.nome}` : "só neste dia"}` : "", d.alterado ? "• Atenção: horário diferente do normal" : ""].filter(Boolean).join("\n"); });
  return `Olá, ${nomeGm(gm)}! Sua escala de ${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)} ficou assim:\n\n${blocos.join("\n\n") || "Sem serviço neste dia."}\n\nPor favor, confirme que recebeu.`;
}
function blocoMensagensGms(dias) {
  const itens = dias.flatMap((dia) => gmsComMudanca(dia).map((gm) => ({ dia, gm })));
  if (!itens.length) return "";
  return `<details class="fin-msgs"><summary>📲 Avisar os GMs com mudança na escala (${itens.length})</summary>
    <p class="meta">Quem tem hora extra, BH+, troca, remanejamento, horário mudado ou viatura/área trocada. Copie e cole no WhatsApp de cada um.</p>
    <ul>${itens.map(({ dia, gm }) => `<li><div><b>${esc(nomeGm(gm))}</b>${dias.length > 1 ? ` <span class="meta">${ddmm(dia)}</span>` : ""}<pre>${esc(corpoMensagem(dia, gm).join("\n"))}</pre></div><button class="btn mini" data-act="msg-gm" data-dia="${dia}" data-gm="${gm}">Copiar</button></li>`).join("")}</ul>
    <button class="btn" data-act="msg-gm-todas" data-dias="${dias.join(",")}">Copiar todas de uma vez</button></details>`;
}
function drawerResetDia(d) {
  const { ocs, extras } = alteracoesDoDia(ui.dia), fora = new Set(d.fora || []);
  const linha = (id, txt) => `<li><label class="fin-he"><input type="checkbox" data-rst="${id}" ${fora.has(id) ? "" : "checked"}><span>${txt}</span></label></li>`;
  const total = ocs.length + extras.length;
  return `<div class="dw-head"><div><p class="eyebrow">Escala do dia</p><h2>Desfazer alterações de ${ddmm(ui.dia)}</h2>
    <p class="meta">Volta a escala deste dia para o padrão. <b>Não mexe</b> em folgas, férias, atestados, cursos, trocas lançadas, FA nem no que veio do Sistema de Folgas.</p></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">
    ${total ? `<ul class="fin-lista">${ocs.map((o) => linha(o.id, `<b>${esc(TIPOS[o.tipo])}</b> · ${o.gm ? esc(nomeGm(o.gm)) + " · " : ""}${descreveOc(o)}`)).join("")}
      ${extras.map((p) => linha("p:" + p.id, `<b>Viatura/posto extra</b> · ${esc(p.nome)} (só neste dia)`)).join("")}</ul>
      <button class="btn perigo largo" data-act="rst-ok">Desfazer ${total - fora.size} alteraç${total - fora.size === 1 ? "ão" : "ões"}</button>
      <p class="dica">Dá para voltar atrás com Ctrl+Z.</p>` : `<p class="tudo-ok">Nenhuma alteração feita neste dia.</p>`}
  </div>`;
}
// ---------- FINALIZAR ESCALA E CONTROLE DE HE ----------
// Ao finalizar, a HE do dia vai para o controle. HE fixa/recorrente da semanal entra direto; as demais pedem confirmação.
function drawerFinalizar(d) {
  const dias = d.dias, fora = new Set(d.fora || []);
  const porDia = dias.map((dia) => ({ dia, hs: heDoDia(data, dia) }));
  const todas = porDia.flatMap((x) => x.hs), marcadas = todas.filter((h) => !fora.has(h.id));
  const linha = (h) => `<li><label class="fin-he ${h.fixa ? "fixa" : ""}"><input type="checkbox" data-fin="${h.id}" data-min="${h.min}" ${fora.has(h.id) ? "" : "checked"}>
    <b>${esc(nomeGm(h.gm))}</b><span class="hr">${h.ini}–${h.fim}</span><span class="meta">${esc(postoPorId(h.posto)?.nome || "")}${h.fixa ? " · HE fixa" : ""}${h.req ? ` · REQ ${esc(h.req)}` : ""}</span><span class="num">${fmtHoras(h.min)}</span></label></li>`;
  const cf = dias.length === 1 ? conferencia(dias[0]) : null;
  return `<div class="dw-head"><div><p class="eyebrow">Finalizar escala</p><h2>${dias.length === 1 ? `${SEMANA[diaSemana(dias[0])]} ${ddmm(dias[0])}` : `${dias.length} dias · ${ddmm(dias[0])} a ${ddmm(dias.at(-1))}`}</h2>
    <p class="meta">Confira e marque a escala como pronta. Se alguém não fez a hora extra, desmarque. Dá para corrigir depois na aba <b>Horas extras</b>.</p></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">
    ${cf ? cf.html : ""}
    ${porDia.map(({ dia, hs }) => {
      const fixas = hs.filter((h) => h.fixa), outras = hs.filter((h) => !h.fixa);
      return `${dias.length > 1 ? `<h3>${SEMANA[diaSemana(dia)]} ${ddmm(dia)}</h3>` : ""}
      ${outras.length ? `<p class="grupo">Horas extras lançadas na escala</p><ul class="fin-lista">${outras.map(linha).join("")}</ul>` : `<p class="meta">Nenhuma hora extra lançada${dias.length > 1 ? "" : " neste dia"}.</p>`}
      ${fixas.length ? `<details class="fin-fixas"><summary>HE fixa da escala semanal · ${fixas.length} GM${fixas.length === 1 ? "" : "s"} · ${fmtHoras(fixas.reduce((t, h) => t + h.min, 0))}</summary><ul class="fin-lista">${fixas.map(linha).join("")}</ul></details>` : ""}`;
    }).join("")}
    ${blocoMensagensGms(dias)}
    ${cf?.falta ? `<p class="aviso-fin cf-av">Ainda há pontos em aberto acima. Se já estiver combinado, pode finalizar assim mesmo.</p>` : ""}
    <button class="btn pri largo" data-act="fin-ok" id="fin-ok">Finalizar${marcadas.length ? ` com ${fmtHoras(marcadas.reduce((t, h) => t + h.min, 0))} de hora extra` : ""}</button>
    ${todas.length - marcadas.length ? `<p class="meta">${todas.length - marcadas.length} desmarcada${todas.length - marcadas.length === 1 ? "" : "s"}: não conta${todas.length - marcadas.length === 1 ? "" : "m"} nas horas extras.</p>` : ""}
  </div>`;
}
function finalizar(dias, fora) {
  const quando = new Date().toISOString(); data.controle ||= [];
  for (const dia of dias) {
    liberados.delete(dia); data.controle = data.controle.filter((c) => !(c.dia === dia && c.tipo === "FECHADO"));
    limparCache();
    data.controle.push({ id: `f${dia.replaceAll("-", "")}`, tipo: "FECHADO", dia, quando, cel: assinaturaDia(calcularDia(data, dia)) });
    const hs = heDoDia(data, dia); // quem não fez a HE: as horas do dia ficam corrigidas
    for (const gm of new Set(hs.filter((h) => fora.has(h.id)).map((h) => h.gm))) gravarHoraDia(gm, dia, hs.filter((h) => h.gm === gm && !fora.has(h.id)).reduce((t, h) => t + h.min, 0), "não fez");
  }
}
function abrirFinalizar(dia) {

  ui.drawer = { tipo: "finalizar", dias: [dia], fora: [] };
  render();
}
// ---------- HORAS EXTRAS: planilha do mês ----------
// Uma linha por GM, uma coluna por dia. As horas vêm da escala; clicar numa célula edita, apagar volta ao automático.
const hhmm = (min) => (min ? `${min < 0 ? "-" : ""}${Math.floor(Math.abs(min) / 60)}${min % 60 ? `:${String(Math.abs(min) % 60).padStart(2, "0")}` : ""}` : "");
const ajusteDoMes = (gm, mes) => (data.controle || []).find((c) => c.tipo === "HE" && c.ajusteMes === mes && c.gm === gm);
const horaManual = (gm, dia) => (data.controle || []).find((c) => c.tipo === "HEDIA" && c.gm === gm && c.dia === dia);
function gravarHoraDia(gm, dia, min, obs) {
  const ex = horaManual(gm, dia);
  if (min === null) { data.controle = (data.controle || []).filter((c) => c !== ex); return; }
  if (ex) Object.assign(ex, { min, obs: obs || "" }); else (data.controle ||= []).push({ id: `hd${dia.replaceAll("-", "")}${gm}`, tipo: "HEDIA", dia, gm, min, obs: obs || "" });
}
const ROT_HORA = { he: "horas feitas", transporte: "horas que vieram do mês anterior", paga: "horas a pagar" };
function valorHora(gm, c) {
  if (c in ROT_HORA) { const l = controleMes(data, ui.mes).get(gm) || {}; return { min: l[c] || 0, manual: l.manual?.[c], obs: "" }; }
  return horasDoMes(data, ui.mes).get(gm)?.[c] || { min: 0, auto: 0 };
}
function salvarHora(gm, c, txt) {
  const m = ui.mes, v = valorHora(gm, c), g = nomeGm(gm), onde = ROT_HORA[c] || `dia ${ddmm(c)}`; txt = txt.trim();
  if (txt === textoHora(v)) return true;
  if (!txt) {
    if (!v.manual) { if (!v.min) return true; if (!(c in ROT_HORA)) { mudar(`${g}, ${onde}: 0h`, () => gravarHoraDia(gm, c, 0, "")); return true; } render(); return true; }
    mudar(`${g}, ${onde}: voltou ao automático`, () => { if (!(c in ROT_HORA)) gravarHoraDia(gm, c, null); else data.controle = data.controle.filter((x) => !(c === "he" ? x === ajusteDoMes(gm, m) : x.tipo === (c === "paga" ? "PAGA" : "TRANSPORTE") && x.mes === m && x.gm === gm)); });
    return true;
  }
  const r = /^([-−+]?\d[\d:,.h]*)?\s*(.*)$/i.exec(txt); let min = r[1] ? lerHoras(r[1]) : /^(falt|atest|n[aã]o)/i.test(r[2]) ? 0 : null; const obs = r[2].slice(0, 80);
  if (min === null || (min < 0 && c !== "he") || (!(c in ROT_HORA) && min > 1440)) { toast("Digite as horas, por exemplo 6 ou 6:30. Dá para pôr o motivo junto: 0 faltou."); return false; }
  if (!(c in ROT_HORA)) { mudar(`${g}, ${onde}: ${fmtHoras(min)}${obs ? ` (${obs})` : ""}`, () => gravarHoraDia(gm, c, min === v.auto && !obs ? null : min, obs)); return true; }
  mudar(`${g}, ${onde}: ${fmtHoras(min)}`, () => {
    data.controle ||= [];
    if (c === "he") { const aj = ajusteDoMes(gm, m), delta = min - (v.min - (aj ? Number(aj.min) : 0)); data.controle = data.controle.filter((x) => x !== aj); if (delta) data.controle.push({ id: aj?.id || novoId(), tipo: "HE", manual: true, ajusteMes: m, dia: `${m}-01`, gm, min: delta }); return; }
    const tipo = c === "paga" ? "PAGA" : "TRANSPORTE", ex = data.controle.find((x) => x.tipo === tipo && x.mes === m && x.gm === gm);
    if (ex) ex.min = min; else data.controle.push({ id: novoId(), tipo, mes: m, gm, min });
  });
  return true;
}
const textoHora = (v) => `${v.manual || v.min ? hhmm(v.min) || "0" : ""}${v.obs ? ` ${v.obs}` : ""}`;
const celulaHora = (gm, c) => document.querySelector(`td[data-hg="${gm}"][data-hc="${c}"]`);
function editarHora(td, inicial) {
  if (!td || td.querySelector("input")) return;
  const { hg, hc } = td.dataset, i = document.createElement("input"); let fim = false;
  i.className = "hx-in"; i.value = inicial ?? textoHora(valorHora(hg, hc)); i.setAttribute("aria-label", `${nomeGm(hg)}, ${ROT_HORA[hc] || ddmm(hc)}`); i.autocomplete = "off"; i.inputMode = "text";
  td.append(i); i.focus(); if (inicial == null) i.select(); td.scrollIntoView({ block: "nearest", inline: "nearest" });
  const sair = (dx, dy) => {
    if (fim) return; fim = true;
    const linhas = [...document.querySelectorAll("table.hx tbody tr:not([hidden])")], k = linhas.indexOf(td.parentElement), col = [...td.parentElement.querySelectorAll("td[data-hc]")].indexOf(td);
    const alvo = dx || dy ? linhas[k + dy]?.querySelectorAll("td[data-hc]")[col + dx]?.dataset : null;
    if (!salvarHora(hg, hc, i.value)) { fim = false; i.focus(); i.select(); return; }
    if (i.isConnected) i.remove();
    if (alvo) editarHora(celulaHora(alvo.hg, alvo.hc));
  };
  i.addEventListener("keydown", (e) => {
    e.stopPropagation(); const k = e.key, todo = i.selectionStart === 0 && i.selectionEnd === i.value.length;
    const [dx, dy] = k === "Enter" || k === "ArrowDown" ? [0, e.shiftKey ? -1 : 1] : k === "ArrowUp" ? [0, -1] : k === "Tab" ? [e.shiftKey ? -1 : 1, 0] : k === "ArrowRight" && (todo || !i.value) ? [1, 0] : k === "ArrowLeft" && (todo || !i.value) ? [-1, 0] : [0, 0];
    if (k === "Escape") { fim = true; i.remove(); e.preventDefault(); return; }
    if (dx || dy) { e.preventDefault(); sair(dx, dy); }
  });
  i.addEventListener("blur", () => { if (i.isConnected) sair(0, 0); });
}
// "6", "6h", "6:30", "6,5", "-6" → minutos
function lerHoras(txt) {
  const t = String(txt || "").trim().replace(/h$/i, "").replace(",", ".");
  if (!t) return null;
  const neg = /^[-−]/.test(t), x = t.replace(/^[-−+]/, "").replace(/^(\d+)h(\d{2})$/i, "$1:$2");
  let min;
  if (/^\d{1,3}:\d{2}$/.test(x)) { const [h, m] = x.split(":").map(Number); min = h * 60 + m; }
  else if (/^\d{1,3}(\.\d+)?$/.test(x)) min = Math.round(Number(x) * 60);
  else return null;
  return neg ? -min : min;
}
function drawerGm(d) {
  const g = gmPorId(d.gm);
  const cd = calcularDia(data, ui.dia);
  const minhas = cd.designacoes.filter((x) => x.gm === g.id);
  const afast = cd.afastados.find((a) => a.gm === g.id);
  const l = { ...controleMes(data, mesDe(ui.dia)).get(g.id), prevista: previstaMes(data, mesDe(ui.dia)).get(g.id) || 0 };
  const escalado = minhas.some((x) => x.origem === "base" || x.nat === "troca");
  const acao = d.acao || "";
  const ocsDoDia = data.ocorrencias.filter((o) => o.gm === g.id && o.de <= ui.dia && ui.dia <= (o.ate || o.de));
  const ocsSub = data.ocorrencias.filter((o) => o.tipo === "TROCA" && o.substituto === g.id && o.de === ui.dia);
  let form = "";
  if (acao === "afast") form = `<div class="form"><label>Tipo <select id="a-tipo">${Object.entries(AFASTAMENTOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
    <div class="linha"><label>De <input type="date" id="a-de" value="${ui.dia}"></label><label>Até <input type="date" id="a-ate" value="${ui.dia}"></label></div>
    <label>REQ / observação <input id="a-req" placeholder="opcional"></label><button class="btn pri" data-act="salvar-afast">Lançar</button></div>`;
  if (acao === "troca") form = `<div class="form"><label>Quem assume o serviço <select id="t-sub"><option value="">escolha…</option>${opcoesGm("", (x) => x.id !== g.id && !cd.designacoes.some((y) => y.gm === x.id && sobrepoe(y.ini, y.fim, Math.min(...minhas.map((m) => m.ini)), Math.max(...minhas.map((m) => m.fim))) > 0))}</select></label>
    <label>REQ <input id="t-req" placeholder="opcional"></label><button class="btn pri" data-act="salvar-troca">Lançar troca</button></div>`;
  const futuras = (g.historico || []).filter((h) => h.ate >= somaDias(ui.dia, -1));
  if (acao === "lotacao") form = formHorarioFixo(g, d.desde || ui.dia);
  if (acao === "remanej") form = `<div class="form"><label>Novo posto <select id="r-posto">${opcoesRemanejar(cd, minhas)}</select></label><label>Função <input id="r-fn" placeholder="opcional"></label>
    <div class="linha"><label>De <input type="date" id="r-de" value="${ui.dia}"></label><label>Até <input type="date" id="r-ate" value="${ui.dia}"></label></div>
    <button class="btn pri" data-act="salvar-remanej">Remanejar</button></div>`;
  return `<div class="dw-head"><div><p class="eyebrow">${esc(rotuloEquipe(equipe(g.equipe)))}${g.matricula ? ` · mat. ${esc(g.matricula)}` : ""}</p><h2>${esc(g.nome)}</h2>
    <p class="meta">${esc(rotuloLotacao(g))}</p>${g.naoFazHE ? `<p class="tag-linha"><span class="tag furo">Não realiza HE</span></p>` : ""}${g.obs ? `<p class="meta">${esc(g.obs)}</p>` : ""}</div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">
    <div class="mini"><div><span class="num">${fmtHoras(l?.he || 0)}</span><span class="meta">HE no controle de ${MESES[Number(mesDe(ui.dia).slice(5)) - 1]}${l.prevista ? ` · +${fmtHoras(l.prevista)} prevista` : ""}</span></div>
      <div><span class="num">${fmtHoras(l?.transporte || 0)}</span><span class="meta">veio do mês anterior</span></div>
      <div><span class="num">${fmtHoras(saldoBH(data, g.id, mesDe(ui.dia)))}</span><span class="meta">banco de horas</span></div></div>
    <h3>Neste serviço</h3>
    ${afast ? `<p class="estado">${esc(TIPOS[afast.tipo])}${afast.oc.ate && afast.oc.ate !== afast.oc.de ? ` até ${ddmm(afast.oc.ate)}` : ""}</p>` : ""}
    ${minhas.length ? `<ul class="lista-des">${minhas.map((x) => `<li><span class="hr">${fmtHm(x.ini)}–${fmtHm(x.fim)}</span> ${esc(postoPorId(x.posto)?.nome || "À disposição")} ${BADGE[x.nat] ? `<span class="tag ${BADGE[x.nat][1]}">${x.fixa ? "HE fixa" : BADGE[x.nat][0]}</span>` : ""}${x.titular ? ` <span class="meta">no lugar de ${esc(nomeGm(x.titular))}</span>` : ""}</li>`).join("")}</ul>` : !afast ? `<p class="dica">Não está escalado neste serviço.</p>` : ""}
    <h3>Ações</h3>
    <div class="acoes">
      ${escalado ? `<button class="btn" data-act="folga">Lançar folga em ${ddmm(ui.dia)}</button>` : ""}
      <button class="btn ${acao === "afast" ? "on" : ""}" data-act="gm-acao" data-acao="afast">Afastamento…</button>
      ${escalado ? `<button class="btn ${acao === "troca" ? "on" : ""}" data-act="gm-acao" data-acao="troca">Troca de serviço…</button>` : ""}
      ${minhas.length ? `<button class="btn ${acao === "remanej" ? "on" : ""}" data-act="gm-acao" data-acao="remanej">Remanejar…</button>` : ""}
      <button class="btn ${acao === "lotacao" ? "on" : ""}" data-act="gm-acao" data-acao="lotacao">Lotação e horário fixo…</button>
      ${escalado ? `<button class="btn" data-act="bhcomp">Compensação BH em ${ddmm(ui.dia)}</button>` : ""}
    </div>
    ${form}
    ${[...ocsDoDia, ...ocsSub].length ? `<h3>Lançamentos que valem hoje</h3><ul class="lista-oc">${[...ocsDoDia, ...ocsSub].map((o) => `<li><span>${esc(TIPOS[o.tipo])}${o.ini ? ` ${o.ini}–${o.fim}` : ""}${o.ate && o.ate !== o.de ? ` · ${ddmm(o.de)} a ${ddmm(o.ate)}` : ""}${o.req && !/^FOLGA-/.test(o.req) ? ` · REQ ${esc(o.req)}` : ""}</span>
      ${ui.confirmar === o.id ? `<button class="btn perigo" data-act="apagar" data-id="${o.id}">Confirmar exclusão</button>` : `<button class="link" data-act="pre-apagar" data-id="${o.id}">Excluir</button>`}</li>`).join("")}</ul>` : ""}
    <p><button class="link" data-act="abrir-ficha" data-gm="${g.id}">Abrir ficha completa do GM →</button></p>
  </div>`;
}

// ---------- LANÇAMENTOS ----------
function camposForm(tipo) {
  const f = ui.form;
  const nomes = `<datalist id="lg-nomes">${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${esc(g.nome)}">`).join("")}</datalist>`;
  const gmSel = `<label>GM <input id="l-gm" list="lg-nomes" autocomplete="off" placeholder="digite o nome" value="${esc(f.gm ? nomeGm(f.gm) : "")}"></label>${nomes}`;
  const escolha = f.posto ? "" : `<option value="">escolha…</option>`;
  if (tipo === "FA") return `<label>Viatura <select id="l-posto">${escolha}${opcoesPosto(f.posto)}</select></label>
    <div class="linha"><label>De <input type="date" id="l-de" value="${f.de || ui.dia}"></label><label>Até <input type="date" id="l-ate" value="${f.ate || ui.dia}"></label></div>`;
  if (tipo === "HE" || tipo === "BH_MAIS") return `${gmSel}<label>Posto <select id="l-posto">${escolha}${opcoesPosto(f.posto)}</select></label>
    <div class="linha"><label>Data do serviço <input type="date" id="l-de" value="${f.de || ui.dia}"></label><label>Início <input type="time" id="l-ini" value="${f.ini || "19:00"}"></label><label>Fim <input type="time" id="l-fim" value="${f.fim || "01:00"}"></label></div>`;
  if (tipo === "TROCA") return `${gmSel}<label>Quem cobre <input id="l-sub" list="lg-nomes" autocomplete="off" placeholder="digite o nome" value="${esc(f.substituto ? nomeGm(f.substituto) : "")}"></label><label>Data <input type="date" id="l-de" value="${f.de || ui.dia}"></label>`;
  if (tipo === "REMANEJ") return `${gmSel}<label>Novo posto <select id="l-posto">${escolha}${opcoesPosto(f.posto)}</select></label>
    <div class="linha"><label>De <input type="date" id="l-de" value="${f.de || ui.dia}"></label><label>Até <input type="date" id="l-ate" value="${f.ate || ui.dia}"></label></div>`;
  const umDia = ["FOLGA", "FALTA", "BH_COMP"].includes(tipo);
  return `${gmSel}<div class="linha"><label>${umDia ? "Data" : "De"} <input type="date" id="l-de" value="${f.de || ui.dia}"></label>${umDia ? "" : `<label>Até <input type="date" id="l-ate" value="${f.ate || ui.dia}"></label>`}</div>`;
}
function descreveOc(o) {
  const p = o.posto ? postoPorId(o.posto)?.nome : "";
  if (o.tipo === "HORARIO") return `${o.ini}–${o.fim}${o.obs ? " · " + esc(o.obs) : ""}`;
  if (o.tipo === "INSPETOR") return `${esc(o.equipe)}: ${esc(o.nome)}`;
  if (o.tipo === "PREFIXO") return `${esc(o.nome)} no lugar da ${esc(p)}`;
  if (o.tipo === "HE" || o.tipo === "BH_MAIS") return `${o.ini}–${o.fim} · ${esc(p)}`;
  if (o.tipo === "TROCA") return `assumido por ${esc(nomeGm(o.substituto))}`;
  if (o.tipo === "REMANEJ") return `para ${esc(p)}`;
  if (o.tipo === "FA") return esc(o.obs || "");
  if (o.tipo === "AREA") return `${esc(p)}: ${esc(o.sub || "sem complemento")}`;
  if (o.tipo === "VAGAS") { const n = (ts) => Math.max(0, ...ts.map((t) => o.vagas?.[t] || 0)), d = n(["t2", "t3"]), k = n(["t4", "t1"]); return o.obs === "vaga dispensada" ? "vaga dispensada neste dia" : `neste dia: ${d || "nenhuma"} ${d > 1 ? "vagas" : "vaga"} de dia, ${k || "nenhuma"} à noite`; }
  if (o.tipo === "OFERTA") return [`${o.ini}–${o.fim}`, (o.gms || []).filter((x) => x.estado !== "cancelada").map((x) => `${esc(nomeGm(x.gm))} ${{ oferecida: "aguardando", confirmou: "aceitou", recusou: "recusou" }[x.estado] || ""}`.trim()).join(", ")].filter(Boolean).join(" · ");
  if (o.tipo === "FUNCAO") return esc(o.funcao || "sem função");
  if (o.tipo === "SEM_HE_REC") return "HE recorrente suspensa";
  if (o.tipo === "PARTE") return esc([horaParte(o), o.curso !== "CURSO" && o.curso, o.local, o.obs].filter(Boolean).join(" · "));
  if (o.tipo === "CURSO") return esc([o.curso, o.local].filter(Boolean).join(" · "));
  return o.obs ? esc(o.obs) : "";
}
// ---------- LANÇAMENTOS em seções ----------
const ABAS_LANC = [["ferias", "Férias"], ["cursos", "Cursos"], ["dispensas", "Dispensas"], ["folgas", "Folgas"], ["trocas", "Trocas de serviço"], ["atestados", "Atestados e licenças"], ["avisos", "Avisos e observações"], ["todos", "Todos os lançamentos"]];
const ABA_CURTA = { trocas: "Trocas", atestados: "Atestados", avisos: "Avisos", todos: "Todos" }; // no celular as sete abas cabem em duas linhas
const cobreMes = (o, m) => o.de.slice(0, 7) <= m && (o.ate || o.de).slice(0, 7) >= m;
const diasEntre = (a, b) => Math.round((parseData(b) - parseData(a)) / 864e5) + 1;
function vLancamentos() {
  const L = (ui.lanc ||= { aba: "ferias", sel: [] }), m = ui.filtroLanc.mes;
  if (ui.filtroLanc.req) L.aba = "todos"; // "Ver tudo do REQ" abre a lista completa filtrada
  const corpo = { ferias: lancFerias, cursos: lancCursos, dispensas: lancDispensas, folgas: lancFolgas, trocas: lancTrocas, atestados: lancAtestados, avisos: lancAvisos, todos: vLancTodos }[L.aba]();
  return `${L.aba === "todos" && ui.filtroLanc.req ? "" : `<div class="barra"><div class="datas"><button class="ic" data-act="lmes" data-n="-1" aria-label="Mês anterior">‹</button><h2 class="titulo-mes">${nomeMes(m)}</h2><button class="ic" data-act="lmes" data-n="1" aria-label="Próximo mês">›</button></div></div>`}
  <div class="abas-pad abas-lanc" role="tablist" aria-label="O que lançar">${ABAS_LANC.map(([k, t]) => `<button role="tab" aria-selected="${L.aba === k}" data-act="lanc-aba" data-aba="${k}"><span aria-hidden="true">${{ ferias: "🏖️", cursos: "📚", dispensas: "🕐", folgas: "📅", trocas: "🔁", atestados: "🩺", avisos: "📌", todos: "📄" }[k] || ""}</span>${ABA_CURTA[k] && celular() ? ABA_CURTA[k] : t}</button>`).join("")}</div>
  ${corpo}`;
}
// escolher vários GMs: campo com sugestões + etiquetas
function seletorGms(id, rotulo) {
  const L = ui.lanc;
  return `<div class="sel-gms"><label>${rotulo} <input id="${id}" list="lg-nomes" placeholder="digite o nome" autocomplete="off"></label>
    <datalist id="lg-nomes">${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${esc(g.nome)}">`).join("")}</datalist>
    <div class="chips-gm">${chipsSel()}</div></div>`;
}
const chipsSel = () => ui.lanc.sel.map((g) => `<span class="chip-gm">${esc(nomeGm(g))}<button class="ic" data-act="lg-tirar" data-gm="${g}" aria-label="Tirar ${esc(nomeGm(g))}">×</button></span>`).join("") || `<span class="meta">nenhum GM escolhido</span>`;
// atualiza só as etiquetas, sem apagar o resto do formulário
const redesenharSel = () => { const c = document.querySelector(".chips-gm"); if (c) c.innerHTML = chipsSel(); redesenharParte(); };
// faixa do mês: um quadradinho por dia, pintado nos dias do período
function faixaMes(m, periodos, cls) {
  return `<div class="faixa-mes">${diasDoMes(m).map((d) => `<i class="${periodos.some(([a, b]) => a <= d && d <= b) ? cls : ""} ${[0, 6].includes(diaSemana(d)) ? "fds" : ""}" title="${ddmm(d)}"></i>`).join("")}</div>`;
}
const linkGm = (id) => `<button class="link" data-act="abrir-ficha" data-gm="${id}">${esc(nomeGm(id))}</button>`;
const buscaLanc = (n) => n > 4 ? `<div class="filtros"><input type="search" id="lf-busca" placeholder="Buscar GM" aria-label="Buscar GM"></div>` : "";
const btnExcluir = (o) => (ui.confirmar === o.id ? `<button class="btn perigo" data-act="apagar" data-id="${o.id}">Confirmar</button>` : `<button class="link" data-act="pre-apagar" data-id="${o.id}">Excluir</button>`);
const lancDe = (m) => ui.lanc.de?.startsWith(m) ? ui.lanc.de : hojeBase().startsWith(m) ? hojeBase() : `${m}-01`;
function lancFerias() {
  const m = ui.filtroLanc.mes, fs = data.ocorrencias.filter((o) => o.tipo === "FERIAS" && cobreMes(o, m)).sort((a, b) => a.de.localeCompare(b.de) || nomeGm(a.gm).localeCompare(nomeGm(b.gm)));
  const declarou = data.ocorrencias.filter((o) => o.tipo === "DISP_FERIAS" && o.de.startsWith(m) && !fs.some((f) => f.gm === o.gm));
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>Lançar férias</h2>
    <p class="dica">Escolha um ou vários GMs com o mesmo período. Nos dias de férias o GM sai da escala sozinho.</p>
    ${seletorGms("lg-gm", "GMs")}
    <div class="linha"><label>De <input type="date" id="lg-de" value="${lancDe(m)}"></label><label>Até <input type="date" id="lg-ate" value="${somaDias(lancDe(m), 29)}"></label></div>
    <label>REQ <input id="lg-req" placeholder="opcional"></label><label>Observação <input id="lg-obs" placeholder="opcional"></label>
    <button class="btn pri" data-act="lg-lancar" data-tipo="FERIAS">Lançar férias</button></section>
  <section class="painel"><div class="cab-lista"><h2>Férias em ${nomeMes(m).toLowerCase()} <span class="n">${fs.length}</span></h2>${buscaLanc(fs.length)}</div>
    ${declarou.length ? `<p class="aviso-falta">Declararam férias no sistema de folgas, mas ainda não têm férias lançadas: ${declarou.map((o) => `<button class="link" data-act="lg-por" data-gm="${o.gm}">${esc(nomeGm(o.gm))}</button>`).join(", ")}. <small>Clique no nome para lançar.</small></p>` : ""}
    ${fs.length ? `<div class="tabela-wrap"><table class="lanc lanc-per"><thead><tr><th>GM</th><th>Período</th><th>Dias</th><th class="faixa-th">${nomeMes(m)}</th><th>REQ</th><th></th></tr></thead><tbody>
      ${fs.map((o) => `<tr data-nome="${esc(nomeGm(o.gm).toLowerCase())}"><td><button class="link" data-act="abrir-ficha" data-gm="${o.gm}">${esc(nomeGm(o.gm))}</button></td>
        <td class="num"><input type="date" class="lg-data" data-oc="${o.id}" data-campo="de" value="${o.de}"> a <input type="date" class="lg-data" data-oc="${o.id}" data-campo="ate" value="${o.ate || o.de}"></td>
        <td class="num">${diasEntre(o.de, o.ate || o.de)}</td><td>${faixaMes(m, [[o.de, o.ate || o.de]], "fe")}</td><td class="num">${esc(o.req || "")}</td><td>${btnExcluir(o)}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="meta">Ninguém de férias neste mês.</p>`}</section></div>`;
}
function lancCursos() {
  const m = ui.filtroLanc.mes, cs = data.ocorrencias.filter((o) => (o.tipo === "CURSO" || (o.tipo === "PARTE" && o.curso)) && cobreMes(o, m));
  const grupos = new Map();
  for (const o of cs) { const k = o.curso || "Curso sem nome"; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(o); }
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>Lançar curso</h2>
    <label>Nome do curso <input id="lc-nome" list="lc-cursos" placeholder="ex.: Reciclagem de tiro"><datalist id="lc-cursos">${[...new Set(data.ocorrencias.filter((o) => o.curso).map((o) => o.curso))].map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label>
    <label>Local / detalhes <input id="lc-local" placeholder="opcional"></label>
    ${seletorGms("lg-gm", "GMs")}
    <div class="linha"><label>De <input type="date" id="lg-de" value="${lancDe(m)}"></label><label>Até <input type="date" id="lg-ate" value="${lancDe(m)}"></label></div>
    <div id="pt-bloco">${blocoParte("CURSO")}</div>
    <label>REQ <input id="lg-req" placeholder="opcional"></label>
    <button class="btn pri" data-act="lg-lancar" data-tipo="CURSO">Lançar curso</button></section>
  <section class="painel"><h2>Cursos em ${nomeMes(m).toLowerCase()} <span class="n">${grupos.size}</span></h2>
    ${[...grupos].map(([nome, os]) => `<div class="curso-card"><header><b>${esc(nome)}</b>${os[0].local ? ` <span class="meta">· ${esc(os[0].local)}</span>` : ""}<span class="meta"> · ${os.length} GM${os.length === 1 ? "" : "s"}</span>
        <button class="link" data-act="lc-mais" data-curso="${esc(nome)}">+ GM neste curso</button></header>
      <table class="lanc lanc-per"><tbody>${os.sort((a, b) => nomeGm(a.gm).localeCompare(nomeGm(b.gm))).map((o) => `<tr><td><button class="link" data-act="abrir-ficha" data-gm="${o.gm}">${esc(nomeGm(o.gm))}</button></td>
        <td class="num"><input type="date" class="lg-data" data-oc="${o.id}" data-campo="de" value="${o.de}"> a <input type="date" class="lg-data" data-oc="${o.id}" data-campo="ate" value="${o.ate || o.de}"></td>
        <td class="num">${o.tipo === "PARTE" ? `<button class="link" data-act="oc-mudar" data-id="${o.id}" title="Mudar o horário">${horaParte(o)}</button>` : "dia inteiro"}</td><td>${faixaMes(m, [[o.de, o.ate || o.de]], "cu")}</td><td>${btnExcluir(o)}</td></tr>`).join("")}</tbody></table></div>`).join("") || `<p class="meta">Nenhum curso neste mês.</p>`}</section></div>`;
}
// ---------- CURSO OU DISPENSA: dia inteiro, só uma parte ou a noite anterior ----------
const MOTIVOS_DISP = ["Teste psicológico", "Consulta", "Exame médico", "Audiência"];
const PT_DIA = [["inteiro", "Dia inteiro"], ["manha", "De manhã"], ["tarde", "À tarde"], ["outro", "Outro horário"]], PT_NOITE = [["", "Normal"], ["meia", "Sai à meia-noite"], ["inteira", "Noite toda"]];
const ptEstado = () => (ui.lanc.pt ||= { dia: "inteiro", noite: null, ini: "08:00", fim: "12:00" });
const servicoNoite = (gm, dia) => servicoDe(gm, somaDias(dia, -1)).filter((d) => d.fim > 1500 && d.ini < 1500); // o serviço que entra na madrugada do dia
const faixaDe = (l) => [Math.min(...l.map((d) => d.ini)), Math.max(...l.map((d) => d.fim))];
// O que será lançado para um GM, e em palavras simples o que acontece com o serviço dele
function planoParte(tipo, gm, de, ate, pt, extra = {}) {
  const os = [], sv = servicoDe(gm, de), nt = servicoNoite(gm, de), curso = tipo === "CURSO", txt = [], onde = (l) => postoPorId(l[0].posto)?.nome || "À disposição", id = novoId(), nome = curso ? { curso: extra.curso || "CURSO", ...(extra.local ? { local: extra.local } : {}) } : {}, geral = { ...(extra.req ? { req: extra.req } : {}), ...(extra.obs ? { obs: extra.obs } : {}) };
  const noite = pt.noite ?? (!curso && !sv.length && nt.length ? "meia" : "");
  const [a, b] = sv.length ? faixaDe(sv) : [420, 1140];
  if (pt.dia === "inteiro") {
    if (curso || sv.length || de !== ate) os.push({ id, tipo, gm, de, ate, ...nome, ...geral });
    txt.push(sv.length ? `sai do serviço das ${fmtHm(a)} às ${fmtHm(b)} em ${onde(sv)}` : "");
  } else {
    const [ini, fim] = pt.dia === "manha" ? [fmtHm(Math.min(420, a)), "13:00"] : pt.dia === "tarde" ? ["13:00", fmtHm(b > 780 ? Math.min(1140, b) : 1140)] : pt.dia === "meia" ? ["00:00", fmtHm(b > 1440 ? b : 1860)] : [pt.ini, pt.fim];
    if (ini && fim && ini !== fim) {
      let [x, y] = intervalo(ini, fim); const toca = (n) => sv.some((d) => sobrepoe(d.ini, d.fim, x + n, y + n) > 0); if (!toca(0) && toca(1440)) { x += 1440; y += 1440; }
      if (curso || toca(0) || de !== ate) os.push({ id, tipo: "PARTE", gm, de, ate, ini, fim, ...nome, ...geral });
      const resto = sv.flatMap((d) => [[d.ini, Math.min(d.fim, x)], [Math.max(d.ini, y), d.fim]]).filter(([p, q]) => q > p).sort((p, q) => p[0] - q[0]).reduce((l, [p, q]) => { if (l.length && l.at(-1)[1] >= p) l.at(-1)[1] = Math.max(q, l.at(-1)[1]); else l.push([p, q]); return l; }, []);
      txt.push(!sv.length ? "" : !toca(0) ? `já não trabalha nesse horário (serviço das ${fmtHm(a)} às ${fmtHm(b)})` : resto.length ? `trabalha ${resto.map(([p, q]) => `das ${fmtHm(p)} às ${fmtHm(q)}`).join(" e ")} em ${onde(sv)}` : `sai do serviço todo em ${onde(sv)}`);
    }
  }
  if (nt.length) {
    const vesp = somaDias(de, -1), [p, q] = faixaDe(nt), porque = extra.obs || (curso ? `Curso ${extra.curso || ""}`.trim() : ""), liga = { gm, de: vesp, ate: vesp, evento: de, ...(os.length ? { junto: id } : {}), ...(extra.req ? { req: extra.req } : {}), ...(porque ? { obs: porque } : {}) };
    if (noite === "meia") os.push({ id: novoId(), tipo: "PARTE", ini: "00:00", fim: fmtHm(q), ...liga });
    if (noite === "inteira") os.push({ id: novoId(), tipo: "DISPENSA", ...liga });
    txt.push(noite === "inteira" ? `não trabalha na noite de ${ddmm(vesp)} (${onde(nt)})` : `trabalha na noite de ${ddmm(vesp)} das ${fmtHm(p)} às ${noite === "meia" ? "00:00" : fmtHm(q)} em ${onde(nt)}`);
  }
  return { os, txt: txt.filter(Boolean).join("; ") || `não está de serviço em ${ddmm(de)}`, nada: !os.length, noite };
}
function blocoParte(tipo) {
  const m = ui.filtroLanc.mes, pt = ptEstado(), sel = ui.lanc.sel, de = $("#lg-de")?.value || lancDe(m), ate = [$("#lg-ate")?.value || de, de].sort()[1], comNoite = sel.filter((g) => servicoNoite(g, de).length), soNoite = tipo === "DISPENSA" && sel.length && comNoite.length === sel.length && !sel.some((g) => servicoDe(g, de).length);
  const pl = sel.map((g) => [g, planoParte(tipo, g, de, ate, pt)]), nv = pt.noite ?? pl.find(([g]) => comNoite.includes(g))?.[1].noite ?? "";
  // só as opções que fazem sentido para o serviço de quem foi escolhido
  const svs = sel.map((g) => servicoDe(g, de)).filter((l) => l.length).map(faixaDe), op = PT_DIA.filter(([k]) => k === pt.dia || !["manha", "tarde"].includes(k) || tipo === "CURSO" || !svs.length || svs.some(([a, b]) => k === "manha" ? a < 780 : a < 1140 && b > 780)).map(([k, t]) => [k, k === "inteiro" && tipo !== "CURSO" ? "Turno inteiro" : t]);
  if (pt.dia === "meia" || (tipo !== "CURSO" && svs.some(([, b]) => b > 1500))) op.splice(-1, 0, ["meia", "Sai à meia-noite"]);
  return `${soNoite ? "" : `<div class="pt-l"><span class="rot">${tipo === "CURSO" ? "Curso" : "Dispensar"}</span>${seletor("pt-dia", op, pt.dia, "Quanto do dia")}</div>
    ${pt.dia === "outro" ? `<div class="linha"><label>Das <input type="time" id="pt-ini" value="${pt.ini}"></label><label>Às <input type="time" id="pt-fim" value="${pt.fim}"></label></div>` : ""}`}
    ${comNoite.length ? `<div class="pt-l pt-noite"><span class="rot">${esc(juntarE(comNoite.slice(0, 3).map(nomeGm)))}${comNoite.length > 3 ? ` e mais ${comNoite.length - 3}` : ""} ${comNoite.length > 1 ? "trabalham" : "trabalha"} na noite anterior (${ddmm(somaDias(de, -1))})</span>${seletor("pt-noite", PT_NOITE, nv, "Noite anterior")}</div>` : ""}
    ${sel.length ? `<ul class="pt-prev">${pl.map(([g, x]) => `<li class="${x.nada ? "nada" : ""}"><b>${esc(nomeGm(g))}</b> ${esc(x.txt)}</li>`).join("")}</ul>` : ""}`;
}
const redesenharParte = () => { const c = $("#pt-bloco"); if (c) c.innerHTML = blocoParte(ui.lanc.aba === "cursos" ? "CURSO" : "DISPENSA"); };
function lancarParte(tipo, gms, de, ate, extra) {
  const pt = ptEstado(), pl = gms.map((g) => [g, planoParte(tipo, g, de, ate, pt, extra)]), os = pl.flatMap(([, x]) => x.os), sem = pl.filter(([, x]) => x.nada);
  if (pt.dia === "outro" && (!pt.ini || !pt.fim || pt.ini === pt.fim)) { toast("Confira o horário."); return; }
  if (sem.length) { toast(`${nomeGm(sem[0][0])}: ${sem[0][1].txt}. Nada foi lançado.`); return; }
  const nao = os.map((o) => o.tipo === "PARTE" && o.curso ? "" : impedeLancar(o)).filter(Boolean); if (nao.length) { toast(`${nao.slice(0, 3).join(". ")}. Nada foi lançado.`); return; }
  mudar(`${TIPOS[tipo]}${extra.curso ? ` ${extra.curso}` : ""}: ${gms.length === 1 ? nomeGm(gms[0]) : `${gms.length} GMs`} · ${ddmm(de)}${ate !== de ? ` a ${ddmm(ate)}` : ""}`, () => { data.ocorrencias.push(...os); ui.lanc.sel = []; delete ui.lanc.pt; ui.filtroLanc.mes = mesDe(os[0].de) === ui.filtroLanc.mes ? ui.filtroLanc.mes : mesDe(de); });
}
function lancDispensas() {
  const m = ui.filtroLanc.mes, ds = data.ocorrencias.filter((o) => (o.tipo === "DISPENSA" || (o.tipo === "PARTE" && !o.curso)) && cobreMes(o, m)).sort((a, b) => a.de.localeCompare(b.de) || nomeGm(a.gm).localeCompare(nomeGm(b.gm)));
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>Dispensar do serviço</h2>
    ${seletorGms("lg-gm", "GM")}
    <label>Motivo <input id="lg-obs" list="dp-motivos" placeholder="ex.: teste psicológico"><datalist id="dp-motivos">${[...new Set([...MOTIVOS_DISP, ...data.ocorrencias.filter((o) => ["DISPENSA", "PARTE"].includes(o.tipo) && !o.curso && o.obs && !o.junto).map((o) => o.obs)])].map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <label>Dia do teste, consulta… <input type="date" id="lg-de" value="${lancDe(m)}"></label>
    <div id="pt-bloco">${blocoParte("DISPENSA")}</div>
    <label>REQ <input id="lg-req" placeholder="opcional"></label>
    <button class="btn pri" data-act="lg-lancar" data-tipo="DISPENSA">Lançar dispensa</button>
    <p class="dica">As horas contam como trabalhadas.</p></section>
  <section class="painel"><div class="cab-lista"><h2>Dispensas em ${nomeMes(m).toLowerCase()} <span class="n">${ds.length}</span></h2>${buscaLanc(ds.length)}</div>
    ${ds.length ? `<div class="tabela-wrap"><table class="lanc"><thead><tr><th>Serviço de</th><th>GM</th><th>Dispensado</th><th>Motivo</th><th>REQ</th><th></th></tr></thead><tbody>
      ${ds.map((o) => `<tr data-nome="${esc(nomeGm(o.gm).toLowerCase())}"><td class="num"><button class="link" data-act="oc-mudar" data-id="${o.id}" title="Mudar">${perOc(o)}</button></td><td>${linkGm(o.gm)}</td><td>${o.tipo === "PARTE" ? horaParte(o) : "o turno todo"}</td><td>${esc(o.obs || "")}${o.evento && o.evento !== o.de ? ` <span class="meta">em ${ddmm(o.evento)}</span>` : ""}</td><td class="num">${esc(o.req || "")}</td><td>${btnExcluir(o)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="meta">Nenhuma dispensa neste mês.</p>`}</section></div>`;
}
// Troca de serviço: A trabalha no lugar de B num dia, e B devolve trabalhando no lugar de A em outro dia (mesmo REQ).
function servicoDe(gm, dia) { return calcularDia(data, dia).designacoes.filter((d) => d.gm === gm && (d.origem === "base" || d.nat === "troca") && d.nat !== "he"); }
function checarTroca(a, b, dia) {
  if (!a || !b || !dia) return "";
  const sa = servicoDe(a, dia), sb = calcularDia(data, dia).designacoes.filter((d) => d.gm === b && sa.some((x) => sobrepoe(x.ini, x.fim, d.ini, d.fim) > 0));
  if (!sa.length) return `${nomeGm(a)} não está escalado em ${ddmm(dia)}`;
  if (sb.length) return `${nomeGm(b)} já trabalha nesse horário em ${ddmm(dia)}`;
  return `${nomeGm(b)} cobre ${fmtHm(sa[0].ini)}–${fmtHm(sa.at(-1).fim)} em ${postoPorId(sa[0].posto)?.nome || "—"}`;
}
// O lançamento não teria efeito (ou poria alguém em dois lugares)? Devolve o motivo, ou "" se está certo
function impedeLancar(o) {
  const n = nomeGm(o.gm), dia = ddmm(o.de);
  if (["FOLGA", "FALTA", "BH_COMP"].includes(o.tipo)) {
    if (data.ocorrencias.some((x) => x.tipo === o.tipo && x.gm === o.gm && x.de === o.de)) return `${n} já tem ${TIPOS[o.tipo].toLowerCase()} em ${dia}`;
    if (!servicoDe(o.gm, o.de).length) return `${n} não está de serviço em ${dia}`;
  }
  if (["PARTE", "DISPENSA"].includes(o.tipo) && ATE(o) === o.de) {
    const sv = servicoDe(o.gm, o.de), pedaco = o.tipo === "PARTE" ? foraEmParte({ ocorrencias: [{ ...o, ate: o.de }] }, o.gm, o.de).flatMap(([a, b]) => [[a, b], [a + 1440, b + 1440]]) : [[0, 2880]];
    if (o.tipo === "DISPENSA" ? !sv.length : !sv.some((d) => pedaco.some(([a, b]) => sobrepoe(d.ini, d.fim, a, b) > 0)) && !data.ocorrencias.some((x) => x.id === o.id)) return sv.length ? `${n} não trabalha ${horaParte(o)} em ${dia}` : `${n} não está de serviço em ${dia}${servicoNoite(o.gm, o.de).length ? `. Para dispensar na noite anterior, use a data ${ddmm(somaDias(o.de, -1))}` : ""}`;
    if (o.tipo === "PARTE" && data.ocorrencias.some((x) => x.id !== o.id && x.tipo === "PARTE" && x.gm === o.gm && x.de <= o.de && ATE(x) >= o.de && sobrepoe(...intervalo(o.ini, o.fim), ...intervalo(x.ini, x.fim)) > 0)) return `${n} já está dispensado nesse horário em ${dia}`;
  }
  if (LONGOS.includes(o.tipo)) { // o mesmo afastamento duas vezes: melhor mudar o que já existe
    const x = data.ocorrencias.find((y) => y.id !== o.id && y.tipo === o.tipo && y.gm === o.gm && y.de <= (o.ate || o.de) && ATE(y) >= o.de);
    if (x) return `${n} já tem ${TIPOS[o.tipo].toLowerCase()} ${ATE(x) !== x.de ? `de ${ddmm(x.de)} a ${ddmm(ATE(x))}` : `em ${ddmm(x.de)}`}: mude as datas em Lançamentos`;
  }
  if (o.tipo === "TROCA") {
    if (!servicoDe(o.gm, o.de).length) return `${n} não está escalado em ${dia}`;
    if (/já trabalha/.test(checarTroca(o.gm, o.substituto, o.de))) return checarTroca(o.gm, o.substituto, o.de);
  }
  if (o.tipo === "REMANEJ" && (o.ate || o.de) === o.de && !calcularDia(data, o.de).designacoes.some((d) => d.gm === o.gm)) return `${n} não está de serviço em ${dia}`;
  if (o.tipo === "HE" || o.tipo === "BH_MAIS") {
    const [a, b] = intervalo(o.ini, o.fim), x = calcularDia(data, o.de).designacoes.find((d) => d.gm === o.gm && sobrepoe(a, b, d.ini, d.fim) > 0);
    if (x) return `${n} já está de serviço em ${dia}, das ${fmtHm(x.ini)} às ${fmtHm(x.fim)}`;
    if (foraEmParte(data, o.gm, o.de).some(([i, f]) => sobrepoe(a, b, i, f) > 0)) return `${n} está em curso ou dispensado nesse horário em ${dia}`;
  }
  return "";
}
function lancTrocas() {
  const m = ui.filtroLanc.mes, ts = data.ocorrencias.filter((o) => o.tipo === "TROCA" && o.de.startsWith(m)).sort((a, b) => a.de.localeCompare(b.de));
  const pares = new Map();
  for (const o of ts) { const k = o.par || o.id; if (!pares.has(k)) pares.set(k, []); pares.get(k).push(o); }
  const t = (ui.lanc.troca ||= {});
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>Lançar troca de serviço</h2>
    <p class="dica">Um GM trabalha no lugar do outro num dia e, se for o caso, o outro devolve em outro dia. Na escala, quem cobre aparece no lugar de quem saiu, sem hora extra.</p>
    <div class="linha"><label>GM que sai <input id="tr-a" list="lg-nomes" value="${esc(t.a ? nomeGm(t.a) : "")}" placeholder="nome"></label><label>GM que cobre <input id="tr-b" list="lg-nomes" value="${esc(t.b ? nomeGm(t.b) : "")}" placeholder="nome"></label></div>
    <datalist id="lg-nomes">${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${esc(g.nome)}">`).join("")}</datalist>
    <label>Dia do serviço de quem sai <input type="date" id="tr-dia1" value="${t.dia1 || ""}"></label>
    <p class="meta" id="tr-chk1">${esc(checarTroca(t.a, t.b, t.dia1))}</p>
    <label class="toggle"><input type="checkbox" id="tr-volta" ${t.volta !== false ? "checked" : ""}> Com devolução (o outro paga em outro dia)</label>
    <div id="tr-volta-campos" ${t.volta === false ? "hidden" : ""}><label>Dia em que o serviço é devolvido <input type="date" id="tr-dia2" value="${t.dia2 || ""}"></label>
    <p class="meta" id="tr-chk2">${esc(checarTroca(t.b, t.a, t.dia2))}</p></div>
    <label>REQ <input id="tr-req" value="${esc(t.req || "")}" placeholder="número do requerimento"></label>
    <button class="btn pri" data-act="tr-lancar">Lançar troca</button></section>
  <section class="painel"><div class="cab-lista"><h2>Trocas em ${nomeMes(m).toLowerCase()} <span class="n">${pares.size}</span></h2>${buscaLanc(pares.size)}</div>
    ${pares.size ? `<div class="tabela-wrap"><table class="lanc"><thead><tr><th>Dia</th><th>Sai</th><th>Cobre</th><th>Devolução</th><th>REQ</th><th></th></tr></thead><tbody>
      ${[...pares.values()].map((os) => { const [x, y] = os; return `<tr data-nome="${esc(os.map((o) => `${nomeGm(o.gm)} ${nomeGm(o.substituto)}`).join(" ").toLowerCase())}"><td class="num"><button class="link" data-act="oc-mudar" data-id="${x.id}" title="Mudar para outro dia">${ddmm(x.de)}</button></td><td>${linkGm(x.gm)}</td><td>${linkGm(x.substituto)}</td>
        <td class="num">${y ? `<button class="link" data-act="oc-mudar" data-id="${y.id}" title="Mudar para outro dia">${ddmm(y.de)}</button>: ${esc(nomeGm(y.substituto))} cobre ${esc(nomeGm(y.gm))}` : `<span class="meta">sem devolução</span>`}</td><td class="num">${esc(x.req || "")}</td>
        <td>${ui.confirmar === x.id ? `<button class="btn perigo" data-act="tr-apagar" data-par="${esc(x.par || x.id)}">Confirmar</button>` : `<button class="link" data-act="pre-apagar" data-id="${x.id}">Excluir</button>`}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<p class="meta">Nenhuma troca neste mês.</p>`}</section></div>`;
}
// Avisos e observações: aparecem no quadro do dia (e, se marcado, na folha) e podem ser dados como lidos
const avisosDoDia = (dia) => data.ocorrencias.filter((o) => o.tipo === "AVISO" && o.de <= dia && dia <= (o.ate || o.de));
const avisoLido = (o, dia) => (o.lidos || []).includes(dia);
function lancAvisos() {
  const m = ui.filtroLanc.mes, as = data.ocorrencias.filter((o) => o.tipo === "AVISO" && cobreMes(o, m)).sort((a, b) => a.de.localeCompare(b.de));
  const ed = ui.lanc.avisoEd ? data.ocorrencias.find((o) => o.id === ui.lanc.avisoEd) : null;
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>${ed ? "Editar aviso" : "Novo aviso"}</h2>
    <p class="dica">Fica em destaque no topo do quadro do dia (ou de cada dia do período) até alguém marcar como lido.</p>
    <div class="linha"><label>De <input type="date" id="av-de" value="${ed?.de || ui.dia}"></label><label>Até <input type="date" id="av-ate" value="${ed?.ate || ed?.de || ui.dia}"></label></div>
    <label>Aviso <textarea id="av-txt" rows="4" placeholder="ex.: Visita do prefeito à sede às 10h · VTR 1317 vai para revisão às 14h">${esc(ed?.texto || "")}</textarea></label>
    <label class="toggle"><input type="checkbox" id="av-folha" ${ed?.folha ? "checked" : ""}> Sair também na folha impressa</label>
    <button class="btn pri" data-act="av-salvar">${ed ? "Salvar" : "Lançar aviso"}</button>${ed ? `<button class="link" data-act="av-cancelar">cancelar</button>` : ""}</section>
  <section class="painel"><h2>Avisos em ${nomeMes(m).toLowerCase()} <span class="n">${as.length}</span></h2>
    ${as.length ? `<ul class="avisos-lista">${as.map((o) => { const dias = []; for (let d = o.de; d <= (o.ate || o.de); d = somaDias(d, 1)) dias.push(d); const lidos = dias.filter((d) => avisoLido(o, d)).length;
      return `<li><div class="av-cab"><span class="num">${ddmm(o.de)}${o.ate && o.ate !== o.de ? ` a ${ddmm(o.ate)}` : ""}</span>${o.folha ? `<span class="tag rem">na folha</span>` : ""}<span class="av-lido ${lidos === dias.length ? "ok" : ""}">${lidos === dias.length ? "✓ lido" : lidos ? `lido em ${lidos} de ${dias.length} dias` : "não lido"}</span>
        <button class="link" data-act="av-editar" data-id="${o.id}">editar</button>${btnExcluir(o)}</div><p>${esc(o.texto)}</p></li>`; }).join("")}</ul>` : `<p class="meta">Nenhum aviso neste mês.</p>`}</section></div>`;
}
function lancAtestados() {
  const m = ui.filtroLanc.mes, as = data.ocorrencias.filter((o) => ["ATESTADO", "LICENCA"].includes(o.tipo) && cobreMes(o, m)).sort((a, b) => a.de.localeCompare(b.de));
  return `<div class="cols-lanc"><section class="painel form-lanc"><h2>Lançar atestado ou licença</h2>
    ${seletorGms("lg-gm", "GM")}
    <label>Tipo <select id="la-tipo"><option value="ATESTADO">Atestado</option><option value="LICENCA">Licença</option></select></label>
    <div class="linha"><label>De <input type="date" id="lg-de" value="${ui.dia.startsWith(m) ? ui.dia : m + "-01"}"></label><label>Até <input type="date" id="lg-ate" value="${ui.dia.startsWith(m) ? ui.dia : m + "-01"}"></label></div>
    <label>REQ <input id="lg-req" placeholder="opcional"></label><label>Observação <input id="lg-obs" placeholder="ex.: licença-saúde"></label>
    <button class="btn pri" data-act="lg-lancar" data-tipo="ATESTADO">Lançar</button></section>
  <section class="painel"><div class="cab-lista"><h2>Atestados e licenças em ${nomeMes(m).toLowerCase()} <span class="n">${as.length}</span></h2>${buscaLanc(as.length)}</div>
    ${as.length ? `<div class="tabela-wrap"><table class="lanc lanc-per"><thead><tr><th>GM</th><th>Tipo</th><th>Período</th><th>Dias</th><th class="faixa-th">${nomeMes(m)}</th><th>REQ / obs</th><th></th></tr></thead><tbody>
      ${as.map((o) => `<tr data-nome="${esc(nomeGm(o.gm).toLowerCase())}"><td><button class="link" data-act="abrir-ficha" data-gm="${o.gm}">${esc(nomeGm(o.gm))}</button></td><td>${esc(TIPOS[o.tipo])}</td>
        <td class="num"><input type="date" class="lg-data" data-oc="${o.id}" data-campo="de" value="${o.de}"> a <input type="date" class="lg-data" data-oc="${o.id}" data-campo="ate" value="${o.ate || o.de}"></td>
        <td class="num">${diasEntre(o.de, o.ate || o.de)}</td><td>${faixaMes(m, [[o.de, o.ate || o.de]], "at")}</td><td>${esc([o.req, o.obs].filter(Boolean).join(" · "))}</td><td>${btnExcluir(o)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="meta">Nenhum atestado ou licença neste mês.</p>`}</section></div>`;
}
function lancFolgas() {
  const m = ui.filtroLanc.mes, L = ui.lanc;
  const fs = data.ocorrencias.filter((o) => o.tipo === "FOLGA" && o.de.startsWith(m));
  const disp = data.ocorrencias.filter((o) => o.tipo === "DISP_HE" && o.de.startsWith(m));
  const porGm = new Map();
  for (const o of fs) { if (!porGm.has(o.gm)) porGm.set(o.gm, []); porGm.get(o.gm).push(o); }
  const imp = L.import, doSis = (os) => os.some((o) => o.origem === "folgas-gmnh"), temSis = doSis(fs);
  return `<div class="cols-lanc largo"><section class="painel form-lanc"><h2>Lançar folga</h2>${seletorGms("lg-gm", "GM")}<label>Dia <input type="date" id="lg-de" value="${ui.dia.startsWith(m) ? ui.dia : m + "-01"}"></label>
    <button class="btn pri" data-act="lg-lancar" data-tipo="FOLGA">Lançar folga</button>
    <h3>Sistema de Folgas</h3>
    <p class="dica">${SERVIDOR ? "" : "No Sistema de Folgas, exporte o CSV da competência e escolha o arquivo aqui. "}As folgas entram na escala, e quem se ofereceu para HE aparece primeiro nas sugestões daquele dia.</p>
    ${SERVIDOR ? `<button class="btn pri" data-act="fg-buscar">Buscar do Sistema de Folgas (${MESES[Number(m.slice(5)) - 1]})</button><p class="dica">Consulta direto o Sistema de Folgas, só para leitura. Depois de aplicar uma vez, a escala avisa (selo no topo) quando algo mudar lá.</p>
    ${syncFolgas.comp[m]?.situacao === "OPEN" ? `<p class="meta">Escolha de folgas aberta no sistema${syncFolgas.comp[m].fecha ? ` até ${ddmm(syncFolgas.comp[m].fecha.slice(0, 10))}` : ""}: o ideal é trazer depois que fechar.</p>` : ""}
    ${data.folgasSync?.[m] ? `<p class="meta">Sincronizado com o Sistema de Folgas · ${Object.keys(data.folgasSync[m].linhas).length} pedidos. <button class="link" data-act="fm-conferir">Conferir alterações agora</button></p>` : ""}
    <details><summary class="meta">ou importar o arquivo CSV</summary>` : ""}
    <label class="arq">Arquivo CSV <input type="file" id="fg-arq" accept=".csv,text/csv"></label>${SERVIDOR ? "</details>" : ""}
    ${imp ? `<div class="prev-imp">${imp.competencia ? `<p class="meta">Competência <b>${esc(imp.competencia.rotulo || imp.competencia.mes)}</b> · ${esc({ OPEN: "escolha aberta", CLOSED: "escolha encerrada", CONSOLIDATED: "consolidada", SCHEDULED: "escolha ainda não abriu", DRAFT: "rascunho" }[imp.competencia.situacao] || imp.competencia.situacao)}</p>
      ${imp.competencia.situacao === "OPEN" ? `<p class="aviso-falta">A escolha de folgas ainda está aberta${imp.competencia.fecha ? ` até ${ddmm(imp.competencia.fecha.slice(0, 10))}` : ""}: os GMs ainda podem mudar. Dá para aplicar agora, mas a escala só vai avisar as mudanças depois que a escolha fechar.</p>` : ""}` : ""}<p><b>${imp.linhas.length}</b> GMs ${imp.competencia ? "no Sistema de Folgas" : "no arquivo"} · <b>${imp.linhas.filter((x) => x.gm).length}</b> encontrados${imp.linhas.some((x) => !x.gm) ? ` · <b class="ruim">${imp.linhas.filter((x) => !x.gm).length}</b> sem correspondência` : ""}</p>
      <table class="lanc"><thead><tr><th>No arquivo</th><th>Na escala</th><th>Folgas</th><th>HE</th></tr></thead><tbody>${imp.linhas.map((x, i) => `<tr class="${x.gm ? "" : "sem-par"}"><td>${esc(x.nome)}</td>
        <td><select data-imp="${i}"><option value="">— ignorar —</option>${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${g.id}" ${g.id === x.gm ? "selected" : ""}>${esc(g.nome)}</option>`).join("")}</select></td>
        <td class="num">${x.folgas.map(ddmm).join(", ")}${x.ferias ? " · férias" : ""}</td><td class="num">${x.he.length || ""}</td></tr>`).join("")}</tbody></table>
      <button class="btn pri" data-act="fg-aplicar">Aplicar na escala</button> <button class="link" data-act="fg-cancelar">Cancelar</button>
      <p class="dica">Aplicar de novo substitui o que veio do sistema de folgas nesses dias (folgas lançadas à mão ficam).</p></div>` : ""}</section>
  <section class="painel"><div class="cab-lista"><h2>Folgas em ${nomeMes(m).toLowerCase()} <span class="n">${fs.length}</span></h2>${porGm.size ? `<div class="filtros"><input type="search" id="lf-busca" placeholder="Buscar GM" aria-label="Buscar GM"></div>` : ""}</div>
    ${porGm.size ? `<div class="tabela-wrap"><table class="lanc"><thead><tr><th>GM</th><th>Folgas</th>${disp.length ? "<th>Disponível p/ HE</th>" : ""}</tr></thead><tbody>
      ${[...porGm].sort((a, b) => nomeGm(a[0]).localeCompare(nomeGm(b[0]))).map(([g, os]) => `<tr data-nome="${esc(nomeGm(g).toLowerCase())}"><td><button class="link" data-act="abrir-ficha" data-gm="${g}">${esc(nomeGm(g))}</button></td>
        <td>${os.sort((a, b) => a.de.localeCompare(b.de)).map((o) => `<span class="chip-gm ${ui.confirmar === o.id ? "sair" : ""}">${o.conv ? ddmm(o.de) : `<button class="link" data-act="oc-mudar" data-id="${o.id}" title="Mudar para outro dia">${ddmm(o.de)}</button>`}${ui.confirmar === o.id ? `<button class="btn perigo" data-act="apagar" data-id="${o.id}">Confirmar exclusão</button><button class="link" data-act="pre-apagar" data-id="">não</button>` : `<button class="ic" data-act="pre-apagar" data-id="${o.id}" aria-label="Excluir folga">×</button>`}</span>`).join("")}${temSis && !doSis(os) ? ` <small class="meta" title="Não veio do Sistema de Folgas">à mão</small>` : ""}</td>
        ${disp.length ? `<td class="num meta">${disp.filter((o) => o.gm === g).map((o) => ddmm(o.de)).join(", ")}</td>` : ""}</tr>`).join("")}</tbody></table></div>` : `<p class="meta">Nenhuma folga lançada neste mês.</p>`}</section></div>`;
}
// ---------- SINCRONIA COM O SISTEMA DE FOLGAS ----------
// O Sistema de Folgas é a fonte das folgas. data.folgasSync[mes] guarda o que já foi aplicado (ou ignorado) de cada pedido:
// { em, linhas: { idNoSistema: { versao, nome, gm, folgas, he, ferias, protocolo } } }. A escala só avisa o que mudou desde então.
// Escolha de folgas: no mês anterior (mais ou menos de 15 a 25) os GMs mudam à vontade; depois, só por solicitação.
// Enquanto a escolha está aberta a escala não avisa cada mudança; quando fecha, avisa que dá para trazer.
const syncFolgas = { mudancas: [], buscando: false, em: 0, comp: {}, prontos: [] };
const igualLista = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
const folgasDoSistemaNaEscala = (gm, mes) => data.ocorrencias.filter((o) => o.tipo === "FOLGA" && o.gm === gm && o.origem === "folgas-gmnh" && o.de.startsWith(mes)).map((o) => o.de).sort();
function diffFolgas(mes, linhas) {
  const snap = data.folgasSync?.[mes];
  if (!snap) return [];
  const out = [], vistos = new Set();
  const local = (gm, antes) => (gm && !igualLista(folgasDoSistemaNaEscala(gm, mes), antes) ? folgasDoSistemaNaEscala(gm, mes) : null);
  for (const l of linhas) {
    vistos.add(l.fgId);
    const a = snap.linhas[l.fgId];
    if (a && igualLista(a.folgas, l.folgas) && igualLista(a.he, l.he)) continue;
    const gm = a?.gm || acharGmPorNome(l.nome)?.id || "";
    out.push({ mes, fgId: l.fgId, nome: l.nome, gm, antes: a?.folgas || [], depois: l.folgas, heAntes: a?.he || [], heDepois: l.he, novo: !a, linha: l, local: local(gm, a?.folgas || []) });
  }
  for (const [id, a] of Object.entries(snap.linhas)) if (!vistos.has(id) && (a.folgas.length || a.he.length))
    out.push({ mes, fgId: id, nome: a.nome, gm: a.gm, antes: a.folgas, depois: [], heAntes: a.he, heDepois: [], excluido: true, linha: null, local: local(a.gm, a.folgas) });
  return out.filter((x) => !igualLista(x.antes, x.depois) || !igualLista(x.heAntes, x.heDepois));
}
// confere ao abrir a escala, no máximo uma vez por hora (o resultado fica guardado neste navegador)
async function conferirFolgas(forcar) {
  if (!SERVIDOR || syncFolgas.buscando) return;
  const atual = mesDe(hojeBase());
  const meses = [...new Set([...Object.keys(data.folgasSync || {}).filter((m) => m >= atual), atual, mesSeguinte(atual)])].sort().slice(0, 3);
  const usar = (res) => {
    syncFolgas.comp = Object.fromEntries(Object.entries(res).map(([m, r]) => [m, r.competencia]));
    // durante a escolha aberta não avisa cada mudança
    syncFolgas.mudancas = Object.entries(res).filter(([, r]) => r.competencia?.situacao !== "OPEN").flatMap(([m, r]) => diffFolgas(m, r.linhas));
    syncFolgas.prontos = Object.entries(res).filter(([m, r]) => !data.folgasSync?.[m] && ["CLOSED", "CONSOLIDATED"].includes(r.competencia?.situacao)).map(([m]) => m);
  };
  let cache = null;
  try { cache = JSON.parse(localStorage.getItem("folgas-cache2") || "null"); } catch { /* sem armazenamento */ }
  if (!forcar && cache && Date.now() - cache.em < 3600e3 && meses.every((m) => m in cache.meses)) { usar(Object.fromEntries(Object.entries(cache.meses).filter(([, r]) => r))); syncFolgas.em = cache.em; mostrarSeloFolgas(); return; }
  syncFolgas.buscando = true; syncFolgas.tentou = Date.now();
  try {
    const res = {};
    for (const m of meses) { const { status, corpo } = await api(`/api/folgas?mes=${m}`); res[m] = status === 200 ? { linhas: corpo.linhas, competencia: corpo.competencia } : null; }
    syncFolgas.em = Date.now();
    try { localStorage.setItem("folgas-cache2", JSON.stringify({ em: syncFolgas.em, meses: res })); } catch { /* ignora */ }
    usar(Object.fromEntries(Object.entries(res).filter(([, r]) => r)));
  } catch { /* sem conexão: tenta na próxima vez */ }
  syncFolgas.buscando = false;
  mostrarSeloFolgas();
  if (ui.drawer?.tipo === "folgasmud") render();
}
// só para os testes automáticos (página aberta como arquivo local)
if (typeof location !== "undefined" && location.protocol === "file:") window.__testeFolgas = { diffFolgas, registrarFolgas, syncFolgas, get data() { return data; }, calcularDia, abrirMenu, opcoesSoltar, get ui() { return ui; }, render: () => { mostrarSeloFolgas(); render(); } };
function mostrarSeloFolgas() {
  const el = $("#selo-folgas"); if (!el) return;
  // recalcula com o que está guardado (o escalante pode ter aplicado algo em outra aba)
  const n = syncFolgas.mudancas.length, pr = syncFolgas.prontos;
  el.hidden = !n && !pr.length;
  el.textContent = n ? `Folgas: ${n} alteraç${n === 1 ? "ão" : "ões"}` : `Folgas de ${MESES[Number(pr[0]?.slice(5)) - 1]} prontas para trazer`;
}
// o que a mudança causa na escala
function efeitoMudanca(x) {
  if (!x.gm) return "GM não encontrado na escala";
  const ent = x.depois.filter((d) => !x.antes.includes(d)), sai = x.antes.filter((d) => !x.depois.includes(d)), fx = [];
  for (const d of ent) { const des = calcularDia(data, d).designacoes.find((y) => y.gm === x.gm && y.posto && y.nat !== "he"); fx.push(des ? `abre vaga em ${postoPorId(des.posto)?.nome} (${ddmm(d)})` : `folga em ${ddmm(d)}`); }
  for (const d of sai) fx.push(trabalhaNoDia(data, gmPorId(x.gm), d) ? `volta a trabalhar em ${ddmm(d)}` : `sai a folga de ${ddmm(d)}`);
  const he = x.heDepois.filter((d) => !x.heAntes.includes(d)).length;
  if (he) fx.push(`+${he} dia${he === 1 ? "" : "s"} disponível para HE`);
  return fx.join(" · ");
}
function registrarFolgas(x) {
  const s = ((data.folgasSync ||= {})[x.mes] ||= { linhas: {} });
  s.em = new Date().toISOString();
  if (x.excluido) delete s.linhas[x.fgId];
  else s.linhas[x.fgId] = { versao: x.linha.versao, nome: x.linha.nome, gm: x.gm, folgas: x.depois, he: x.heDepois, ferias: !!x.linha.ferias, protocolo: x.linha.protocolo || "" };
}
// folgas do sistema que a escalante passou para outro dia aqui na escala: dia de lá → dia daqui
const folgasMovidas = (gm, mes) => new Map(data.ocorrencias.filter((o) => o.gm === gm && o.tipo === "FOLGA" && o.eraDe?.startsWith(mes)).map((o) => [o.eraDe, o.de]));
function aplicarFolgasNaEscala(x) {
  if (!x.gm) return;
  const saiu = x.antes.filter((d) => !x.depois.includes(d)); // saiu de lá: a mesma folga lançada à mão também sai, senão a pessoa não volta para a escala
  data.ocorrencias = data.ocorrencias.filter((o) => !(o.gm === x.gm && o.tipo === "FOLGA" && !o.conv && !o.origem && saiu.includes(o.de)));
  const foi = folgasMovidas(x.gm, x.mes);
  data.ocorrencias = data.ocorrencias.filter((o) => !(o.gm === x.gm && o.origem === "folgas-gmnh" && ["FOLGA", "DISP_HE"].includes(o.tipo) && (o.eraDe || o.de).startsWith(x.mes)));
  for (const d0 of x.depois) for (const d of [x.antes.includes(d0) && foi.get(d0) || d0]) if (!data.ocorrencias.some((o) => o.tipo === "FOLGA" && o.gm === x.gm && o.de === d)) data.ocorrencias.push({ id: novoId(), tipo: "FOLGA", gm: x.gm, de: d, origem: "folgas-gmnh", ...(d !== d0 ? { eraDe: d0 } : {}), ...(x.linha?.protocolo ? { req: x.linha.protocolo } : {}) });
  for (const d of x.heDepois) data.ocorrencias.push({ id: novoId(), tipo: "DISP_HE", gm: x.gm, de: d, origem: "folgas-gmnh" });
}
function drawerFolgasMud() {
  const ms = syncFolgas.mudancas, lista = (ds) => (ds.length ? ds.map(ddmm).join(", ") : "—");
  return `<div class="dw-head"><div><p class="eyebrow">Sistema de Folgas</p><h2>${ms.length} alteraç${ms.length === 1 ? "ão" : "ões"}</h2>
    <p class="meta">O que mudou no Sistema de Folgas desde a última vez que foi aplicado na escala${syncFolgas.em ? ` · conferido às ${new Date(syncFolgas.em).toTimeString().slice(0, 5)}` : ""}. Nada muda na escala até você aplicar.</p></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">
    ${ms.length ? `<div class="linha"><button class="btn pri" data-act="fm-todas">Aplicar todas</button><button class="link" data-act="fm-conferir">Conferir de novo</button></div>
    <ul class="fm-lista">${ms.map((x, i) => `<li class="${x.local ? "conflito" : ""}"><div class="fm-cab"><b>${esc(x.gm ? nomeGm(x.gm) : x.nome)}</b> <span class="meta">${x.novo ? "pedido novo" : x.excluido ? "pedido excluído no sistema" : "pedido alterado"} · ${MESES[Number(x.mes.slice(5)) - 1]}</span></div>
      <div class="fm-dif">Folgas: <s>${lista(x.antes)}</s> → <b>${lista(x.depois)}</b>${!igualLista(x.heAntes, x.heDepois) ? `<br><span class="meta">Disponível para HE: ${lista(x.heDepois)}</span>` : ""}</div>
      ${x.local ? `<div class="fm-local">Na escala estava diferente (alterada à mão): <b>${lista(x.local)}</b></div>` : ""}
      <div class="fm-efeito">${esc(efeitoMudanca(x))}</div>
      <div class="linha">${x.gm ? `<button class="btn" data-act="fm-aplicar" data-i="${i}">${x.local ? "Usar o do sistema" : "Aplicar"}</button>` : ""}<button class="link" data-act="fm-ignorar" data-i="${i}">${x.local ? "Manter o da escala" : "Ignorar"}</button></div></li>`).join("")}</ul>`
    : `<p class="tudo-ok">Escala e Sistema de Folgas estão iguais.</p><button class="link" data-act="fm-conferir">Conferir de novo</button>`}
  </div>`;
}
// nome vindo de outro sistema → GM da escala (igual, ou contido sem ambiguidade)
function acharGmPorNome(nome) {
  const n = norm(nome), ativos = data.gms.filter((g) => g.ativo !== false);
  return ativos.find((g) => norm(g.nome) === n) || (() => { const c = ativos.filter((g) => n.split(" ").includes(norm(g.nome)) || norm(g.nome).split(" ").includes(n)); return c.length === 1 ? c[0] : null; })();
}
// lê o CSV do Sistema de Folgas: "NOME DO GM";"FOLGA 1";"FOLGA 2";"FÉRIAS NO MÊS";"DISPONIBILIDADE HORA EXTRA";"PROTOCOLO";"VERSÃO"
function lerCsvFolgas(txt) {
  const linhas = txt.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const cel = (l) => (l.match(/("([^"]|"")*"|[^;]*)(;|$)/g) || []).map((c) => c.replace(/;$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').replace(/^'/, "").trim()).slice(0, -1).concat([]);
  const cab = cel(linhas[0]).map((c) => norm(c));
  const col = (nome) => cab.findIndex((c) => c.includes(norm(nome)));
  const iN = col("nome"), iF = cab.map((c, i) => (c.startsWith("folga") ? i : -1)).filter((i) => i >= 0), iFe = col("ferias"), iHe = col("hora extra"), iP = col("protocolo");
  if (iN < 0) return null;
  const achar = acharGmPorNome;
  const iso = (v) => { const t = String(v || "").trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; const b = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return b ? `${b[3]}-${b[2].padStart(2, "0")}-${b[1].padStart(2, "0")}` : ""; };
  return { linhas: linhas.slice(1).map((l) => { const c = cel(l), g = achar(c[iN] || "");
    return { nome: c[iN] || "", gm: g?.id || "", folgas: iF.map((i) => iso(c[i])).filter(Boolean), ferias: iFe >= 0 && /^sim$/i.test(c[iFe] || ""), he: iHe >= 0 ? (c[iHe] || "").split(/[,\s]+/).map(iso).filter(Boolean) : [], protocolo: iP >= 0 ? c[iP] || "" : "" }; }).filter((x) => x.nome) };
}
function vLancTodos() {
  const fl = ui.filtroLanc;
  const lista = data.ocorrencias.filter((o) => fl.req ? o.req === fl.req : (!fl.tipo || o.tipo === fl.tipo) && (o.de.startsWith(fl.mes) || (o.ate || o.de).startsWith(fl.mes) || (o.de < fl.mes && (o.ate || o.de) > fl.mes)))
    .sort((a, b) => b.de.localeCompare(a.de) || (a.id < b.id ? 1 : -1));
  const contagem = {}, junto = new Map(); // sem filtro, as folgas de um dia viram uma linha só (a busca acha pelo nome)
  if (!fl.req && !fl.tipo) for (const o of lista) if (["FOLGA", "DISP_HE"].includes(o.tipo) && !o.conv && (!o.ate || o.ate === o.de)) { const k = o.tipo + o.de; junto.set(k, [...(junto.get(k) || []), o]); }
  const grupo = (o) => { const g = junto.get(o.tipo + o.de); return g?.length > 1 && g.includes(o) ? g : null; }, linhas = lista.filter((o) => { const g = grupo(o); return !g || g[0] === o; });
  const linhaGrupo = (g) => `<tr data-dia="${g[0].de}" data-nome="${esc(g.map((o) => nomeGm(o.gm) + " " + (o.req || "")).join(" ").toLowerCase())}"><td class="num">${ddmm(g[0].de)}</td><td><span class="tipo t-${g[0].tipo}">${esc(TIPOS[g[0].tipo])}</span></td><td>${g.length} GMs</td><td class="lista-gms" colspan="2">${g.map((o) => nomeGm(o.gm)).sort((a, b) => a.localeCompare(b)).map(esc).join(", ")}</td><td><button class="link" data-act="lanc-tipo" data-tipo="${g[0].tipo}">Abrir</button></td></tr>`;
  for (const o of lista) contagem[o.tipo] = (contagem[o.tipo] || 0) + 1;
  return `<div class="cols-lanc">
  <section class="painel form-lanc"><h2>Novo lançamento</h2>
    <p class="dica">Tudo o que foge da escala ideal é um lançamento. A escala de cada dia e o livro de horas se recalculam sozinhos.</p>
    <label>Tipo <select id="l-tipo">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${k === ui.form.tipo ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    ${camposForm(ui.form.tipo)}
    <label>REQ <input id="l-req" value="${esc(ui.form.req || "")}" placeholder="número do requerimento"></label>
    <label>Observação <input id="l-obs" value="${esc(ui.form.obs || "")}" placeholder="opcional"></label>
    <button class="btn pri" data-act="lancar">Lançar</button>
  </section>
  <section class="painel"><div class="cab-lista"><h2>${fl.req ? `REQ ${esc(fl.req)}${sentidoReq(fl.req) ? ` · ${esc(TIPOS_REQ[sentidoReq(fl.req)])}` : ""} <button class="link" data-act="limpar-req">ver todos os lançamentos</button>` : `Lançamentos · ${nomeMes(fl.mes)}`}</h2>
    <div class="filtros"><select id="lf-tipo" aria-label="Filtrar por tipo"><option value="">Todos os tipos</option>${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${k === fl.tipo ? "selected" : ""}>${v}${contagem[k] ? ` (${contagem[k]})` : ""}</option>`).join("")}</select>
    <input type="search" id="lf-busca" placeholder="Buscar GM ou REQ" aria-label="Buscar GM ou REQ"></div></div>
    <div class="tabela-wrap"><table class="lanc"><thead><tr><th>Data</th><th>Tipo</th><th>GM</th><th>Detalhe</th><th>REQ</th><th></th></tr></thead><tbody>
    ${linhas.slice(0, 400).map((o) => grupo(o) ? linhaGrupo(grupo(o)) : `<tr data-nome="${esc((nomeGm(o.gm) + " " + (o.substituto ? nomeGm(o.substituto) : "") + (o.gms || []).map((x) => " " + nomeGm(x.gm)).join("") + " " + (o.req || "")).toLowerCase())}">
      <td class="num">${[...TIRA_DA_ESCALA, "PARTE"].includes(o.tipo) && !o.conv ? `<button class="link" data-act="oc-mudar" data-id="${o.id}" title="Mudar a data">` : "<span>"}${ddmm(o.de)}${o.ate && o.ate !== o.de ? `–${ddmm(o.ate)}` : ""}${[...TIRA_DA_ESCALA, "PARTE"].includes(o.tipo) && !o.conv ? "</button>" : "</span>"}</td><td><span class="tipo t-${o.tipo}">${esc(nomeTipo(o))}</span></td>
      <td>${o.gm ? `<button class="link" data-act="abrir-ficha" data-gm="${o.gm}">${esc(nomeGm(o.gm))}</button>` : esc(postoPorId(o.posto)?.nome)}</td><td>${descreveOc(o)}</td><td class="num">${esc(o.req || "")}</td>
      <td>${ui.confirmar === o.id ? `<button class="btn perigo" data-act="apagar" data-id="${o.id}">Confirmar</button>` : `<button class="link" data-act="pre-apagar" data-id="${o.id}">Excluir</button>`}</td></tr>`).join("")}
    </tbody></table></div>${linhas.length > 400 ? `<p class="dica">Mostrando 400 de ${linhas.length}. Filtre por tipo.</p>` : ""}
  </section></div>`;
}

// ---------- MÊS ----------
const COD = { S: ["S", "s"], TR: ["T", "tr"], HE: ["", "he"], "BH+": ["", "bh"], FOLGA: ["F", "f"], FERIAS: ["FÉ", "fe"], LICENCA: ["L", "l"], ATESTADO: ["A", "l"], CURSO: ["C", "l"], DISPENSA: ["D", "l"], BH_COMP: ["BH", "bhc"], TROCA: ["T", "tr"] };
function anteriorDe(m) { const [y, mm] = m.split("-").map(Number); return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`; }
const faixaTopo = (n, dica, txt, bt = "") => `<section class="pn-topo n${n}"><div><h2>${txt}</h2>${dica ? `<p class="pn-hj">${dica}</p>` : ""}</div>${bt}</section>`;
const seletor = (act, itens, atual, rot) => `<div class="pn-modos" role="group" aria-label="${rot}">${itens.map(([k, t]) => `<button data-act="${act}" data-m="${k}" class="${k === atual ? "on" : ""}" aria-pressed="${k === atual}">${t}</button>`).join("")}</div>`;
// rodízio da hora extra: quando cada GM fez e quando recebeu oferta pela última vez
let cacheRodizio = { v: -1, dia: "", m: null };
function rodizioHE() {
  const hj = hojeBase(); if (cacheRodizio.v === data._versao && cacheRodizio.dia === hj) return cacheRodizio.m;
  const r = new Map(data.gms.map((g) => [g.id, { feita: "", fixa: false, oferta: "", resp: null, disp: [], fora: null }]));
  let m = mesDe(hj); for (let n = 0; n < 12 && m >= (data.config.mesInicial || m); n++, m = anteriorDe(m)) for (const [gm, ds] of horasDoMes(data, m)) { const x = r.get(gm); if (!x || x.feita) continue; for (const [d, c] of Object.entries(ds)) if (d <= hj && c.min > 0 && d > x.feita) { x.feita = d; x.fixa = !c.manual && c.fixa >= c.min; } }
  // total do mês digitado à mão não tem dia: vale o mês
  for (const c of data.controle || []) if (c.tipo === "HE" && c.ajusteMes && Number(c.min) > 0) { const x = r.get(c.gm), f = [diasDoMes(c.ajusteMes).at(-1), hj].sort()[0]; if (x && c.ajusteMes <= mesDe(hj) && mesDe(x.feita || "0") < c.ajusteMes) Object.assign(x, { feita: f, fixa: false, soMes: c.ajusteMes }); }
  const dia = (iso) => { const t = new Date(iso); return isNaN(t) ? "" : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
  for (const o of data.ocorrencias) {
    if (o.tipo === "OFERTA") for (const g of o.gms || []) { const x = r.get(g.gm); if (!x || g.estado === "cancelada") continue; const q = g.em || o.criada || "", d = (q && dia(q)) || o.de; if (!x.oferta || (q || d) >= x.quando) Object.assign(x, { oferta: d, quando: q || d, resp: { estado: g.estado, de: o.de, fechada: o.fechada } }); }
    else if (o.tipo === "DISP_HE" && o.de >= hj) r.get(o.gm)?.disp.push(o.de);
    else if (LONGOS.includes(o.tipo) && o.de <= hj && hj <= (o.ate || o.de)) { const x = r.get(o.gm); if (x) x.fora = o; }
  }
  cacheRodizio = { v: data._versao, dia: hj, m: r }; return r;
}
const quandoFez = (x, hj) => (x.soMes ? `em ${MESES[Number(x.soMes.slice(5)) - 1].toLowerCase()}` : haDias(x.feita, hj));
const linhaRodizio = (gm) => { const x = rodizioHE().get(gm), hj = hojeBase(), R = { confirmou: "aceitou", recusou: "recusou", oferecida: "sem resposta" }; return x && (x.feita || x.oferta) ? `<p class="ps-rod">${[x.feita && `Fez hora extra ${quandoFez(x, hj)}`, x.oferta && `${x.feita ? "última" : "Última"} oferta ${haDias(x.oferta, hj)} (${R[x.resp.estado]})`].filter(Boolean).join(" · ")}</p>` : ""; };
const haDias = (d, hj) => { if (!d) return ""; const n = Math.round((Date.parse(hj) - Date.parse(d)) / 864e5); return n < 0 ? "" : n === 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`; };
const MAIS_HORAS = [["Hora extra", [["f0", "Sem registro de ter feito"], ["f15", "Não faz há 15 dias ou mais"], ["f30", "Não faz há 30 dias ou mais"]]], ["Oferta", [["o0", "Sem registro de oferta"], ["o15", "Sem oferta há 15 dias ou mais"], ["o30", "Sem oferta há 30 dias ou mais"], ["rec", "Recusou neste mês"], ["esp", "Ainda não respondeu"]]], ["Outros", [["disp", "Se ofereceu para fazer"], ["fer", "Férias em boa parte do mês"], ["pode", "Sem quem está de férias ou licença"], ["mao", "Corrigidos à mão"], ["nao", "Não faz hora extra"]]]];
const ORDEM_HORAS = [["nome", "Nome"], ["soma", "Menos horas primeiro"], ["soma-", "Mais horas primeiro"], ["feita", "Há mais tempo sem fazer"], ["feita-", "Fez por último"], ["oferta", "Há mais tempo sem oferta"], ["oferta-", "Recebeu oferta por último"]];
function vMes() {
  const m = ui.mes, f = ui.filtroMes, ctl = controleMes(data, m), horas = horasDoMes(data, m), dias = diasDoMes(m), hj = hojeBase(), teto = data.config.tetoHE * 60;
  const nomeProx = MESES[Number(mesSeguinte(m).slice(5)) - 1], nomeAnt = MESES[Number(anteriorDe(m).slice(5)) - 1], L = (g) => ctl.get(g.id) || {};
  const noMes = (g) => !(g.entrada && g.entrada > dias.at(-1)) && !(g.ativo === false && !(g.saida && g.saida > dias[0])), tem = (l) => l.total || l.prevista, passou = (l) => (l.total || 0) + (l.prevista || 0) > teto;
  const base = data.gms.filter((g) => noMes(g) && (!f.equipe || vigente(g, dias.at(-1)).equipe === f.equipe)), rod = rodizioHE(), R = (g) => rod.get(g.id), corrigido = (g) => Object.values(L(g).manual || {}).some(Boolean) || Object.values(horas.get(g.id) || {}).some((c) => c.manual);
  const ofMes = new Map(); for (const o of data.ocorrencias) if (o.tipo === "OFERTA" && o.de.startsWith(m)) for (const x of o.gms || []) if (x.estado !== "cancelada") { const y = ofMes.get(x.gm) || { n: 0, sim: 0, nao: 0, esp: 0 }; y.n++; if (x.estado === "confirmou") y.sim++; else if (x.estado === "recusou") y.nao++; else if (!o.fechada && o.de >= hj) y.esp++; ofMes.set(x.gm, y); }
  const O = (g) => ofMes.get(g.id) || { n: 0, sim: 0, nao: 0, esp: 0 }, antes = (n) => somaDias(hj, -n), soma2 = (g) => (L(g).he || 0) + (L(g).prevista || 0);
  const filtros = { com: (g) => tem(L(g)), sem: (g) => !tem(L(g)) && !g.naoFazHE, acima: (g) => passou(L(g)), mao: corrigido, f0: (g) => !g.naoFazHE && !R(g).feita, f15: (g) => !g.naoFazHE && R(g).feita <= antes(15), f30: (g) => !g.naoFazHE && R(g).feita <= antes(30), o0: (g) => !g.naoFazHE && !R(g).oferta, o15: (g) => !g.naoFazHE && R(g).oferta <= antes(15), o30: (g) => !g.naoFazHE && R(g).oferta <= antes(30), rec: (g) => O(g).nao > 0, esp: (g) => O(g).esp > 0, fer: (g) => (feriasNoMes(data, m).get(g.id)?.dias || 0) >= FERIAS_LONGAS, disp: (g) => R(g).disp.length > 0, pode: (g) => !R(g).fora && !g.naoFazHE, nao: (g) => !!g.naoFazHE };
  const lista = base.filter((g) => (!f.so || filtros[f.so](g)) && (!f.mais || filtros[f.mais](g))), resumo = (ui.horasVer ||= lerPref("escala-horas", "resumo")) === "resumo";
  // a ordem só muda quando se clica no título da coluna: a linha não foge enquanto se digita
  const chave = `${m}|${f.ordem}|${f.desc}`, val = { nome: (g) => g.nome, he: (g) => L(g).he, prevista: (g) => L(g).prevista, transporte: (g) => L(g).transporte, paga: (g) => L(g).paga, proximo: (g) => L(g).proximo, soma: soma2, feita: (g) => R(g)?.feita || "", oferta: (g) => R(g)?.quando || "", ofs: (g) => O(g).n, disp: (g) => R(g)?.disp.length || 0 }[f.ordem];
  if (ui.ordemHoras?.chave !== chave) { const s = [...data.gms].sort((a, b) => { if (f.ordem !== "nome" && !a.naoFazHE !== !b.naoFazHE) return a.naoFazHE ? 1 : -1; const x = val(a), y = val(b); return (typeof x === "string" ? x.localeCompare(y) : (x || 0) - (y || 0)) * (f.desc ? -1 : 1) || a.nome.localeCompare(b.nome); }); ui.ordemHoras = { chave, pos: new Map(s.map((g, i) => [g.id, i])) }; }
  const pos = (g) => ui.ordemHoras.pos.get(g.id) ?? 1e6; lista.sort((a, b) => pos(a) - pos(b));
  const q = norm(f.q || ""), th = (k, t, tit) => `<th class="r ${f.ordem === k ? "ord" : ""} c-${k}" title="${tit}. Clique para ordenar" aria-sort="${f.ordem === k ? (f.desc ? "descending" : "ascending") : "none"}"><button data-act="hr-ord" data-k="${k}">${t}${f.ordem === k ? (f.desc ? " ▾" : " ▴") : ""}</button></th>`;
  const mes = (g, k) => { const l = L(g), man = l.manual?.[k]; return `<td class="r ed ${man ? "man" : ""} ${k === "he" ? "tot" : ""} ${k === "he" && l.total > teto ? "acima" : ""}" data-hg="${g.id}" data-hc="${k}"${man ? ` title="Corrigido à mão. Apague para voltar ao automático"` : ""}>${hhmm(l[k]) || (man ? "0" : "")}</td>`; };
  const cel = (g, d, c) => { const fora = (g.entrada && d < g.entrada) || (g.ativo === false && g.saida && d >= g.saida); return `<td class="h ed ${d > hj ? "fut" : ""} ${[0, 6].includes(diaSemana(d)) ? "fds" : ""} ${c?.manual ? "man" : ""} ${c?.obs ? "obs" : ""} ${fora ? "nao" : ""}" data-hg="${g.id}" data-hc="${d}"${c?.manual ? ` title="${esc(`${c.obs ? `${c.obs} · ` : ""}corrigido à mão (pela escala: ${fmtHoras(c.auto || 0)})`)}"` : ""}>${c?.manual ? hhmm(c.min) || "0" : c ? hhmm(c.min) : ""}</td>`; };
  const soma = (fn) => lista.reduce((t, g) => t + (fn(g) || 0), 0), n = (k) => base.filter(filtros[k]).length;
  const ordAtual = `${f.ordem}${f.desc && f.ordem !== "nome" ? "-" : ""}`, filtrando = f.so || f.mais || f.equipe || f.q;
  const barra = `<div class="barra hr-barra"><div class="datas"><button class="ic" data-act="mes" data-n="-1" aria-label="Mês anterior">‹</button><h2 class="titulo-mes">${nomeMes(m)}</h2><button class="ic" data-act="mes" data-n="1" aria-label="Próximo mês">›</button></div>
    ${seletor("hr-ver", [["resumo", "Controle"], ["dias", "Dia a dia"]], resumo ? "resumo" : "dias", "Como ver")}
    ${seletor("hr-so", [["", "Todos"], ["sem", `Sem horas (${n("sem")})`], ["com", "Com horas"], ["acima", `${celular() ? "+" : "Acima de "}${data.config.tetoHE}h (${n("acima")})`]], f.so, "Quem mostrar")}
    <div class="filtros"><select id="m-mais" aria-label="Mais filtros" class="${f.mais ? "on" : ""}"><option value="">Mais filtros</option>${MAIS_HORAS.map(([t, l]) => `<optgroup label="${t}">${l.map(([k, x]) => `<option value="${k}" ${k === f.mais ? "selected" : ""}>${x} (${n(k)})</option>`).join("")}</optgroup>`).join("")}</select>
    <select id="m-ord" aria-label="Ordenar por">${ORDEM_HORAS.some(([k]) => k === ordAtual) ? "" : `<option value="" selected>Pela coluna clicada</option>`}${ORDEM_HORAS.map(([k, t]) => `<option value="${k}" ${k === ordAtual ? "selected" : ""}>${k === "nome" ? "Ordem: nome" : t}</option>`).join("")}</select>
    <select id="m-eq" aria-label="Equipe"><option value="">Todas as equipes</option>${data.equipes.map((e) => `<option value="${e.id}" ${e.id === f.equipe ? "selected" : ""}>${esc(rotuloEquipe(e, m + "-01"))}</option>`).join("")}</select>
    <input type="search" id="m-busca" placeholder="Buscar GM" aria-label="Buscar GM" value="${esc(f.q || "")}"></div></div><p class="hr-qt"><b>${lista.filter((g) => !q || norm(g.nome).includes(q)).length}</b> de ${data.gms.filter(noMes).length} GMs${filtrando ? ` <button class="link" data-act="hr-limpar">Limpar filtros</button>` : ""}${resumo && data.config.mesInicial ? ` <small>Registro desde ${nomeMes(data.config.mesInicial).toLowerCase()}. Clique no título da coluna para ordenar.</small>` : ""}</p>`;
  if (resumo) return barra + resumoHoras({ lista, L, R, O, soma2, teto, hj, q, th, f, m });
  return `${barra}<p class="mes-frase"><span class="so-pc">As horas vêm da escala.</span> <b>Clique em qualquer número para mudar</b><span class="so-pc">; apague para voltar ao automático</span>. <span class="hx-leg"><i class="man">6</i> mudado à mão <i class="fut">6</i> ainda vai acontecer<span class="so-pc">, não entra no total</span></span></p>
  <div class="tabela-wrap hx-wrap" data-rola="horas"><table class="hx"><thead><tr><th class="gmcol ${f.ordem === "nome" ? "ord" : ""}"><button data-act="hr-ord" data-k="nome">GM${f.ordem === "nome" ? (f.desc ? " ▾" : " ▴") : ""}</button></th>
    ${th("he", "Feitas", `Horas extras feitas até hoje`)}${th("prevista", "Previstas", "Horas extras que ainda estão na escala deste mês")}${th("transporte", `De ${nomeAnt.slice(0, 3)}.`, `Horas que vieram de ${nomeAnt}`)}${th("paga", "A pagar", `Até ${data.config.tetoHE}h por mês`)}${th("proximo", `P/ ${nomeProx.slice(0, 3)}.`, `O que passa de ${data.config.tetoHE}h vai para ${nomeProx}`)}
    ${dias.map((d) => `<th class="h ${[0, 6].includes(diaSemana(d)) ? "fds" : ""} ${d === hj ? "hoje" : ""}">${Number(d.slice(8))}<small>${SEMANA[diaSemana(d)][0]}</small></th>`).join("")}</tr></thead><tbody>
    ${lista.map((g) => { const l = L(g), hs = horas.get(g.id) || {}; return `<tr data-nome="${esc(g.nome.toLowerCase())}"${q && !norm(g.nome).includes(q) ? " hidden" : ""}><th class="gmcol" scope="row"><button class="link" data-act="abrir-ficha" data-gm="${g.id}" title="${esc(`${rotuloEquipe(equipe(g.equipe), m + "-01")}${g.naoFazHE ? " · não faz hora extra" : ""}`)}">${esc(g.nome)}</button></th>${mes(g, "he")}<td class="r fut">${hhmm(l.prevista)}</td>${mes(g, "transporte")}${mes(g, "paga")}<td class="r ${l.proximo ? "acima" : ""}">${hhmm(l.proximo)}</td>${dias.map((d) => cel(g, d, hs[d])).join("")}</tr>`; }).join("") || `<tr><td colspan="${6 + dias.length}" class="vazio">Ninguém neste filtro.</td></tr>`}
  </tbody><tfoot><tr><th class="gmcol">TOTAL (${lista.length})</th>${["he", "prevista", "transporte", "paga", "proximo"].map((k) => `<td class="r">${hhmm(soma((g) => L(g)[k]))}</td>`).join("")}${dias.map((d) => `<td class="h">${hhmm(soma((g) => horas.get(g.id)?.[d]?.min)).replace(/:.*/, "")}</td>`).join("")}</tr></tfoot></table></div>`;
}

// uma linha por GM: quanto tem, quando fez, quando foi chamado e o que respondeu
function resumoHoras({ lista, L, R, O, soma2, teto, hj, q, th, f, m }) {
  const RESP = { confirmou: ["Aceitou", "ok"], recusou: ["Recusou", "nao"], oferecida: ["Sem resposta", "esp"] }, quando = (d, extra = "") => (d ? `<b>${haDias(d, hj)}</b> <small>${ddmm(d)}${extra}</small>` : `<span class="nada">sem registro</span>`);
  return `<div class="tabela-wrap hx-wrap" data-rola="horas"><table class="hx hr-r"><thead><tr><th class="gmcol ${f.ordem === "nome" ? "ord" : ""}"><button data-act="hr-ord" data-k="nome">GM${f.ordem === "nome" ? (f.desc ? " ▾" : " ▴") : ""}</button></th>
    ${th("soma", "Horas no mês", "Feitas mais as que já estão na escala deste mês")}${th("feita", "Última vez que fez", "Último dia com hora extra")}${th("oferta", "Última oferta", "Dia em que recebeu a última oferta de hora extra")}<th class="c-resp">Resposta</th>${th("ofs", "Ofertas no mês", "Quantas vezes foi chamado neste mês")}${th("disp", "Se ofereceu", "Dias, de hoje em diante, em que pediu para fazer hora extra")}</tr></thead><tbody>
    ${lista.map((g) => { const l = L(g), x = R(g), o = O(g), s = soma2(g), tot = (l.total || 0) + (l.prevista || 0), rs = x.resp && (x.resp.estado === "oferecida" && (x.resp.fechada || x.resp.de < hj) ? ["Não respondeu", ""] : RESP[x.resp.estado]);
      return `<tr data-nome="${esc(g.nome.toLowerCase())}"${q && !norm(g.nome).includes(q) ? " hidden" : ""}><th class="gmcol" scope="row"><button class="link" data-act="abrir-ficha" data-gm="${g.id}">${esc(g.nome)}</button>${x.fora ? `<small>${esc(TIPOS[x.fora.tipo])}${x.fora.ate && x.fora.ate !== x.fora.de ? ` até ${ddmm(x.fora.ate)}` : ""}</small>` : g.naoFazHE ? `<small>não faz hora extra</small>` : feriasNoMes(data, m).has(g.id) ? `<small>🏖 férias ${txtFerias(feriasNoMes(data, m).get(g.id))}</small>` : ""}</th>
        <td class="c-soma ${tot > teto ? "acima" : ""}" title="${esc(`${fmtHoras(l.he || 0)} feitas, ${fmtHoras(l.prevista || 0)} na escala${l.transporte ? `, ${fmtHoras(l.transporte)} do mês anterior` : ""}`)}">${s ? `<b>${fmtHoras(s)}</b>` : `<span class="hr-0">0h</span>`}${tot ? `<i class="hr-b"><i style="width:${Math.min(100, Math.round(tot / teto * 100))}%"></i></i>` : ""}${l.prevista ? `<small>${fmtHoras(l.prevista)} ainda vai fazer</small>` : l.transporte ? `<small>+${fmtHoras(l.transporte)} do mês anterior</small>` : ""}</td>
        <td class="c-feita">${x.soMes ? `<b>${quandoFez(x, hj)}</b> <small>total do mês</small>` : quando(x.feita, x.fixa ? ", fixa" : "")}</td><td class="c-oferta">${quando(x.oferta)}${rs ? `<small class="so-cel hr-s ${rs[1]}">${rs[0]}</small>` : ""}</td><td class="c-resp">${rs ? `<span class="hr-s ${rs[1]}">${rs[0]}</span> <small>para ${ddmm(x.resp.de)}</small>` : ""}</td>
        <td class="c-ofs">${o.n ? `<b>${o.n}</b>${o.nao ? ` <small>recusou ${o.nao}</small>` : ""}` : ""}</td><td class="c-disp">${x.disp.length ? `<b>${g2N(x.disp.length, "dia", "dias")}</b> <small>${[...new Set(x.disp)].sort().slice(0, 3).map(ddmm).join(", ")}${x.disp.length > 3 ? "…" : ""}</small>` : ""}</td></tr>`; }).join("") || `<tr><td colspan="7" class="vazio">Ninguém neste filtro.</td></tr>`}</tbody></table></div>`;
}

// ---------- FICHA DO GM ----------
// A primeira linha da ficha responde o que mais se pergunta: onde está hoje e quando trabalha de novo
function fraseFicha(g) {
  const hj = hojeBase(), cd = calcularDia(data, hj), ds = cd.designacoes.filter((d) => d.gm === g.id), onde = (l) => { // um nome por posto; horários seguidos viram um só
    const r = []; for (const d of [...l].sort((a, b) => a.ini - b.ini)) { let u = r.find((x) => x.posto === d.posto); if (!u) r.push(u = { posto: d.posto, h: [], he: 0, bh: 0, tot: 0 }); const z = u.h.at(-1); if (z && z[1] >= d.ini) z[1] = Math.max(z[1], d.fim); else u.h.push([d.ini, d.fim]); u.tot += d.fim - d.ini; if (d.nat === "he") u.he += d.fim - d.ini; if (d.nat === "bh") u.bh += d.fim - d.ini; }
    const nota = (m, t, tot) => (m ? (m === tot ? ` (${t})` : ` (${fmtHoras(m)} de ${t})`) : ""); return r.map((u) => `<b>${esc(u.posto ? postoPorId(u.posto)?.nome : "à disposição")}</b>, ${u.h.map(([a, b]) => `${fmtHm(a)} às ${fmtHm(b)}`).join(" e ")}${nota(u.he, "hora extra", u.tot)}${nota(u.bh, "banco de horas", u.tot)}`).join(" e "); };
  if (g.ativo === false) return "Desativado: não entra na escala.";
  if (ds.length) return `Trabalha hoje: ${onde(ds)}.`;
  const af = cd.afastados.find((a) => a.gm === g.id), lg = af?.oc || data.ocorrencias.find((o) => o.gm === g.id && LONGOS.includes(o.tipo) && o.de <= hj && hj <= (o.ate || o.de));
  let px = ""; for (let k = 1; k <= 45 && !px; k++) { const d = somaDias(hj, k), l = calcularDia(data, d).designacoes.filter((x) => x.gm === g.id); if (l.length) px = ` Próximo serviço: ${SEMANA[diaSemana(d)].toLowerCase()} ${ddmm(d)}, ${onde(l)}.`; }
  return `${lg ? `Hoje: ${esc((TIPOS[lg.tipo] || "fora").toLowerCase())}${lg.ate && lg.ate !== lg.de ? ` até ${ddmm(lg.ate)}` : ""}.` : "Não trabalha hoje."}${px}`;
}
function vFicha() {
  const g = gmPorId(ui.gm) || data.gms[0];
  ui.gm = g.id;
  const m = ui.mes;
  const l = { ...livroMes(data, m).get(g.id), ...controleMes(data, m).get(g.id) };
  const eq = equipe(g.equipe);
  const hist = [];
  const fimLivro = [m, mesDe(hojeBase())].sort()[1]; for (let x = data.config.mesInicial; x <= fimLivro; x = mesSeguinte(x)) hist.push([x, controleMes(data, x).get(g.id) || {}]);
  const hj = hojeBase(), rd = rodizioHE().get(g.id), TX = { confirmou: "aceitou", recusou: "recusou", oferecida: "sem resposta" };
  const fora = data.ocorrencias.filter((o) => o.gm === g.id && ["FOLGA", "PARTE", ...LONGOS].includes(o.tipo) && (o.ate || o.de) >= hj).sort((a, b) => a.de.localeCompare(b.de));
const mesTxt = MESES[Number(m.slice(5)) - 1], li0 = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
  const dias = diasDoMes(m).map((d) => {
    const cd = calcularDia(data, d);
    const des = cd.designacoes.filter((x) => x.gm === g.id);
    const af = cd.afastados.find((a) => a.gm === g.id);
    const longo = !af && data.ocorrencias.find((o) => o.gm === g.id && LONGOS.includes(o.tipo) && o.de <= d && d <= (o.ate || o.de)), pts = cd.partes.filter((x) => x.gm === g.id);
    if (!des.length && !af && !longo) return "";
    return `<li class="${d === ui.dia ? "hoje" : ""}" data-dia="${d}"><button class="link data" data-act="ir-dia" data-dia="${d}">${SEMANA[diaSemana(d)].slice(0, 3)} ${ddmm(d)}</button><div>
      ${des.map((x) => `<p><span class="hr">${fmtHm(x.ini)}–${fmtHm(x.fim)}</span> ${esc(postoPorId(x.posto)?.nome || "À disposição")}${x.funcao ? ` · ${esc(x.funcao)}` : ""}${tagPapel(x.gm, x.posto)} ${BADGE[x.nat] ? `<span class="tag ${BADGE[x.nat][1]}">${x.fixa ? "HE fixa" : BADGE[x.nat][0]}</span>` : ""}${x.titular ? ` <span class="meta">por ${esc(nomeGm(x.titular))}</span>` : ""}${x.req && !x.fixa ? ` <span class="req">REQ ${esc(x.req)}</span>` : ""}</p>`).join("")}
      ${af ? `<p class="estado">${esc(TIPOS[af.tipo])}${af.tipo === "TROCA" ? ` · coberto por ${esc(nomeGm(af.oc.substituto))}` : ""}</p>` : ""}${longo ? `<p class="estado">${esc(TIPOS[longo.tipo])}</p>` : ""}${pts.map((x) => `<p class="estado">${nomeTipo(x.oc)} ${horaParte(x.oc)}${motivoParte(x.oc) ? ` · ${motivoParte(x.oc)}` : ""}</p>`).join("")}</div></li>`;
  }).join("");
  return `<div class="barra"><div class="datas">${ui.deOnde ? `<button class="btn" data-act="ficha-volta">‹ Voltar</button>` : ""}<label class="sel-gm">GM <input id="fi-gm" type="search" list="fi-nomes" value="${esc(g.nome)}" data-nome="${esc(g.nome)}" autocomplete="off" title="Digite o nome para abrir a ficha de outro GM"></label><datalist id="fi-nomes">${[...data.gms].sort((a, b) => a.nome.localeCompare(b.nome)).map((x) => `<option value="${esc(x.nome)}">`).join("")}</datalist>
    <span class="nav-mes"><button class="ic" data-act="mes" data-n="-1" aria-label="Mês anterior">‹</button><span class="titulo-mes">${nomeMes(m)}</span><button class="ic" data-act="mes" data-n="1" aria-label="Próximo mês">›</button></span></div></div>
  <section class="painel ficha-cab"><div><p class="eyebrow">${esc(rotuloEquipe(eq, m + "-01"))}${g.matricula ? ` · mat. ${esc(g.matricula)}` : ""}</p><h2>${esc(g.nome)}</h2><p class="meta">${esc(rotuloLotacao(g))}${eq?.tipo === "semanal" ? ` · ${(g.dias || [1, 2, 3, 4, 5]).map((d) => SEMANA[d].slice(0, 3).toLowerCase()).join(", ")}` : ""}</p>
    <div class="fi-frase"><p>${fraseFicha(g)}</p><p><b>${fmtHoras((l.he || 0) + (l.prevista || 0))}</b> de hora extra em ${mesTxt}${l.prevista ? ` (${fmtHoras(l.prevista)} ainda vai fazer)` : ""}${l.transporte ? ` · ${fmtHoras(l.transporte)} vieram do mês anterior` : ""}${l.proximo ? ` <span class="ruim">· ${fmtHoras(l.proximo)} passam para o mês seguinte</span>` : ""}</p>
    ${fora.length ? `<p>${fora.some((o) => o.de <= hj) ? "Fora hoje e próximos" : "Próximos dias fora"}: ${fora.slice(0, 4).map((o) => `${esc(nomeTipo(o).toLowerCase())} ${ddmm(o.de)}${o.ate && o.ate !== o.de ? ` a ${ddmm(o.ate)}` : ""}${o.tipo === "PARTE" ? ` ${horaParte(o)}` : ""}`).join(" · ")}${fora.length > 4 ? ` e mais ${fora.length - 4}` : ""}</p>` : ""}</div>
    <p class="fi-hab">${(g.grupos || []).map((t) => `<span class="hb-tag">${esc(t)}</span>`).join("")}${soVer() ? "" : `<button class="link" data-act="hab-gm" data-gm="${g.id}">${g.grupos?.length ? "mudar habilitações" : "+ habilitações"}</button>`}</p>
    ${g.naoFazHE ? `<p class="tag-linha"><span class="tag furo">Não realiza HE</span></p>` : ""}${g.obs ? `<p class="meta">${esc(g.obs)}</p>` : ""}</div>
    <div class="fi-acoes">${soVer() ? "" : `<button class="btn pri" data-act="fi-lancar">+ Lançar ▾</button><button class="btn" data-act="bg-lotacao" data-gm="${g.id}">Posto e horário…</button>`}<label class="toggle"><input type="checkbox" id="fi-semhe" ${g.naoFazHE ? "checked" : ""}> Não realiza HE</label></div></section>
  <section class="painel fi-cham">${blocoChamados(g.id, 8)}</section>
  <div class="cols-ficha">
    <section class="painel"><h3>Dia a dia</h3><ul class="diaadia">${dias || `<li><p class="dica">Nada neste mês.</p></li>`}</ul></section>
    <section class="painel"><h3>Horas extras <button class="link" data-act="hr-gm" data-gm="${g.id}">corrigir</button></h3>
      <dl class="fi-dl">${li0("Última que fez", rd?.feita ? `${quandoFez(rd, hj)}${rd.soMes ? "" : ` · ${ddmm(rd.feita)}`}${rd.fixa ? ", fixa" : ""}` : "sem registro")}${li0("Última oferta", rd?.oferta ? `${haDias(rd.oferta, hj)} · ${TX[rd.resp.estado]}` : "sem registro")}${li0("Banco de horas", fmtHoras(saldoBH(data, g.id, m)))}</dl><table class="hist"><thead><tr><th>Mês</th><th>Veio</th><th>Feita</th><th>Paga</th><th>Passa</th></tr></thead><tbody>
      ${hist.map(([x, h]) => `<tr class="${x === m ? "atual" : ""}"><td>${MESES[Number(x.slice(5)) - 1].slice(0, 3)}/${x.slice(2, 4)}</td><td class="num">${fmtHoras(h.transporte || 0)}</td><td class="num">${fmtHoras(h.he || 0)}</td><td class="num">${fmtHoras(h.paga || 0)}</td><td class="num">${fmtHoras(h.proximo || 0)}</td></tr>`).join("")}
    </tbody></table><p class="dica">Pagamento até ${data.config.tetoHE}h por mês. O que passa disso entra no mês seguinte. O adicional noturno é calculado pelo RH${l.heNoturna ? `; neste mês ${fmtHoras(l.heNoturna)} da HE caíram entre 22h e 5h` : ""}.</p></section>
  </div>`;
}

// ---------- FOLHA (impressão) ----------
// Cabeçalho da folha (brasões, título, inspetores e datas). No modo folha do quadro, o inspetor é clicável.
const rotulosCab = () => ({ chefe: "INSP. CHEFE", dia: "INSP. OP. DIA", noite: "INSP. OP. NOITE", ...(data.config.rotulosCab || {}) });
// Editor do cabeçalho: a própria folha, com cada item virando campo
function abrirCabecalho() { const c = data.config; ui.drawer = { tipo: "cabec", linhas: [...linhasCabecalho()], chefe: c.inspetorChefe || "", rot: rotulosCab(), bras: { esq: c.brasoes?.esq || "", dir: c.brasoes?.dir || "" }, papel: c.papel || "a4" }; render(); }
function lerCabecalho(d) {
  if (!$("#cab-chefe")) return;
  d.linhas = [...document.querySelectorAll(".cab-l input")].map((x) => x.value); d.chefe = $("#cab-chefe").value; d.papel = $("#cab-papel").value;
  for (const k of ["chefe", "dia", "noite"]) d.rot[k] = $(`#cab-r-${k}`).value;
}
function drawerCabec(d) {
  const br = (k, t) => `<div class="cab-br"><label class="cab-img" title="Trocar a imagem">${d.bras[k] ? `<img src="${d.bras[k]}" alt="Brasão da ${t}">` : `<span>+ brasão</span>`}<input type="file" accept="image/*" data-cab-bras="${k}" aria-label="Brasão da ${t}"></label>${d.bras[k] ? `<button class="link" data-act="cab-bras-tirar" data-k="${k}">tirar</button>` : ""}</div>`;
  return `<div class="dw-head"><div><p class="eyebrow">Vale para todas as folhas</p><h2>Cabeçalho da folha</h2><p class="meta">Escreva direto em cima do que quer mudar.</p></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body cab-ed"><div class="cab-topo">${br("esq", "esquerda")}<div class="cab-ls">${d.linhas.map((l, i) => `<div class="cab-l"><input value="${esc(l)}" aria-label="Linha ${i + 1}" maxlength="80"><button class="ic" data-act="cab-tirar" data-i="${i}" aria-label="Tirar a linha ${i + 1}" title="Tirar esta linha">×</button></div>`).join("")}<button class="link" data-act="cab-mais">+ linha</button></div>${br("dir", "direita")}</div>
    <div class="cab-inf"><label><input id="cab-r-chefe" class="cab-rot" value="${esc(d.rot.chefe)}" aria-label="Nome do campo do inspetor chefe"><input id="cab-chefe" value="${esc(d.chefe)}" placeholder="nome" aria-label="Inspetor chefe"></label>
      <label><input id="cab-r-dia" class="cab-rot" value="${esc(d.rot.dia)}" aria-label="Nome do campo do inspetor do dia"><span class="meta">muda conforme o dia</span></label>
      <label><input id="cab-r-noite" class="cab-rot" value="${esc(d.rot.noite)}" aria-label="Nome do campo do inspetor da noite"><button class="link" data-act="cab-insp">ver inspetores do mês</button></label></div>
    <label class="cab-pap">Papel da impressão <select id="cab-papel"><option value="a4" ${d.papel === "a4" ? "selected" : ""}>A4</option><option value="oficio" ${d.papel === "oficio" ? "selected" : ""}>Ofício (216 × 330 mm)</option></select></label>
    <button class="btn pri grande" data-act="cab-salvar">Salvar</button></div>`;
}
function cabecalhoFolha(cd, editavel) {
  const amanha = somaDias(ui.dia, 1), eqs = cd.equipes.map(equipe);
  const nomeInsp = (e) => (cd.inspetores.has(e.id) ? cd.inspetores.get(e.id) : e.inspetor) || "";
  const insp = (per) => eqs.filter((e) => e.periodo === per).map((e) => editavel ? `<button class="insp-btn" data-act="pop-insp" data-equipe="${e.id}" title="Clique para trocar o inspetor">${esc(nomeInsp(e)) || "<i>sem inspetor</i>"}</button>` : esc(nomeInsp(e))).filter(Boolean).join(", ");
  const rt = rotulosCab();
  return `${editavel ? `<button class="pcab-ed" data-act="cab-abrir" title="Editar o cabeçalho da folha">` : ""}<div class="pcab2" ${editavel ? "" : `role="banner"`}>
      <div class="brasao">${data.config.brasoes?.esq ? `<img src="${data.config.brasoes.esq}" alt="">` : ICONES.grupo}</div>
      <div class="pcab-tit">${linhasCabecalho().map((l, i) => `<div class="${i === 0 ? "l1" : ""}">${esc(l)}</div>`).join("")}</div>
      <div class="brasao">${data.config.brasoes?.dir ? `<img src="${data.config.brasoes.dir}" alt="">` : ""}</div>
    </div>${editavel ? "</button>" : ""}
    <table class="pcab-info"><tr>
      <td class="chefe" rowspan="2">${editavel ? `<button class="insp-btn" data-act="cab-abrir" title="Clique para mudar">` : ""}${esc(rt.chefe)}: ${esc(data.config.inspetorChefe || "")}${editavel ? "</button>" : ""}</td>
      <td>${esc(rt.dia)}: ${insp("dia")}</td><td class="data">DATA: ${ddmmaaaa(ui.dia)}</td><td class="data">2º3º4º TURNOS ${SEMANA[diaSemana(ui.dia)]}</td></tr>
      <tr><td>${esc(rt.noite)}: ${insp("noite")}</td><td class="data">DATA: ${ddmmaaaa(amanha)}</td><td class="data">1º TURNO ${SEMANA[diaSemana(amanha)]}</td></tr></table>`;
}
const COLS_FOLHA = `<colgroup><col style="width:18%">${`<col style="width:10.2%"><col style="width:10.3%">`.repeat(4)}</colgroup>`;
const rodapeFolha = (t) => `<footer class="fl-pe"><span>${t}</span><span>${SEMANA[diaSemana(ui.dia)].toLowerCase()} ${ddmmaaaa(ui.dia)}</span></footer>`;
// Quadro compacto de quem está fora: sempre os mesmos grupos, na mesma ordem, em nomes lado a lado
const GRUPOS_FORA = [["FÉRIAS", ["FERIAS"], "gf-fe"], ["ATESTADOS / LICENÇAS", ["ATESTADO", "LICENCA"], "gf-at"], ["CURSOS", ["CURSO"], "gf-cu"], ["DISPENSAS", ["DISPENSA"], "gf-di"], ["FOLGAS / FALTAS", ["FOLGA", "FALTA"], "gf-fo"], ["BANCO DE HORAS", ["BH_COMP"], "gf-bh"], ["TROCAS DE SERVIÇO", ["TROCA"], "gf-tr"]];
function afastadosFolha(cd) {
  const nota = (a) => a.tipo === "TROCA" ? [`por ${esc(nomeGm(a.oc.substituto))}`] : [a.tipo === "FALTA" ? "falta" : a.tipo === "LICENCA" ? "licença" : "", a.parte ? horaParte(a.oc) : "", a.oc.ate && a.oc.ate !== a.oc.de ? `${ddmm(a.oc.de)} a ${ddmm(a.oc.ate)}` : "", a.oc.req && !/^FOLGA-/.test(a.oc.req) ? `REQ ${esc(a.oc.req)}` : "", a.trabalha ? `trabalha ${a.trabalha === "he" ? "em HE" : "em BH+"}` : ""].filter(Boolean);
  // nome à esquerda e período à direita, em colunas lidas de cima para baixo; só nomes cabem em três colunas
  const cel = (l) => { if (!l.length) return `<td class="nada">—</td>`;
    const its = l.map((a) => [nomeGm(a.gm), nota(a), a.gm]), n = its.some((x) => x[1].length) ? 2 : 3;
    return `<td><div class="fl-gente c${n}" style="--ln:${Math.ceil(its.length / n)}">${its.map(([nm, nt, gm]) => `<span class="fg" data-gm="${gm}"><b>${esc(nm)}</b>${nt.length ? `<small>${nt.map((x) => `<i>${x}</i>`).join(" ")}</small>` : ""}</span>`).join("")}</div></td>`; };
  const rs = reservadasNoDia(ui.dia);
  return `<table class="pt pt-fora"><colgroup><col style="width:18%"><col><col></colgroup><tr class="sec"><th>AFASTAMENTOS</th><th>DIURNO</th><th>NOTURNO</th></tr>
    ${GRUPOS_FORA.filter(([t]) => t !== "DISPENSAS" || [...cd.afastados, ...cd.partes].some((a) => a.tipo === "DISPENSA")).map(([t, tipos, cor]) => { const g = [...cd.afastados.filter((a) => a.oc.tipo !== "PARTE"), ...cd.partes].filter((a) => tipos.includes(a.tipo)), { dia, noite } = separarTurno(g, ui.dia); return `<tr class="gr ${cor}"><th class="p">${t}${g.length ? ` <span class="qt">${g.length}</span>` : ""}</th>${cel(dia)}${cel(noite)}</tr>`; }).join("")}
    ${rs.length ? `<tr><th class="p">VIATURAS RESERVADAS</th><td colspan="2"><div class="fl-gente">${rs.map(({ v, r }) => `<span><b>${esc(v.prefixo)} ${esc(v.modelo || "")}</b> <small>${esc(r.motivo || "")}${r.ate && r.ate !== r.de ? ` (até ${ddmm(r.ate)})` : ""}</small></span>`).join("")}</div></td></tr>` : ""}</table>`;
}
// ---------- G2 (retirada dos materiais no fim do serviço) ----------
const g2 = { dia: "", v: "", linhas: {}, chave: "", carregado: false, erro: "", fila: Promise.resolve() };
const g2Setor = () => perfilAtual(), g2Pode = (a) => !!G2_PODE[g2Setor()]?.includes(a);
const g2Dia = () => ui.g2?.dia || (new Date().getHours() < 8 ? somaDias(hojeBase(), -1) : hojeBase()); // até as 8h ainda se recolhe o material da folha de ontem
const g2Agora = (dia) => { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(); return dia === hojeBase() ? m : dia === somaDias(hojeBase(), -1) && m < 600 ? m + 1440 : null; };
const g2NaTela = () => ["g2", "ver"].includes(ui.view) || (ui.view === "frota" && g2Setor() === "logistica");
const G2_CHAVE = "escala-gm-g2";
async function g2Carregar(forcar) {
  const dia = g2Dia();
  if (!SERVIDOR) { if (!g2.carregado) { try { g2.linhas = g2Normal(JSON.parse(localStorage.getItem(G2_CHAVE) || "{}")); } catch { /* sem armazenamento */ } g2.carregado = true; g2.dia = dia; g2.chave = "exemplo"; g2Redesenhar(); } g2.dia = dia; return; }
  if (g2.lendo || (!forcar && ((g2.dia === dia && g2.carregado) || g2.erro))) return; g2.lendo = true;
  try { const novo = g2.dia !== dia, { status, corpo } = await api(`/api/g2?dia=${dia}&v=${novo ? "" : encodeURIComponent(g2.v)}`); if (status !== 200) throw new Error(corpo.erro || "Não consegui abrir a lista de G2.");
    const falhou = g2.erro; g2.erro = ""; if (falhou && corpo.igual) g2Redesenhar(); if (!corpo.igual) { const antes = !novo && g2.carregado ? new Set(g2Itens(g2.linhas, dia).filter((i) => i.por.some((x) => x.gm)).map((i) => i.id)) : null; Object.assign(g2, { dia, v: corpo.v, linhas: corpo.linhas || {}, chave: corpo.chave ?? g2.chave, carregado: true });
      const chegou = antes ? g2Itens(g2.linhas, dia).filter((i) => i.estado === "pedido" && i.por.some((x) => x.gm) && !antes.has(i.id)) : []; g2Redesenhar();
      if (chegou.length && g2Pode("vtr")) toast(`G2 pedida: ${chegou.map((i) => `${nomeGm(i.por.find((x) => x.gm).gm)} · ${postoPorId(i.posto)?.nome || ""}, ${fmtHm(i.fim)}`).join(" | ")}`); } } catch (e) { g2.erro = `${e.message} Tentando de novo…`; g2Redesenhar(); clearTimeout(g2.volta); g2.volta = setTimeout(() => { if (g2NaTela()) g2Carregar(true); }, 5000); } finally { g2.lendo = false; if (g2.dia !== g2Dia() && !g2.erro) g2Carregar(true); }
}
let g2Dedo = false; // com o botão do mouse apertado não se redesenha: o clique se perderia
function g2Redesenhar() { if (!g2NaTela()) return; const a = document.activeElement; if (g2Dedo || ui.pop || ui.menu || (a?.matches?.("#main input, #main select, #main textarea") && a.id !== "ver-q")) { ui.g2Depois = true; return; } const y = scrollY, q = a?.id === "ver-q" ? a.selectionStart : null; render(); if (q != null) { $("#ver-q")?.focus(); $("#ver-q")?.setSelectionRange(q, q); } scrollTo(0, y); }
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => { g2Dedo = true; }, true);
  for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, () => { g2Dedo = false; setTimeout(() => { if (ui.g2Depois && !document.activeElement?.matches?.("#main input, #main select, #main textarea")) { ui.g2Depois = false; g2Redesenhar(); } }, 60); }, true);
  document.addEventListener("input", (e) => { const k = e.target.dataset?.g2av; if (k) (ui.g2.av ||= {})[k] = e.target.value; const n = e.target.dataset?.g2nv; if (n) (ui.g2.nv ||= {})[n] = e.target.value; });
  document.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; if (e.target.dataset?.g2av) { e.preventDefault(); $("[data-act=g2-avulso-ok]")?.click(); } else if (e.target.dataset?.g2nv) { e.preventDefault(); $("[data-act=g2-vtr-nova]")?.click(); } else if (e.target.dataset?.g2obs || e.target.dataset?.g2vt) { e.preventDefault(); e.target.blur(); } });
  document.addEventListener("focusout", () => setTimeout(() => { if (ui.g2Depois && !document.activeElement?.matches?.("#main input, #main select, #main textarea")) { ui.g2Depois = false; g2Redesenhar(); } }, 150));
  // confere a lista a cada minuto para quem trabalha com ela (uma leitura no banco); escondida, só a sala, a cada 3 min, para o número no título da aba
  let voltas = 0; setInterval(() => { voltas++; const usa = ui.view === "g2" || (g2Setor() !== "escalante" && podeView("g2") && g2NaTela()); if (!usa || (SERVIDOR && !ui.pronto) || (document.hidden && (g2Setor() !== "sala" || voltas % 3))) return; if (SERVIDOR) g2Carregar(true); if (!document.hidden) g2Redesenhar(); g2Titulo(); }, 60000);
}
// aplica na hora na tela e manda para o servidor, uma alteração de cada vez
function g2Fazer(ops, msg, calmo) { // calmo: redesenha só depois do clique que tirou a pessoa do campo
  if (!ops.length) return; const dia = g2Dia(), guardado = JSON.stringify(g2.linhas);
  try { for (const op of ops) g2Aplicar(g2.linhas, op, { quem: SERVIDOR?.nome || "Você", setor: g2Setor(), quando: new Date().toISOString() }); } catch (e) { g2.linhas = JSON.parse(guardado); toast(e.message); return; }
  if (!SERVIDOR) { try { localStorage.setItem(G2_CHAVE, JSON.stringify(g2.linhas)); } catch { /* sem armazenamento */ } }
  if (calmo) { ui.g2Depois = true; setTimeout(() => { if (ui.g2Depois && !g2Dedo) { ui.g2Depois = false; g2Redesenhar(); } }, 200); } else {
  const f = document.activeElement?.closest?.(".g2p button[data-act]")?.dataset; render(); if (f) document.querySelector(`.g2p [data-act="${f.act}"][data-id="${CSS.escape(f.id || "")}"]${f.r ? `[data-r="${f.r}"]` : ""}${f.m ? `[data-m="${f.m}"]` : ""}`)?.focus({ preventScroll: true }); }
  if (msg) toast(msg); if (!SERVIDOR) return;
  g2.pend = (g2.pend || 0) + 1;
  g2.fila = g2.fila.then(async () => { let r; try { r = await api("/api/g2", { method: "POST", body: JSON.stringify({ dia, ops }) }); } catch { r = { status: 0, corpo: { erro: "Sem conexão." } }; }
    g2.pend--; if (r.status !== 200) { toast(`Não salvou: ${r.corpo.erro || "tente de novo"}`); g2.v = ""; await g2Carregar(true); g2Redesenhar(); } else if (!g2.pend && g2.dia === dia) { const antes = JSON.stringify(g2.linhas); g2.v = r.corpo.v; g2.linhas = r.corpo.linhas; if (JSON.stringify(g2.linhas) !== antes) g2Redesenhar(); } });
}
const g2Falta = (min) => { const a = Math.abs(min), t = a >= 60 ? `${Math.floor(a / 60)}h${a % 60 ? String(a % 60).padStart(2, "0") : ""}` : `${a} min`; return min >= 0 ? `faltam ${t}` : `passou ${t}`; };
const g2N = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function g2Titulo(l) { if (!g2Pode("vtr") || (g2Setor() !== "sala" && ui.view !== "g2")) { if (g2.titulo) { document.title = g2.titulo; g2.titulo = ""; } return; } g2.titulo ||= document.title; const n = (l || (g2.carregado ? g2Lembretes(data, g2.dia, g2.linhas, g2Agora(g2.dia)) : [])).reduce((t, x) => t + x.semVtr + x.semMsg, 0); document.title = n ? `(${n} G2) ${g2.titulo}` : g2.titulo; }
// lembrete de 3 h antes do fim do serviço: aparece na tela da sala, esteja ela na Escala ou na G2
function g2Faixa() {
  if (g2Setor() !== "sala") return ""; g2Carregar(); if (!g2.carregado || g2.dia !== g2Dia()) return "";
  const l = g2Lembretes(data, g2.dia, g2.linhas, g2Agora(g2.dia)); g2Titulo(l); const ag = g2Agora(g2.dia), ped = g2Itens(g2.linhas, g2.dia).filter((i) => g2PedidoDoGm(i) && !g2Env(g2.dia, i) && !l.some((x) => x.h === i.fim) && (ag == null || i.fim > ag)); if (!(l.length + ped.length) || !g2Pode("vtr")) return "";
  return `<div class="g2-lem" role="status">${ped.length ? `<div><b>🙋 GM pediu G2</b><span>${ped.map((i) => `${esc(g2Posto(i.posto, calcularDia(data, g2.dia)))} (${fmtHm(i.fim)})`).join(", ")}</span><span class="g2-bt"><button class="btn pri" data-act="g2-ir" data-m="2" data-h="${ped[0].fim}">Resolver</button></span></div>` : ""}${l.map((x) => `<div class="${x.falta <= 60 && (x.semVtr || x.semMsg) ? "urg" : ""}"><b>G2 das ${fmtHm(x.h)}</b><span class="g2-t">${g2Falta(x.falta)}</span><span>${[x.sair && `${g2N(x.sair, "posto", "postos")} sem resposta (buscar ou não)`, x.semVtr && `${g2N(x.semVtr, "posto", "postos")} sem viatura`, x.semMsg && `${g2N(x.semMsg, "posto", "postos")} sem mensagem enviada`].filter(Boolean).join(" · ")}</span><span class="g2-bt">${x.sair ? `<button class="btn pri" data-act="g2-ir" data-m="1" data-h="${x.h}">Responder</button>` : `<button class="btn pri" data-act="g2-ir" data-m="2" data-h="${x.h}">Resolver</button>`}</span></div>`).join("")}</div>`;
}
const G2_SETOR = { gm: "GM do posto", sala: "Sala", reserva: "Reserva", escalante: "Escalante", inspetor: "Inspetor" }, g2Hora = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const g2TurnoTela = (dia) => { if (ui.g2.turno) return ui.g2.turno; const a = g2Agora(dia); return a != null && a >= (g2Pode("vtr") ? 1201 : 1230) ? "noite" : "dia"; }; // até 20:30 a reserva ainda recebe o material do dia
const g2Env = (dia, i) => !!(i.vtr && g2.linhas[`v|${dia}|${i.vtr}`]?.envio?.itens.some((x) => x.id === i.id));
// posto que já encerrou sai da frente; o que ia ser buscado e ficou sem aviso espera mais 1 hora
const g2Foi = (dia, h, id) => { const a = g2Agora(dia); if (a == null || h >= a) return false; const i = g2.linhas[id]; return !(i?.posto && i.estado !== "cancelado" && !g2Env(dia, i) && a - h <= 60); };
// uma tela por setor. Sala: a planilha dos postos e, embaixo, a das viaturas. B3, reserva e logística: o quadro das viaturas
function vG2() {
  ui.g2 ||= {}; g2Carregar(); const dia = g2Dia(), h = hojeBase(), rel = dia === h ? "Hoje, " : dia === somaDias(h, -1) ? "Ontem, " : dia === somaDias(h, 1) ? "Amanhã, " : "", pronto = g2.carregado && g2.dia === dia, turno = g2TurnoTela(dia), dist = g2Pode("vtr"), passo = g2Pode("area") && ui.g2.passo === "areas" ? "areas" : dist || (ui.g2.passo === "1" && g2Pode("marcar")) ? "plan" : "v";
  const todos = pronto ? g2Itens(g2.linhas, dia) : [], pend = (t) => todos.filter((i) => g2Turno(i.fim) === t && !(dist && g2Foi(dia, i.fim, i.id)) && (!dist || !g2Env(dia, i))).length;
  const topo = `<div class="g2-top"><button class="ic" data-act="g2-dia" data-n="-1" aria-label="Dia anterior">‹</button><h2><small>G2 · recolher materiais</small>${rel}${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)}</h2><button class="ic" data-act="g2-dia" data-n="1" aria-label="Próximo dia" ${dia >= somaDias(h, 1) ? "disabled" : ""}>›</button>${ui.g2.dia && dia !== h ? `<button class="btn" data-act="g2-dia" data-n="0">Hoje</button>` : ""}
    ${pronto && passo !== "areas" ? `<div class="g2-turno" role="group" aria-label="Turno">${[["dia", "☀️ Dia"], ["noite", "🌙 Noite"]].map(([k, t]) => `<button data-act="g2-turno" data-v="${k}" class="${turno === k ? "on" : ""}" aria-pressed="${turno === k}"><b>${t}</b>${turno !== k && pend(k) ? `<small>${dist ? `${pend(k)} em aberto` : g2N(pend(k), "posto", "postos")}</small>` : ""}</button>`).join("")}</div>` : ""}</div>`;
  if (!pronto) return `<div class="g2-tela">${topo}${g2.erro ? `<p class="g2-erro" role="alert">${esc(g2.erro)}</p>` : `<p class="ver-vazio">Abrindo a lista…</p>`}</div>`;
  const vtrs = g2Viaturas(data, dia, g2.linhas), saidas = g2Saidas(data, dia), volta = `<button class="btn g2-volta" data-act="g2-passo" data-v="">‹ Voltar</button>`;
  return `<div class="g2-tela ${passo === "plan" ? "larga" : ""}">${topo}${g2.erro ? `<p class="g2-erro" role="alert">${esc(g2.erro)}</p>` : ""}${passo === "areas" ? `${volta}${g2Areas()}` : passo === "plan" ? `${dist ? "" : volta}${g2Planilha(dia, turno, saidas, vtrs)}` : `${g2Designadas(g2Avisadas(dia, turno, vtrs), dia, turno, saidas)}${g2Pode("marcar") ? `<button class="link g2-mais" data-act="g2-passo" data-v="1">+ Pedir para buscar em um posto</button>` : ""}`}</div>`;
}
// uma faixa só: diz se os GMs podem pedir pelo link, abre e fecha, e até quando dá para pedir
function g2Pedidos(dia, turno, saidas) {
  const agora = g2Agora(dia), fins = [...new Set(saidas.filter((s) => g2Turno(s.fim) === turno && !s.rende.length && !g2Nunca(g2.linhas, s.posto) && (agora == null || s.fim >= agora)).map((s) => s.fim))].sort((a, b) => a - b);
  if (!g2Pode("pedidos") || !g2.chave || !fins.length || (agora == null && dia < hojeBase())) return "";
  const modo = g2ModoLink(g2.linhas, dia, turno), passou = (h) => agora != null && agora > g2Ate(g2.linhas, dia, h), fechado = modo === "fechado", acabou = fechado || fins.every(passou), prazo = g2Prazo(g2.linhas), nome = turno === "dia" ? "do dia" : "da noite";
  return `<section class="g2-pl ${acabou ? "fe" : ""}" aria-label="Pedidos dos GMs pelo link"><div><b>${acabou ? "🔒 Pedidos dos GMs fechados" : "🟢 Pedidos dos GMs abertos"}</b><small>${fechado ? `Ninguém consegue pedir pelo link no turno ${nome}. O próximo turno abre sozinho.` : acabou ? "Já passou do horário de pedir pelo link." : fins.map((h) => (passou(h) ? `Sai às ${fmtHm(h)}: já fechou` : `Sai às ${fmtHm(h)}: pede até ${fmtHm(g2Ate(g2.linhas, dia, h))}`)).join(" · ")}</small></div>
    <button class="btn ${acabou ? "pri" : ""}" data-act="g2-pedidos" data-m="${acabou ? (fins.some((h) => agora != null && agora > h - prazo) ? "aberto" : "") : "fechado"}" data-v="${turno}">${acabou ? "Abrir pedidos" : "Fechar pedidos"}</button>
    ${fechado ? "" : `<label>Os GMs podem pedir até <select id="g2-prazo" data-v="${turno}">${G2_PRAZOS.map(([m, t]) => `<option value="${m}" ${m === (modo === "aberto" ? 0 : prazo) ? "selected" : ""}>${t}</option>`).join("")}</select></label>`}</section>`;
}
function g2Link() {
  const u = g2.chave && SERVIDOR ? `${location.origin}/g2?k=${g2.chave}` : "";
  return `<section class="g2-link"><b>Link para o GM do posto pedir a G2</b><p>${!SERVIDOR ? "No exemplo o link não abre; ele funciona no sistema de verdade." : u ? "Mande no grupo ou imprima em cada posto. Abre sem senha: o GM escolhe o próprio nome e só vê o posto dele." : "O link ainda não existe. Depois de criado, quem tiver o endereço consegue ver a lista de nomes e pedir G2."}</p>${u ? `<input readonly value="${esc(u)}" aria-label="Link">` : ""}<div class="g2-bt">${u ? `<button class="btn pri" data-act="g2-copiar-link">Copiar link</button><button class="btn" data-act="g2-link-novo">Trocar o link (o atual para de funcionar)</button>` : SERVIDOR ? `<button class="btn pri" data-act="g2-link-novo">Criar o link</button>` : ""}<button class="btn" data-act="g2-link">Fechar</button></div></section>`;
}
const g2Posto = (id, cd) => nomeNoDia(postoPorId(id) || g2PostoAvulso(id) || { id, nome: "Posto removido" }, cd);
const g2SoHoje = (p) => !!(p?.so || p?.de); // evento, operação ou inscrição: vale só naquelas datas
const g2QuemPediu = (i) => { const l = i.por.filter((x) => x.gm); return `${l.map((x) => nomeGm(x.gm)).join(" e ")} pediu às ${g2Hora(l[l.length - 1].q)}${i.mat.length ? `: ${i.mat.join(", ")}` : ""}${i.obs ? ` (${i.obs})` : ""}`; };
// quem está no posto pediu: tirar da lista só depois de confirmar
function g2Confirmar(i, fazer, soTirar) {
  if (!g2PedidoDoGm(i)) { fazer(); return; }
  perguntar({ tit: "🙋 O GM do posto pediu esta G2", nao: "Deixar para buscar", sim: soTirar ? "Tirar da lista" : "Não precisa mesmo", corpo: `<p id="tr-d"><b>${esc(g2Posto(i.posto, calcularDia(data, i.dia)))}</b>, sai às ${fmtHm(i.fim)}.<br>${esc(g2QuemPediu(i))}.</p><p>${soTirar ? "Se tirar, ninguém vai buscar o material até alguém responder de novo." : "Se confirmar, ninguém vai buscar o material e o GM vê no celular que a sala respondeu que não precisa."}</p>` }, fazer);
}
// PLANILHA: uma linha por posto. Buscar?, um X em cada material, a viatura, a observação e se já foi avisada
function g2Planilha(dia, turno, todas, vtrs) {
  const cd = calcularDia(data, dia), dn = g2.linhas[`d|${dia}`] || {}, tem = new Map(g2Itens(g2.linhas, dia).map((i) => [i.id, i])), nao = new Set(dn.nao || []), porNao = dn.naoPor || {}, abertos = new Set(g2SemResposta(g2.linhas, dia, todas).map((s) => s.id)), sempre = new Set(g2.linhas.cfg?.sempre || []), pode = g2Pode("marcar"), dist = g2Pode("vtr"), agora = g2Agora(dia);
  const tudoT = todas.filter((s) => g2Turno(s.fim) === turno), doTurno = tudoT.filter((s) => ui.g2.verFoi || !g2Foi(dia, s.fim, s.id)), foraG2 = doTurno.filter((s) => g2Nunca(g2.linhas, s.posto) && !tem.has(s.id)), cont = doTurno.filter((s) => s.rende.length && !tem.has(s.id) && !foraG2.includes(s));
  const avulsos = [...tem.values()].filter((i) => g2Turno(i.fim) === turno && (ui.g2.verFoi || !g2Foi(dia, i.fim, i.id)) && !todas.some((s) => s.id === i.id)).map((i) => ({ id: i.id, posto: i.posto, fim: i.fim, gms: i.gms || [], rende: [], fora: true })), foram = new Set([...tudoT.filter((s) => !s.rende.length && !g2Nunca(g2.linhas, s.posto) && g2Foi(dia, s.fim, s.id)).map((s) => s.id), ...[...tem.values()].filter((i) => g2Turno(i.fim) === turno && g2Foi(dia, i.fim, i.id)).map((i) => i.id)]).size, l = [...doTurno.filter((s) => !foraG2.includes(s) && !cont.includes(s)), ...avulsos], hs = [...new Set(l.map((s) => s.fim))].sort((a, b) => a - b);
  const its = l.map((s) => tem.get(s.id)).filter(Boolean), cart = dist ? g2Cartoes(dia, turno, vtrs, todas) : [], nAb = l.filter((s) => abertos.has(s.id) && !g2Foi(dia, s.fim, s.id)).length, semV = its.filter((i) => !i.vtr).length, aMandar = cart.filter((x) => (x.r.itens.length || x.dif.length) && (!x.e?.envio || x.dif.length)).length, deSempre = l.filter((s) => abertos.has(s.id) && sempre.has(s.posto)).length, nc = 3 + G2_MATERIAIS.length + (dist ? 4 : 1);
  if (dist && (!SERVIDOR || SERVIDOR.perfil === "sala") && dia >= somaDias(hojeBase(), -1) && its.some((i) => !i.vtr && !g2Tentou.has(i.id))) setTimeout(() => g2Distribuir(dia)); // pedido que chegou pelo link já recebe a viatura da área
  const linha = (s, hora) => { const i = tem.get(s.id), p = postoPorId(s.posto), nome = g2Posto(s.posto, cd), a = `data-id="${esc(s.id)}" data-posto="${esc(s.posto)}" data-h="${s.fim}"`, nx = nao.has(s.id) && !i, ped = g2PedidoDoGm(i), sumiu = s.fora && !i.avulso && !ped, quem = porNao[s.id];
    const gente = i ? g2Gente(data, i, todas).join(" e ") : s.gms.map(nomeGm).join(" e "), env = i?.vtr && g2.linhas[`v|${dia}|${i.vtr}`]?.envio, foi = env?.itens?.find((x) => x.id === i.id), mudou = foi && (foi.mat.join() !== i.mat.join() || foi.obs !== (i.obs || "") || foi.gente !== gente);
    return `<tr class="${i ? "sim" : nx ? "nao" : abertos.has(s.id) ? "ab" : "livre"}"><th scope="row" class="c-p">${hora ? `<i>${fmtHm(s.fim)}</i> ` : ""}${esc(nome)}${sempre.has(s.posto) ? ` <i class="g2-st" title="Busca todo dia">★</i>` : ""}${g2SoHoje(p) ? " <em>posto novo</em>" : s.fora ? " <em>fora da escala</em>" : ""}${sumiu ? `<small class="g2-al">A escala mudou: ninguém mais sai daqui às ${fmtHm(s.fim)}</small>` : ""}</th>
      <td class="c-g">${esc(gente || "sem GM")}${s.rende.length ? `<small>${esc(nomeGm(s.rende[0]))} continua no posto</small>` : ""}${ped ? `<small class="g2-ped" title="${esc(g2QuemPediu(i))}">🙋 ${esc(nomeGm(ped.gm))} pediu às ${g2Hora(ped.q)}</small>` : ""}</td>
      <td class="c-b"><span role="group" aria-label="Buscar em ${esc(nome)}?"><button data-act="g2-resp" ${a} data-r="1" class="s ${i ? "on" : ""}" aria-pressed="${!!i}" ${pode ? "" : "disabled"}>Sim</button><button data-act="g2-resp" ${a} data-r="0" class="n ${nx ? "on" : ""}" aria-pressed="${nx}" ${pode ? "" : "disabled"} ${quem ? `title="${esc(quem.quem || "")}, ${g2Hora(quem.q)}"` : ""}>Não</button></span></td>
      ${G2_MATERIAIS.map((m) => { const on = !!i?.mat.includes(m); return `<td class="c-m"><button data-act="g2-mat" ${a} data-m="${m}" class="${on ? "on" : ""}" aria-pressed="${on}" aria-label="${m}, ${esc(nome)}" title="${on ? `Tirar ${m}` : `Marcar ${m}`}" ${pode && (g2Pode("mat") || !i) ? "" : "disabled"}><span>${m}</span></button></td>`; }).join("")}
      <td class="c-v">${!i ? "" : dist ? g2EscolheVtr(dia, i, vtrs) : esc(vtrs.find((v) => v.id === i.vtr)?.nome || "a sala escolhe")}</td>
      ${dist ? `<td class="c-o">${i ? `<input data-g2obs="${esc(s.id)}" value="${esc(i.obs || "")}" maxlength="160" placeholder="Observação" aria-label="Observação, ${esc(nome)}" autocomplete="off">` : ""}</td><td class="c-e">${!i ? "" : foi ? (mudou ? `<b class="g2-f">Avisar de novo</b>` : `<b class="g2-ok">✓ ${g2Hora(env.q)}</b>`) : "<span>Falta</span>"}</td><td class="c-x">${p && !g2SoHoje(p) ? `<button data-act="g2-linha" ${a} aria-haspopup="menu" aria-label="Mais opções de ${esc(nome)}">⋯</button>` : ""}</td>` : ""}</tr>`; };
  const bloco = (h) => { const g = l.filter((s) => s.fim === h), f = g.filter((s) => abertos.has(s.id)).length, falta = !g.every((s) => g2Foi(dia, s.fim, s.id)) && (f || g.some((s) => tem.has(s.id) && !g2Env(dia, tem.get(s.id)))), perto = agora != null && h - agora <= 180 && falta;
    return `<tbody id="g2-h-${h}"><tr class="sec ${perto ? (h - agora <= 60 ? "urg" : "perto") : ""}"><th colspan="${nc}"><span>Encerram às ${fmtHm(h)}</span>${perto ? `<small>${h >= agora ? g2Falta(h - agora) : "já encerrou"}</small>` : ""}${pode && f > 1 ? `<button data-act="g2-resto" data-h="${h}">${f === g.length ? "Marcar Não em todos" : `Marcar Não nos outros ${f}`}</button>` : ""}</th></tr>${g.map((s) => linha(s)).join("")}</tbody>`; };
  const av = ui.g2.av || {}, novo = pode ? `<tbody class="g2-novo"><tr><th class="c-p"><input data-g2av="nome" id="g2-av-nome" list="g2-av-l" maxlength="50" value="${esc(av.nome || "")}" placeholder="Outro posto? Escreva aqui" aria-label="Nome de outro posto" autocomplete="off"><datalist id="g2-av-l">${g2Postos(data, dia).map((p) => `<option value="${esc(p.nome)}">`).join("")}</datalist></th><td class="c-g"><input data-g2av="gm" id="g2-av-gm" maxlength="60" value="${esc(av.gm || "")}" placeholder="GM (se souber)" aria-label="GM que está no posto" autocomplete="off"></td><td colspan="${nc - 2}"><label>Encerra às <input data-g2av="h" id="g2-av-h" type="time" value="${esc(av.h || (turno === "dia" ? "19:00" : "07:00"))}"></label> <button class="btn" data-act="g2-avulso-ok">Incluir</button></td></tr></tbody>` : "";
  const extra = [ui.g2.cont && cont.length ? `<tbody><tr class="sec"><th colspan="${nc}"><span>Outro GM assume o posto (o material fica)</span></th></tr>${cont.map((s) => linha(s, true)).join("")}</tbody>` : "", ui.g2.verNunca && foraG2.length ? `<tbody><tr class="sec"><th colspan="${nc}"><span>Nunca precisam de G2</span></th></tr>${[...new Set(foraG2.map((s) => s.posto))].map((x) => `<tr class="nao solta"><th class="c-p">${esc(g2Posto(x, cd))}</th><td colspan="${nc - 1}">${g2Pode("nunca") ? `<button class="btn" data-act="g2-nunca" data-posto="${esc(x)}">Voltar para a lista</button>` : ""}</td></tr>`).join("")}</tbody>` : ""].join("");
  const tudo = dist && its.length && !nAb && !semV && !aMandar, pede = [nAb && `${nAb === 1 ? "Falta" : "Faltam"} Sim ou Não em ${g2N(nAb, "posto", "postos")}`, semV && `${g2N(semV, "posto", "postos")} sem viatura`, aMandar && `${g2N(aMandar, "viatura", "viaturas")} para avisar`].filter(Boolean);
  return `${g2Pedidos(dia, turno, todas)}
    ${deSempre && pode ? `<button class="btn g2-todos" data-act="g2-sempre-todos">★ Marcar Sim nos de todo dia (${deSempre})</button>` : ""}
    <section class="g2-folha" aria-label="Postos"><table class="g2p ${dist ? "" : "curta"}"><colgroup><col class="k-p"><col class="k-g"><col class="k-b">${G2_MATERIAIS.map(() => `<col class="k-m">`).join("")}<col class="k-v">${dist ? `<col class="k-o"><col class="k-e"><col class="k-x">` : ""}</colgroup><thead><tr><th>POSTO</th><th>GM</th><th>BUSCAR?</th>${G2_MATERIAIS.map((m) => `<th>${m.toUpperCase()}</th>`).join("")}<th>VIATURA</th>${dist ? "<th>OBSERVAÇÃO</th><th>AVISADA</th><th></th>" : ""}</tr></thead>
      ${hs.length ? hs.map(bloco).join("") : `<tbody><tr class="nada"><td colspan="${nc}">${foram && !ui.g2.verFoi ? "Os postos deste turno já encerraram." : "Nenhum posto encerra neste turno."}</td></tr></tbody>`}${novo}${extra}</table></section>
    ${foram ? `<button class="link g2-mais" data-act="g2-cont" data-v="foi">${ui.g2.verFoi ? "Esconder" : "Mostrar"} ${g2N(foram, "posto que já encerrou", "postos que já encerraram")}</button>` : ""}
    ${dist && (l.length || cart.length) ? g2TabelaVtr(cart, dia, turno, tudo) : ""}
    ${dist && (pede.length || tudo) ? `<div class="g2-sit ${tudo ? "ok" : ""}" role="status"><b>${tudo ? "✓ Tudo certo: postos respondidos e viaturas avisadas" : pede.join(" · ")}</b>${!nAb && !semV && aMandar ? `<button class="btn" data-act="g2-ir" data-m="vtr">Ver viaturas</button>` : ""}</div>` : ""}
    ${dist || cont.length || foraG2.length ? `<button class="link g2-mais" data-act="g2-cont" data-v="mais" aria-expanded="${!!ui.g2.mais}">Mais opções ${ui.g2.mais ? "▴" : "▾"}</button>` : ""}
    ${ui.g2.mais ? `<div class="g2-maisop">${cont.length ? `<button class="link g2-mais" data-act="g2-cont">${ui.g2.cont ? "Esconder" : "Mostrar"} ${g2N(cont.length, "posto em que outro GM assume", "postos em que outro GM assume")} (o material fica)</button>` : ""}
    ${foraG2.length ? `<button class="link g2-mais" data-act="g2-cont" data-v="nunca">${ui.g2.verNunca ? "Esconder" : "Mostrar"} ${g2N(new Set(foraG2.map((s) => s.posto)).size, "posto que nunca precisa de G2", "postos que nunca precisam de G2")}</button>` : ""}
    ${g2Pode("area") ? `<button class="link g2-mais" data-act="g2-passo" data-v="areas">Que viatura cuida de cada posto</button>` : ""}${dist ? `<button class="link g2-mais" data-act="g2-link">Link para o GM pedir pelo celular</button>` : ""}</div>` : ""}${ui.g2.link ? g2Link() : ""}`;
}
const g2Tentou = new Set();
// célula da viatura: a sugerida vem primeiro; só aparecem as que estão em serviço até o posto encerrar
function g2EscolheVtr(dia, i, vtrs) {
  const areas = g2AreasPosto(g2.linhas, postoPorId(i.posto) || g2PostoAvulso(i.posto) || { id: i.posto, nome: "" }), sug = g2Sugerir(data, dia, g2.linhas, i.posto, i.fim, vtrs), da = (x) => x === sug || areas.some((a) => x.areas.includes(a)), op = vtrs.filter((x) => !x.fa && g2EmServico(x, i.fim)).sort((x, y) => (y === sug) - (x === sug) || (y.tipo === "vtr") - (x.tipo === "vtr")), v = vtrs.find((x) => x.id === i.vtr);
  const pb = !i.vtr ? "" : !v ? "Esta viatura saiu da escala" : v.fa || !v.ds.length ? `${v.nome} ${v.fa || "está sem guarnição"}` : g2EmServico(v, i.fim) ? "" : !g2DoTurno(v, i.fim) ? `${v.nome} não é do turno ${g2Turno(i.fim) === "dia" ? "do dia" : "da noite"}` : v.fim < i.fim ? `${v.nome} encerra às ${fmtHm(v.fim)}, antes do posto` : `${v.nome} não está em serviço às ${fmtHm(i.fim)}`;
  const o = (x) => `<option value="${esc(x.id)}" ${x.id === i.vtr ? "selected" : ""}>${esc(x.nome)}${x.sub ? ` · ${esc(x.sub)}` : ""}</option>`, a = op.filter(da), b = op.filter((x) => !da(x));
  if (!op.length && !v) return `<small class="g2-al">Nenhuma viatura em serviço até as ${fmtHm(i.fim)}</small>`;
  return `<select data-g2v="${esc(i.id)}" class="${pb || !i.vtr ? "falta" : ""}" aria-label="Viatura que busca em ${esc(g2Posto(i.posto, calcularDia(data, dia)))}">${i.vtr && !pb ? "" : `<option value="" disabled selected>${pb ? esc(v?.nome || "Escolha outra") : "Escolha a viatura"}</option>`}${a.length ? `<optgroup label="Da área do posto">${a.map(o).join("")}</optgroup>` : ""}${b.length ? `<optgroup label="${a.length ? "Outras viaturas" : "Viaturas em serviço"}">${b.map(o).join("")}</optgroup>` : ""}</select>${pb ? `<small class="g2-al">${esc(pb)}. Escolha outra.</small>` : ""}`;
}
// planilha das viaturas: prefixo e guarnição se escrevem na célula (vale só para a G2 do dia; a escala não muda)
function g2TabelaVtr(cart, dia, turno, tudo) {
  const nv = ui.g2.nv || {};
  return `<section class="g2-folha" id="g2-vtr" aria-label="Viaturas"><table class="g2p vt"><colgroup><col class="k-vv"><col class="k-vg"><col><col class="k-vm"></colgroup><thead><tr><th>VIATURA</th><th>GUARNIÇÃO</th><th>BUSCAR EM</th><th>MENSAGEM</th></tr></thead><tbody>${cart.map(({ v, r, e, dif }) => { const foi = e?.envio && !dif.length, tem = r.itens.length || dif.length, h = r.itens[0]?.fim;
    return `<tr class="${foi ? "sim" : dif.length ? "mudou" : "ab"}"><th scope="row" class="c-vv"><input data-g2vt="${esc(v.id)}" data-c="nome" data-h="${h ?? ""}" list="g2-fr-l" maxlength="40" value="${esc(v.nome)}" aria-label="Prefixo da viatura" autocomplete="off">${v.sub || v.avulsa ? `<small>${v.avulsa ? "incluída pela sala" : esc(v.sub)}</small>` : ""}${e?.usando && !v.avulsa ? `<button class="link" data-act="g2-vtr-volta" data-v="${esc(v.id)}">↺ Voltar ao que está na escala</button>` : ""}${v.avulsa && tem && !e?.envio ? `<button class="link" data-act="g2-vtr-volta" data-v="${esc(v.id)}">Tirar da lista</button>` : ""}</th>
      <td class="c-vg"><textarea data-g2vt="${esc(v.id)}" data-c="gente" data-h="${h ?? ""}" rows="2" maxlength="120" placeholder="Quem está na viatura" aria-label="Guarnição da ${esc(v.nome)}">${esc(v.gente(h ?? null) || v.gente(null))}</textarea></td>
      <td class="c-vp">${r.itens.length ? `<ol>${r.itens.map((i) => `<li><b>${esc(i.posto)}</b>, sai ${fmtHm(i.fim)}</li>`).join("")}</ol>` : v.avulsa ? "Escolha esta viatura na linha do posto" : "Nenhum posto agora"}${dif.length ? `<div class="g2-dif"><b>Mudou depois de avisar:</b> ${dif.map(esc).join("; ")}</div>` : ""}</td>
      <td class="c-vm">${foi && r.itens.length ? `<b class="g2-ok">✓ Avisada ${g2Hora(e.envio.q)}</b>` : ""}${tem ? `<div class="g2-bt"><button class="btn ${foi ? "" : "zap"}" data-act="g2-zap" data-v="${esc(v.id)}">${dif.length ? "Mandar a correção" : foi ? "Mandar de novo" : "WhatsApp"}</button><button class="btn" data-act="g2-msg" data-v="${esc(v.id)}" title="Copia a mensagem pronta para colar onde quiser">Copiar</button></div>` : `<button class="btn" data-act="g2-vtr-volta" data-v="${esc(v.id)}">Tirar da lista</button>`}</td></tr>`; }).join("")}</tbody>
    <tbody class="g2-novo"><tr><th class="c-vv"><input data-g2nv="nome" id="g2-nv-nome" list="g2-fr-l" maxlength="40" value="${esc(nv.nome || "")}" placeholder="Outra viatura? Escreva aqui" aria-label="Prefixo de outra viatura" autocomplete="off"><datalist id="g2-fr-l">${(data.frota || []).filter((x) => x.situacao === "QAP").map((x) => `<option value="${ehMoto(x.modelo) ? "MT" : "VTR"} ${esc(x.prefixo)}">${esc(x.modelo || "")}</option>`).join("")}</datalist></th><td class="c-vg"><input data-g2nv="gente" id="g2-nv-gente" maxlength="120" value="${esc(nv.gente || "")}" placeholder="Quem está nela" aria-label="Guarnição da outra viatura" autocomplete="off"></td><td colspan="2"><button class="btn" data-act="g2-vtr-nova">Incluir</button></td></tr></tbody></table>
    ${tudo ? `<div class="g2-bt g2-qb"><button class="btn" data-act="g2-lista" data-v="zap">Mandar a lista no grupo</button><button class="btn" data-act="g2-lista" data-v="copia">Copiar a lista</button></div>` : ""}</section>`;
}
const g2NomeVtr = (t) => { const x = String(t || "").trim().toUpperCase(); return /^\d{3,4}$/.test(x) ? `${ehMoto((data.frota || []).find((v) => String(v.prefixo) === x)?.modelo) ? "MT" : "VTR"} ${x}` : x; };
// o que foi escrito igual à escala não fica guardado: se a escala mudar, a célula acompanha
function g2MudaVtr(el) {
  const dia = g2Dia(), v = g2Viaturas(data, dia, g2.linhas).find((x) => x.id === el.dataset.g2vt); if (!v) return; const u = g2.linhas[`v|${dia}|${v.id}`]?.usando || {}, h = el.dataset.h ? Number(el.dataset.h) : null;
  let { nome = "", gente = "" } = u; if (el.dataset.c === "nome") { nome = g2NomeVtr(el.value) || (v.avulsa ? v.nome : ""); if (nome === g2NomeVtr(v.escala.replace(/^(NOITE|DIA) /, ""))) nome = ""; } else { gente = el.value.replace(/\s+/g, " ").trim(); if (gente === (v.daEscala(h) || v.daEscala(null))) gente = ""; }
  g2Fazer([{ a: "usando", dia, slot: v.id, nome, gente }], "", true);
}
// por viatura: o que mandar e o que mudou depois de enviado
function g2Cartoes(dia, turno, vtrs, saidas) {
  const fica = (r) => r && { ...r, itens: r.itens.filter((i) => ui.g2?.verFoi || !g2Foi(dia, i.fim, i.id)) };
  return vtrs.map((v) => { const e = g2.linhas[`v|${dia}|${v.id}`], r = fica(g2Retrato(data, dia, g2.linhas, v.id, saidas, vtrs)), env = fica(e?.envio); return { v, r, e, dif: g2Diferencas(env, r), saiu: env?.itens.some((i) => g2Turno(i.fim) === turno) }; })
    .filter((x) => x.r.itens.some((i) => g2Turno(i.fim) === turno) || (x.v.avulsa && x.v.id.endsWith(`:${turno}`)) || (x.saiu && x.dif.some((d) => /^Saiu/.test(d))));
}
// B3 e logística: que viaturas estão na retirada, depois de avisadas pela sala
const g2Avisadas = (dia, turno, vtrs) => vtrs.map((v) => ({ v, e: g2.linhas[`v|${dia}|${v.id}`]?.envio })).filter((x) => x.e).map((x) => ({ ...x, its: x.e.itens.filter((i) => g2Turno(i.fim) === turno && g2.linhas[i.id]?.vtr === x.v.id && g2.linhas[i.id].estado !== "cancelado") })).filter((x) => x.its.length);
// definida: todo posto respondido, com viatura e avisada
const g2Definida = (dia, turno, saidas) => { const l = g2Itens(g2.linhas, dia).filter((i) => g2Turno(i.fim) === turno); return l.length > 0 && l.every((i) => g2Env(dia, i) || g2Foi(dia, i.fim, i.id)) && !g2SemResposta(g2.linhas, dia, saidas).some((s) => g2Turno(s.fim) === turno && !g2Foi(dia, s.fim, s.id)); };
// quadro das viaturas da G2: o mesmo na aba Escala, na G2 do B3 e da logística e no fim do passo 2 da sala
function g2Quadro(l, dia, turno, saidas, extra = "") {
  const cd = calcularDia(data, dia), sem = g2Itens(g2.linhas, dia).filter((i) => g2Turno(i.fim) === turno && !g2Env(dia, i)), def = g2Definida(dia, turno, saidas);
  return `<section class="g2-q ${def ? "def" : ""}" aria-label="Viaturas da G2"><header><b>${def ? "✓ Viaturas da G2 definidas" : "Viaturas da G2"}</b><span>${turno === "dia" ? "☀️ turno do dia" : "🌙 turno da noite"} · ${ddmm(dia)}${def ? "" : " · a sala ainda está definindo"}</span></header>
    ${l.map(({ v, e, its }) => `<div class="g2-ql"><div class="g2-qv"><b>${esc(e.nome || v.nome)}</b><small>${esc(e.sub)}</small></div><div class="g2-qg">${e.gente ? esc(e.gente) : "Sem guarnição na escala"}<small>avisada ${g2Hora(e.q)}</small></div><ul>${its.map((i) => `<li><b>${esc(i.posto)}</b><small>${i.gente ? `${esc(i.gente)} · ` : ""}sai ${fmtHm(i.fim)}${i.mat.length ? ` · ${esc(i.mat.join(", "))}` : ""}</small></li>`).join("")}</ul></div>`).join("")}${sem.length ? `<p class="g2-qs"><b>Viatura ainda não definida:</b> ${sem.map((i) => `${esc(g2Posto(i.posto, cd))} (${fmtHm(i.fim)})`).join(", ")}</p>` : ""}${extra}</section>`;
}
function g2Designadas(l, dia, turno, saidas) {
  if (!l.length && !g2Itens(g2.linhas, dia).some((i) => g2Turno(i.fim) === turno)) return `<section class="g2-vazio"><h3>Nenhuma G2 marcada neste turno</h3><p>Quando a sala definir, os postos e as viaturas aparecem aqui sozinhos.</p></section>`;
  return g2Quadro(l, dia, turno, saidas);
}
// na aba Escala: quem não é da escala vê logo no alto que viaturas buscam o material
function g2NaEscala() {
  if (g2Setor() === "escalante" || !podeView("g2")) return ""; g2Carregar(); const dia = g2Dia(); if (!g2.carregado || g2.dia !== dia || ![dia, hojeBase()].includes(ui.dia)) return "";
  const vtrs = g2Viaturas(data, dia, g2.linhas), saidas = g2Saidas(data, dia);
  return ["dia", "noite"].map((t) => { const l = g2Avisadas(dia, t, vtrs); return l.length ? celular() && !ui.g2?.aberto ? g2Linha(l, dia, t, saidas, `data-act="g2-abrir"`) : g2Quadro(l, dia, t, saidas) : ""; }).join(""); // de manhã, a folha já é a de hoje e a G2 da noite ainda é a de ontem
}
// a logística abre em Viaturas: ali vai só a linha com os prefixos, que leva ao quadro
function g2NaFrota() {
  if (g2Setor() !== "logistica") return ""; ui.g2 ||= {}; g2Carregar(); const dia = g2Dia(); if (!g2.carregado || g2.dia !== dia) return "";
  const vtrs = g2Viaturas(data, dia, g2.linhas), saidas = g2Saidas(data, dia);
  return ["dia", "noite"].map((t) => { const l = g2Avisadas(dia, t, vtrs); return l.length ? g2Linha(l, dia, t, saidas, `data-act="g2-ir" data-m="v" data-h="${t === "dia" ? 1140 : 1860}"`) : ""; }).join("");
}
const g2Linha = (l, dia, t, saidas, ato) => `<button class="g2-lin ${g2Definida(dia, t, saidas) ? "def" : ""}" ${ato}><span>${t === "dia" ? "☀️ G2 do dia" : "🌙 G2 da noite"} ${ddmm(dia)}, buscam material:</span> <b>${l.map(({ v, e }) => esc((e.nome || v.nome).replace(/^VTR /, ""))).join(" · ")}</b><u>Ver ›</u></button>`;
function g2TextoLista(dia, turno) {
  return `🚓 *VIATURAS DA G2 · ${ddmm(dia)}*\n${turno === "dia" ? "Turno do dia" : "Turno da noite"}\n${g2Avisadas(dia, turno, g2Viaturas(data, dia, g2.linhas)).map(({ v, e, its }) => `\n*${e.nome || v.nome}*${e.gente ? `\n${e.gente}` : ""}\n${its.map((i) => `• ${i.posto}, sai ${fmtHm(i.fim)}${i.gente ? ` (${i.gente})` : ""}`).join("\n")}\n`).join("")}`.trim();
}
const g2NomeArea = (x) => x.toLowerCase().replace(/(^|\s)\S/g, (l) => l.toUpperCase());
function g2Areas() {
  const bt = (k, p, on, x) => `<button data-act="${k}" data-posto="${p.id}" data-m="${x}" class="${on ? "on" : ""}" aria-pressed="${on}">${g2NomeArea(x)}</button>`;
  const vts = g2Viaturas(data, g2Dia(), g2.linhas).filter((v) => v.tipo === "vtr" && !postoPorId(v.id).so && postoPorId(v.id).ativo !== false), sem = G2_AREAS.filter((a) => !vts.some((v) => v.areas.includes(a)));
  return `<p class="g2-dica">Toque nas áreas que podem buscar em cada posto; pode ser mais de uma. É só sugestão: a sala sempre pode escolher outra. O sistema só oferece viatura do mesmo turno do posto.</p>${sem.length ? `<p class="g2-erro">Nenhuma viatura marcada para ${sem.map(g2NomeArea).join(", ")}. Marque abaixo, em Viaturas.</p>` : ""}
    <h3 class="g2-h">Postos</h3><div class="g2-ar">${g2Postos(data, g2Dia()).filter((p) => !p.so).map((p) => { const a = g2AreasPosto(g2.linhas, p), nao = g2Nunca(g2.linhas, p.id); return `<div class="${nao ? "nao" : a.length ? "" : "sem"}"><b>${esc(p.nome)}</b><span class="g2-mats">${nao ? "" : G2_AREAS.map((x) => bt("g2-area", p, a.includes(x), x)).join("")}${g2SoHoje(p) ? "" : `<button data-act="g2-nunca" data-posto="${p.id}" class="g2-nn ${nao ? "on" : ""}" aria-pressed="${nao}">Não precisa de G2</button>`}</span></div>`; }).join("")}</div>
    <h3 class="g2-h">Viaturas</h3><div class="g2-ar">${vts.map((v) => `<div class="${v.areas.length ? "" : "sem"}"><b>${esc(v.escala)} <small>${esc(v.sub)}</small></b><span class="g2-mats">${G2_AREAS.map((x) => bt("g2-varea", v, v.areas.includes(x), x)).join("")}</span></div>`).join("")}</div>`;
}
// marca para buscar já com a viatura sugerida pela área
function g2Marcar(dia, l, msg) {
  const L = JSON.parse(JSON.stringify(g2.linhas)), ops = [], vs = g2Viaturas(data, dia, L);
  try { for (const x of l) { const op = { a: "marcar", dia, ...x }, id = `${dia}|${x.posto}|${x.fim}`; g2Aplicar(L, op, { quem: "", setor: g2Setor(), quando: "" }); ops.push(op); const v = g2Pode("vtr") && !L[id].vtr && g2Sugerir(data, dia, L, x.posto, x.fim, vs); if (v) { L[id].vtr = v.id; ops.push({ a: "vtr", id, slot: v.id }); } } } catch (e) { toast(e.message); return; }
  g2Fazer(ops, msg);
}
// pedido que chegou sem viatura (pelo link ou de outro setor) recebe a sugerida, uma vez só
function g2Distribuir(dia) {
  if (!g2Pode("vtr") || !g2.carregado || g2.dia !== dia) return; const L = JSON.parse(JSON.stringify(g2.linhas)), ops = [], vs = g2Viaturas(data, dia, L);
  for (const x of g2Itens(L, dia)) if (!x.vtr && !g2Tentou.has(x.id)) { g2Tentou.add(x.id); const v = g2Sugerir(data, dia, L, x.posto, x.fim, vs); if (v) { L[x.id].vtr = v.id; ops.push({ a: "vtr", id: x.id, slot: v.id }); } }
  if (ops.length) g2Fazer(ops);
}
function g2Enviar(slot, zap) {
  const dia = g2Dia(), r = g2Retrato(data, dia, g2.linhas, slot), fica = (x) => x && { ...x, itens: x.itens.filter((i) => ui.g2.verFoi || !g2Foi(dia, i.fim, i.id)) }, txt = g2Mensagem(dia, fica(r), g2Diferencas(fica(g2.linhas[`v|${dia}|${slot}`]?.envio), fica(r)));
  copiarQuieto(txt); if (zap) window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, "_blank", "noopener");
  g2Fazer([{ a: "enviar", dia, slot, retrato: r }], zap ? "Escolha o contato ou o grupo no WhatsApp. A mensagem também foi copiada." : "Mensagem copiada. É só colar no WhatsApp.");
}
function g2Clique(el) {
  const d = el.dataset, dia = g2Dia(), i = g2.linhas[d.id]; ui.g2 ||= {};
  switch (d.act) {
    case "g2-dia": ui.g2 = { dia: Number(d.n) ? somaDias(dia, Number(d.n)) : "" }; render(); return;
    case "g2-turno": ui.g2 = { dia: ui.g2.dia, turno: d.v }; render(); return;
    case "g2-ir": case "g2-passo": { const v = d.m || d.v, h = Number(d.h); Object.assign(ui.g2, { passo: ["1", "areas"].includes(v) ? v : "" }, h ? { turno: g2Turno(h) } : {}); if (ui.view !== "g2") { ui.view = "g2"; location.hash = "g2"; } render(); const alvo = v === "vtr" ? $("#g2-vtr") : d.act === "g2-ir" && $(`#g2-h-${h}`); if (alvo) scrollTo(0, alvo.getBoundingClientRect().top + scrollY - 90); else scrollTo(0, 0); return; }
    case "g2-cont": { const k = d.v === "foi" ? "verFoi" : d.v === "nunca" ? "verNunca" : d.v === "mais" ? "mais" : "cont"; ui.g2[k] = !ui.g2[k]; render(); return; }
    case "g2-lista": { const t = g2TextoLista(dia, g2TurnoTela(dia)); if (d.v === "zap") window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, "_blank", "noopener"); else { copiarQuieto(t); toast("Lista copiada. É só colar no WhatsApp."); } return; }
    case "g2-abrir": ui.g2.aberto = true; render(); return;
    case "g2-resp": { const it = g2Itens(g2.linhas, dia).find((x) => x.id === d.id), nao = g2.linhas[`d|${dia}`]?.nao?.includes(d.id), sim = d.r === "1";
      const responder = () => sim ? (it ? g2Fazer([{ a: "tirar", id: d.id }]) : g2Marcar(dia, [{ posto: d.posto, fim: Number(d.h) }])) : g2Fazer([...(it ? [{ a: "tirar", id: d.id }] : []), { a: "nao", dia, ids: [d.id], sim: !nao || !!it }]);
      if (it) g2Confirmar(it, responder, sim); else responder(); return; }
    case "g2-resto": { const ids = g2SemResposta(g2.linhas, dia, g2Saidas(data, dia)).filter((s) => s.fim === Number(d.h)).map((s) => s.id); g2Fazer([{ a: "nao", dia, ids, sim: true }], `${g2N(ids.length, "posto marcado", "postos marcados")} com Não.`); return; }
    case "g2-avulso-ok": { const nome = $("#g2-av-nome").value.trim().toUpperCase(), hm = $("#g2-av-h").value, quem = $("#g2-av-gm").value.trim(); if (!nome) { toast("Escreva o nome do posto."); $("#g2-av-nome").focus(); return; } if (!/^\d\d:\d\d$/.test(hm)) { toast("Diga a hora em que o posto encerra."); return; }
      let fim = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)); if (fim <= 420) fim += 1440; const p = g2Postos(data, dia).find((x) => norm(x.nome) === norm(nome)); ui.g2.av = null; ui.g2.turno = g2Turno(fim); g2Marcar(dia, [{ posto: p ? p.id : `x:${nome}`, fim, avulso: true, ...(quem ? { quem } : {}) }], `${p?.nome || nome} entrou na lista, às ${fmtHm(fim)}.`); return; }
    case "g2-linha": { const nome = g2Posto(d.posto, calcularDia(data, dia)), st = (g2.linhas.cfg?.sempre || []).includes(d.posto), b = el.getBoundingClientRect(); abrirMenu([{ t: st ? "★ Deixar de buscar todo dia" : "★ Buscar todo dia", act: "g2-sempre", d: { posto: d.posto } }, { t: "Nunca precisa de G2", act: "g2-nunca", d: { posto: d.posto } }], b.right, b.bottom, el, { tit: [nome, `encerra às ${fmtHm(Number(d.h))}`] }); return; }
    case "g2-mat": if (!i || i.estado === "cancelado") { g2Marcar(dia, [{ posto: d.posto, fim: Number(d.h), mat: [d.m] }]); return; } g2Fazer([{ a: "mat", id: d.id, mat: i.mat.includes(d.m) ? i.mat.filter((x) => x !== d.m) : [...i.mat, d.m] }]); return;
    case "g2-msg": g2Enviar(d.v, false); return;
    case "g2-zap": g2Enviar(d.v, true); return;
    case "g2-vtr-volta": g2Fazer([{ a: "usando", dia, slot: d.v, nome: "", gente: "" }], /^x:/.test(d.v) ? "Viatura tirada da lista." : "Voltou ao que está na escala."); return;
    case "g2-vtr-nova": { const nome = g2NomeVtr($("#g2-nv-nome").value), gente = $("#g2-nv-gente").value.trim(); if (!nome) { toast("Escreva o prefixo da viatura."); $("#g2-nv-nome").focus(); return; } ui.g2.nv = null; g2Fazer([{ a: "usando", dia, slot: `x:${nome}:${g2TurnoTela(dia)}`, nome, gente }], `${nome} incluída. Agora escolha ela na linha do posto.`); return; }
    case "g2-area": { const l = g2AreasPosto(g2.linhas, postoPorId(d.posto)); g2Fazer([{ a: "area", posto: d.posto, areas: l.includes(d.m) ? l.filter((x) => x !== d.m) : [...l, d.m] }]); return; }
    case "g2-varea": { const l = g2Viaturas(data, dia, g2.linhas).find((v) => v.id === d.posto)?.areas || []; g2Fazer([{ a: "varea", posto: d.posto, areas: l.includes(d.m) ? l.filter((x) => x !== d.m) : [...l, d.m] }]); return; }
    case "g2-nunca": { const n = !g2Nunca(g2.linhas, d.posto); g2Fazer([{ a: "nunca", posto: d.posto, sim: n }], `${g2Posto(d.posto, calcularDia(data, dia))} ${n ? "saiu da lista de todos os dias." : "voltou para a lista."}`); return; }
    case "g2-sempre": { const n = !(g2.linhas.cfg?.sempre || []).includes(d.posto); g2Fazer([{ a: "sempre", posto: d.posto, sim: n }], n ? "Marcado com ★. Todo dia um botão marca Sim em todos os ★ de uma vez." : "Tirado dos de todo dia."); return; }
    case "g2-sempre-todos": { const s = new Set(g2.linhas.cfg?.sempre || []), tem = new Set(g2Itens(g2.linhas, dia).map((x) => x.id)), l = g2Saidas(data, dia).filter((x) => s.has(x.posto) && !x.rende.length && !tem.has(x.id) && !g2.linhas[`d|${dia}`]?.nao?.includes(x.id) && g2Turno(x.fim) === g2TurnoTela(dia) && !g2Foi(dia, x.fim, x.id)).map((x) => ({ posto: x.posto, fim: x.fim })); g2Marcar(dia, l, `${g2N(l.length, "posto marcado", "postos marcados")}.`); return; }
    case "g2-pedidos": g2Fazer([{ a: "pedidos", dia, turno: d.v, modo: d.m }], d.m === "fechado" ? "Fechado. Os GMs não conseguem mais pedir neste turno." : "Aberto. Os GMs já podem pedir pelo link."); return;
    case "g2-link": ui.g2.link = !ui.g2.link; render(); return;
    case "g2-copiar-link": copiarQuieto(`${location.origin}/g2?k=${g2.chave}`); toast("Link copiado."); return;
    case "g2-link-novo": if (g2.chave && !confirm("O link e os QR codes atuais param de funcionar. Trocar?")) return; api("/api/g2", { method: "POST", body: JSON.stringify({ chave: true }) }).then(({ status, corpo }) => { if (status !== 200) { toast(corpo.erro || "Não deu certo."); return; } g2.chave = corpo.chave; render(); toast("Link pronto para copiar."); }).catch(() => toast("Sem conexão.")); return;
  }
}
// ---------- CONSULTA (quem só visualiza): a escala do dia em letra de ler, por posto, por horário ou só viaturas ----------
const datasVer = () => { const ds = diasVisiveis(); return `<div class="datas"><button class="ic" data-act="dia" data-n="-1" aria-label="Dia anterior" ${ds.some((x) => x < ui.dia) ? "" : "disabled"}>‹</button><input type="date" id="q-dia" value="${ui.dia}" min="${somaDias(hojeBase(), -(P().passado || 0))}" aria-label="Data"><button class="ic" data-act="dia" data-n="1" aria-label="Próximo dia" ${ds.some((x) => x > ui.dia) ? "" : "disabled"}>›</button></div>`; };
function avisoNaoFinalizada() {
  const ds = diasVisiveis(), ult = ds.filter((x) => x <= ui.dia).pop() || ds[0];
  return `<section class="painel aguardando-fin"><h2>A escala de ${SEMANA[diaSemana(ui.dia)].toLowerCase()} ${ddmm(ui.dia)} ainda não foi finalizada</h2>
    <p>Ela aparece aqui assim que o escalante finalizar este dia.</p>
    ${ult ? `<p><button class="btn pri" data-act="folha-dia" data-dia="${ult}">Ver a última finalizada (${SEMANA[diaSemana(ult)].toLowerCase()} ${ddmm(ult)})</button></p>` : ""}</section>`;
}
// minuto atual dentro da escala do dia (de madrugada ainda vale a escala de ontem); null se o dia não está em andamento
function minutoAgora(dia) {
  const h = hojeBase(), d = new Date(), m = d.getHours() * 60 + d.getMinutes();
  return dia === h && m >= 360 ? m : dia === somaDias(h, -1) && m < 480 ? m + 1440 : null; // a folha de ontem vale até a rendição da manhã
}
// um GM por linha: trechos seguidos no mesmo posto viram um horário só, com as horas extras somadas
function linhasDoPosto(cd, posto) {
  const r = [];
  for (const d of cd.designacoes.filter((x) => x.posto === posto).sort((a, b) => a.ini - b.ini)) {
    const u = r.find((x) => x.gm === d.gm && x.fim >= d.ini), he = d.nat === "he" ? d.fim - d.ini : 0;
    if (u) { u.fim = Math.max(u.fim, d.fim); u.he += he; u.nats.add(d.nat); u.funcao ||= d.funcao; } else r.push({ gm: d.gm, posto, ini: d.ini, fim: d.fim, he, nats: new Set([d.nat]), funcao: d.funcao, remanejado: d.remanejado });
  }
  return r.map((x) => ({ ...x, mudou: TURNOS.some((t) => x.ini < t.fim && x.fim > t.ini && celulaAlterada(cd, posto, t)) }));
}
const noPeriodo = (x, per, agora) => per === "agora" ? agora != null && x.ini <= agora && x.fim > agora : per === "dia" ? x.ini < 1140 && x.fim > 420 : per === "noite" ? x.fim > 1140 : true;
const turnosVer = (agora) => { // que colunas mostrar: tudo, só o dia, só a noite ou só o turno em andamento
  const p = periodoVer(agora); return p === "agora" ? [TURNOS.find((t) => agora >= t.ini && agora < t.fim) || TURNOS[0]] : p === "dia" ? TURNOS.slice(0, 2) : p === "noite" ? TURNOS.slice(2) : TURNOS;
};
function periodoVer(agora) {
  if (ui.verPer === "agora") return agora == null ? "" : "agora";
  if (!ui.verPer && celular()) return ui.verPer = agora != null && agora >= 1140 ? "noite" : "dia"; // no celular, duas colunas de cada vez
  return ui.verPer || "";
}
function corpoVer() {
  const cd = calcularDia(data, ui.dia), agora = minutoAgora(ui.dia), per = periodoVer(agora), modo = ui.verModo || P().modo, q = norm(ui.verQ || ""), fa = new Map(cd.fa.map((o) => [o.posto, o])), cols = turnosVer(agora), nC = cols.length;
  ui.desMap = new Map(cd.designacoes.map((d) => [d.id, d]));
  const achouP = (p) => q && norm(`${nomeNoDia(p, cd)} ${subNoDia(p, cd) || ""}`).includes(q), achouG = (gm) => q && norm(nomeGm(gm)).includes(q);
  const vazio = `<tr><td colspan="${nC + 1}" class="vazio-geral">${q ? `Nada com “${esc(ui.verQ)}” ${per ? "neste período" : "neste dia"}.` : "Ninguém escalado neste período."}</td></tr>`;
  if (modo === "hora") { // quem entra a cada hora: entrega e devolução de armamento, rendição
    const todos = data.postos.flatMap((p) => linhasDoPosto(cd, p.id)), ls = todos.filter((x) => noPeriodo(x, per, agora) && (!q || achouG(x.gm) || achouP(postoPorId(x.posto)))), hs = [...new Set(ls.map((x) => x.ini))].sort((a, b) => a - b);
    const cel = (x) => x ? `<td class="vh-n ${x.nats.has("he") && x.nats.size === 1 ? "he" : x.nats.has("bh") ? "bh" : postoPorId(x.posto)?.tipo === "reserva" ? "reserva" : ""}"><button class="vh ${achouG(x.gm) ? "achou" : ""}" data-act="mn-busca-gm" data-gm="${x.gm}"><b>${esc(nomeGm(x.gm))}</b><span class="vh-p">${esc(nomeNoDia(postoPorId(x.posto), cd))}</span><span class="vh-h">até ${fmtHm(x.fim)}${x.he ? ` <i>${fmtHE(x.he)}</i>` : ""}</span></button></td>` : `<td></td>`;
    const k = celular() ? 1 : 3;
    return `<table class="quadro ver-t ver-hora"><tbody>${hs.map((t) => { const g = ls.filter((x) => x.ini === t).sort((a, b) => nomeGm(a.gm).localeCompare(nomeGm(b.gm))), saem = todos.filter((x) => x.fim === t).length, at = agora != null && t <= agora && !hs.some((y) => y > t && y <= agora);
      return `<tr class="secao ${at ? "atual" : ""}"><th colspan="${k}"><b class="ver-hr">${fmtHm(t)}</b> ${g.length === 1 ? "ENTRA 1 GM" : `ENTRAM ${g.length} GMs`}${saem ? ` · ${saem === 1 ? "SAI 1" : `SAEM ${saem}`}` : ""}${at ? " · ÚLTIMA ENTRADA" : ""}</th></tr>${Array.from({ length: Math.ceil(g.length / k) }, (_, l) => `<tr>${Array.from({ length: k }, (_, c) => cel(g[l + c * Math.ceil(g.length / k)])).join("")}</tr>`).join("")}`; }).join("") || vazio}</tbody></table>`;
  }
  let linhas = "";
  for (const s of data.secoes) {
    if (!opNoDia(s, ui.dia)) continue;
    let corpo = "";
    for (const p of data.postos.filter((x) => x.secao === s.id && postoDoDia(x, ui.dia) && !fa.get(x.id)?.oculto && (modo !== "vtr" || ehViatura(x)))) {
      const ds = cd.designacoes.filter((d) => d.posto === p.id), o = fa.get(p.id); let gente = 0;
      if (q && !achouP(p) && !ds.some((d) => achouG(d.gm))) continue;
      const cels = o && !ds.length ? `<td colspan="${nC}" class="fa-cel">${o.tipo === "FA" ? "Viatura em manutenção (FA)" : "Posto fechado neste dia"}</td>` : cols.map((t) => {
        // em "agora" entra todo mundo que está de serviço, mesmo quem na folha fica na coluna do turno vizinho (ex.: 12:00–18:00)
        const aqui = ds.filter((d) => per === "agora" ? d.ini <= agora && d.fim > agora : naColuna(d, t)).sort((a, b) => a.ini - b.ini); gente += aqui.length;
        const grupos = per === "agora" ? TURNOS.map((c) => [c, aqui.filter((d) => (naColuna(d, t) ? t : TURNOS.find((x) => naColuna(d, x)) || t) === c)]).filter(([, l]) => l.length) : [[t, aqui]];
        const falta = cd.furos.some((f) => f.posto === p.id && f.turno === t.id);
        const html = grupos.map(([c, l]) => { const { mostrar: m0, junto } = juntarHeFixa(l, c, cd.designacoes), { mostrar, uniao } = unirTrechos(m0, junto, c, cd.designacoes); return mostrar.map((d) => chip(d, c, junto.get(d), uniao.get(d)).replace(/data-act="card" data-des="[^"]*"/, `data-act="mn-busca-gm" data-gm="${d.gm}"`).replace(/title="Clique para mudar[^"]*"/, `title="Ver onde ${esc(nomeGm(d.gm))} está neste dia"`).replace('class="chip', `class="chip ${achouG(d.gm) ? "achou" : ""}`)).join(""); }).join("");
        return `<td data-posto="${p.id}" data-turno="${t.id}" class="${["t4", "t1"].includes(t.id) ? "noite" : "dia"} ${t.id === "t4" && nC > 1 ? "div-noite" : ""} ${celulaAlterada(cd, p.id, t) ? "alterada" : ""}" ${celulaAlterada(cd, p.id, t) ? `title="Mudou depois que a escala foi finalizada"` : ""}>${html || (p.rondas ? `<span class="rondas">VTR/RONDAS FREQUENTES</span>` : falta && !ehViatura(p) ? `<span class="ver-falta">SEM GM</span>` : "")}</td>`;
      }).join("");
      if (!gente && !(o && !ds.length) && (ehViatura(p) || per === "agora" || !(p.rondas || cd.furos.some((f) => f.posto === p.id && cols.some((t) => t.id === f.turno))))) continue;
      const sub = p.tipo !== "reserva" && subNoDia(p, cd);
      corpo += `<tr><th scope="row" class="posto"><span class="ver-pn ${achouP(p) ? "achou" : ""}">${esc(nomeNoDia(p, cd))}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</th>${cels}</tr>`;
    }
    if (corpo) linhas += `<tr class="secao ${s.operacao ? "operacao" : s.grupamento ? "grupo" : ""}"><th scope="rowgroup" colspan="${nC + 1}">${s.operacao ? `<span class="op-f"><span class="op-selo">OPERAÇÃO</span> ${esc(s.nome)}<span class="op-info">${esc(infoOp(s.operacao))}</span></span>` : esc(s.nome)}</th></tr>${corpo}`;
  }
  return `<table class="quadro ver-t"><colgroup><col class="c-posto">${"<col>".repeat(nC)}</colgroup><thead><tr><th scope="col">${modo === "vtr" ? "VIATURA" : "POSTO"}</th>${cols.map((t) => `<th scope="col" class="${t.id === "t4" && nC > 1 ? "div-noite" : ""} ${agora != null && agora >= t.ini && agora < t.fim ? "em-curso" : ""}">${t.nome}<small>${fmtHm(t.ini)}–${fmtHm(t.fim)}</small></th>`).join("")}</tr></thead><tbody>${linhas || vazio}</tbody></table>${modo === "vtr" && !q ? frotaVer(cd) : ""}`;
}
// no modo Viaturas: o que sobrou na frota, no mesmo formato da folha
function frotaVer(cd) {
  const fr = data.frota || []; if (!fr.length) return "";
  const emUso = new Set(data.postos.filter((p) => ehViatura(p) && cd.designacoes.some((d) => d.posto === p.id)).map((p) => numeroDe(nomeNoDia(p, cd)))), res = new Set(reservadasNoDia(ui.dia).map(({ v }) => v.id));
  const lista = (f) => fr.filter(f).map((v) => `<span><b>${esc(v.prefixo)}</b> <small>${esc(v.modelo || "")}</small></span>`).join("") || `<span class="nada">—</span>`, linha = (t, f) => `<tr><th class="p">${t}</th><td><div class="fl-gente">${lista(f)}</div></td></tr>`;
  return `<table class="pt pt-fora ver-frota"><colgroup><col style="width:18%"><col></colgroup><tr class="sec"><th colspan="2">FROTA</th></tr>${linha("LIVRES (QAP)", (v) => v.situacao === "QAP" && !emUso.has(String(v.prefixo)) && !res.has(v.id))}${linha("RESERVADAS", (v) => res.has(v.id))}${linha("EM FA", (v) => v.situacao === "FA")}${linha("FA PERMANENTE", (v) => v.situacao === "FAP")}</table>`;
}
function vVer() {
  if (!ui.verAberta) { ui.verAberta = true; const o = somaDias(hojeBase(), -1); if (new Date().getHours() < 7 && ui.dia === hojeBase() && diaFinalizado(data, o)) ui.dia = diaAuto = o; } // de madrugada, abre na folha que está valendo
  const fin = diaFinalizado(data, ui.dia), h = hojeBase(), ds = diasVisiveis(), rel = ui.dia === h ? "Hoje" : ui.dia === somaDias(h, 1) ? "Amanhã" : ui.dia === somaDias(h, -1) ? "Ontem" : "";
  const tira = `<nav class="ver-dias" aria-label="Dias disponíveis">${[...new Set([...ds, h])].sort().map((x) => `<button data-act="folha-dia" data-dia="${x}" class="${x === ui.dia ? "on" : ""} ${x === h ? "hoje" : ""} ${x < h ? "foi" : ""}" ${x === ui.dia ? `aria-current="date"` : ""}><small>${x === h ? "hoje" : SEMANA[diaSemana(x)].slice(0, 3).toLowerCase()}</small><b>${ddmm(x)}</b></button>`).join("")}</nav>`;
  const cab = `<div class="ver-cab nao-imprimir"><div class="ver-tit"><h2>${rel ? `${rel}, ` : ""}${SEMANA[diaSemana(ui.dia)].toLowerCase()} ${ddmm(ui.dia)}</h2>${datasVer()}`;
  if (!fin) return `<div class="ver">${cab}</div>${tira}${g2Faixa()}${g2NaEscala()}</div>${avisoNaoFinalizada()}</div>`;
  const cd = calcularDia(data, ui.dia), agora = minutoAgora(ui.dia), modo = ui.verModo || P().modo, per = periodoVer(agora), cel = celular();
  const bt = (act, v, atual, t) => `<button data-act="${act}" data-v="${v}" class="${atual === v ? "on" : ""}" aria-pressed="${atual === v}">${t}</button>`, conta = (f) => new Set(cd.designacoes.filter((d) => d.posto && f(d)).map((d) => d.gm)).size;
  const vt = data.postos.filter((p) => ehViatura(p) && cd.designacoes.some((d) => d.posto === p.id && (agora == null || (d.ini <= agora && d.fim > agora)))).length, nAgora = agora == null ? 0 : conta((d) => d.ini <= agora && d.fim > agora);
  return `<div class="ver">${cab}<button class="btn" data-act="imprimir-folha">🖨 Imprimir</button></div>${tira}
      ${g2Faixa()}${g2NaEscala()}<div class="ver-filtros"><input type="search" id="ver-q" value="${esc(ui.verQ || "")}" placeholder="Buscar GM, posto ou viatura" aria-label="Buscar GM, posto ou viatura" autocomplete="off">
      <div class="ver-seg" role="group" aria-label="Como mostrar">${bt("ver-modo", "posto", modo, "Escala")}${bt("ver-modo", "vtr", modo, "Viaturas")}${bt("ver-modo", "hora", modo, "Por horário")}</div>
      <div class="ver-seg" role="group" aria-label="Período">${cel ? "" : bt("ver-per", "", per, "Dia todo")}${agora != null ? bt("ver-per", "agora", per, `<i class="ver-pt"></i>Agora`) : ""}${bt("ver-per", "dia", per, "Dia")}${bt("ver-per", "noite", per, "Noite")}</div></div>
      <p class="ver-num">${agora != null ? `<span><i class="ver-pt"></i><b>${nAgora}</b> em serviço agora</span>` : ""}<span><b>${conta(() => true)}</b> escalados no dia</span><span><b>${vt}</b> ${vt === 1 ? "viatura" : "viaturas"} ${agora != null ? "na rua agora" : "no dia"}</span><span><b>${conta((d) => d.nat === "he")}</b> em hora extra</span><span><b>${new Set(cd.afastados.filter((a) => !a.trabalha).map((a) => a.gm)).size}</b> fora</span></p></div>
    <div class="folha-zoom" style="zoom:${zoomFolha()};--z:${zoomFolha()};--letra:${letraFolha()}"><article class="papel papel-ed ver-papel">${cabecalhoFolha(cd, false)}
      ${avisosDoDia(ui.dia).filter((o) => o.folha).map((o) => `<p class="pt-aviso"><b>OBSERVAÇÃO:</b> ${esc(o.texto).replace(/\n/g, "<br>")}</p>`).join("")}
      <div id="ver-corpo" class="tabela-wrap">${corpoVer()}</div>${afastadosFolha(cd)}</article></div></div>`;
}
if (typeof window !== "undefined") setInterval(() => { if (ui.view === "ver" && ui.verPer === "agora" && !document.hidden && $("#ver-corpo")) { $("#ver-corpo").innerHTML = corpoVer(); preencherCelulas(); } }, 60000); // "agora" anda sozinho
function vFolha() {
  if (soVer() && !diaFinalizado(data, ui.dia)) { // quem só visualiza não vê escala ainda em montagem
    return `<div class="barra nao-imprimir">${datasVer()}</div>${avisoNaoFinalizada()}`;
  }
  const cd = calcularDia(data, ui.dia);
  const amanha = somaDias(ui.dia, 1);
  const eqs = cd.equipes.map(equipe);
  const insp = (per) => eqs.filter((e) => e.periodo === per).map((e) => (cd.inspetores.has(e.id) ? cd.inspetores.get(e.id) : e.inspetor)).filter(Boolean).join(", ");
  const faPostos = new Map(cd.fa.map((o) => [o.posto, o]));
  // o que mudou depois de finalizar ganha uma marca azul (só na tela, não sai na impressão)
  const cel = (p, t) => { const h = cel0(p, t); return celulaAlterada(cd, p.id, t) ? h.replace(/^<td([^>]*)>/, (m, at) => `<td${at.includes('class="') ? at.replace('class="', 'class="alt-fin ') : `${at} class="alt-fin"`} title="Mudou depois que a escala foi finalizada">`) : h; };
  const cel0 = (p, t) => {
    if (faPostos.has(p.id) && !cd.designacoes.some((d) => d.posto === p.id && naColuna(d, t))) return `<td colspan="2" class="c">${faPostos.get(p.id).tipo === "FA" ? "FA" : "FECHADO"}</td>`;
    const todos = cd.designacoes.filter((d) => d.posto === p.id && naColuna(d, t)).sort((a, b) => a.ini - b.ini);
    const { mostrar: a0, junto } = juntarHeFixa(todos, t, cd.designacoes), { mostrar: aqui, uniao } = unirTrechos(a0, junto, t, cd.designacoes);
    if (!aqui.length) {
      if (p.rondas) return `<td colspan="2" class="c rondas-p">VTR/RONDAS FREQUENTES</td>`;
      if (cd.furos.some((f) => f.posto === p.id && f.turno === t.id)) return `<td colspan="2" class="c furo-p">X</td>`;
      return `<td></td><td></td>`;
    }
    const fixaSo = (d) => d.fixa && !d.recorrente ? "" : d.nat;
    return `<td class="gn">${aqui.map((d) => `<div class="${fixaSo(d)} ${p.tipo === "reserva" ? "reserva" : ""}">${funcaoFolha(d)}<span class="nmf">${esc(nomeGm(d.gm))}</span>${papelOp(d.gm, d.posto) ? `<span class="r req-l">${tagPapel(d.gm, d.posto)}</span>` : ""}${d.req && !d.fixa ? `<span class="r req-l">REQ ${esc(d.req)}</span>` : ""}${(uniao.get(d)?.resto || []).filter((x) => x.req && !x.fixa && x.req !== d.req).map((x) => `<span class="r req-l">REQ ${esc(x.req)}</span>`).join("")}</div>`).join("")}</td>
      <td class="gh">${aqui.map((d) => { const u = uniao.get(d); if (u) return `<div class="${fixaSo(d)} ${p.tipo === "reserva" ? "reserva" : ""}">(${u.hr}) <span class="r he-n">${fmtHE(u.he)}</span></div>`; const j = junto.get(d); const hr = j ? `${textoCelula(d, t).split("/")[0]}/${fmtHm(j.he.fim)}` : textoCelula(d, t);
        const nHe = d.nat === "he" ? 0 : numeroHeNaColuna(d, t, j, cd.designacoes);
        return `<div class="${fixaSo(d)} ${p.tipo === "reserva" ? "reserva" : ""}">(${hr})${nHe ? ` <span class="r he-n">${fmtHE(nHe)}</span>` : j ? "" : d.recorrente ? ` <span class="r he-n">HE+</span>` : d.fixa ? ` <span class="r he-n">${fmtHE(d.fim - d.ini)}</span>` : d.nat === "he" ? ` <span class="r he-n">HE+</span>` : d.nat === "bh" ? ` <span class="r he-n">BH+</span>` : ""}</div>`; }).join("")}</td>`;
  };
  let corpo = "", corpoVtr = "", corpoRes = "", lado = "f"; // a operação sai junto de quem está acima dela no quadro
  for (const s of data.secoes) {
    if (!opNoDia(s, ui.dia)) continue;
    const ps = data.postos.filter((p) => p.secao === s.id && postoDoDia(p, ui.dia) && ((faPostos.get(p.id)?.tipo !== "FA" && !faPostos.get(p.id)?.oculto) || cd.designacoes.some((d) => d.posto === p.id)) // viatura em FA não sai na folha (a não ser que a guarnição fique nela)
      && (p.tipo === "vtr" ? cd.designacoes.some((d) => d.posto === p.id) // viatura sem ninguém escalado não sai na folha
        : p.rondas || faPostos.has(p.id) || cd.designacoes.some((d) => d.posto === p.id) || cd.furos.some((f) => f.posto === p.id))); // nem posto vazio sem vaga
    if (!ps.length) continue;
    if (s.grupamento && !cd.designacoes.some((d) => ps.some((p) => p.id === d.posto))) continue;
    let html = "";
    html += `<tr class="sec ${s.grupamento ? "grupo" : ""} ${s.operacao ? "op" : ""}"><th>${s.operacao ? `OPERAÇÃO ${esc(s.nome)}<br><span class="sub">${esc(infoOp(s.operacao))}</span>` : esc(s.nome)}</th>${TURNOS.map((t) => `<th colspan="2">${t.nome.toUpperCase()}</th>`).join("")}</tr>`;
    html += ps.map((p) => `<tr><th class="p">${esc(nomeNoDia(p, cd))}${subNoDia(p, cd) && p.tipo !== "reserva" ? ` <span class="sub">${esc(subNoDia(p, cd))}</span>` : ""}${obsNoDia(p) ? ` <span class="sub">(${esc(obsNoDia(p))})</span>` : ""}</th>${TURNOS.map((t) => cel(p, t)).join("")}</tr>`).join("");
    if (!s.operacao) lado = ps.every((p) => p.tipo === "reserva") ? "r" : s.grupamento || ps.filter(ehViatura).length * 2 > ps.length ? "v" : "f";
    if (lado === "r") corpoRes += html; else if (lado === "v") corpoVtr += html; else corpo += html;
  }
  const enquadrado = window.self !== window.top;
  return `<div class="barra nao-imprimir">${somenteLeitura() ? "" : `<button class="btn" data-act="ir-dia" data-dia="${ui.dia}">‹ Voltar ao quadro</button>`}<div class="datas"><button class="ic" data-act="dia" data-n="-1" aria-label="Dia anterior">‹</button><input type="date" id="q-dia" value="${ui.dia}" aria-label="Data"><button class="ic" data-act="dia" data-n="1" aria-label="Próximo dia">›</button></div>
    ${enquadrado ? `<p class="dica">Frente: postos. Verso: viaturas, operações e afastamentos.</p>` : `<button class="btn pri" data-act="imprimir">Imprimir / salvar PDF</button>`}</div>
  <div class="papel-wrap"><div class="fl-zoom"><article class="papel fl">
    <section class="fl-p"><div class="fl-c">${cabecalhoFolha(cd, false)}
      ${avisosDoDia(ui.dia).filter((o) => o.folha).map((o) => `<p class="pt-aviso"><b>OBSERVAÇÃO:</b> ${esc(o.texto).replace(/\n/g, "<br>")}</p>`).join("")}
      <table class="pt">${COLS_FOLHA}${corpo}</table></div>${rodapeFolha("Frente · postos")}</section>
    <section class="fl-p"><div class="fl-c"><p class="fl-cont"><b>ESCALA DE SERVIÇO</b><span>${SEMANA[diaSemana(ui.dia)]} ${ddmmaaaa(ui.dia)}</span><span>VIATURAS, OPERAÇÕES E AFASTAMENTOS</span></p>
      ${corpoVtr + corpoRes ? `<table class="pt">${COLS_FOLHA}${corpoVtr}${corpoRes}</table>` : ""}
      ${afastadosFolha(cd)}</div>${rodapeFolha("Verso · viaturas, operações e afastamentos")}</section>
  </article></div></div>`;
}


// ---------- PENDÊNCIAS (semana) ----------
const PERIODOS = [["dia", ["t2", "t3"], "Dia"], ["noite", ["t4", "t1"], "Noite"]];
function pendenciasDoDia(dia) {
  return pendencias(data, dia).map((x) => ({ ...x, posto: postoPorId(x.posto) })).filter((x) => x.posto).map((x) => ({ ...x, grav: gravidade(x.posto, x.tem) })).sort((a, b) => b.grav - a.grav); // o mais grave primeiro
}
// junta trechos seguidos do mesmo GM no mesmo posto (ex.: 07–13 + 13–19 → 07–19)
function juntarPlano(plano) {
  const out = [];
  for (const x of [...plano].sort((a, b) => String(a.gm).localeCompare(String(b.gm)) || String(a.posto).localeCompare(String(b.posto)) || a.ini - b.ini)) {
    const u = out.at(-1);
    if (u && x.tipo === "HE" && u.tipo === "HE" && u.gm === x.gm && u.posto === x.posto && u.dia === x.dia && u.fim === x.ini) u.fim = x.fim; else out.push({ ...x });
  }
  return out;
}
// Horas de HE do GM no mês (controle + previstas) num selo colorido: verde, âmbar perto do teto, vermelho acima
const minHE = (gm, dia) => { const l = horasParaSugestao(data, mesDe(dia)).get(gm); return l ? l.he + l.transporte : 0; };
function seloHE(min) {
  const teto = (data.config.tetoHE || 60) * 60, cls = min > teto ? "acima" : min >= teto * 0.75 ? "perto" : "ok";
  return `<span class="he-pill ${cls}" title="HE no mês (já no controle + prevista na escala)${min > teto ? " · passou do teto" : ""}">${fmtHoras(min)} HE</span>`;
}
// Motivo da sugestão em poucas palavras
// etiqueta pequena com as férias do mês; a preferência na ordem é só para férias longas (preferePorFerias)
const txtFerias = (f) => juntarE(f.periodos.map(([a, b]) => `${ddmm(a)} a ${ddmm(b)}`));
const seloFerias = (gm, dia) => { const f = feriasNoMes(data, mesDe(dia)).get(gm); return f ? `<span class="sel-fer" title="${f.dias} ${f.dias === 1 ? "dia" : "dias"} de férias neste mês">🏖 férias ${txtFerias(f)}</span>` : ""; };
const motivoSug = (x) => emPalavras((x?.notas || []).filter((n) => !/teto/.test(n))[0] || "");
// "escala oposta deste posto" → "Já trabalha neste posto, em outro dia"
function emPalavras(n) {
  const fica = (a, b) => `fica das ${a} às ${b}`;
  const t = n.replace(/estende (\d\d:\d\d)–(\d\d:\d\d)/, (_, a, b) => fica(a, b)).replace(/estende até (\d\d:\d\d)/, "fica até as $1").replace(/ · estende$/, ", fica mais tempo").replace(" · fica até", ", fica até").replace(" · sai às", " e sai às")
    .replace("escala oposta deste posto", "já trabalha neste posto, em outro dia").replace("deste posto · turno oposto", "já trabalha neste posto, em outro turno")
    .replace("de folga · mesmo turno", "livre neste dia, já faz esse horário").replace(/^do dia · /, "trabalha de dia, ").replace("se ofereceu para HE", "se ofereceu para hora extra")
    .replace("já está neste posto hoje · ", "já está neste posto hoje, ").replace("trabalha hoje · ", "trabalha hoje, ").replace(/^do (?=[A-ZÀ-Ú])/, "é do ").replace(/^habilitado: /, "tem habilitação: ");
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}
// Quanto o GM já tem de hora extra no mês, como um medidor até o limite
function medidorHE(min) {
  const teto = (data.config.tetoHE || 60) * 60, cls = min > teto ? "acima" : min >= teto * 0.75 ? "perto" : "ok";
  return `<span class="med ${cls}" title="Hora extra no mês: ${fmtHoras(min)} de ${data.config.tetoHE}h"><i><u style="width:${Math.min(100, Math.round((min / teto) * 100))}%"></u></i>${fmtHoras(min)} de ${data.config.tetoHE}h extras${min > teto ? " · passou" : min === teto ? " · no limite" : ""}</span>`;
}
// Vagas do dia escolhido: uma sugestão por vaga (sem repetir GM); as outras pessoas ficam em "Ver outras pessoas"
// Quem já recebeu uma oferta e ainda não respondeu não é sugerido para outra vaga no mesmo horário
// (nem quem recusou uma vaga nesse mesmo horário)
const esperando = (gm, dia, a, b) => data.ocorrencias.some((o) => o.tipo === "OFERTA" && o.de === dia && o.gms.some((g) => g.gm === gm && (g.estado === "recusou" || (g.estado === "oferecida" && !o.fechada))) && sobrepoe(...intervalo(o.ini, o.fim), a, b) > 0);
function planoSemOfertados(dias) {
  const plano = planejarCobertura(data, dias), usados = new Set(plano.filter((x) => x.gm).map((x) => `${x.dia}|${x.gm}`));
  return plano.map((x) => {
    if (x.tipo !== "HE" || !esperando(x.gm, x.dia, x.ini, x.fim)) return x;
    const s = sugerir(data, x.dia, x.posto, x.ini, x.fim).he.find((y) => !y.bloqueado && !y.semExigida && !usados.has(`${x.dia}|${y.gm.id}`) && !esperando(y.gm.id, x.dia, x.ini, x.fim) && horarioProposto(data, x.dia, y.gm.id, x.posto, x.ini, x.fim).join() === `${x.ini},${x.fim}`);
    if (!s) return { ...x, tipo: null, gm: null };
    usados.add(`${x.dia}|${s.gm.id}`); return { ...x, gm: s.gm.id };
  });
}
function vagasDoDia(d, pend) {
  const plano = juntarPlano(planoSemOfertados([d])), usados = new Set(plano.filter((x) => x.gm).map((x) => x.gm));
  const LIM = 5, todas = ui.pnTodas === d, lista = todas ? pend : pend.slice(0, LIM);
  return `<section class="pdia"><ul>${lista.map((x) => {
    const meus = plano.filter((y) => y.posto === x.posto.id && sobrepoe(y.ini, y.fim, x.ini, x.fim) > 0);
    const { remanejar, he } = sugerir(data, d, x.posto.id, x.ini, x.fim);
    const chave = `${d}|${x.posto.id}|${x.ini}`, aberto = (ui.pendMais ||= new Set()).has(chave), extras = he.filter((s) => !s.bloqueado && !s.semExigida && !usados.has(s.gm.id) && !esperando(s.gm.id, d, x.ini, x.fim)).slice(0, 10);
    const btn = (gm, ini, fim, via, motivo, principal) => via === "rem"
      ? `<button class="btn rem ${principal ? "" : "alt"}" data-act="pend-pergunta" data-via="rem" data-dia="${d}" data-posto="${x.posto.id}" data-gm="${gm}"><span class="sg"><b>${esc(nomeGm(gm))}</b><small>${esc(motivo)}</small></span><span class="sg-ir">Remanejar</span></button>`
      : `<button class="btn hebtn ${principal ? "" : "alt"}" data-act="pend-pergunta" data-via="he" data-dia="${d}" data-posto="${x.posto.id}" data-gm="${gm}" data-ini="${fmtHm(ini)}" data-fim="${fmtHm(fim)}"><span class="sg"><b>${esc(nomeGm(gm))}</b>${ini !== x.ini || fim !== x.fim ? `<span class="hr">${fmtHm(ini)}–${fmtHm(fim)}</span>` : ""}<small>${esc(motivo)}</small>${seloFerias(gm, d)}</span>${medidorHE(minHE(gm, d))}${principal ? `<span class="sg-ir">Chamar</span>` : ""}</button>`;
    const principais = meus.filter((y) => y.tipo).map((y) => {
      const s = he.find((z) => z.gm.id === y.gm) || remanejar.find((z) => z.gm.id === y.gm);
      return btn(y.gm, y.ini, y.fim, y.tipo === "REMANEJ" ? "rem" : "he", y.tipo === "REMANEJ" ? `Está sobrando em ${y.de} · sem hora extra` : motivoSug(s) || "Tem poucas horas extras no mês", true);
    }).join("");
    const of = ofertasAbertas(d).find((o) => o.posto === x.posto.id && sobrepoe(...intervalo(o.ini, o.fim), x.ini, x.fim) > 0);
    const stOf = of ? `<div class="oferta-st"><span class="of-tit">⏳ HE oferecida. O que respondeu?</span>${aguardando(of).map((g) => `<span class="of-gm"><b>${esc(nomeGm(g.gm))}</b><button class="btn mini of-sim" data-act="of-resp" data-id="${of.id}" data-gm="${g.gm}" data-e="confirmou">✓ Aceitou</button><button class="btn mini" data-act="of-resp" data-id="${of.id}" data-gm="${g.gm}" data-e="recusou">Recusou</button><button class="link" data-act="of-resp" data-id="${of.id}" data-gm="${g.gm}" data-e="cancelada">cancelar envio</button></span>`).join("")}<button class="link" data-act="of-copiar" data-id="${of.id}">copiar mensagem de novo</button></div>` : "";
    return `<li class="${of ? "com-oferta" : ""} g${x.grav}"><div class="pinfo"><span class="ps-grav">${GRAV_TXT[x.grav]}</span> <b>${esc(x.posto.nome)}</b> <span class="meta">${x.per === "dia" ? "de dia" : "à noite"}, ${fmtHm(x.ini)} às ${fmtHm(x.fim)}${x.posto.reforco ? " · reforço" : ""}${x.faltam > 1 ? ` · <b>faltam ${x.faltam}</b>` : ""}</span>${somenteLeitura() ? "" : `<button class="ic vg-mais" data-act="vg-mais" data-dia="${d}" data-posto="${x.posto.id}" data-turnos="${x.turnos.join(",")}" ${extras.length ? `data-k="${esc(chave)}"` : ""} data-outra="${aberto ? "Esconder outras pessoas" : of ? "Chamar outra pessoa" : "Ver outras pessoas"}" data-sem="${x.posto.tipo === "vtr" && x.tem === 1 ? "Deixar com 1 GM" : "Não precisa cobrir"}" aria-haspopup="menu" aria-label="Outras opções para ${esc(x.posto.nome)}" title="Ver outras pessoas, não precisa cobrir…">⋯</button>`}</div>
      ${stOf}${of ? "" : `<div class="pacoes">${principais || `<span class="meta">Ninguém livre${txtExige(x.posto.id)} nesse horário.</span>`}</div>`}
      ${aberto ? `<div class="pacoes pend-extras">${extras.map((s2) => { const [a, b] = horarioProposto(data, d, s2.gm.id, x.posto.id, x.ini, x.fim); return btn(s2.gm.id, a, b, "he", motivoSug(s2) || "Livre nesse horário", false); }).join("")}</div>` : ""}
      ${aberto ? `<div class="pend-acoes"><button class="link" data-act="pend-mais" data-k="${esc(chave)}">Esconder outras pessoas</button></div>` : ""}</li>`;
  }).join("")}</ul>${pend.length > LIM ? `<button class="btn pn-mais" data-act="pn-todas" data-dia="${d}">${todas ? "Mostrar menos" : pend.length - LIM === 1 ? "Mostrar mais 1 vaga" : `Mostrar as outras ${pend.length - LIM} vagas`}</button>` : ""}</section>`;
}
// Lembretes do mês: o que costuma ficar esquecido
// lista de GMs de um aviso: mostra alguns e "ver todos (N)" abre a lista inteira ali mesmo
function nomesAviso(chave, gms, extra = () => "") {
  const aberto = (ui.lembAberto ||= new Set()).has(chave), mostrar = aberto ? gms : gms.slice(0, 6);
  return `${mostrar.map((g) => `<button class="link" data-act="abrir-ficha" data-gm="${g.id}">${esc(g.nome)}</button>${extra(g)}`).join(", ")}${gms.length > 6 ? ` <button class="link ver-todos" data-act="lemb-todos" data-k="${chave}">${aberto ? "mostrar menos" : `ver todos (${gms.length})`}</button>` : ""}`;
}
const plural = (n, um, varios) => (n === 1 ? um : varios);
function lembretesMes() {
  const m = mesDe(ui.dia), it = [], li = (ico, txt, bt = "") => it.push(`<li><span class="lb-i" aria-hidden="true">${ico}</span><span>${txt}</span>${bt}</li>`), bt = (act, t) => `<button class="btn mini" data-act="${act}">${t}</button>`;
  const semana = Array.from({ length: 7 }, (_, i) => somaDias(ui.dia, i));
  const aguard = semana.flatMap((d) => ofertasAbertas(d).flatMap((o) => aguardando(o).map((g) => ({ d, o, g }))));
  if (aguard.length) li("⏳", `<b>${aguard.length} ${plural(aguard.length, "pessoa ainda não respondeu", "pessoas ainda não responderam")}</b> à hora extra oferecida: ${[...new Set(aguard.map((x) => `${nomeGm(x.g.gm)} (dia ${ddmm(x.d)})`))].slice(0, 5).map(esc).join(", ")}${aguard.length > 5 ? "…" : ""}`, `<button class="btn mini" data-act="msgs-abrir">Ver mensagens</button>`);
  const semInsp = semana.filter((d) => !data.inspetores?.[d]?.dia || !data.inspetores?.[d]?.noite);
  if (Object.keys(data.inspetores || {}).length && semInsp.length) li("👤", `<b>Falta escolher o inspetor</b> em ${semInsp.length} ${plural(semInsp.length, "dia", "dias")}: ${semInsp.map(ddmm).join(", ")}`, `<button class="btn mini" data-act="ir-insp" data-dia="${semInsp[0]}">Escolher</button>`);
  const faVtr = new Map();
  for (const d of semana) { const cd = calcularDia(data, d); for (const p of data.postos) { const fv = viaturaNaFrota(numeroDe(nomeNoDia(p, cd))); if (fv && fv.situacao !== "QAP" && !cd.fa.some((o) => o.posto === p.id) && cd.designacoes.some((x) => x.posto === p.id)) if (!faVtr.has(fv.prefixo)) faVtr.set(fv.prefixo, d); } }
  if (faVtr.size) li("🚓", `<b>${plural(faVtr.size, "Viatura parada", "Viaturas paradas")} na oficina, mas com gente escalada:</b> ${[...faVtr].map(([v, d]) => `${v}${d === ui.dia ? "" : ` (dia ${ddmm(d)})`}`).join(", ")}`, bt("ir-frota", "Ver viaturas"));
  const sobra = inscPaginas().filter((p) => p.aberta).map((p) => [p, (p.vagas || []).filter((v) => semana.includes(v.dia) && v.dia >= hojeBase()).map((v) => [v.dia, inscLivres(data, v)]).filter(([, n]) => n)]).filter(([, l]) => l.length);
  if (sobra.length) { const m = new Map(); for (const [, l] of sobra) for (const [d, n] of l) m.set(d, (m.get(d) || 0) + n); li("🙋", `<b>Inscrições com vaga sobrando</b> nos próximos dias: ${[...m].sort().map(([d, n]) => `${inscDia(d)} (${n})`).join(", ")}`, `<button class="btn mini" data-act="ir-insc" data-p="${sobra[0][0].id}">Ver</button>`); }
  const limbo = semPadrao(ui.dia);
  if (limbo.length) li("❓", `<b>${limbo.length} GM${plural(limbo.length, "", "s")} sem posto no padrão</b> (${plural(limbo.length, "não aparece", "não aparecem")} na escala): ${nomesAviso("limbo", limbo)}`, bt("ir-efetivo", "Resolver"));
  return `<section class="painel lembretes"><h3>Não esqueça</h3>${it.length ? `<ul>${it.join("")}</ul>` : `<p class="tudo-ok">✓ Nada pendente.</p>`}</section>`;
}
// ---------- RESUMO DO MÊS (primeira aba) ----------
// Um calendário que responde uma pergunta por vez (falta gente? quem está fora? quanta hora extra?) e, ao lado, só o dia escolhido.
let cachePan = { v: null, m: null };
function panoramaDia(d) {
  if (cachePan.v !== data._versao || cachePan.d !== data) cachePan = { v: data._versao, d: data, m: new Map() };
  if (cachePan.m.has(d)) return cachePan.m.get(d);
  const cd = calcularDia(data, d), pend = pendenciasDoDia(d), falta = pend.reduce((t, x) => t + x.faltam, 0);
  const fora = cd.afastados.filter((a) => a.tipo !== "TROCA" && !a.trabalha), he = new Map();
  for (const x of cd.designacoes) if (x.nat === "he" && x.gm) he.set(x.gm, (he.get(x.gm) || 0) + x.fim - x.ini);
  // previsão: quanto daria de HE se cada vaga aberta fosse chamada em hora extra (dia que já passou não tem mais o que chamar)
  const minVaga = (x) => (x.posto.reforco ? (x.fim - x.ini) * x.faltam : cd.furos.filter((f) => f.posto === x.posto.id && x.turnos.includes(f.turno)).reduce((t, f) => { const u = TURNOS.find((k) => k.id === f.turno); return t + ((f.fim ?? u.fim) - (f.ini ?? u.ini)) * f.faltam; }, 0));
  const vagasHE = d < hojeBase() ? [] : pend.map((x) => ({ x, min: minVaga(x) })), vagaMin = vagasHE.reduce((t, v) => t + v.min, 0);
  const r = { d, pend, falta, fora, partes: partesTxt(cd), he, heMin: [...he.values()].reduce((a, b) => a + b, 0), vagasHE, vagaMin };
  cachePan.m.set(d, r); return r;
}
// Carga de um dia = vagas abertas + vagas que já foram cobertas com HE (12h = 1 vaga). Assim, ir resolvendo a escala não muda a régua.
// A régua usa todos os dias que têm algo lançado (6 meses para trás e 2 para a frente); dia sem nada lançado ainda não diz nada.
let cacheRegua = {};
function reguaDias() {
  if (cacheRegua.d === data && cacheRegua.hj === hojeBase() && Date.now() - cacheRegua.t < 300000) return cacheRegua.r; // refaz a cada 5 min: um lançamento a mais não muda a régua
  const hj = hojeBase(), cargas = [], ds = new Set();
  for (const o of data.ocorrencias) if (o.de && !["AVISO", "DISP_HE", "DISP_FERIAS", "OFERTA"].includes(o.tipo)) for (let d = o.de, n = 0; d <= (o.ate || o.de) && n < 62; d = somaDias(d, 1), n++) ds.add(d);
  const a = somaDias(hj, -180), b = somaDias(hj, 60);
  for (const d of ds) if (d >= a && d <= b) { const cd = calcularDia(data, d), he = Math.round(cd.designacoes.reduce((t, x) => t + (x.nat === "he" && !x.fixa ? x.fim - x.ini : 0), 0) / 720); if (he || cd.afastados.length) cargas.push(pendencias(data, d).reduce((t, x) => t + x.faltam, 0) + he); }
  cargas.sort((x, y) => x - y);
  const n = cargas.length, r = { n, cargas, corte: n >= 14 ? Math.max(3, cargas[Math.floor(n * 0.8)]) : 0 }; // 1 em cada 5 dias
  cacheRegua = { d: data, hj, t: Date.now(), r }; return r;
}
const acimaDe = (x) => { const { n, cargas } = reguaDias(); return n >= 14 ? Math.round(cargas.filter((c) => c < x.falta).length / n * 100) : 0; };
// 0 = completo, 1 = falta gente, 2 = dia crítico: entre os mais difíceis de todos os dias já registrados
function nivelDia(x) {
  if (!x.falta) return 0;
  const { corte } = reguaDias(); if (corte) return x.falta >= corte ? 2 : 1;
  const pan = diasDoMes(mesDe(x.d)).map(panoramaDia), media = pan.reduce((t, y) => t + y.falta, 0) / pan.length; // ainda há poucos dias para comparar
  return x.falta >= 3 && x.falta >= media * 1.2 ? 2 : 1;
}
const faltamTxt = (n) => (n ? `${n === 1 ? "Falta" : "Faltam"} ${n}` : "Completo");
// Vagas do dia: as que ainda falta chamar alguém e as que já foram oferecidas e esperam resposta
function situacaoDia(x) { const chamar = x.pend.reduce((t, y) => t + Math.max(0, y.faltam - oferecidas(y)), 0); return { chamar, espera: x.falta - chamar }; }
const situacaoTxt = ({ chamar, espera }) => [chamar && `${chamar} para chamar`, espera && `${espera} aguardando resposta`].filter(Boolean).join(" · ") || "Escala completa";
const PN_MODOS = [["falta", "Falta gente?"], ["fora", "Quem está fora"], ["he", "Horas extras"]];
// "Falta gente?" olha para a frente: as semanas que já passaram ficam recolhidas
const inicioSemana = () => somaDias(hojeBase(), -diaSemana(hojeBase())), antesAberto = () => !!ui.pnAntes || ui.dia < inicioSemana();
const btAntes = (m, modo) => (modo === "falta" && m === mesDe(hojeBase()) && `${m}-01` < inicioSemana() ? `<button class="link" data-act="pn-antes" aria-expanded="${antesAberto()}">${antesAberto() ? "Esconder os dias que já passaram" : "Ver os dias que já passaram"}</button>` : "");
function calendarioMes(m, modo) {
  const dias = diasDoMes(m), hj = hojeBase(), pan = dias.map(panoramaDia), semana = inicioSemana(), antes = modo === "falta" ? dias.filter((d) => d < semana).length : 0, corta = antes && antes < dias.length && !antesAberto() ? antes : 0;
  const depois = corta && dias.length - corta < 14 ? Array.from({ length: 14 - (dias.length - corta) - diaSemana(dias[corta]) }, (_, i) => panoramaDia(somaDias(dias.at(-1), i + 1))) : []; // no fim do mês, mostra também o começo do próximo
  const maxF = Math.max(1, ...pan.map((x) => x.fora.length)), totHE = (x) => x.heMin + x.vagaMin, maxH = Math.max(1, ...pan.map(totHE));
  const cel = (x) => {
    const passou = x.d < hj, varios = ui.pnVarios, st = modo === "falta" ? situacaoDia(x) : null, esp = st && !st.chamar && st.espera;
    const nota = modo === "falta" ? (esp ? 9 : nivelDia(x)) : modo === "fora" ? Math.ceil((x.fora.length / maxF) * 3) : Math.ceil((totHE(x) / maxH) * 3), mudo = passou && modo === "falta";
    const val = modo === "falta" ? (esp ? st.espera : st.chamar) : modo === "fora" ? x.fora.length : fmtHoras(totHE(x)), rot = modo === "falta" ? (esp ? "aguardando" : st.chamar ? "a chamar" : "completo") : modo === "fora" ? "fora" : x.vagaMin ? `já ${fmtHoras(x.heMin)}` : "marcadas";
    const fala = `${SEMANA[diaSemana(x.d)].toLowerCase()} ${ddmm(x.d)}: ${mudo ? "já passou" : modo === "falta" ? situacaoTxt(st) : modo === "fora" ? `${x.fora.length} fora da escala` : `${fmtHoras(x.heMin)} de hora extra marcadas${x.vagaMin ? `, mais ${fmtHoras(x.vagaMin)} se chamar todas as vagas: ${fmtHoras(totHE(x))}` : ""}`}`, marcado = varios ? varios.has(x.d) : x.d === ui.dia;
    return `<button class="cal-d m-${modo} n${mudo ? "x" : nota} ${passou ? "passou" : ""} ${x.d === hj ? "hoje" : ""} ${marcado ? "sel" : ""}" data-act="${varios ? "pn-marca" : "pn-dia"}" data-dia="${x.d}" aria-pressed="${marcado}" aria-label="${esc(fala)}" ${modo === "he" ? `style="--k:${Math.round((totHE(x) / maxH) * 100)}%" title="${esc(fala)}"` : ""} ${varios && passou ? "disabled" : ""}><span class="cal-n">${mesDe(x.d) === m ? Number(x.d.slice(8)) : ddmm(x.d)}${x.d === hj ? `<em>hoje</em>` : ""}</span>${mudo ? "" : `${modo === "falta" && !x.falta ? `<b class="cal-ok">✓</b>` : `<b class="${modo === "he" && val.length > 4 ? "cal-lg" : ""}" ${modo === "he" ? `data-c="${Math.round(totHE(x) / 60)}h"` : ""}>${val}</b>`}<small class="${modo === "he" ? "cal-m" : ""}">${rot}</small>${modo === "he" && x.vagaMin ? `<small class="cal-v" data-c="+${fmtHoras(x.vagaMin)}">+${fmtHoras(x.vagaMin)} vagas</small>` : ""}${modo === "falta" && x.falta ? `<small class="cal-c" aria-hidden="true">${esp ? "⏳" : "chamar"}</small>` : ""}`}</button>`;
  };
  const leg = { falta: [["n0", "completo"], ["n1", "falta chamar"], ["n9", "só aguardando resposta"], ["n2", reguaDias().corte ? `<span title="O sistema soma as vagas abertas e as cobertas com hora extra de cada dia e compara ${reguaDias().n} dias. Os 20% mais difíceis são críticos.">dia crítico: ${reguaDias().corte} vagas ou mais</span>` : "dia crítico: falta bem mais que o normal"]], fora: [["n1", "pouca gente fora"], ["n3", "muita gente fora"]], he: [["n1", "poucas horas"], ["n3", "muitas horas"], ["nv", "<span class=\"cal-ex\"><b>já</b> = marcadas · <b class=\"v\">+ vagas</b> = se chamar todos os furos em HE</span>"]] }[modo];
  const rest = pan.filter((x) => x.d >= hj), sm = (k) => rest.reduce((t, x) => t + x[k], 0), prev = modo === "he" && rest.length ? `<p class="cal-prev">${rest.length < pan.length ? "De hoje até o fim do mês" : "No mês"}: <b>${fmtHoras(sm("heMin"))}</b> marcadas${sm("vagaMin") ? ` + <b>${fmtHoras(sm("vagaMin"))}</b> em vagas abertas = <b class="t">${fmtHoras(sm("heMin") + sm("vagaMin"))}</b> se todas forem chamadas em HE` : ". Nenhuma vaga aberta"}</p>` : "";
  return `<div class="cal-mes" role="group" aria-label="Calendário de ${nomeMes(m)}">${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => `<span class="cal-s">${d}</span>`).join("")}${"<span></span>".repeat(diaSemana(dias[corta]))}${[...pan.slice(corta), ...depois].map(cel).join("")}</div>
    <p class="cal-leg">${leg.map(([c, t]) => `<span><i class="cal-d m-${modo} ${c}"></i>${t}</span>`).join("")}</p>${prev}`;
}
function painelDoDia(x, modo) {
  const quando = `${x.d === hojeBase() ? "Hoje, " : ""}${SEMANA[diaSemana(x.d)].toLowerCase()} ${ddmm(x.d)}`, nomes = (l, extra = () => "") => l.map((g) => `<button class="link" data-act="abrir-ficha" data-gm="${g}">${esc(nomeGm(g))}</button>${extra(g)}`).join("");
  let corpo, frase, bt = "";
  if (modo === "fora") {
    const por = new Map(); for (const a of x.fora) { if (!por.has(a.tipo)) por.set(a.tipo, []); por.get(a.tipo).push(a.gm); }
    frase = x.fora.length ? `${x.fora.length} ${plural(x.fora.length, "GM fora da escala", "GMs fora da escala")}` : "Ninguém fora da escala";
    corpo = [...por].sort((a, b) => b[1].length - a[1].length).map(([t, l]) => `<div class="pn-grupo"><h4>${esc(TIPOS[t] || t)} <span class="n">${l.length}</span></h4><div class="pn-nomes">${nomes(l.sort((a, b) => nomeGm(a).localeCompare(nomeGm(b))))}</div></div>`).join("") + (x.partes.length ? `<div class="pn-grupo"><h4>Em parte do turno <span class="n">${x.partes.length}</span></h4><div class="pn-nomes">${x.partes.map((t) => `<span>${t}</span>`).join("")}</div></div>` : "");
  } else if (modo === "he") {
    frase = x.vagaMin ? `${fmtHoras(x.heMin + x.vagaMin)} previstas` : x.heMin ? `${fmtHoras(x.heMin)} de hora extra` : "Sem hora extra";
    corpo = `${x.vagaMin ? `<div class="pn-prev"><p><b>${fmtHoras(x.heMin)}</b> já marcadas + <b>${fmtHoras(x.vagaMin)}</b> se todas as vagas forem chamadas em hora extra</p><ul>${[...x.vagasHE].sort((a, b) => b.min - a.min).map(({ x: v, min }) => `<li><span>${esc(v.posto.nome)} <small>${v.per === "dia" ? "dia" : "noite"}, ${fmtHm(v.ini)}–${fmtHm(v.fim)}${v.faltam > 1 ? ` · ${v.faltam} GMs` : ""}</small></span><b>+${fmtHoras(min)}</b></li>`).join("")}</ul></div>` : ""}${x.vagaMin && x.he.size ? `<h4 class="pn-jm">Já marcadas</h4>` : ""}` + (x.he.size ? `<div class="pn-he">${[...x.he].sort((a, b) => b[1] - a[1]).map(([g, h]) => `<button class="pn-hl" data-act="abrir-ficha" data-gm="${g}"><b>${esc(nomeGm(g))}</b><span>${fmtHoras(h)} neste dia</span>${medidorHE(minHE(g, x.d))}</button>`).join("")}</div>` : "");
  } else {
    const passou = x.d < hojeBase();
    frase = passou ? "Este dia já passou" : situacaoTxt(situacaoDia(x));
    bt = !passou && situacaoDia(x).chamar && !ui.plano ? `<button class="btn pri grande" data-act="ps-abrir" data-dia="${x.d}">▶ Montar</button>` : "";
    corpo = passou ? `<p class="dica">Para consultar ou corrigir, abra o quadro deste dia.</p>` : ui.plano ? painelPlano() : x.pend.length ? `${nivelDia(x) === 2 && acimaDe(x) ? `<p class="pn-dif">Dia crítico: mais difícil que ${acimaDe(x)}% dos dias.</p>` : ""}${vagasDoDia(x.d, x.pend)}` : `<p class="tudo-ok">✓ Todos os postos têm gente neste dia.</p>`;
  }
  return `<section class="painel fila pn-dia" aria-live="polite"><header class="pn-cab"><div><h2>${quando}</h2><p class="pn-frase m-${modo} n${modo !== "falta" ? 1 : x.d < hojeBase() ? "x" : x.falta && !situacaoDia(x).chamar ? 9 : nivelDia(x)}">${frase}</p><p class="pn-ver"><button class="btn" data-act="mini-abrir" data-dia="${x.d}">Ver resumo<span class="so-pc"> da escala</span></button><button class="btn" data-act="ir-dia" data-dia="${x.d}">Abrir o quadro</button></p></div>${bt ? `<div class="pn-bts">${bt}</div>` : ""}</header>${corpo}</section>`;
}
// Vários dias escolhidos no calendário: um botão só monta todos
function painelVarios() {
  const ds = [...ui.pnVarios].sort(), sit = ds.map((d) => [d, situacaoDia(panoramaDia(d))]), n = sit.reduce((t, [, s]) => t + s.chamar, 0);
  return `<section class="painel fila pn-dia" aria-live="polite"><header class="pn-cab"><div><h2>${ds.length ? `${ds.length} ${plural(ds.length, "dia escolhido", "dias escolhidos")}` : "Escolha os dias no calendário"}</h2>${ds.length ? `<p class="pn-frase m-falta n${n ? 1 : 0}">${n ? `${n} para chamar` : "Ninguém para chamar"}</p>` : ""}</div>${n ? `<div class="pn-bts"><button class="btn pri grande" data-act="pn-montar">▶ Montar${ds.length > 1 ? ` os ${ds.length} dias` : ""}</button></div>` : ""}</header>
    ${ds.length ? `<ul class="pn-vd">${sit.map(([d, s]) => `<li><b>${SEMANA[diaSemana(d)].toLowerCase()} ${ddmm(d)}</b><span>${situacaoTxt(s)}</span><button class="link" data-act="pn-marca" data-dia="${d}" aria-label="Tirar ${ddmm(d)}">tirar</button></li>`).join("")}</ul>` : `<p class="dica">Clique em cada dia que quer montar. O sistema sugere uma pessoa para cada vaga e você confirma.</p>`}</section>`;
}
function painelHE(m) {
  const ctl = controleMes(data, m), prev = previstaMes(data, m), teto = data.config.tetoHE * 60, tot = (g) => (ctl.get(g.id)?.total || 0) + (prev.get(g.id) || 0);
  const gs = data.gms.filter((g) => tot(g) > 0).sort((a, b) => tot(b) - tot(a)), acima = gs.filter((g) => tot(g) > teto).length, perto = gs.filter((g) => tot(g) <= teto && tot(g) >= teto * 0.75).length, aberto = (ui.lembAberto ||= new Set()).has("he");
  return `<section class="painel pn-hes"><h3>Horas extras de ${MESES[Number(m.slice(5)) - 1]}</h3><p class="pn-gr">${acima ? `<b class="ruim">${acima} ${plural(acima, "GM passou", "GMs passaram")}</b> do limite de ${data.config.tetoHE}h` : `<b>Ninguém passou</b> do limite de ${data.config.tetoHE}h`}${perto ? ` · ${perto} ${plural(perto, "está perto", "estão perto")}` : ""}</p>
    ${gs.length ? `<div class="pn-he">${gs.slice(0, aberto ? 60 : 5).map((g) => `<button class="pn-hl" data-act="abrir-ficha" data-gm="${g.id}"><b>${esc(g.nome)}</b>${medidorHE(tot(g))}</button>`).join("")}</div>${gs.length > 5 ? `<button class="link" data-act="lemb-todos" data-k="he">${aberto ? "Mostrar menos" : `Ver todos (${gs.length})`}</button>` : ""}<p class="dica">O que passa de ${data.config.tetoHE}h vai para o mês seguinte.</p>` : `<p class="dica">Nenhuma hora extra no mês.</p>`}</section>`;
}
function vPendencias() {
  const m = mesDe(ui.dia), hj = hojeBase(), varios = ui.pnVarios; if (varios) ui.pnModo = "falta";
  const modo = (ui.pnModo ||= "falta"), crit = varios ? diasDoLote("criticos").length : 0;
  const escolher = modo !== "falta" || somenteLeitura() ? "" : varios ? `<div class="pn-esc on"><button class="btn mini" data-act="pn-pega" data-q="semana">Próximos 7 dias</button>${crit ? `<button class="btn mini" data-act="pn-pega" data-q="criticos">${plural(crit, "O dia crítico", `Os ${crit} dias críticos`)}</button>` : ""}<button class="link" data-act="pn-varios">Voltar a um dia só</button></div>` : `<div class="pn-esc"><button class="link" data-act="pn-varios">Escolher vários dias</button>${btAntes(m, modo)}</div>`;
  return `
  <div class="pn-grade">
    <section class="painel pn-cal"><header class="pn-cab"><div class="datas"><button class="ic" data-act="pn-mes" data-n="-1" aria-label="Mês anterior">‹</button><h2 class="titulo-mes">${nomeMes(m)}</h2><button class="ic" data-act="pn-mes" data-n="1" aria-label="Próximo mês">›</button></div>
      <div class="pn-modos" role="group" aria-label="O que mostrar no calendário">${PN_MODOS.map(([k, t]) => `<button data-act="pn-modo" data-m="${k}" class="${k === modo ? "on" : ""}" aria-pressed="${k === modo}">${t}</button>`).join("")}</div></header>${calendarioMes(m, modo)}${escolher}</section>
    <div class="pn-lemb">${lembretesMes()}</div>
    ${varios ? painelVarios() : painelDoDia(panoramaDia(ui.dia), modo)}
  </div>
  <div class="pn-baixo">${painelHE(m)}</div>
  <details class="painel pn-mapa" id="pn-mapa" ${ui.mapaAberto ? "open" : ""}><summary>Ver a escala da semana inteira, com os furos de cada dia</summary>${ui.mapaAberto ? mapaSemana() : ""}</details>`;
}
// Mini escala: a folha da semana inteira numa tela só, com os nomes de dia e de noite e cada furo em vermelho
const furosDe = (cd, p, ts) => cd.furos.filter((x) => x.posto === p.id && ts.includes(x.turno)), quantos = (fs) => (fs.length ? Math.max(...fs.map((x) => x.faltam)) : 0);
const fSel = (fs) => { const a = TURNOS.find((t) => t.id === fs[0].turno), b = TURNOS.find((t) => t.id === fs.at(-1).turno); return `${fmtHm(a.ini)} às ${fmtHm(b.fim)}`; };
const celulaMini = (p, { d, cd }, [per, ts]) => {
  const onde = `${p.nome} · ${SEMANA[diaSemana(d)].toLowerCase()} ${ddmm(d)} ${per === "dia" ? "de dia" : "à noite"}`, fs = furosDe(cd, p, ts), n = quantos(fs), lim = ts.map((t) => TURNOS.find((x) => x.id === t));
  if (cd.fa.some((o) => o.posto === p.id)) return `<td class="${per} me-fa" title="${esc(onde)}: fora de atividade">FA</td>`;
  const des = cd.designacoes.filter((x) => x.posto === p.id && x.gm && sobrepoe(x.ini, x.fim, lim[0].ini, lim[1].fim) >= Math.min(180, x.fim - x.ini)), gms = new Map();
  for (const x of des) { const g = gms.get(x.gm) || { he: true, h: [] }; if (x.nat !== "he" || x.fixa) g.he = false; g.h.push(`${fmtHm(x.ini)}–${fmtHm(x.fim)}`); gms.set(x.gm, g); }
  const nomes = [...gms].map(([g, x]) => `<span class="me-gm ${x.he ? "he" : ""}" title="${esc(nomeGm(g))} ${x.h.join(" + ")}${x.he ? " · hora extra" : ""}">${esc(nomeGm(g))}</span>`).join("");
  const furo = n ? `<button class="me-furo" data-act="pend-abrir" data-dia="${d}" data-posto="${p.id}" data-turno="${fs[0].turno}" title="${esc(onde)}: ${n === 1 ? "falta 1 GM" : `faltam ${n} GMs`}, das ${fSel(fs)}. Clique para resolver" aria-label="${esc(onde)}: ${n === 1 ? "falta 1" : `faltam ${n}`}">${n === 1 ? "FALTA 1" : `FALTAM ${n}`}</button>` : "";
  return `<td class="${per} ${n ? "tem-furo" : ""}">${nomes}${furo}${!nomes && !n && p.rondas ? `<span class="me-rondas" title="VTR/rondas frequentes">RONDAS</span>` : ""}</td>`;
};
function mapaSemana() {
  const dias = Array.from({ length: 7 }, (_, i) => somaDias(ui.dia, i)), porDia = dias.map((d) => ({ d, cd: calcularDia(data, d), pan: panoramaDia(d) })), soFuros = !!ui.mapaFuros;
  const postos = data.postos.filter((p) => (p.ativo !== false && !p.so && !p.de && (p.rondas || (p.vagas && Object.values(p.vagas).some(Boolean)))) || porDia.some(({ cd }) => cd.furos.some((x) => x.posto === p.id)));
  const linhas = data.secoes.map((s) => {
    const ps = postos.filter((p) => p.secao === s.id && (!soFuros || porDia.some(({ cd }) => cd.furos.some((x) => x.posto === p.id))));
    if (!ps.length) return "";
    return `<tr class="me-sec"><th scope="rowgroup">${esc(s.nome)}</th>${porDia.map(({ cd }) => { const n = ps.reduce((t, p) => t + PERIODOS.reduce((u, [, ts]) => u + quantos(furosDe(cd, p, ts)), 0), 0); return `<td colspan="2" class="${n ? "falta" : ""}">${n ? faltamTxt(n).toLowerCase() : ""}</td>`; }).join("")}</tr>`
      + ps.map((p) => `<tr><th scope="row" title="${esc(p.nome)}">${esc(p.nome)}</th>${porDia.map((x) => PERIODOS.map((per) => celulaMini(p, x, per)).join("")).join("")}</tr>`).join("");
  }).join("");
  return `<div class="me-barra"><div class="datas"><button class="ic" data-act="dia" data-n="-7" aria-label="7 dias antes">‹</button><b>${ddmm(dias[0])} a ${ddmm(dias[6])}</b><button class="ic" data-act="dia" data-n="7" aria-label="7 dias depois">›</button></div>
      ${seletor("mapa-furos", [["", "Todos os postos"], ["1", "Só onde falta gente"]], soFuros ? "1" : "", "Quais postos mostrar")}
      <span class="me-leg"><i class="me-furo">FALTA 1</i> clique para resolver <i class="me-gm he">NOME</i> hora extra</span></div>
    <div class="tabela-wrap me-wrap"><table class="mini-esc"><colgroup><col class="c-p">${"<col><col>".repeat(7)}</colgroup><thead><tr><th rowspan="2">POSTO</th>${porDia.map(({ d, pan }) => `<th colspan="2" class="me-dia n${nivelDia(pan)} ${d === hojeBase() ? "hoje" : ""}"><button data-act="ir-dia" data-dia="${d}" title="Abrir o quadro de ${ddmm(d)}">${SEMANA[diaSemana(d)].slice(0, 3).toUpperCase()} ${ddmm(d)}<small>${pan.falta ? faltamTxt(pan.falta).toLowerCase() : "✓ completo"}</small></button></th>`).join("")}</tr>
      <tr>${dias.map(() => `<th class="dia">DIA</th><th class="noite">NOITE</th>`).join("")}</tr></thead><tbody>${linhas || `<tr><td colspan="15" class="me-vazio">✓ Nenhum posto com furo nestes 7 dias.</td></tr>`}</tbody></table></div>`;
}

// ---------- AJUSTES ----------
// "Padrão ímpar · dia (nov/26)": o padrão é sempre relativo ao mês. Quem trabalha no dia 1º do mês é o ímpar daquele mês.
// Depois de um mês de 31 dias a alternância segue e as equipes trocam de nome (o par vira ímpar).
const MES_CURTO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesCurto = (dia) => `${MES_CURTO[Number(dia.slice(5, 7)) - 1]}/${dia.slice(2, 4)}`;
function padraoNoMes(eqId, dia) { return calcularDia(data, `${dia.slice(0, 7)}-01`).equipes.includes(eqId) ? "ímpar" : "par"; }
function rotuloEquipe(eq, dia = ui.dia, curto = false) {
  if (!eq) return "";
  if (eq.tipo !== "alternado") return eq.nome;
  const r = `Padrão ${padraoNoMes(eq.id, dia)} · ${eq.periodo}`;
  return curto ? r : `${r} (${mesCurto(dia)})`;
}
function linhasCabecalho() {
  const c = data.config;
  return c.cabecalhoLinhas?.length ? c.cabecalhoLinhas : String(c.cabecalho || "").split(" · ").filter(Boolean);
}
// Função como ícone (volante = motorista, distintivo = patrulheiro) para não poluir a folha
const ICO_FUNCAO = {
  Motorista: `<svg class="ico-fn" viewBox="0 0 24 24" aria-label="Motorista" role="img"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2.6"/><path d="M3.5 11h6M14.5 11h6M12 14.6V21" stroke="currentColor" stroke-width="2.4" fill="none"/></svg>`,
  Patrulheiro: `<svg class="ico-fn" viewBox="0 0 24 24" aria-label="Patrulheiro" role="img"><path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5l1.3 2.7 3 .4-2.2 2.1.5 3L12 14.3l-2.6 1.4.5-3-2.2-2.1 3-.4z"/></svg>`,
};
const icoFuncao = (f) => ICO_FUNCAO[f] || "";
// motorista / patrulheiro só faz sentido em viatura
const emVtr = (postoId) => postoPorId(postoId)?.tipo === "vtr";
// na folha, a letra num quadradinho (M = motorista, P = patrulheiro), mais fácil de ler impresso
const funcaoFolha = (d) => (emVtr(d.posto) && ICO_FUNCAO[d.funcao] ? `<span class="fn-l" title="${d.funcao}">${d.funcao[0]}</span>` : "");
// Afastados (folga, falta, férias…): separados em diurno e noturno; férias, atestados, licenças e cursos
// por período (quem saiu primeiro em cima), o resto em ordem alfabética.
const POR_PERIODO = new Set(["FERIAS", "LICENCA", "ATESTADO", "CURSO"]);
function periodoGm(gmId, dia) { const eq = equipe(vigente(gmPorId(gmId), dia)?.equipe); return eq?.periodo === "noite" ? "noite" : "dia"; }
function ordenarAfastados(lista) {
  const nome = (a) => nomeGm(a.gm);
  return [...lista].sort((a, b) => (POR_PERIODO.has(a.tipo) && POR_PERIODO.has(b.tipo) ? (a.oc.de || "").localeCompare(b.oc.de || "") || (a.oc.ate || a.oc.de || "").localeCompare(b.oc.ate || b.oc.de || "") : 0) || nome(a).localeCompare(nome(b)));
}
function separarTurno(lista, dia) { const o = ordenarAfastados(lista); return { dia: o.filter((a) => periodoGm(a.gm, dia) === "dia"), noite: o.filter((a) => periodoGm(a.gm, dia) === "noite") }; }
// HE em viatura: escolher motorista ou patrulheiro. A função que falta na guarnição naquele horário vem primeiro.
function funcaoQueFalta(posto, dia, ini, fim) {
  const [a, b] = typeof ini === "number" ? [ini, fim] : intervalo(ini, fim);
  const fs = calcularDia(data, dia).designacoes.filter((x) => x.posto === posto && sobrepoe(x.ini, x.fim, a, b) > 0).map((x) => x.funcao);
  return fs.includes("Motorista") ? "Patrulheiro" : "Motorista";
}
function itensLancarHE(dd, rotulo, nat = "he") {
  if (!emVtr(dd.posto)) return [{ t: rotulo, act: "pend-he", d: { ...dd, nat } }];
  const falta = funcaoQueFalta(dd.posto, dd.dia, dd.ini, dd.fim), ordem = falta === "Motorista" ? ["Motorista", "Patrulheiro"] : ["Patrulheiro", "Motorista"];
  return [{ t: rotulo, sub: [...ordem.map((f) => ({ t: `como ${f.toLowerCase()}${f === falta ? " (falta na guarnição)" : ""}`, act: "pend-he", d: { ...dd, nat, fn: f }, padrao: f === falta })), { t: "sem função", act: "pend-he", d: { ...dd, nat } }] }];
}
function vAjustes() {
  const c = data.config;
  const anc = c.ancora || { data: ui.dia, equipes: [] };
  const alt = (per) => data.equipes.filter((e) => e.tipo === "alternado" && e.periodo === per);
  const sel = (per) => `<select id="aj-${per}">${alt(per).map((e) => `<option value="${e.id}" ${anc.equipes.includes(e.id) ? "selected" : ""}>${esc(e.nome)} (${e.id})</option>`).join("")}</select>`;
  const prox = Array.from({ length: 6 }, (_, i) => somaDias([anc.data, hojeBase()].sort()[1], i));
  return `<div class="aj-grade"><section class="painel ajustes"><h2>Quem trabalha em que dia</h2>
    <p class="dica">Escolha um dia e quais equipes trabalham nele. O sistema faz o dia sim, dia não sozinho.</p>
    <div class="linha"><label>Dia de referência <input type="date" id="aj-data" value="${anc.data}"></label>
      <label>Equipe do dia ${sel("dia")}</label><label>Equipe da noite ${sel("noite")}</label></div>
    <p class="dica">Trabalham: ${prox.map((d) => `${ddmm(d)} ${calcularDia(data, d).equipes.map((e) => equipe(e)).filter((e) => e?.tipo === "alternado").map((e) => e.nome.split(" · ")[0]).filter((x, i, l) => l.indexOf(x) === i).join(" e ")}`).join(" · ")}</p>
    <details><summary>Ver mês a mês</summary>
    <p class="dica">Padrão ímpar = quem trabalha nos dias ímpares do mês. Depois de um mês com 31 dias, as equipes trocam de nome.</p>
    <div class="tabela-wrap"><table class="lanc meses-pad"><thead><tr><th>Mês</th><th>Padrão ímpar</th><th>Padrão par</th></tr></thead><tbody>
    ${Array.from({ length: 6 }, (_, i) => { let m = ui.dia.slice(0, 7); for (let k = 0; k < i; k++) m = mesSeguinte(m); const d1 = `${m}-01`;
      const imp = calcularDia(data, d1).equipes, todas = data.equipes.filter((e) => e.tipo === "alternado");
      return `<tr><td>${nomeMes(m)}</td><td>${todas.filter((e) => imp.includes(e.id)).map((e) => esc(e.id)).join(" + ")}</td><td>${todas.filter((e) => !imp.includes(e.id)).map((e) => esc(e.id)).join(" + ")}</td></tr>`; }).join("")}
    </tbody></table></div></details>
    <h2>Limite de horas extras</h2>
    <div class="linha"><label>Horas pagas por mês, por GM <input type="number" id="aj-teto" min="1" max="300" value="${c.tetoHE}"></label></div>
    <p class="dica">O que passar do limite vai para o mês seguinte.</p>
    <div class="aj-salvar"><button class="btn pri" data-act="salvar-ajustes">Salvar ajustes</button></div>
    </section><div class="aj-col"><section class="painel ajustes"><h2>Folha impressa</h2>
    <p class="dica">Título, inspetor chefe, brasões e tamanho do papel.</p>
    <button class="btn" data-act="cab-abrir">Editar o cabeçalho da folha…</button>
    </section>${painelAcessos()}</div></div>
    ${SERVIDOR ? `<section class="painel ajustes"><h2>Histórico de alterações</h2><p class="dica">Quem mudou o quê, do mais recente para o mais antigo. O histórico não pode ser apagado.</p><div id="historico"><p class="dica">Carregando…</p></div></section>` : ""}`;
}

// ---------- LANÇAMENTO RÁPIDO ----------
const EXEMPLOS = ["folga {A} 28/11", "férias {A} 1/12 a 30/12 req 1402", "he {A} hoje 19-01 vtr 1317 req 1504", "troca {A} por {B} 29/11", "remanejar {A} parcão amanhã", "curso {A} 28/11 07-13", "dispensa {B} hoje a partir da meia-noite", "fa vtr 1281 26/11 a 30/11"];
// ---------- CHAMADOS PARA HORA EXTRA DE UM GM ----------
// Tudo o que foi oferecido ou lançado (sem a HE fixa), para responder "para que dia eu chamei fulano?"
const EST_CHAM = { oferecida: ["Sem resposta", "esp"], confirmou: ["Aceitou", "ok"], recusou: ["Recusou", "nao"], escalado: ["Na escala", "ok"], inscrito: ["Se inscreveu", "ok"], nada: ["Não respondeu", ""], saiu: ["Aceitou, mas saiu da escala", "nao"] };
function chamadosHE(gm) {
  const hj = hojeBase(), hes = data.ocorrencias.filter((o) => (o.tipo === "HE" || o.tipo === "BH_MAIS") && o.gm === gm), usadas = new Set(), l = [];
  for (const o of data.ocorrencias) if (o.tipo === "OFERTA") for (const x of o.gms || []) {
    if (x.gm !== gm || x.estado === "cancelada") continue;
    const h = x.estado === "confirmou" && hes.find((y) => !usadas.has(y.id) && (y.oferta === o.id || (y.de === o.de && y.posto === o.posto)));
    if (h) usadas.add(h.id);
    const y = h || o, aberta = x.estado === "oferecida" && !o.fechada && o.de >= hj;
    l.push({ dia: y.de, posto: y.posto, ini: y.ini, fim: y.fim, bh: h ? h.tipo === "BH_MAIS" : o.nat === "bh", em: x.em || o.criada || "", id: aberta ? o.id : "", of: o, estado: x.estado === "oferecida" ? (aberta ? "oferecida" : "nada") : x.estado === "confirmou" && !h ? "saiu" : x.estado });
  }
  for (const h of hes) if (!usadas.has(h.id)) l.push({ dia: h.de, posto: h.posto, ini: h.ini, fim: h.fim, bh: h.tipo === "BH_MAIS", em: h.insc?.d ? h.insc.em : "", id: "", estado: h.insc?.d ? "inscrito" : "escalado" });
  return { prox: l.filter((x) => x.dia >= hj).sort((a, b) => a.dia.localeCompare(b.dia)), antes: l.filter((x) => x.dia < hj).sort((a, b) => b.dia.localeCompare(a.dia)) };
}
const quandoChamou = (em) => { const t = new Date(em); return !em || isNaN(t) ? "" : `chamado em ${String(t.getDate()).padStart(2, "0")}/${String(t.getMonth() + 1).padStart(2, "0")} às ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; };
function linhaChamado(gm, x) {
  const [t, c] = EST_CHAM[x.estado], fn = x.id && emVtr(x.posto) ? funcaoQueFalta(x.posto, x.dia, x.ini, x.fim) : "", bt = (e, rot, cls) => `<button class="btn mini ${cls}" data-act="of-resp" data-id="${x.id}" data-gm="${gm}" data-e="${e}"${e === "confirmou" && fn ? ` data-fn="${fn}"` : ""}>${rot}</button>`;
  return `<li><button class="ch-dia" data-act="vaga-quadro" data-dia="${x.dia}" data-posto="${x.posto}" title="Ver no quadro"><b>${ddmm(x.dia)}</b><small>${x.dia === hojeBase() ? "hoje" : SEMANA[diaSemana(x.dia)].slice(0, 3).toLowerCase()}</small></button>
    <span class="ch-onde"><b>${esc(postoPorId(x.posto)?.nome || "")}</b><small>${[`${x.ini} às ${x.fim}`, x.bh && "banco de horas", quandoChamou(x.em).replace("chamado", x.estado === "inscrito" ? "se inscreveu" : "chamado")].filter(Boolean).join(" · ")}</small></span>
    <span class="ch-st"><b class="hr-s ${c}">${t}</b>${x.id && !somenteLeitura() ? `<span class="ch-bts">${bt("confirmou", "✓ Aceitou", "of-sim")}${bt("recusou", "Recusou", "")}</span>` : ""}</span></li>`;
}
// max = quantos dos que já passaram aparecem
function blocoChamados(gm, max = 3) {
  const { prox, antes } = chamadosHE(gm), ul = (l) => `<ul class="chams">${l.map((x) => linhaChamado(gm, x)).join("")}</ul>`;
  return `<div class="ch-bloco"><p class="ch-rot">Chamado para hora extra</p>${prox.length ? ul(prox) : `<p class="dica">Nenhuma hora extra oferecida de hoje em diante.</p>`}${antes.length && max ? `<p class="ch-rot">Já passaram</p>${ul(antes.slice(0, max))}` : ""}</div>`;
}
function resumoChamado(gm) {
  const { prox } = chamadosHE(gm), x = prox.find((y) => y.estado === "oferecida") || prox.find((y) => y.estado !== "recusou"); if (!x) return "";
  return `${ddmm(x.dia)} ${postoPorId(x.posto)?.nome || ""} · ${EST_CHAM[x.estado][0].toLowerCase()}`;
}
// Só o nome na barra (sem dizer o que lançar) = busca. O nome exato abre o cartão; os parecidos ficam embaixo.
function gmsDaBarra(txt) {
  const q = norm(txt.trim()).replace(/\s+/g, " "); if (q.length < 2) return null;
  const l = data.gms.filter((g) => norm(g.nome).includes(q)).sort((a, b) => (a.ativo === false) - (b.ativo === false) || norm(b.nome).startsWith(q) - norm(a.nome).startsWith(q) || a.nome.localeCompare(b.nome));
  if (!l.length) return null;
  const g = l.find((x) => norm(x.nome) === q) || (l.length === 1 ? l[0] : null);
  return { g, l: l.filter((x) => x !== g) };
}
function previaBusca({ g, l }) {
  if (!g) return `<p class="dica">Escolha a pessoa:</p><ul class="bg-lista cmd-gms">${l.slice(0, 8).map((x, i) => { const c = resumoChamado(x.id); return `<li><button class="pessoa ${i ? "" : "sel"}" data-act="cmd-gm" data-gm="${x.id}"><b>${esc(x.nome)}</b><small>${c ? `📲 ${esc(c)}` : esc(situacaoCurta(x, ui.dia))}</small></button></li>`; }).join("")}</ul>${l.length > 8 ? `<p class="dica">E mais ${l.length - 8}. Continue digitando.</p>` : ""}`;
  return `<div class="cmd-cab"><div><b class="bg-nome">${esc(g.nome)}</b> <small class="meta">${ddmm(ui.dia)}: ${esc(situacaoCurta(g, ui.dia))}</small></div><button class="btn pri sel" data-act="abrir-ficha" data-gm="${g.id}">Abrir ficha</button></div>${blocoChamados(g.id)}
    ${l.length ? `<p class="dica">Outros com esse nome: ${l.slice(0, 6).map((x) => `<button class="link" data-act="cmd-gm" data-gm="${x.id}">${esc(x.nome)}</button>`).join(", ")}</p>` : ""}<p class="dica">Enter abre a ficha. Para lançar, continue escrevendo: <i>${esc(g.nome.toLowerCase())} folga 28/11</i></p>`;
}
function efeitoComando(r) {
  const nao = impedeLancar(r); if (nao) return `<p class="dica falta-txt">${esc(nao)}.</p>`;
  if (!["FOLGA", "FALTA", "ATESTADO", "DISPENSA", "PARTE", "BH_COMP", "TROCA"].includes(r.tipo) || !r.gm || (r.ate && r.ate !== r.de)) return "";
  const sv = servicoDe(r.gm, r.de), onde = sv.length && (postoPorId(sv[0].posto)?.nome || "À disposição");
  return `<p class="dica ${sv.length ? "" : "falta-txt"}">${sv.length ? `Está em <b>${esc(onde)}</b> neste dia${r.tipo === "TROCA" ? "" : r.tipo === "PARTE" ? "; a vaga abre só nesse horário" : "; a vaga fica aberta"}.` : `Atenção: ${esc(nomeGm(r.gm))} já não trabalha neste dia.`}</p>`;
}
function previaComando(txt) {
  const box = $("#cmd-prev");
  if (!box) return;
  if (!txt.trim()) {
    const [A, B] = [data.gms[5]?.nome || "", data.gms[60]?.nome || ""];
    box.innerHTML = `<p class="dica"><b>Digite só o nome</b> de um GM para ver para que dias ele foi chamado e abrir a ficha.</p><p class="dica">Para lançar, escreva como falaria. Exemplos (clique para usar):</p><div class="exs">${EXEMPLOS.map((e) => { const x = e.replace("{A}", A.toLowerCase()).replace("{B}", B.toLowerCase()); return `<button class="ex" data-act="cmd-ex" data-txt="${esc(x)}">${esc(x)}</button>`; }).join("")}</div>`;
    return;
  }
  const busca = gmsDaBarra(txt); if (busca) { box.innerHTML = previaBusca(busca); return; }
  const r = interpretar(txt, data, ui.dia, hojeBase());
  if (!r.tipo && !r.gm && r.posto) { // só o nome do posto ou o número da viatura: leva até ele
    box.innerHTML = `<p class="dica"><b>${esc(postoPorId(r.posto).nome)}</b>: tecle Enter para ver na escala.</p>`; return; }
  const campo = (rot, val, ok = true) => `<span class="cp ${ok ? "" : "falta"}"><small>${rot}</small>${val}</span>`;
  const partes = [campo("Tipo", r.tipo ? esc(nomeTipo(r)) : "?", !!r.tipo)];
  if (r.tipo !== "FA") partes.push(campo("GM", r.gm ? esc(nomeGm(r.gm)) : "?", !!r.gm));
  if (r.tipo === "TROCA") partes.push(campo("Quem assume", r.substituto ? esc(nomeGm(r.substituto)) : "?", !!r.substituto));
  partes.push(campo(r.ate && r.ate !== r.de ? "Período" : "Data", `${SEMANA[diaSemana(r.de)].slice(0, 3).toLowerCase()} ${ddmm(r.de)}${r.ate && r.ate !== r.de ? ` a ${ddmm(r.ate)}` : ""}${r.dataPresumida ? " (dia aberto)" : ""}`));
  if (r.ini || r.tipo === "HE" || r.tipo === "BH_MAIS") partes.push(campo("Horário", r.ini ? `${r.ini}–${r.fim}` : "?", !!r.ini));
  if (r.posto || ["HE", "BH_MAIS", "REMANEJ", "FA"].includes(r.tipo)) partes.push(campo(r.tipo === "FA" ? "Viatura" : "Posto", r.posto ? esc(postoPorId(r.posto).nome) : "?", !!r.posto));
  if (r.obs) partes.push(campo("Motivo", esc(r.obs)));
  if (r.req) partes.push(campo("REQ", esc(r.req)));
  box.innerHTML = `<div class="cps">${partes.join("")}</div>
    ${r.ambiguo ? `<p class="dica">"${esc(r.ambiguo.termo)}" pode ser: ${r.ambiguo.opcoes.map(esc).join(", ")}</p>` : ""}
    ${r.completo ? efeitoComando(r) : ""}${r.completo && !impedeLancar(r) ? `<p class="ok-linha"><button class="btn pri" data-act="cmd-lancar">Lançar</button> <span class="dica">ou tecle Enter</span></p>` : r.completo ? "" : `<p class="dica falta-txt">Falta: ${r.faltando.join(", ")}</p>${r.tipo === "HE" && r.gm ? blocoChamados(r.gm, 0) : ""}`}`;
}
const limparBarra = () => { const c = $("#cmd"); if (!c) return; c.value = ""; c.blur(); $("#cmd-prev").hidden = true; document.body.classList.remove("cmd-aberto"); };
const previaSeMudou = () => { if (!$("#cmd-prev .sel")) previaComando($("#cmd").value); };
function verPosto(id) {
  if (ui.soFuros) { ui.soFuros = false; render(); }
  const el = document.querySelector(`table.quadro th.posto [data-posto="${id}"], .inteira [data-posto="${id}"]`); if (!el) { toast(`${postoPorId(id).nome} não aparece neste dia.`); return; }
  el.scrollIntoView({ block: "center", behavior: semAnim() ? "auto" : "smooth" }); piscarCel(el.closest("th") || el);
}
function lancarComando() {
  const inp = $("#cmd");
  if (gmsDaBarra(inp.value)) { previaSeMudou(); $("#cmd-prev .sel")?.click(); return; }
  const r = interpretar(inp.value, data, ui.dia, hojeBase());
  if (!r.tipo && !r.gm && r.posto) { limparBarra(); verPosto(r.posto); return; }
  if (!r.completo || impedeLancar(r)) { previaComando(inp.value); return; }
  const o = { id: novoId(), tipo: r.tipo, de: r.de };
  for (const k of ["gm", "substituto", "ate", "ini", "fim", "posto", "req", "curso", "obs"]) if (r[k]) o[k] = r[k];
  mudar(`Lançado: ${nomeTipo(r)}${o.gm ? " · " + nomeGm(o.gm) : ""} · ${ddmm(o.de)}${o.ate && o.ate !== o.de ? " a " + ddmm(o.ate) : ""}`, () => data.ocorrencias.push(o));
  inp.value = ""; previaComando(""); $("#cmd-prev").hidden = true; // pronto para o próximo, sem tapar a escala
}

// ---------- PREENCHER SOZINHO ----------
function painelPlano() {
  if (!ui.plano) return "";
  const p = ui.plano;
  const ok = p.filter((x) => x.ok);
  const he = ok.filter((x) => x.tipo === "HE"), rem = ok.filter((x) => x.tipo === "REMANEJ");
  const semNinguem = p.filter((x) => !x.tipo).length;
  const porDia = {};
  p.forEach((x, i) => (porDia[x.dia] ||= []).push([x, i]));
  return `<section class="plano" aria-live="polite"><h3>Proposta do sistema</h3>
    <p>Para cobrir ${p.length} ${p.length === 1 ? "vaga" : "vagas"}: <b>${rem.length}</b> remanejamento${rem.length === 1 ? "" : "s"} sem custo e <b>${he.length}</b> hora${he.length === 1 ? "" : "s"} extra${he.length === 1 ? "" : "s"} (${fmtHoras(he.reduce((t, x) => t + x.fim - x.ini, 0))}).${semNinguem ? ` ${semNinguem} sem ninguém disponível.` : ""}
    Desmarque o que não quiser e confirme.</p>
    <div class="plano-lista">${Object.entries(porDia).map(([d, itens]) => `<h4>${SEMANA[diaSemana(d)].toLowerCase()} ${ddmm(d)}</h4><ul>${itens.map(([x, i]) => `<li class="${x.tipo ? "" : "sem"}">
      ${x.tipo ? `<input type="checkbox" class="plano-ck" id="pl-${i}" data-i="${i}" ${x.ok ? "checked" : ""}>` : `<span class="x">!</span>`}
      <label for="pl-${i}"><b>${esc(postoPorId(x.posto).nome)}</b> <span class="hr">${fmtHm(x.ini)}–${fmtHm(x.fim)}</span> →
      ${x.tipo === "REMANEJ" ? `<span class="tag troca">REMANEJAR</span> <b>${esc(nomeGm(x.gm))}</b> <span class="meta">da ${esc(x.de)}, sem custo</span>`
        : x.tipo === "HE" ? `<span class="tag he">HE</span> <b>${esc(nomeGm(x.gm))}</b> <span class="meta">${fmtHoras(x.fim - x.ini)} · tinha ${fmtHoras(x.horasNoMes)} no mês${x.conhecePosto ? " · conhece o posto" : ""}</span>`
        : `<span class="meta">ninguém disponível — resolver à mão</span>`}</label></li>`).join("")}</ul>`).join("")}</div>
    <div class="plano-acoes"><button class="btn pri grande" data-act="plano-aplicar">Confirmar ${ok.length} ${ok.length === 1 ? "lançamento" : "lançamentos"}</button><button class="btn" data-act="plano-cancelar">Cancelar</button></div></section>`;
}

// ---------- PONTOS DE ATENÇÃO E ASSISTENTE ----------
// Gravidade de uma vaga: 3 = posto vazio, 2 = viatura com 1 GM só, 1 = posto incompleto (já tem gente, falta mais)
const gravidade = (p, tem) => (!tem ? 3 : p?.tipo === "vtr" && tem === 1 ? 2 : 1);
const GRAV_TXT = { 3: "Posto vazio", 2: "Viatura com 1 GM só", 1: "Posto incompleto" };
const turnosEntre = (a, b) => TURNOS.filter((t) => sobrepoe(a, b, t.ini, t.fim) > 0).map((t) => t.id);
// quantas pessoas ainda não responderam a uma oferta para esta vaga
const oferecidas = (x) => ofertasAbertas(x.dia).filter((o) => o.posto === x.posto.id && sobrepoe(...intervalo(o.ini, o.fim), x.ini, x.fim) > 0).reduce((n, o) => n + Math.min(o.vagas || 1, aguardando(o).length), 0);
const semOferta = (dia) => pendenciasDoDia(dia).filter((x) => x.faltam > oferecidas(x));
function semInspetor(cd) {
  return ["dia", "noite"].filter((per) => { const es = cd.equipes.map(equipe).filter((e) => e.periodo === per); return es.length && es.every((e) => !(cd.inspetores.has(e.id) ? cd.inspetores.get(e.id) : e.inspetor)); });
}
// O que precisa de atenção no dia, do mais grave para o menos grave. "alvos" = células para onde o clique leva.
function pontosAtencao(dia) {
  const cd = calcularDia(data, dia), vagas = semOferta(dia), it = [], alvo = (x) => ({ posto: x.posto.id, turno: x.turnos[0] });
  const pos = (k, cls, l, um, varios) => { if (l.length) it.push({ k, cls, n: l.length, t: l.length === 1 ? um : varios, alvos: l }); };
  pos("vazio", "g3", vagas.filter((x) => x.grav === 3).map(alvo), "posto vazio", "postos vazios");
  pos("vtr1", "g2", vagas.filter((x) => x.grav === 2).map(alvo), "viatura com 1 GM", "viaturas com 1 GM");
  pos("incompleto", "g1", vagas.filter((x) => x.grav === 1).map(alvo), "posto incompleto", "postos incompletos");
  pos("mot", "g2", semMotorista(cd).map((x) => ({ posto: x.p.id, turno: x.turnos[0] })), "viatura sem motorista", "viaturas sem motorista");
  const ofs = ofertasAbertas(dia).flatMap((o) => aguardando(o).map(() => ({ posto: o.posto, turno: turnosEntre(...intervalo(o.ini, o.fim))[0] })));
  pos("of", "of", ofs, "HE sem resposta", "HEs sem resposta");
  const si = semInspetor(cd); if (si.length) it.push({ k: "insp", cls: "g3", n: 0, t: `Sem inspetor ${si.map((p) => (p === "dia" ? "de dia" : "à noite")).join(" e ")}`, alvos: [] });
  const conf = [...new Map(cd.designacoes.filter((d) => d.conflito && d.posto).map((d) => [d.gm, d])).values()].map((d) => ({ posto: d.posto, turno: partesVisuais(d)[0].t.id }));
  pos("dois", "g3", conf, "GM em dois lugares", "GMs em dois lugares");
  const fa = data.postos.filter((p) => p.ativo !== false && !cd.fa.some((o) => o.posto === p.id) && cd.designacoes.some((d) => d.posto === p.id)).filter((p) => { const v = viaturaNaFrota(numeroDe(nomeNoDia(p, cd))); return v && v.situacao !== "QAP"; });
  pos("fa", "g1", fa.map((p) => ({ posto: p.id, turno: partesVisuais(cd.designacoes.find((d) => d.posto === p.id))[0].t.id })), "viatura em FA com gente", "viaturas em FA com gente");
  pos("dupla", "g0", data.postos.filter((p) => p.tipo === "vtr" && !cd.fa.some((o) => o.posto === p.id)).flatMap((p) => { const t = TURNOS.find((x) => duplaDesigual(cd, p, x)); return t ? [{ posto: p.id, turno: t.id }] : []; }), "dupla com horários diferentes", "duplas com horários diferentes");
  const sobra = cd.alertas.filter((a) => /^Troca:|afastado/.test(a.texto)); if (sobra.length) it.push({ k: "lanc", cls: "g1", n: sobra.length, t: plural(sobra.length, "lançamento para conferir", "lançamentos para conferir"), alvos: [], det: sobra.map((a) => a.texto) });
  pos("hab", "g2", [...new Map(semHabNoDia(cd).map((d) => [d.gm + d.posto, d])).values()].map((d) => ({ posto: d.posto, turno: partesVisuais(d)[0].t.id })), "pessoa sem a habilitação do posto", "pessoas sem a habilitação do posto");
  const oh = data.secoes.filter((s) => s.operacao?.precisa?.length && opNoDia(s, dia)).flatMap((s) => habsDaOperacao(data, s.id, dia).filter((x) => x.tem < x.n).map((x) => ({ s, x })));
  if (oh.length) it.push({ k: "ophab", cls: "g2", n: 0, t: oh.map(({ s, x }) => `${s.nome}: ${x.n - x.tem === 1 ? "falta" : "faltam"} ${x.n - x.tem} com ${x.hab}`).join("; "), alvos: oh.map(({ s }) => ({ posto: data.postos.find((p) => p.secao === s.id && postoAtivoEm(p, dia))?.id || "", turno: "" })) });
  if (mudouDepoisDeFinalizar(dia).linhas.length) it.push({ k: "dep", cls: "g2", n: 0, t: "Mudou depois de finalizar", alvos: [] });
  return it;
}
// Uma linha só: quantas pendências há, o próximo passo do dia (muda conforme a situação) e o resto no "⋯"
function passoDoDia() {
  const dia = ui.dia, fin = diaFinalizado(data, dia), vagas = semOferta(dia).length;
  if (trancado()) return ["imprimir-folha", "🖨 Imprimir", ""];
  if (fin) return mudouDepoisDeFinalizar(dia).linhas.length ? ["fin-abrir", "Finalizar de novo", "pri"] : ["tr-trancar", "Parar de editar", "pri"];
  if (vagas) { const n = situacaoDia(panoramaDia(dia)).chamar; return ["ps-abrir", `▶ Montar${n ? `<span class="pd-n">&nbsp;· ${faltamTxt(n).toLowerCase()}</span>` : ""}`, "pri", "Uma vaga por vez, já com a pessoa sugerida"]; }
  return ["fin-abrir", `<span class="so-pc">Conferir e </span><span class="fin-t">finalizar</span>`, "pri", "Ver o que falta e lançar as horas extras no controle"];
}
const nPendencias = (it) => it.reduce((t, x) => t + (x.n || 1), 0);
function faixaPontos() {
  if (somenteLeitura()) return "";
  const tr = trancado(), it = pontosAtencao(ui.dia), n = nPendencias(it), fin = diaFinalizado(data, ui.dia), [act, txt, cls, dica] = passoDoDia();
  return `<div class="pts" role="region" aria-label="Situação do dia">${fin ? `<span class="pt-tr ${tr ? "" : "edit"}">${tr ? "🔒 Finalizada" : "✏️ Editando"}</span>` : ""}${tr ? "" : n ? `<button class="pt-a ${it.some((x) => x.cls === "g3") ? "g3" : "g2"}" data-act="qd-pend" aria-haspopup="menu" title="${esc(it.map((x) => `${x.n || ""} ${x.t}`.trim()).join(" · "))}"><b>${n}</b> ${plural(n, "pendência", "pendências")} ▾</button>` : fin ? "" : `<span class="pt-ok">✓ Nada pendente</span>`}
    <button class="btn passo-dia ${cls}" data-act="${act}" data-dia="${ui.dia}" ${dica ? `title="${dica}"` : ""}>${txt}</button><button class="btn bt-busca" data-act="qd-busca" aria-label="Lançar ou buscar GM" title="Lançar ou buscar GM">🔍</button><button class="btn bt-mais" data-act="qd-mais" aria-haspopup="menu" aria-label="Mais opções do dia" title="Finalizar, imprimir, o que mudou…">⋯</button></div>`;
}
const itensPendencias = () => pontosAtencao(ui.dia).map((x) => ({ t: `${x.n ? `${x.n} ` : ""}${x.t}`, act: "at-ir", d: { k: x.k } }));
// Operações marcadas de hoje em diante, para achar sem procurar dia a dia
function itemOps() {
  const l = data.secoes.filter((s) => s.operacao && !deInscricao(s) && s.operacao.ate >= hojeBase()).sort((a, b) => a.operacao.de.localeCompare(b.operacao.de)).slice(0, 12); if (!l.length) return { t: "Nova operação…", act: "op-nova" };
  return { t: "Operações", sub: [{ t: "Nova operação…", act: "op-nova" }, { sep: true }, ...l.map((s) => { const o = s.operacao, dia = o.de < hojeBase() ? hojeBase() : o.de; return { t: `${s.nome} · ${o.de === o.ate ? ddmm(o.de) : `${ddmm(o.de)} a ${ddmm(o.ate)}`}`, act: "op-ir", d: { dia, secao: s.id } }; })] };
}
function itensMaisDia() { // o que não é o próximo passo, mas pode ser preciso
  const [ja] = passoDoDia(), fin = diaFinalizado(data, ui.dia), tr = trancado(), muds = mudancasDoDia(ui.dia).total;
  return [{ t: `O que mudou neste dia…${muds ? ` (${muds})` : ""}`, act: "mu-abrir" },
    ...(ja !== "ps-abrir" && !tr && semOferta(ui.dia).length ? [{ t: "Montar passo a passo…", act: "ps-abrir", d: { dia: ui.dia } }] : []),
    ...(ja !== "fin-abrir" && !fin ? [{ t: "Conferir e finalizar…", act: "fin-abrir" }] : []),
    ...(tr ? [{ t: "Editar mesmo assim…", act: "tr-editar" }] : []),
    ...(tr ? [] : [itemOps()]),
    ...(ja !== "imprimir-folha" ? [{ t: "Imprimir a folha", act: "imprimir-folha", atalho: "Ctrl+P" }] : [])];
}
// Leva até a célula do problema e a faz piscar; cada clique vai para a próxima
function irParaPonto(k) {
  if (k === "dep") { ui.drawer = { tipo: "mudou", dia: ui.dia }; render(); return; }
  if (k === "fin") { abrirFinalizar(ui.dia); return; }
  if (k === "lanc") { const x = pontosAtencao(ui.dia).find((y) => y.k === k); if (x) toast(x.det.join(" ")); return; }
  if (k === "insp") { ui.drawer = null; ui.view = "padroes"; (ui.padrao ||= { aba: "impar", mes: mesDe(ui.dia), desde: ui.dia }).aba = "inspetores"; location.hash = "padroes"; render(); return; }
  const mudou = ui.view !== "quadro" || ui.drawer || ui.soFuros; ui.drawer = null; ui.soFuros = false;
  if (ui.view !== "quadro") { ui.view = "quadro"; history.pushState(null, "", "#quadro"); }
  if (mudou) render();
  const l = pontosAtencao(ui.dia).find((x) => x.k === k)?.alvos || []; if (!l.length) return;
  const g = `${ui.dia}|${k}`; ui.ptI = ui.ptI?.g === g ? { g, i: (ui.ptI.i + 1) % l.length } : { g, i: 0 };
  const { posto, turno } = l[ui.ptI.i], cels = [...document.querySelectorAll(`table.quadro td[data-posto="${CSS.escape(posto)}"], .int-cel[data-posto="${CSS.escape(posto)}"]`)];
  const el = cels.find((c) => c.dataset.turno === turno || (c.dataset.turnos || "").split(",").includes(turno)) || cels[0]; if (!el) return;
  el.scrollIntoView({ block: "center", behavior: semAnim() ? "auto" : "smooth" });
  piscarCel(el);
}
function mostrarPosto(id) { // vai ao quadro e faz a linha piscar
  if (ui.view !== "quadro" || ui.soFuros) { ui.soFuros = false; ui.view = "quadro"; location.hash = "quadro"; render(); }
  const b = document.querySelector(`table.quadro .posto-btn[data-posto="${CSS.escape(id)}"], .int-cel[data-posto="${CSS.escape(id)}"]`); if (!b) { toast(`${postoPorId(id)?.nome || "Este posto"} não aparece na escala deste dia.`); return; }
  b.scrollIntoView({ block: "center", behavior: semAnim() ? "auto" : "smooth" }); piscarCel(b.closest("th") || b);
}
function piscarCel(el) { document.querySelectorAll(".pisca-cel").forEach((x) => x.classList.remove("pisca-cel")); void el.offsetWidth; el.classList.add("pisca-cel"); setTimeout(() => el.classList.remove("pisca-cel"), 3000); }
// Quem pode cobrir uma vaga, do mais indicado para o menos indicado
function candidatosVaga(x) {
  const { remanejar, he } = sugerir(data, x.dia, x.posto.id, x.ini, x.fim), pl = juntarPlano(planoSemOfertados([x.dia])).filter((y) => y.gm && y.posto === x.posto.id && sobrepoe(y.ini, y.fim, x.ini, x.fim) > 0);
  const l = he.filter((s) => !s.bloqueado && !s.semExigida && !esperando(s.gm.id, x.dia, x.ini, x.fim)).map((s) => { const [ini, fim] = horarioProposto(data, x.dia, s.gm.id, x.posto.id, x.ini, x.fim); return { via: "he", gm: s.gm.id, ini, fim, motivo: motivoSug(s) || "Livre nesse horário", grupo: s.mesmoPosto && !s.noPostoHoje ? "posto" : s.disponivel ? "qap" : s.estende || s.eja || s.noPostoHoje ? "estende" : "folga", qap: s.disponivel, contra: (s.mesmoPosto && !s.noPostoHoje ? s.mesmoPeriodo : s.noPostoHoje) ? 0 : 1, horas: s.heMes + s.transporte }; });
  const r = remanejar.filter((s) => !s.daEscala && !s.semExigida).map((s) => ({ via: "rem", gm: s.gm.id, ini: s.ini, fim: s.fim, motivo: `Está sobrando em ${s.origem} · sem hora extra`, grupo: "rem", horas: s.heMes + s.transporte }));
  const ord = (c) => { const i = pl.findIndex((y) => y.gm === c.gm); return i < 0 ? 99 : i; };
  return [...l, ...r].map((c, i) => [c, i]).sort((a, b) => ord(a[0]) - ord(b[0]) || a[1] - b[1]).map(([c]) => c);
}
// Última vez que o GM foi chamado para HE (convite ou HE lançada, sem contar a fixa), em relação ao dia da vaga
function chamadas(ate) {
  const r = new Map(), poe = (g, d, est) => { const x = r.get(g) || { ult: "", nao: 0 }; if (d > x.ult) x.ult = d; if (est === "recusou") x.nao++; r.set(g, x); };
  for (const o of data.ocorrencias) if (o.de <= ate) { if (o.tipo === "OFERTA") for (const g of o.gms) g.estado !== "cancelada" && poe(g.gm, o.de, g.estado); else if (o.tipo === "HE") poe(o.gm, o.de); }
  return r;
}
const GRUPOS_CAND = { posto: "Deste posto, no dia ou turno contrário", qap: "Deram QAP para hora extra neste dia", estende: "Trabalham hoje e podem estender", folga: "Outros, de folga neste horário", rem: "Sobrando na escala, sem hora extra" };
function listaCandidatos(d, x, cs) {
  const rd = rodizioHE(), hj = hojeBase(), ch = chamadas(d.dia), q = norm(d.q || ""), teto = data.config.tetoHE * 60, ord = d.ord || "ind", max = 40;
  const ult = (c) => ch.get(c.gm)?.ult || "", quando = (c) => { const u = ult(c); if (!u) return "sem registro"; const n = diasEntre(u, d.dia) - 1; return n <= 0 ? "neste dia" : n === 1 ? "há 1 dia" : `há ${n} dias`; };
  const fm = feriasNoMes(data, mesDe(d.dia)), fer = (c) => preferePorFerias(fm.get(c.gm), c.horas, teto) ? 0 : 1;
  const dF = (c) => /folga lançada/i.test(c.motivo) ? 1 : 0, cmpH = (a, b) => dF(a) - dF(b) || a.horas - b.horas || ult(a).localeCompare(ult(b)) || nomeGm(a.gm).localeCompare(nomeGm(b.gm)), cmpT = (a, b) => dF(a) - dF(b) || ult(a).localeCompare(ult(b)) || a.horas - b.horas;
  const vis = cs.map((c, i) => ({ ...c, i })).filter((c) => !q || norm(nomeGm(c.gm)).includes(q)), corte = d.todos || q ? 1e3 : max;
  const linha = (c) => `<tr class="${c.horas >= teto ? "teto" : ""}"><td><button class="lc-n" data-act="ps-escolher" data-i="${c.i}"><b>${esc(nomeGm(c.gm))}</b>${c.qap ? ` <span class="lc-qap">QAP</span>` : ""}${c.via === "he" ? ` ${seloFerias(c.gm, d.dia)}` : ""}<small>${esc(c.motivo)}${c.via === "he" && (c.ini > x.ini || c.fim < x.fim) && !/\d\d:\d\d/.test(c.motivo) ? ` · das ${fmtHm(c.ini)} às ${fmtHm(c.fim)}` : ""}</small></button></td>
    <td class="lc-h">${c.via === "he" ? medidorHE(c.horas) : "—"}</td><td class="lc-u">${quando(c)}${ch.get(c.gm)?.nao ? `<small>recusou ${ch.get(c.gm).nao}x</small>` : ""}</td><td class="lc-u lc-f">${rd.get(c.gm)?.feita ? quandoFez(rd.get(c.gm), hj) : "sem registro"}</td></tr>`;
  let corpo, n = 0;
  if (ord === "ind") corpo = (x.posto.reforco ? ["estende", "posto", "qap", "folga", "rem"] : ["posto", "qap", "estende", "folga", "rem"]).map((g) => { const l = vis.filter((c) => c.grupo === g).sort((a, b) => dF(a) - dF(b) || (["posto", "estende"].includes(g) ? a.contra - b.contra : 0) || (a.horas >= teto) - (b.horas >= teto) || fer(a) - fer(b) || cmpH(a, b)), v = l.slice(0, Math.max(0, corte - n)); n += v.length; return v.length ? `<tr class="lc-g g-${g}"><th colspan="4">${GRUPOS_CAND[g]} <span class="n">${l.length}</span></th></tr>${v.map(linha).join("")}` : ""; }).join("");
  else { const v = [...vis].sort(ord === "horas" ? cmpH : cmpT).slice(0, corte); n = v.length; corpo = v.map(linha).join(""); }
  return `<div class="lc-bar">${seletor("ps-ord", [["ind", "Mais indicados"], ["horas", "Menos horas"], ["tempo", "Há mais tempo sem chamar"]], ord, "Ordem da lista")}<input type="search" id="lc-q" placeholder="Buscar GM" aria-label="Buscar GM" value="${esc(d.q || "")}"></div>
    <div class="lc-rola" data-rola="cand"><table class="lc"><thead><tr><th>GM</th><th>Horas extras no mês</th><th>Último chamado</th><th class="lc-f">Última vez que fez</th></tr></thead><tbody>${corpo || `<tr><td colspan="4" class="meta">Ninguém com esse nome livre neste horário.</td></tr>`}</tbody></table>${n < vis.length ? `<button class="link" data-act="ps-todos">Mostrar todos (${vis.length})</button>` : ""}</div>
    <button class="btn" data-act="ps-lista">Voltar à sugestão</button>`;
}
// ----- Montar o dia: uma vaga por vez -----
const chaveVaga = (x) => `${x.dia}|${x.posto.id}|${x.per}`;
function abrirPasso(dia) {
  ui.dia = dia; ui.mes = mesDe(dia); ui.plano = null; fecharPop();
  ui.drawer = { tipo: "passo", dia, pulou: [], alt: 0, chave: "", total: semOferta(dia).length, antes: new Set(data.ocorrencias.map((o) => o.id)) };
  render();
}
function drawerPasso(d) {
  const todas = semOferta(d.dia), fila = todas.filter((x) => !d.pulou.includes(chaveVaga(x)) && (!d.so || chaveVaga(x) === d.so)), x = fila[0];
  d.total = Math.max(d.total, todas.length);
  const cab = (t) => d.so ? `<div class="dw-head"><div><p class="eyebrow">${d.cobrir ? `Cobrir a vaga · ${ddmm(d.dia)}` : `${esc(nomeGm(d.recusou))} recusou`}</p><h2>${d.cobrir ? "Quem vai no lugar?" : "Quem chamar agora?"}</h2></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>` : `<div class="dw-head"><div><p class="eyebrow">Montar o dia</p><h2>${SEMANA[diaSemana(d.dia)].toLowerCase()} ${ddmm(d.dia)}</h2></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
    <div class="ps-prog"><i style="width:${d.total ? Math.round(((d.total - fila.length) / d.total) * 100) : 100}%"></i></div><p class="ps-cont">${t}</p>`;
  if (!x) return cab(todas.length ? "Você passou por todas as vagas" : "Tudo encaminhado") + fimDoPasso(d, todas);
  const k = chaveVaga(x); if (d.chave !== k) { d.chave = k; d.alt = 0; d.lista = false; d.q = ""; d.todos = false; }
  const cs = candidatosVaga(x), c = cs.length ? cs[d.alt % cs.length] : null, vtr1 = x.grav === 2, falta = x.faltam - oferecidas(x);
  const la = [...new Set(calcularDia(data, d.dia).designacoes.filter((y) => y.posto === x.posto.id && y.gm && x.turnos.some((t) => naColuna(y, TURNOS.find((z) => z.id === t)))).map((y) => y.gm))];
  const dd = c ? `data-dia="${d.dia}" data-posto="${x.posto.id}" data-gm="${c.gm}" data-ini="${fmtHm(c.ini)}" data-fim="${fmtHm(c.fim)}"` : "", fn = c?.via === "he" && emVtr(x.posto.id) ? funcaoQueFalta(x.posto.id, d.dia, fmtHm(c.ini), fmtHm(c.fim)) : "";
  if (d.lista && c) return `${cab(`Para ${falta === 1 ? "a vaga" : "as vagas"} em <b>${esc(nomeNoDia(x.posto, calcularDia(data, d.dia)))}</b>, ${x.per === "dia" ? "de dia" : "à noite"}, das ${fmtHm(x.ini)} às ${fmtHm(x.fim)}`)}<div class="dw-body ps lc-corpo">${listaCandidatos(d, x, cs)}</div>`;
  return `${cab((() => { const n = fila.reduce((t, y) => t + Math.max(1, y.faltam - oferecidas(y)), 0); return n === 1 ? "Última vaga" : `Faltam ${n} vagas para resolver`; })())}
  <div class="dw-body ps"><section class="ps-vaga g${x.grav}"><span class="ps-grav">${GRAV_TXT[x.grav]}</span><h3>${falta === 1 ? "Falta 1" : `Faltam ${falta}`} em ${esc(nomeNoDia(x.posto, calcularDia(data, d.dia)))}</h3>
      <p>${x.per === "dia" ? "De dia" : "À noite"}, das ${fmtHm(x.ini)} às ${fmtHm(x.fim)}${x.posto.sub ? ` · ${esc(x.posto.sub)}` : ""}</p>${la.length ? `<p class="ps-la">Já está lá: <b>${la.map((g) => esc(nomeGm(g))).join(", ")}</b></p>` : ""}</section>
    ${c ? `<section class="ps-sug"><p class="ps-rot">${d.alt % cs.length ? "Escolhido por você" : "Sugestão"}</p><p class="ps-nome">${esc(nomeGm(c.gm))}</p><p class="ps-mot">${esc(c.motivo)}</p>${c.via === "he" ? seloFerias(c.gm, d.dia) + medidorHE(minHE(c.gm, d.dia)) + linhaRodizio(c.gm) : ""}
      ${c.ini !== x.ini || c.fim !== x.fim ? `<p class="ps-hor">Faria das <b>${fmtHm(c.ini)} às ${fmtHm(c.fim)}</b>${c.ini > x.ini || c.fim < x.fim ? ". O resto do horário continua para cobrir" : ""}</p>` : ""}${d.so && c.via === "he" ? `<pre class="ps-msg">${esc(mensagemOferta({ posto: x.posto.id, de: d.dia, ini: fmtHm(c.ini), fim: fmtHm(c.fim), nat: "he" }, [c.gm]))}</pre>` : ""}</section>
    <div class="ps-bts">${c.via === "he" ? `<button class="btn pri grande" data-act="pend-copiar-of" ${dd} data-foco="1">📲 Chamar<small>copia a mensagem do WhatsApp</small></button><button class="btn grande" data-act="pend-he" ${dd} ${fn ? `data-fn="${fn}"` : ""}>✓ Já aceitou<small>põe na escala agora</small></button>`
      : `<button class="btn pri grande" data-act="pend-rem" ${dd} data-foco="1">Remanejar<small>sem hora extra</small></button>`}
      <button class="btn grande" data-act="ps-lista" ${cs.length < 2 ? "disabled" : ""}>Escolher outro<small>${cs.length < 2 ? "não há outra pessoa" : `compare ${cs.length - 1} ${plural(cs.length - 1, "opção", "opções")}`}</small></button>`
      : `<section class="ps-sug"><p class="ps-nome">Ninguém livre</p><p class="ps-mot">Não há quem possa cobrir este horário.</p></section><div class="ps-bts">`}
      <button class="btn grande" data-act="pend-semgm" data-dia="${d.dia}" data-posto="${x.posto.id}" data-turnos="${x.turnos.join(",")}">${vtr1 ? "Deixar com 1" : "Deixar sem"}<small>só neste dia</small></button></div>
    ${d.so ? `<button class="link ps-pular" data-act="fechar">Agora não</button>` : `<button class="link ps-pular" data-act="ps-pular" data-k="${esc(k)}">Pular e ver depois</button>`}</div>`;
}
function fimDoPasso(d, resto) {
  const novas = data.ocorrencias.filter((o) => !d.antes.has(o.id)), por = (t) => novas.filter((o) => t.includes(o.tipo)), ag = ofertasAbertas(d.dia).flatMap((o) => aguardando(o).map((g) => ({ o, g })));
  const amanha = somaDias(d.dia, 1), nAm = mesDe(amanha) ? semOferta(amanha).length : 0;
  const bloco = (cls, t, l, bt = "") => `<li class="${cls}"><div><b>${t}</b>${l.length ? `<ul>${l.map((y) => `<li>${y}</li>`).join("")}</ul>` : ""}</div>${bt}</li>`, on = (o) => `${esc(nomeGm(o.gm))} · ${esc(postoPorId(o.posto)?.nome || "")}${o.ini ? ` · ${o.ini} às ${o.fim}` : ""}`;
  const he = por(["HE", "BH_MAIS"]), rm = por(["REMANEJ"]), sem = por(["VAGAS"]);
  return `<div class="dw-body ps"><ul class="ps-fim">
    ${he.length ? bloco("ok", `✓ ${he.length} ${plural(he.length, "hora extra lançada", "horas extras lançadas")}`, he.map(on)) : ""}
    ${rm.length ? bloco("ok", `✓ ${rm.length} ${plural(rm.length, "remanejado", "remanejados")}`, rm.map(on)) : ""}
    ${sem.length ? bloco("ok", `✓ ${sem.length} ${plural(sem.length, "vaga dispensada", "vagas dispensadas")}`, sem.map((o) => esc(postoPorId(o.posto)?.nome || ""))) : ""}
    ${ag.length ? bloco("of", `⏳ ${ag.length} ${plural(ag.length, "pessoa ainda precisa responder", "pessoas ainda precisam responder")}`, ag.map(({ o, g }) => `${esc(nomeGm(g.gm))} · ${esc(postoPorId(o.posto).nome)} · ${o.ini} às ${o.fim}`), `<button class="btn" data-act="msgs-abrir">Ver mensagens</button>`) : ""}
    ${resto.length ? bloco("g3", `⚠ ${resto.length} ${plural(resto.length, "vaga ficou para depois", "vagas ficaram para depois")}`, resto.map((y) => `${esc(y.posto.nome)} · ${y.per === "dia" ? "de dia" : "à noite"}`), `<button class="btn" data-act="ps-rever">Rever</button>`) : ""}
    ${!he.length && !rm.length && !sem.length && !ag.length && !resto.length ? bloco("ok", "✓ Todos os postos têm gente neste dia", []) : ""}</ul>
    <div class="ps-bts">${diaFinalizado(data, d.dia) ? "" : `<button class="btn pri grande" data-act="fin-abrir" data-foco="1">Conferir e finalizar</button>`}${nAm ? `<button class="btn grande" data-act="ps-abrir" data-dia="${amanha}">Montar o dia seguinte<small>${ddmm(amanha)} · ${faltamTxt(nAm).toLowerCase()}</small></button>` : ""}<button class="btn grande" data-act="fechar">Fechar</button></div></div>`;
}
// ----- Vários dias de uma vez -----
function diasDoLote(q) {
  const hj = hojeBase();
  if (q === "criticos") return diasDoMes(mesDe(ui.dia)).filter((d) => d >= hj && nivelDia(panoramaDia(d)) === 2);
  if (q === "escolha") return [...(ui.pnVarios || [])].filter((d) => d >= hj).sort();
  const de = ui.dia > hj ? ui.dia : hj; return Array.from({ length: 7 }, (_, i) => somaDias(de, i));
}
function abrirLote(q) {
  const dias = diasDoLote(q); if (!dias.length) { toast("Nenhum dia crítico daqui para a frente."); return; }
  const itens = juntarPlano(planoSemOfertados(dias)).map((x) => { const p = pendenciasDoDia(x.dia).find((y) => y.posto.id === x.posto && sobrepoe(y.ini, y.fim, x.ini, x.fim) > 0); return { ...x, grav: p?.grav || 1, faltam: p?.faltam || 1, ok: !!x.tipo }; })
    .filter((x) => { const p = pendenciasDoDia(x.dia).find((y) => y.posto.id === x.posto && sobrepoe(y.ini, y.fim, x.ini, x.fim) > 0); return !p || p.faltam > oferecidas(p); })
    .sort((a, b) => a.dia.localeCompare(b.dia) || b.grav - a.grav);
  ui.plano = null; ui.drawer = { tipo: "lote", q, dias, itens };
  // ninguém emenda a hora extra de um dia na do outro: precisa de 8h de intervalo dentro da proposta
  for (const x of itens) if (x.tipo === "HE" && !cabeNoLote(ui.drawer, x, x.gm, x.ini, x.fim)) { const s = opcoesLote(ui.drawer, x)[0]; if (s) Object.assign(x, { gm: s.gm, ini: s.ini, fim: s.fim }); else { x.tipo = null; x.gm = null; x.ok = false; } }
  render();
}
const minAbs = (dia, m) => diasEntre("2026-01-01", dia) * 1440 + m;
const cabeNoLote = (d, x, gm, ini, fim) => !d.itens.some((y) => y !== x && y.gm === gm && y.tipo && minAbs(y.dia, y.ini) < minAbs(x.dia, fim) + 480 && minAbs(x.dia, ini) < minAbs(y.dia, y.fim) + 480);
function opcoesLote(d, x) {
  return sugerir(data, x.dia, x.posto, x.ini, x.fim).he.filter((s) => !s.bloqueado && !s.semExigida && s.gm.id !== x.gm && !esperando(s.gm.id, x.dia, x.ini, x.fim)).map((s) => { const [ini, fim] = horarioProposto(data, x.dia, s.gm.id, x.posto, x.ini, x.fim); return { gm: s.gm.id, ini, fim, motivo: motivoSug(s) || "Livre nesse horário" }; }).filter((s) => cabeNoLote(d, x, s.gm, s.ini, s.fim)).slice(0, 12);
}
function drawerLote(d) {
  const ok = d.itens.filter((x) => x.ok && x.tipo), he = ok.filter((x) => x.tipo === "HE"), rem = ok.length - he.length, sem = d.itens.filter((x) => !x.tipo).length, extra = new Map();
  for (const x of he) { const k = x.gm + mesDe(x.dia); extra.set(k, (extra.get(k) || 0) + x.fim - x.ini); }
  return `<div class="dw-head"><div><p class="eyebrow">Resolver vários dias de uma vez</p><h2>${d.q === "criticos" ? `${d.dias.length} ${plural(d.dias.length, "dia crítico", "dias críticos")}` : d.q === "escolha" ? `${d.dias.length} dias escolhidos` : `De ${ddmm(d.dias[0])} a ${ddmm(d.dias.at(-1))}`}</h2>
    <p class="meta">Uma pessoa sugerida para cada vaga. Toque no nome para trocar e desmarque o que não quiser.</p></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body lt" data-rola="lote">${d.itens.length ? d.dias.map((dia) => { const l = d.itens.map((x, i) => [x, i]).filter(([x]) => x.dia === dia); if (!l.length) return ""; const tudo = l.every(([x]) => x.ok || !x.tipo);
    return `<section class="lt-dia"><header><h3>${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)} <span>${l.length} ${plural(l.length, "vaga", "vagas")}</span></h3><button class="link" data-act="lt-dia" data-dia="${dia}" data-ok="${tudo ? "" : "1"}">${tudo ? "desmarcar o dia" : "marcar o dia"}</button></header><ul>${l.map(([x, i]) => `<li class="g${x.grav} ${x.ok ? "" : "fora"}">
      <input type="checkbox" data-lt="${i}" ${x.ok ? "checked" : ""} ${x.tipo ? "" : "disabled"} aria-label="Incluir ${esc(postoPorId(x.posto).nome)}"><span class="lt-p"><b>${esc(postoPorId(x.posto).nome)}</b><small>${fmtHm(x.ini)} às ${fmtHm(x.fim)} · ${GRAV_TXT[x.grav].toLowerCase().replace("gm", "GM")}</small></span>
      ${x.tipo ? `<button class="btn lt-gm" data-act="lt-trocar" data-i="${i}" title="Trocar a pessoa">${esc(nomeGm(x.gm))} <span aria-hidden="true">▾</span></button>${x.tipo === "HE" ? `<div class="lt-med">${medidorHE(minHE(x.gm, x.dia) + (extra.get(x.gm + mesDe(x.dia)) || 0))}${seloFerias(x.gm, x.dia)}</div>` : `<span class="meta">remanejar, sem hora extra</span>`}` : `<span class="lt-sem">Ninguém livre</span>`}</li>`).join("")}</ul></section>`; }).join("") : `<p class="tudo-ok">✓ Nenhuma vaga aberta nesses dias.</p>`}</div>
  ${d.itens.length ? `<div class="lt-pe"><p><b>${ok.length}</b> ${plural(ok.length, "escolhida", "escolhidas")}${he.length ? ` · ${fmtHoras(he.reduce((t, x) => t + x.fim - x.ini, 0))} de hora extra` : ""}${rem ? ` · ${rem} sem hora extra` : ""}${sem ? ` · <span class="ruim">${sem} sem ninguém livre</span>` : ""}</p><div class="ps-bts"><button class="btn pri grande" data-act="lt-ofertar" ${ok.length ? "" : "disabled"}>📲 Chamar todos<small>prepara uma mensagem por GM</small></button><button class="btn grande" data-act="lt-lancar" ${ok.length ? "" : "disabled"}>✓ Todos já aceitaram<small>põe na escala agora</small></button></div></div>` : ""}`;
}
function aplicarLote(d, ofertas) {
  const l = d.itens.filter((x) => x.ok && x.tipo), he = l.filter((x) => x.tipo === "HE");
  if (!l.length) return;
  ui.drawer = ofertas && he.length ? { tipo: "msgs" } : null; ui.pnVarios = null;
  mudar(ofertas ? `${he.length} ${plural(he.length, "hora extra oferecida", "horas extras oferecidas")}${l.length - he.length ? ` e ${l.length - he.length} remanejados` : ""}` : `${l.length} ${plural(l.length, "vaga resolvida", "vagas resolvidas")} em ${d.dias.length} dias`, () => {
    for (const x of l) if (x.tipo === "REMANEJ") data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: x.gm, de: x.dia, ate: x.dia, posto: x.posto });
      else if (ofertas) registrarOferta(x.posto, x.dia, fmtHm(x.ini), fmtHm(x.fim), [x.gm], "he", x.faltam || 1);
      else data.ocorrencias.push({ id: novoId(), tipo: "HE", gm: x.gm, de: x.dia, ini: fmtHm(x.ini), fim: fmtHm(x.fim), posto: x.posto, req: "" });
  });
}
// ----- Mensagens de HE: uma por GM, com todas as vagas oferecidas -----
function ofertasPendentes() {
  const por = new Map();
  for (const o of data.ocorrencias) if (o.tipo === "OFERTA" && !o.fechada && o.de >= hojeBase()) for (const g of aguardando(o)) { if (!por.has(g.gm)) por.set(g.gm, []); por.get(g.gm).push(o); }
  for (const l of por.values()) l.sort((a, b) => a.de.localeCompare(b.de) || intervalo(a.ini, a.fim)[0] - intervalo(b.ini, b.fim)[0]);
  return [...por].sort((a, b) => nomeGm(a[0]).localeCompare(nomeGm(b[0])));
}
// texto único de convite do app inteiro; sem gm, serve para mandar a várias pessoas
function mensagemHE(gm, l) {
  const bh = l.every((o) => o.nat === "bh");
  return `Olá${gm ? `, ${nomeGm(gm)}` : ""}! ${bh ? "Tem banco de horas (BH+) disponível" : "Tem hora extra disponível"} para você:\n\n${l.map((o) => { const p = postoPorId(o.posto); return `• ${SEMANA[diaSemana(o.de)].toLowerCase()} ${ddmm(o.de)}, das ${o.ini} às ${o.fim}: ${p.nome}${p.sub ? ` (${p.sub})` : ""}${!bh && o.nat === "bh" ? " · banco de horas" : ""}`; }).join("\n")}\n\n${l.length > 1 ? "Quais você consegue fazer?" : "Você consegue fazer?"}`;
}
// quem recebeu a oferta mas depois entrou de férias, atestado, folga...
function foraNaOferta(gm, os) {
  const l = os.map((o) => [o, data.ocorrencias.find((x) => x.gm === gm && ["FOLGA", ...LONGOS].includes(x.tipo) && x.de <= o.de && o.de <= (x.ate || x.de))]).filter(([, x]) => x);
  return l.length ? `<p class="aviso-falta">⚠ ${l.map(([o, x]) => `Em ${ddmm(o.de)} está ${{ FERIAS: "de férias", FOLGA: "de folga", ATESTADO: "de atestado", LICENCA: "de licença", CURSO: "em curso", DISPENSA: "de dispensa" }[x.tipo]}`).join(". ")}. Confira antes de mandar.</p>` : "";
}
function drawerMsgs() {
  const l = ofertasPendentes(), cop = (ui.msgCop ||= new Map());
  return `<div class="dw-head"><div><p class="eyebrow">Horas extras oferecidas</p><h2>Mensagens para o WhatsApp</h2><p class="meta">Uma mensagem por GM. Mande e, quando a pessoa responder, marque aqui.</p></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body ms" data-rola="msgs">${l.length ? l.map(([gm, os]) => { const txt = mensagemHE(gm, os), ja = cop.get(gm) === txt; return `<section class="ms-gm"><header><h3>${esc(nomeGm(gm))}</h3><span class="ms-bts"><button class="btn ${ja ? "" : "zap"}" data-act="ms-zap" data-gm="${gm}">WhatsApp</button><button class="btn" data-act="ms-copiar" data-gm="${gm}">${ja ? "✓ Copiada" : "Copiar"}</button></span></header>${foraNaOferta(gm, os)}<pre>${esc(txt)}</pre>
    <ul>${os.map((o) => `<li><span><b>${ddmm(o.de)}</b> ${esc(postoPorId(o.posto).nome)} · ${o.ini} às ${o.fim}</span><button class="btn mini of-sim" data-act="of-resp" data-id="${o.id}" data-gm="${gm}" data-e="confirmou">✓ Aceitou</button><button class="btn mini" data-act="of-resp" data-id="${o.id}" data-gm="${gm}" data-e="recusou">Recusou</button></li>`).join("")}</ul></section>`; }).join("") : `<p class="tudo-ok">✓ Nenhuma hora extra esperando resposta.</p>`}</div>`;
}
// ----- Conferir antes de finalizar -----
function conferencia(dia) {
  const it = pontosAtencao(dia), n = (k) => it.find((x) => x.k === k), linhas = [];
  const li = (ok, bom, ruim, bt = "") => linhas.push(`<li class="${ok ? "ok" : "ruim"}"><span class="cf-i" aria-hidden="true">${ok ? "✓" : "⚠"}</span><span>${ok ? bom : ruim}</span>${ok ? "" : bt}</li>`), ir = (k, t = "Mostrar") => `<button class="btn mini" data-act="at-ir" data-k="${k}">${t}</button>`;
  const v = ["vazio", "vtr1", "incompleto"].map(n).filter(Boolean);
  li(!v.length, "Nenhuma vaga sem solução", v.map((x) => `<b>${x.n}</b> ${x.t}`).join(", "), `<button class="btn mini pri" data-act="ps-abrir" data-dia="${dia}">Resolver</button>`);
  li(!n("mot"), "Todas as viaturas com motorista", `<b>${n("mot")?.n}</b> ${n("mot")?.t}`, ir("mot"));
  li(!n("of"), "Nenhuma hora extra esperando resposta", `<b>${n("of")?.n}</b> ${n("of")?.t}`, `<button class="btn mini" data-act="msgs-abrir">Responder</button>`);
  li(!n("insp"), "Inspetor de serviço definido", n("insp")?.t, ir("insp", "Escolher"));
  if (n("hab")) li(false, "", `<b>${n("hab").n}</b> ${n("hab").t}`, ir("hab"));
  if (n("ophab")) li(false, "", esc(n("ophab").t), ir("ophab"));
  if (n("dois")) li(false, "", `<b>${n("dois").n}</b> ${n("dois").t} ao mesmo tempo`, ir("dois"));
  if (n("fa")) li(false, "", `<b>${n("fa").n}</b> ${n("fa").t}`, ir("fa"));
  if (n("dupla")) li(false, "", `<b>${n("dupla").n}</b> ${n("dupla").t}`, ir("dupla"));
  for (const t of n("lanc")?.det || []) li(false, "", esc(t));
  return { html: `<section class="cf"><h3>Antes de finalizar</h3><ul>${linhas.join("")}</ul></section>`, falta: it.filter((x) => x.k !== "fin" && x.k !== "dep").length };
}
// ---------- O QUE MUDOU: panorama do dia, com pendências, mensagens e o caminho para finalizar ----------
// Lista curta, em grupos, do que foi mexido na escala deste dia (fora do padrão)
function mudancasDoDia(dia) {
  const cd = calcularDia(data, dia), { ocs, extras, insp } = alteracoesDoDia(dia), G = [], n = (g) => `<b>${esc(nomeGm(g))}</b>`, posto = (id) => esc(postoPorId(id)?.nome || "");
  const por = (t, l, f) => { if (l.length) G.push({ t, l: l.map(f) }); }, tipo = (...k) => ocs.filter((o) => k.includes(o.tipo)), h = (o) => (o.ini ? ` · ${o.ini} às ${o.fim}` : "");
  por("Hora extra", tipo("HE"), (o) => `${n(o.gm)} · ${posto(o.posto)}${h(o)}`);
  por("Banco de horas", tipo("BH_MAIS"), (o) => `${n(o.gm)} · ${posto(o.posto)}${h(o)}`);
  por("Mudou de posto", tipo("REMANEJ"), (o) => `${n(o.gm)} foi para ${posto(o.posto)}${h(o)}`);
  por("Mudou de horário", tipo("HORARIO"), (o) => `${n(o.gm)}${h(o)}`);
  por("Troca de serviço", data.ocorrencias.filter((o) => o.tipo === "TROCA" && o.de === dia), (o) => `${n(o.substituto)} no lugar de ${n(o.gm)}`);
  por("Curso ou dispensa em parte do turno", partesTxt(cd), (x) => x);
  por("Função na viatura", tipo("FUNCAO"), (o) => `${n(o.gm)} · ${esc((o.funcao || "sem função").toLowerCase())}`);
  por("Viatura ou área", tipo("PREFIXO", "AREA"), (o) => descreveOc(o));
  por("Vagas do posto", tipo("VAGAS"), (o) => { const p = postoPorId(o.posto); return `${esc(p?.nome || "")} · quantidade mudada só neste dia`; });
  por("Posto ou viatura só deste dia", extras, (p) => `<b>${esc(p.nome)}</b>`);
  por("Inspetor", [...tipo("INSPETOR").map((o) => descreveOc(o)), ...insp.map((k) => `${k === "dia" ? "De dia" : "À noite"}: <b>${esc(data.inspetores[dia][k] || "sem inspetor")}</b>`)], (x) => x);
  por("Hora extra fixa suspensa", tipo("SEM_HE_REC"), (o) => n(o.gm));
  por("Parados neste dia", data.ocorrencias.filter((o) => (o.tipo === "FA" || o.tipo === "FECHADO") && o.posto && o.de <= dia && (o.ate || o.de) >= dia), (o) => `${posto(o.posto)} · ${o.tipo === "FA" ? "em FA" : "fechado"}`);
  const fora = new Map(); for (const a of cd.afastados) if (a.tipo !== "TROCA" && !a.trabalha) (fora.get(a.tipo) || fora.set(a.tipo, []).get(a.tipo)).push(a.gm);
  return { grupos: G, total: G.reduce((t, g) => t + g.l.length, 0), fora };
}
// Depois de finalizada: quem entrou, saiu ou mudou de horário em cada posto, comparando com a "foto" guardada
function mudouDepoisDeFinalizar(dia) {
  const f = (data.controle || []).find((c) => c.tipo === "FECHADO" && c.dia === dia && c.cel); if (!f) return { linhas: [], gms: [] };
  const agora = assinaturaDia(calcularDia(data, dia)), junta = (cel) => { const r = new Map(); for (const [k, v] of Object.entries(cel)) { const p = k.split("|")[0]; for (const x of String(v).split(",").filter(Boolean)) { const [g, hr] = x.split("@"); (r.get(p) || r.set(p, new Map()).get(p)).set(g, hr); } } return r; };
  const A = junta(f.cel), B = junta(agora), gms = new Set(), linhas = [];
  for (const p of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(p) || new Map(), b = B.get(p) || new Map(), sai = [...a.keys()].filter((g) => !b.has(g)), ent = [...b.keys()].filter((g) => !a.has(g)), hor = [...b.keys()].filter((g) => a.has(g) && a.get(g) !== b.get(g));
    [...sai, ...ent, ...hor].forEach((g) => gms.add(g));
    const ns = (l) => l.map((g) => `<b>${esc(nomeGm(g))}</b>`).join(", "), t = [ent.length && `entrou ${ns(ent)}`, sai.length && `saiu ${ns(sai)}`, hor.length && `mudou o horário de ${ns(hor)}`].filter(Boolean);
    if (t.length) linhas.push(`${esc(postoPorId(p)?.nome || "Posto")}: ${t.join(" · ")}`);
  }
  return { linhas, gms: [...gms].filter((g) => gmPorId(g)).sort((x, y) => nomeGm(x).localeCompare(nomeGm(y))) };
}
const corpoMensagem = (dia, gm) => { const l = servicosMsg(dia, gm).map((x) => `• ${resumoServico(x)}`); return l.length ? l : ["• sem serviço neste dia"]; };
function drawerMudou(d) {
  const dia = d.dia, fin = diaFinalizado(data, dia), { grupos, total, fora } = mudancasDoDia(dia), dep = mudouDepoisDeFinalizar(dia), cf = conferencia(dia);
  const gms = fin && dep.gms.length ? dep.gms : gmsComMudanca(dia), cop = (ui.msgDia ||= new Map());
  return `<div class="dw-head"><div><p class="eyebrow">O que mudou</p><h2>${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)}</h2><p class="meta">${fin ? (dep.linhas.length ? "Escala finalizada, mas mexida depois." : "✓ Escala finalizada.") : total ? `${total} ${plural(total, "mudança feita", "mudanças feitas")} neste dia.` : "A escala está igual ao padrão."}</p></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body mu" data-rola="mudou">
    ${cf.falta ? cf.html.replace("Antes de finalizar", "Falta resolver").replace(/<li class="ok">.*?<\/li>/g, "") : `<p class="tudo-ok">✓ Nenhuma pendência neste dia.</p>`}
    ${dep.linhas.length ? `<section class="mu-g dep"><h3>Mudou depois de finalizar</h3><ul>${dep.linhas.map((x) => `<li>${x}</li>`).join("")}</ul></section>` : ""}
    ${grupos.length ? `<div class="mu-gs">${grupos.map((g) => `<section class="mu-g"><h3>${g.t} <span class="n">${g.l.length}</span></h3><ul>${g.l.map((x) => `<li>${x}</li>`).join("")}</ul></section>`).join("")}</div>` : ""}
    ${fora.size ? `<section class="mu-g"><h3>Fora da escala</h3><ul>${[...fora].map(([k, l]) => `<li>${esc(TIPOS[k])} (${l.length}): ${l.map((g) => esc(nomeGm(g))).join(", ")}</li>`).join("")}</ul></section>` : ""}
    ${gms.length ? `<section class="mu-m"><header><h3>Avisar os GMs <span class="n">${gms.length}</span></h3>${gms.length > 1 ? `<button class="link" data-act="msg-gm-todas" data-gms="${gms.join(",")}" data-dias="${dia}">Copiar todas</button>` : ""}</header><ul>${gms.map((g) => { const ja = cop.get(`${dia}|${g}`) === mensagemGm(dia, g); return `<li><div><b>${esc(nomeGm(g))}</b><small>${corpoMensagem(dia, g).map((l) => esc(l.slice(2))).join("<br>")}</small></div><button class="btn mini ${ja ? "" : "pri"}" data-act="mu-copiar" data-gm="${g}">${ja ? "✓ Copiada" : "Copiar mensagem"}</button></li>`; }).join("")}</ul></section>` : ""}
  </div>
  <div class="lt-pe"><div class="ps-bts">${fin && !dep.linhas.length ? `${diaTrancado(dia) ? `<button class="btn grande" data-act="tr-editar">Editar mesmo assim</button>` : ""}<button class="btn grande" data-act="fin-reabrir" title="A folha deixa de aparecer para o inspetor até finalizar de novo">Voltar para em montagem</button>` : `<button class="btn pri grande" data-act="fin-abrir">${fin ? "Finalizar de novo" : "Finalizar a escala"}<small>${cf.falta ? "há pendências acima" : "tudo certo"}</small></button>`}<button class="btn grande" data-act="fechar">Fechar</button></div></div>`;
}
// ---------- MINI ESCALA: o dia inteiro num quadro pequeno, ao clicar no calendário ----------
function drawerMini(d) {
  const dia = d.dia, cd = calcularDia(data, dia), pan = panoramaDia(dia), x = { d: dia, cd }, nf = (p) => PERIODOS.reduce((t, [, ts]) => t + quantos(furosDe(cd, p, ts)), 0);
  const postos = data.postos.filter((p) => postoAtivoEm(p, dia) && (cd.designacoes.some((y) => y.posto === p.id && y.gm) || nf(p) || cd.fa.some((o) => o.posto === p.id)));
  const desc = postos.filter(nf).length, cob = postos.filter((p) => !nf(p) && !cd.fa.some((o) => o.posto === p.id)).length, por = new Map(); for (const a of pan.fora) { if (!por.has(a.tipo)) por.set(a.tipo, []); por.get(a.tipo).push(nomeGm(a.gm)); }
  const vis = d.furos ? postos.filter(nf) : postos;
  return `<div class="dw-head mi-cab"><div class="datas"><button class="ic" data-act="mini-dia" data-n="-1" aria-label="Dia anterior">‹</button><h2>${dia === hojeBase() ? "Hoje, " : ""}${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)}</h2><button class="ic" data-act="mini-dia" data-n="1" aria-label="Próximo dia">›</button></div>
    <div class="mi-num"><button class="mi-n ruim ${desc ? "" : "zero"} ${d.furos ? "on" : ""}" data-act="mini-so" aria-pressed="${!!d.furos}" title="Mostrar só os postos descobertos"${desc ? "" : " disabled"}><b>${desc}</b> ${plural(desc, "descoberto", "descobertos")}</button><span class="mi-n bom"><b>${cob}</b> ${plural(cob, "coberto", "cobertos")}</span><span class="mi-n"><b>${pan.fora.length}</b> fora</span></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body mi" data-rola="mini"><div class="mi-esc">${data.secoes.map((s) => { const ps = vis.filter((p) => p.secao === s.id); if (!ps.length) return "";
    return `<table class="mini-esc mi-t"><colgroup><col class="c-p"><col><col></colgroup><thead class="${s.operacao ? "op" : ""}"><tr><th>${esc(s.nome)}${s.operacao ? `<small>${s.operacao.ini} às ${s.operacao.fim}</small>` : ""}</th><th class="dia">DIA</th><th class="noite">NOITE</th></tr></thead><tbody>${ps.map((p) => `<tr class="${nf(p) ? "ruim" : ""}"><th scope="row" title="${esc(nomeNoDia(p, cd))}">${esc(nomeNoDia(p, cd))}</th>${PERIODOS.map((per) => celulaMini(p, x, per)).join("")}</tr>`).join("")}</tbody></table>`; }).join("")}</div>
    <aside class="mi-fora"><h3>Fora da escala</h3>${[...por].sort((a, b) => b[1].length - a[1].length).map(([t, l]) => `<p><b>${esc(TIPOS[t] || t)} (${l.length})</b>${l.sort((a, b) => a.localeCompare(b)).map(esc).join("<br>")}</p>`).join("") || `<p>Ninguém.</p>`}${partesTxt(cd).length ? `<p><b>Em parte do turno (${cd.partes.length})</b>${partesTxt(cd).join("<br>")}</p>` : ""}</aside></div>
  <div class="mi-pe">${soVer() || !semOferta(dia).length ? "" : `<button class="btn pri" data-act="ps-abrir" data-dia="${dia}">▶ Montar</button>`}<button class="btn" data-act="ir-dia" data-dia="${dia}">Abrir o quadro</button></div>`;
}
// ---------- MÊS CLICÁVEL: folga, férias e troca no próprio quadradinho ----------
const lancadosEm = (gm, dia) => data.ocorrencias.filter((o) => (o.gm === gm || (o.tipo === "TROCA" && o.substituto === gm)) && (AFASTAMENTOS[o.tipo] || ["TROCA", "PARTE"].includes(o.tipo)) && o.de <= dia && (o.ate || o.de) >= dia);
function itensMes(gm, dia) {
  const l = lancadosEm(gm, dia), sv = servicoDe(gm, dia), d = { gm, dia }, tit = `${nomeGm(gm)} · ${SEMANA[diaSemana(dia)].slice(0, 3).toLowerCase()} ${ddmm(dia)}`;
  const troca = l.find((o) => o.tipo === "TROCA"), tira = l.map((o) => ({ t: o.tipo === "TROCA" ? `Desfazer a troca com ${nomeGm(o.gm === gm ? o.substituto : o.gm)}` : `Tirar ${nomeTipo(o).toLowerCase()}${o.tipo === "PARTE" ? ` ${horaParte(o)}` : ""}${o.ate && o.ate !== o.de ? ` (${ddmm(o.de)} a ${ddmm(o.ate)})` : ""}`, act: "mes-tirar", d: { id: o.id } })).concat(l.filter((o) => !o.conv && (o.tipo !== "TROCA" || o.gm === gm)).map((o) => ({ t: o.tipo === "PARTE" ? "Mudar o horário…" : LONGOS.includes(o.tipo) ? "Mudar o período…" : `Mudar o dia da ${o.tipo === "TROCA" ? "troca" : o.tipo === "BH_COMP" ? "compensação" : TIPOS[o.tipo].toLowerCase()}…`, act: "oc-mudar", d: { id: o.id } })));
  return [{ t: `${tit}${l.length ? "" : sv.length ? ` · ${postoPorId(sv[0].posto)?.nome || "trabalha"}` : " · não trabalha"}`, act: "ed-nada", desab: true }, { sep: true }, ...tira,
    ...(l.some((o) => AFASTAMENTOS[o.tipo]) || troca ? [] : [{ t: "Folga", act: "mes-folga", d, desab: !sv.length },
      { t: "Férias a partir deste dia", sub: [...[10, 15, 20, 30].map((n) => ({ t: `${n} dias · até ${ddmm(somaDias(dia, n - 1))}`, act: "mes-ferias", d: { ...d, n: String(n) } })), { t: "Outras datas…", act: "mes-outro", d: { ...d, aba: "ferias" } }] },
      { t: "Troca de serviço…", act: "mes-troca", d, desab: !sv.length }, { t: "Atestado ou licença…", act: "mes-outro", d: { ...d, aba: "atestados" } }, { t: "Curso…", act: "mes-outro", d: { ...d, aba: "cursos" } }, { t: "Dispensa…", act: "mes-outro", d: { ...d, aba: "dispensas" } }]),
    { sep: true }, { t: "Ver este dia no Quadro", act: "ir-dia", d: { dia } }];
}
// lança e já diz se abriu vaga na escala
function mudarComEfeito(msg, dias, fn) {
  const conta = () => { const r = new Map(); for (const d of dias) for (const x of pendenciasDoDia(d)) r.set(`${d}|${x.posto.id}`, (r.get(`${d}|${x.posto.id}`) || 0) + x.faltam); return r; };
  const a = conta(); if (!mudar(msg, fn) || ui.oque) return; const b = conta(), novos = [...b].filter(([k, v]) => v > (a.get(k) || 0)), ds = new Set(novos.map(([k]) => k.split("|")[0]));
  toast(`${msg}. ${!novos.length ? "Não abriu vaga." : dias.length === 1 ? `Agora falta gente em ${[...new Set(novos.map(([k]) => postoPorId(k.split("|")[1]).nome))].join(", ")}.` : `Abre vaga em ${ds.size} ${plural(ds.size, "dia", "dias")}.`}`, true);
}
function drawerTroca(d) {
  const sv = servicoDe(d.gm, d.dia), [a, b] = [sv[0]?.ini, sv.at(-1)?.fim], cd = calcularDia(data, d.dia), fora = new Set(cd.afastados.map((x) => x.gm)), q = norm(d.q || "");
  const livres = data.gms.filter((g) => g.ativo !== false && g.id !== d.gm && !fora.has(g.id) && !cd.designacoes.some((x) => x.gm === g.id && sobrepoe(x.ini, x.fim, a, b) > 0)).sort((x, y) => x.nome.localeCompare(y.nome)), vis = livres.filter((g) => !q || norm(g.nome).includes(q));
  const cab = `<div class="dw-head"><div><p class="eyebrow">Troca de serviço</p><h2>${esc(nomeGm(d.gm))} · ${ddmm(d.dia)}</h2><p class="meta">Serviço das ${fmtHm(a)} às ${fmtHm(b)}${sv[0]?.posto ? ` em ${esc(postoPorId(sv[0].posto)?.nome || "")}` : ""}.</p></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>`;
  if (!d.b) return `${cab}<div class="dw-body tq"><label>Quem vai no lugar? <input id="tq-q" type="search" value="${esc(d.q || "")}" placeholder="digite o nome" autocomplete="off" data-foco="1"></label>
    <ul class="tq-l" data-rola="tq">${vis.map((g) => `<li><button data-act="tq-por" data-gm="${g.id}">${esc(g.nome)}</button></li>`).join("") || `<li class="meta">Ninguém livre com esse nome neste horário.</li>`}</ul></div>`;
  const volta = []; for (let x = `${mesDe(d.dia)}-01`, i = 0; i < 62 && volta.length < 40; i++, x = somaDias(x, 1)) if (x >= hojeBase() && x !== d.dia) { const s = servicoDe(d.b, x); if (s.length && !calcularDia(data, x).designacoes.some((y) => y.gm === d.gm && s.some((z) => sobrepoe(y.ini, y.fim, z.ini, z.fim) > 0))) volta.push(x); }
  return `${cab}<div class="dw-body tq"><p class="tq-r"><b>${esc(nomeGm(d.b))}</b> trabalha no lugar de <b>${esc(nomeGm(d.gm))}</b>. <button class="link" data-act="tq-por" data-gm="">trocar</button></p>
    <label>${esc(nomeGm(d.gm))} paga em qual dia? <select id="tq-v"><option value="">Combinar depois (sem devolução)</option>${volta.map((x) => `<option value="${x}">${SEMANA[diaSemana(x)].toLowerCase()} ${ddmm(x)}</option>`).join("")}</select></label>
    <label>REQ <input id="tq-req" placeholder="opcional"></label><button class="btn pri grande" data-act="tq-ok" data-foco="1">Lançar a troca</button></div>`;
}
// ---------- DICAS: uma frase na primeira vez em cada tela ----------
const DICAS = {
  pendencias: "Clique num dia do calendário para ver o que falta nele.",
  quadro: "Clique num nome para mudar. O botão direito mostra o que dá para fazer ali.",
  inteira: "O dia todo numa tela só. Clique em \"falta 1\" para escolher quem cobre.",
  padroes: "Aqui você muda o modelo, que vale para todos os dias. Para mudar um dia só, use o Quadro.",
  lancamentos: "Escolha o que lançar nas abas. Na aba Horas extras, o botão direito num dia também lança folga, férias e troca.",
  mes: "Em Controle você vê quem fez, quem foi chamado e quando. Em Dia a dia você corrige as horas, como numa planilha.",
  folha: "Esta é a folha que sai na impressora. Para imprimir, use Ctrl+P.",
  inscricoes: "Coloque o dia, o horário, o local e as vagas, abra as inscrições e mande o link no grupo.",
  frota: "Mude aqui a situação de cada viatura. Se ela for para FA com gente escalada, o Quadro avisa.",
  ficha: "Tudo de um GM num lugar só: dias de trabalho, folgas e horas do mês.",
};
function desenharDica() {
  let el = $("#dica-tela"); if (!el) { el = document.createElement("div"); el.id = "dica-tela"; el.setAttribute("role", "note"); document.body.append(el); }
  const k = ui.view === "quadro" && modoInteira() ? "inteira" : ui.view;
  if (ui.dicaK !== k) { const v = lerPref("escala-dicas", "").split(",").filter(Boolean); ui.dicaK = k; ui.dicaOn = !!DICAS[k] && !soVer() && !v.includes(k); if (ui.dicaOn) gravarPref("escala-dicas", [...v, k].join(",")); }
  el.hidden = !ui.dicaOn || !planilha() || !!ui.drawer || (k === "padroes" && ["inspetores", "habs"].includes(ui.padrao?.aba)); // essas duas não são modelo de dia
  el.innerHTML = el.hidden ? "" : `<span aria-hidden="true">💡</span><p>${esc(typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches ? DICAS[k].replace("use Ctrl+P", "toque em Imprimir / salvar PDF").replaceAll("Clique", "Toque").replaceAll("clicar", "tocar").replace("o botão direito num dia", "segurar o dedo num dia").replace("O botão direito", "Segure o dedo no nome: aparece") .replace("aparece mostra", "aparece") : DICAS[k])}</p><button data-act="dica-ok">Entendi</button>`;
}

// ---------- PÁGINA INTEIRA: a escala do dia toda numa tela, sem rolar ----------
// O dia vira colunas lado a lado (posto · dia · noite) e a letra cresce até o máximo que ainda cabe na tela.
const podeInteira = () => planilha() && innerWidth >= 900;
const modoInteira = () => podeInteira() && ui.view === "quadro" && (ui.inteira ??= lerPref("escala-inteira", "") === "1");
function vInteira(cd) {
  const fa = new Map(cd.fa.map((o) => [o.posto, o])), hc = (m) => fmtHm(m).replace(":00", "");
  const cel = (p, [per, ts]) => {
    const lim = ts.map((t) => TURNOS.find((x) => x.id === t)), fs = cd.furos.filter((f) => f.posto === p.id && ts.includes(f.turno)), por = new Map();
    for (const d of cd.designacoes) if (d.posto === p.id && d.gm && lim.some((t) => naColuna(d, t))) { if (!por.has(d.gm)) por.set(d.gm, []); por.get(d.gm).push(d); }
    const nomes = [...por.values()].map((l) => { l.sort((a, b) => a.ini - b.ini); const d = l.find((x) => x.nat !== "he") || l[0], a = l[0].ini, b = Math.max(...l.map((x) => x.fim)), he = l.some((x) => (x.nat === "he" || x.nat === "bh") && !x.fixa), so = l.every((x) => x.nat === "he" && !x.fixa), curto = sobrepoe(a, b, lim[0].ini, lim[1].fim) < 600;
      return `<button class="chip int-gm ${so ? "he" : d.nat === "bh" ? "bh" : ""} ${d.remanejado ? "remj" : ""} ${postoPorId(d.posto)?.tipo === "reserva" ? "reserva" : ""} ${d.conflito ? "conflito" : ""}" data-act="card" data-des="${d.id}" title="${esc(nomeGm(d.gm))} · ${l.map((x) => `${fmtHm(x.ini)} às ${fmtHm(x.fim)}${x.nat === "he" ? " (hora extra)" : ""}`).join(" + ")}${d.funcao ? ` · ${esc(d.funcao)}` : ""}"><span class="nm">${esc(nomeGm(d.gm))}${tagPapel(d.gm, d.posto)}</span>${curto || (he && !so) ? `<small>${hc(a)}–${hc(b)}</small>` : ""}</button>`; }).join("");
    const n = Math.max(0, ...fs.map((f) => f.faltam)), g = n ? gravidade(p, Math.min(...fs.map((f) => f.tem))) : 0, of = n && fs.map((f) => ofertaDaVaga(p.id, f.turno, ui.dia)).find(Boolean), t = fs[0]?.turno || ts[0], hx = n && trechoFuro(cd.furos, p.id, t);
    const furo = of && aguardando(of).length ? `<button class="int-f of" data-act="oferta-abrir" data-id="${of.id}">⏳ ${esc(aguardando(of).map((x) => nomeGm(x.gm)).join(", "))}</button>` : n ? `<button class="int-f g${g}" data-act="pop-add" data-posto="${p.id}" data-turno="${t}" title="${GRAV_TXT[g]}: clique para escolher quem cobre">falta ${n}${hx ? ` <small>${hc(hx[0])}–${hc(hx[1])}</small>` : ""}</button>` : "";
    return `<div class="int-cel ${per}" data-posto="${p.id}" data-turno="${t}" data-turnos="${ts.join(",")}">${nomes}${furo}${!nomes && !furo && p.rondas ? `<span class="int-ro">RONDAS</span>` : ""}${n ? "" : `<button class="int-mais" data-act="pop-add" data-posto="${p.id}" data-turno="${t}" aria-label="Pôr GM em ${esc(p.nome)}" title="Pôr GM">+</button>`}</div>`;
  };
  let h = "";
  for (const s of data.secoes) {
    if (!opNoDia(s, ui.dia)) continue;
    const ps = data.postos.filter((p) => p.secao === s.id && postoDoDia(p, ui.dia) && !(fa.get(p.id)?.oculto && !cd.designacoes.some((d) => d.posto === p.id)));
    if (!ps.length || (s.grupamento && !cd.designacoes.some((d) => ps.some((p) => p.id === d.posto)))) continue;
    const linhas = ps.map((p) => `<div class="int-l"><button class="posto-btn int-p" data-act="pop-posto" data-posto="${p.id}" title="${esc(nomeNoDia(p, cd))}${subNoDia(p, cd) ? ` · ${esc(subNoDia(p, cd))}` : ""}">${esc(nomeNoDia(p, cd).replace(/^NOITE /, ""))}</button>${fa.has(p.id) ? `<div class="int-cel int-fa" data-posto="${p.id}" data-turno="t2">${fa.get(p.id).tipo === "FA" ? "EM FA" : "FECHADO"}</div>` : PERIODOS.map((x) => cel(p, x)).join("")}</div>`);
    h += `<div class="int-ini"><div class="int-s ${s.operacao ? "op" : ""}" ${s.operacao ? `id="op-${s.id}"` : ""}><b>${esc(s.nome)}${s.operacao ? ` · ${s.operacao.ini}–${s.operacao.fim}` : ""}</b><span>DIA</span><span>NOITE</span></div>${linhas[0]}</div>${linhas.slice(1).join("")}`;
  }
  const grupos = {}; for (const a of cd.afastados) if (!a.trabalha) (grupos[a.tipo] ||= []).push(a.gm);
  const fora = Object.entries(grupos).map(([k, l]) => `<p class="int-fora"><b>${k === "TROCA" ? "Trocas" : esc(TIPOS[k] || k)} (${l.length}):</b> ${l.map(nomeGm).sort((a, b) => a.localeCompare(b)).map(esc).join(", ")}</p>`);
  if (cd.partes.length) fora.push(`<p class="int-fora"><b>Em parte do turno (${cd.partes.length}):</b> ${partesTxt(cd).join(", ")}</p>`);
  if (fora.length) h += `<div class="int-ini"><div class="int-s fora"><b>FORA DA ESCALA</b></div>${fora[0]}</div>${fora.slice(1).join("")}`;
  const insp = PERIODOS.map(([per, , t]) => { const n = cd.equipes.map(equipe).filter((e) => e.periodo === per).map((e) => (cd.inspetores.has(e.id) ? cd.inspetores.get(e.id) : e.inspetor)).filter(Boolean).join(", "); return `<span>Inspetor ${per === "dia" ? "de dia" : "da noite"}: <b>${esc(n || "sem inspetor")}</b></span>`; }).join("");
  return `<div class="int-topo">${insp}</div><div class="inteira" id="inteira">${h}</div>`;
}
// Acha a combinação de colunas e tamanho de letra em que tudo cabe com a maior letra possível
function ajustarInteira() {
  const el = $("#inteira"); if (!el) return;
  const r = el.getBoundingClientRect(), H = Math.max(260, innerHeight - (r.top + scrollY) - ($("#rodape")?.offsetHeight || 0) - 10);
  el.style.height = `${H}px`; // só depois disso a barra de rolagem some e a largura vale
  const W = el.clientWidth;
  let melhor = { f: 0, c: 3 };
  const cabe = (c, f) => { el.style.columnCount = c; el.style.fontSize = `${f}px`; return el.scrollWidth <= el.clientWidth + 1; };
  for (let c = 2; c <= 7; c++) {
    let a = 5, b = Math.min(16, W / c / 29); if (b <= melhor.f || !cabe(c, Math.max(a, melhor.f + 0.2))) continue;
    a = Math.max(a, melhor.f + 0.2); if (cabe(c, b)) a = b; else while (b - a > 0.15) { const m = (a + b) / 2; if (cabe(c, m)) a = m; else b = m; }
    melhor = { f: a, c, cabe: true };
  }
  if (!melhor.f) { melhor = { f: 9, c: Math.max(2, Math.min(5, Math.floor(W / 260))) }; el.style.height = "auto"; } // (no CSS as colunas se equilibram) tela pequena demais: aí sim rola
  el.classList.toggle("rola", !melhor.cabe); el.style.columnCount = melhor.c; el.style.fontSize = `${Math.floor(melhor.f * 100 - 2) / 100}px`; // sempre arredonda para baixo: para cima, no limite, já não cabia
}

// as letras do site e o topo podem terminar de carregar depois da conta: refaz quando mudam
if (typeof window !== "undefined") {
  const refaz = () => { if (document.body.classList.contains("inteiro")) ajustarInteira(); };
  document.fonts?.ready?.then(refaz); document.fonts?.addEventListener?.("loadingdone", refaz); window.addEventListener("load", refaz);
}

// ---------- EDIÇÃO NA PRÓPRIA CÉLULA ----------
const PRESETS = {
  dia: [["07:00", "13:00"], ["13:00", "19:00"], ["07:00", "19:00"], ["07:00", "21:00"], ["13:00", "01:00"]],
  noite: [["19:00", "01:00"], ["01:00", "07:00"], ["19:00", "07:00"], ["17:00", "07:00"]],
};
const periodoDe = (ini) => (ini >= 1140 || ini < 420 ? "noite" : "dia");
function abrirPop(modo, el, extra) {
  const r = el.getBoundingClientRect();
  ui.pop = { modo, anc: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }, turno: el.closest?.("td[data-turno]")?.dataset.turno, ...extra };
  desenharPop();
}
// A caixinha acompanha a rolagem da página, ancorada no ponto clicado.
function posicionarPop() {
  const p = $("#pop"), s = ui.pop;
  if (!s || p.hidden) return;
  if (celular()) { p.classList.add("embaixo"); p.style.left = ""; p.style.top = ""; return; }
  p.classList.remove("embaixo");
  const W = p.offsetWidth, h = p.offsetHeight;
  const ax = s.anc.x - scrollX, ay = s.anc.y - scrollY;
  const fora = ay + s.anc.h < 0 || ay > innerHeight;
  if (s.fixo || fora) { // âncora fora da tela (ex.: Ctrl+F com a escala rolada): abre no alto da área visível
    const topo = (document.querySelector("header.app")?.getBoundingClientRect().bottom || 0) + 12;
    p.style.left = Math.max(12, (innerWidth - W) / 2) + "px"; p.style.top = Math.min(Math.max(12, topo), Math.max(12, innerHeight - h - 12)) + "px"; return;
  }
  const x = Math.min(Math.max(12, ax), innerWidth - W - 12);
  let y = ay + s.anc.h + 6;
  if (y + h > innerHeight - 12) y = Math.max(12, ay - h - 6);
  y = Math.max(12, Math.min(y, innerHeight - h - 12)); // nunca fora da tela
  p.style.left = x + "px"; p.style.top = y + "px";
}
function fecharPop() { ui.pop = null; const p = $("#pop"); if (p) { p.hidden = true; p.innerHTML = ""; } }
function desenharPop() {
  const p = $("#pop"), s = ui.pop;
  p.innerHTML = { histcel: popHistCel, hora: popCard, card: popCard, tirar: popTirar, insp: popInsp, posto: popPosto, secao: popSecao, novo: popNovo, buscagm: popBuscaGm, reservavtr: popReservaVtr }[s.modo](s);
  p.hidden = false;
  const W = Math.min(s.modo === "posto" || s.modo === "secao" || s.modo === "novo" || s.modo === "buscagm" ? 460 : 380, innerWidth - 24);
  p.style.width = W + "px";
  posicionarPop();
  const foco = p.querySelector("#p-busca, #p-ini, #in-nome");
  if (foco && !celular()) foco.focus();
  if (s.modo === "hora" || s.modo === "card") previaHora();
}
const cabPop = (t, sub) => `<div class="pop-cab"><div><b>${t}</b>${sub ? `<span class="meta">${sub}</span>` : ""}</div><button class="ic" data-act="pop-fechar" aria-label="Fechar">×</button></div>`;
const nomeExtra = (d) => (d.nat === "bh" ? "Banco de horas" : "Hora extra");
function ehHeLancada(d) { return (d.nat === "he" || d.nat === "bh") && !d.fixa && !d.ajuste && d.origem !== "base"; }

// ---------- POSTOS, VIATURAS E SEÇÕES CLICÁVEIS ----------
const NOME_TURNO = { t2: "2º", t3: "3º", t4: "4º", t1: "1º" };
const stepper = (pref, vagas) => `<div class="steppers">${TURNOS.map((t) => `<div class="stp"><span>${NOME_TURNO[t.id]} turno</span><div class="stp-ctl">
  <button class="ic" data-act="step" data-alvo="${pref}-${t.id}" data-d="-1" aria-label="Menos no ${NOME_TURNO[t.id]} turno">−</button>
  <input type="number" id="${pref}-${t.id}" min="0" max="9" value="${(vagas || {})[t.id] || 0}" aria-label="Vagas no ${NOME_TURNO[t.id]} turno">
  <button class="ic" data-act="step" data-alvo="${pref}-${t.id}" data-d="1" aria-label="Mais no ${NOME_TURNO[t.id]} turno">+</button></div></div>`).join("")}</div>`;
const lerStepper = (pref) => Object.fromEntries(TURNOS.map((t) => [t.id, Math.max(0, Math.min(9, Number($(`#${pref}-${t.id}`).value) || 0))]));
const ehViatura = (p) => p.tipo === "vtr" || p.tipo === "moto";
// ---------- VIATURAS (logística) ----------
// data.frota: [{ id, prefixo, modelo, situacao: "QAP" | "FA" | "FAP", finalidade, guarnicao }]
const SIT = { QAP: ["QAP", "qap"], FA: ["FA", "fa"], FAP: ["FA permanente", "fap"] };
const numeroDe = (txt) => (String(txt || "").match(/\b(\d{3,4})\b/) || [])[1] || "";
const viaturaNaFrota = (num) => num && (data.frota || []).find((v) => String(v.prefixo) === String(num));
// quem está na viatura hoje, pela escala (dia / noite)
function guarnicaoNaEscala(prefixo, cd) {
  const ps = data.postos.filter((p) => p.ativo !== false && numeroDe(nomeNoDia(p, cd)) === String(prefixo));
  const nomes = (per) => [...new Set(cd.designacoes.filter((d) => ps.some((p) => p.id === d.posto) && (per === "dia" ? d.ini % 1440 < 1140 && d.ini % 1440 >= 300 : !(d.ini % 1440 < 1140 && d.ini % 1440 >= 300))).map((d) => nomeGm(d.gm)))];
  const d = nomes("dia"), n = nomes("noite");
  return [d.length ? d.join("/") : "", n.length ? `noite: ${n.join("/")}` : ""].filter(Boolean).join(" · ");
}
// Viaturas que a logística marcou QAP e que não estão em uso na escala do dia (mesmo tipo; mesmo modelo primeiro)
// Reserva de viatura num período, com motivo (fica na frota: a logística também pode reservar)
const reservaDe = (v, dia) => (v?.reservas || []).find((r) => r.de <= dia && dia <= (r.ate || r.de));
const reservadasNoDia = (dia) => (data.frota || []).map((v) => ({ v, r: reservaDe(v, dia) })).filter((x) => x.r);
function popReservaVtr(s) {
  const qap = (data.frota || []).filter((v) => v.situacao === "QAP" && !reservaDe(v, ui.dia));
  return `${cabPop("Reservar viatura", "Fica marcada como reservada na escala e na folha")}<div class="pop-corpo"><div class="bloco">
    <label>Viatura <select id="rv-v">${(s.fr ? (data.frota || []).filter((v) => v.id === s.fr) : qap).map((v) => `<option value="${v.id}">${esc(v.prefixo)} · ${esc(v.modelo || "")}</option>`).join("") || `<option value="">nenhuma QAP livre</option>`}</select></label>
    <label>Motivo <input id="rv-motivo" placeholder="ex.: evento na prefeitura, apoio à defesa civil" autocomplete="off"></label>
    <div class="linha"><label>De <input type="date" id="rv-de" value="${ui.dia}"></label><label>Até <input type="date" id="rv-ate" value="${ui.dia}"></label></div>
    <button class="btn pri" data-act="rv-salvar">Reservar</button></div></div>`;
}
function viaturasLivres(p, cd) {
  const atual = viaturaNaFrota(numeroDe(nomeNoDia(p, cd))), moto = p.tipo === "moto";
  const emFA = new Set(cd.fa.filter((o) => o.tipo === "FA").map((o) => numeroDe(nomeNoDia(postoPorId(o.posto) || {}, cd))));
  return (data.frota || []).filter((v) => v.situacao === "QAP" && !reservaDe(v, ui.dia) && !emFA.has(String(v.prefixo)) && ehMoto(v.modelo) === moto && String(v.prefixo) !== numeroDe(nomeNoDia(p, cd)) && !guarnicaoNaEscala(v.prefixo, cd))
    .sort((a, b) => ((b.modelo === atual?.modelo) - (a.modelo === atual?.modelo)) || String(a.prefixo).localeCompare(String(b.prefixo)));
}
function vFrota() {
  const fr = data.frota || [], f = (ui.frota ||= { sit: "", busca: "" }), dia = ui.dia < hojeBase() ? hojeBase() : ui.dia, cd = calcularDia(data, dia); // dia que já passou não interessa aqui: vale hoje
  const conta = (k) => fr.filter((v) => v.situacao === k).length;
  const modelos = [...new Set(fr.map((v) => v.modelo || "SEM MODELO"))], paradas = fr.filter((v) => v.situacao !== "QAP" && guarnicaoNaEscala(v.prefixo, cd));
  const vis = (v) => (!f.sit || v.situacao === f.sit) && (!f.busca || norm(`${v.prefixo} ${v.modelo} ${v.finalidade} ${v.guarnicao} ${guarnicaoNaEscala(v.prefixo, cd)}`).includes(norm(f.busca)));
  const faQuadro = (v) => cd.fa.find((o) => o.tipo === "FA" && numeroDe(nomeNoDia(postoPorId(o.posto), cd)) === String(v.prefixo));
  const linha = (v) => { const esc2 = guarnicaoNaEscala(v.prefixo, cd), fq = v.situacao === "QAP" && !esc2 && faQuadro(v);
    return `<tr class="sit-${SIT[v.situacao]?.[1] || "qap"}"><td class="num pref"><input class="fr-in pref" data-fr="${v.id}" data-campo="prefixo" value="${esc(v.prefixo)}" size="5" aria-label="Prefixo"></td>
      <td class="sit">${Object.entries(SIT).map(([k, [t, c]]) => `<button class="sitb ${c} ${v.situacao === k ? "on" : ""}" data-act="fr-sit" data-fr="${v.id}" data-sit="${k}" aria-pressed="${v.situacao === k}" title="${t}">${k === "FAP" ? "FA perm." : k}</button>`).join("")}</td>
      <td><input class="fr-in" data-fr="${v.id}" data-campo="finalidade" value="${esc(v.finalidade || "")}" placeholder="${v.situacao === "FAP" ? "FA permanente" : "finalidade"}" aria-label="Finalidade"></td>
      <td><textarea class="fr-in" rows="${!v.guarnicao && esc2.includes(" · ") ? 2 : 1}" data-fr="${v.id}" data-campo="guarnicao" placeholder="${esc((esc2 || (fq ? `em FA no Quadro${fq.ate ? ` até ${ddmm(fq.ate)}` : ""}` : (dia === hojeBase() ? "ninguém hoje" : "ninguém"))).replace(" · ", "\n").replace(/\//g, "/\u200b"))}" title="${esc2 ? `Na escala de ${ddmm(dia)}: ${esc(esc2)}` : ""}" aria-label="Guarnição">${esc(v.guarnicao || "")}</textarea>${v.guarnicao && esc2 && norm(v.guarnicao).replace(/[^A-Z0-9]/gi, "") !== norm(esc2).replace(/[^A-Z0-9]/gi, "") ? `<small class="fr-hoje">${ddmm(dia)}: ${esc(esc2).replace(/\//g, "/\u200b")}</small>` : ""}</td>
      <td class="fr-res">${(v.reservas || []).filter((r) => (r.ate || r.de) >= hojeBase()).map((r) => `<span class="tag-res" title="${esc(r.motivo || "")}">reservada ${ddmm(r.de)}${r.ate && r.ate !== r.de ? `–${ddmm(r.ate)}` : ""}${r.motivo ? ` · ${esc(r.motivo)}` : ""} <button class="ic mini" data-act="fr-res-del" data-fr="${v.id}" data-de="${r.de}" aria-label="Cancelar reserva">×</button></span>`).join("")}</td>
      <td><button class="ic fr-mais" data-act="fr-menu" data-fr="${v.id}" aria-label="Mais opções da viatura ${esc(v.prefixo)}" title="Reservar ou excluir">⋯</button></td></tr>`; };
  const cards = modelos.map((m) => { const vs = fr.filter((v) => (v.modelo || "SEM MODELO") === m), mostra = vs.filter(vis);
    if (!mostra.length && (f.sit || f.busca)) return "";
    return `<section class="fr-card"><header><span class="fr-qtd">${vs.length}</span><button class="link fr-modelo" data-act="fr-renomear" data-modelo="${esc(m)}" title="Renomear modelo">${esc(m)}</button>
        <span class="fr-mini">${["QAP", "FA", "FAP"].map((k) => vs.filter((v) => v.situacao === k).length ? `<i class="${SIT[k][1]}">${vs.filter((v) => v.situacao === k).length} ${k === "FAP" ? "FA perm." : k}</i>` : "").join("")}</span>
        <button class="btn mini" data-act="fr-add" data-modelo="${esc(m)}">+ viatura</button></header>
      <table class="fr"><thead><tr><th>Prefixo</th><th>Situação</th><th>Uso</th><th>Quem está nela${dia !== hojeBase() ? ` em ${ddmm(dia)}` : ""}</th><th></th><th></th></tr></thead><tbody>${mostra.map(linha).join("")}</tbody></table></section>`; }).join("");
  const soQuadro = fr.filter((v) => v.situacao === "QAP" && !guarnicaoNaEscala(v.prefixo, cd) && faQuadro(v)); // as duas telas têm que dizer a mesma coisa
  return `<div class="barra"><div class="datas"><h2 class="titulo-mes">Viaturas</h2></div>
    <div class="filtros"><input type="search" id="fr-busca" value="${esc(f.busca)}" placeholder="Prefixo, modelo ou GM" aria-label="Buscar viatura"></div></div>
  ${g2NaFrota()}${paradas.length ? faixaTopo(2, somenteLeitura() ? "Avise o escalante, ou volte para QAP se já ficou pronta" : "Troque a viatura no Quadro ou volte para QAP se já ficou pronta", `${paradas.map((v) => v.prefixo).join(", ")} ${plural(paradas.length, "está em FA, mas tem", "estão em FA, mas têm")} gente escalada em ${ddmm(dia)}`, soVer() ? "" : `<button class="btn pri grande" data-act="ir-dia" data-dia="${dia}">Abrir o quadro</button>`) : ""}
  ${soQuadro.map((v) => `<p class="fr-aviso"><span><b>${esc(v.prefixo)}</b> está QAP aqui, mas em FA no Quadro${faQuadro(v).ate ? ` até ${ddmm(faQuadro(v).ate)}` : ""}.</span><button class="btn" data-act="fr-sit" data-fr="${v.id}" data-sit="FA">Passar para FA aqui também</button></p>`).join("")}
  <div class="resumo fr-resumo">
    ${[["", "Todas", fr.length, ""], ["QAP", "QAP · prontas para uso", conta("QAP"), "qap"], ["FA", "FA · em conserto", conta("FA"), "fa"], ["FAP", "FA permanente · não voltam", conta("FAP"), "fap"]].map(([k, t, n, c]) => `<button class="kpi fr-kpi ${c} ${f.sit === k ? "on" : ""}" data-act="fr-filtro" data-sit="${k}"><span class="v">${n}</span><span class="l">${t}</span></button>`).join("")}
  </div>
  <div class="fr-grade">${cards || `<p class="meta">Nenhuma viatura cadastrada.</p>`}</div>
  <details class="painel fr-novo"><summary>+ Cadastrar outro modelo de viatura</summary><div class="linha"><label>Modelo <input id="fr-nm" placeholder="ex.: DUSTER"></label><label>Prefixo <input id="fr-np" placeholder="ex.: 1351" size="6"></label><button class="btn" data-act="fr-novo">Adicionar</button></div></details>`;
}
// Ao criar posto: vale para os dois padrões (ímpar e par) ou só para um?
function escolhaPadrao() {
  const atual = ui.view === "padroes" && ["impar", "par"].includes(ui.padrao?.aba) ? ui.padrao.aba : "";
  return `<fieldset class="np-padrao"><legend>Em quais dias ele existe?</legend>
    <label class="toggle"><input type="radio" name="np-pad" value="" checked> <span><b>Nos dois padrões</b> (ímpar e par): mesmo posto, as duas guarnições ficam ligadas para HE</span></label>
    <label class="toggle"><input type="radio" name="np-pad" value="impar"> Só no padrão ímpar${atual === "impar" ? " (este)" : ""}</label>
    <label class="toggle"><input type="radio" name="np-pad" value="par"> Só no padrão par${atual === "par" ? " (este)" : ""}</label></fieldset>`;
}
// Modelos para criar posto. "copiar:<id>" usa um posto existente como modelo.
const MODELOS_POSTO = {
  vtr: { t: "Viatura 12x36 (2 GMs de dia)", tipo: "vtr", dia: 2, noite: 0 },
  vtrn: { t: "Viatura dia e noite (2 + 2)", tipo: "vtr", dia: 2, noite: 2 },
  moto: { t: "Moto (1 GM de dia)", tipo: "moto", dia: 1, noite: 0 },
  posto: { t: "Posto fixo 12x36 (1 GM de dia)", tipo: "posto", dia: 1, noite: 0 },
  postodn: { t: "Posto fixo dia e noite (1 + 1)", tipo: "posto", dia: 1, noite: 1 },
  semanal: { t: "Posto fixo semanal (seg–sex, expediente)", tipo: "posto", dia: 1, noite: 0, dias: [1, 2, 3, 4, 5] },
  eja: { t: "Reforço / EJA (seg–sex, horário fixo, coberto com HE)", tipo: "posto", reforco: { ini: "19:00", fim: "23:00" }, dias: [1, 2, 3, 4, 5], n: 1 },
};
function modeloDoPosto(chave) {
  if (chave?.startsWith("copiar:")) { const p = postoPorId(chave.slice(7)); if (!p) return null;
    const ts = (a, b) => Math.max(0, ...[a, b].map((t) => p.vagas?.[t] || 0));
    return { tipo: p.tipo || "posto", dia: ts("t2", "t3"), noite: ts("t4", "t1"), reforco: p.reforco ? { ...p.reforco } : null, dias: p.dias ? [...p.dias] : null, n: Math.max(1, ...Object.values(p.vagas || { a: 1 })), sub: p.sub || "", obs: p.obs || "", rondas: !!p.rondas, nome: p.nome }; }
  return MODELOS_POSTO[chave] || MODELOS_POSTO.vtr;
}
function blocoNovoPosto(sec, s) {
  const chave = s.modeloPosto || (ui.modeloCopiado ? "copiar:" + ui.modeloCopiado : "vtr"), m = modeloDoPosto(chave) || MODELOS_POSTO.vtr;
  const ref = !!m.reforco, nomeSec = (id) => esc(data.secoes.find((x) => x.id === id)?.nome || "");
  const copiaveis = data.secoes.filter((x) => !x.operacao).map((x) => [x, data.postos.filter((p) => p.secao === x.id && p.ativo !== false && !p.so && !p.de)]).filter(([, ps]) => ps.length);
  const diasSel = new Set(m.dias || [1, 2, 3, 4, 5]);
  return `<div class="bloco"><b>Posto, viatura ou moto</b>
      <label>Modelo <select id="np-modelo">
        <optgroup label="Modelos prontos">${Object.entries(MODELOS_POSTO).map(([k, x]) => `<option value="${k}" ${chave === k ? "selected" : ""}>${esc(x.t)}</option>`).join("")}</optgroup>
        ${copiaveis.map(([x, ps]) => `<optgroup label="Copiar de ${esc(x.nome.length > 34 ? x.nome.slice(0, 32) + "…" : x.nome)}">${ps.map((p) => { const t = `${p.nome}${p.sub ? " · " + p.sub : ""}`; return `<option value="copiar:${p.id}" ${chave === "copiar:" + p.id ? "selected" : ""} title="${esc(t)}">${esc(t.length > 42 ? t.slice(0, 40) + "…" : t)}</option>`; }).join("")}</optgroup>`).join("")}
      </select></label>
      ${chave.startsWith("copiar:") ? `<p class="dica">Copiando ${esc(m.nome)}: tipo, vagas, horário e dias. Só falta o nome.</p>` : ""}
      <label>Nome <input id="np-nome" placeholder="${ref ? "ex.: EMEF NOVA · EJA" : "ex.: VTR 1352 ou PRAÇA NOVA"}" autocomplete="off"></label>
      <div class="linha"><label>Tipo <select id="np-tipo">${[["vtr", "Viatura"], ["moto", "Moto"], ["posto", "Posto fixo"]].map(([v, t]) => `<option value="${v}" ${m.tipo === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="cresce">Seção <select id="np-secao">${data.secoes.map((x) => `<option value="${x.id}" ${x.id === sec ? "selected" : ""}>${nomeSec(x.id)}</option>`).join("")}</select></label></div>
      ${ref ? `<div class="np-ref"><div class="linha"><div><span class="meta">Horário do reforço</span><label class="np-hr"><input id="np-ri" value="${esc(m.reforco.ini)}" size="5" aria-label="Início"> às <input id="np-rf" value="${esc(m.reforco.fim)}" size="5" aria-label="Fim"></label></div><label>GMs <input type="number" id="np-n" min="1" max="9" value="${m.n || 1}" size="3"></label></div>
        <div class="np-dias" role="group" aria-label="Dias da semana">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="dia-chk"><input type="checkbox" value="${d}" ${diasSel.has(d) ? "checked" : ""}> ${SEMANA[d].slice(0, 3)}</label>`).join("")}</div>
        <p class="dica">Vaga coberta com hora extra: as sugestões trazem primeiro quem é do dia e estende (EJA começa quando o serviço do GM termina).</p></div>`
      : `<div class="linha"><label>GMs de dia <input type="number" id="np-dia" min="0" max="9" value="${m.dia}" size="3"></label><label>GMs de noite <input type="number" id="np-noite" min="0" max="9" value="${m.noite}" size="3"></label></div>
        ${m.dias ? `<div class="np-dias" role="group" aria-label="Dias da semana">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="dia-chk"><input type="checkbox" value="${d}" ${diasSel.has(d) ? "checked" : ""}> ${SEMANA[d].slice(0, 3)}</label>`).join("")}</div>
        <p class="dica">Só existe nos dias marcados: nos outros não aparece vaga nem furo. Quem cobre normalmente é do efetivo semanal (Padrões › Semanal).</p>` : ""}`}
      <label>Área / complemento <input id="np-sub" placeholder="opcional" value="${esc(m.sub || "")}"></label>
      ${ui.view === "quadro" ? `<label class="toggle"><input type="checkbox" id="np-so"> Só em ${ddmm(ui.dia)} (extra deste dia, não entra no padrão)</label>` : ""}
      ${ref || m.dias ? "" : escolhaPadrao()}
      <button class="btn pri" data-act="posto-criar">Criar</button></div>`;
}
function popNovo(s) {
  const sec = s.secao || data.secoes[0]?.id;
  return `${cabPop("Adicionar", "Posto, viatura, moto, seção ou grupamento")}<div class="pop-corpo">
    ${blocoNovoPosto(sec, s)}
    <div class="bloco"><b>Seção ou grupamento</b>
      <div class="linha"><label class="cresce">Nome <input id="ns-nome" placeholder="ex.: GOC"></label></div>
      <label class="toggle"><input type="checkbox" id="ns-grupo"> É um grupamento (motos, GOC…): só aparece quando tem GM escalado</label>
      <button class="btn" data-act="secao-criar">Criar seção</button></div></div>`;
}
// complemento (área / finalidade) do posto naquele dia: o do dia, se houver, senão o do cadastro
const subNoDia = (p, cd) => { const a = cd?.ajustesPosto?.get(p.id)?.area; return a ? a.sub : p.sub || ""; };
// O local criado por uma inscrição só aparece nos dias em que tem vaga aberta ou alguém escalado
let cacheUso = {};
function usoInscricao() {
  if (cacheUso.d === data && cacheUso.v === data._versao && cacheUso.o === data.ocorrencias) return cacheUso.m;
  const secs = new Set((data.inscricoes || []).map((x) => x.secao).filter(Boolean)), m = new Map(data.postos.filter((p) => secs.has(p.secao) && !Object.values(p.vagas || {}).some(Boolean)).map((p) => [p.id, new Set()]));
  for (const x of inscPaginas()) for (const v of x.vagas || []) m.get(v.posto)?.add(v.dia);
  for (const o of m.size ? data.ocorrencias : []) if (o.posto && m.has(o.posto)) diasDe(o, m.get(o.posto));
  cacheUso = { d: data, v: data._versao, o: data.ocorrencias, m, secs }; return m;
}
const postoDoDia = (p, dia) => { if (!postoAtivoEm(p, dia)) return false; const u = usoInscricao().get(p.id); return !u || u.has(dia); };
const opNoDia = (s, dia) => !s.operacao || (s.operacao.de <= dia && dia <= s.operacao.ate && (usoInscricao(), !cacheUso.secs.has(s.id) || data.postos.some((p) => p.secao === s.id && postoDoDia(p, dia))));
const textoOp = (o) => `${o.local ? `${o.local} · ` : ""}${o.de === o.ate ? ddmm(o.de) : `${ddmm(o.de)} a ${ddmm(o.ate)}`} · ${o.ini}–${o.fim}`;
// ---------- BUSCAR GM ----------
// Onde o GM está no dia (ou por que não está), o padrão dele, horas e folgas do mês
function popBuscaGm(s) {
  return `${cabPop("Buscar", `${SEMANA[diaSemana(ui.dia)]} ${ddmm(ui.dia)}`)}<div class="pop-corpo">
    <input id="bg-in" class="bg-in" placeholder="${podeView("quadro") ? "Nome do GM, posto ou viatura" : "Nome do GM"}" aria-label="Buscar" autocomplete="off" value="${esc(s.q || "")}">
    <div id="bg-res">${resultadosBuscaGm(s.q || "", s.gm)}</div></div>`;
}
function resultadosBuscaGm(q, gmSel) {
  if (gmSel) return cartaoBuscaGm(gmPorId(gmSel));
  const n = norm(q.trim()); if (!n) return `<p class="meta">Mostra onde ele está escalado hoje, ou a situação dele (folga, férias, à disposição…), o padrão e as horas do mês.</p>`;
  const lista = data.gms.filter((g) => norm(g.nome).includes(n)).sort((a, b) => norm(b.nome).startsWith(n) - norm(a.nome).startsWith(n) || a.nome.localeCompare(b.nome)).slice(0, 8);
  const cd = calcularDia(data, ui.dia), ps = !podeView("quadro") || n.length < 2 ? [] : data.postos.filter((p) => postoAtivoEm(p, ui.dia) && norm(`${nomeNoDia(p, cd)} ${subNoDia(p, cd)}`).includes(n)).sort((a, b) => norm(nomeNoDia(b, cd)).startsWith(n) - norm(nomeNoDia(a, cd)).startsWith(n)).slice(0, 6);
  if (lista.length === 1 && !ps.length) return cartaoBuscaGm(lista[0]);
  const lp = ps.length ? `<p class="rot">Postos e viaturas</p><ul class="bg-lista">${ps.map((p) => { const g = [...new Set(cd.designacoes.filter((d) => d.posto === p.id).map((d) => nomeGm(d.gm)))]; return `<li><button class="pessoa" data-act="bg-posto" data-posto="${p.id}"><b>${esc(nomeNoDia(p, cd))}</b><small>${esc([subNoDia(p, cd), g.length ? g.join(", ") : "ninguém hoje"].filter(Boolean).join(" · "))}</small></button></li>`; }).join("")}</ul>` : "";
  if (lp) return `${lista.length ? `<ul class="bg-lista">${lista.map((g) => `<li><button class="pessoa" data-act="bg-escolher" data-gm="${g.id}"><b>${esc(g.nome)}</b><small>${esc(situacaoCurta(g, ui.dia))}</small></button></li>`).join("")}</ul>` : ""}${lp}`;
  return lista.length ? `<ul class="bg-lista">${lista.map((g) => `<li><button class="pessoa" data-act="bg-escolher" data-gm="${g.id}"><b>${esc(g.nome)}</b><small>${esc(situacaoCurta(g, ui.dia))}</small></button></li>`).join("")}</ul>` : `<p class="meta">Nenhum GM com esse nome.</p>`;
}
function situacaoCurta(g, dia) {
  if (g.ativo === false) return "desativado";
  const cd = calcularDia(data, dia), des = cd.designacoes.filter((d) => d.gm === g.id), af = cd.afastados.find((a) => a.gm === g.id);
  if (des.length) return des.map((d) => `${d.posto ? postoPorId(d.posto)?.nome : "À disposição"} ${fmtHm(d.ini)}–${fmtHm(d.fim)}${d.nat === "he" && !d.fixa ? " (HE)" : d.nat === "bh" ? " (BH+)" : ""}`).join(" · ");
  if (af) return TIPOS[af.tipo] || af.tipo;
  return "não trabalha neste dia";
}
function cartaoBuscaGm(g) {
  if (!g) return "";
  const dia = ui.dia, cd = calcularDia(data, dia), v = vigente(g, dia), eq = equipe(v.equipe), p = v.lotacao?.posto && postoPorId(v.lotacao.posto);
  const des = cd.designacoes.filter((d) => d.gm === g.id), af = cd.afastados.find((a) => a.gm === g.id);
  const longo = !af && data.ocorrencias.find((o) => o.gm === g.id && LONGOS.includes(o.tipo) && o.de <= dia && dia <= (o.ate || o.de));
  let prox = ""; if (!des.length && !af && !longo && g.ativo !== false) for (let k = 1; k <= 7; k++) { const d2 = somaDias(dia, k); if (trabalhaNoDia(data, g, d2)) { prox = `${SEMANA[diaSemana(d2)].toLowerCase()} ${ddmm(d2)}`; break; } }
  const m = mesDe(dia), folgas = data.ocorrencias.filter((o) => o.tipo === "FOLGA" && o.gm === g.id && o.de.startsWith(m)).map((o) => ddmm(o.de));
  const sv = soVer();
  const nomeAf = (t) => sv && ["ATESTADO", "LICENCA"].includes(t) ? "Afastado" : TIPOS[t] || t;
  const situ = g.ativo === false ? `<span class="tag furo">desativado</span>`
    : des.length ? des.map((d) => `<div class="bg-onde"><b>${esc(d.posto ? postoPorId(d.posto)?.nome : "À disposição")}</b> <span class="hr">${fmtHm(d.ini)}–${fmtHm(d.fim)}</span>${d.nat === "he" && !d.fixa ? ` <span class="tag he">HE</span>` : d.nat === "bh" ? ` <span class="tag bh">BH+</span>` : d.fixa ? ` <span class="tag he">HE fixa</span>` : ""}${d.remanejado ? ` <span class="tag rem">remanejado</span>` : ""}${d.funcao ? ` <small class="meta">${esc(d.funcao)}</small>` : ""}</div>`).join("") + (af?.trabalha ? `<p class="dica">${esc(TIPOS[af.tipo])} lançada neste dia: trabalha por fora.</p>` : "")
    : af ? `<div class="bg-onde fora"><b>${esc(nomeAf(af.tipo))}</b>${af.oc?.ate && af.oc.ate !== af.oc.de ? ` até ${ddmm(af.oc.ate)}` : ""}${af.tipo === "TROCA" ? ` · coberto por ${esc(nomeGm(af.oc.substituto))}` : ""}</div>`
    : longo ? `<div class="bg-onde fora"><b>${esc(nomeAf(longo.tipo))}</b> até ${ddmm(longo.ate || longo.de)}</div>`
    : `<div class="bg-onde fora">Não trabalha neste dia${prox ? ` · próximo serviço: <b>${prox}</b>` : ""}</div>`;
  return `<div class="bg-card"><div class="bg-cab"><b class="bg-nome">${esc(g.nome)}</b>${sv ? "" : seloHE(minHE(g.id, dia))}</div>
    ${situ}
    <dl class="bg-dl"><dt>Padrão</dt><dd>${eq ? esc(rotuloEquipe(eq, dia)) : "<b class='ruim'>sem escala</b>"}</dd>
      <dt>Posto</dt><dd>${p ? `${esc(p.nome)}${p.ativo === false ? " <b class='ruim'>(excluído)</b>" : ""}` : "<b class='ruim'>sem posto</b>"}${v.lotacao?.funcao ? ` · ${esc(v.lotacao.funcao)}` : ""}</dd>
      <dt>Horário</dt><dd>${esc(textoHorario(v.lotacao?.segmentos))}</dd>
      ${cd.partes.filter((x) => x.gm === g.id).map((x) => `<dt>${nomeTipo(x.oc)}</dt><dd>${horaParte(x.oc)}${motivoParte(x.oc) ? ` · ${motivoParte(x.oc)}` : ""}</dd>`).join("")}<dt>Folgas em ${MESES[Number(m.slice(5)) - 1]}</dt><dd>${folgas.length ? folgas.join(", ") : "nenhuma"}</dd>
      ${g.grupos?.length ? `<dt>Habilitações</dt><dd>${esc(g.grupos.join(", "))}</dd>` : ""}${g.cnh ? `<dt>CNH</dt><dd>${esc(g.cnh)}</dd>` : ""}${g.obs && !sv ? `<dt>Obs.</dt><dd>${esc(g.obs)}</dd>` : ""}</dl>${somenteLeitura() ? "" : blocoChamados(g.id)}
    <div class="linha">${des.some((d) => d.posto) ? `<button class="btn pri" data-act="bg-mostrar" data-gm="${g.id}">${somenteLeitura() ? "Mostrar na escala" : "Mostrar no quadro"}</button>` : ""}
      <button class="btn" data-act="abrir-ficha" data-gm="${g.id}">Ficha</button><button class="btn" data-act="bg-lotacao" data-gm="${g.id}">Lotação e horário…</button><button class="link" data-act="bg-limpar">outro GM</button></div></div>`;
}
function destacarGm(gm) {
  setTimeout(() => {
    const el = document.querySelector(`button.chip[data-des] .nm`) && [...document.querySelectorAll("table.quadro button.chip[data-des], .inteira button.chip[data-des]")].find((c) => ui.desMap.get(c.dataset.des)?.gm === gm)
      || [...document.querySelectorAll(`.pgm[data-gm="${gm}"]`)][0];
    if (!el) { toast(`${nomeGm(gm)} não aparece nesta tela.`); return; }
    el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("piscar"); setTimeout(() => el.classList.remove("piscar"), 2400);
  }, 60);
}
// "SEG A SEX" e afins só aparecem nos dias em que o posto funciona (no fim de semana confundiria)
const obsNoDia = (p) => { const ds = diaSemana(ui.dia);
  if (!p.obs || (p.dias && !p.dias.includes(ds)) || (/SEG\.?\s*(A|À|-)\s*SEX/i.test(p.obs) && (ds === 0 || ds === 6))) return "";
  return p.obs; };
function nomeNoDia(p, cd) {
  const pre = cd?.ajustesPosto?.get(p.id)?.prefixo;
  return pre ? `${/^NOITE /.test(p.nome) && !/^NOITE /.test(pre.nome) ? "NOITE " : ""}${pre.nome}` : p.nome; // troca de viatura: só o nome novo
}
// viaturas da frota para trocar neste dia: livres (QAP), em uso na escala, em FA / reservadas
function frotaParaTroca(p, cd) {
  const atual = numeroDe(nomeNoDia(p, cd)), moto = p.tipo === "moto";
  const emFA = new Set(cd.fa.filter((o) => o.tipo === "FA").map((o) => numeroDe(nomeNoDia(postoPorId(o.posto) || {}, cd))));
  const livres = viaturasLivres(p, cd), idsLivres = new Set(livres.map((v) => v.id));
  const outras = (data.frota || []).filter((v) => ehMoto(v.modelo) === moto && String(v.prefixo) !== atual && !idsLivres.has(v.id))
    .sort((a, b) => String(a.prefixo).localeCompare(String(b.prefixo)));
  const fora = [], uso = [];
  for (const v of outras) {
    const r = reservaDe(v, ui.dia);
    if (r) fora.push({ v, cls: "res", txt: `reservada${r.motivo ? ": " + r.motivo : ""}` });
    else if (v.situacao !== "QAP" || emFA.has(String(v.prefixo))) fora.push({ v, cls: "fa", txt: v.situacao === "FAP" ? "FA permanente" : "em manutenção (FA)" });
    else uso.push({ v, cls: "uso", txt: `na escala: ${guarnicaoNaEscala(v.prefixo, cd) || "em uso"}` });
  }
  return { livres, fora, uso };
}
// áreas / zonas já usadas nas viaturas (para escolher com um clique)
function zonasConhecidas(p) {
  const vtr = ehViatura(p);
  const subs = [...data.postos.filter((x) => x.ativo !== false && ehViatura(x) === vtr).map((x) => x.sub),
    ...data.ocorrencias.filter((o) => o.tipo === "AREA").map((o) => o.sub)];
  return [...new Set(subs.map((x) => String(x || "").trim().toUpperCase()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
function popPosto(s) {
  const p = postoPorId(s.posto), cd = calcularDia(data, ui.dia);
  const aj = cd.ajustesPosto.get(p.id) || {}, fa = cd.fa.find((o) => o.posto === p.id), vtr = ehViatura(p);
  // o cadastro (o que vale para todos os dias) só se mexe na tela Padrões
  const cadastro = ui.view === "padroes" || s.aba === "sempre";
  let corpo;
  if (!cadastro) {
    const fv = vtr && viaturaNaFrota(numeroDe(nomeNoDia(p, cd)));
    const chipV = (v, cls, txt, act) => `<${act ? "button" : "span"} class="chip-vtr ${cls}" ${act ? `data-act="pp-usar" data-pref="${esc(v.prefixo)}"` : ""} title="${esc(txt)}"><b>${esc(v.prefixo)}</b> <span>${esc(v.modelo || "")}</span>${act ? "" : `<i>${esc(txt)}</i>`}</${act ? "button" : "span"}>`;
    corpo = `${fa ? `<p class="estado">${fa.tipo === "FA" ? "Viatura em manutenção (FA)" : "Posto fechado"} ${fa.ate && fa.ate !== fa.de ? `de ${ddmm(fa.de)} até ${ddmm(fa.ate)}` : "neste dia"}</p>
        <div class="linha"><button class="btn pri" data-act="posto-reabrir" data-oc="${fa.id}">Voltar a funcionar a partir de ${ddmm(ui.dia)}</button>
        <button class="btn" data-act="posto-ocultar" data-oc="${fa.id}">${fa.oculto ? "Mostrar de novo na escala e na folha" : "Ocultar da escala e da folha"}</button></div>`
      : !vtr ? `<div class="bloco"><b>Fechar o posto</b>
        <div class="linha"><label>Até <input type="date" id="pp-ate" value="${ui.dia}" min="${ui.dia}"></label>
        <button class="btn perigo-leve" data-act="posto-fechar" data-tipo="FECHADO">Fechar</button></div>
        <label class="toggle"><input type="checkbox" id="pp-ocultar"> Ocultar da escala e da folha enquanto estiver fechado</label>
        <p class="dica">Quem está aqui vai para <b>À disposição</b>.</p></div>` : ""}
      ${vtr && !fa ? `<div class="bloco"><b>Trocar a viatura neste dia</b>
        ${fv && fv.situacao !== "QAP" ? `<p class="estado fa-aviso">A logística marcou a ${esc(fv.prefixo)} como <b>${fv.situacao === "FAP" ? "FA permanente" : "FA"}</b>. Escolha outra abaixo.</p>` : ""}
        ${(() => { if (!(data.frota || []).length) return `<p class="dica">Cadastre a frota na aba Viaturas para ver aqui as disponíveis.</p>`;
          const { livres, fora, uso } = frotaParaTroca(p, cd);
          return `<p class="vtr-cat qap">Disponíveis (QAP) <small>${livres.length}</small></p>
          <div class="vtr-livres">${livres.length ? livres.map((v) => chipV(v, "", `${v.modelo || ""}${v.finalidade ? " · " + v.finalidade : ""}`, true)).join("") : `<span class="meta">Nenhuma viatura livre hoje.</span>`}</div>
          ${fora.length ? `<details class="vtr-uso"><summary>Em FA ou reservadas <small>${fora.length}</small></summary><div class="vtr-livres">${fora.map((x) => chipV(x.v, x.cls, x.txt)).join("")}</div></details>` : ""}
          ${uso.length ? `<details class="vtr-uso"><summary>Já em uso na escala hoje <small>${uso.length}</small></summary><div class="vtr-livres">${uso.map((x) => chipV(x.v, x.cls, x.txt)).join("")}</div></details>` : ""}`; })()}
        <div class="linha"><input id="pp-prefixo" inputmode="numeric" aria-label="Outro número de viatura" placeholder="outro nº, ex.: 1290" value="${esc(aj.prefixo ? aj.prefixo.nome.replace(/^\D+/, "") : "")}" size="14">
        <button class="btn" data-act="posto-prefixo">Usar</button>${aj.prefixo ? `<button class="link" data-act="posto-prefixo-reset" data-oc="${aj.prefixo.id}">Voltar à ${esc(p.nome)}</button>` : ""}</div></div>` : ""}
      ${!fa ? `<div class="bloco"><b>${vtr ? "Área / zona" : "Complemento"} neste dia</b>
        ${(() => { const zs = zonasConhecidas(p), cur = subNoDia(p, cd).toUpperCase(); return zs.length ? `<div class="zonas">${zs.slice(0, 30).map((z) => `<button class="zona ${z === cur ? "on" : ""}" data-act="pp-zona" data-z="${esc(z)}" aria-pressed="${z === cur}">${esc(z)}</button>`).join("")}</div>` : ""; })()}
        <div class="linha"><label class="cresce"><input id="pp-area" value="${esc(subNoDia(p, cd))}" placeholder="ou escreva: CANUDOS 2 · OPERAÇÃO VERÃO"></label>
        <button class="btn" data-act="posto-area">Usar</button>${aj.area ? `<button class="link" data-act="posto-prefixo-reset" data-oc="${aj.area.id}">Voltar ao normal (${esc(p.sub || "vazio")})</button>` : ""}</div>
        <p class="dica">Vale só para ${ddmm(ui.dia)}. Para pôr mais um GM, use o <b>+</b> na célula; para dispensar uma vaga, botão direito nela › <b>Deixar sem GM</b>.</p></div>` : ""}
      ${aj.vagas ? `<p class="dica">Vagas mudadas neste dia (${aj.vagas.obs === "vaga dispensada" ? "vaga dispensada" : "outra quantidade"}). <button class="link" data-act="posto-vagas-reset" data-oc="${aj.vagas.id}">Voltar ao normal</button></p>` : ""}`;
  } else {
    const idxs = data.postos.map((x, i) => [x, i]).filter(([x]) => x.secao === p.secao);
    const pos = idxs.findIndex(([x]) => x === p);
    corpo = `<div class="form-pop"><label>Nome <input id="ps-nome" value="${esc(p.nome)}"></label>
      <label>${ehViatura(p) ? "Zona / área" : "Complemento"} <input id="ps-sub" value="${esc(p.sub || "")}" placeholder="opcional"></label>
      <div class="linha"><label>Tipo <select id="ps-tipo">${[["posto", "Posto fixo"], ["vtr", "Viatura"], ["moto", "Moto"], ["reserva", "Reserva técnica"]].map(([v, l]) => `<option value="${v}" ${(p.tipo || "posto") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Funciona <select id="ps-dias"><option value="">todos os dias</option><option value="util" ${p.dias ? "selected" : ""}>seg a sex</option></select></label></div>
      <label>Seção <select id="ps-secao">${data.secoes.map((x) => `<option value="${x.id}" ${x.id === p.secao ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}</select></label>
      <div class="ps-habs"><b>Habilitação</b> <span>${esc(habsDoPosto(data, p.id).map((h) => `${h.nome} (${h.so ? "só quem tem" : "preferência"})`).join(", ") || "não precisa")}</span> <button class="link" data-act="hab-ir">mudar</button></div>
      <b>Quantos GMs por turno</b>${stepper("ps-v", p.vagas)}
      ${p.tipo === "vtr" ? `<label class="toggle"><input type="checkbox" id="ps-umgm" ${podeUmGm(p) ? "checked" : ""}> Pode andar com 1 GM (logística). Desmarcado, a viatura sempre pede dois</label>` : ""}
      <label class="toggle"><input type="checkbox" id="ps-rondas" ${p.rondas ? "checked" : ""}> Quando ninguém estiver aqui, mostrar "VTR/RONDAS FREQUENTES"</label>
      <label class="toggle"><input type="checkbox" id="ps-cargo" ${cargoProprio(p) ? "checked" : ""}> Outro cargo (ex.: operadores do videomonitoramento): quem é lotado aqui só faz HE aqui</label>
      <div class="pop-acoes"><button class="btn pri grande" data-act="posto-salvar">Salvar</button>
        <button class="btn" data-act="posto-mover" data-d="-1" ${pos <= 0 ? "disabled" : ""}>↑ Subir</button><button class="btn" data-act="posto-mover" data-d="1" ${pos >= idxs.length - 1 ? "disabled" : ""}>↓ Descer</button></div>
      <p class="dica">Vale para todos os dias (padrões).</p>
      ${s.confirmarDesativar ? `<button class="btn perigo" data-act="posto-desativar-ok">Confirmar: desativar ${esc(p.nome)}</button><p class="dica">Quem for lotado aqui aparece em À disposição até ser remanejado. Dá para reativar na seção.</p>`
        : `<button class="link perigo-txt" data-act="posto-desativar">Desativar este ${ehViatura(p) ? "viatura" : "posto"}</button>`}</div>`;
  }
  return `${cabPop(esc(nomeNoDia(p, cd)), esc(cadastro ? p.sub || "" : subNoDia(p, cd)))}<div class="pop-corpo">${corpo}</div>`;
}
function popSecao(s) {
  const sec = data.secoes.find((x) => x.id === s.secao);
  const i = data.secoes.indexOf(sec);
  const inativos = data.postos.filter((p) => p.secao === sec.id && p.ativo === false);
  return `${cabPop(esc(sec.nome), "Seção da escala")}<div class="pop-corpo">
    <div class="bloco"><div class="linha"><label>Nome <input id="sc-nome" value="${esc(sec.nome)}"></label><button class="btn" data-act="secao-salvar">Salvar</button></div>
      <div class="linha"><button class="btn" data-act="secao-mover" data-d="-1" ${i === 0 ? "disabled" : ""}>↑ Subir seção</button><button class="btn" data-act="secao-mover" data-d="1" ${i === data.secoes.length - 1 ? "disabled" : ""}>↓ Descer seção</button></div></div>
    ${blocoNovoPosto(sec.id, s)}
    <div class="bloco"><label class="toggle"><input type="checkbox" id="sc-grupo" ${sec.grupamento ? "checked" : ""}> Destacar como grupamento (motos, GOC…)</label></div>
    <div class="bloco ${s.excluir ? "realce" : ""}"><b>Excluir seção</b>${(() => { const ps = data.postos.filter((p) => p.secao === sec.id); return ps.length
      ? `<p class="dica">Tem ${ps.length} posto(s). Eles vão para outra seção:</p><div class="linha"><select id="sc-destino">${data.secoes.filter((x) => x.id !== sec.id).map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join("")}</select><button class="btn perigo-leve" data-act="secao-excluir">Mover postos e excluir</button></div>`
      : `<div><button class="btn perigo-leve" data-act="secao-excluir">Excluir esta seção</button></div>`; })()}</div>
    <div class="bloco"><b>Nova seção logo abaixo</b><div class="linha"><label>Nome <input id="ns-nome" placeholder="ex.: GOC"></label><button class="btn" data-act="secao-criar">Criar seção</button></div></div>
    ${inativos.length ? `<div class="bloco"><b>Desativados</b><ul class="lista-oc">${inativos.map((p) => `<li><span>${esc(p.nome)}</span><button class="link" data-act="posto-reativar" data-posto="${p.id}">Reativar</button></li>`).join("")}</ul></div>` : ""}</div>`;
}
function encerrarEm(oc, dia) {
  // termina um lançamento com período no dia anterior; se começava neste dia, apaga
  if (oc.de >= dia) data.ocorrencias = data.ocorrencias.filter((o) => o !== oc);
  else oc.ate = somaDias(dia, -1);
}

// ---------- CARTÃO DO GM (um clique no nome abre tudo) ----------
const REQ_DE_TIPO = { HE: "HE", BH_MAIS: "BH", BH_COMP: "BH", TROCA: "TROCA", FOLGA: "FOLGA", FALTA: "OUTRO", FERIAS: "FERIAS", LICENCA: "AFAST", ATESTADO: "AFAST", CURSO: "OUTRO", DISPENSA: "OUTRO", PARTE: "OUTRO" };
// O que um REQ significa: cadastro de requerimentos ou, na falta dele, o tipo do lançamento onde já foi usado.
function sentidoReq(req) {
  if (!req) return null;
  const cad = data.requerimentos?.[req];
  if (cad) return cad.tipo;
  const o = data.ocorrencias.find((x) => x.req === req && REQ_DE_TIPO[x.tipo]);
  return o ? REQ_DE_TIPO[o.tipo] : null;
}
const usosReq = (req) => data.ocorrencias.filter((o) => o.req === req).length;
function valoresCartao(d) {
  const ehHE = ehHeLancada(d);
  const oc = ehHE ? data.ocorrencias.find((x) => x.id === d.origem) : d.ajuste ? data.ocorrencias.find((x) => x.id === d.ajuste) : d.remanej ? data.ocorrencias.find((x) => x.id === d.remanej) : null;
  const troca = d.nat === "troca" ? data.ocorrencias.find((x) => x.id === d.origem) : null;
  return {
    ...(d.partido && !ehHE ? { ini: fmtHm(d.ini), fim: fmtHm(d.fim) } : { ini: oc?.ini || fmtHm(d.ini), fim: oc?.fim || fmtHm(d.fim) }),
    req: oc?.req || (d.fixa ? "" : troca?.req || d.req || ""), obs: oc?.obs && !(d.remanej && !d.ajuste && OBS_AUTO_REMANEJ.has(oc.obs)) ? oc.obs : d.obs || "",
  };
}
function popCard(s) {
  const d = s.des, g = gmPorId(d.gm), v = valoresCartao(d), per = periodoDe(d.ini);
  const papel = d.fixa ? "HE fixa da escala semanal" : ehHeLancada(d) ? (d.nat === "bh" ? "Banco de horas (crédito)" : "Hora extra") : d.nat === "troca" ? `Troca: no lugar de ${nomeGm(d.titular)}` : d.remanejado ? "Remanejado" : d.posto === null ? "À disposição" : "";
  const sent = sentidoReq(v.req);
  return `${cabPop(esc(g.nome), `${esc(postoPorId(d.posto)?.nome || "À disposição")}${d.funcao ? " · " + esc(d.funcao) : ""}${papel ? " · " + esc(papel) : ""}`)}
  <div class="pop-corpo">${contaComo(d)}
    <div class="campo"><span class="rot">Horário</span>
      <div class="linha grande"><label>Entra <input type="time" id="p-ini" value="${v.ini}"></label><label>Sai <input type="time" id="p-fim" value="${v.fim}"></label></div>
      <div class="presets">${PRESETS[per].slice(0, 3).map(([a, b]) => `<button class="opt" data-act="pop-preset" data-ini="${a}" data-fim="${b}">${a}–${b}</button>`).join("")}</div></div>
    <div class="campo"><label class="rot" for="c-req">REQ</label>
      <div class="linha"><input id="c-req" value="${esc(v.req)}" inputmode="numeric" placeholder="nº do requerimento" size="12">
      <span id="c-req-sent" class="sentido">${sent ? esc(TIPOS_REQ[sent]) : ""}</span></div>
      <label id="c-req-tipo-l" class="rot-sub" ${v.req && !sent ? "" : "hidden"}>Esse REQ é de quê? <select id="c-req-tipo"><option value="">escolha…</option>${Object.entries(TIPOS_REQ).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label></div>
    <div class="campo"><label class="rot" for="c-obs">Observação</label>
      <input id="c-obs" value="${esc(v.obs)}" placeholder="ex.: saiu às 17h para consulta"></div>
    <p id="p-prev" class="previa"></p>
    <div class="pop-acoes"><button class="btn pri grande" data-act="card-salvar">Salvar</button><button class="btn" data-act="pop-fechar">Cancelar</button></div>
    <p class="links-pop">${secaoOperacao(data, d.posto) ? `<button class="link" data-act="op-papel-outro" data-secao="${postoPorId(d.posto).secao}" data-gm="${d.gm}">Papel na operação${papelOp(d.gm, d.posto) ? `: ${esc(papelOp(d.gm, d.posto).toLowerCase())}` : ""}</button> · ` : ""}<button class="link" data-act="card-trocar">Trocar o GM</button> · <button class="link" data-act="card-tirar">${ehHeLancada(d) ? "Remover esta hora extra" : "Tirar do dia"}</button> · <button class="link" data-act="card-mais">Mais…</button>${v.req && usosReq(v.req) ? ` · <button class="link" data-act="ver-req" data-req="${esc(v.req)}">Ver tudo do REQ ${esc(v.req)}</button>` : ""}</p>
  </div>`;
}
// Explica, antes de salvar, o que a mudança vai gerar
function previaHora() {
  const d = ui.pop?.des, el = $("#p-prev");
  if (!d || !el) return;
  const ini = $("#p-ini").value, fim = $("#p-fim").value;
  const req = $("#c-req")?.value.trim() || "";
  const tipoReq = sentidoReq(req) || $("#c-req-tipo")?.value || "";
  const sentEl = $("#c-req-sent"), tipoL = $("#c-req-tipo-l");
  if (sentEl) sentEl.textContent = sentidoReq(req) ? TIPOS_REQ[sentidoReq(req)] : "";
  if (tipoL) tipoL.hidden = !req || !!sentidoReq(req);
  if (!ini || !fim) { el.textContent = "Informe a entrada e a saída."; return; }
  const [a, b] = intervalo(ini, fim);
  if (ehHeLancada(d) || d.fixa) { el.innerHTML = `${d.nat === "bh" ? "Banco de horas" : "Hora extra"} de <b>${fmtHoras(b - a)}</b>.`; return; }
  const [a0, b0] = (d.alvo || `${d.ini}-${d.fim}`).split("-").map(Number);
  const normal = sobrepoe(a, b, a0, b0), extra = b - a - normal, falta = b0 - a0 - normal;
  if (!extra && !falta) { el.innerHTML = `Horário normal (${fmtHm(a0)}–${fmtHm(b0)}).`; return; }
  el.innerHTML = (extra > 0 ? `<span class="he-txt">+ ${fmtHoras(extra)} de hora extra (lançada sozinha)</span>` : "") +
    (falta > 0 ? `${extra > 0 ? "<br>" : ""}${tipoReq === "BH" ? `<span class="bh-txt">${fmtHoras(falta)} descontadas do banco de horas</span>` : `${fmtHoras(falta)} a menos que o normal. <span class="meta">Se for compensação, informe o REQ de banco de horas.</span>`}` : "");
}
function popTirar(s) {
  const d = s.des, T = esc(nomeGm(d.gm));
  const op = (m, t) => `<button class="pessoa motivo" data-act="tirar-motivo" data-m="${m}"><b>${t}</b></button>`;
  return `${cabPop(`Tirar ${T} deste dia`, "O que aconteceu?")}<div class="pop-corpo"><div class="motivos">
    ${op("FOLGA", "Folga")}${op("FALTA", "Faltou")}${op("ATESTADO", "Atestado")}${op("DISPENSA", "Dispensa")}${op("BH_COMP", "Compensação de banco de horas")}</div>
    <label class="toggle"><input type="checkbox" id="tr-dispensa"> Não precisa cobrir: diminuir a vaga só em ${ddmm(ui.dia)}</label>
    <p class="dica">Sem marcar, a vaga fica aberta como furo, para cobrir em seguida.</p><button class="link" data-act="card-voltar">← voltar</button></div>`;
}
function popInsp(s) {
  const eq = equipe(s.equipe), cd = calcularDia(data, ui.dia), atual = cd.inspetores.get(eq.id) || eq.inspetor || "";
  return `${cabPop(`Inspetor ${eq.periodo === "noite" ? "da noite" : "do dia"}`, `${SEMANA[diaSemana(ui.dia)].toLowerCase()} ${ddmm(ui.dia)}`)}<div class="pop-corpo">
    <label class="campo"><span class="rot">Nome</span><input id="in-nome" value="${esc(atual)}"></label>
    <div class="pop-acoes"><button class="btn pri" data-act="insp-salvar" data-escopo="dia">Salvar só em ${ddmm(ui.dia)}</button>${ui.view === "padroes" ? `<button class="btn" data-act="insp-salvar" data-escopo="sempre">Sempre nesta equipe</button>` : ""}</div></div>`;
}

// ---------- MODO SERVIDOR (dados no banco da Cloudflare) ----------
// Sem servidor, tudo fica no navegador (localStorage). Com servidor, cada alteração vira um
// comando enviado com a revisão que a tela conhece; se outra pessoa salvou antes, recarrega.
const SERVIDOR = typeof window !== "undefined" ? window.ESCALA_SERVIDOR : null;

// ---------- PERFIS DE ACESSO ----------
// Escalante: tudo. Inspetor: vê a escala de qualquer dia. Logística: edita as viaturas e vê a escala.
// Reserva de armamento: só vê a escala. Reserva de armamento e sala de operações: só veem a escala.
// O servidor também confere: quem só visualiza não consegue gravar, e não recebe controle de HE nem requerimentos.
const PERFIS = {
  escalante: { nome: "Escalante", views: null, edita: "tudo" },
  // quem só visualiza vê a escala dos dias já finalizados: 15 dias para trás e todos os que houver daqui em diante.
  // "modo" é como a tela abre para cada setor; qualquer um pode trocar de modo.
  inspetor: { nome: "Inspetor de serviço", views: ["ver", "g2", "folha"], edita: "", passado: 15, modo: "posto" },
  sala: { nome: "Sala de operações", views: ["ver", "g2", "folha"], edita: "", passado: 15, modo: "posto" },
  logistica: { nome: "Logística", views: ["frota", "g2", "ver", "folha"], edita: "frota", passado: 15, modo: "vtr" },
  reserva: { nome: "Reserva de armamento", views: ["ver", "g2", "folha"], edita: "", passado: 15, modo: "posto" },
};
const lerPref = (k, def) => { try { return localStorage.getItem(k) || def; } catch { return def; } };
const gravarPref = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };
const modoFolha = () => ["quadro", "padroes", "ver"].includes(ui.view); // quadro e padrões têm o visual da folha impressa
function zoomFolha() { if (ui.zoom == null) { ui.zoom = Number(lerPref(celular() ? "escala-zoom-cel" : "escala-zoom", "")) || 1; } return ui.zoom; }
// ---------- LAYOUT DE PLANILHA (modo folha): menus de texto no alto e as telas em abas no rodapé ----------
const planilha = () => !(SERVIDOR && (!ui.pronto || ui.vazio));
const TELAS = [["ver", "Escala"], ["pendencias", "Resumo"], ["quadro", "Quadro"], ["padroes", "Padrões"], ["lancamentos", "Lançamentos"], ["mes", "Horas extras"], ["inscricoes", "Inscrições"], ["g2", "G2"], ["folha", "Folha impressa"], ["frota", "Viaturas"]];
const DO_QUADRO = new Set(["fin-abrir", "fin-reabrir", "rst-abrir", "auto", "ir-hoje", "op-nova", "rv-abrir", "mu-abrir", "ps-abrir", "inteira"]);
function desenharPlanilha() {
  const on = planilha(), mb = $("#menubar"), rd = $("#rodape");
  document.body.classList.toggle("planilha", on);
  const raiz = document.documentElement;
  if (on && !ui.temaClaro) { ui.temaAntes = raiz.dataset.theme || ""; ui.temaClaro = true; raiz.dataset.theme = "light"; }
  else if (!on && ui.temaClaro) { ui.temaClaro = false; if (ui.temaAntes) raiz.dataset.theme = ui.temaAntes; else delete raiz.dataset.theme; }
  if (!mb || !rd) return;
  mb.innerHTML = on ? MENUS.filter(([k]) => itensMenuTopo(k).length).map(([k, t]) => `<button class="mb-btn" data-act="mb-abrir" data-m="${k}" aria-haspopup="menu">${t}</button>`).join("") : "";
  rd.hidden = !on;
  rd.innerHTML = on ? `<nav class="sf-abas" aria-label="Telas">${htmlAbas()}</nav>${numerosRodape()}${["quadro", "padroes", "ver"].includes(ui.view) ? `${ui.view === "quadro" && podeInteira() ? `<button class="sf-item sf-int ${modoInteira() ? "on" : ""}" data-act="inteira" aria-pressed="${modoInteira()}" title="Mostrar a escala do dia toda na tela, sem descer a página">⛶ ${modoInteira() ? "Voltar à folha" : "Página inteira"}</button>` : ""}<span class="sf-zoom" ${modoInteira() ? "hidden" : ""}><button data-act="zoom" data-d="-1" aria-label="Diminuir zoom">−</button><span>${Math.round(zoomFolha() * 100)}%</span><button data-act="zoom" data-d="1" aria-label="Aumentar zoom">+</button></span>` : ""}<span class="sf-sync ${srv.estado}" id="sf-sync">${SERVIDOR ? ({ ok: "✓ Salvo", salvando: "Salvando…", erro: "Sem conexão" }[srv.estado] || "") : ""}</span>` : "";
}
// No celular cabem quatro telas com ícone e o "Mais", que abre as outras; no computador aparecem todas, só com o nome
const ICONE_TELA = { ver: "agenda", pendencias: "agenda", quadro: "grade", padroes: "trocar", lancamentos: "editar", mes: "hora", inscricoes: "ficha", g2: "ok", folha: "imprimir", frota: "carro" };
const PRINCIPAIS = ["pendencias", "quadro", "lancamentos", "mes"];
const abasResto = () => { const l = abasDoPerfil(); return l.length > 5 ? l.filter(([v]) => !PRINCIPAIS.includes(v)) : []; };
function htmlAbas() {
  const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TRACO_MN[n]}"/></svg>`, resto = abasResto(), la = resto.find(([v]) => v === ui.view);
  return abasDoPerfil().map((x) => { const [v, t] = x, on = ui.view === v; return `<a href="#${v}" data-nav="${v}" class="${on ? "on" : ""} ${resto.some(([r]) => r === v) ? "sf-resto" : ""}" ${on ? `aria-current="page"` : ""}>${ic(ICONE_TELA[v])}<span>${t}</span></a>`; }).join("") + (resto.length ? `<button class="sf-mais ${la ? "on" : ""}" data-act="mais-telas" aria-haspopup="menu">${ic(la ? ICONE_TELA[la[0]] : "pontos")}<span>${la ? la[1] : "Mais"}</span></button>` : "");
}
// a Folha só é aba para quem apenas visualiza; o escalante chega nela pelo botão Imprimir do Quadro
const abasDoPerfil = () => TELAS.filter(([v]) => podeView(v) && (!["folha", "ver"].includes(v) || somenteLeitura()));
function imprimirFolha() {
  if (soVer() && !diaFinalizado(data, ui.dia)) { toast(`A escala de ${ddmm(ui.dia)} ainda não foi finalizada. Dá para imprimir depois que o escalante finalizar.`); return; }
  ui.imprimindo = ui.view === "folha" ? "" : ui.view; location.hash = "folha"; setTimeout(() => window.print(), 350);
}
function numerosRodape() {
  if (ui.view === "padroes") return `<span class="sf-item">Padrões · modelo da escala</span>`;
  if (ui.view !== "quadro") return "";
  const cd = calcularDia(data, ui.dia), he = cd.designacoes.filter((d) => d.nat === "he").reduce((t, d) => t + d.fim - d.ini, 0);
  return `    <span class="sf-item sf-num"><b>${fmtHoras(he)}</b> de HE</span><span class="sf-item sf-num"><b>${new Set(cd.designacoes.filter((d) => d.posto).map((d) => d.gm)).size}</b> escalados</span><span class="sf-item sf-num"><b>${cd.afastados.filter((a) => !a.trabalha).length}</b> fora</span>
    ${diaFinalizado(data, ui.dia) ? `<span class="sf-item sf-fin">✓ finalizada</span>` : ""}`;
}
// canto superior direito: quem está usando, ver como outro setor, letra, ajustes e sair
const nomeUsuario = () => (SERVIDOR?.nome || "").trim() || "Escalante";
const testandoPerfil = () => !!ui.perfilTeste && perfilAtual() !== "escalante" && !(SERVIDOR && SERVIDOR.perfil !== "escalante");
const nomeSetor = (k) => (k === "sala" ? "Sala de operações" : k === "inspetor" ? "Inspetor de serviço (B3)" : PERFIS[k].nome);
function desenharPerfil() {
  const el = $("#perfil-selo"); if (!el) return; el.hidden = false; const n = nomeUsuario(), t = testandoPerfil(), html = `${t ? `<span class="pf-como">Vendo como <b>${esc(nomeSetor(ui.perfilTeste))}</b> <button data-act="perfil-sair">Voltar</button></span>` : ""}<button class="pf-bt ${t ? "teste" : ""}" data-act="perfil-menu" aria-haspopup="menu" aria-label="Perfil: ${esc(n)}"><span class="pf-c" aria-hidden="true">${esc(n[0].toUpperCase())}</span><span class="pf-n">${esc(n.split(/\s+/)[0])}</span></button>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}
function itensPerfil() {
  const esca = !somenteLeitura();
  return [...(testandoPerfil() ? [mb("Voltar ao meu acesso", "perfil-sair"), { sep: true }] : []),
    ...(esca ? [{ t: "Ver como outro setor", sub: ["sala", "reserva", "inspetor", "logistica"].map((k) => mb(nomeSetor(k), "perfil-ver", { perfil: k })) }] : []),
    mb(`${document.documentElement.classList.contains("letra-grande") ? "✓ " : ""}Letra maior`, "letra"),
    ...(esca ? [mb("Ajustes e acessos", "mb-nav", { v: "ajustes" })] : []), ...(esca && SERVIDOR && !testandoPerfil() ? [mb("Trocar a senha", "mb-senha")] : []),
    ...(SERVIDOR ? [{ sep: true }, mb("Sair ou trocar de usuário", "mb-sair")] : [])];
}
const MENUS = [["escala", "Escala"], ["inserir", "Inserir"], ["exibir", "Exibir"], ["ferramentas", "Ferramentas"], ["ajuda", "Ajuda"]];
// cada item chama a mesma ação do botão que ficava na tela (via "mb")
const mb = (t, a, d = {}, extra = {}) => ({ t, act: "mb", d: { a, ...d }, ...extra });
function itensMenuTopo(k) {
  const ed = !somenteLeitura();
  if (k === "escala") {
    if (!ed) return [];
    const a = alteracoesDoDia(ui.dia);
    return [mb("O que mudou neste dia…", "mu-abrir"), diaFinalizado(data, ui.dia) ? mb("Reabrir a escala do dia", "fin-reabrir") : mb("Conferir e finalizar…", "fin-abrir", {}, { padrao: true }),
      mb("Montar o dia passo a passo…", "ps-abrir", {}, { desab: !semOferta(ui.dia).length }), mb("Resolver a semana de uma vez…", "lt-abrir", { q: "semana" }), mb("Mensagens de hora extra…", "msgs-abrir", {}, { desab: !ofertasPendentes().length }), { sep: true },
      mb("Desfazer alterações do dia…", "rst-abrir", {}, { desab: !(a.ocs.length + a.extras.length) }),
      mb("Preencher furos do dia sozinho", "auto", { dias: "1" }, { desab: !calcularDia(data, ui.dia).furos.length }),
      { sep: true },
      mb("Ir para hoje", "ir-hoje"),
      { sep: true },
      mb("Imprimir a folha do dia", "imprimir-folha", {}, { atalho: "Ctrl+P" })];
  }
  if (k === "inserir") {
    if (!ed) return [];
    return [mb("Folga, férias, troca ou atestado…", "mb-nav", { v: "lancamentos" }), mb("Aviso do dia…", "mb-nav", { v: "lancamentos", aba: "avisos" }), itemOps().sub ? { t: "Operações", sub: itemOps().sub.map((x) => (x.act ? { ...mb(x.t, x.act, x.d || {}) } : x)) } : mb("Operação…", "op-nova"), mb("Reservar viatura…", "rv-abrir")];
  }
  if (k === "exibir") {
    const mf = ["quadro", "padroes", "ver"].includes(ui.view);
    return [...(podeInteira() && podeView("quadro") ? [mb(`${modoInteira() ? "✓ " : ""}Página inteira (o dia todo sem descer)`, "inteira")] : []),
      ...(podeView("quadro") ? [mb(`${ui.soFuros ? "✓ " : ""}Só os furos`, "so-furos-t"), { sep: true }] : []),
      ...(mf && !modoInteira() ? [mb(`Letra dos nomes maior${letraFolha() > 1 ? ` (agora ${Math.round(letraFolha() * 100)}%)` : ""}`, "letra-nomes")] : []),
      { sep: true },
      { t: "Legenda das cores", sub: [["🟩", "Verde: hora extra"], ["🟨", "Amarelo-ouro: banco de horas (BH+)"], ["🟪", "Roxo: reserva técnica"], ["🟦", "Azul-claro: remanejado ou em operação"], ["🟥", "Rosa: vaga a cobrir"], ["🟧", "Amarelo-claro: HE oferecida, aguardando"], ["⬜", "Cinza listrado: vaga dispensada"], ["◤", "Triângulo vermelho: aviso (passe o mouse)"], ["◤", "Triângulo azul: mudou depois de finalizar"], ["▌", "Faixa vermelha no posto: viatura em FA pela logística"]].map(([i, t]) => ({ t: `${i} ${t}`, act: "ed-nada", desab: true })) }];
  }
  if (k === "ferramentas") return [mb("Buscar GM…", "busca-gm", {}, { atalho: "Ctrl+F" }),
    ...(ed ? [{ sep: true }, mb("Cadastrar posto, viatura ou seção…", "pad-novo"), mb("Cadastrar GM novo…", "pad-novo-gm"), mb("Todos os GMs…", "mb-nav", { v: "padroes", aba: "efetivo" }), mb("Habilitações…", "mb-nav", { v: "padroes", aba: "habs" })] : []),
    ...(!SERVIDOR ? [{ sep: true }, mb("Restaurar o exemplo…", "mb-restaurar")] : [])];
  if (k === "ajuda" && ed) return [["Clique numa célula e digite um nome para escalar"], ["Botão direito: todas as opções do que estiver embaixo do mouse"], ["Arraste um GM para remanejar"], ["Ctrl+Z desfaz · Ctrl+Y refaz · Ctrl+F busca · Ctrl+P imprime"], ["Setas andam pelas células · Enter edita · Delete tira do dia"], ["Shift + botão direito: menu normal do navegador"]].map(([t]) => ({ t, act: "ed-nada", desab: true })).concat([{ sep: true }, mb("Mostrar as dicas de novo", "dica-todas")]);
  return [];
}
function letraFolha() { if (ui.letra == null) ui.letra = Number(lerPref("escala-letra-nomes", "1")) || 1; return ui.letra; }
// contagem da seção por turno: escalados / necessários
function contagemSecao(cd, postos) {
  const r = {};
  for (const t of TURNOS) {
    let n = 0, f = 0;
    for (const p of postos) { n += new Set(cd.designacoes.filter((d) => d.posto === p.id && naColuna(d, t)).map((d) => d.gm)).size; f += cd.furos.find((x) => x.posto === p.id && x.turno === t.id)?.faltam || 0; }
    r[t.id] = { n, f };
  }
  return r;
}
function rodapeTotais(cd) {
  const tot = TURNOS.map((t) => { const ds = cd.designacoes.filter((d) => d.posto && naColuna(d, t));
    return { n: new Set(ds.map((d) => d.gm)).size, he: ds.filter((d) => d.nat === "he").reduce((a, d) => a + sobrepoe(d.ini, d.fim, t.ini, t.fim), 0), f: cd.furos.filter((x) => x.turno === t.id).reduce((a, x) => a + x.faltam, 0) }; });
  const heDia = cd.designacoes.filter((d) => d.nat === "he" && d.posto).reduce((a, d) => a + d.fim - d.ini, 0);
  return `<tfoot><tr class="total"><th scope="row">TOTAL<small>${new Set(cd.designacoes.filter((d) => d.posto).map((d) => d.gm)).size} GMs · ${fmtHoras(heDia)} de HE</small></th>${TURNOS.map((t, i) => `<td class="${t.id === "t4" ? "div-noite" : ""}"><b>${tot[i].n}</b> GMs${tot[i].he ? ` · ${fmtHoras(tot[i].he)} HE` : ""}${tot[i].f ? ` · <span class="falta">faltam ${tot[i].f}</span>` : ""}</td>`).join("")}</tr></tfoot>`;
}
// "foto" da escala na hora de finalizar: o que mudou depois ganha um triângulo azul (só na tela)
function assinaturaDia(cd) {
  const r = {};
  for (const d of cd.designacoes) { if (!d.posto) continue; for (const t of TURNOS) if (naColuna(d, t)) (r[`${d.posto}|${t.id}`] ||= []).push(`${d.gm}@${d.ini}-${d.fim}`); }
  for (const k in r) r[k] = r[k].sort().join(",");
  return r;
}
const assinaturas = new WeakMap();
function celulaAlterada(cd, posto, t) {
  const f = (data.controle || []).find((c) => c.tipo === "FECHADO" && c.dia === cd.dia && c.cel); if (!f) return false;
  if (!assinaturas.has(cd)) assinaturas.set(cd, assinaturaDia(cd));
  return (assinaturas.get(cd)[`${posto}|${t.id}`] || "") !== (f.cel[`${posto}|${t.id}`] || "");
}
const perfilAtual = () => { const p = SERVIDOR?.perfil; return p && p !== "escalante" ? p : ui.perfilTeste || "escalante"; };
const P = () => PERFIS[perfilAtual()] || PERFIS.escalante;
const somenteLeitura = () => P().edita !== "tudo"; // perfil que só visualiza
const soVer = () => somenteLeitura() || trancado();
const editaFrota = () => P().edita === "frota" && ui.view === "frota";
const podeView = (v) => (P().views ? P().views.includes(v) : !["ver", "g2"].includes(v)); // a G2 é da sala, da reserva e do inspetor; a escalante não vê
function limitarDia() { // quem visualiza volta no máximo 15 dias
  if (!somenteLeitura()) return;
  const min = somaDias(hojeBase(), -(P().passado || 0)); if (ui.dia < min) ui.dia = min;
  ui.mes = mesDe(ui.dia);
}
// dias que quem visualiza pode abrir: os finalizados, de 15 dias atrás em diante
const diasVisiveis = () => { const min = somaDias(hojeBase(), -(P().passado || 0)); return [...new Set((data.controle || []).filter((c) => c.tipo === "FECHADO" && c.dia >= min).map((c) => c.dia))].sort(); };
function diaVizinho(n) { // as setas pulam os dias que ainda não foram finalizados
  if (!somenteLeitura() || ui.view === "frota") return somaDias(ui.dia, n);
  const ds = diasVisiveis(); return (n < 0 ? ds.filter((x) => x < ui.dia).pop() : ds.find((x) => x > ui.dia)) || ui.dia;
}
// ações que quem só visualiza pode usar (navegar, buscar, imprimir)
const LIVRES = new Set(["mais-telas", "op-ver", "qd-pend", "qd-mais", "qd-busca", "vg-mais", "pn-antes", "g2-dia", "g2-passo", "g2-turno", "g2-cont", "g2-lista", "g2-abrir", "g2-resp", "g2-linha", "g2-resto", "g2-avulso-ok", "g2-mat", "g2-msg", "g2-zap", "g2-vtr-volta", "g2-vtr-nova", "g2-link", "g2-link-novo", "g2-copiar-link", "g2-sempre", "g2-sempre-todos", "g2-area", "g2-varea", "g2-nunca", "g2-pedidos", "g2-ir", "inteira", "ver-modo", "ver-per", "cel-per", "imprimir-folha", "mb-abrir", "perfil-menu", "mb", "letra-nomes", "zoom", "folha-dia", "dica-ok", "dia", "ir-hoje", "imprimir", "letra", "busca-gm", "cmd-gm", "bg-escolher", "bg-limpar", "bg-mostrar", "pop-fechar", "so-furos", "mn-proxy", "mn-nova-aba", "mn-busca-gm", "ed-nada", "ver-todos", "lemb-todos", "perfil-sair", "fechar"]);
const LIVRES_TRANCADA = /^(op-ver$|op-ir$|mu-|msg-|msgs-|fin-|tr-|ms-|desfazer$|abrir-ficha$|at-ir$|ir-dia$|ver-aviso|perfil-ver$|dica-todas$)/; // o que não muda a escala
function bloqueadoParaPerfil(a) { return soVer() && !LIVRES.has(a) && !(editaFrota() && (a.startsWith("fr-") || a.startsWith("rv-") || a === "desfazer" || a === "refazer")); }
const DOCS_SYNC = ["postos", "secoes", "equipes", "config", "requerimentos", "inspetores", "frota", "folgasSync", "inscricoes"];
const srv = { revisao: 0, foto: null, enviando: false, pendente: false, resumos: [], celulas: [], estado: "ok" };
function fotografar(d) {
  return {
    gms: new Map(d.gms.map((g) => [g.id, JSON.stringify(g)])),
    ocorrencias: new Map(d.ocorrencias.map((o) => [o.id, JSON.stringify(o)])),
    controle: new Map((d.controle || []).map((o) => [o.id, JSON.stringify(o)])),
    docs: Object.fromEntries(DOCS_SYNC.map((k) => [k, JSON.stringify(d[k] ?? null)])),
  };
}
function diferenca() {
  const ops = [], f = srv.foto;
  for (const c of ["gms", "ocorrencias", "controle"]) {
    const vistos = new Set();
    for (const x of data[c] || []) {
      vistos.add(x.id);
      const j = JSON.stringify(x);
      if (f[c].get(x.id) !== j) ops.push({ t: "put", c, id: x.id, v: x });
    }
    for (const id of f[c].keys()) if (!vistos.has(id)) ops.push({ t: "del", c, id });
  }
  for (const k of DOCS_SYNC) if (JSON.stringify(data[k] ?? null) !== f.docs[k]) ops.push({ t: "doc", k, v: data[k] ?? null });
  return ops;
}
function mostrarSync(estado) {
  srv.estado = estado;
  const el = $("#sync");
  if (!el) return;
  el.hidden = false;
  el.className = "sync " + estado;
  el.textContent = { ok: "✓ Salvo", salvando: "Salvando…", erro: "Sem conexão · tentando de novo" }[estado];
  const sf = $("#sf-sync"); if (sf) { sf.textContent = el.textContent; sf.className = `sf-sync ${estado}`; }
}
async function api(caminho, opcoes = {}) {
  const r = await fetch(caminho, { ...opcoes, headers: { "content-type": "application/json", ...(opcoes.headers || {}) } });
  if (r.status === 401) { location.href = "/login"; throw new Error("sessao"); }
  const corpo = await r.json().catch(() => ({}));
  return { status: r.status, corpo };
}
async function sincronizar() {
  if (srv.enviando) { srv.pendente = true; return; }
  const ops = diferenca(), enviada = fotografar(data); // o que vai agora; o que mudar durante o envio segue na próxima
  if (!ops.length) { mostrarSync("ok"); return; }
  srv.enviando = true; srv.pendente = false;
  mostrarSync("salvando");
  const resumo = srv.resumos.splice(0).join(" · ") || "Alteração", celulas = srv.celulas.splice(0);
  const cmd = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try {
    let res;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try { res = await api("/api/comandos", { method: "POST", body: JSON.stringify({ revisao: srv.revisao, cmd, resumo, ops, celulas }) }); break; }
      catch (e) { if (e.message === "sessao" || tentativa === 2) throw e; await new Promise((ok) => setTimeout(ok, 1500 * (tentativa + 1))); }
    }
    if (res.status === 409) {
      const { corpo } = await api("/api/estado"); // só inscrições de GMs: junta e grava de novo o que a escalante fez
      if (juntarInscricoes(corpo)) { srv.resumos.unshift(resumo); srv.celulas.unshift(...celulas); srv.enviando = false; if (!telaOcupada()) render(); return void sincronizar(); }
      await carregarDoServidor();
      toast("A escala foi alterada em outro computador. Abri a versão mais nova: confira e refaça a sua última mudança, se precisar.");
    } else if (res.status !== 200) {
      throw new Error(res.corpo.erro || "erro");
    } else {
      srv.revisao = res.corpo.revisao;
      srv.foto = enviada;
      mostrarSync("ok");
    }
  } catch (e) {
    if (e.message === "sessao") return;
    srv.resumos.unshift(resumo); srv.celulas.unshift(...celulas);
    mostrarSync("erro");
    setTimeout(() => { srv.enviando = false; sincronizar(); }, 4000);
    return;
  }
  srv.enviando = false;
  if (srv.pendente) sincronizar();
}
async function carregarDoServidor() {
  const { status, corpo } = await api("/api/estado");
  if (status !== 200) throw new Error(corpo.erro || "Falha ao carregar");
  srv.revisao = corpo.revisao;
  if (corpo.vazio) { ui.vazio = true; ui.pronto = true; render(); return; }
  data = { controle: [], ...corpo.estado, _versao: Date.now() };
  srv.foto = fotografar(data);
  desfazer.length = 0; refazer.length = 0;
  ui.vazio = false; ui.pronto = true;
  mostrarSync("ok");
  render();
  if (!somenteLeitura()) conferirFolgas(false);
}
// Escala sempre atualizada: ao voltar para a aba (e a cada 3 min para quem só visualiza) confere só o número da revisão
// (uma leitura no banco) e recarrega se alguém salvou.
async function conferirRevisao(forcar) {
  if (!SERVIDOR || !ui.pronto || document.hidden || srv.enviando || ed.modo || ui.drawer) return;
  if (!forcar && Date.now() - (srv.checado || 0) < 30000) return;
  srv.checado = Date.now();
  try { if (diferenca().length) return; const { corpo } = await api("/api/revisao");
    if (corpo.revisao != null && corpo.revisao !== srv.revisao) { const novo = (await api("/api/estado")).corpo; if (srv.enviando || diferenca().length) return; const n = juntarInscricoes(novo); if (n) { if (!telaOcupada()) render(); toast(n === 1 ? "Mudou 1 inscrição de GM." : `Mudaram ${n} inscrições de GMs.`); return; }
      const dia = ui.dia; await carregarDoServidor(); ui.dia = dia; render(); toast("A escala foi atualizada com as últimas mudanças."); } } catch { /* tenta depois */ }
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => conferirRevisao(false));
  setInterval(() => { if (SERVIDOR && somenteLeitura()) conferirRevisao(true); }, 180000);
}
// Folgas com a página aberta: uma consulta por hora, só com a aba na frente e alguém usando (não gasta o limite do Cloudflare à toa).
// O relógio de 5 min é só local; quem fala com o servidor é conferirFolgas, que aproveita o que outra aba já buscou.
let ultimoUso = Date.now();
async function folgasDeHoraEmHora() {
  if (!SERVIDOR || !ui.pronto || somenteLeitura() || document.hidden || srv.enviando || Date.now() - ultimoUso > 1800e3) return;
  if (Date.now() - Math.max(syncFolgas.em || 0, syncFolgas.tentou || 0) < 3600e3) return;
  const chave = (x) => `${x.mes}|${x.fgId}|${x.depois}|${x.heDepois}`, antes = new Set(syncFolgas.mudancas.map(chave)), prontos = syncFolgas.prontos.join();
  await conferirFolgas(false);
  const n = syncFolgas.mudancas.filter((x) => !antes.has(chave(x))).length;
  if (n) toast(`${n} ${plural(n, "folga mudou", "folgas mudaram")} no Sistema de Folgas. Toque no selo amarelo para ver.`);
  else if (syncFolgas.prontos.join() !== prontos && syncFolgas.prontos.length) toast("A escolha de folgas fechou. Toque no selo amarelo para trazer.");
}
if (typeof document !== "undefined" && SERVIDOR) {
  for (const e of ["pointerdown", "keydown", "wheel", "touchstart"]) document.addEventListener(e, () => { ultimoUso = Date.now(); }, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { ultimoUso = Date.now(); folgasDeHoraEmHora(); } });
  setInterval(folgasDeHoraEmHora, 300000);
}
// ---------- INSCRIÇÕES: a escalante abre dias, horários e locais; os GMs põem o nome pelo link e caem direto na escala ----------
// data.inscricoes: [{ id, nome, texto, chave, aberta, regras, secao, vagas: [{ id, dia, posto, hs: [[ini, fim]], qtd, furo }] }]. As contas ficam em inscricao.js.
const inscPaginas = () => (data.inscricoes || []).filter((p) => !p.apagada);
const inscAgora = () => (SERVIDOR || hojeBase() === hojeReal ? Date.now() : Date.parse(`${hojeBase()}T10:00:00-03:00`));
const inscAtual = () => inscPaginas().find((p) => p.id === ui.insc?.p) || inscPaginas().at(-1);
const inscChave = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => "abcdefghijkmnpqrstuvwxyz23456789"[x % 32 % 31]).join("");
const inscLink = (p) => (SERVIDOR ? `${location.origin}/inscricao?k=${p.chave}` : "(aqui vai o link, no app de verdade)"); // o exemplo não tem servidor: nunca gera um link que não abre
const INSC_EX = "Este é o exemplo: o link só existe no app de verdade. Para ver a página, use “Ver o painel”.";
const inscForm = () => (ui.insc.f ||= { dia: somaDias(hojeBase(), 1), varios: false, mes: mesDe(hojeBase()), dias: [], hs: [["19:00", "01:00"]], local: "", qtd: 2 });
const inscLocais = (p) => data.postos.filter((x) => x.ativo !== false && !x.apagado && x.tipo !== "reserva" && !x.so && !(x.ate && x.ate < hojeBase()) && (!x.de || x.secao === p.secao)).map((x) => [x.id, `${x.nome}${x.sub ? ` · ${x.sub}` : ""}`]);
const inscAcha = (p, txt) => inscLocais(p).find(([, n]) => norm(n) === norm(txt.trim()))?.[0]; // digitou um posto que já existe? usa ele
const inscDicaLocal = (p, txt) => (!txt.trim() ? "Escolha da lista ou digite um lugar novo." : inscAcha(p, txt) ? "✓ Posto que já existe na escala." : "Lugar novo: aparece na escala só nesses dias.");
const INSC_SIT = { aberta: ["Aberta", "ok"], fechada: ["Fechada", ""], espera: ["Vai abrir", "esp"], encerrada: ["Prazo encerrado", ""] };
function inscMensagem(p) {
  const ds = [...new Set((p.vagas || []).map((v) => v.dia))].sort(), r = inscTextoRegras(p, inscAgora());
  return `*${p.nome}*\nInscrição para ${inscRegras(p).nat === "bh" ? "banco de horas" : "hora extra"}${ds.length ? `, ${ds.length === 1 ? `dia ${ddmm(ds[0])}` : `de ${ddmm(ds[0])} a ${ddmm(ds.at(-1))}`}` : ""}.${p.texto ? `\n${p.texto}` : ""}\n\nAbre o painel, escolhe o dia e o horário e coloca o teu nome:\n${inscLink(p)}\n\n${r.map((x) => `• ${x}`).join("\n")}`;
}
function vInscricoes() {
  ui.insc ||= {}; const p = inscAtual(); if (p) ui.insc.p = p.id;
  const topo = `<div class="barra"><div class="datas"><h2 class="titulo-mes">Inscrições</h2></div><div class="filtros in-pgs">${inscPaginas().map((x) => `<button class="btn ${x === p ? "on" : ""}" data-act="in-pg" data-p="${x.id}" aria-pressed="${x === p}">${esc(x.nome)}</button>`).join("")}<button class="btn ${p ? "" : "pri"}" data-act="in-nova">+ Nova inscrição</button></div></div>`;
  if (!p) return `${topo}<section class="painel in-vazio"><h2>Deixe os GMs se inscreverem sozinhos</h2><ol><li>Coloque o dia, o horário, o local e as vagas.</li><li>Mande o link no grupo.</li><li>Cada GM vê o painel com todos os dias, escolhe o horário e já entra na escala.</li></ol></section>`;
  const agora = inscAgora(), sit = inscSituacao(p, agora), vs = [...(p.vagas || [])].sort((a, b) => a.dia.localeCompare(b.dia) || a.hs[0][0].localeCompare(b.hs[0][0])), hj = hojeBase(), abertas = p.aberta, r = inscRegras(p);
  const ins = vs.map((v) => [v, inscInscritos(data, v)]), total = vs.reduce((n, v) => n + v.qtd, 0), cheias = ins.reduce((n, [, l]) => n + l.length, 0), passadas = ins.filter(([v]) => v.dia < hj).length;
  const linha = ([v, l], i, arr) => { const pt = postoPorId(v.posto), sem = !inscTemLocal(data, v), livres = inscLivres(data, v), novoDia = i === 0 || arr[i - 1][0].dia !== v.dia;
    return `<tr class="${novoDia ? "in-dia" : ""} ${v.dia < hj ? "passou" : ""}" data-v="${v.id}"><th scope="row">${novoDia ? `<button class="link" data-act="ir-dia" data-dia="${v.dia}" title="Abrir este dia no quadro">${esc(inscDia(v.dia))}</button>${v.dia >= hj && diaFinalizado(data, v.dia) ? `<small class="meta">finalizado: ninguém mais entra</small>` : ""}` : ""}</th>
      <td class="in-loc"><b>${esc(pt?.nome || "Local excluído")}</b>${sem ? `<small class="in-sem">saiu da escala: os GMs não veem esta vaga</small>` : ""}<span class="hr">${v.hs.map((h) => `${h[0]}–${h[1]}`).join(" ou ")}</span></td>
      <td class="in-qtd"><b class="${livres ? "" : "cheia"}">${l.length}</b> de <input type="number" min="${Math.max(1, l.length)}" max="99" value="${v.qtd}" data-inqtd="${v.id}" aria-label="Vagas em ${esc(inscDia(v.dia))}, ${esc(pt?.nome || "")}"></td>
      <td class="in-gms">${l.map((x) => { const fo = data.ocorrencias.find((o) => LONGOS.includes(o.tipo) && o.gm === x.gm && o.de <= v.dia && (o.ate || o.de) >= v.dia); return `<button class="in-gm ${fo ? "ausente" : ""}" data-act="in-gm" data-v="${v.id}" data-gm="${x.gm}" title="${x.ini}–${x.fim}${x.em ? ` · ${ddmm(new Date(Date.parse(x.em) - 108e5).toISOString().slice(0, 10))} às ${new Date(Date.parse(x.em) - 108e5).toISOString().slice(11, 16)}` : ""}">${esc(nomeGm(x.gm))}${v.hs.length > 1 ? ` <small>${x.ini}</small>` : ""}${x.posto !== v.posto ? ` <small>→ ${esc(postoPorId(x.posto)?.nome || "")}</small>` : ""}${fo ? ` <small>⚠ ${esc(TIPOS[fo.tipo].toLowerCase())} neste dia</small>` : ""}</button>`; }).join("")}${v.dia >= hj && livres && !sem ? `<button class="link in-por" data-act="in-por" data-v="${v.id}">+ pôr GM</button>` : ""}${!livres && l.length < v.qtd ? `<span class="meta">coberta no quadro</span>` : ""}</td>
      <td><button class="ic" data-act="in-vaga" data-v="${v.id}" aria-label="Opções da vaga" title="Fechar ou tirar esta vaga">⋯</button></td></tr>`; };
  const vis = ins.filter(([v]) => ui.insc.passadas || v.dia >= hj);
  const nAdd = ui.insc.add ?? !vs.length;
  return `${topo}
  <section class="painel in-cab"><div class="in-t"><label>Nome <input id="in-nome" value="${esc(p.nome)}" maxlength="50"></label></div>
    <div class="in-st"><span class="in-sel ${INSC_SIT[sit][1]}">${INSC_SIT[sit][0]}</span><span class="meta">${vs.length ? `${cheias} de ${total} vagas preenchidas${abertas ? "" : ". Os GMs ainda não conseguem se inscrever"}` : "Coloque o primeiro dia aqui embaixo"}</span>
      <span class="in-bts">${abertas ? `<button class="btn pri" data-act="in-zap">Mandar no WhatsApp</button><button class="btn" data-act="in-ver">Ver o painel</button>` : vs.length ? `<button class="btn pri" data-act="in-abrir">Abrir inscrições</button>` : ""}<button class="ic" data-act="in-mais" aria-label="Mais opções" title="Mais opções">⋯</button></span></div></section>
  <details class="painel in-add" data-ind="add" ${nAdd ? "open" : ""}><summary>${ui.insc.edit ? "Corrigir a vaga" : "+ Colocar um dia"}</summary>${inscFormHtml(p)}</details>
  ${vs.length ? `<section class="painel in-lista">${passadas ? `<button class="link" data-act="in-passadas">${ui.insc.passadas ? "Esconder" : "Mostrar"} ${passadas} ${plural(passadas, "vaga que já passou", "vagas que já passaram")}</button>` : ""}<table class="in-tab"><thead><tr><th>Dia</th><th>Local e horário</th><th>Vagas</th><th>Inscritos</th><th></th></tr></thead><tbody>${vis.map(linha).join("") || `<tr><td colspan="5" class="meta">Nenhum dia daqui para a frente.</td></tr>`}</tbody></table></section>` : ""}
  <details class="painel in-reg" data-ind="reg" ${ui.insc.reg ? "open" : ""}><summary>Regras e recado <span class="meta">${esc(inscTextoRegras(p, agora).join(" · "))}</span></summary><label class="in-rec">Recado para os GMs <input id="in-texto" value="${esc(p.texto || "")}" maxlength="240" placeholder="opcional: apresentar-se na sede 15 min antes"></label>${inscRegrasHtml(r)}</details>
  <datalist id="in-gms">${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${esc(g.nome)}">`).join("")}</datalist>`;
}
const inscEscolhidos = (f) => (f.varios ? f.dias : f.dia ? [f.dia] : []).filter((x) => x >= hojeBase());
const inscBotao = (f) => { if (ui.insc.edit) return "Salvar a correção"; const l = inscEscolhidos(f), v = `${f.qtd} ${plural(f.qtd, "vaga", "vagas")}`; return !l.length ? "Escolha o dia" : `Colocar ${v} em ${l.length === 1 ? inscDia(l[0]) : `${l.length} dias`}`; };
function inscFormHtml(p) { // um dia por vez; vários dias e repetição só para quem pedir
  const f = inscForm(), hj = hojeBase(), ds = diasDoMes(f.mes), tem = new Set((p.vagas || []).map((v) => v.dia)), n = f.dias.length;
  return `<div class="in-form ${f.varios ? "varios" : ""}">${f.varios ? `<section class="in-cal"><h3>Dias</h3><div class="in-mes"><button class="ic" data-act="in-mes" data-n="-1" aria-label="Mês anterior" ${f.mes <= mesDe(hj) ? "disabled" : ""}>‹</button><b>${nomeMes(f.mes)}</b><button class="ic" data-act="in-mes" data-n="1" aria-label="Próximo mês">›</button></div>
      <div class="in-dias">${["D", "S", "T", "Q", "Q", "S", "S"].map((t) => `<span>${t}</span>`).join("")}${"<i></i>".repeat(diaSemana(ds[0]))}${ds.map((d) => `<button class="in-d ${f.dias.includes(d) ? "on" : ""} ${tem.has(d) ? "tem" : ""}" data-act="in-dia" data-dia="${d}" aria-pressed="${f.dias.includes(d)}" ${d < hj ? "disabled" : ""}>${Number(d.slice(8))}</button>`).join("")}</div>
      ${n ? `<div class="in-rep"><label>Repetir toda semana até <input type="date" data-inf="ateRep" value="${f.ateRep || ""}" min="${hj}"></label><button class="btn" data-act="in-repetir">Repetir</button></div><button class="link" data-act="in-limpar">Desmarcar tudo</button>` : ""}<button class="link" data-act="in-varios">Voltar para um dia só</button></section>`
    : `<section><h3>Dia</h3><input type="date" data-inf="dia" value="${f.dia}" min="${hj}" aria-label="Dia"><button class="link" data-act="in-varios">Vários dias ou repetir…</button></section>`}
    <section><h3>Horário</h3>${f.hs.map((h, i) => `<div class="in-h">${i ? `<span>ou</span>` : ""}<input type="time" data-inh="${i}|0" value="${h[0]}" aria-label="Início"><span>às</span><input type="time" data-inh="${i}|1" value="${h[1]}" aria-label="Fim">${i ? `<button class="ic" data-act="in-h-tirar" data-i="${i}" aria-label="Tirar este horário">×</button>` : ""}</div>`).join("")}${f.hs.length < 5 ? `<button class="link" data-act="in-h-mais">+ outro horário, para o GM escolher</button>` : ""}</section>
    <section class="in-onde"><h3>Local</h3><input data-inf="local" list="in-locais" value="${esc(f.local)}" maxlength="60" placeholder="ex.: PRAÇA DO IMIGRANTE" autocomplete="off" aria-label="Local"><datalist id="in-locais">${inscLocais(p).map(([, x]) => `<option value="${esc(x)}">`).join("")}</datalist><p class="meta" id="in-dloc">${inscDicaLocal(p, f.local)}</p></section>
    <section><h3>Vagas</h3><div class="in-stp"><button class="ic" data-act="in-n" data-n="-1" aria-label="Menos uma vaga">−</button><input type="number" data-inf="qtd" value="${f.qtd}" min="1" max="99" inputmode="numeric" aria-label="Quantas vagas"><button class="ic" data-act="in-n" data-n="1" aria-label="Mais uma vaga">+</button></div></section>
    <button class="btn pri in-ok" data-act="in-add" ${ui.insc.edit ? `style="margin:0"` : ""} ${inscEscolhidos(f).length ? "" : "disabled"}>${inscBotao(f)}</button>${ui.insc.edit ? `<button class="link" data-act="in-corr-nao">Cancelar</button>` : ""}</div>`;
}
function inscRegrasHtml(r) { // cada regra é uma escolha pronta; valor fora da lista continua aparecendo
  const dias = (n) => `${n} ${plural(n, "dia", "dias")}`, hr = (n) => (n >= 48 && n % 24 === 0 ? dias(n / 24) : `${n} ${plural(n, "hora", "horas")}`), sel = (k, atual, ops) => `<select data-inr="${k}">${(ops.some(([v]) => v === atual) ? ops : [...ops, [atual, k === "maxPessoa" ? `até ${atual}` : k === "maxSeguidas" ? `até ${atual}h` : `até ${atual.startsWith?.("d") ? dias(Number(atual.slice(1))) : hr(Number(String(atual).replace(/\D/g, "")))} antes`]]).map(([v, t]) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const ck = (k, t) => `<label class="toggle"><input type="checkbox" data-inr="${k}" ${r[k] ? "checked" : ""}> ${t}</label>`, cs = r.cancela === null || r.cancela === "" ? "nao" : Number(r.cancela) === 0 ? "h0" : `${r.cancelaUn === "horas" ? "h" : "d"}${r.cancela}`;
  return `<div class="in-regras"><label>O GM pode tirar o próprio nome ${sel("sair", cs, [["nao", "não, só a escalante tira"], ["h0", "até a hora do serviço"], ["h12", "até 12 horas antes"], ["h24", "até 24 horas antes"], ...[2, 3, 5, 7, 10, 15].map((n) => [`d${n}`, `até ${n} dias antes`])])}</label>
    <label>Pode se inscrever ${sel("antecede", Number(r.antecede) || 0, [[0, "até a hora do serviço"], ...[2, 12, 24, 48, 72, 120].map((n) => [n, `até ${hr(n)} antes`])])}</label>
    <label>Inscrições por GM ${sel("maxPessoa", Number(r.maxPessoa) || 0, [[0, "quantas quiser"], ...[1, 2, 3, 4, 5, 10].map((n) => [n, n === 1 ? "só uma" : `até ${n}`])])}</label></div>
  <details class="in-mr" data-ind="mr" ${ui.insc.mr ? "open" : ""}><summary>Mais regras</summary><div class="in-regras">
    <label>Abrir sozinha em <input type="datetime-local" data-inr="abre" value="${esc(r.abre)}"></label><label>Fechar sozinha em <input type="datetime-local" data-inr="fecha" value="${esc(r.fecha)}"></label>
    <label>Horas seguidas de serviço ${sel("maxSeguidas", Number(r.maxSeguidas) || 0, [[0, "sem limite"], ...[12, 18, 24].map((n) => [n, `até ${n}h`])])}</label>
    <label>Quem pode <select data-inr="grupo"><option value="">todos os GMs</option>${nomesGrupos().filter((g) => g === r.grupo || data.gms.some((x) => (x.grupos || []).some((y) => norm(y) === norm(g)))).map((g) => `<option ${g === r.grupo ? "selected" : ""}>${esc(g)}</option>`).join("")}</select></label>
    <label>Conta como <select data-inr="nat"><option value="he">hora extra</option><option value="bh" ${r.nat === "bh" ? "selected" : ""}>banco de horas</option></select></label><div class="in-cks">${ck("umPorDia", "Só um horário por dia")}${ck("nomes", "Colegas veem quem se inscreveu")}</div></div></details>
  <p class="dica">Quem está de serviço, de férias, atestado, licença ou curso não consegue se inscrever. Mudar uma regra não tira quem já está inscrito.</p>`;
}
const inscMudar = (msg, fn) => { const id = ui.insc.p; return mudar(msg, () => { data.inscricoes ||= []; fn(data.inscricoes.find((p) => p.id === id)); }); };
function inscLocal(p, dias, f) { // cria (ou aproveita) o local novo: um posto que só existe nos dias da inscrição, sem abrir furo
  let s = data.secoes.find((x) => x.id === p.secao); const nome = f.local.trim().toUpperCase(), hs = f.hs[0];
  if (!s) { s = { id: "s" + novoId(), nome: p.nome, operacao: { de: dias[0], ate: dias.at(-1), ini: hs[0], fim: hs[1], local: "", obs: "" } }; data.secoes.push(s); p.secao = s.id; }
  let x = data.postos.find((y) => y.secao === s.id && y.nome === nome); if (!x) { x = { id: "p" + novoId(), secao: s.id, nome, vagas: { t1: 0, t2: 0, t3: 0, t4: 0 } }; data.postos.push(x); }
  delete x.ativo; delete x.apagado; return x.id;
}
function inscEsticar(p, posto, dias) { // o local da inscrição existe do primeiro ao último dia usado
  const x = postoPorId(posto), s = data.secoes.find((y) => y.id === p.secao); if (!x || !s || x.secao !== s.id) return;
  for (const y of [x, s.operacao]) { y.de = [y.de, dias[0]].filter(Boolean).sort()[0]; y.ate = [y.ate, dias.at(-1)].filter(Boolean).sort().at(-1); }
}
function inscAcao(a, el) {
  const d = el.dataset, p = inscAtual(), v = p?.vagas?.find((x) => x.id === d.v), r = el.getBoundingClientRect(), f = ui.insc && inscForm();
  switch (a) {
    case "in-pg": ui.insc = { p: d.p }; render(); return;
    case "in-nova": { const vz = inscPaginas().find((x) => !x.vagas.length && /^INSCRIÇÃO \d+$/.test(x.nome)); if (vz) { ui.insc = { p: vz.id }; render(); $("#in-nome")?.select(); return; } // já há uma em branco: usa ela
      const ant = inscPaginas().at(-1)?.regras, id = "in" + novoId(), nome = `INSCRIÇÃO ${Math.max(inscPaginas().length, ...inscPaginas().map((x) => Number(/^INSCRIÇÃO (\d+)$/.exec(x.nome)?.[1] || 0))) + 1}`; ui.insc = { p: id }; mudar(`${nome} criada`, () => (data.inscricoes ||= []).push({ id, nome, texto: "", chave: inscChave(), aberta: false, regras: { ...INSC_REGRAS, ...ant, abre: "", fecha: "" }, vagas: [] })); $("#in-nome")?.select(); return; }
    case "in-abrir": inscMudar(p.aberta ? `Inscrições de ${p.nome} fechadas` : `Inscrições de ${p.nome} abertas`, (x) => { x.aberta = !x.aberta; }); return;
    case "in-zap": { const t = inscMensagem(p); if (!SERVIDOR) return void toast(INSC_EX); copiarQuieto(t); window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, "_blank", "noopener"); return; }
    case "in-copiar": copiarTexto(inscMensagem(p)); if (!SERVIDOR) toast(INSC_EX); return;
    case "in-ver": if (SERVIDOR) window.open(inscLink(p), "_blank", "noopener"); else { ui.drawer = { tipo: "inscver" }; render(); inscExemplo(p.id); } return;
    case "in-mais": abrirMenu([...(p.aberta ? [{ t: "Fechar as inscrições", act: "in-abrir" }, { sep: true }, { t: "Copiar a mensagem", act: "in-copiar" }, { t: "Copiar só o link", act: "in-link" }] : [{ t: "Ver o painel", act: "in-ver" }]), { t: "Trocar o link (o antigo para de funcionar)", act: "in-chave" }, { sep: true }, { t: "Excluir esta inscrição", sub: [{ t: "Os inscritos continuam na escala", act: "in-excluir" }, { t: "Tirar também os inscritos dos próximos dias", act: "in-excluir", d: { gms: 1 } }] }], r.left, r.bottom + 2, el, {}); return;
    case "in-link": fecharMenu(); if (!SERVIDOR) return void toast(INSC_EX); copiarTexto(inscLink(p)); return;
    case "in-chave": fecharMenu(); inscMudar(`Link de ${p.nome} trocado. Mande o novo no grupo`, (x) => { x.chave = inscChave(); }); return;
    case "in-excluir": { fecharMenu(); const n = new Set((p.vagas || []).map((x) => x.id)); ui.insc = {}; mudar(`Inscrição ${p.nome} excluída`, () => { const x = data.inscricoes.find((y) => y.id === p.id); if (d.gms) data.ocorrencias = data.ocorrencias.filter((o) => !(n.has(o.insc?.v) && o.de >= hojeBase())); x.apagada = true; x.aberta = false; }); return; }
    case "in-passadas": ui.insc.passadas = !ui.insc.passadas; render(); return;
    case "in-dia": f.dias = f.dias.includes(d.dia) ? f.dias.filter((x) => x !== d.dia) : [...f.dias, d.dia].sort(); render(); return;
    case "in-mes": f.mes = Number(d.n) > 0 ? mesSeguinte(f.mes) : mesAnterior(f.mes); render(); return;
    case "in-varios": f.varios = !f.varios; if (f.varios) { f.dias = f.dia >= hojeBase() ? [f.dia] : []; f.mes = mesDe(f.dias[0] || hojeBase()); } else if (f.dias[0]) f.dia = f.dias[0]; render(); return;
    case "in-repetir": { if (!f.ateRep || f.ateRep <= f.dias[0]) return void toast("Diga até que dia repetir."); const l = new Set(f.dias); for (const x of f.dias) for (let y = somaDias(x, 7), i = 0; y <= f.ateRep && i < 53; y = somaDias(y, 7), i++) l.add(y); if (l.size === f.dias.length) return void toast("Não há outra semana até esse dia."); f.dias = [...l].sort(); render(); toast(`${f.dias.length} dias marcados.`); return; }
    case "in-limpar": f.dias = []; render(); return;
    case "in-n": f.qtd = Math.max(1, Math.min(99, f.qtd + Number(d.n))); render(); return;
    case "in-h-mais": f.hs.push(["", ""]); render(); return;
    case "in-h-tirar": f.hs.splice(Number(d.i), 1); render(); return;
    case "in-add": { const dias = inscEscolhidos(f), hs = f.hs.filter((h) => h[0] || h[1]), qtd = f.qtd;
      if (!dias.length) return void toast("Escolha um dia de hoje em diante."); if (!hs.length || hs.some((h) => !h[0] || !h[1] || h[0] === h[1])) return void toast("Complete o horário."); if (!f.local.trim()) { toast("Diga onde vai ser."); $("[data-inf=local]")?.focus(); return; }
      const edit = ui.insc.edit, exist = inscAcha(p, f.local); if (edit && inscInscritos(data, { id: edit }).length) { ui.insc.edit = ""; render(); return void toast("Alguém acabou de se inscrever nesta vaga. Tire o nome antes de corrigir."); }
      const novos = dias.filter((dia) => !(p.vagas || []).some((x) => x.id !== edit && x.dia === dia && x.posto === exist && JSON.stringify(x.hs) === JSON.stringify(hs)));
      if (!novos.length) return void toast("Esses dias já têm esse horário nesse local."); ui.insc.add = true; ui.insc.edit = "";
      inscMudar(edit ? `${p.nome}: vaga corrigida, agora em ${novos.length === 1 ? inscDia(novos[0]) : `${novos.length} dias`}` : `${p.nome}: ${qtd} ${plural(qtd, "vaga", "vagas")} em ${novos.length === 1 ? inscDia(novos[0]) : `${novos.length} dias`}`, (x) => { if (edit) x.vagas = x.vagas.filter((y) => y.id !== edit); const id = exist || inscLocal(x, novos, f); inscEsticar(x, id, novos); novos.forEach((dia, i) => x.vagas.push({ id: `v${novoId()}${i}`, dia, posto: id, hs: hs.map((h) => [...h]), qtd })); f.dias = []; }); render(); return; }
    case "in-gm": abrirMenu([{ t: `Tirar ${nomeGm(d.gm)} deste dia`, act: "in-gm-tirar", d: { v: d.v, gm: d.gm } }, { t: "Ver ficha", act: "abrir-ficha", d: { gm: d.gm } }], r.left, r.bottom + 2, el, {}); return;
    case "in-gm-tirar": fecharMenu(); mudar(`${nomeGm(d.gm)} saiu da inscrição de ${ddmm(v.dia)}`, () => { data.ocorrencias = data.ocorrencias.filter((o) => !(o.insc?.v === d.v && o.gm === d.gm)); }); return;
    case "in-por": { const td = el.closest("td"); el.outerHTML = `<span class="in-novo"><input list="in-gms" data-inpor="${d.v}" placeholder="nome do GM" aria-label="Nome do GM">${v.hs.length > 1 ? `<select aria-label="Horário">${v.hs.map((h, i) => `<option value="${i}">${h[0]}–${h[1]}</option>`).join("")}</select>` : ""}<button class="btn mini" data-act="in-por-ok" data-v="${d.v}">Pôr</button></span>`; td.querySelector("input").focus(); return; }
    case "in-por-ok": { const cx = el.closest(".in-novo"), g = data.gms.find((x) => norm(x.nome) === norm(cx.querySelector("input").value.trim()) && x.ativo !== false), h = Number(cx.querySelector("select")?.value || 0); if (!g) return void toast("Escolha um nome da lista.");
      if (inscInscritos(data, v).some((x) => x.gm === g.id)) return void toast(`${g.nome} já está nesta vaga.`); const m = inscMotivo(data, { ...p, aberta: true, regras: { ...inscRegras(p), abre: "", fecha: "", antecede: 0 } }, v, h, g, Math.min(inscAgora(), inscInicio(v.dia, ...v.hs[h])));
      const x = inscEntrar(data, p, v.id, h, g, inscAgora(), novoId(), { forcar: true }); mudar(`${g.nome} inscrito em ${ddmm(v.dia)}${m ? `. Atenção, pela regra não poderia: ${m.toLowerCase()}` : ""}`, () => { data.ocorrencias = inscAplicar(data, x.ops).ocorrencias; }); return; }
    case "in-vaga": { const n = inscInscritos(data, v).length; abrirMenu(n ? [...(n < v.qtd ? [{ t: "Não aceitar mais ninguém aqui", act: "in-vaga-fechar", d: { v: v.id } }] : []), { t: "Tirar a vaga da página", sub: [{ t: `${n} ${plural(n, "inscrito continua", "inscritos continuam")} na escala`, act: "in-vaga-del", d: { v: v.id } }, { t: `Tirar também ${n} ${plural(n, "inscrito", "inscritos")} da escala`, act: "in-vaga-del", d: { v: v.id, gms: 1 } }] }] : [{ t: "Corrigir dia, horário ou local", act: "in-corr", d: { v: v.id } }, { t: "Tirar esta vaga", act: "in-vaga-del", d: { v: v.id } }], r.right - 240, r.bottom + 2, el, {}); return; }
    case "in-corr": fecharMenu(); Object.assign(ui.insc, { add: true, edit: v.id, f: { ...f, varios: false, dias: [], dia: v.dia, hs: v.hs.map((h) => [...h]), local: inscLocais(p).find(([x]) => x === v.posto)?.[1] || postoPorId(v.posto)?.nome || "", qtd: v.qtd } }); render(); $(".in-add")?.scrollIntoView({ block: "center" }); return;
    case "in-corr-nao": ui.insc.edit = ""; ui.insc.f = null; render(); return;
    case "in-vaga-fechar": fecharMenu(); inscMudar(`${p.nome}: vaga de ${ddmm(v.dia)} fechada com quem já está`, (x) => { x.vagas.find((y) => y.id === d.v).qtd = Math.max(1, inscInscritos(data, v).length); }); return;
    case "in-vaga-del": fecharMenu(); inscMudar(`${p.nome}: vaga de ${ddmm(v.dia)} tirada`, (x) => { x.vagas = x.vagas.filter((y) => y.id !== d.v); if (d.gms) data.ocorrencias = data.ocorrencias.filter((o) => o.insc?.v !== d.v); }); return;
  }
}
function inscCampo(e) { // campos da tela de inscrições: o formulário fica guardado; nome, regras e vagas salvam ao sair do campo
  const el = e.target, d = el.dataset, muda = e.type === "change"; if (ui.view !== "inscricoes" || somenteLeitura()) return;
  if (d.inf) { inscForm()[d.inf] = d.inf === "qtd" ? Math.max(1, Math.min(99, Math.round(Number(el.value)) || 1)) : el.value; if (d.inf === "qtd" && muda) el.value = inscForm().qtd; const x = $("#in-dloc"); if (x && d.inf === "local") x.textContent = inscDicaLocal(inscAtual(), el.value); const b = $("[data-act=in-add]"); if (b) { b.textContent = inscBotao(inscForm()); b.disabled = !inscEscolhidos(inscForm()).length; } return; }
  if (d.inh) { const [i, k] = d.inh.split("|").map(Number); inscForm().hs[i][k] = el.value; return; }
  if (!muda) return; const p = inscAtual();
  if (el.id === "in-nome") { const n = el.value.trim().toUpperCase(); if (n && n !== p.nome) setTimeout(() => inscMudar(`Inscrição agora se chama ${n}`, (x) => { x.nome = n; const s = data.secoes.find((y) => y.id === x.secao); if (s) s.nome = n; })); else el.value = p.nome; return; }
  if (el.id === "in-texto") { setTimeout(() => inscMudar("Recado da inscrição mudado", (x) => { x.texto = el.value.trim(); })); return; }
  if (d.inqtd) { const v = p.vagas.find((x) => x.id === d.inqtd), n = Math.round(Number(el.value)), min = Math.max(1, inscInscritos(data, v).length); if (!(n >= min && n <= 99)) { toast(n < min ? `Já tem ${min} ${plural(min, "inscrito", "inscritos")}. Para diminuir, tire alguém antes.` : "O máximo é 99 vagas."); el.value = v.qtd; return; } setTimeout(() => inscMudar(`${p.nome}: ${n} ${plural(n, "vaga", "vagas")} em ${ddmm(v.dia)}`, (x) => { x.vagas.find((y) => y.id === v.id).qtd = n; })); return; }
  if (d.inr) { const k = d.inr, t = el.type, r0 = inscRegras(p); if (["abre", "fecha"].includes(k) && el.value) { const a = k === "abre" ? el.value : r0.abre, b = k === "fecha" ? el.value : r0.fecha; if (a && b && a >= b) { toast("Tem que fechar depois de abrir."); el.value = r0[k]; return; } } ui.insc.reg = true; setTimeout(() => inscMudar(`Regra de ${p.nome} mudada`, (x) => { const r = (x.regras = { ...inscRegras(x) });
    if (k === "sair") { r.cancela = el.value === "nao" ? null : Number(el.value.slice(1)); r.cancelaUn = el.value[0] === "h" ? "horas" : "dias"; } else r[k] = t === "checkbox" ? el.checked : ["antecede", "maxPessoa", "maxSeguidas"].includes(k) ? Number(el.value) : el.value; })); }
}
if (typeof document !== "undefined") { document.addEventListener("input", inscCampo); document.addEventListener("change", inscCampo); document.addEventListener("toggle", (e) => { const k = e.target.dataset?.ind; if (k && ui.insc) ui.insc[k] = e.target.open; }, true); document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset?.inpor) { e.preventDefault(); e.target.closest(".in-novo").querySelector("button").click(); } }); }
// No exemplo não há servidor: a página do GM abre aqui dentro e usa os dados desta tela
function inscExemplo(id) {
  const p = () => (data.inscricoes || []).find((x) => x.id === id), acha = (g) => data.gms.find((x) => x.id === g), ver = (g) => ({ v: data._versao, ...inscVisao(data, p(), g, inscAgora(), "exemplo") });
  window.__inscDemo = async (a, c) => { if (a === "nomes") return { pagina: { nome: p().nome }, gms: data.gms.filter((g) => g.ativo !== false).map((g) => ({ id: g.id, nome: g.nome })).sort((x, y) => x.nome.localeCompare(y.nome)) };
    const g = acha(c ? c.gm : new URLSearchParams(a.split("?")[1]).get("gm")) || null; if (!c) return ver(g); const x = c.a === "sair" ? inscSair(data, p(), c.vaga, g, inscAgora(), "exemplo") : inscEntrar(data, p(), c.vaga, c.h, g, inscAgora(), novoId(), { disp: "exemplo" });
    ui.drawer = null; onde.semRender = true; try { mudar(x.resumo, () => { data.ocorrencias = inscAplicar(data, x.ops).ocorrencias; }); } finally { onde.semRender = false; ui.drawer = { tipo: "inscver" }; } return ver(g); };
  const q = $("#in-quadro"); if (q) q.srcdoc = typeof __INSC_PAGINA__ === "string" ? __INSC_PAGINA__ : "";
}
// Um GM se inscreveu enquanto a escalante trabalhava: junta a mudança dele sem perder o que está na tela. Qualquer outra mudança de fora segue o caminho normal (recarregar).
function juntarInscricoes(corpo) {
  const de = srv.foto, para = fotografar(corpo.estado), igual = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v); if (corpo.vazio || !de || !igual(de.gms, para.gms) || !igual(de.controle, para.controle) || DOCS_SYNC.some((k) => de.docs[k] !== para.docs[k])) return 0;
  const ids = [...new Set([...de.ocorrencias.keys(), ...para.ocorrencias.keys()])].filter((id) => de.ocorrencias.get(id) !== para.ocorrencias.get(id)), aqui = new Map(data.ocorrencias.map((o) => [o.id, JSON.stringify(o)]));
  if (!ids.length || ids.some((id) => !JSON.parse(para.ocorrencias.get(id) || de.ocorrencias.get(id)).insc || aqui.get(id) !== de.ocorrencias.get(id))) return 0;
  const muda = new Set(ids), novas = ids.filter((id) => para.ocorrencias.has(id)), junta = (l) => [...l.filter((o) => !muda.has(o.id)), ...novas.map((id) => JSON.parse(para.ocorrencias.get(id)))];
  data.ocorrencias = junta(data.ocorrencias); data._versao = (data._versao || 0) + 1; for (const x of [...desfazer, ...refazer]) { const u = JSON.parse(x.e); u.o = junta(u.o); x.e = JSON.stringify(u); }
  srv.foto = para; srv.revisao = corpo.revisao; return ids.length;
}
const telaOcupada = () => ed.modo || ui.drawer || ui.pop || !$("#menu").hidden || ($("#main").contains(document.activeElement) && document.activeElement.matches("input, select, textarea"));
if (typeof document !== "undefined" && SERVIDOR) setInterval(() => { if (!somenteLeitura() && ui.pronto && inscPaginas().some((p) => p.aberta) && Date.now() - ultimoUso < 600e3 && !telaOcupada()) conferirRevisao(true); }, 45000);

function telaServidor() {
  if (!ui.pronto) return `<div class="tela-centro"><p class="dica">Carregando a escala…</p></div>`;
  return `<div class="tela-centro"><section class="painel boas-vindas"><h2>Banco de dados vazio</h2>
    <p>Este é o primeiro acesso. Para conhecer o sistema, comece com os dados de exemplo (nomes e escalas fictícios). Depois dá para trocar pelos dados reais.</p>
    <button class="btn pri grande" data-act="srv-exemplo">Começar com dados de exemplo</button></section></div>`;
}
async function iniciarServidor() {
  $("#restaurar").outerHTML = `<span>${esc(SERVIDOR.nome)}</span> · <a class="link" href="/sair">Sair</a>`;
  document.querySelector(".exemplo .ficticio")?.remove(); // "dados fictícios" é só da demonstração
  try { await carregarDoServidor(); }
  catch { $("#main").innerHTML = `<div class="tela-centro"><p class="dica">Não consegui falar com o servidor. Verifique a internet e recarregue a página.</p></div>`; }
}
// Trocar a senha da escalante e ligar o "esqueci a senha" pelo Gmail (Apps Script na conta Google da própria pessoa)
async function abrirSenha() { ui.drawer = { tipo: "senha" }; render(); try { const { corpo } = await api("/api/senha"); if (ui.drawer?.tipo === "senha") { Object.assign(ui.drawer, corpo, { pronto: true }); const e = $("#sn-gmail"); if (e) e.innerHTML = senhaGmail(ui.drawer); } } catch { /* fica com reticências */ } }
function senhaGmail(d) {
  if (!d.pronto) return "…";
  if (d.correio && !d.refazer) return `<p>✓ Ligado. Se esquecer, toque em <b>esqueci a senha</b> na tela de entrada e o link chega no seu Gmail.</p><p><button class="link" data-act="sn-refazer">Ligar de novo ou trocar o Gmail</button></p>`;
  return `<p>Para receber um link no Gmail se esquecer a senha. Faz uma vez só, de preferência no computador:</p><ol class="sn-passos">
    <li><button class="btn" data-act="sn-copiar">Copiar o código</button></li>
    <li>Abra <a href="https://script.new" target="_blank" rel="noopener">script.new</a> com o Gmail que vai receber o link. Apague o que estiver lá, cole o código e salve.</li>
    <li>Toque em <b>Implantar → Nova implantação</b>. Na engrenagem, escolha <b>App da Web</b>.<br>Executar como: <b>Eu</b>. Quem pode acessar: <b>Qualquer pessoa</b>.</li>
    <li>Toque em <b>Implantar</b> e autorize. Se o Google avisar que não verificou o app, toque em <b>Avançado</b> e continue: o app é seu.</li>
    <li>Cole aqui o <b>URL do app da Web</b>:<div class="linha"><input id="sn-url" type="url" placeholder="https://script.google.com/…/exec" aria-label="URL do app da Web"><button class="btn pri" data-act="sn-ligar">Ligar e mandar teste</button></div></li></ol>`;
}
function drawerSenha(d) {
  return `<div class="dw-head"><h2>Trocar a senha</h2><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div><div class="dw-body sn">
    <label>Senha atual <input id="sn-atual" type="password" autocomplete="current-password"></label><label>Nova senha <input id="sn-nova" type="password" autocomplete="new-password"></label><label>Repita a nova <input id="sn-nova2" type="password" autocomplete="new-password"></label>
    <p class="dica">Quem mais usa a senha da escalante vai precisar entrar de novo com a nova.</p><button class="btn pri" data-act="sn-trocar">Trocar a senha</button>
    <h3>Se esquecer a senha</h3><div id="sn-gmail">${senhaGmail(d)}</div></div>`;
}
async function senhaAcao(a, el) {
  if (a === "sn-copiar") { copiarTexto(ui.drawer.codigo); return; } if (a === "sn-refazer") { ui.drawer.refazer = true; $("#sn-gmail").innerHTML = senhaGmail(ui.drawer); return; }
  const v = (id) => $(id).value; let corpo; if (a === "sn-ligar") corpo = { correio: v("#sn-url").trim() || "vazio" }; else { corpo = { atual: v("#sn-atual"), nova: v("#sn-nova") }; if (corpo.nova.length < 6) return void toast("A nova senha precisa ter pelo menos 6 caracteres."); if (corpo.nova !== v("#sn-nova2")) return void toast("As duas senhas novas não são iguais."); }
  el.disabled = true; try { const r = await api("/api/senha", { method: "POST", body: JSON.stringify(corpo) }); if (r.status !== 200) return void toast(r.corpo.erro || "Não deu certo. Tente de novo.");
    if (a === "sn-ligar") { Object.assign(ui.drawer, { correio: true, refazer: false }); $("#sn-gmail").innerHTML = senhaGmail(ui.drawer); toast("Ligado. Mandei um e-mail de teste: confira a caixa de entrada."); } else { ui.drawer = null; render(); toast("Senha trocada."); }
  } catch { /* sem internet */ } finally { el.disabled = false; }
}
// Acessos: uma senha por perfil, definida pelo escalante. A senha nunca volta para a tela (o servidor guarda só o hash).
function painelAcessos() {
  const ver = Object.entries(PERFIS).filter(([k]) => k !== "escalante");
  const q = "a escala finalizada: 15 dias para trás e tudo o que já houver em diante", desc = { inspetor: `vê ${q}`, sala: `vê ${q}`, logistica: `edita as viaturas (QAP/FA) e vê ${q}`, reserva: `vê ${q}` };
  return `<section class="painel ajustes"><h2>Acessos</h2>
    <p class="dica">Cada setor entra com o próprio nome e a senha do setor. Quem entra por um setor <b>não consegue mudar a escala</b>${SERVIDOR ? "" : " (na versão do servidor)"}. Trocar a senha de um setor desconecta quem estava usando a antiga.</p>
    <table class="lanc acessos"><tbody>${ver.map(([k, v]) => `<tr><td><b>${esc(v.nome)}</b><br><span class="meta">${desc[k]}</span></td>
      ${SERVIDOR ? `<td id="ac-st-${k}" class="meta">…</td><td><input type="password" id="ac-${k}" placeholder="nova senha" autocomplete="new-password" size="12" aria-label="Nova senha de ${esc(v.nome)}"> <button class="btn" data-act="acesso-salvar" data-perfil="${k}">Definir</button> <button class="link" data-act="acesso-remover" data-perfil="${k}" hidden id="ac-rm-${k}">tirar acesso</button></td>` : ""}
      <td><button class="link" data-act="perfil-ver" data-perfil="${k}">ver como ${esc(k === "sala" ? "sala de operações" : v.nome.split(" ")[0].toLowerCase())}</button></td></tr>`).join("")}</tbody></table></section>`;
}
async function carregarAcessos() {
  if (!$("table.acessos")) return;
  try {
    const { corpo } = await api("/api/acessos");
    for (const a of corpo.perfis || []) { const st = $("#ac-st-" + a.perfil), rm = $("#ac-rm-" + a.perfil);
      if (st) st.textContent = a.definido ? `senha definida em ${ddmm(a.atualizado.slice(0, 10))} por ${a.quem}` : "sem acesso (senha não definida)";
      if (rm) rm.hidden = !a.definido; }
  } catch { /* fica com reticências */ }
}
async function salvarAcesso(perfil, remover) {
  const inp = $("#ac-" + perfil), senha = remover ? "" : inp?.value || "";
  if (!remover && senha.length < 6) { toast("A senha precisa ter pelo menos 6 caracteres."); inp?.focus(); return; }
  if (remover && !confirm(`Tirar o acesso de ${PERFIS[perfil].nome}? Quem estiver usando sai na hora.`)) return;
  const { status, corpo } = await api("/api/acessos", { method: "POST", body: JSON.stringify({ perfil, senha }) });
  if (status !== 200) { toast(corpo.erro || "Não consegui salvar."); return; }
  if (inp) inp.value = "";
  toast(remover ? `Acesso de ${PERFIS[perfil].nome} removido.` : `Senha de ${PERFIS[perfil].nome} definida. Passe a senha só para o setor.`);
  carregarAcessos();
}
async function carregarHistorico() {
  const el = $("#historico");
  if (!el) return;
  try {
    const { corpo } = await api("/api/eventos");
    el.innerHTML = corpo.eventos.length ? `<table class="hist-ev"><tbody>${corpo.eventos.map((e) => `<tr><td class="num">${e.quando.slice(8, 10)}/${e.quando.slice(5, 7)} ${new Date(e.quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</td><td>${esc(e.quem)}</td><td>${esc(e.resumo)}</td></tr>`).join("")}</tbody></table>` : `<p class="dica">Nenhuma alteração ainda.</p>`;
  } catch { el.innerHTML = `<p class="dica">Não consegui carregar o histórico.</p>`; }
}

// ---------- MENU DO BOTÃO DIREITO (estilo Windows) ----------
// Mostra todas as opções do GM, posto, célula ou seção num menu pequeno. A opção em negrito é a mesma do clique normal.
// "A vaga ficou aberta" só quando ficou mesmo (o posto pode ter gente sobrando)
let nSimula = 0;
function fraseVaga(d, m) {
  const conta = (dt) => calcularDia(dt, ui.dia).furos.filter((f) => f.posto === d.posto).reduce((n, f) => n + f.faltam, 0);
  return conta({ ...data, _versao: `sim${++nSimula}`, ocorrencias: [...data.ocorrencias, { id: "sim", tipo: m, gm: d.gm, de: ui.dia }] }) > conta(data) ? `A vaga ficou aberta: clique em "Cobrir".` : "Não ficou vaga aberta.";
}
function tirarDoDia(d, m) {
  mudar(`${TIPOS[m]} para ${nomeGm(d.gm)}. ${fraseVaga(d, m)}`, () => {
    data.ocorrencias.push({ id: novoId(), tipo: m, gm: d.gm, de: ui.dia }); // na troca, quem falta é quem está cobrindo; a troca continua valendo
  });
}
// GM à disposição: as vagas abertas no horário dele (um clique para mandar), voltar ao posto de origem, ficha
// (estender horário/HE só depois de ir para um posto: HE sem posto não aparece em lugar nenhum)
function itensDisposicao(d) {
  const cd = calcularDia(data, ui.dia);
      const vagas = cd.furos.filter((f) => { const t = TURNOS.find((x) => x.id === f.turno); return sobrepoe(d.ini, d.fim, t.ini, t.fim) >= 60; });
  const porPosto = new Map(); for (const f of vagas) { if (!porPosto.has(f.posto)) porPosto.set(f.posto, []); porPosto.get(f.posto).push(f.turno); }
  const itens = [...porPosto].sort((a, b) => (a[0] === d.postoOriginal ? -1 : 0) - (b[0] === d.postoOriginal ? -1 : 0)).slice(0, 12)
    .map(([posto, ts]) => ({ t: `Mandar para ${postoPorId(posto).nome} (${ts.map((t) => TURNOS.find((x) => x.id === t).nome.split(" ")[0]).join(" e ")} turno)`, act: "disp-ir", d: { posto } }));
  const orig = d.postoOriginal && postoPorId(d.postoOriginal), faO = orig && cd.fa.find((o) => o.posto === orig.id);
  return [{ t: `${nomeGm(d.gm)} · à disposição ${fmtHm(d.ini)}–${fmtHm(d.fim)}`, act: "ed-nada", desab: true }, { sep: true },
    ...(orig && orig.ativo === false ? [{ t: `${orig.nome} está excluída do cadastro`, act: "ed-nada", desab: true }, { t: `Reativar ${orig.nome} e voltar (vale para todos os dias)`, act: "disp-reativar", d: { posto: orig.id } }, { sep: true }]
      : orig ? [{ t: `Voltar para ${orig.nome}${faO ? ` (fica marcada ${faO.tipo === "FA" ? "em FA" : "fechada"})` : ""}`, act: "disp-voltar", d: { posto: orig.id } }, { sep: true }] : []),
    ...(itens.length ? itens : [{ t: "Nenhuma vaga aberta no horário dele", act: "ed-nada", desab: true }]),
    { sep: true }, { t: "Também dá para arrastar até qualquer posto", act: "ed-nada", desab: true },
    ...(data.ocorrencias.some((o) => o.tipo === "HORARIO" && o.gm === d.gm && o.de === ui.dia) ? [{ sep: true }, { t: "Desfazer a extensão de horário (tirar a HE)", act: "disp-sem-ext", d: { gm: d.gm } }] : []),
    { sep: true }, { t: "Onde está / situação…", act: "mn-busca-gm", d: { gm: d.gm } }, { t: "Ver ficha do GM", act: "abrir-ficha", d: { gm: d.gm } }];
}
// ---------- Como conta o serviço do dia: normal, hora extra ou banco de horas ----------
// HE/BH+ num dia de serviço = a folga é usada nesse dia e a pessoa trabalha por fora, no mesmo posto e horário.
// A folga criada aqui e os lançamentos dela levam a mesma marca (conv), para dar para voltar atrás.
const convDe = (d) => (ehHeLancada(d) && data.ocorrencias.find((o) => o.id === d.origem)?.conv) || "";
function opcoesConta(d) {
  if (!d?.posto || d.nat === "troca" || d.recorrente || soVer()) return [];
  const lanc = ehHeLancada(d), meus = calcularDia(data, ui.dia).designacoes.filter((x) => x.gm === d.gm);
  if (!lanc && meus.some((x) => !ehHeLancada(x) && x.nat !== "troca" && !x.posto)) return []; // parte à disposição: primeiro vai para um posto
  const at = lanc ? d.nat : "normal";
  return [...(!lanc || convDe(d) ? [["normal", "Serviço normal"]] : []), ["he", "Hora extra"], ["bh", "Banco de horas (BH+)"]].map(([k, t]) => ({ k, t, on: k === at }));
}
function contaComo(d) {
  const l = opcoesConta(d); if (!l.length) return "";
  return `<div class="cta-como"><span>Conta como</span><div class="conta-b" role="group" aria-label="Como conta este serviço">${l.map((x) => `<button data-act="conta-como" data-nat="${x.k}" class="${x.k} ${x.on ? "on" : ""}" aria-pressed="${x.on}" tabindex="-1">${x.k === "bh" ? "BH+" : x.t}</button>`).join("")}</div></div>`;
}
function contarComo(d, nat) {
  const op = opcoesConta(d).find((x) => x.k === nat); if (!op || op.on) return;
  const nome = nomeGm(d.gm), rot = nat === "bh" ? "banco de horas (BH+)" : "hora extra", conv = convDe(d);
  if (nat === "normal") { mudar(`${nome}: voltou a ser serviço normal (folga de ${ddmm(ui.dia)} retirada)`, () => { data.ocorrencias = data.ocorrencias.filter((o) => o.conv !== conv); }); return; }
  if (ehHeLancada(d)) { mudar(`${nome}: agora é ${rot}`, () => { for (const o of data.ocorrencias) if (o.id === d.origem || (conv && o.conv === conv && !o.eraHE && o.tipo !== "FOLGA")) o.tipo = nat === "bh" ? "BH_MAIS" : "HE"; }); return; }
  const partes = [];
  for (const x of calcularDia(data, ui.dia).designacoes.filter((x) => x.gm === d.gm && x.nat !== "troca" && !ehHeLancada(x)).sort((a, b) => a.ini - b.ini)) {
    const eraHE = x.nat === "he", u = partes.at(-1); // o que já era hora extra continua hora extra
    if (u && u.fim === x.ini && u.posto === x.posto && u.eraHE === eraHE && u.funcao === (x.funcao || "")) u.fim = x.fim;
    else partes.push({ ini: x.ini, fim: x.fim, posto: x.posto, funcao: x.funcao || "", eraHE, obs: x.obs || "" });
  }
  const min = partes.filter((x) => !x.eraHE).reduce((t, x) => t + x.fim - x.ini, 0);
  mudar(`${nome}: folga em ${ddmm(ui.dia)} e ${fmtHoras(min)} de ${rot}`, () => {
    const c = novoId();
    data.ocorrencias.push({ id: novoId(), tipo: "FOLGA", gm: d.gm, de: ui.dia, conv: c });
    for (const x of partes) data.ocorrencias.push({ id: novoId(), tipo: x.eraHE || nat === "he" ? "HE" : "BH_MAIS", gm: d.gm, de: ui.dia, ini: fmtHm(x.ini), fim: fmtHm(x.fim), posto: x.posto, req: "", conv: c, ...(x.eraHE ? { eraHE: true } : {}), ...(x.funcao ? { funcao: x.funcao } : {}), ...(x.obs ? { obs: x.obs } : {}) });
  });
}
const itensConta = (d) => { const l = opcoesConta(d); return l.length ? [{ t: `Conta como: ${{ normal: "serviço normal", he: "hora extra", bh: "banco de horas (BH+)" }[l.find((x) => x.on)?.k] || ""}`, sub: l.map((x) => ({ t: `${x.on ? "✓ " : ""}${x.t}`, act: "conta-como", d: { nat: x.k } })) }] : []; };
// Dispensar só uma parte do turno: os horários prontos conforme o serviço, ou o formulário para curso, motivo e outro horário
function itensDispensa(d) {
  const meus = calcularDia(data, ui.dia).partes.filter((x) => x.gm === d.gm), [a, b] = faixaDe(calcularDia(data, ui.dia).designacoes.filter((x) => x.gm === d.gm && x.nat !== "he" || x === d)), op = (t, ini, fim) => ({ t, act: "mn-parte", d: { ini: fmtHm(ini), fim: fmtHm(fim) } });
  const pr = [a < 720 && b > 780 && op(`De manhã (até ${fmtHm(780)})`, a, 780), a < 780 && b > 840 && b <= 1200 && op("À tarde (a partir das 13:00)", 780, b), a < 1440 && b > 1440 && op("A partir da meia-noite", 1440, b)].filter(Boolean), noite = b > 1500, dia = noite ? somaDias(ui.dia, 1) : ui.dia;
  return [...meus.map((x) => ({ t: `Tirar ${x.oc.curso ? "o curso" : "a dispensa"} ${horaParte(x.oc)}`, act: "mes-tirar", d: { id: x.oc.id } })),
    { t: "Dispensar em parte do turno", sub: [...(meus.length ? [] : pr), { t: "Curso…", act: "mes-outro", d: { gm: d.gm, dia, aba: "cursos" } }, { t: "Outro horário ou motivo…", act: "mes-outro", d: { gm: d.gm, dia, aba: "dispensas" } }] }];
}
function itensGm(d, turnoId) {
  if (d.posto === null) return itensDisposicao(d);
  const req = valoresCartao(d).req;
  return [
    { t: "Editar horário, REQ e observação…", act: "mn-card", padrao: true },
    { t: "Trocar o GM…", act: "mn-trocar" },
    ...itensPapel(d),
    ...itensConta(d),
    ...(ehHeLancada(d) && emVtr(d.posto) ? [{ t: `Função na HE${d.funcao ? ` (${d.funcao.toLowerCase()})` : ""}`, sub: [["Motorista", "Motorista"], ["Patrulheiro", "Patrulheiro"], ["", "Sem função"]].map(([f, t]) => ({ t: `${d.funcao === f ? "✓ " : ""}${t}`, act: "mn-funcao-he", d: { f } })) }] : []),
    ...(ehHeLancada(d) || d.fixa || !emVtr(d.posto) ? [] : [{ t: `Função${d.funcao ? ` (${d.funcao.toLowerCase()})` : ""}`, sub: [
      ...[["Motorista", "Motorista"], ["Patrulheiro", "Patrulheiro"], ["", "Sem função"]].map(([f, t]) => ({ t: `${d.funcao === f ? "✓ " : ""}${t}`, act: "mn-funcao", d: { f, escopo: "dia" } })),
    ] }]),
    ...itensEstender(d),
    { sep: true },
    ...(d.recorrente ? [{ t: "Não fazer esta HE recorrente hoje", act: "mn-sem-rec" }]
    : ehHeLancada(d) ? itensRemoverHE(d, turnoId).map((x) => ({ ...x, padrao: false }))
      : [{ t: "Tirar do dia", sub: [["FOLGA", "Folga"], ["FALTA", "Faltou"], ["ATESTADO", "Atestado"], ["DISPENSA", "Dispensa"], ["BH_COMP", "Compensação de banco de horas"]].map(([m, t]) => ({ t, act: "mn-tirar", d: { m } })) }, ...itensDispensa(d)]),
    { t: "Remanejar para outro posto…", act: "mn-drawer", d: { acao: "remanej" } },
    { sep: true },
    { t: "Ver ficha do GM", act: "mn-ficha" },
    ...(req ? [{ t: `Ver tudo do REQ ${req}`, act: "mn-req", d: { req } }] : []),
    { t: "Mais opções", sub: [
      { t: "Afastamento (férias, licença, curso)…", act: "mn-drawer", d: { acao: "afast" } },
      { t: "Lotação e horário fixo…", act: "mn-drawer", d: { acao: "lotacao" } },
      { sep: true },
      { t: "Copiar", act: "mn-copiar", atalho: "Ctrl+C" },
      { t: "Copiar a escala do dia dele (WhatsApp)", act: "mn-msg-escala" },
      { t: "Ver histórico desta célula…", act: "mn-hist" }] },
    ...itensGerais(),
  ];
}
function itensPosto(p) {
  const cd = calcularDia(data, ui.dia), fa = cd.fa.find((o) => o.posto === p.id), op = secaoOperacao(data, p.id);
  return [
    ...(op ? [{ t: `Editar a operação ${op.nome}…`, act: "op-editar", d: { secao: op.id } }] : []),
    { t: `Editar ${ehViatura(p) ? "viatura" : "posto"} neste dia…`, act: "mn-posto", d: { aba: "dia" }, padrao: true },
    // FA de viatura é com a logística (aba Viaturas); aqui só fecha posto
    ...(fa ? [{ t: "Voltar a funcionar a partir de hoje", act: "mn-reabrir", d: { oc: fa.id } }]
      : ehViatura(p) ? [] : [{ t: "Fechar o posto hoje", sub: [
        { t: "Mostrar como FECHADO na escala", act: "mn-fechar", d: { tipo: "FECHADO" }, padrao: true },
        { t: "Ocultar da escala e da folha", act: "mn-fechar", d: { tipo: "FECHADO", oculto: "1" } }] }]),
    ...(fa ? [{ t: fa.oculto ? "Mostrar de novo na escala e na folha" : "Ocultar da escala e da folha", act: "mn-ocultar", d: { oc: fa.id } }] : []),
    ...(ehViatura(p) && !fa ? [(() => { const lv = viaturasLivres(p, cd).slice(0, 12);
      return { t: "Usar outra viatura hoje", sub: [...lv.map((v) => ({ t: `${v.prefixo} · ${v.modelo || ""}`, act: "mn-usar-vtr", d: { posto: p.id, pref: String(v.prefixo) } })), ...(lv.length ? [{ sep: true }] : [{ t: (data.frota || []).length ? "Nenhuma livre na frota hoje" : "Frota não cadastrada (aba Viaturas)", act: "ed-nada", desab: true }]), { t: "Digitar o número…", act: "mn-posto", d: { aba: "dia" } }] }; })()] : []),
    { sep: true },
    ...itensMoverPosto(p),
    { sep: true },
    // o cadastro (nome, vagas, excluir de vez) só se mexe na tela Padrões
    { t: `Tirar da escala só em ${ddmm(ui.dia)} (some da escala e da folha)`, act: "mn-fechar", d: { tipo: "FECHADO", oculto: "1" } },
    ...itensGerais(),
  ];
}
function itensPostoPadrao(p) {
  const temNoite = ["t4", "t1"].some((t) => p.vagas?.[t]), temDia = ["t2", "t3"].some((t) => p.vagas?.[t]), nv = p.tipo === "vtr" && !podeUmGm(p) ? 2 : 1;
  return [
    { t: "Editar cadastro (nome, zona, vagas)…", act: "mn-posto", d: { aba: "sempre" }, padrao: true },
    { t: temDia ? "Não usar de dia (tirar as vagas do dia)" : `Usar de dia (${nv} ${nv > 1 ? "vagas" : "vaga"})`, act: "pad-vagas", d: { per: "dia", n: temDia ? "0" : nv } },
    { t: temNoite ? "Não usar à noite (tirar as vagas da noite)" : `Usar à noite (${nv} ${nv > 1 ? "vagas" : "vaga"})`, act: "pad-vagas", d: { per: "noite", n: temNoite ? "0" : nv } },
    ...(p.tipo === "vtr" ? [{ t: podeUmGm(p) ? "Exigir dupla nesta viatura (2 GMs)" : "Pode andar com 1 GM (não avisar falta)", act: "pad-umgm", d: { posto: p.id } }] : []),
    ...(["impar", "par"].includes(ui.padrao?.aba) ? [p.equipes?.length
      ? { t: "Existir nos dois padrões (ímpar e par)", act: "pad-so", d: { qual: "" } }
      : { t: `Existir só no padrão ${ui.padrao.aba === "impar" ? "ímpar" : "par"} (este)`, act: "pad-so", d: { qual: ui.padrao.aba } }] : []),
    { sep: true },
    ...itensMoverPosto(p),
    { t: "Copiar como modelo (para colar em outra seção)", act: "copiar-modelo", d: { id: p.id } },
    { sep: true },
    { t: `Excluir ${ehViatura(p) ? "viatura" : "posto"}…`, act: "mn-excluir-posto" },
    ...itensGerais(),
  ];
}
function mudarVagasPeriodo(p, per, n) {
  const ts = per === "dia" ? ["t2", "t3"] : ["t4", "t1"];
  mudar(`${p.nome}: ${n ? `${n} vaga ${per === "dia" ? "de dia" : "à noite"}` : `sem vaga ${per === "dia" ? "de dia" : "à noite"} (não abre mais falta)`}`, () => { p.vagas = { ...(p.vagas || {}) }; for (const t of ts) p.vagas[t] = n; });
}
function itensCelula(posto, turno) {
  const cd = calcularDia(data, ui.dia), t = TURNOS.find((x) => x.id === turno), p = postoPorId(posto);
  const furo = cd.furos.find((f) => f.posto === posto && f.turno === turno);
  const ops = opcoesVaga(posto, turno);
  const it = [{ t: "Escolher quem cobre…", act: "mn-add", d: { posto, turno, ini: ops[0][0], fim: ops[0][1] }, padrao: true },
    ...(furo ? [{ t: p.tipo === "vtr" && furo.tem === 1 ? "Deixar a viatura com 1 GM neste dia" : "Deixar sem GM neste dia", act: "pend-semgm", d: { posto, turnos: trechoFuro(cd.furos, posto, turno) ? cd.furos.filter((f) => f.posto === posto && ["t2", "t3"].includes(f.turno) === ["t2", "t3"].includes(turno)).map((f) => f.turno).join(",") : turno, dia: ui.dia } }] : [])];
  // estender quem termina antes deste turno; começar mais cedo quem entra depois dele (no mesmo posto)
  const aqui = cd.designacoes.filter((d) => d.posto === posto && d.nat !== "he" && !d.fixa);
  const livre = (d) => !cd.designacoes.some((x) => x !== d && x.gm === d.gm && sobrepoe(x.ini, x.fim, t.ini, t.fim) > 0); // já trabalha em outro lugar nesse horário: não oferece
  const estender = aqui.filter((d) => d.fim === t.ini && livre(d)).map((d) => ({ t: `Estender ${nomeGm(d.gm)} até ${fmtHm(t.fim)} (+${fmtHoras(t.fim - t.ini)} de HE)`, act: "mn-est-cel", d: { des: d.id, fim: fmtHm(t.fim) } }));
  const cedo = aqui.filter((d) => d.ini === t.fim && livre(d)).map((d) => ({ t: `${nomeGm(d.gm)} começa mais cedo, às ${fmtHm(t.ini)} (+${fmtHoras(t.fim - t.ini)} de HE)`, act: "mn-cedo-cel", d: { des: d.id, ini: fmtHm(t.ini) } }));
  return [
    ...(furo || !aqui.some((d) => naColuna(d, t)) ? it : [{ t: "Pôr mais um GM aqui…", act: "mn-add", d: { posto, turno }, padrao: true }]),
    ...(estender.length || cedo.length ? [{ sep: true }, ...estender, ...cedo] : []),
    ...(ui.copiado ? [{ sep: true }, { t: `Colar ${nomeGm(ui.copiado.gm)} aqui`, act: "mn-colar", atalho: "Ctrl+V" }] : []),
    { sep: true },
    { t: "Mais opções", sub: [
      ...ops.slice(1).map(([a, b, r]) => ({ t: `Cobrir só ${r} (${fmtHm(a)}–${fmtHm(b)})…`, act: "mn-add", d: { posto, turno, ini: a, fim: b } })),
      { t: "Cobrir com banco de horas (BH+)…", act: "mn-add", d: { posto, turno, ini: ops[0][0], fim: ops[0][1], nat: "bh" } },
      ...(cd.furos.length ? [{ t: "Preencher furos do dia sozinho", act: "auto", d: { dias: "1" } }] : []),
      { sep: true }, { t: "Ver histórico desta célula…", act: "mn-hist", d: { posto, turno } }, ...itensPosto(p).slice(0, 1)] },
    ...itensGerais(),
  ];
}
// submenu longo: sobe o que for preciso para caber na tela
document.addEventListener("mouseover", (e) => {
  const sub = e.target.closest?.("#menu .mn-sub"); if (!sub || celular()) return; const fly = sub.querySelector(":scope > .mn-fly"); if (!fly) return;
  requestAnimationFrame(() => { fly.style.top = "-5px"; const r = fly.getBoundingClientRect(), passa = r.bottom - (innerHeight - 8); if (passa > 0) fly.style.top = `${-5 - Math.min(passa, r.top - 8)}px`; });
});
// Barra de fórmulas (modo folha): a célula selecionada por extenso, como numa planilha
function textoFormula(el) {
  const chipEl = el.closest?.("button.chip[data-des]"), td = el.closest?.("table.quadro td[data-posto]"), pgm = el.closest?.(".pgm[data-gm]");
  if (pgm) { const g = gmPorId(pgm.dataset.gm), cel = pgm.closest("td[data-pposto]"), p = cel && postoPorId(cel.dataset.pposto), v = vigente(g, ui.padrao?.desde || ui.dia);
    return [p?.nome, cel?.dataset.pper === "noite" ? "noite" : "dia", g?.nome, textoHorario(v.lotacao?.segmentos), v.lotacao?.funcao].filter(Boolean).join(" · "); }
  if (!td) { const pc = el.closest?.("td[data-pposto]"); if (pc) { const p = postoPorId(pc.dataset.pposto); return `${p?.nome} · ${pc.dataset.pper} · vazio`; } return ""; }
  const p = postoPorId(td.dataset.posto), t = TURNOS.find((x) => x.id === td.dataset.turno), cab = `${nomeNoDia(p, calcularDia(data, ui.dia))} · ${t?.nome.toLowerCase()}`;
  if (chipEl) { const d = ui.desMap?.get(chipEl.dataset.des); if (!d) return cab;
    const nat = { he: d.fixa ? "HE fixa" : "hora extra", bh: "banco de horas (BH+)", troca: `troca · titular ${nomeGm(d.titular)}` }[d.nat] || "";
    return [cab, nomeGm(d.gm), `${fmtHm(d.ini)}–${fmtHm(d.fim)}`, d.funcao, nat, d.remanejado ? "remanejado" : "", d.req ? `REQ ${d.req}` : "", d.obs].filter(Boolean).join(" · "); }
  return `${cab} · ${td.dataset.av || "vazio"}`;
}
function atualizarFormula(el) { const f = $("#formula-txt"); if (!modoFolha()) return; realcarCelula(el); if (!f) return; const t = textoFormula(el); if (t) { f.textContent = t; f.title = t; } }
// linha e coluna da célula selecionada ficam realçadas, como no Excel
function realcarCelula(el) {
  const td = el.closest?.("table.quadro td[data-turno], table.quadro td[data-pposto]"); if (!td) return;
  document.querySelectorAll("table.quadro .sel-lin, table.quadro .sel-col").forEach((x) => x.classList.remove("sel-lin", "sel-col"));
  td.parentElement.querySelector("th")?.classList.add("sel-lin");
  const tab = td.closest("table"), i = [...td.parentElement.children].indexOf(td);
  tab.querySelector("thead tr")?.children[i]?.classList.add("sel-col");
}
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => atualizarFormula(e.target));
  document.addEventListener("click", (e) => { if (e.target.closest?.("table.quadro")) atualizarFormula(e.target); }, true);
}
// Ctrl+P no quadro, na escala de quem só vê e na G2: vai para a Folha e abre a impressão (sem precisar trocar de aba)
if (typeof document !== "undefined") document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "p" || !["quadro", "ver", "g2"].includes(ui.view)) return;
  e.preventDefault(); imprimirFolha();
});
// Toque longo (celular): abre o mesmo menu do botão direito. O Android já manda "contextmenu"; o iPhone não.
const toque = { t: 0, x: 0, y: 0, alvo: null, veio: false };
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch") return;
  clearTimeout(toque.t); Object.assign(toque, { x: e.clientX, y: e.clientY, alvo: e.target, veio: false, inicio: Date.now() });
  toque.t = setTimeout(() => {
    if (toque.veio || !toque.alvo?.isConnected || toque.alvo.closest("input, textarea, select")) return;
    toque.alvo.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: toque.x, clientY: toque.y }));
    ui.ignorarClique = Date.now(); ui.ignorarToque = true; // o dedo saindo não vira clique
  }, 550);
});
const cancelarToque = (e) => { if (e.type !== "pointermove" || Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10) clearTimeout(toque.t); };
document.addEventListener("pointermove", cancelarToque, { passive: true });
document.addEventListener("pointerup", cancelarToque); document.addEventListener("pointercancel", cancelarToque);
document.addEventListener("contextmenu", (e) => { toque.veio = true; clearTimeout(toque.t); if (Date.now() - (toque.inicio || 0) < 2000) { ui.ignorarClique = Date.now(); ui.ignorarToque = true; } }, true);
document.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch") toque.inicio = 0; }, true);
// depois do toque longo, o dedo saindo não pode "clicar" na opção que ficou embaixo dele
document.addEventListener("touchend", (e) => { if (ui.ignorarToque && Date.now() - ui.ignorarClique < 6000) { e.preventDefault(); ui.ignorarClique = 0; ui.ignorarToque = false; } }, { passive: false });
// ---------- ORDENAR SEÇÕES E POSTOS ----------
// Arrastar pelo nome: seção sobre outra seção = vai para antes dela; posto sobre outro posto = antes dele (pode trocar de seção);
// posto sobre o nome de uma seção = vai para o topo dela.
// A linha descola e segue o mouse; as outras abrem espaço onde ela vai cair. Vale na alça ⠿ ou em qualquer parte do nome.
const ordem = { p: null };
document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || soVer() || ui.colando) return;
  const al = e.target.closest?.(".alca"), th = al || (e.pointerType === "mouse" ? e.target.closest?.("table.quadro th.posto, table.quadro tr.secao > th") : null); if (!th || (!al && e.target.closest(".link, input"))) return;
  const tr = th.closest("tr"), chave = chaveLinha(tr); if (!chave) return;
  ordem.p = { tr, chave, secao: chave.startsWith("s:") ? chave.slice(2) : "", x0: e.clientX, y0: e.clientY, ativo: false };
});
function iniciarOrdem(e) {
  const o = ordem.p, trs = [...o.tr.parentElement.children].filter((x) => chaveLinha(x)), sy = scrollY;
  o.tr.parentElement.getAnimations({ subtree: true }).forEach((a) => a.finish()); // mede as linhas paradas no lugar certo
  o.ativo = true; fecharPop(); fecharMenu(); fecharEditor(); document.getSelection()?.removeAllRanges();
  o.z = zoomDe(o.tr); o.itens = trs.map((tr) => { const r = tr.getBoundingClientRect(); return { tr, k: chaveLinha(tr), top: r.top + sy, h: r.height }; });
  o.i = trs.indexOf(o.tr); const r = o.tr.getBoundingClientRect(); o.dx = o.x0 - r.left; o.dy = o.y0 - r.top; o.x = r.left; o.y = r.top; o.mx = e.clientX; o.my = e.clientY; o.alvo = o.i;
  o.n = 1; if (o.secao) while (o.itens[o.i + o.n] && !o.itens[o.i + o.n].k.startsWith("s:")) o.n++; // a seção leva os postos dela
  o.h = o.itens.slice(o.i, o.i + o.n).reduce((t, x) => t + x.h, 0);
  o.f = copiaSolta(o.tr); if (o.n > 1) o.f.insertAdjacentHTML("beforeend", `<div class="fant-dica">+ ${o.n - 1} ${o.n === 2 ? "linha" : "linhas"} da seção</div>`);
  document.body.classList.add("arrastando", "ordenando"); o.itens.slice(o.i, o.i + o.n).forEach((x) => x.tr.classList.add("vaga-linha"));
  const passo = () => {
    if (ordem.p !== o || !o.ativo) return; if (o.rolar) window.scrollBy(0, o.rolar);
    const k = semAnim() ? 1 : 0.4; o.y += (o.my - o.dy - o.y) * k; o.x += ((o.mx - o.x0) * 0.15 + r.left - o.x) * k;
    o.f.style.transform = `translate(${o.x}px, ${o.y}px) scale(1.01)`; abrirEspaco(o); o.raf = requestAnimationFrame(passo);
  };
  o.raf = requestAnimationFrame(passo);
}
function abrirEspaco(o) {
  const y = o.my + scrollY; let k = o.itens.length;
  for (let i = 0; i < o.itens.length; i++) { const x = o.itens[i]; if (o.secao && !x.k.startsWith("s:")) continue;
    let h = x.h; if (o.secao) for (let j = i + 1; o.itens[j] && !o.itens[j].k.startsWith("s:"); j++) h += o.itens[j].h;
    if (y < x.top + (!o.secao ? h / 2 : i < o.i ? h : 0)) { k = i; break; } }  // seção: basta entrar na outra para trocar
  if (!o.secao && k === 0) k = 1; // acima da primeira seção não há onde ficar
  if (k > o.i && k < o.i + o.n) k = o.i;
  if (k === o.alvo) return; o.alvo = k;
  const fim = o.i + o.n;
  o.itens.forEach((x, i) => { if (i >= o.i && i < fim) return; const dy = k > fim && i >= fim && i < k ? -o.h : k < o.i && i >= k && i < o.i ? o.h : 0; x.tr.style.transform = dy ? `translateY(${dy / o.z}px)` : ""; });
}
function encerrarOrdem(soltar) {
  const o = ordem.p; ordem.p = null; if (!o?.ativo) return;
  cancelAnimationFrame(o.raf); document.body.classList.remove("arrastando", "ordenando"); ui.ignorarClique = Date.now();
  const mudou = soltar && (o.alvo < o.i || o.alvo > o.i + o.n), limpar = () => o.itens.forEach((x) => { x.tr.style.transform = ""; x.tr.classList.remove("vaga-linha"); });
  if (!mudou) { limpar(); o.f.remove(); return; }
  const prox = o.itens[o.alvo], secDe = (i) => { for (let j = i; j >= 0; j--) if (o.itens[j].k.startsWith("s:")) return o.itens[j].k.slice(2); return ""; };
  o.f.remove();
  if (o.secao) moverSecao(o.secao, prox ? prox.k.slice(2) : "");
  else if (prox && !prox.k.startsWith("s:")) moverPosto(o.chave, postoPorId(prox.k).secao, prox.k);
  else moverPosto(o.chave, secDe(o.alvo - 1), "");
  limpar();
}
document.addEventListener("pointermove", (e) => {
  const o = ordem.p; if (!o) return;
  if (!o.ativo) { if (Math.hypot(e.clientX - o.x0, e.clientY - o.y0) < 6) return; iniciarOrdem(e); }
  e.preventDefault(); o.mx = e.clientX; o.my = e.clientY; o.rolar = e.clientY < 110 ? -12 : e.clientY > innerHeight - 80 ? 12 : 0;
});
document.addEventListener("pointerup", (e) => { const o = ordem.p; if (o?.ativo) { o.my = e.clientY; abrirEspaco(o); } encerrarOrdem(true); });
document.addEventListener("pointercancel", () => encerrarOrdem(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ordem.p?.ativo) { e.stopImmediatePropagation(); encerrarOrdem(false); } }, true);
function moverSecao(id, antesDe, como) { // antesDe = id da seção (ou "" para o fim)
  const sec = data.secoes.find((x) => x.id === id); if (!sec || id === antesDe) return;
  const alvo = antesDe ? data.secoes.find((x) => x.id === antesDe) : null;
  mudar(`${sec.operacao ? "Operação" : "Seção"} ${sec.nome} ${como || (alvo ? `movida para antes de ${alvo.nome}` : "movida para o fim")}`, () => {
    data.secoes.splice(data.secoes.indexOf(sec), 1);
    data.secoes.splice(alvo ? data.secoes.indexOf(alvo) : data.secoes.length, 0, sec);
  });
}
function moverPosto(id, secaoId, antesDe) { // antesDe = id do posto (ou "" para o fim da seção)
  const p = postoPorId(id); if (!p || id === antesDe) return;
  const sec = data.secoes.find((x) => x.id === secaoId), alvo = antesDe ? postoPorId(antesDe) : null;
  if (secaoId !== p.secao && (sec?.operacao || secaoOperacao(data, id))) { render(); toast(sec?.operacao ? `Para levar ${p.nome} para a operação, use “+ equipe / viatura” na faixa dela.` : `${p.nome} é da operação e só existe nela.`); return; }
  mudar(`${p.nome} ${alvo ? `movido para antes de ${alvo.nome}` : `movido para o fim de ${sec?.nome || "seção"}`}`, () => {
    data.postos.splice(data.postos.indexOf(p), 1);
    p.secao = secaoId;
    let i;
    if (alvo) i = data.postos.indexOf(alvo);
    else { const ult = data.postos.map((x, k) => [x, k]).filter(([x]) => x.secao === secaoId).pop(); i = ult ? ult[1] + 1 : data.postos.length; }
    data.postos.splice(i, 0, p);
  });
}
// As seções que aparecem na tela, na ordem: operação de outro dia fica escondida e não conta para subir ou descer
const secoesNaTela = () => { const l = [...document.querySelectorAll("table.quadro tr.secao .secao-btn[data-secao]")].map((b) => data.secoes.find((x) => x.id === b.dataset.secao)).filter(Boolean); return l.length ? l : data.secoes.filter((s) => (ui.view === "padroes" ? !s.operacao : opNoDia(s, ui.dia))); };
function passoSecao(id, d) { const l = secoesNaTela(), i = l.findIndex((x) => x.id === id), alvo = l[i + d]; if (i < 0 || !alvo) return; moverSecao(id, d < 0 ? alvo.id : l[i + 2]?.id || "", d < 0 ? "subiu" : "desceu"); }
const itensMoverSecao = (id) => {
  const l = secoesNaTela(), i = l.findIndex((x) => x.id === id);
  return [{ t: "Mover", sub: [
    { t: "Subir", act: "mn-secao-mover", d: { secao: id, d: "-1" }, desab: i <= 0 }, { t: "Descer", act: "mn-secao-mover", d: { secao: id, d: "1" }, desab: i === l.length - 1 },
    { t: "Mover para o topo", act: "ord-sec", d: { id, antes: i <= 0 ? "" : l[0].id }, desab: i <= 0 }, { sep: true },
    ...l.filter((x, k) => k !== i && k !== i + 1).map((x) => ({ t: `antes de ${x.nome}`, act: "ord-sec", d: { id, antes: x.id } })), { t: "para o fim", act: "ord-sec", d: { id, antes: "" } }] }];
};
const itensMoverPosto = (p) => {
  const todos = data.postos.filter((x) => x.secao === p.secao), i = todos.indexOf(p), irmaos = todos.filter((x) => x.ativo !== false);
  return [{ t: "Mover", sub: [
    { t: "Subir", act: "mn-mover", d: { d: "-1" }, desab: i <= 0 }, { t: "Descer", act: "mn-mover", d: { d: "1" }, desab: i >= todos.length - 1 },
    { t: "Mover para o topo da seção", act: "ord-posto", d: { id: p.id, sec: p.secao, antes: irmaos[0]?.id || "" }, desab: irmaos[0] === p }] },
    ...(secaoOperacao(data, p.id) ? [] : [{ t: "Passar para outra seção", sub: data.secoes.filter((x) => x.id !== p.secao && !x.operacao).map((x) => ({ t: x.nome, act: "ord-posto", d: { id: p.id, sec: x.id, antes: "" } })) }])];
};
function itensSecao(id) {
  const s = data.secoes.find((x) => x.id === id);
  if (s?.operacao) return [{ t: "Editar a operação…", act: "op-editar", d: { secao: id }, padrao: true }, { t: "Repetir em outro dia…", act: "op-repetir", d: { secao: id } }, ...itensMoverSecao(id), { sep: true }, { t: "Excluir a operação…", act: "op-excluir", d: { secao: id } }, ...itensGerais()];
  return [
    { t: "Renomear", act: "mn-secao-nome", d: { secao: id }, padrao: true },
    { t: "Novo posto ou viatura…", act: "mn-secao", d: { secao: id } },
    ...(ui.modeloCopiado && postoPorId(ui.modeloCopiado) ? [{ t: `Colar modelo de ${postoPorId(ui.modeloCopiado).nome} aqui…`, act: "colar-modelo", d: { secao: id } }] : []),
    { t: s.grupamento ? "✓ Destacada como grupamento" : "Destacar como grupamento", act: "secao-grupo", d: { secao: id } },
    { sep: true },
    ...itensMoverSecao(id),
    { sep: true },
    { t: "Excluir seção…", act: "mn-secao", d: { secao: id, excluir: "1" } },
    ...itensGerais(),
  ];
}
const itensGerais = () => desfazer.length || refazer.length ? [{ sep: true }, ...(desfazer.length ? [{ t: "Desfazer", act: "desfazer", atalho: "Ctrl+Z" }] : []), ...(refazer.length ? [{ t: "Refazer", act: "refazer", atalho: "Ctrl+Y" }] : [])] : [];

const TRACO_MN = { grade: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14", editar: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3", trocar: "M4 8h14l-4-4M20 16H6l4 4", hora: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", mais: "M12 5v14M5 12h14", tirar: "M6 6l12 12M18 6L6 18", ir: "M4 12h15M13 6l6 6-6 6", ficha: "M12 11a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3-7 8-7s8 3 8 7", pontos: "M5 12h.01M12 12h.01M19 12h.01", lixo: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", mover: "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4", copiar: "M9 9h11v11H9zM5 15H4V4h11v1", relogio: "M4 12a8 8 0 108-8 8 8 0 00-7 4M4 4v4h4M12 8v4l3 2", desfazer: "M9 7L4 12l5 5M4 12h10a6 6 0 010 12", fone: "M8 3H5a2 2 0 00-2 2c0 9 7 16 16 16a2 2 0 002-2v-3l-5-2-2 2a12 12 0 01-6-6l2-2z", ok: "M5 13l4 4L19 7", imprimir: "M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z", agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", busca: "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5", olho: "M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z", fechar: "M6 11V8a6 6 0 0112 0v3M5 11h14v10H5z", carro: "M4 16v-4l2-6h12l2 6v4zM4 12h16M7 19v-3M17 19v-3", trocarHe: "M4 7h16M4 12h10M4 17h16", engre: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3", aviso: "M12 3l10 18H2zM12 10v5M12 18h.01" };
const ICONE_ACT = { "mn-parte": "agenda", "mes-outro": "agenda", "mes-tirar": "tirar", "mn-card": "editar", "mn-posto": "editar", "op-editar": "editar", "mn-secao-nome": "editar", "pad-editar": "editar", "cab-abrir": "editar", "mn-trocar": "trocar", "pad-trocar": "trocar", "disp-voltar": "desfazer", "conta-como": "trocarHe", "mn-remover-he": "tirar", "mn-remover-turno": "tirar", "mn-sem-rec": "tirar", "mn-drawer": "ir", "disp-ir": "ir", "mn-ficha": "ficha", "abrir-ficha": "ficha", "mini-abrir": "olho", "ir-dia": "agenda", "ps-abrir": "ok", "dia-fin": "ok", "dia-imprimir": "imprimir", "pn-varios": "agenda", "turno-furo": "mais", "turno-copiar": "copiar", "hr-gm": "hora", "mn-busca-gm": "busca", "fr-reservar": "agenda", "fr-ver": "olho", "fr-del": "lixo", "pad-ficha": "ficha", "mn-req": "busca", "mn-add": "mais", "mn-secao": "mais", "op-nova": "mais", "op-papel-outro": "editar", "pad-novo": "mais", "pad-novo-gm": "ficha", "mn-colar": "copiar", "mn-copiar": "copiar", "copiar-modelo": "copiar", "colar-modelo": "copiar", "pend-copiar": "copiar", "mn-hist": "relogio", desfazer: "desfazer", refazer: "ir", "mes-tirar": "tirar", "mes-folga": "agenda", "mes-troca": "trocar", "mes-outro": "editar", "vaga-quadro": "olho", imprimir: "imprimir", "rst-abrir": "desfazer", "pend-copiar-of": "fone", "pend-lancar": "ok", "pend-he": "ok", "pend-rem": "ok", "pend-aceitar-dia": "ok", "pend-oferecer": "ok", "mn-estender": "hora", "mn-outro-horario": "hora", "msgs-abrir": "fone", "mn-msg-escala": "fone", "pend-semgm": "tirar", "pend-mais": "ficha", "mn-fechar": "olho", "mn-ocultar": "olho", "mn-reabrir": "ok", "fin-abrir": "ok", "fin-reabrir": "fechar", "mu-abrir": "relogio", "ps-abrir": "ir", "lt-abrir": "agenda", auto: "trocarHe", "ir-hoje": "agenda", "imprimir-folha": "imprimir", "busca-gm": "busca", "mn-busca-gm": "busca", "rv-abrir": "carro", "fr-reservar": "agenda", "mn-est-cel": "hora", "mn-cedo-cel": "hora", "secao-grupo": "carro", "pad-umgm": "ficha", "pad-so": "agenda", "pad-vagas": "hora", "mn-excluir-posto": "lixo", "op-excluir": "lixo", "pad-apagar": "lixo", "fr-del": "lixo", "pad-saiu": "tirar", inteira: "olho", "so-furos-t": "aviso", "mb-nav": "ir", letra: "engre", "letra-nomes": "engre", "mb-sair": "ir" };
const ICONE_SUB = [[/^Conta como/, "trocarHe"], [/^Função/, "engre"], [/^Estender/, "hora"], [/^Tirar/, "tirar"], [/^Mais opções/, "pontos"], [/^Mover/, "mover"], [/^Passar para outra/, "ir"], [/^Imprimir/, "imprimir"], [/^Copiar/, "copiar"], [/^Férias/, "agenda"], [/^Fechar/, "fechar"], [/^Usar outra/, "carro"], [/lançar|^Lançar/i, "ok"], [/^Legenda/, "olho"]];
const PERIGO_ACT = /^(mn-remover-he|mn-remover-turno|mn-sem-rec|mn-excluir-posto|op-excluir|pad-apagar|pad-saiu|fr-del)$/;
function rotuloItem(i, comIcone) {
  const marca = i.t.startsWith("✓ "), t = marca ? i.t.slice(2) : i.t, m = t.match(/^(.{4,}?)( \([^()]*\)| · hora extra)$/);
  const act = i.act === "mb" ? i.d.a : i.act, nome = /^Pôr /.test(t) ? "mais" : i.sub ? ICONE_SUB.find(([r]) => r.test(t))?.[1] : i.d?.excluir ? "lixo" : ICONE_ACT[act];
  const ico = !comIcone ? "" : `<span class="mn-ico">${marca ? "✓ " : nome && !(i.desab && i.act === "ed-nada") ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TRACO_MN[nome]}"/></svg>` : ""}</span>`;
  return `${ico}<span class="mn-t">${m ? `${esc(m[1])}<small>${esc(m[2])}</small>` : esc(t)}</span>`;
}
function htmlItens(itens) {
  // sem linhas inúteis: "Subir" no primeiro da lista e afins somem; separador nunca fica solto
  itens = itens.filter((i) => !(i.desab && /^(mn-mover|mn-secao-mover|ord-posto|ord-sec)$/.test(i.act))).filter((i, n, l) => !i.sep || (n && n < l.length - 1 && !l[n + 1].sep));
  const ico = itens.some((i) => !i.sep && (i.t.startsWith("✓ ") || i.sub || i.d?.excluir || ICONE_ACT[i.act === "mb" ? i.d.a : i.act]));
  return itens.map((i) => {
    if (i.sep) return `<div class="mn-sep" role="separator"></div>`;
    const dados = Object.entries(i.d || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
    if (i.sub) return `<div class="mn-sub"><button class="mn-item" role="menuitem" aria-haspopup="menu" aria-expanded="false">${rotuloItem(i, ico)}<span class="mn-seta" aria-hidden="true">›</span></button><div class="mn-fly" role="menu">${htmlItens(i.sub)}</div></div>`;
    return `<button class="mn-item ${i.padrao ? "padrao" : ""} ${PERIGO_ACT.test(i.act) || i.d?.excluir ? "perigo" : ""} ${i.act === "ed-nada" && i.desab ? "mn-fala" : ""} ${i.cls || ""}" role="menuitem" data-act="${i.act}"${dados} ${i.desab ? "disabled" : ""}>${rotuloItem(i, ico && !(i.act === "ed-nada" && i.desab))}${i.atalho ? `<span class="mn-atalho">${i.atalho}</span>` : ""}</button>`;
  }).join("");
}
// No celular, menus, caixinhas e escolha de GM abrem como folha embaixo da tela, com o fundo escurecido
// O botão "voltar" do celular fecha a janela aberta em vez de sair da tela
if (typeof document !== "undefined") {
  let camada = false, t = 0;
  const abertas = () => ["#menu", "#pop", "#inline", "#drawer"].some((q) => { const e = $(q); return e && !e.hidden; });
  const conferir = () => {
    try {
      const a = abertas();
      if (a && !camada && celular()) { camada = true; history.pushState({ camada: 1 }, "", location.href); }
      else if (!a && camada) { camada = false; if (history.state?.camada) history.back(); }
    } catch { /* navegador sem histórico */ }
  };
  addEventListener("popstate", () => { if (!camada) return; camada = false; if (abertas()) { fecharMenu(); fecharPop(); fecharEditor(); if (ui.drawer) { ui.drawer = null; render(); } } });
  const ob = new MutationObserver(() => { clearTimeout(t); t = setTimeout(conferir, 80); });
  for (const q of ["#menu", "#pop", "#inline", "#drawer"]) { const e = $(q); if (e) ob.observe(e, { attributes: true, attributeFilter: ["hidden"] }); }
}
// palavra comprida demais para a coluna do celular ganha um ponto de quebra depois da vogal do meio (VIDEOMONI-TORAMENTO)
const nomeCel = (h) => (celular() ? h.replace(/[A-ZÀ-Ú]{12,}/g, (w) => { let i = Math.ceil(w.length / 2); while (i < w.length - 3 && !/[AEIOUÃÕÁÉÍÓÚÂÊÔ]/.test(w[i - 1])) i++; return w.slice(0, i) + "&shy;" + w.slice(i); }) : h);
const horaCel = (t) => (celular() ? t.replace(/(\d\d):00/g, "$1") : t); // no celular "07–19" cabe ao lado do nome
const celular = () => typeof innerWidth !== "undefined" && innerWidth <= 760;
// De quem é o menu: nome em cima e, menor, onde e quando
function tituloMenu(itens, alvo, ctx) {
  if (itens[0]?.act === "ed-nada") return null; // já começa com a própria frase
  if (ctx?.tit) return ctx.tit;
  if (ctx?.mb === "perfil") return [nomeUsuario(), nomeSetor(perfilAtual())];
  if (ctx?.mb) return celular() ? [MENUS.find(([k]) => k === ctx.mb)?.[1], ""] : null;
  const ch = alvo?.closest?.("button.chip[data-des]"), d = ch && ui.desMap?.get(ch.dataset.des), pg = alvo?.closest?.(".pgm[data-gm]"), sec = alvo?.closest?.(".secao-btn[data-secao]"), td = alvo?.closest?.("td[data-posto][data-turno]"), pb = alvo?.closest?.(".posto-btn[data-posto]");
  if (d) return [nomeGm(d.gm), `${postoPorId(d.posto)?.nome || "À disposição"} · ${fmtHm(d.ini)}–${fmtHm(d.fim)}`];
  if (pg) { const v = vigente(gmPorId(pg.dataset.gm), ui.padrao?.desde || ui.dia); return [nomeGm(pg.dataset.gm), [postoPorId(v.lotacao?.posto)?.nome, textoHorario(v.lotacao?.segmentos)].filter(Boolean).join(" · ")]; }
  if (sec) return [data.secoes.find((x) => x.id === sec.dataset.secao)?.nome || "Seção", ""];
  if (td) { const t = TURNOS.find((x) => x.id === td.dataset.turno); return [postoPorId(td.dataset.posto)?.nome, `${t.nome.toLowerCase()} · ${fmtHm(t.ini)}–${fmtHm(t.fim)}`]; }
  if (pb) return [postoPorId(pb.dataset.posto)?.nome, ui.view === "padroes" ? "modelo da escala" : `só em ${ddmm(ui.dia)}`];
  return null;
}
function abrirMenu(itens, x, y, alvo, ctx) {
  const m = $("#menu");
  ui.menu = { alvo, ...ctx, aberto: Date.now() };
  m.innerHTML = htmlItens(itens);
  m.hidden = false;
  m.style.left = "0px"; m.style.top = "0px";
  const tit = tituloMenu(itens, alvo, ctx);
  if (tit) m.insertAdjacentHTML("afterbegin", `<p class="mn-cab"><b>${esc(tit[0])}</b>${tit[1] ? `<small>${esc(tit[1])}</small>` : ""}</p>`);
  if (celular()) { m.classList.remove("abre-esq"); m.scrollTop = 0; return; }
  const w = m.offsetWidth, h = m.offsetHeight;
  const pd = ctx?.drop?.td?.getBoundingClientRect?.(); // soltou um GM: o menu fica ao lado da célula, sem cobrir o nome
  if (pd) { y = pd.top; x = pd.right + 8 + w < innerWidth ? pd.right + 8 : Math.max(4, pd.left - w - 8); }
  const L = Math.max(4, Math.min(x, innerWidth - w - 4)), T = Math.max(4, Math.min(y, innerHeight - h - 4));
  m.style.transformOrigin = `${Math.max(0, Math.min(w, x - L))}px ${Math.max(0, Math.min(h, y - T))}px`;
  m.style.left = L + "px"; m.style.top = T + "px";
  m.classList.toggle("abre-esq", L + w + 220 > innerWidth);
  m.querySelector(".mn-item:not([disabled])")?.focus();
}
function fecharMenu() { const m = $("#menu"); if (m && !m.hidden) { $(".mes-sel")?.classList.remove("mes-sel"); m.hidden = true; m.innerHTML = ""; ui.menu = null; if (arr.pouso) setTimeout(() => { const p = arr.pouso; if (p && !ui.menu) { arr.pouso = null; voltarFantasma(p.el, p.origem); } }, 40); } }

document.addEventListener("pointerdown", () => { ui.focoAntes = document.activeElement; }, true); // campo que já estava em uso mantém o menu do navegador (colar)
document.addEventListener("contextmenu", (e) => {
  // menu normal do navegador só em campos de texto, texto selecionado (copiar) ou com Shift
  if (e.target.closest("#menu")) { e.preventDefault(); e.stopImmediatePropagation(); const it = e.target.closest(".mn-item:not([disabled])"); if (it) it.click(); return; } // como no Windows: botão direito na opção = escolher
  if (e.shiftKey || (e.target.closest("input, textarea, select") && !(e.target.closest("table.fr") && e.target !== ui.focoAntes)) || String(getSelection?.() || "").trim()) return;
  if (somenteLeitura() && !editaFrota()) { menuSoVer(e); return; }
  if (trancado() && e.target.closest("main")) { e.preventDefault(); pedirEdicao(); return; }
  const liEd = e.target.closest("#ed-lista li[data-i]");
  if (liEd) { e.preventDefault(); menuSugestao(Number(liEd.dataset.i), liEd, e.clientX, e.clientY); return; }
  if (e.target.closest("#inline")) { e.preventDefault(); ui.proxies = []; const it = itensDosBotoes($("#inline")).slice(0, 12); if (it.length) abrirMenu(it, e.clientX, e.clientY, $("#inline"), {}); return; }
  if (e.target.closest("#pop, #drawer")) { menuGenerico(e); return; }
  const chipEl = e.target.closest("button.chip[data-des]"), tr = e.target.closest("table.quadro tr");
  // a linha inteira conta: passar o mouse em qualquer parte da seção ou do nome do posto abre o menu dela
  const postoEl = e.target.closest(".posto-btn") || e.target.closest("table.quadro th.posto")?.querySelector(".posto-btn");
  const secEl = e.target.closest(".secao-btn") || (tr?.classList.contains("secao") ? tr.querySelector(".secao-btn[data-secao]") : null);
  const cel = e.target.closest("table.quadro td[data-posto], .int-cel:not(.int-fa)");
  const alvo = chipEl || postoEl || secEl || cel;
  if (!alvo) { menuGenerico(e); return; }
  e.preventDefault();
  fecharPop();
  const r = alvo.getBoundingClientRect();
  const x = e.clientX || r.left + 8, y = e.clientY || r.bottom; // teclado (Shift+F10) não informa posição
  if (chipEl) { const d = ui.desMap.get(chipEl.dataset.des); if (d) { const tr = itensTrechos(chipEl, d); abrirMenu([...itensGm(d, chipEl.closest("td[data-turno], .int-cel")?.dataset.turno), ...(tr.length ? [{ sep: true }, ...tr] : [])], x, y, chipEl, { des: d }); } }
  else if (postoEl) abrirMenu((ui.view === "padroes" ? itensPostoPadrao : itensPosto)(postoPorId(postoEl.dataset.posto)), x, y, postoEl, { posto: postoEl.dataset.posto });
  else if (secEl) abrirMenu(itensSecao(secEl.dataset.secao), x, y, secEl, {});
  else abrirMenu(itensCelula(cel.dataset.posto, cel.dataset.turno), x, y, cel, { posto: cel.dataset.posto });
});
const tituloDia = (dia) => `${SEMANA[diaSemana(dia)].toLowerCase()} ${ddmm(dia)}`;
function itensDia(dia) { // calendário do Resumo
  const fut = dia >= hojeBase(), fin = diaFinalizado(data, dia);
  return [{ t: "Ver resumo da escala", act: "mini-abrir", d: { dia } }, { t: "Abrir no quadro", act: "ir-dia", d: { dia } },
    ...(fut && !fin && semOferta(dia).length ? [{ t: "Montar passo a passo…", act: "ps-abrir", d: { dia } }] : []),
    { sep: true }, fin ? { t: "Reabrir a escala", act: "dia-fin", d: { dia, reabrir: "1" } } : { t: "Conferir e finalizar…", act: "dia-fin", d: { dia } },
    { t: "Imprimir a folha", act: "dia-imprimir", d: { dia } },
    ...(fut ? [{ sep: true }, { t: ui.pnVarios ? "Parar de escolher vários dias" : "Escolher vários dias", act: "pn-varios" }] : []), ...itensGerais()];
}
const itensFora = (gm) => { const l = itensMes(gm, ui.dia).filter((i) => i.act !== "ir-dia"); if (l.at(-1)?.sep) l.pop(); return [...l, { sep: true }, { t: "Ver ficha do GM", act: "abrir-ficha", d: { gm } }, ...itensGerais()]; }; // quem está fora da escala
function itensVaga(li, alvo) { // vaga do Resumo
  const b = (alvo.closest("[data-act=pend-pergunta]") || li.querySelector("[data-act=pend-pergunta]")), v = li.querySelector("[data-act=vg-mais]")?.dataset; if (!v) return null;
  const px = (el, t, padrao) => ({ t, act: "mn-proxy", d: { i: String(ui.proxies.push(el) - 1) }, padrao }), { posto, dia, turnos, k } = v, gm = b?.dataset.gm;
  return { tit: [postoPorId(posto)?.nome || "", li.querySelector(".pinfo .meta")?.textContent || ""], itens: [...(b ? [px(b, `${b.dataset.via === "rem" ? "Remanejar" : "Chamar"} ${nomeGm(gm)}…`, true)] : []), ...(k ? [{ t: v.outra, act: "pend-mais", d: { k } }] : []), { t: `${v.sem} (só neste dia)`, act: "pend-semgm", d: { posto, turnos, dia } }, { sep: true },
    { t: "Ver no quadro", act: "vaga-quadro", d: { posto, dia } }, ...(gm ? [{ t: `Ver ficha de ${nomeGm(gm)}`, act: "abrir-ficha", d: { gm } }] : []), ...itensGerais()] };
}
function abrirMenuPad(e, g, alvo) { e.preventDefault(); fecharPop(); const v = vigente(g, ui.padrao.desde); abrirMenu(itensPadraoGm(g), e.clientX, e.clientY, alvo, { gm: g.id, tit: [g.nome, [postoPorId(v.lotacao?.posto)?.nome, textoHorario(v.lotacao?.segmentos)].filter(Boolean).join(" · ")] }); }
function itensTurno(t) { // título das colunas do quadro
  const f = calcularDia(data, ui.dia).furos.filter((x) => x.turno === t.id), n = f.reduce((s, x) => s + x.faltam, 0), ver = soVer();
  return [...(f.length && !ver ? [{ t: `Cobrir a primeira vaga (${n === 1 ? "falta 1" : `faltam ${n}`})`, act: "turno-furo", d: { turno: t.id }, padrao: true }] : []),
    { t: "Copiar os nomes deste turno", act: "turno-copiar", d: { turno: t.id }, padrao: !f.length }, { sep: true },
    { t: `${ui.soFuros ? "✓ " : ""}Mostrar só os furos`, act: "mb", d: { a: "so-furos-t" } }, { t: "Buscar GM…", act: "mn-busca-gm", d: { gm: "" }, atalho: "Ctrl+F" }, ...itensGerais()];
}
function textoTurno(t) {
  const cd = calcularDia(data, ui.dia), out = [`*${t.nome} · ${tituloDia(ui.dia)}* (${fmtHm(t.ini)} às ${fmtHm(t.fim)})`];
  for (const s of data.secoes) for (const p of data.postos.filter((x) => x.secao === s.id && x.ativo !== false)) {
    const l = [...new Set(cd.designacoes.filter((d) => d.posto === p.id && naColuna(d, t)).map((d) => nomeGm(d.gm)))], falta = cd.furos.find((x) => x.posto === p.id && x.turno === t.id)?.faltam;
    if (l.length || falta) out.push(`${nomeNoDia(p, cd)}: ${[...l, ...(falta ? [`falta ${falta}`] : [])].join(", ")}`);
  }
  return out.join("\n");
}
const itensHoras = (g) => [{ t: "Ver ficha do GM", act: "abrir-ficha", d: { gm: g.id }, padrao: true }, { t: "Ver e corrigir as horas dia a dia", act: "hr-gm", d: { gm: g.id } }, { t: "Onde está hoje…", act: "mn-busca-gm", d: { gm: g.id } },
  { sep: true }, { t: `${g.naoFazHE ? "✓ " : ""}Não realiza hora extra`, act: "gm-semhe", d: { gm: g.id } }, ...itensGerais()];
function itensViatura(v) {
  const p = data.postos.find((x) => x.ativo !== false && ehViatura(x) && numeroDe(nomeNoDia(x, calcularDia(data, ui.dia))) === String(v.prefixo));
  return [...Object.entries(SIT).map(([k, [t]]) => ({ t: `${v.situacao === k ? "✓ " : ""}${t}`, act: "fr-sit", d: { fr: v.id, sit: k } })), { sep: true },
    { t: "Reservar para um período…", act: "fr-reservar", d: { fr: v.id } }, ...(p && podeView("quadro") ? [{ t: "Ver no quadro", act: "fr-ver", d: { posto: p.id } }] : []),
    { sep: true }, { t: "Excluir esta viatura…", act: "fr-del", d: { fr: v.id } }, ...itensGerais()];
}
// Menu do botão direito em qualquer outro lugar: célula dos padrões, linhas de listas (lançamentos, mês, efetivo),
// cartões da frota e o fundo do quadro. Os itens são os próprios botões daquele lugar ("atalhos" que clicam neles).
function itensDosBotoes(box) {
  const vistos = new Set(), out = [];
  for (const b of box.querySelectorAll("button[data-act], a[data-act]")) {
    if (b.disabled || b.closest("[hidden]") || !b.getClientRects().length) continue;
    if (b.dataset.act === "abrir-ficha" && b.dataset.gm) continue; // já vem nos itens do GM
    let t = (b.getAttribute("aria-label") || b.textContent || b.title || "").replace(/\s+/g, " ").replace(/[✎›×]/g, "").trim();
    if (b.title && t.length <= 8 && !b.title.includes(t)) t = `${t} · ${b.title}`;
    if (b.getAttribute("aria-pressed") === "true" || b.classList.contains("on")) t = "✓ " + t;
    if (!t || t.length > 60) t = (b.title || t).slice(0, 60); if (!t || vistos.has(t)) continue;
    vistos.add(t); out.push({ t, act: "mn-proxy", d: { i: String((ui.proxies ||= []).push(b) - 1) } });
  }
  return out;
}
function itensDeGm(gm) {
  return [{ t: "Onde está hoje / situação…", act: "mn-busca-gm", d: { gm } }, { t: "Ficha do GM", act: "abrir-ficha", d: { gm } }, { t: "Lotação e horário…", act: "bg-lotacao", d: { gm } }];
}
// Quem só visualiza: botão direito mostra onde o GM está, buscar e imprimir
function menuSoVer(e) {
  e.preventDefault(); fecharMenu(); ui.proxies = [];
  const nav = e.target.closest("a[data-nav]"), chip = e.target.closest("button.chip[data-des]"), d = chip && ui.desMap.get(chip.dataset.des);
  const itens = nav ? [{ t: "Abrir em nova aba", act: "mn-nova-aba", d: { href: nav.getAttribute("href") } }]
    : [...(d ? [{ t: `Onde está ${nomeGm(d.gm)} hoje…`, act: "mn-busca-gm", d: { gm: d.gm }, padrao: true }, { sep: true }] : []),
      { t: "Buscar GM…", act: "mn-busca-gm", d: { gm: "" }, atalho: "Ctrl+F" }, { t: `Imprimir a folha de ${ddmm(ui.dia)}`, act: "imprimir-folha", atalho: "Ctrl+P" }];
  abrirMenu(itens, e.clientX, e.clientY, e.target, {});
}
// Sugestão da lista (pôr GM / trocar / cobrir): botão direito = as mesmas escolhas do clique, mais ficha e situação
function menuSugestao(i, li, x, y) {
  const it = ed.lista[i]; if (!it) return;
  ed.sel = i; atualizarLista();
  if (ed.modo === "add" && it.via !== "rem" && !ed.oferta) { escolherEditor(i); return; } // já abre: oferecer / copiar / lançar
  const g = it.gm.id;
  abrirMenu([{ t: ed.oferta ? `${ed.oferta.has(g) ? "Desmarcar" : "Marcar"} ${it.gm.nome} para a oferta` : it.via === "rem" ? `Remanejar ${it.gm.nome} para cá` : `Escolher ${it.gm.nome}`, act: "mn-ed-escolher", d: { i: String(i) }, padrao: true, desab: !!it.bloqueado },
    { sep: true }, { t: "Onde está hoje / situação…", act: "mn-busca-gm", d: { gm: g } }, { t: "Ficha do GM", act: "abrir-ficha", d: { gm: g } }], x, y, li, {});
}
function menuGenerico(e) {
  ui.proxies = [];
  const x = e.clientX, y = e.clientY;
  const geral = () => { e.preventDefault(); fecharMenu();
    const busca = $("main [data-act=busca-gm]");
    abrirMenu([{ t: "Buscar GM…", act: busca ? "mn-proxy" : "mn-busca-gm", d: busca ? { i: String(ui.proxies.push(busca) - 1) } : { gm: "" }, atalho: "Ctrl+F" },
      ...(desfazer.length ? [{ t: "Desfazer", act: "desfazer", atalho: "Ctrl+Z" }] : []),
      { sep: true }, { t: "Menu do navegador: Shift + botão direito", act: "ed-nada", desab: true }], x, y, e.target, {}); };
  const nav = e.target.closest("a[data-nav]");
  if (nav) { e.preventDefault(); abrirMenu([{ t: `Abrir ${nav.textContent.trim()}`, act: "mn-proxy", d: { i: String(ui.proxies.push(nav) - 1) }, padrao: true }, { t: "Abrir em nova aba", act: "mn-nova-aba", d: { href: nav.getAttribute("href") } }], x, y, nav, {}); return; }
  if (e.target.closest("a[href]")) return; // outros links: menu do navegador
  const cm = e.target.closest("td[data-hc]"); if (cm && !e.target.closest("input")) { e.preventDefault(); const { hg, hc } = cm.dataset; if (hc in ROT_HORA) { editarHora(cm); return; } document.querySelectorAll(".mes-sel").forEach((x) => x.classList.remove("mes-sel")); cm.classList.add("mes-sel"); abrirMenu([...itensMes(hg, hc), ...(horaManual(hg, hc) ? [{ sep: true }, { t: "Voltar as horas ao automático", act: "hr-auto", d: { gm: hg, dia: hc } }] : [])], e.clientX, e.clientY, cm, {}); return; }
  const naJanela = e.target.closest("#pop, #drawer");
  if (!naJanela) {
    const abre = (itens, alvo, tit) => { e.preventDefault(); fecharPop(); abrirMenu(itens, x, y, alvo, { tit }); };
    const cal = e.target.closest(".cal-d[data-dia]"); if (cal) { const dia = cal.dataset.dia; abre(itensDia(dia), cal, [tituloDia(dia), dia < hojeBase() ? "já passou" : situacaoTxt(situacaoDia(panoramaDia(dia)))]); return; }
    const th = e.target.closest("table.quadro thead th[data-turno]"); if (th && ui.view === "quadro") { const t = TURNOS.find((k) => k.id === th.dataset.turno); abre(itensTurno(t), th, [t.nome, `${fmtHm(t.ini)}–${fmtHm(t.fim)}`]); return; }
    const tt = e.target.closest("table.quadro tfoot td, table.quadro tr.secao td"); if (tt && ui.view === "quadro") { const t = TURNOS[[...tt.parentElement.children].indexOf(tt) - 1]; if (t) { abre(itensTurno(t), tt, [t.nome, `${fmtHm(t.ini)}–${fmtHm(t.fim)}`]); return; } }
    const fg = e.target.closest(".papel-ed .fg[data-gm]"); if (fg && ui.view === "quadro") { abre(itensFora(fg.dataset.gm), fg); return; }
    const li = e.target.closest(".diaadia li[data-dia]"); if (li && ui.view === "ficha") { abre(itensMes(ui.gm, li.dataset.dia), li); return; }
    const sg = e.target.closest(".pn-dia .pdia li"); if (sg) { const v = itensVaga(sg, e.target); if (v) { abre(v.itens, sg, v.tit); return; } }
    const pg = e.target.closest("table.pad-sem tbody tr")?.querySelector("[data-act=pad-gm]"); if (pg) { const g = gmPorId(pg.dataset.gm); abrirMenuPad(e, g, pg); return; }
    if (ui.view === "folha" && !e.target.closest(".barra")) { abre([{ t: "Imprimir / salvar PDF", act: "imprimir", atalho: "Ctrl+P", padrao: true }, ...(podeView("quadro") ? [{ t: "Voltar ao quadro", act: "ir-dia", d: { dia: ui.dia } }] : [])], e.target, ["Folha", tituloDia(ui.dia)]); return; }
    const hr = e.target.closest(".hr-r tbody tr, .hr tbody tr"), g = hr && gmPorId(hr.querySelector("[data-act=abrir-ficha][data-gm]")?.dataset.gm); if (g && ui.view === "mes") { abre(itensHoras(g), hr, [g.nome, "horas extras"]); return; }
    const vt = e.target.closest("table.fr tbody tr"), v = vt && data.frota.find((k) => k.id === vt.querySelector("[data-fr]")?.dataset.fr); if (v) { abre(itensViatura(v), vt, [`Viatura ${v.prefixo}`, v.modelo || ""]); return; }
  }
  if (naJanela) { // dentro de uma janela: os botões do item onde clicou
    const box = e.target.closest("li, tr, .pessoa, .bloco, .linha, section") || naJanela;
    const gm = e.target.closest("[data-gm]")?.dataset.gm || box.querySelector("[data-gm]")?.dataset.gm;
    const itens = [...(gm && gmPorId(gm) ? itensDeGm(gm) : []), ...itensDosBotoes(box).slice(0, 10)];
    if (itens.length) { e.preventDefault(); abrirMenu([...itens.slice(0, 1).map((i) => ({ ...i, padrao: true })), ...itens.slice(1), ...itensGerais()], x, y, box, {}); }
    else geral();
    return;
  }
  if (!e.target.closest("main") || !["quadro", "padroes", "lancamentos", "mes", "frota", "pendencias", "ajustes", "ficha", "folha"].includes(ui.view)) { geral(); return; }
  const tdPad = e.target.closest("td[data-pposto]");
  if (tdPad) { // célula do padrão (dia / noite de um posto)
    const p = postoPorId(tdPad.dataset.pposto), per = tdPad.dataset.pper, add = tdPad.querySelector("[data-act=pad-add]");
    const tem = (per === "dia" ? ["t2", "t3"] : ["t4", "t1"]).some((t) => p.vagas?.[t]);
    e.preventDefault(); fecharPop();
    abrirMenu([...(add ? [{ t: `Pôr GM ${per === "dia" ? "de dia" : "à noite"} aqui…`, act: "mn-proxy", d: { i: String(ui.proxies.push(add) - 1) }, padrao: true }] : []),
      { t: tem ? `Não usar ${per === "dia" ? "de dia" : "à noite"}` : `Usar ${per === "dia" ? "de dia" : "à noite"} (1 vaga)`, act: "pad-vagas", d: { per, n: tem ? "0" : "1" } },
      { sep: true }, ...itensPostoPadrao(p).filter((i) => !i.sep && i.act !== "pad-vagas").slice(0, 1), ...itensGerais()], x, y, tdPad, { posto: p.id });
    return;
  }
  const box = e.target.closest("main tr, main li, .fr-card > header, .fr-card");
  if (box && !box.closest("thead")) {
    const dl = ui.view === "lancamentos" && (box.dataset.dia || data.ocorrencias.find((o) => o.id === box.querySelector("[data-id]")?.dataset.id)?.de);
    const gm = box.querySelector("[data-act=abrir-ficha][data-gm]")?.dataset.gm;
    const itens = [...(gm ? itensDeGm(gm) : []), ...itensDosBotoes(box).filter((i) => !(gm && /ficha/i.test(i.t))), ...(dl ? [{ t: `Ver ${ddmm(dl)} no quadro`, act: "ir-dia", d: { dia: dl } }] : [])];
    if (itens.length) { e.preventDefault(); fecharPop(); abrirMenu([...itens.slice(0, 1).map((i) => ({ ...i, padrao: true })), ...itens.slice(1), ...itensGerais()], x, y, box, {}); return; }
  }
  if (ui.view === "quadro") { e.preventDefault(); fecharPop(); const dia = ui.dia; abrirMenu([...itensDia(dia).filter((i) => !["mini-abrir", "ir-dia", "pn-varios", "desfazer", "refazer"].includes(i.act)), { t: "Copiar a escala de um turno", sub: TURNOS.map((t) => ({ t: t.nome, act: "turno-copiar", d: { turno: t.id } })) }, { sep: true }, { t: "Buscar GM, posto ou viatura…", act: "mn-busca-gm", d: { gm: "" }, atalho: "Ctrl+F" }, mb("Novo posto, viatura ou seção…", "pad-novo"), ...itensGerais()], x, y, e.target, { tit: [tituloDia(dia), situacaoTxt(situacaoDia(panoramaDia(dia)))] }); return; }
  if (ui.view === "padroes") { // fundo da tela
    e.preventDefault(); fecharPop();
    abrirMenu([...(soVer() ? [] : [mb("Novo posto, viatura ou seção…", "pad-novo")]), { t: "Buscar GM…", act: "mn-busca-gm", d: { gm: "" }, atalho: "Ctrl+F" }, ...itensGerais()], x, y, e.target, {});
    return;
  }
  // card/item com botões (Semana, ficha, ajustes…): os botões dele; senão, o menu geral
  const card = e.target.closest("main li, main section, main .painel, main .card, main .kpi");
  const gm = e.target.closest("[data-gm]")?.dataset.gm;
  const itens = card ? [...(gm && gmPorId(gm) ? itensDeGm(gm) : []), ...itensDosBotoes(card).slice(0, 10)] : [];
  if (itens.length) { e.preventDefault(); fecharPop(); abrirMenu([...itens, ...itensGerais()], x, y, card, {}); return; }
  geral();
}
// Teclado dentro do menu: setas, Enter, Esc
document.addEventListener("keydown", (e) => {
  const m = $("#menu");
  if (!m || m.hidden) return;
  const atual = document.activeElement?.closest(".mn-item");
  const lista = atual ? [...atual.closest("[role=menu], #menu").querySelectorAll(":scope > .mn-item:not([disabled]), :scope > .mn-sub > .mn-item")] : [];
  const mover = (n) => { if (!lista.length) return; const i = lista.indexOf(atual); lista[(i + n + lista.length) % lista.length].focus(); };
  if (e.key === "ArrowDown") { e.preventDefault(); mover(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); mover(-1); }
  else if (e.key === "ArrowRight" && atual?.parentElement.classList.contains("mn-sub")) { e.preventDefault(); atual.parentElement.classList.add("aberto"); atual.setAttribute("aria-expanded", "true"); atual.nextElementSibling.querySelector(".mn-item")?.focus(); }
  else if (e.key === "ArrowLeft" && atual?.closest(".mn-fly")) { e.preventDefault(); const sub = atual.closest(".mn-sub"); sub.classList.remove("aberto"); sub.firstElementChild.setAttribute("aria-expanded", "false"); sub.firstElementChild.focus(); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); const el = ui.menu?.alvo; fecharMenu(); el?.focus?.(); }
  else if (e.key === "Tab") { fecharMenu(); }
  else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { // letra: pula para a próxima opção que começa com ela
    e.preventDefault(); e.stopImmediatePropagation(); const k = norm(e.key), l = lista.length ? lista : [...m.querySelectorAll(":scope > .mn-item:not([disabled]), :scope > .mn-sub > .mn-item")], i = l.indexOf(atual);
    [...l.slice(i + 1), ...l.slice(0, i + 1)].find((b) => norm(b.querySelector(".mn-t")?.textContent || "").startsWith(k))?.focus();
  }
}, true);
window.addEventListener("resize", fecharMenu);
window.addEventListener("scroll", () => { if (ui.menu && Date.now() - ui.menu.aberto > 400) fecharMenu(); }, { passive: true });

// ---------- ARRASTAR O GM (mouse) ----------
// Segure o quadradinho do GM e solte em outro posto ou turno. Ao soltar, um menu pequeno mostra o que pode ser
// feito ali (remanejar, só um turno, mudar horário, hora extra, trocar de lugar) já com a consequência escrita.
const arr = { ativo: false, d: null, el: null, x0: 0, y0: 0, fantasma: null, alvo: null, rolar: 0, raf: 0 };
function ocupadoEm(gm, a, b, ignorar) {
  return calcularDia(data, ui.dia).designacoes.some((x) => x.gm === gm && x !== ignorar && sobrepoe(x.ini, x.fim, a, b) > 0);
}
function alvoEm(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const chipEl = el.closest("table.quadro button.chip[data-des], .inteira button.chip[data-des]");
  const td = el.closest("table.quadro td[data-posto], .int-cel:not(.int-fa)");
  if (!td) return null;
  return { td, posto: td.dataset.posto, turno: td.dataset.turno, des: chipEl ? ui.desMap.get(chipEl.dataset.des) : null };
}
function marcarAlvo(a) {
  document.querySelectorAll(".alvo-drop").forEach((e) => e.classList.remove("alvo-drop"));
  if (a) a.td.classList.add("alvo-drop");
}
function iniciarArrasto() {
  arr.ativo = true;
  document.body.classList.add("arrastando");
  arr.el.classList.add("origem-drag");
  const r = arr.el.getBoundingClientRect(), f = copiaSolta(arr.el);
  arr.dx = arr.x0 - r.left; arr.dy = arr.y0 - r.top; arr.x = r.left; arr.y = r.top; arr.mx = arr.x0; arr.my = arr.y0; arr.giro = 0;
  f.insertAdjacentHTML("beforeend", `<div class="fant-dica" hidden></div>`);
  arr.fantasma = f;
  const passo = () => { // o quadradinho persegue o mouse com um leve atraso e inclina conforme a velocidade
    if (!arr.ativo) return; if (arr.rolar) window.scrollBy(0, arr.rolar);
    const k = semAnim() ? 1 : 0.35, ax = arr.x; arr.x += (arr.mx - arr.dx - arr.x) * k; arr.y += (arr.my - arr.dy - arr.y) * k;
    arr.giro += ((semAnim() ? 0 : Math.max(-5, Math.min(5, (arr.x - ax) * 0.35))) - arr.giro) * 0.2;
    arr.fantasma.style.transform = `translate(${arr.x}px, ${arr.y}px) rotate(${arr.giro.toFixed(2)}deg) scale(1.04)`;
    arr.raf = requestAnimationFrame(passo);
  };
  arr.raf = requestAnimationFrame(passo);
}
function encerrarArrasto(pousar) {
  arr.ativo = false;
  cancelAnimationFrame(arr.raf);
  const f = arr.fantasma; arr.fantasma = null;
  if (f) { f.querySelector(".fant-dica")?.remove();
    if (pousar) { // encaixa na célula e espera a escolha do menu; se desistir, volta
      const r = pousar.td.getBoundingClientRect(), h = f.offsetHeight, w = f.offsetWidth;
      f.classList.add("pousado"); f.style.transform = `translate(${r.left + (r.width - w) / 2}px, ${r.bottom - h}px)`;
      arr.pouso = { el: f, origem: arr.el, gm: arr.d.gm, turno: pousar.turno };
    } else voltarFantasma(f, arr.el);
  } else arr.el?.classList.remove("origem-drag");
  document.body.classList.remove("arrastando");
  marcarAlvo(null);
}
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0 || ui.colando || soVer()) return; // no toque, use o toque longo (menu) para mover
  const el = e.target.closest("table.quadro button.chip[data-des], .inteira button.chip[data-des], .disposicao button.chip[data-des]");
  if (!el) return;
  const d = ui.desMap.get(el.dataset.des);
  if (!d) return;
  Object.assign(arr, { d, el, x0: e.clientX, y0: e.clientY, ativo: false, alvo: null, rolar: 0 });
});
document.addEventListener("pointermove", (e) => {
  if (!arr.d) return;
  if (!arr.ativo) {
    if (Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) < 7) return;
    fecharPop(); fecharMenu(); iniciarArrasto();
  }
  e.preventDefault();
  arr.mx = e.clientX; arr.my = e.clientY;
  arr.rolar = e.clientY < 70 ? -14 : e.clientY > innerHeight - 70 ? 14 : 0;
  arr.alvo = alvoEm(e.clientX, e.clientY);
  marcarAlvo(arr.alvo);
  const dica = arr.fantasma.querySelector(".fant-dica"), a = arr.alvo, mesmo = a && a.td === arr.el.closest("td, .int-cel");
  dica.hidden = !a || mesmo; if (a && !mesmo) dica.textContent = `${postoPorId(a.posto)?.nome} · ${TURNOS.find((t) => t.id === a.turno)?.nome.toLowerCase()}`;
});
document.addEventListener("pointerup", (e) => {
  if (!arr.d) return;
  const era = arr.ativo, d = arr.d, alvo = arr.alvo, origem = arr.el;
  const itens = era && alvo ? opcoesSoltar(d, alvo) : [];
  encerrarArrasto(itens.length ? alvo : null);
  arr.d = null;
  if (!era) return; // foi só um clique: o cartão abre normalmente
  ui.ignorarClique = Date.now();
  if (itens.length) abrirMenu(itens, e.clientX, e.clientY, origem, { des: d, drop: alvo });
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && arr.ativo) { encerrarArrasto(); arr.d = null; ui.ignorarClique = Date.now(); } });

function opcoesSoltar(d, alvo, copia = false) {
  const t = TURNOS.find((x) => x.id === alvo.turno), p = postoPorId(alvo.posto), pn = p.nome;
  const he = ehHeLancada(d), quem = nomeGm(d.gm);
  const noTurno = sobrepoe(d.ini, d.fim, t.ini, t.fim) > 0;
  const mesmoPosto = d.posto === alvo.posto;
  const partes = calcularDia(data, ui.dia).designacoes.filter((x) => x.gm === d.gm && x.nat !== "he" && x.nat !== "bh"), todo = [Math.min(...partes.map((x) => x.ini)), Math.max(...partes.map((x) => x.fim))]; // serviço em mais de um trecho
  const extra = d.nat === "bh" ? "este banco de horas" : "esta hora extra";
  const it = [];
  const outro = alvo.des && alvo.des.gm !== d.gm ? alvo.des : null;
  if (he && copia) {
    // colar uma hora extra cria outra hora extra para a mesma pessoa no destino
    const ocupado = ocupadoEm(d.gm, t.ini, t.fim);
    it.push({ t: `Hora extra para ${quem} em ${pn} ${fmtHm(t.ini)}–${fmtHm(t.fim)} (${fmtHoras(t.fim - t.ini)})${ocupado ? " · já está trabalhando nesse horário" : ""}`, act: "dr-he", padrao: true, desab: ocupado });
  } else if (he) {
    // hora extra lançada: só muda de lugar/horário
    const [a, b] = noTurno ? [d.ini, d.fim] : [t.ini, t.fim];
    const ocupado = ocupadoEm(d.gm, a, b, d);
    if (!(mesmoPosto && noTurno)) it.push({ t: `Mover ${extra} para ${pn} ${fmtHm(a)}–${fmtHm(b)}${ocupado ? " (já está trabalhando nesse horário)" : ""}`, act: "dr-mover-he", d: { ini: fmtHm(a), fim: fmtHm(b) }, padrao: true, desab: ocupado });
  } else {
    if (outro && noTurno && !mesmoPosto && !ehHeLancada(outro)) it.push({ t: `Trocar de lugar com ${nomeGm(outro.gm)}`, act: "dr-trocar-lugar", padrao: true });
    if (!mesmoPosto && noTurno) {
      if (partes.length > 1) it.push({ t: `Remanejar ${quem} para ${pn} só ${fmtHm(d.ini)}–${fmtHm(d.fim)}`, act: "dr-rem", d: { ini: fmtHm(d.ini), fim: fmtHm(d.fim) }, padrao: !it.length });
      it.push({ t: `Remanejar ${quem} para ${pn} (serviço inteiro, ${partes.length > 1 ? `${fmtHm(todo[0])}–${fmtHm(todo[1])}` : `${fmtHm(d.ini)}–${fmtHm(d.fim)}`})`, act: "dr-rem", padrao: !it.length });
      if (d.fim - d.ini > t.fim - t.ini) it.push({ t: `Remanejar só o ${t.nome.toLowerCase()} (${fmtHm(Math.max(d.ini, t.ini))}–${fmtHm(Math.min(d.fim, t.fim))})`, act: "dr-rem-parcial" });
    }
    if (!noTurno && copia) {
      const ocupado = ocupadoEm(d.gm, t.ini, t.fim, d);
      it.push({ t: `Hora extra para ${quem} em ${pn} ${fmtHm(t.ini)}–${fmtHm(t.fim)} (${fmtHoras(t.fim - t.ini)})${ocupado ? " · já está trabalhando nesse horário" : ""}`, act: "dr-he", padrao: true, desab: ocupado });
    } else if (!noTurno) {
      const [a0, b0] = (d.alvo || `${d.ini}-${d.fim}`).split("-").map(Number), dur = b0 - a0;
      const onde = mesmoPosto ? "" : ` em ${pn}`;
      const colado = t.ini === b0 || t.fim === a0;
      // 1) estender o serviço até o turno (as horas a mais são HE)
      if (colado && mesmoPosto) {
        const [ni, nf] = t.ini === b0 ? [a0, t.fim] : [t.ini, b0];
        it.push({ t: `Estender ${t.ini === b0 ? "até" : "desde"} ${fmtHm(t.ini === b0 ? t.fim : t.ini)} (+${fmtHoras(t.fim - t.ini)} de hora extra)`, act: "dr-hora", d: { ini: fmtHm(ni), fim: fmtHm(nf) }, padrao: true });
      }
      // 2) trabalhar em outro horário, mesma duração, sem hora extra (ex.: do 3º ao 4º turno)
      const deslocados = [[t.fim - dur, t.fim], [t.ini, t.ini + dur]].filter(([a, b], k, arr) => a !== a0 && arr.findIndex(([x]) => x === a) === k);
      for (const [a, b] of d.partido ? [] : deslocados) {
        const ocupado = ocupadoEm(d.gm, a, b, d);
        it.push({ t: `Trabalhar${onde} ${fmtHm(a)}–${fmtHm(b)} (${turnosDe(a, b)}), sem hora extra${ocupado ? " · já tem outro serviço nesse horário" : ""}`, act: "dr-deslocar", d: { ini: fmtHm(a), fim: fmtHm(b) }, desab: ocupado });
      }
      // 3) hora extra separada, mantendo o serviço normal
      const ocupado = ocupadoEm(d.gm, t.ini, t.fim, d);
      it.push({ t: `Hora extra${onde || " neste posto"} ${fmtHm(t.ini)}–${fmtHm(t.fim)} (${fmtHoras(t.fim - t.ini)}), mantém o serviço normal${ocupado ? " · já está trabalhando nesse horário" : ""}`, act: "dr-he", padrao: !it.some((x) => x.padrao), desab: ocupado });
    }
  }
  if (!it.length) return [];
  return [...it, { sep: true }, { t: "Cancelar", act: "dr-cancelar" }];
}

// ---------- EDIÇÃO DIRETA NA PLANILHA ----------
// Clique no horário ou no nome: o texto vira um campo ali mesmo (Enter salva, Esc cancela).
// Célula selecionada + digitar = pôr alguém. Setas andam pela planilha. Ctrl+C/Ctrl+V copiam um GM.
const ed = { modo: null, d: null, el: null, lista: [], sel: 0, ctx: null, aberto: 0 };

// "7-21", "07:00 às 21:00", "19 01", "7h30-17h" → ["07:00", "21:00"]
function normHora(t) { // "19", "19h", "1930", "19:30" → "19:30"
  const m = String(t || "").trim().match(/^(\d{1,2})(?:[:h.]?(\d{2}))?h?$/i); if (!m) return "";
  const h = Number(m[1]), mi = Number(m[2] || 0); return h > 24 || mi > 59 ? "" : `${String(h % 24).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}
function parseFaixa(txt) {
  const m = [...String(txt).matchAll(/(\d{1,2})(?:[:hH.]?(\d{2}))?/g)].slice(0, 2);
  if (m.length < 2) return null;
  const f = ([, h, mi]) => { const H = Number(h), M = Number(mi || 0); return H > 24 || M > 59 ? null : `${String(H % 24).padStart(2, "0")}:${String(M).padStart(2, "0")}`; };
  const a = f(m[0]), b = f(m[1]);
  return a && b && a !== b ? [a, b] : null;
}
// Horário de quem tem HE fixa colada no serviço: o início mexe no trecho normal, o fim mexe na HE fixa (3HE → 4HE).
function aplicarHorarioJunto(d, he, ini, fim) {
  const [a, b] = intervalo(ini, fim), quem = d.titular || d.gm;
  const alvoN = d.alvo || `${d.ini}-${d.fim}`, alvoH = he.alvo || `${he.ini}-${he.fim}`;
  const [n0, n1] = alvoN.split("-").map(Number), [h0, h1] = alvoH.split("-").map(Number);
  const heNovo = Math.max(0, b - h0);
  mudar(`${nomeGm(d.gm)}: ${ini}–${fim} · HE fixa ${fmtHE(h1 - h0)} → ${fmtHE(heNovo)}`, () => {
    const ajuste = (alvo, campos) => {
      const at = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
      if (!campos) { if (at && !at.req && !at.obs) data.ocorrencias = data.ocorrencias.filter((o) => o !== at); else if (at) { at.ini = fmtHm(Number(alvo.split("-")[0])); at.fim = fmtHm(Number(alvo.split("-")[1])); delete at.semHE; delete at.remover; } return; }
      if (at) { delete at.semHE; delete at.remover; Object.assign(at, campos); } else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ...campos });
    };
    const nFim = Math.min(b, h0);
    ajuste(alvoN, a === n0 && nFim === n1 ? null : { ini: fmtHm(a), fim: fmtHm(nFim) });
    ajuste(alvoH, b === h1 ? null : b > h0 ? { ini: fmtHm(h0), fim: fmtHm(b), semHE: true } : { ini: fmtHm(h0), fim: fmtHm(h1), remover: true });
  });
}
// Um serviço dividido por remanejamento parcial: a borda de fora muda o horário do dia; a de dentro muda onde o remanejamento começa ou termina
// remanejamento de vários dias: separa o dia aberto, para a mudança de hoje não mexer nos outros
function remanejSoHoje(r) {
  if (r.de === ui.dia && ATE(r) === ui.dia) return r;
  const fim = ATE(r), copia = (de, ate) => data.ocorrencias.push({ ...r, id: novoId(), de, ate });
  if (r.de < ui.dia) copia(r.de, somaDias(ui.dia, -1));
  if (fim > ui.dia) copia(somaDias(ui.dia, 1), fim);
  return Object.assign(r, { de: ui.dia, ate: ui.dia });
}
function mexerTrecho(d, ini, fim, mais = {}) {
  let [a, b] = intervalo(ini, fim); const [A, B] = d.partido, quem = d.titular || d.gm, rem = d.remanej && data.ocorrencias.find((x) => x.id === d.remanej);
  if (d.ini >= 1440 && b <= 1440) { a += 1440; b += 1440; } // trecho da madrugada de um serviço da noite
  if (rem?.ini) Object.assign(remanejSoHoje(rem), { ini, fim }, mais);
  else for (const r of data.ocorrencias.filter((x) => x.tipo === "REMANEJ" && x.gm === d.gm && x.ini && x.de <= ui.dia && ATE(x) >= ui.dia)) {
    let [x, y] = intervalo(r.ini, r.fim); if (x < A && y + 1440 <= B) { x += 1440; y += 1440; }
    const antes = y === d.ini && a !== d.ini, depois = x === d.fim && b !== d.fim; if (!antes && !depois) continue;
    const h = remanejSoHoje(r);
    if (antes ? a <= x : b >= y) data.ocorrencias.splice(data.ocorrencias.indexOf(h), 1); // o trecho cresceu por cima do outro inteiro
    else if (antes) h.fim = ini; else h.ini = fim;
  }
  const a2 = d.ini === A ? a : Math.min(a, A), b2 = d.fim === B ? b : Math.max(b, B), obs = rem?.ini ? {} : mais; if (a2 === A && b2 === B && !obs.req && !obs.obs) return;
  const at = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === d.alvo), novo = { ini: fmtHm(a2), fim: fmtHm(b2), ...obs };
  if (at) Object.assign(at, novo); else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo: d.alvo, ...novo });
}
function aplicarHorario(d, ini, fim, semHE = false) {
  if (d.partido && !ehHeLancada(d)) { mudar(`${nomeGm(d.gm)}: ${ini}–${fim} em ${postoPorId(d.posto)?.nome || "À disposição"}`, () => mexerTrecho(d, ini, fim)); return; }
  const [a, b] = intervalo(ini, fim);
  if (ehHeLancada(d)) { mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)}: ${ini}–${fim}`, () => Object.assign(data.ocorrencias.find((x) => x.id === d.origem), { ini, fim })); return; }
  const alvo = d.alvo || `${d.ini}-${d.fim}`, [a0, b0] = alvo.split("-").map(Number), quem = d.titular || d.gm;
  const atual = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
  const extra = b - a - sobrepoe(a, b, a0, b0);
  mudar(`${nomeGm(d.gm)}: ${ini}–${fim}${semHE ? " (sem hora extra)" : extra > 0 ? ` (${fmtHoras(extra)} de hora extra)` : ""}`, () => {
    if (a === a0 && b === b0 && !atual?.req && !atual?.obs) { if (atual) data.ocorrencias = data.ocorrencias.filter((o) => o !== atual); }
    else if (atual) { Object.assign(atual, { ini, fim }); if (semHE) atual.semHE = true; else delete atual.semHE; }
    else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ini, fim, ...(semHE ? { semHE: true } : {}) });
  });
}
// O horário novo passaria por cima de outro serviço do mesmo GM (contaria a mesma hora duas vezes)? Devolve a frase, ou "" se está livre
function chocaHorario(d, ini, fim) {
  const [a, b] = intervalo(ini, fim), irmao = (x) => x.alvo && x.alvo === d.alvo && (x.ajuste === d.ajuste || (x.partido && d.partido));
  const x = calcularDia(data, ui.dia).designacoes.find((x) => x.gm === d.gm && x.id !== d.id && !irmao(x) && sobrepoe(a, b, x.ini, x.fim) > sobrepoe(d.ini, d.fim, x.ini, x.fim));
  return x ? `${nomeGm(d.gm)} já está de serviço das ${fmtHm(x.ini)} às ${fmtHm(x.fim)}` : "";
}
function consequenciaHorario(d, ini, fim) {
  const [a, b] = intervalo(ini, fim), choca = chocaHorario(d, ini, fim);
  if (choca) return choca;
  if (ehHeLancada(d) || d.fixa) return `Hora extra de ${fmtHoras(b - a)}`;
  const [a0, b0] = (d.alvo || `${d.ini}-${d.fim}`).split("-").map(Number);
  const extra = b - a - sobrepoe(a, b, a0, b0), falta = b0 - a0 - sobrepoe(a, b, a0, b0);
  return [extra > 0 ? `+${fmtHoras(extra)} de hora extra` : "", falta > 0 ? `${fmtHoras(falta)} a menos que o normal` : ""].filter(Boolean).join(" · ") || "Horário normal";
}
function substituirGm(d, X, via, m) {
  const T = d.gm;
  if (m === "TROCA") { mudar(`${nomeGm(X)} assume o serviço de ${nomeGm(T)} (troca)`, () => data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm: T, substituto: X, de: ui.dia })); return; }
  mudar(`${TIPOS[m]} para ${nomeGm(T)}; ${nomeGm(X)} ${via === "rem" ? "remanejado" : "com hora extra"}`, () => {
    data.ocorrencias.push({ id: novoId(), tipo: m, gm: T, de: ui.dia });
    if (via === "rem") data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: X, de: ui.dia, ate: ui.dia, posto: d.posto });
    else data.ocorrencias.push({ id: novoId(), tipo: "HE", gm: X, de: ui.dia, ini: fmtHm(d.ini), fim: fmtHm(d.fim), posto: d.posto, req: "" });
  });
}

// Escolher quem cobre: o essencial (horário e tipo) numa linha só; o resto abre em "Mudar"
function opcoesEditor(ctx) {
  const chip = (act, d, t, on) => `<button class="ed-chip ${on ? "on" : ""}" data-act="${act}" ${Object.entries(d).map(([k, v]) => `data-${k}="${v}"`).join(" ")} tabindex="-1">${t}</button>`;
  return `<div class="ed-abas" role="group" aria-label="De onde vem o GM"><button data-act="ed-nat" data-nat="he" tabindex="-1">Hora extra</button><button data-act="ed-nat" data-nat="rem" tabindex="-1" title="GMs à disposição ou na reserva técnica, sem hora extra">Remanejar<span class="n-rem"></span></button></div>
    <button class="ed-resumo" data-act="ed-opcoes" aria-expanded="false" aria-controls="ed-opcoes" tabindex="-1"><span id="ed-res"></span><u>Mudar</u></button>
    <div id="ed-opcoes" class="ed-opcoes" hidden>
      ${ctx.ini != null ? `<div class="ed-op-l"><span>Horário</span><div class="ed-chips ed-dur">${opcoesVaga(ctx.posto, ctx.turno).map(([a, b, r]) => chip("ed-dur", { ini: a, fim: b }, `${r} · ${fmtHm(a)}–${fmtHm(b)}`, a === ctx.ini && b === ctx.fim)).join("")}<input id="ed-outro" class="ed-outro" placeholder="outro: 20-23" aria-label="Outro horário, por exemplo 20-23" autocomplete="off"></div></div>` : ""}
      <div class="ed-op-l so-he"><span>Conta como</span><div class="ed-chips ed-nat">${chip("ed-nat", { nat: "he" }, "Hora extra")}${chip("ed-nat", { nat: "bh" }, "Banco de horas (BH+)")}</div></div>
      <label class="ed-op-l so-he"><span>Requisição</span><input id="ed-req" class="ed-req" placeholder="opcional" autocomplete="off"></label>
      <label class="ed-op-l so-he"><span>Ordem</span><select id="ed-ordem" tabindex="-1">${[["sug", "sugerida"], ["horas", "menos horas no mês"], ["oferta", "oferta mais antiga"]].map(([k, t]) => `<option value="${k}" ${(ui.edOrdem || "sug") === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="toggle so-he"><input type="checkbox" id="ed-sem-of" tabindex="-1" ${ui.edSemOfertados ? "checked" : ""}> Esconder quem já recebeu oferta hoje</label>
    </div>`;
}
function resumirOpcoes() {
  const r = $("#ed-res"); if (!r) return;
  const nat = ed.ctx.nat || "he", rem = nat === "rem", [a, b] = intervaloEd();
  document.querySelectorAll("#inline .ed-abas button").forEach((x) => { const on = (x.dataset.nat === "rem") === rem; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
  document.querySelectorAll("#inline .ed-nat .ed-chip").forEach((x) => { const on = x.dataset.nat === nat; x.classList.toggle("on", on); x.classList.toggle("bh", on && nat === "bh"); });
  document.querySelectorAll("#inline .so-he").forEach((x) => { x.hidden = rem; });
  const extras = rem ? [] : [nat === "bh" ? "Banco de horas" : "", ui.edOrdem === "horas" ? "menos horas primeiro" : ui.edOrdem === "oferta" ? "oferta mais antiga primeiro" : "", ui.edSemOfertados ? "sem os já oferecidos" : ""].filter(Boolean);
  r.innerHTML = `<b>${fmtHm(a)}–${fmtHm(b)}</b> (${fmtHoras(b - a)})${extras.length ? ` · ${extras.join(" · ")}` : ""}`;
}
function abrirEditor(modo, el, ctx) {
  if (soVer()) return;
  fecharMenu(); fecharPop(); fecharEditor();
  const r = el.getBoundingClientRect(), box = $("#inline");
  Object.assign(ed, { modo, el, ctx, d: ctx.des || null, sel: 0, aberto: Date.now(), oferta: null });
  if (modo === "add") ui.ultVaga = { posto: ctx.posto, turno: ctx.turno };
  if (modo === "hora") {
    const v = valoresCartao(ed.d);
    if (ctx.junto) v.fim = fmtHm(ctx.junto.fim);
    const [, b0] = ctx.junto ? [0, ctx.junto.fim] : (ed.d.alvo || `${ed.d.ini}-${ed.d.fim}`).split("-").map(Number);
    const atalhos = ehHeLancada(ed.d) || ed.d.fixa ? [] : [["+1h", b0 + 60], ["+2h", b0 + 120], ["+3h", b0 + 180], ...(b0 <= 1140 ? [["até 01:00", 1500]] : [])];
    box.innerHTML = `<input id="ed-in" class="ed-in hora" value="${v.ini}–${v.fim}" aria-label="Horário: entrada e saída" autocomplete="off" spellcheck="false">
      <div class="ed-painel">${atalhos.length ? `<div class="ed-chips">${atalhos.map(([r, m]) => `<button class="ed-chip" data-act="ed-estender" data-fim="${fmtHm(m)}" tabindex="-1">${r}</button>`).join("")}</div>` : ""}
      <div id="ed-modo" class="ed-modo" hidden><label><input type="radio" name="ed-m" value="he" checked> As horas a mais são <b>hora extra</b></label><label><input type="radio" name="ed-m" value="sem"> Só mudou o horário (<b>sem HE</b>)</label></div>
      <div id="ed-dica" class="ed-dica"></div></div>`;
  } else {
    if (modo === "add" && ctx.ini == null) [ctx.ini, ctx.fim] = intervaloVaga(ctx.posto, ctx.turno);
    const titulo = modo === "nome" ? `No lugar de ${nomeGm(ed.d.gm)}` : modo === "padrao" ? `${postoPorId(ctx.posto).nome} · ${ctx.per} · padrão ${ui.padrao.aba === "impar" ? "ímpar" : "par"}` : `${postoPorId(ctx.posto).nome}`;
    box.innerHTML = `<input id="ed-in" class="ed-in" value="${esc(ctx.inicial || "")}" placeholder="Digite o nome do GM" aria-label="${esc(titulo)}" role="combobox" aria-expanded="true" aria-controls="ed-lista" autocomplete="off" spellcheck="false">
      <div class="ed-lista-box"><p class="ed-titulo">${modo === "add" ? `Quem cobre ${esc(titulo)}?` : esc(titulo)}</p>${modo === "add" ? opcoesEditor(ctx) : modo === "nome" ? contaComo(ed.d) : ""}<ul id="ed-lista" role="listbox"></ul>
      <div class="ed-rodape">${modo === "add" ? `<button class="link ed-of" data-act="ed-oferecer">Oferecer a vários…</button>` : ""}${modo === "add" && calcularDia(data, ui.dia).furos.some((f) => f.posto === ctx.posto && f.turno === ctx.turno) ? `<button class="link ed-sem" data-act="ed-semgm">${postoPorId(ctx.posto).tipo === "vtr" && calcularDia(data, ui.dia).furos.some((f) => f.posto === ctx.posto && f.turno === ctx.turno && f.tem === 1) ? "Deixar com 1 GM" : "Deixar sem GM"}</button>` : ""}</div></div>`;
  }
  box.hidden = false;
  const cel = celular(); box.classList.toggle("folha-cel", cel); box.classList.toggle("baixa", cel && modo === "hora");
  if (cel) { // folha de baixo: a lista rola sozinha e o teclado só abre quando a pessoa toca no campo
    box.removeAttribute("style");
    const tit = modo === "hora" ? `Horário de ${nomeGm(ed.d.gm)}` : box.querySelector(".ed-titulo")?.textContent || "";
    box.insertAdjacentHTML("afterbegin", `<div class="fc-cab"><b>${esc(tit)}</b><button class="ic" data-act="ed-fechar" aria-label="Fechar">×</button></div>`);
    if (modo === "hora") { box.insertAdjacentHTML("beforeend", `<button class="btn pri grande" data-act="ed-salvar">Salvar horário</button>`); atualizarDicaHora(); $("#ed-in").select(); } else { atualizarLista(); if (ctx.inicial) $("#ed-in").focus(); }
    return;
  }
  const cartao = modo !== "hora"; box.classList.toggle("cartao", cartao);
  if (cartao) { // ao lado da célula, inteiro na tela: título, busca e lista juntos, sem tapar a vaga
    box.removeAttribute("style");
    box.insertAdjacentHTML("afterbegin", `<div class="fc-cab"><b>${esc(box.querySelector(".ed-titulo")?.textContent || "")}</b><button class="ic" data-act="ed-fechar" aria-label="Fechar">×</button></div>`);
    const W = 372, H = Math.min(540, fundoLivre() - 16), q = (el.closest("td") || el).getBoundingClientRect(), dir = q.right + 8 + W <= innerWidth - 4;
    box.style.left = (dir ? q.right + 8 : Math.max(4, q.left - W - 8)) + "px"; box.style.height = H + "px";
    box.style.top = Math.max(8, Math.min(q.top - 90, fundoLivre() - H - 8)) + "px";
    (ed.marca = el.closest("td") || el).classList.add("ed-alvo");
    const inp = $("#ed-in"), n = inp.value.length; inp.focus({ preventScroll: true }); inp.setSelectionRange(n, n); atualizarLista();
    return;
  }
  box.style.left = Math.max(4, Math.min(r.left - 2, innerWidth - (modo === "hora" ? 284 : 350))) + "px";
  box.style.top = r.top - 2 + "px";
  box.style.minWidth = Math.max(r.width + 4, modo === "hora" ? 150 : 260) + "px";
  const inp = $("#ed-in");
  inp.focus();
  { inp.select(); atualizarDicaHora(); const sobra = box.getBoundingClientRect().top + 190 - fundoLivre(); if (sobra > 0) box.style.top = Math.max(8, r.top - 2 - sobra) + "px"; } // perto do pé da tela, sobe para caber
}
function fecharEditor(devolverFoco) {
  const box = $("#inline");
  if (!box || box.hidden) return;
  box.hidden = true; box.innerHTML = ""; box.classList.remove("cartao", "folha-cel", "baixa"); ed.marca?.classList.remove("ed-alvo"); ed.marca = null;
  const el = ed.el; ed.modo = null;
  if (devolverFoco && el?.isConnected) el.focus();
}
function atualizarDicaHora(trocouModo) {
  const f = parseFaixa($("#ed-in").value), dica = $("#ed-dica"), modo = $("#ed-modo");
  if (ed.ctx?.junto) { // horário com HE fixa: o fim mexe na HE fixa
    if (modo) modo.hidden = true;
    const he = ed.ctx.junto;
    if (!f) { dica.textContent = "Ex.: 7-20"; dica.classList.add("erro"); return; }
    const [, b] = intervalo(f[0], f[1]);
    dica.innerHTML = `${f[0]}–${f[1]} · HE fixa ${fmtHE(he.fim - he.ini)} → <b class="he-num">${fmtHE(Math.max(0, b - he.ini))}</b>${celular() ? "" : " · Enter salva"}`;
    dica.classList.remove("erro");
    return;
  }
  const d = ed.d, base = !ehHeLancada(d) && !d.fixa;
  if (f && base && modo) {
    const [a, b] = intervalo(f[0], f[1]), [a0, b0] = (d.alvo || `${d.ini}-${d.fim}`).split("-").map(Number);
    const sai = b - a - sobrepoe(a, b, a0, b0) > 0;
    modo.hidden = !sai;
    // mesma duração em outro horário = provavelmente só trocou o horário; mais tempo = hora extra
    if (sai && !trocouModo) modo.querySelector(`[value=${b - a === b0 - a0 ? "sem" : "he"}]`).checked = true;
  } else if (modo) modo.hidden = true;
  const sem = modo && !modo.hidden && modo.querySelector("[value=sem]").checked;
  dica.textContent = f ? `${f[0]}–${f[1]} · ${sem ? "sem hora extra (só mudou o horário)" : consequenciaHorario(d, f[0], f[1])}${celular() ? "" : " · Enter salva"}` : "Ex.: 7-19, 13-01, 19 07";
  dica.classList.toggle("erro", !f);
}
const fundoLivre = () => innerHeight - ($("#rodape")?.hidden === false ? $("#rodape").offsetHeight : 0);
function intervaloEd() { return ed.ctx.ini != null ? [ed.ctx.ini, ed.ctx.fim] : intervaloVaga(ed.ctx.posto, ed.ctx.turno); }
function candidatosEditor() {
  if (ed.modo === "padrao") { // qualquer GM ativo; mostra onde está hoje no padrão
    const ref = ui.padrao.desde;
    return data.gms.filter((g) => g.ativo !== false).map((g) => { const v = vigente(g, ref); return { gm: g, via: "pad", notas: [`${rotuloEquipe(equipe(v.equipe), ref, true)} · ${postoPorId(v.lotacao?.posto)?.nome || "sem posto"}`], heMes: 0, transporte: 0, semExigida: ((l) => (l.length ? l : null))(habExigida(data, g, ed.ctx.posto)) }; })
      .sort((a, b) => a.gm.nome.localeCompare(b.gm.nome));
  }
  let ini, fim, posto;
  if (ed.modo === "nome") ({ ini, fim, posto } = ed.d);
  else { [ini, fim] = intervaloEd(); posto = ed.ctx.posto; }
  const { remanejar, he } = sugerir(data, ui.dia, posto, ini, fim);
  // hora extra primeiro (escala oposta do posto, quem está no posto, menos horas); reserva técnica por último
  return [...he.map((x) => ({ ...x, via: "he" })), ...remanejar.map((x) => ({ ...x, via: "rem" }))].map((x) => ({ ...x, dur: fim - ini }));
}
// Ofertas de HE por GM: as do dia (em qualquer posto) e a data da última oferta, para não oferecer sempre aos mesmos
let cacheOfertas = { v: -1, dia: "", m: null };
function ofertasPorGm(dia) {
  if (cacheOfertas.v === data._versao && cacheOfertas.dia === dia) return cacheOfertas.m;
  const m = new Map();
  for (const o of data.ocorrencias) if (o.tipo === "OFERTA") for (const x of o.gms || []) {
    const r = m.get(x.gm) || { ultima: "", hoje: [] }, quando = o.de; // dia do serviço oferecido
    if (quando > r.ultima) r.ultima = quando;
    if (o.de === dia && x.estado !== "cancelada") r.hoje.push({ posto: o.posto, estado: x.estado, ini: o.ini, fim: o.fim });
    m.set(x.gm, r);
  }
  cacheOfertas = { v: data._versao, dia, m }; return m;
}
function seloOferta(gm, comUltima = true) {
  const r = ofertasPorGm(ui.dia).get(gm); if (!r) return "";
  if (r.hoje.length) { const o = r.hoje[r.hoje.length - 1], t = { oferecida: "aguardando", confirmou: "confirmou", recusou: "recusou" }[o.estado] || o.estado;
    return `<span class="of-tag ${o.estado}" title="HE já oferecida hoje: ${esc(r.hoje.map((x) => `${postoPorId(x.posto)?.nome} ${x.ini}–${x.fim} (${x.estado})`).join("; "))}">📲 ${t}${r.hoje.length > 1 ? ` ×${r.hoje.length}` : ` · ${esc(postoPorId(o.posto)?.nome || "")}`}</span>`; }
  return !comUltima ? "" : `<span class="of-tag antiga" title="Última vez que recebeu oferta de HE">últ. oferta ${ddmm(r.ultima)}</span>`;
}
function motivoNao(g, via) {
  if (via) return via === "rem" ? "está na opção Remanejar, ali em cima" : ui.edSemOfertados && ofertasPorGm(ui.dia).get(g.id)?.hoje.length ? "já recebeu oferta hoje" : "está na opção Hora extra, ali em cima";
  if (g.naoFazHE) return "não realiza hora extra";
  const s = situacaoCurta(g, ui.dia); if (s !== "não trabalha neste dia") return s;
  const noite = calcularDia(data, somaDias(ui.dia, -1)).designacoes.some((d) => d.gm === g.id && d.fim > 1500);
  return noite ? "trabalhou na noite anterior" : "não pode neste posto ou horário";
}
function atualizarLista() {
  const q = norm($("#ed-in").value.trim());
  const cand = candidatosEditor(), nat = ed.modo === "add" ? ed.ctx?.nat || "he" : null;
  const nRem = cand.filter((x) => x.via === "rem").length, sp = document.querySelector("#inline .n-rem"); if (sp) sp.textContent = ` (${nRem})`;
  resumirOpcoes();
  const todos = cand.filter((x) => (!nat ? true : nat === "rem" ? x.via === "rem" : x.via !== "rem")).filter((x) => !q || norm(x.gm.nome).includes(q));
  const ofs = ofertasPorGm(ui.dia), ord = ed.modo === "add" && nat !== "rem" ? ui.edOrdem || "sug" : "sug";
  if (ed.modo === "add" && nat !== "rem" && ui.edSemOfertados) for (let i = todos.length - 1; i >= 0; i--) if (ofs.get(todos[i].gm.id)?.hoje.length) todos.splice(i, 1);
  const horas = (x) => (x.heMes || 0) + (x.transporte || 0), ultima = (x) => ofs.get(x.gm.id)?.ultima || "";
  todos.sort((a, b) => (q ? (norm(b.gm.nome).startsWith(q) - norm(a.gm.nome).startsWith(q)) : 0) || (!!a.bloqueado - !!b.bloqueado) || (!!a.semExigida - !!b.semExigida)
    || (ord === "horas" ? horas(a) - horas(b) : ord === "oferta" ? ultima(a).localeCompare(ultima(b)) || horas(a) - horas(b) : 0));
  ed.lista = todos.slice(0, 25); // mais opções, com rolagem (as mesmas informações de cada uma)
  if (ed.sel >= ed.lista.length) ed.sel = 0;
  $("#ed-lista").innerHTML = ed.lista.length ? ed.lista.map((x, i) => `<li role="option" id="ed-op-${i}" aria-selected="${i === ed.sel}" aria-disabled="${!!x.bloqueado}" data-i="${i}" class="${x.bloqueado ? "bloq" : ""} ${ed.oferta?.has(x.gm.id) ? "marcado" : ""}">
    <b>${ed.oferta ? `<span class="caixa" aria-hidden="true">${ed.oferta.has(x.gm.id) ? "☑" : "☐"}</span>` : ""}${esc(x.gm.nome)}</b>${x.via === "he" ? `<span>${seloHE(x.heMes + x.transporte)}</span>` : ""}<small class="mot">${x.via === "pad" ? `${esc(x.notas[0])}${x.semExigida ? ` <span class="sel-hab nao">sem ${esc(x.semExigida.join(", "))}</span>` : ""}` : x.via === "rem" ? `${esc(x.origem.toLowerCase())}${x.daEscala ? " · sai da escala e abre vaga lá" : ""}${x.semExigida ? ` <span class="sel-hab nao">sem ${esc(x.semExigida.join(", "))}</span>` : x.habs?.length ? ` <span class="sel-hab">✓ ${esc(x.habs.join(", "))}</span>` : ""}` : `${esc(emPalavras(x.notas?.[0] || ""))}${x.via === "he" ? seloFerias(x.gm.id, ui.dia) : ""}${seloOferta(x.gm.id, ord === "oferta")}`}</small></li>`).join("")
    + (todos.length > 25 ? `<li class="ed-resto" aria-hidden="true">+ ${todos.length - 25} — continue digitando</li>` : "")
    : `<li class="ed-resto">${nat === "rem" && !q ? "Ninguém à disposição ou na reserva nesse horário" : "Ninguém livre com esse nome nesse horário"}</li>`;
  if (q.length > 1 && ed.modo !== "padrao") { // digitou o nome de quem não pode: diz o motivo em vez de só não mostrar
    const ja = new Set(todos.map((x) => x.gm.id)), aba = new Map(cand.map((x) => [x.gm.id, x.via]));
    const nao = data.gms.filter((g) => g.ativo !== false && !ja.has(g.id) && g.id !== ed.d?.gm && norm(g.nome).includes(q)).sort((a, b) => norm(b.nome).startsWith(q) - norm(a.nome).startsWith(q) || a.nome.localeCompare(b.nome)).slice(0, 4);
    if (nao.length) $("#ed-lista").innerHTML = (ed.lista.length ? $("#ed-lista").innerHTML : "") + nao.map((g) => `<li class="ed-nao" aria-disabled="true"><b>${esc(g.nome)}</b><small class="mot">${esc(motivoNao(g, aba.get(g.id)))}</small></li>`).join("");
  }
  $("#ed-in").setAttribute("aria-activedescendant", ed.lista.length ? `ed-op-${ed.sel}` : "");
  // a lista nunca passa da borda da tela: encolhe para caber
  const lst = $("#ed-lista"), box = lst?.closest(".ed-lista-box");
  if (lst && box && !ed.sel) { lst.scrollTop = 0; return; }
  document.getElementById(`ed-op-${ed.sel}`)?.scrollIntoView({ block: "nearest" });
}
function atualizarRodapeOferta() {
  const r = $("#ed-of-rodape"); if (!r) return;
  const n = ed.oferta.size;
  r.innerHTML = `<span>${n ? `${n} marcado${n === 1 ? "" : "s"}` : "Marque quem vai receber a oferta"}</span><button class="btn pri" data-act="ed-ofertar" ${n ? "" : "disabled"}>📲 Chamar</button><button class="link" data-act="ed-copiar">copiar mensagem</button>`;
}
// Depois de escolher o GM: oferecer ou lançar (o mesmo menu no Quadro e no Resumo)
function itensOferecer(dd, of, extras = []) {
  const bh = dd.nat === "bh";
  const outros = itensLancarHE(dd, `Lançar como ${bh ? "hora extra" : "banco de horas (BH+)"}`, bh ? "he" : "bh").flatMap((x) => x.sub ? x.sub.map((y) => ({ ...y, padrao: false, t: `${x.t} · ${y.t}` })) : [x]);
  return [{ t: `${nomeGm(dd.gm)} · ${postoPorId(dd.posto).nome} · ${dd.ini}–${dd.fim}`, act: "ed-nada", desab: true }, { sep: true },
    { t: "Oferecer pelo WhatsApp (copia a mensagem)", act: "pend-copiar-of", d: of, padrao: true },
    ...itensLancarHE(dd, `Já confirmou: lançar ${bh ? "BH+" : "HE"}`, dd.nat || "he"),
    { sep: true },
    { t: "Mais opções", sub: [{ t: "Só marcar como oferecida", act: "pend-oferecer", d: of }, { t: "Só copiar a mensagem", act: "pend-copiar", d: of }, ...extras, { sep: true }, ...outros] }];
}
function escolherEditor(i) {
  const x = ed.lista[i];
  if (!x || x.bloqueado) return;
  if (ed.oferta) { const s0 = ed.oferta; s0.has(x.gm.id) ? s0.delete(x.gm.id) : s0.add(x.gm.id); atualizarRodapeOferta(); atualizarLista(); $("#ed-in").focus(); return; }
  const { modo, d, ctx, el } = ed, X = x.gm.id, reqEd = $("#ed-req")?.value.trim() || "";
  // cobrir vaga com HE: primeiro oferecer (WhatsApp); lançar direto só se ele já confirmou
  if (modo === "add" && x.via !== "rem") {
    const r = (document.getElementById(`ed-op-${i}`) || el).getBoundingClientRect();
    const [vi, vf] = ctx.ini != null ? [ctx.ini, ctx.fim] : intervaloVaga(ctx.posto, ctx.turno), [a, b] = horarioProposto(data, ui.dia, X, ctx.posto, vi, vf);
    const dd = { dia: ui.dia, posto: ctx.posto, gm: X, ini: fmtHm(a), fim: fmtHm(b), req: reqEd, nat: ctx.nat || "he" };
    fecharEditor();
    abrirMenu(itensOferecer(dd, { ...dd, ini: fmtHm(vi), fim: fmtHm(vf) }), r.left, r.bottom + 2, el, {});
    return;
  }
  fecharEditor();
  if (modo === "padrao") { colocarNoPadrao(x.gm, ctx.posto, ctx.per); return; }
  if (modo === "add") {
    const [vi, vf] = ctx.ini != null ? [ctx.ini, ctx.fim] : intervaloVaga(ctx.posto, ctx.turno), pn = postoPorId(ctx.posto).nome;
    if (x.via === "rem") {
      const op = secaoOperacao(data, ctx.posto), parcial = op ? { ini: fmtHm(Math.max(vi, x.ini)), fim: fmtHm(Math.min(vf, x.fim)) } : {};
      mudar(`${nomeGm(X)} remanejado para ${pn}${op ? ` (${parcial.ini}–${parcial.fim})` : ""}${x.daEscala ? ` · abre vaga em ${x.origem}` : ""}`, () => data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: X, de: ui.dia, ate: ui.dia, posto: ctx.posto, ...parcial }));
    } else lancarHE(X, vi, vf, ctx.posto, ctx.nat, reqEd);
    return;
  }
  if (ehHeLancada(d)) { mudar(`${nomeExtra(d)} passou para ${nomeGm(X)}`, () => { const o = data.ocorrencias.find((y) => y.id === d.origem); o.gm = X; if (o.insc) delete o.insc.d; }); return; }
  if (d.nat === "troca") { mudar(`Troca: agora ${nomeGm(X)} cobre ${nomeGm(d.titular)}`, () => { data.ocorrencias.find((o) => o.id === d.origem).substituto = X; }); return; }
  const T = nomeGm(d.gm), r = el.getBoundingClientRect();
  abrirMenu([
    { t: `O que aconteceu com ${T}?`, act: "ed-nada", desab: true },
    { sep: true },
    { t: "Trocaram de serviço (sem hora extra)", act: "ed-motivo", d: { m: "TROCA" } },
    { t: "Folga", act: "ed-motivo", d: { m: "FOLGA" } },
    { t: "Faltou", act: "ed-motivo", d: { m: "FALTA" } },
    { t: "Atestado", act: "ed-motivo", d: { m: "ATESTADO" } },
    { t: "Dispensa", act: "ed-motivo", d: { m: "DISPENSA" } },
    { t: "Compensação de banco de horas", act: "ed-motivo", d: { m: "BH_COMP" } },
    { sep: true }, { t: "Cancelar", act: "dr-cancelar" },
  ], r.left, r.bottom + 2, el, { des: d, escolhido: X, via: x.via });
}

document.addEventListener("toggle", (e) => { if (e.target.id === "pn-mapa" && e.target.open !== !!ui.mapaAberto) { ui.mapaAberto = e.target.open; render(); } }, true);
// barra "Lançar" no layout de planilha: aparece com / ou pelo menu e some com Esc ou ao sair vazia
document.addEventListener("keydown", (e) => {
  if (!planilha()) return;
  if (e.key === "/" && !e.ctrlKey && !e.altKey && !somenteLeitura() && !e.target.closest?.("input, textarea, select, [contenteditable]")) { e.preventDefault(); document.body.classList.add("cmd-aberto"); $("#cmd").focus(); }
  if (e.key === "Escape" && e.target.id === "cmd") document.body.classList.remove("cmd-aberto"); // quem tira o foco é o Esc geral, na hora: com atraso, fechava a lista de quem já voltou a digitar
}, true);
document.addEventListener("focusout", (e) => { if (e.target.id === "cmd") setTimeout(() => { if (!$("#cmd").value && document.activeElement?.id !== "cmd") document.body.classList.remove("cmd-aberto"); }, 200); });
// planilha: Ctrl+PageUp/PageDown troca de aba; Alt abre os menus
document.addEventListener("keydown", (e) => {
  if (!planilha()) return;
  if ((e.ctrlKey || e.altKey) && (e.key === "PageDown" || e.key === "PageUp")) {
    const vs = abasDoPerfil().map(([v]) => v), i = vs.indexOf(ui.view); if (i < 0) return;
    e.preventDefault(); location.hash = vs[(i + (e.key === "PageDown" ? 1 : vs.length - 1)) % vs.length]; return;
  }
  if (ui.menu?.mb && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !document.activeElement?.closest(".mn-sub, .mn-fly")) {
    const bs = [...document.querySelectorAll(".mb-btn")].filter((b) => b.offsetParent), i = bs.findIndex((b) => b.dataset.m === ui.menu.mb);
    e.preventDefault(); e.stopImmediatePropagation(); bs[(i + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length].click();
  }
}, true);
let altSo = false;
document.addEventListener("keydown", (e) => { altSo = e.key === "Alt" && !e.repeat && !e.ctrlKey; });
document.addEventListener("keyup", (e) => { if (e.key === "Alt" && altSo && planilha()) { e.preventDefault(); $(".mb-btn")?.click(); } altSo = false; });
// com um menu aberto, passar o mouse no vizinho já abre o dele
document.addEventListener("mouseover", (e) => { const b = e.target.closest?.(".mb-btn"); if (b && ui.menu?.mb && ui.menu.mb !== b.dataset.m) b.click(); });

document.addEventListener("input", (e) => { const el = e.target; if (el.id !== "ed-outro" || !ed) return; const f = parseFaixa(el.value); el.classList.toggle("erro", !!el.value.trim() && !f); if (f) { [ed.ctx.ini, ed.ctx.fim] = intervalo(f[0], f[1]); document.querySelectorAll(".ed-dur .ed-chip").forEach((c) => c.classList.toggle("on", Number(c.dataset.ini) === ed.ctx.ini && Number(c.dataset.fim) === ed.ctx.fim)); ed.sel = 0; atualizarLista(); } });
document.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; if (e.target.id === "hb-nome") { e.preventDefault(); $("[data-act=hab-criar]").click(); } else if (e.target.dataset?.habNome) e.target.blur(); });
document.addEventListener("keydown", (e) => { if (e.target.id === "ed-outro" && e.key === "Enter") { e.preventDefault(); e.target.blur(); $("#ed-in")?.focus(); } });
// teclado dentro do editor
document.addEventListener("keydown", (e) => {
  if (!ed.modo || e.target.id !== "ed-in") return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fecharEditor(true); return; }
  if (ed.modo !== "hora" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && ui.copiado && !e.target.value) {
    e.preventDefault(); const alvo = ed.el; fecharEditor(); colar(alvo); return; // colar o GM copiado nesta célula
  }
  if (ed.modo === "secao") {
    if (e.key === "Enter") {
      e.preventDefault();
      const nome = e.target.value.trim().toUpperCase(), sec = data.secoes.find((x) => x.id === ed.ctx.secao);
      fecharEditor();
      if (nome && nome !== sec.nome) mudar(`Seção renomeada para ${nome}`, () => { sec.nome = nome; });
    }
    return;
  }
  if (ed.modo === "hora") {
    if (e.key === "Enter") {
      e.preventDefault();
      const f = parseFaixa(e.target.value);
      if (!f) { atualizarDicaHora(); return; }
      const m = $("#ed-modo"), sem = m && !m.hidden && m.querySelector("[value=sem]").checked;
      const d = ed.d, junto = ed.ctx?.junto; fecharEditor();
      if (junto) aplicarHorarioJunto(d, junto, f[0], f[1]); else aplicarHorario(d, f[0], f[1], sem);
    }
    return;
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (ed.lista.length) { ed.sel = (ed.sel + (e.key === "ArrowDown" ? 1 : -1) + ed.lista.length) % ed.lista.length; atualizarLista(); } }
  else if (e.key === "Enter") { e.preventDefault(); escolherEditor(ed.sel); }
}, true);
document.addEventListener("input", (e) => {
  if (e.target.id === "bg-in") { ui.pop.q = e.target.value; ui.pop.gm = null; $("#bg-res").innerHTML = resultadosBuscaGm(e.target.value); return; }
  if (e.target.id === "ver-q") { ui.verQ = e.target.value; $("#ver-corpo").innerHTML = corpoVer(); preencherCelulas(); return; }
  if (ui.drawer?.tipo === "operacao" && /^op-(nome|local|de|ate|ini|fim|obs)$/.test(e.target.id)) { ui.drawer.f[e.target.id.slice(3)] = e.target.value; return; }
  if (e.target.dataset?.oppapel) { ui.drawer.papeis[e.target.dataset.oppapel] = e.target.value; return; }
  if (e.target.id === "hb-q") { const q = norm(e.target.value.trim()); document.querySelectorAll(".hb-l li").forEach((li) => { li.hidden = !!q && !li.dataset.nome.includes(q); }); return; }
  if (e.target.id === "ef-busca") { ui.efetivo.busca = e.target.value; render(); const i = $("#ef-busca"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); return; }
  if (e.target.id === "fr-busca") { ui.frota.busca = e.target.value; render(); const i = $("#fr-busca"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); return; }
  if (e.target.id === "ng-nome") {
    const g = data.gms.find((x) => norm(x.nome) === norm(e.target.value.trim()));
    $("#ng-info").textContent = !e.target.value.trim() ? "" : g ? `Já cadastrado: ${rotuloEquipe(equipe(vigente(g, ui.dia).equipe))} · ${rotuloLotacao(g)}. Será transferido.` : "GM novo: será cadastrado.";
    return;
  }
  if (e.target.closest?.(".form-hf")) { previaHorarioFixo(); return; }
  if (e.target.name === "ed-m") { atualizarDicaHora(true); $("#ed-in").focus(); return; }
  if (e.target.id !== "ed-in") return;
  if (ed.modo === "hora") atualizarDicaHora(); else if (ed.modo !== "secao") { ed.sel = 0; atualizarLista(); }
});
document.addEventListener("mousedown", (e) => {
  const li = e.target.closest("#ed-lista li[data-i]");
  if (li) { e.preventDefault(); if (e.button === 0) escolherEditor(Number(li.dataset.i)); return; } // botão direito: menu (contextmenu)
  if (ed.modo && !e.target.closest("#inline, #menu")) fecharEditor();
});
window.addEventListener("scroll", () => { if (ed.modo && !celular() && Date.now() - ed.aberto > 400) fecharEditor(); }, { passive: true });
document.addEventListener("scroll", (e) => { if (ed.modo && !celular() && e.target !== document && !e.target.closest?.("#inline")) fecharEditor(); }, { passive: true, capture: true });

// navegação e atalhos na planilha
function focaveisPlanilha() { return [...document.querySelectorAll("table.quadro button.chip[data-des], table.quadro td[data-posto]")].filter((el) => el.tagName !== "TD" || !el.querySelector("button.chip")); }
function moverSelecao(dir) {
  const atual = document.activeElement, r0 = atual.getBoundingClientRect(), cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
  let melhor = null, nota = Infinity;
  for (const el of focaveisPlanilha()) {
    if (el === atual) continue;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, dx = x - cx, dy = y - cy;
    const [prim, sec] = dir === "ArrowDown" ? [dy, dx] : dir === "ArrowUp" ? [-dy, dx] : dir === "ArrowRight" ? [dx, dy] : [-dx, dy];
    if (prim <= 4) continue;
    const n = prim + Math.abs(sec) * 3;
    if (n < nota) { nota = n; melhor = el; }
  }
  if (melhor) { melhor.focus(); melhor.scrollIntoView({ block: "nearest", inline: "nearest" }); }
}
function copiar(d) {
  ui.copiado = { ...d }; ui.colando = true;
  const f = $("#colando");
  f.innerHTML = `<span><b>${esc(nomeGm(d.gm))}</b> copiado. Clique na célula onde quer colar.</span><button class="link" data-act="colar-cancelar">Cancelar (Esc)</button>`;
  f.hidden = false;
  document.body.classList.add("modo-colar");
}
function pararColar() { ui.colando = false; $("#colando").hidden = true; document.body.classList.remove("modo-colar"); }
function colar(alvoEl) {
  const td = alvoEl.closest("td[data-posto]");
  if (!ui.copiado || !td) return;
  pararColar();
  const alvo = { td, posto: td.dataset.posto, turno: td.dataset.turno, des: null };
  const itens = opcoesSoltar(ui.copiado, alvo, true);
  const r = td.getBoundingClientRect();
  if (itens.length) abrirMenu(itens, r.left + 8, r.top + 18, td, { des: ui.copiado, drop: alvo });
  else toast(`${nomeGm(ui.copiado.gm)} já está aqui nesse horário.`);
}
document.addEventListener("keydown", (e) => {
  if (ed.modo || !$("#menu").hidden || ui.pop || soVer()) return;
  const el = document.activeElement;
  if (!el?.closest?.("table.quadro")) return;
  const chipEl = el.matches("button.chip[data-des]") ? el : null, td = el.matches("td[data-posto]") ? el : null;
  if (!chipEl && !td) return;
  if (e.key.startsWith("Arrow")) { e.preventDefault(); moverSelecao(e.key); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === "c" && chipEl) { e.preventDefault(); copiar(ui.desMap.get(chipEl.dataset.des)); return; }
  if (ctrl && e.key.toLowerCase() === "v") { e.preventDefault(); colar(el); return; }
  if (ctrl || e.altKey) return;
  if (chipEl) {
    const d = ui.desMap.get(chipEl.dataset.des);
    if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); abrirPop("card", chipEl, { des: d }); }
    else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const r = chipEl.getBoundingClientRect();
      if (ehHeLancada(d)) abrirMenu([...itensRemoverHE(d, chipEl.closest("td[data-turno]")?.dataset.turno), { sep: true }, { t: "Cancelar", act: "dr-cancelar" }], r.left, r.bottom + 2, chipEl, { des: d });
      else abrirMenu([{ t: `Tirar ${nomeGm(d.gm)} do dia:`, act: "ed-nada", desab: true }, { sep: true }, ...[["FOLGA", "Folga"], ["FALTA", "Faltou"], ["ATESTADO", "Atestado"], ["DISPENSA", "Dispensa"], ["BH_COMP", "Compensação de banco de horas"]].map(([m, t]) => ({ t, act: "mn-tirar", d: { m } })), { sep: true }, { t: "Cancelar", act: "dr-cancelar" }], r.left, r.bottom + 2, chipEl, { des: d });
    }
    return;
  }
  if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); abrirEditor("add", td, { posto: td.dataset.posto, turno: td.dataset.turno }); }
  else if (e.key.length === 1 && /\p{L}/u.test(e.key)) { e.preventDefault(); abrirEditor("add", td, { posto: td.dataset.posto, turno: td.dataset.turno, inicial: e.key }); }
});

// ---------- HE FIXA COMO NO PADRÃO, ÍCONES, SEÇÕES, ESTENDER ----------
// "FULANO (13:00/19:00) 3HE": o trecho normal e a HE fixa colada nele aparecem juntos, com o número em vermelho.
const fmtHE = (min) => `${String(Math.round((min / 60) * 10) / 10).replace(".", ",")}HE`;
// Serviço que atravessa turnos (ex.: 18–06 + HE fixa 06–07): o número vermelho fica na coluna onde o serviço COMEÇA,
// e o horário estendido (…/07:00) na coluna onde termina.
function totalHeFixaColada(d, todas) {
  if (!todas.some((x) => x.gm === d.gm && x.fixa && !x.recorrente && x.ini === d.fim)) return 0;
  return todas.filter((x) => x.gm === d.gm && x.fixa && !x.recorrente).reduce((s, x) => s + x.fim - x.ini, 0);
}
function numeroHeNaColuna(d, t, junto, todas) {
  const ps = partesVisuais(d);
  if (ps.length < 2) return junto?.total || 0;
  return ps[0].t === t ? totalHeFixaColada(d, todas) : 0;
}
function juntarHeFixa(lista, t, todas) {
  const fora = new Set(), junto = new Map();
  for (const he of lista.filter((d) => d.fixa && !d.recorrente)) {
    const normal = lista.find((d) => d.gm === he.gm && d.nat !== "he" && partesVisuais(d).find((p) => p.t === t)?.fim === he.ini);
    if (normal) {
      fora.add(he);
      const total = todas.filter((x) => x.gm === he.gm && x.fixa && !x.recorrente).reduce((s, x) => s + x.fim - x.ini, 0);
      junto.set(normal, { he, total });
    }
  }
  return { mostrar: lista.filter((d) => !fora.has(d)), junto };
}
// Trechos colados do mesmo GM na mesma coluna (serviço + extensão, HE fixa + HE lançada…) = um quadradinho só,
// com o horário inteiro e as HEs somadas. Só na exibição: cada lançamento continua separado no controle.
// BH+ não se junta (é outra conta).
function unirTrechos(mostrar, junto, t, todas) {
  const hora = (x) => textoCelula(x, t).split("/"), fimDe = (x) => junto.has(x) ? fmtHm(junto.get(x).he.fim) : hora(x)[1];
  const minutos = (x) => { const v = partesVisuais(x).find((q) => q.t === t); return v ? v.fim - v.ini : Math.min(x.fim, t.fim) - Math.max(x.ini, t.ini); };
  const fora = new Set(), uniao = new Map();
  for (const d of mostrar) {
    if (fora.has(d) || d.nat === "bh") continue;
    const cadeia = [d];
    for (;;) { const prox = mostrar.find((x) => x !== d && !cadeia.includes(x) && !fora.has(x) && x.gm === d.gm && x.nat !== "bh" && hora(x)[0] === fimDe(cadeia.at(-1)) && (x.nat === "he" || cadeia.every((y) => y.nat === "he"))); if (!prox) break; cadeia.push(prox); }
    if (cadeia.length < 2) continue;
    const dono = cadeia.find((x) => x.nat !== "he") || cadeia[0], resto = cadeia.filter((x) => x !== dono);
    const he = (dono.nat !== "he" ? numeroHeNaColuna(dono, t, junto.get(dono), todas) : dono.fixa && !dono.recorrente ? dono.fim - dono.ini : minutos(dono)) + resto.reduce((n, x) => n + (x.nat === "he" ? minutos(x) : 0), 0);
    resto.forEach((x) => fora.add(x));
    uniao.set(dono, { resto, cadeia, he, hr: `${hora(cadeia[0])[0]}/${fimDe(cadeia.at(-1))}`, direto: resto.every((x) => x.extensao && x.alvo && x.alvo === dono.alvo) });
  }
  return { mostrar: mostrar.filter((d) => !fora.has(d)), uniao };
}
const rotuloTrecho = (x) => `${x.nat !== "he" ? "Serviço" : x.fixa && !x.recorrente ? "HE fixa" : x.recorrente ? "HE recorrente" : "Hora extra"} ${fmtHm(x.ini)}–${fmtHm(x.fim)}`;
// os trechos de HE que estão dentro do quadradinho único: mudar ou tirar cada um
function trechosDoChip(el, d) {
  const ids = el?.closest?.("button.chip")?.dataset.trechos; return ids ? ids.split(",").map((i) => ui.desMap?.get(i)).filter((x) => x && x !== d) : [];
}
function itensTrechos(el, d) {
  return trechosDoChip(el, d).map((x) => ({ t: rotuloTrecho(x), sub: [
    ...(x.recorrente ? [{ t: "Não fazer hoje", act: "mn-trecho", d: { des: x.id, a: "semrec" } }] : [{ t: "Mudar o horário…", act: "mn-trecho", d: { des: x.id, a: "hora" } }]),
    ...(ehHeLancada(x) || x.extensao ? [{ t: "Tirar esta hora extra", act: "mn-trecho", d: { des: x.id, a: "tirar" } }] : [])] }));
}
const ICONES = {
  vtr: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11h.5A1.5 1.5 0 0 1 21 12.5V17h-2v1.5a1 1 0 0 1-2 0V17H7v1.5a1 1 0 0 1-2 0V17H3v-4.5A1.5 1.5 0 0 1 4.5 11zm2.2 0h9.6l-1.2-3.3a.5.5 0 0 0-.5-.3H8.9a.5.5 0 0 0-.5.3zM6.5 15a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zm11 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/><rect x="10" y="3" width="4" height="1.6" rx=".5"/></svg>`,
  moto: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7zm0-1.8a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4zm14 1.8a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7zm0-1.8a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4zM13.5 6h2.2l1.6 4.2 1 .1-.6 1.6-2-.2-1.6 3.3H9.8l-2-3H4.5V10h4.2l1.7 2.4h2.1L14 9.5z"/></svg>`,
  grupo: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5zm0 4.2l-1.3 2.7-3 .4 2.2 2.1-.5 3L12 13l2.6 1.4-.5-3 2.2-2.1-3-.4z"/></svg>`,
};
const iconePosto = (p) => (p.tipo === "moto" ? ICONES.moto : p.tipo === "vtr" ? ICONES.vtr : "");

// Vaga aberta por dispensa em parte do turno: a hora exata em que falta gente (junta os pedaços colados do mesmo período)
function trechoFuro(furos, posto, turno) {
  const [x, y] = periodoDoTurno(turno), l = furos.filter((f) => f.posto === posto).map((f) => { const t = TURNOS.find((k) => k.id === f.turno); return { f, a: f.ini ?? t.ini, b: f.fim ?? t.fim }; }).filter((k) => k.a >= x && k.b <= y).sort((p, q) => p.a - q.a), eu = l.find((k) => k.f.turno === turno);
  if (!eu || !l.some((k) => k.f.ini != null)) return null;
  let [a, b] = [eu.a, eu.b]; for (const k of l) if (k.a <= b && k.b >= a) { a = Math.min(a, k.a); b = Math.max(b, k.b); } return [a, b];
}
// intervalo padrão para cobrir uma vaga: o do reforço do posto (ex.: EJA 19–23) ou o do turno
function intervaloVaga(postoId, turnoId) {
  const p = postoPorId(postoId), t = TURNOS.find((x) => x.id === turnoId);
  if (p?.reforco) { const [a, b] = intervalo(p.reforco.ini, p.reforco.fim); if (sobrepoe(a, b, t.ini, t.fim) > 0) return [a, b]; }
  const tr = trechoFuro(calcularDia(data, ui.dia).furos, postoId, turnoId); if (tr) return tr;
  // padrão de 12h (período inteiro); só 6h se a outra metade do período já tem gente
  const [x, y] = periodoDoTurno(turnoId), outro = TURNOS.find((o) => o.id !== turnoId && o.ini >= x && o.fim <= y);
  const furos = calcularDia(data, ui.dia).furos;
  return outro && furos.some((f) => f.posto === postoId && f.turno === outro.id) || !outro || !postoPorId(postoId)?.vagas?.[outro.id] ? [x, y] : [t.ini, t.fim];
}
const periodoDoTurno = (turnoId) => (["t2", "t3"].includes(turnoId) ? [420, 1140] : [1140, 1860]);
// opções de horário para pôr alguém numa vaga: 12h, 6h do turno, e o reforço do posto
function opcoesVaga(postoId, turnoId) {
  const t = TURNOS.find((x) => x.id === turnoId), [x, y] = periodoDoTurno(turnoId), p = postoPorId(postoId);
  const ops = [[x, y, "12h"], [t.ini, t.fim, "6h"]];
  if (p?.reforco) { const [a, b] = intervalo(p.reforco.ini, p.reforco.fim); ops.unshift([a, b, fmtHoras(b - a)]); }
  const tr = trechoFuro(calcularDia(data, ui.dia).furos, postoId, turnoId); if (tr) ops.unshift([...tr, fmtHoras(tr[1] - tr[0])]);
  return ops.filter(([a, b], i, arr) => arr.findIndex(([c, d]) => c === a && d === b) === i);
}
// ---------- HE OFERECIDA (WhatsApp) ----------
// Vermelho = ninguém sabe da vaga; laranja = HE oferecida, aguardando resposta; preenchida = resolvido.
// OFERTA: { posto, de, ini, fim, nat, vagas, gms: [{ gm, estado: "oferecida" | "confirmou" | "recusou" }], fechada }
const ofertasAbertas = (dia) => data.ocorrencias.filter((o) => o.tipo === "OFERTA" && o.de === dia && !o.fechada);
function ofertaDaVaga(posto, turno, dia) {
  const t = TURNOS.find((x) => x.id === turno);
  return ofertasAbertas(dia).find((o) => o.posto === posto && (!t || sobrepoe(...intervalo(o.ini, o.fim), t.ini, t.fim) > 0));
}
const aguardando = (o) => o.gms.filter((g) => g.estado === "oferecida");
function mensagemOferta(o, gms = o.gms ? aguardando(o).map((g) => g.gm) : []) {
  return mensagemHE(gms.length === 1 ? gms[0] : null, [o]);
}
// copia sem aviso próprio, para quem já mostra o seu
function copiarQuieto(txt) {
  if (!navigator.clipboard?.writeText) { copiarTexto(txt); return; }
  try { navigator.clipboard.writeText(txt).catch(() => {}); } catch { /* segue */ }
}
function copiarTexto(txt) {
  const ok = () => toast("Mensagem copiada. É só colar no WhatsApp.");
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(ok, () => fallback()); else fallback();
  function fallback() { const t = document.createElement("textarea"); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); ok(); } catch { prompt("Copie a mensagem:", txt); } t.remove(); }
}
function ofertar(posto, dia, ini, fim, gms, nat = "he") {
  const [a, b] = typeof ini === "number" ? [ini, fim] : intervalo(ini, fim), I = fmtHm(a), F = fmtHm(b);
  const furos = calcularDia(data, dia).furos.filter((f) => f.posto === posto && sobrepoe(a, b, ...[TURNOS.find((t) => t.id === f.turno)].map((t) => [t.ini, t.fim]).flat()) > 0);
  const vagas = Math.max(1, ...furos.map((f) => f.faltam));
  let o = ofertasAbertas(dia).find((x) => x.posto === posto && sobrepoe(...intervalo(x.ini, x.fim), a, b) > 0); // mesma vaga: entra na oferta já aberta
  const novos = gms.filter((g) => !o?.gms.some((x) => x.gm === g));
  if (!novos.length) { toast("Já foi oferecida a esses GMs."); return null; }
  mudar(`HE oferecida a ${novos.map(nomeGm).join(", ")} · ${postoPorId(posto).nome} ${I}–${F} (${ddmm(dia)})`, () => { o = registrarOferta(posto, dia, I, F, novos, nat, vagas); });
  return o;
}
function registrarOferta(posto, dia, I, F, gms, nat, vagas) { // sem salvar: usar dentro de mudar()
  const [a, b] = intervalo(I, F), agora = new Date().toISOString();
  let o = ofertasAbertas(dia).find((x) => x.posto === posto && sobrepoe(...intervalo(x.ini, x.fim), a, b) > 0);
  if (!o) { o = { id: novoId(), tipo: "OFERTA", posto, de: dia, ini: I, fim: F, nat, vagas, gms: [], criada: agora }; data.ocorrencias.push(o); }
  for (const g of gms) if (!o.gms.some((x) => x.gm === g)) o.gms.push({ gm: g, estado: "oferecida", em: agora });
  return o;
}
function responderOferta(id, gm, estado, funcao = "") {
  const o = data.ocorrencias.find((x) => x.id === id), g = o?.gms.find((x) => x.gm === gm);
  if (!g) return;
  if (estado === "recusou" || estado === "cancelada") {
    mudar(estado === "recusou" ? `${nomeGm(gm)} recusou a HE` : `Envio para ${nomeGm(gm)} cancelado`, () => { g.estado = estado; if (!aguardando(o).length) o.fechada = true; });
    if (estado === "recusou" && ui.view === "quadro" && !ui.drawer) abrirProximo(o, gm);
    return;
  }
  const conf = o.gms.filter((x) => x.estado === "confirmou").length + 1;
  const [a, b] = horarioProposto(data, o.de, gm, o.posto, ...intervalo(o.ini, o.fim));
  const [oa, ob] = intervalo(o.ini, o.fim), parte = b - a < ob - oa;
  mudar(`${nomeGm(gm)} confirmou: ${o.nat === "bh" ? "BH+" : "HE"} ${fmtHm(a)}–${fmtHm(b)} em ${postoPorId(o.posto).nome}${parte ? ` (estende 6h; o resto continua vaga)` : conf >= o.vagas ? " · vaga preenchida" : ` · falta${o.vagas - conf === 1 ? "" : "m"} ${o.vagas - conf}`}${aguardando(o).length > 1 ? ` · ${aguardando(o).length - 1} ainda aguardando resposta` : ""}`, () => {
    g.estado = "confirmou";
    data.ocorrencias.push({ id: novoId(), tipo: o.nat === "bh" ? "BH_MAIS" : "HE", gm, de: o.de, ini: fmtHm(a), fim: fmtHm(b), posto: o.posto, req: "", oferta: o.id, ...(funcao ? { funcao } : {}) });
    if (!aguardando(o).length) o.fechada = true; // só fecha quando todos tiverem resposta (confirmou, recusou ou envio cancelado)
  });
}
// Clique na vaga laranja: Aceitou ou Recusou. O resto fica em "Mais opções".
function menuOferta(o, el) {
  const r = el.getBoundingClientRect(), ag = aguardando(o), vtr = emVtr(o.posto), cheia = o.gms.filter((x) => x.estado === "confirmou").length >= o.vagas, falta = vtr ? funcaoQueFalta(o.posto, o.de, o.ini, o.fim) : "", R = (g, e, fn) => ({ id: o.id, gm: g.gm, e, ...(fn ? { fn } : {}) });
  const mais = [...(vtr ? ag.map((g) => { const f = falta === "Motorista" ? "Patrulheiro" : "Motorista"; return { t: `${nomeGm(g.gm)} aceitou como ${f.toLowerCase()}`, act: "of-resp", d: R(g, "confirmou", f) }; }) : []),
    { t: "Copiar a mensagem de novo", act: "of-copiar", d: { id: o.id } }, { t: "Chamar mais alguém…", act: "of-mais", d: { id: o.id } }, { sep: true },
    ...(ag.length > 1 ? ag.map((g) => ({ t: `Cancelar o convite de ${nomeGm(g.gm)}`, act: "of-resp", d: R(g, "cancelada") })) : []),
    { t: ag.length > 1 ? "Cancelar todos os convites" : ag.length ? "Cancelar o convite" : "Encerrar a oferta", act: "of-cancelar", d: { id: o.id } },
    ...o.gms.filter((g) => g.estado !== "oferecida").map((g) => ({ t: `${nomeGm(g.gm)}: ${{ confirmou: "✓ aceitou", recusou: "✗ recusou", cancelada: "convite cancelado" }[g.estado] || g.estado}`, act: "ed-nada", desab: true }))];
  abrirMenu([...ag.flatMap((g) => [{ t: `${nomeGm(g.gm)} · ${o.ini} às ${o.fim}`, act: "ed-nada", desab: true, cls: "mn-tit" },
    { t: `✓ Aceitou${falta ? ` (${falta.toLowerCase()})` : ""}${cheia ? " · vaga já preenchida" : ""}`, act: "of-resp", d: R(g, "confirmou", falta), cls: "mn-sim" }, { t: "✗ Recusou", act: "of-resp", d: R(g, "recusou"), cls: "mn-nao" }, { sep: true }]),
    ...(ag.length ? [{ t: "Mais opções", sub: mais }] : mais)], r.left, r.bottom + 2, el, {});
}
// Recusou: já aparece o próximo nome, com a mensagem pronta
function abrirProximo(o, gm) {
  const x = semOferta(o.de).find((y) => y.posto.id === o.posto && sobrepoe(...intervalo(o.ini, o.fim), y.ini, y.fim) > 0); if (!x) return;
  ui.drawer = { tipo: "passo", dia: o.de, so: chaveVaga(x), recusou: gm, pulou: [], alt: 0, chave: "", total: 0, antes: new Set(data.ocorrencias.map((y) => y.id)) }; render();
}
// Dispensa a vaga descoberta só neste dia (reduz as vagas do turno), e ela sai dos avisos
function deixarSemGm(postoId, turnos, dia) {
  if (secaoOperacao(data, postoId)) turnos = TURNOS.map((t) => t.id); // operação é uma vaga só, do início ao fim
  const p = postoPorId(postoId), furos = calcularDia(data, dia).furos.filter((f) => f.posto === postoId && turnos.includes(f.turno));
  if (!furos.length) return;
  const nomes = furos.map((f) => TURNOS.find((t) => t.id === f.turno).nome.split(" ")[0]).join(" e ");
  mudar(furos.every((f) => f.tem) ? `${p.nome}: ${nomes} turno ${p.tipo === "vtr" && furos[0].tem === 1 ? "liberada com 1 GM" : "só com quem já está"} em ${ddmm(dia)}` : `${p.nome}: ${nomes} turno sem GM em ${ddmm(dia)} (vaga dispensada)`, () => aplicarSemGm(postoId, turnos, dia));
}
// diminui as vagas do posto só neste dia, na medida do que falta (sem abrir furo)
function aplicarSemGm(postoId, turnos, dia) {
  const p = postoPorId(postoId), cd = calcularDia(data, dia), aj = cd.ajustesPosto.get(postoId)?.vagas;
  const furos = cd.furos.filter((f) => f.posto === postoId && turnos.includes(f.turno));
  if (!furos.length) return;
  const base = { ...(aj?.vagas || { ...p.vagas, ...cd.vagasDia.get(postoId) }) };
  for (const f of furos) base[f.turno] = Math.max(0, (base[f.turno] || 0) - f.faltam);
  if (aj && aj.de === dia && (aj.ate || aj.de) === dia) aj.vagas = base;
  else data.ocorrencias.push({ id: novoId(), tipo: "VAGAS", posto: postoId, de: dia, ate: dia, vagas: base, obs: "vaga dispensada" });
}
// Lança HE numa vaga. Quem já trabalha hoje colado à vaga só estende 6h; o resto continua vaga a cobrir.
function lancarHE(X, ini, fim, posto, nat = "he", req = "") {
  const eja = horarioEja(data, ui.dia, X, posto, ini, fim);
  const [a, b] = eja || limitarExtensao(data, ui.dia, X, ini, fim), pn = postoPorId(posto).nome, resto = eja ? 0 : fim - ini - (b - a);
  const bh = nat === "bh";
  mudar(`${nomeGm(X)} com ${bh ? "banco de horas (BH+)" : "hora extra"} ${fmtHm(a)}–${fmtHm(b)} em ${pn}${req ? ` · REQ ${req}` : ""}${eja && a !== ini ? ` (começa quando termina o serviço dele; clique no horário para mudar)` : ""}${resto ? ` (estende ${fmtHoras(b - a)}; faltam ${fmtHoras(resto)} a cobrir)` : ""}`,
    () => data.ocorrencias.push({ id: novoId(), tipo: bh ? "BH_MAIS" : "HE", gm: X, de: ui.dia, ini: fmtHm(a), fim: fmtHm(b), posto, req }));
}
// Tirar uma hora extra: só o turno clicado ou ela toda
function itensRemoverHE(d, turnoId) {
  const o = data.ocorrencias.find((x) => x.id === d.origem), t = TURNOS.find((x) => x.id === turnoId);
  const [a, b] = o ? intervalo(o.ini, o.fim) : [d.ini, d.fim];
  const toda = { t: `Remover toda a hora extra (${fmtHm(a)}–${fmtHm(b)})`, act: "mn-remover-he" };
  if (!t || !o || o.tipo !== "HE" || sobrepoe(a, b, t.ini, t.fim) >= b - a) return [{ ...toda, t: o?.tipo === "BH_MAIS" ? "Remover este banco de horas" : "Remover esta hora extra", padrao: true }];
  const [x, y] = [Math.max(a, t.ini), Math.min(b, t.fim)];
  return [{ t: `Remover só o ${t.nome.toLowerCase()} (${fmtHm(x)}–${fmtHm(y)})`, act: "mn-remover-turno", d: { turno: turnoId }, padrao: true }, toda];
}
function removerTurnoHE(d, turnoId) {
  const o = data.ocorrencias.find((x) => x.id === d.origem), t = TURNOS.find((x) => x.id === turnoId);
  const [a, b] = intervalo(o.ini, o.fim), x = Math.max(a, t.ini), y = Math.min(b, t.fim);
  mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)}: tirado ${fmtHm(x)}–${fmtHm(y)}`, () => {
    const i = data.ocorrencias.indexOf(o), partes = [[a, x], [y, b]].filter(([p, q]) => q > p);
    const novas = partes.map(([p, q], k) => ({ ...o, id: k ? novoId() : o.id, ini: fmtHm(p), fim: fmtHm(q) }));
    data.ocorrencias.splice(i, 1, ...novas);
  });
}
// nome dos turnos que um horário cobre: "3º e 4º turno"
function turnosDe(a, b) {
  const ts = TURNOS.filter((t) => sobrepoe(a, b, t.ini, t.fim) >= 60).map((t) => t.nome.split(" ")[0]);
  return ts.length > 1 ? `${ts.slice(0, -1).join(", ")} e ${ts.at(-1)} turno` : `${ts[0] || ""} turno`;
}
// HE fixa (semanal) colada ao serviço normal: estender aumenta a própria HE fixa, sem criar outra HE por cima
function parFixa(d) {
  const todas = [...(ui.desMap?.values() || [])].filter((x) => x.gm === d.gm);
  if (d.fixa && !d.recorrente) { const n = todas.find((x) => !x.fixa && x.nat !== "he" && x.fim === d.ini); return n ? { normal: n, he: d } : null; }
  const he = todas.find((x) => x.fixa && !x.recorrente && x.ini === d.fim);
  return he ? { normal: d, he } : null;
}
function itensEstender(d) {
  if (ehHeLancada(d) || d.recorrente) return [];
  const pf = parFixa(d);
  const [, b0] = pf ? [0, pf.he.fim] : (d.alvo || `${d.ini}-${d.fim}`).split("-").map(Number);
  const cabe = [360, 60, 120, 180].filter((m) => !chocaHorario(d, fmtHm(d.ini), fmtHm(b0 + m))); // serviço em dois trechos: não estende por cima do segundo
  return [{ t: "Estender horário", sub: [
    ...cabe.map((m) => ({ t: `+${m / 60}h (até ${fmtHm(b0 + m)}) · hora extra`, act: "mn-estender", d: { fim: fmtHm(b0 + m) }, padrao: m === 360 })),
    ...(cabe.length ? [{ sep: true }] : []), { t: "Outro horário…", act: "mn-outro-horario" },
  ] }];
}

// seção: renomear ali mesmo
function abrirEditorSecao(el, secaoId) {
  fecharMenu(); fecharPop(); fecharEditor();
  const r = el.getBoundingClientRect(), box = $("#inline"), s = data.secoes.find((x) => x.id === secaoId);
  Object.assign(ed, { modo: "secao", el, ctx: { secao: secaoId }, d: null, aberto: Date.now() });
  box.innerHTML = `<input id="ed-in" class="ed-in" value="${esc(s.nome)}" aria-label="Nome da seção" autocomplete="off"><div class="ed-dica">Enter salva · Esc cancela · botão direito: mais opções</div>`;
  box.hidden = false;
  box.style.left = Math.max(4, r.left - 2) + "px"; box.style.top = r.top - 2 + "px"; box.style.minWidth = Math.max(r.width + 40, 280) + "px";
  $("#ed-in").focus(); $("#ed-in").select();
}

// ---------- HORÁRIO FIXO / LOTAÇÃO (formulário único) ----------
const DIAS_SEM = ["D", "S", "T", "Q", "Q", "S", "S"];
function mudarLotacao(g, mudancas, desde, msg) {
  const antes = vigente(g, somaDias(desde, -1));
  mudar(msg, () => {
    g.historico = [...(g.historico || []).filter((h) => h.ate < somaDias(desde, -1)), { ate: somaDias(desde, -1), equipe: antes.equipe, lotacao: antes.lotacao, dias: antes.dias }];
    Object.assign(g, mudancas);
    if (mudancas.dias === undefined && mudancas.equipe && equipe(mudancas.equipe)?.tipo !== "semanal") delete g.dias;
  });
}
function textoHorario(segs) {
  const { faixas, heMin } = descreverSegmentos(segs || []);
  return `${faixas.replace(/-/g, "–").replace(/ /g, " + ")}${heMin ? ` · ${fmtHE(heMin)}` : ""}`;
}
function formHorarioFixo(g, desde) {
  const lot = g.lotacao || { posto: data.postos[0].id, funcao: "", segmentos: [] };
  const atual = descreverSegmentos(lot.segmentos), alt = lot.alternativa ? descreverSegmentos(lot.alternativa.segmentos) : null;
  const sem = equipe(g.equipe)?.tipo === "semanal", dias = g.dias || [1, 2, 3, 4, 5];
  const futuras = (g.historico || []).filter((h) => h.ate >= somaDias(desde, -1));
  return `<div class="form form-hf">
    <label>Vale a partir de <input type="date" id="hf-desde" value="${desde}"></label>
    ${futuras.length ? `<p class="aviso">Já existe mudança em ${futuras.map((h) => ddmm(somaDias(h.ate, 1))).join(", ")}. Salvar com data anterior substitui.</p>` : ""}
    <div class="linha"><label>Escala <select id="hf-eq">${data.equipes.map((e) => `<option value="${e.id}" ${e.id === g.equipe ? "selected" : ""}>${esc(rotuloEquipe(e, desde))}</option>`).join("")}</select></label>
      <label>Função <input id="hf-fn" value="${esc(lot.funcao || "")}" placeholder="Motorista, Patrulheiro…" size="12"></label></div>
    <label>Posto ou viatura <select id="hf-posto">${opcoesPosto(lot.posto)}</select></label>
    <div class="modelos-hf"><span class="rot">Modelos</span>${modelosHorario().map((m, i) => `<button type="button" class="ed-chip" data-act="hf-modelo" data-i="${i}" title="${esc(m.hor)}${m.he ? ` · ${m.he}HE` : ""}">${esc(m.nome)}</button>`).join("")}<button type="button" class="link" data-act="hf-salvar-modelo">+ salvar este como modelo</button></div>
    <div class="linha"><label class="cresce">Horário <input id="hf-hor" value="${esc(atual.faixas)}" placeholder="ex.: 07-12 13-19" autocomplete="off"></label>
      <label>HE fixa por dia (h) <input id="hf-he" type="number" min="0" max="12" step="0.5" value="${atual.heMin / 60}" size="4"></label></div>
    <div id="hf-dias" class="dias-sem" ${sem ? "" : "hidden"}><span class="rot">Dias</span>${[1, 2, 3, 4, 5, 6, 0].map((n) => `<label class="dia-chk"><input type="checkbox" value="${n}" ${dias.includes(n) ? "checked" : ""}>${DIAS_SEM[n]}</label>`).join("")}</div>
    <label class="toggle"><input type="checkbox" id="hf-alt" ${alt ? "checked" : ""}> Horário diferente nos dias do padrão par</label>
    <div class="linha" id="hf-alt-campos" ${alt ? "" : "hidden"}><label class="cresce">Horário (padrão par) <input id="hf-alt-hor" value="${esc(alt?.faixas || "")}" placeholder="ex.: 11-12 13-23"></label>
      <label>HE fixa (h) <input id="hf-alt-he" type="number" min="0" max="12" step="0.5" value="${(alt?.heMin || 0) / 60}" size="4"></label></div>
    <p id="hf-previa" class="previa"></p>
    <button class="btn pri" data-act="hf-salvar">Salvar</button></div>`;
}
// Adicionar GM: novo cadastro ou GM que já existe, com escala, posto, horário, HE fixa e dias
function drawerGmNovo(d) {
  const eq = equipe(d.equipe) || data.equipes.find((e) => e.tipo === "semanal") || data.equipes[0];
  const g0 = { nome: "", equipe: eq.id, dias: [1, 2, 3, 4, 5], lotacao: { posto: d.posto || data.postos.find((p) => p.ativo !== false)?.id, funcao: "", segmentos: eq.tipo === "semanal" ? [{ ini: "07:00", fim: "12:00" }, { ini: "13:00", fim: "19:00" }] : eq.periodo === "noite" ? [{ ini: "19:00", fim: "07:00" }] : [{ ini: "07:00", fim: "19:00" }] } };
  return `<div class="dw-head"><div><p class="eyebrow">Padrões</p><h2>Adicionar GM</h2><p class="meta">Escreva o nome de guerra. Se o GM já existir, ele é transferido para cá a partir da data escolhida; se não, é cadastrado.</p></div>
    <button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body">
    <label class="campo-nome">Nome do GM <input id="ng-nome" list="ng-lista" placeholder="ex.: SILVA" autocomplete="off" value="${esc(d.nome || "")}"></label>
    <datalist id="ng-lista">${data.gms.filter((g) => g.ativo !== false).map((g) => `<option value="${esc(g.nome)}">`).join("")}</datalist>
    <p class="meta" id="ng-info"></p>
    ${formHorarioFixo(g0, ui.padrao?.desde || ui.dia).replace('data-act="hf-salvar">Salvar', 'data-act="ng-salvar">Adicionar')}
  </div>`;
}
// Modelos de horário (12h dia, 12h noite, noite com HE fixa no fim…); dá para salvar novos
const MODELOS_PADRAO = [
  { nome: "12h dia (07–19)", hor: "07-19", he: 0 }, { nome: "12h noite (19–07)", hor: "19-07", he: 0 },
  { nome: "Noite 18–06 + 1HE (06–07)", hor: "18-07", he: 1 }, { nome: "Dia 06–18", hor: "06-18", he: 0 },
  { nome: "Expediente 07–12 · 13–16 + 2HE", hor: "07-12 13-18", he: 2 },
];
const modelosHorario = () => [...MODELOS_PADRAO, ...(data.config.modelosHorario || [])];
function previaHorarioFixo() {
  const el = $("#hf-previa");
  if (!el) return null;
  const f = lerFaixas($("#hf-hor").value), heMin = Math.round(Number($("#hf-he").value || 0) * 60);
  $("#hf-dias").hidden = equipe($("#hf-eq").value)?.tipo !== "semanal";
  $("#hf-alt-campos").hidden = !$("#hf-alt").checked;
  if (!f) { el.innerHTML = `<span class="falta-txt">Escreva o horário como 07-12 13-19</span>`; return null; }
  const segs = montarSegmentos(f, heMin);
  let alt = null;
  if ($("#hf-alt").checked) {
    const fa = lerFaixas($("#hf-alt-hor").value);
    if (!fa) { el.innerHTML = `<span class="falta-txt">Escreva o horário do padrão par (ex.: 11-12 13-23)</span>`; return null; }
    alt = { quando: data.equipes.filter((e) => e.tipo === "alternado" && padraoNoMes(e.id, $("#hf-desde").value || ui.dia) === "par").map((e) => e.id), segmentos: montarSegmentos(fa, Math.round(Number($("#hf-alt-he").value || 0) * 60)) };
  }
  const desc = (ss) => ss.map((s) => `${s.ini}–${s.fim}${s.tipo === "he" ? ` <b class="he-num">HE</b>` : ""}`).join(" + ");
  el.innerHTML = `Fica: ${desc(segs)}${heMin ? ` · <b class="he-num">${fmtHE(heMin)}</b> por dia` : ""}${alt ? `<br>Dias do padrão par: ${desc(alt.segmentos)}` : ""}`;
  return { segs, alt };
}

// ---------- ABA PADRÕES ----------
function equipesDoPadrao(qual, mes) {
  const imp = calcularDia(data, `${mes}-01`).equipes;
  return data.equipes.filter((e) => e.tipo === "alternado" && (qual === "impar") === imp.includes(e.id)).map((e) => e.id);
}
// Mês a que "ímpares/pares" se refere: depois de um mês de 31 dias as equipes invertem
function mesesDoPadrao(qual, mes) {
  const prox = (m) => mesDe(somaDias(`${m}-28`, 4)), curto = (m) => MESES[Number(m.slice(5)) - 1].slice(0, 3), eq = equipesDoPadrao(qual, mes).join(), vale = [mes];
  let m = prox(mes); while (vale.length < 3 && equipesDoPadrao(qual, m).join() === eq) { vale.push(m); m = prox(m); }
  return vale.length > 2 ? curto(mes) : `${vale.map(curto).join(" e ")} · em ${curto(m)} vira ${qual === "impar" ? "par" : "ímpar"}`;
}
function vPadroes() {
  const pd = (ui.padrao ||= { aba: "impar", mes: mesDe(ui.dia), desde: ui.dia });
  if (pd.aba !== "inspetores") pd.mes = mesDe(pd.desde); // o mês acompanha a data; só a escala de inspetores navega por mês
  const ref = pd.desde, mes = pd.mes;
  const ativos = data.gms.filter((g) => g.ativo !== false).map((g) => ({ g, v: vigente(g, ref) }));
  const eqImp = equipesDoPadrao("impar", mes), eqPar = equipesDoPadrao("par", mes);
  const conta = (eqs, per) => ativos.filter(({ v }) => eqs.includes(v.equipe) && equipe(v.equipe).periodo === per).length;
  const sem = ativos.filter(({ v }) => equipe(v.equipe)?.tipo === "semanal");
  const abas = [["impar", "Dias ímpares", `${conta(eqImp, "dia")} de dia, ${conta(eqImp, "noite")} à noite`], ["par", "Dias pares", `${conta(eqPar, "dia")} de dia, ${conta(eqPar, "noite")} à noite`], ["semanal", "Segunda a sexta", `${sem.length} GMs`]];
  const outra = { inspetores: "Inspetores", efetivo: "Todos os GMs", habs: "Habilitações" }[pd.aba];
  let corpo;
  if (pd.aba === "efetivo") corpo = tabelaEfetivo(ref);
  else if (pd.aba === "habs") corpo = telaHabs(ref);
  else if (pd.aba === "inspetores") corpo = tabelaInspetores(mes);
  else if (pd.aba === "semanal") {
    const livro = livroMes(data, mes);
    corpo = `<div class="tabela-wrap"><table class="lanc pad-sem"><thead><tr><th>GM</th><th>Posto</th><th>Dias</th><th>Horário fixo</th><th>Padrão par</th><th>HE fixa no mês</th></tr></thead><tbody>
      ${sem.sort((a, b) => a.g.nome.localeCompare(b.g.nome)).map(({ g, v }) => `<tr><td><button class="link" data-act="pad-gm" data-gm="${g.id}">${esc(g.nome)}</button></td><td>${esc(postoPorId(v.lotacao?.posto)?.nome || "—")}</td>
        <td class="num">${(v.dias || [1, 2, 3, 4, 5]).map((n) => DIAS_SEM[n]).join(" ")}</td><td class="num">${textoHorario(v.lotacao?.segmentos)}</td>
        <td class="num">${v.lotacao?.alternativa ? textoHorario(v.lotacao.alternativa.segmentos) : "—"}</td><td class="num">${fmtHoras(livro.get(g.id)?.heFixa || 0)}</td></tr>`).join("")}
      </tbody></table></div>`;
  } else {
    const eqs = pd.aba === "impar" ? eqImp : eqPar, outros = pd.aba === "impar" ? eqPar : eqImp;
    const pessoa = ({ g, v }, extra = "") => `<button class="pgm ${extra}" data-act="pad-gm" data-gm="${g.id}" title="Clique ou botão direito para editar">${v.lotacao?.funcao && (emVtr(v.lotacao.posto) || !ICO_FUNCAO[v.lotacao.funcao]) ? `<small title="${esc(v.lotacao.funcao)}">${icoFuncao(v.lotacao.funcao) || esc(v.lotacao.funcao)}</small> ` : ""}${esc(g.nome)}${extra === "sem" ? ` <span class="tag rem">seg–sex</span>` : ""}<span class="num">${horaCel(textoHorario(v.lotacao?.segmentos))}</span></button>`;
    const periodoDe = (segs) => { const [a] = segs?.length ? intervalo(segs[0].ini, segs[0].fim) : [420]; return a >= 900 || a < 300 ? "noite" : "dia"; };
    corpo = data.secoes.filter((s) => !s.operacao).map((s) => {
      const abre = ui.padVazios?.has(s.id); let escondidos = 0;
      const linhas = data.postos.filter((p) => p.secao === s.id && p.ativo !== false && !p.so && !p.de && !s.operacao && (!p.equipes?.length || p.equipes.some((e) => eqs.includes(e)))).map((p) => {
        let tem = 0;
        const cel = (per) => {
          const aqui = ativos.filter(({ v }) => eqs.includes(v.equipe) && equipe(v.equipe).periodo === per && v.lotacao?.posto === p.id);
          const semanais = sem.filter(({ v }) => v.lotacao?.posto === p.id && periodoDe(v.lotacao.segmentos) === per);
          const rec = ativos.filter(({ g }) => (g.heRecorrente || []).some((r) => r.posto === p.id && periodoDe(r.segmentos) === per));
          const no = ativos.filter(({ v }) => outros.includes(v.equipe) && equipe(v.equipe).periodo === per && v.lotacao?.posto === p.id).length;
          const dif = aqui.length !== no && !(p.secao && data.secoes.find((x) => x.id === p.secao)?.grupamento);
          const [ra, rb] = p.reforco ? intervalo(p.reforco.ini, p.reforco.fim) : [];
          const reforco = p.reforco && periodoDe([p.reforco]) === per;
          tem += aqui.length + semanais.length + rec.length;
          const vazio = !aqui.length && !semanais.length && !rec.length && !reforco;
          const ts = per === "dia" ? ["t2", "t3"] : ["t4", "t1"], cad = p.rondas ? 0 : Math.max(0, ...ts.map((t) => p.vagas?.[t] || 0)), tem1 = aqui.length + semanais.length;
          const vagas = p.tipo === "vtr" && !podeUmGm(p) && (cad || tem1) ? Math.max(cad, viaturaDoInspetor(p) ? 1 : 2) : p.tipo === "vtr" && podeUmGm(p) ? Math.min(cad, 1) : cad, faltam = Math.max(0, vagas - tem1), soUm = p.tipo === "vtr" && faltam && tem1 === 1;
          return `<td class="${per} ${dif ? "dif" : ""}" data-pposto="${p.id}" data-pper="${per}">${aqui.map((x) => pessoa(x)).join("")}${semanais.map((x) => pessoa(x, "sem")).join("")}
            ${rec.map(({ g }) => `<button class="pgm he" data-act="pad-gm" data-gm="${g.id}">${esc(g.nome)} <b class="he-num">HE+</b><span class="num">${g.heRecorrente.filter((r) => r.posto === p.id).flatMap((r) => r.segmentos).map((x) => x.ini + "–" + x.fim).join(" + ")} · dias úteis</span></button>`).join("")}
            ${reforco ? `<span class="vaga-ref">Vaga de reforço ${fmtHm(ra)}–${fmtHm(rb)} · HE${p.dias ? " · dias úteis" : ""}</span>` : ""}
            ${vazio && p.rondas ? `<span class="rondas">VTR/RONDAS FREQUENTES</span>` : ""}
            ${faltam ? `<span class="furo-pad" title="O posto tem ${vagas} vaga${vagas === 1 ? "" : "s"} neste período">${soUm ? "⚠ Só 1 GM na viatura" : "Vaga sem GM"} · falta ${faltam}${soUm ? `<button class="link" data-act="pad-umgm" data-posto="${p.id}">pode andar com 1</button>` : ""}<button class="link" data-act="pad-semvaga" data-posto="${p.id}" data-per="${per}">não usar ${per === "dia" ? "de dia" : "à noite"}</button></span>` : ""}
            ${dif ? `<span class="dif-txt" title="No outro padrão há ${no}">nos dias ${pd.aba === "impar" ? "pares" : "ímpares"}: ${no || "ninguém"}</span>` : ""}
            <button class="add" data-act="pad-add" data-posto="${p.id}" data-per="${per}">+ pôr GM</button></td>`;
        };
        const soUm = p.equipes?.length ? `<span class="selo-so-pad" title="Este posto só existe no padrão ${pd.aba === "impar" ? "ímpar" : "par"}">só ${pd.aba === "impar" ? "ímpar" : "par"}</span>` : "";
        const html = `<tr class="${s.grupamento ? "em-grupo" : ""} ${s.grupamento && !tem ? "grupo-vazio" : ""}"><th scope="row" class="posto"><button class="posto-btn" data-act="pad-posto" data-posto="${p.id}" title="Clique para editar · botão direito: mais opções"><span class="pn">${iconePosto(p)}${nomeCel(esc(p.nome))}</span>${soUm}${p.sub ? `<span class="ps">${esc(p.sub)}</span>` : ""}${p.obs ? `<span class="po">(${esc(p.obs)})</span>` : ""}${habsDoPosto(data, p.id).map((h) => `<span class="po" title="${h.so ? "O app só sugere quem tem" : "Quem tem aparece primeiro nas sugestões"}">${h.so ? "só com" : "prefere"}: ${esc(h.nome)}</span>`).join("")}${s.grupamento && !tem ? `<span class="po">sem GM neste padrão: não aparece no quadro</span>` : ""}<span class="lapis" aria-hidden="true">✎</span></button></th>${cel("dia")}${cel("noite")}</tr>`;
        if (s.grupamento && !tem && !abre) { escondidos++; return ""; } // grupamento sem ninguém neste padrão fica recolhido
        return html;
      }).join("");
      const botaoVazios = s.grupamento && (escondidos || abre) && data.postos.some((p) => p.secao === s.id && p.ativo !== false)
        ? `<button class="link add-sec" data-act="pad-vazios" data-secao="${s.id}">${abre ? "esconder os sem GM" : `mostrar ${escondidos} sem GM neste padrão`}</button>` : "";
      return `<tr class="secao ${s.grupamento ? "grupo" : ""}"><th colspan="3"><button class="secao-btn" data-act="secao-nome" data-secao="${s.id}" title="Clique para renomear · botão direito: mais opções">${s.grupamento ? ICONES.grupo : ""}${esc(s.nome)} <span class="lapis" aria-hidden="true">✎</span></button>${s.grupamento ? `<span class="selo-grupo">GRUPAMENTO</span>` : ""}<button class="link add-sec" data-act="pad-novo" data-secao="${s.id}">+ posto/viatura</button>${botaoVazios}</th></tr>${linhas}`;
    }).join("");
    corpo = `<div class="tabela-wrap"><table class="quadro padrao"><colgroup><col class="c-posto"><col><col></colgroup>
      <thead><tr><th>POSTO</th><th class="dia">DIA (2º e 3º turno)</th><th class="noite">NOITE (4º e 1º turno)</th></tr></thead><tbody>${corpo}</tbody></table></div>`;
  }
  return `<div class="pad-fixo"><div class="faixa-modelo"><b title="O que você mudar aqui vale para todos os dias. Para mudar um dia só, use o Quadro.">Modelo</b>
    <div class="abas-pad" role="tablist">${abas.map(([k, t, n]) => `<button role="tab" aria-selected="${pd.aba === k}" data-act="pad-aba" data-aba="${k}" title="${n}${k === "semanal" ? "" : `. Depois de um mês de 31 dias, quem era dos ímpares passa para os pares, e vice-versa.`}">${t}${k === "semanal" ? "" : `<small>${mesesDoPadrao(k, mesDe(ref))}</small>`}</button>`).join("")}<button role="tab" aria-selected="${!!outra}" aria-haspopup="menu" data-act="pad-mais">${outra || "Mais"} ▾</button></div>
    ${pd.aba === "inspetores" ? `<div class="datas"><button class="ic" data-act="pad-mes" data-n="-1" aria-label="Mês anterior">‹</button><h2 class="titulo-mes">${nomeMes(mes)}</h2><button class="ic" data-act="pad-mes" data-n="1" aria-label="Próximo mês">›</button></div>`
      : pd.aba === "habs" ? "" : `<label class="desde"><span class="so-largo">Vale para todos os dias a partir de</span><span class="so-cel">A partir de</span> <input type="date" id="pad-desde" value="${pd.desde}"></label><button class="btn" aria-haspopup="menu" data-act="pad-mais-novo">+ Adicionar ▾</button>`}</div></div>
  ${["impar", "par"].includes(pd.aba) ? `<button class="pad-cab" data-act="cab-abrir" title="Editar o cabeçalho da folha"><span class="pc-t">${linhasCabecalho().map((l) => `<span>${esc(l)}</span>`).join("")}</span><span class="pc-c">${esc(rotulosCab().chefe)}: <b>${esc(data.config.inspetorChefe || "—")}</b></span><span class="pc-e">✎ Editar cabeçalho</span></button>` : ""}
  ${["impar", "par", "semanal"].includes(pd.aba) && semPadrao(ref).length ? `<p class="aviso-falta">${semPadrao(ref).length} GM${semPadrao(ref).length === 1 ? "" : "s"} sem posto no padrão (fora da escala): ${semPadrao(ref).slice(0, 8).map((g) => `<b>${esc(g.nome)}</b>`).join(", ")}${semPadrao(ref).length > 8 ? "…" : ""} <button class="link" data-act="pad-aba" data-aba="efetivo">ver no Efetivo</button></p>` : ""}
  <p class="dica pad-dica">${pd.aba === "efetivo" ? "Cadastro de todos os GMs. Mude direto na linha: escala, posto, função, habilitações e CNH." : pd.aba === "habs" ? "O que cada GM pode fazer (arma longa, sala, moto…) e onde isso importa. Muda as sugestões de quem chamar." : pd.aba === "inspetores" ? "Escala mensal dos inspetores de serviço. Clique no nome para trocar (vale só para aquele dia e período). Para férias ou curso, use o quadro “Férias, curso, afastamento” ao lado." : pd.aba === "semanal" ? "Quem trabalha de segunda a sexta, com o horário fixo e a HE fixa de cada um. Clique no nome para editar." : ""}</p>
  ${corpo}
`;
}
// ---------- EFETIVO (cadastro de todos os GMs) ----------
// "Sem posto no padrão": ativo, mas sem lotação, com posto excluído ou sem escala — ficaria fora da escala sem ninguém perceber
function semPadrao(dia) {
  return data.gms.filter((g) => { if (g.ativo === false) return false; const v = vigente(g, dia), p = v.lotacao?.posto && postoPorId(v.lotacao.posto); return !p || p.ativo === false || !equipe(v.equipe); });
}
const nomesGrupos = () => [...new Set([...listaHabs(data).map((h) => h.nome), ...data.secoes.filter((s) => !s.operacao).map((s) => s.nome), ...data.gms.flatMap((g) => g.grupos || [])])].sort();
function tabelaEfetivo(ref) {
  const f = (ui.efetivo ||= { busca: "", so: "" }), limbo = new Set(semPadrao(ref).map((g) => g.id));
  const lista = data.gms.filter((g) => (f.so === "sem" ? limbo.has(g.id) : f.so === "inativos" ? g.ativo === false : g.ativo !== false))
    .filter((g) => !f.busca || norm(`${g.nome} ${(g.grupos || []).join(" ")} ${postoPorId(vigente(g, ref).lotacao?.posto)?.nome || ""}`).includes(norm(f.busca)))
    .sort((a, b) => limbo.has(b.id) - limbo.has(a.id) || a.nome.localeCompare(b.nome));
  const sel = (g, campo, ops, val) => `<select class="ef-in" data-ef="${g.id}" data-campo="${campo}">${ops.map(([v, t]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  return `<div class="ef-barra"><input type="search" id="ef-busca" value="${esc(f.busca)}" placeholder="Buscar nome, posto ou grupamento" aria-label="Buscar GM">
      ${[["", "Ativos"], ["sem", `Sem posto (${limbo.size})`], ["inativos", "Desativados"]].map(([k, t]) => `<button class="btn ${f.so === k ? "pri" : ""}" data-act="ef-filtro" data-so="${k}">${t}</button>`).join("")}
      <button class="btn" data-act="hab-ir">Habilitações</button><button class="btn" data-act="pad-novo-gm">+ Adicionar GM</button></div>
    <div class="tabela-wrap"><table class="lanc efetivo"><thead><tr><th>GM</th><th>Escala</th><th>Posto</th><th>Função</th><th>Grupamentos e habilitações</th><th>CNH</th><th>Observação</th><th></th></tr></thead><tbody>
    ${lista.map((g) => { const v = vigente(g, ref);
      return `<tr class="${limbo.has(g.id) ? "limbo" : ""} ${g.ativo === false ? "inativo" : ""}"><td><button class="link" data-act="abrir-ficha" data-gm="${g.id}">${esc(g.nome)}</button>${limbo.has(g.id) ? ` <span class="tag furo">sem posto</span>` : ""}</td>
        <td>${sel(g, "equipe", [["", "—"], ...data.equipes.map((e) => [e.id, rotuloEquipe(e, ref, true)])], v.equipe || "")}</td>
        <td><select class="ef-in" data-ef="${g.id}" data-campo="posto"><option value="">— sem posto —</option>${opcoesPosto(v.lotacao?.posto || "")}</select></td>
        <td>${sel(g, "funcao", [["", "—"], ["Motorista", "Motorista"], ["Patrulheiro", "Patrulheiro"]], v.lotacao?.funcao || "")}</td>
        <td><button class="ef-hab" data-act="hab-gm" data-gm="${g.id}" title="Marcar as habilitações de ${esc(g.nome)}">${(g.grupos || []).map((t) => `<span class="hb-tag">${esc(t)}</span>`).join("") || "+ marcar"}</button></td>
        <td>${sel(g, "cnh", [["", "—"], ["A", "A (moto)"], ["B", "B"], ["AB", "AB"], ["D", "D"], ["AD", "AD"]], g.cnh || "")}</td>
        <td><input class="ef-in" data-ef="${g.id}" data-campo="obs" value="${esc(g.obs || "")}" placeholder="opcional"></td>
        <td>${g.ativo === false ? `<button class="link" data-act="ef-reativar" data-gm="${g.id}">reativar</button>` : `<button class="link" data-act="pad-gm" data-gm="${g.id}">mais…</button>`}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}
// ---------- HABILITAÇÕES: quem tem, onde vale e se é preferência ou exigência ----------
const habsQuem = (nome) => data.gms.filter((g) => g.ativo !== false && temHab(g, nome)).sort((a, b) => a.nome.localeCompare(b.nome));
const habSecoes = (h) => data.secoes.filter((s) => !s.operacao && gmDoGrupo({ grupos: [h.nome] }, s.grupo || s.nome)); // tem o nome de um grupamento: já é preferência nele
const txtExige = (posto) => ((l) => (l.length ? ` com ${esc(l.join(" e "))}` : ""))(habsDoPosto(data, posto).filter((h) => h.so).map((h) => h.nome));
const semHabNoDia = (cd) => cd.designacoes.filter((d) => d.posto && habsDoPosto(data, d.posto).some((h) => h.so) && habExigida(data, gmPorId(d.gm), d.posto).length);
const selosOp = (s, dia, cd) => { const c = contaOp(s, cd || calcularDia(data, dia));
  return `${c.total ? `<span class="op-tem ${c.falta ? "falta" : ""}">${c.falta ? "" : "✓ "}${c.n} de ${c.total} GMs</span>` : ""}${habsDaOperacao(data, s.id, dia).map((x) => `<span class="op-tem ${x.tem < x.n ? "falta" : ""}">${x.tem < x.n ? "" : "✓ "}${x.tem} de ${x.n} com ${esc(x.hab)}</span>`).join("")}`; };
// Quem esta mudança está pondo num posto sem ter a habilitação exigida (o que já era assim não pergunta de novo)
function semHabNovos(antes) {
  if (!listaHabs(data).some((h) => h.so)) return [];
  const r = new Map(), poe = (gm, posto) => { const g = gmPorId(gm), l = g && posto ? habExigida(data, g, posto) : []; if (l.length) r.set(gm + posto, { gm, posto, l }); };
  const era = new Map(antes.o.map((o) => [o.id, o])), chamado = (o) => antes.o.some((x) => x.tipo === "OFERTA" && x.de === o.de && x.posto === o.posto && x.gms.some((g) => g.gm === o.gm));
  for (const o of data.ocorrencias) { const a = era.get(o.id);
    if (["HE", "BH_MAIS", "REMANEJ"].includes(o.tipo)) { if ((a?.gm !== o.gm || a.posto !== o.posto) && !chamado(o)) poe(o.gm, o.posto); }
    else if (o.tipo === "OFERTA") { for (const g of o.gms) if (!a?.gms.some((x) => x.gm === g.gm)) poe(g.gm, o.posto); }
    else if (o.tipo === "TROCA" && a?.substituto !== o.substituto) for (const d of calcularDia(data, o.de).designacoes) if (d.gm === o.substituto && d.titular === o.gm) poe(d.gm, d.posto); }
  const gAntes = new Map(antes.g.map((g) => [g.id, g]));
  for (const g of data.gms) if (g.ativo !== false && g.lotacao?.posto && gAntes.get(g.id)?.lotacao?.posto !== g.lotacao.posto) poe(g.id, g.lotacao.posto);
  return [...r.values()];
}
function perguntarHab(l, sim) {
  perguntar({ tit: "⚠ Falta a habilitação", nao: "Escolher outra pessoa", sim: "Pôr mesmo assim",
    corpo: `<p id="tr-d">${l.slice(0, 5).map((x) => `<b>${esc(nomeGm(x.gm))}</b> não tem <b>${esc(x.l.join(" e "))}</b>, que ${esc(postoPorId(x.posto)?.nome || "este posto")} exige.`).join("<br>")}${l.length > 5 ? `<br>E mais ${l.length - 5}.` : ""}</p>` }, sim);
}
// Antes de mudar uma regra, junta num lugar só o que estava solto nos postos
function comHabs(fn) { const l = listaHabs(data); for (const p of data.postos) delete p.habilitacao; fn(l); data.config.habs = l; }
const habDe = (l, nome) => l.find((h) => mesmaHab(h.nome, nome));
const habMarcar = (g, nome, sim) => { const l = (g.grupos || []).filter((t) => !mesmaHab(t, nome)); if (sim) l.push(nome); if (l.length) g.grupos = l; else delete g.grupos; };
function telaHabs(ref) {
  const l = listaHabs(data);
  return `<div class="hb-nova"><input id="hb-nome" maxlength="40" placeholder="Nova habilitação (ex.: ARMA LONGA)" autocomplete="off" aria-label="Nome da nova habilitação"><button class="btn pri" data-act="hab-criar">Criar</button></div>
  ${l.length ? `<div class="hb-g">${l.map((h) => { const n = esc(h.nome), quem = habsQuem(h.nome), sec = habSecoes(h), vale = h.postos.length + h.secoes.length;
    const locais = [...h.secoes.map((id) => data.secoes.find((s) => s.id === id)?.nome).filter(Boolean).map((x) => `${x} (todos)`), ...h.postos.map((id) => postoPorId(id)).filter((p) => p && p.ativo !== false).map((p) => p.nome)];
    const sem = h.so ? data.gms.filter((g) => { const p = g.ativo !== false && postoPorId(vigente(g, ref).lotacao?.posto); return p && !temHab(g, h.nome) && (h.postos.includes(p.id) || h.secoes.includes(p.secao)); }) : [];
    return `<section class="painel hb"><header>${sec.length ? `<h2>${n}</h2>` : `<input class="hb-nm" data-hab-nome="${n}" value="${n}" maxlength="40" aria-label="Nome da habilitação" title="Clique para mudar o nome">`}<button class="link perigo-txt" data-act="hab-tirar" data-n="${n}">excluir</button></header>
      <div class="hb-b"><b>Quem tem <span class="n">${quem.length}</span></b><p>${quem.slice(0, 12).map((g) => `<span class="hb-tag">${esc(g.nome)}</span>`).join("")}${quem.length > 12 ? `<span class="meta">e mais ${quem.length - 12}</span>` : ""}<button class="btn mini" data-act="hab-gms" data-n="${n}">${quem.length ? "Mudar" : "+ Marcar os GMs"}</button></p></div>
      <div class="hb-b"><b>Onde vale</b>${sec.length ? `<p class="meta">Grupamento: quem tem já aparece primeiro em ${esc(sec.map((s) => s.nome).join(", "))}.</p>` : ""}<p>${locais.map((x) => `<span class="hb-tag loc">${esc(x)}</span>`).join("")}<button class="btn mini" data-act="hab-locais" data-n="${n}">${vale ? "Mudar" : "+ Escolher postos"}</button></p></div>
      ${vale ? `<div class="hb-m" role="group" aria-label="Como usar">${[[0, "Dar preferência", "Quem tem aparece primeiro"], [1, "Só quem tem", "O app só sugere quem tem. Se escolher outra pessoa, ele pergunta antes"]].map(([k, t, d]) => `<button data-act="hab-modo" data-n="${n}" data-so="${k || ""}" aria-pressed="${!!k === h.so}" title="${d}">${t}</button>`).join("")}</div><p class="meta">${h.so ? "O app só sugere quem tem. Se você escolher outra pessoa, ele pergunta antes." : "Quem tem aparece primeiro nas sugestões."}</p>` : ""}
      ${sem.length ? `<p class="aviso-mini">Trabalha${sem.length === 1 ? "" : "m"} aí e não ${sem.length === 1 ? "tem" : "têm"}: ${sem.slice(0, 6).map((g) => esc(g.nome)).join(", ")}${sem.length > 6 ? ` e mais ${sem.length - 6}` : ""}. <button class="link" data-act="hab-todos" data-n="${n}" data-gms="${sem.map((g) => g.id).join(",")}">Marcar ${sem.length === 1 ? "" : "todos "}como habilitado${sem.length === 1 ? "" : "s"}</button></p>` : ""}</section>`; }).join("")}</div>` : `<p class="dica">Nenhuma habilitação ainda. Escreva um nome ali em cima e clique em Criar.</p>`}`;
}
const habBotao = (d) => `Salvar (${d.sel.length} ${d.sel.length === 1 ? "marcado" : "marcados"})`;
function drawerHab(d) { // uma lista só, com caixinhas: GMs de uma habilitação, postos de uma habilitação ou habilitações de um GM
  const ref = ui.padrao?.desde || ui.dia, li = (k, nome, det = "") => `<li data-nome="${esc(norm(`${nome} ${det}`))}"><label><input type="checkbox" data-hbk="${esc(k)}" ${d.sel.includes(k) ? "checked" : ""}><b>${esc(nome)}</b>${det ? `<small>${esc(det)}</small>` : ""}</label></li>`;
  const itens = d.de === "gms" ? data.gms.filter((g) => g.ativo !== false).sort((a, b) => d.ini.includes(b.id) - d.ini.includes(a.id) || a.nome.localeCompare(b.nome)).map((g) => li(g.id, g.nome, postoPorId(vigente(g, ref).lotacao?.posto)?.nome || "sem posto"))
    : d.de === "gm" ? listaHabs(data).map((h) => h.nome).map((n) => li(n, n))
    : data.secoes.filter((s) => !s.operacao).flatMap((s) => { const ps = data.postos.filter((p) => p.secao === s.id && p.ativo !== false && !p.so && !p.de); return ps.length ? [li(`s:${s.id}`, s.nome, "todos os postos desta parte").replace("<li ", '<li class="hb-s" '), ...ps.map((p) => li(p.id, p.nome, p.sub || ""))] : []; });
  const tit = d.de === "gms" ? "Quem tem?" : d.de === "gm" ? "O que esta pessoa pode fazer?" : "Em quais postos vale?";
  return `<div class="dw-head"><div><p class="eyebrow">${tit}</p><h2>${esc(d.de === "gm" ? nomeGm(d.gm) : d.nome)}</h2></div><button class="ic" data-act="fechar" aria-label="Fechar">×</button></div>
  <div class="dw-body hb-d">${itens.length > 8 ? `<input id="hb-q" type="search" placeholder="Buscar" aria-label="Buscar" autocomplete="off">` : ""}
    ${itens.length ? `<ul class="hb-l" data-rola="hab">${itens.join("")}</ul>` : `<p class="dica">Nenhuma habilitação criada ainda.</p>`}
    ${d.de === "gm" ? `<label class="hb-out">Outra <input id="hb-outra" maxlength="40" placeholder="escreva para criar uma nova" autocomplete="off"></label>` : ""}
    <button class="btn pri grande" data-act="hab-salvar">${habBotao(d)}</button></div>`;
}
function habRenomear(de, v) {
  const para = v.trim().replace(/\s+/g, " ").toUpperCase(); if (!para || para === de) { render(); return; }
  if (!mesmaHab(para, de) && habDe(listaHabs(data), para)) { render(); toast(`Já existe ${para}.`); return; }
  mudar(`Habilitação ${de} agora se chama ${para}`, () => {
    comHabs((l) => { habDe(l, de).nome = para; });
    for (const g of data.gms) if (temHab(g, de)) habMarcar(g, de, false), habMarcar(g, para, true);
    for (const s of data.secoes) for (const x of s.operacao?.precisa || []) if (mesmaHab(x.hab, de)) x.hab = para;
    for (const p of data.inscricoes || []) if (p.regras?.grupo && mesmaHab(p.regras.grupo, de)) p.regras.grupo = para;
  });
}
function habAcao(a, el) {
  const n = el.dataset.n, d = ui.drawer, h = n && habDe(listaHabs(data), n);
  if (a === "hab-ir") { ui.pop = null; if (typeof fecharPop === "function") fecharPop(); ui.drawer = null; ui.view = "padroes"; (ui.padrao ||= { mes: mesDe(ui.dia), desde: ui.dia }).aba = "habs"; location.hash = "padroes"; render(); }
  else if (a === "hab-criar") { const nome = $("#hb-nome").value.trim().replace(/\s+/g, " ").toUpperCase(); if (!nome) { $("#hb-nome").focus(); return; } if (habDe(listaHabs(data), nome)) { toast(`Já existe ${nome}.`); return; }
    ui.drawer = { tipo: "hab", de: "gms", nome, ini: [], sel: [] }; mudar(`Habilitação ${nome} criada`, () => comHabs((l) => l.push({ nome, so: false, postos: [], secoes: [] }))); }
  else if (a === "hab-tirar") { const p = (data.inscricoes || []).find((x) => x.regras?.grupo && mesmaHab(x.regras.grupo, n)); if (p) { toast(`${n} é usada nas inscrições ${p.nome}. Mude a regra lá primeiro.`); return; }
    mudar(`Habilitação ${n} excluída`, () => { comHabs((l) => l.splice(l.indexOf(habDe(l, n)), 1)); for (const g of data.gms) if (temHab(g, n)) habMarcar(g, n, false);
      for (const s of data.secoes) if (s.operacao?.precisa) { s.operacao.precisa = s.operacao.precisa.filter((x) => !mesmaHab(x.hab, n)); if (!s.operacao.precisa.length) delete s.operacao.precisa; } }); }
  else if (a === "hab-modo") { const so = !!el.dataset.so; if (so !== h.so) mudar(`${n}: ${so ? "só quem tem" : "dar preferência a quem tem"}`, () => comHabs((l) => { habDe(l, n).so = so; })); }
  else if (a === "hab-todos") { const ids = el.dataset.gms.split(","); mudar(`${n}: ${ids.length} ${plural(ids.length, "GM marcado", "GMs marcados")}`, () => ids.forEach((id) => habMarcar(gmPorId(id), h.nome, true))); }
  else if (a === "hab-gms") { const ini = habsQuem(n).map((g) => g.id); ui.drawer = { tipo: "hab", de: "gms", nome: h.nome, ini, sel: [...ini] }; render(); }
  else if (a === "hab-locais") { ui.drawer = { tipo: "hab", de: "locais", nome: h.nome, ini: [], sel: [...h.secoes.map((x) => `s:${x}`), ...h.postos] }; render(); }
  else if (a === "hab-gm") { const g = gmPorId(el.dataset.gm), ini = listaHabs(data).map((x) => x.nome).filter((x) => temHab(g, x)); ui.drawer = { tipo: "hab", de: "gm", gm: g.id, ini, sel: [...ini] }; render(); }
  else if (a === "hab-salvar") {
    const sel = new Set(d.sel), nova = ($("#hb-outra")?.value || "").trim().replace(/\s+/g, " ").toUpperCase(); ui.drawer = null;
    if (d.de === "gms") mudar(`${d.nome}: ${sel.size} ${plural(sel.size, "GM", "GMs")}`, () => { for (const g of data.gms) if (g.ativo !== false && sel.has(g.id) !== temHab(g, d.nome)) habMarcar(g, d.nome, sel.has(g.id)); });
    else if (d.de === "gm") mudar(`${nomeGm(d.gm)}: habilitações atualizadas`, () => { const g = gmPorId(d.gm); for (const x of listaHabs(data).map((y) => y.nome)) if (sel.has(x) !== temHab(g, x)) habMarcar(g, x, sel.has(x)); if (nova) { const ja = habDe(listaHabs(data), nova)?.nome; habMarcar(g, ja || nova, true); if (!ja) comHabs(() => {}); } });
    else mudar(`${d.nome}: vale em ${sel.size} ${plural(sel.size, "lugar", "lugares")}`, () => comHabs((l) => { const x = habDe(l, d.nome); x.secoes = [...sel].filter((k) => k.startsWith("s:")).map((k) => k.slice(2)); x.postos = [...sel].filter((k) => !k.startsWith("s:")); }));
  }
}
// ---------- INSPETORES DE SERVIÇO (escala mensal) ----------
// inspetor de um dia/período: escala mensal; sem ela, o da equipe que trabalha no dia
function inspetorDe(dia, per) {
  const cd = calcularDia(data, dia);
  const x = data.inspetores?.[dia];
  if (x && per in x) return x[per];
  return cd.equipes.map(equipe).filter((e) => e.periodo === per).map((e) => cd.inspetores.get(e.id) || e.inspetor).filter(Boolean)[0] || "";
}
const afastInsp = () => data.inspetores?._afast || [];
const afastDoInspetor = (nome, dia) => afastInsp().find((a) => norm(a.nome) === norm(nome) && a.de <= dia && dia <= a.ate);
const nomesInspetores = () => [...new Set([...Object.entries(data.inspetores || {}).filter(([k]) => /^\d{4}-/.test(k)).flatMap(([, x]) => [x.dia, x.noite]), ...afastInsp().map((a) => a.nome), ...data.equipes.map((e) => e.inspetor), ...(data.config.rodizioInsp?.dia || []), ...(data.config.rodizioInsp?.noite || [])].filter(Boolean))].sort();
function tabelaInspetores(mes) {
  const dias = diasDoMes(mes), rod = data.config.rodizioInsp || {}, nomes = nomesInspetores();
  const afastado = (nome, dia) => { const a = afastDoInspetor(nome, dia); if (a) return { tipo: a.tipo }; const g = data.gms.find((x) => norm(x.nome) === norm(nome)); return g && afastamentoNoDia(data, g.id, dia); };
  const quemFalta = (dia) => afastInsp().filter((a) => a.de <= dia && dia <= a.ate).map((a) => `${a.nome} (${(TIPOS[a.tipo] || a.tipo).toLowerCase()})`).join(", ");
  const conta = {};
  let faltam = 0;
  for (const d of dias) for (const per of ["dia", "noite"]) { const n = inspetorDe(d, per); if (n) conta[n] = (conta[n] || 0) + 1; else if (data.inspetores?.[d] && per in data.inspetores[d]) faltam++; }
  const cel = (d, per) => { const n = inspetorDe(d, per), x = data.inspetores?.[d], proprio = !!(x && per in x), af = n && afastado(n, d), falta = proprio && !n;
    return `<td class="insp-${per} ${af ? "insp-af" : ""} ${falta ? "insp-falta" : ""}"><input class="insp-in ${proprio ? "" : "herdado"}" list="insp-nomes" data-insp-dia="${d}" data-insp-per="${per}" value="${esc(n)}" placeholder="${falta ? `falta inspetor${quemFalta(d) ? ` · ${esc(quemFalta(d))}` : ""}` : ""}" aria-label="Inspetor ${per} ${ddmm(d)}" title="${af ? `${esc(n)} está afastado neste dia (${esc(TIPOS[af.tipo] || af.tipo)})` : falta ? "Sem inspetor: escreva quem cobre" : proprio ? "" : "Sem escala mensal: inspetor da equipe"}"></td>`; };
  return `<div class="insp-wrap"><div class="tabela-wrap"><table class="lanc insp"><thead><tr><th>Dia</th><th class="th-d">DIA</th><th class="th-n">NOITE</th></tr></thead><tbody>
    ${dias.map((d) => `<tr class="${[0, 6].includes(diaSemana(d)) ? "fds" : ""} ${d === ui.dia ? "hoje" : ""}"><td class="num">${Number(d.slice(8))} <small>${SEMANA[diaSemana(d)].slice(0, 3).toLowerCase()}</small></td>${cel(d, "dia")}${cel(d, "noite")}</tr>`).join("")}
    </tbody></table><datalist id="insp-nomes">${nomes.map((n) => `<option value="${esc(n)}">`).join("")}</datalist></div>
  <aside class="insp-lado">
    <section class="painel"><h3>Preencher pelo rodízio</h3>
      <p class="dica">Os nomes na ordem em que se revezam, um por dia. Preenche ${nomeMes(mes).toLowerCase()} inteiro a partir do dia escolhido; depois dá para ajustar cada dia na tabela.</p>
      <label>Dia <input id="rod-dia" value="${esc((rod.dia || []).join(", "))}" placeholder="ex.: DIEGO, ZONATTO, GIAN"></label>
      <label>Noite <input id="rod-noite" value="${esc((rod.noite || []).join(", "))}" placeholder="ex.: RIBEIRO, PEREIRA, DA CRUZ"></label>
      <label>A partir do dia <input type="date" id="rod-de" value="${mes}-01"></label>
      <button class="btn pri" data-act="insp-rodizio">Preencher o mês</button></section>
    ${faltam ? `<p class="aviso-falta"><b>${faltam}</b> serviço${faltam === 1 ? "" : "s"} sem inspetor neste mês (em vermelho na tabela). Escreva quem cobre em cada um.</p>` : ""}
    <section class="painel"><h3>Férias, curso, afastamento</h3>
      <p class="dica">Tira o inspetor da escala nesses dias. Os serviços dele ficam em vermelho para você escolher quem cobre, dia a dia (pode ser um chefe do dia cobrindo a noite).</p>
      <label>Inspetor <input id="af-quem" list="insp-nomes" placeholder="nome"></label>
      <div class="linha"><label>Motivo <select id="af-tipo">${["FERIAS", "CURSO", "LICENCA", "ATESTADO", "FOLGA"].map((t) => `<option value="${t}">${esc(TIPOS[t])}</option>`).join("")}</select></label>
        <label>De <input type="date" id="af-de" value="${ui.dia.startsWith(mes) ? ui.dia : mes + "-01"}"></label><label>Até <input type="date" id="af-ate" value="${dias.at(-1)}"></label></div>
      <button class="btn pri" data-act="insp-afastar">Lançar</button>
      ${afastInsp().filter((a) => a.ate >= mes + "-01" && a.de <= dias.at(-1)).length ? `<ul class="lista-oc">${afastInsp().filter((a) => a.ate >= mes + "-01" && a.de <= dias.at(-1)).map((a) => `<li><span><b>${esc(a.nome)}</b> · ${esc(TIPOS[a.tipo] || a.tipo)} · ${ddmm(a.de)} a ${ddmm(a.ate)}</span><button class="link" data-act="insp-afast-del" data-id="${a.id}" title="Tira o registro; os nomes já colocados na tabela continuam">remover</button></li>`).join("")}</ul>` : ""}</section>
    <section class="painel"><h3>Serviços no mês</h3><ul class="insp-conta">${Object.entries(conta).sort((a, b) => b[1] - a[1]).map(([n, c]) => `<li><b>${esc(n)}</b> <span class="num">${c}</span></li>`).join("") || "<li class='meta'>—</li>"}</ul></section>
  </aside></div>`;
}
// tira o que estava lançado para o GM do dia `de` em diante ("" = tudo); o que começou antes termina na véspera
function tirarLancamentos(gm, de) {
  data.ocorrencias = data.ocorrencias.filter((o) => {
    if (o.gms) { if (o.de >= de) o.gms = o.gms.filter((x) => x.gm !== gm); return o.gms.length > 0; }
    if (o.gm !== gm && o.substituto !== gm) return true;
    if (o.de >= de) return false;
    if ((o.ate || o.de) >= de) o.ate = somaDias(de, -1);
    return true;
  });
}
function itensPadraoGm(g) {
  const v = vigente(g, ui.padrao.desde), eq = equipe(v.equipe);
  const outro = eq?.tipo === "alternado" ? data.equipes.find((e) => e.tipo === "alternado" && e.periodo === eq.periodo && e.id !== eq.id) : null;
  return [
    { t: "Lotação e horário fixo…", act: "pad-editar", d: { gm: g.id }, padrao: true },
    ...(!emVtr(v.lotacao?.posto) ? [] : [{ t: `Função${v.lotacao?.funcao ? ` (${v.lotacao.funcao.toLowerCase()})` : ""}`, sub: [["Motorista", "Motorista"], ["Patrulheiro", "Patrulheiro"], ["", "Sem função"]].map(([f, t]) => ({ t: `${(v.lotacao?.funcao || "") === f ? "✓ " : ""}${t}`, act: "pad-funcao", d: { gm: g.id, f } })) }]),
    ...(outro ? [{ t: `Passar para o padrão ${padraoNoMes(outro.id, ui.padrao.mes + "-01")} (${eq.periodo})`, act: "pad-trocar", d: { gm: g.id, eq: outro.id } }] : []),
    ...(eq?.tipo === "alternado" ? [{ t: `Passar para a ${eq.periodo === "dia" ? "noite" : "dia"} (mesmo padrão)`, act: "pad-trocar", d: { gm: g.id, eq: data.equipes.find((e) => e.tipo === "alternado" && e.periodo !== eq.periodo && padraoNoMes(e.id, ui.padrao.mes + "-01") === padraoNoMes(eq.id, ui.padrao.mes + "-01"))?.id } }] : []),
    { sep: true },
    { t: "Ver ficha do GM", act: "pad-ficha", d: { gm: g.id } },
    { t: "Tirar da escala", cls: "perigo", sub: [{ t: `Saiu da guarda ou da escala: tirar a partir de hoje (${ddmm(hojeBase())})`, act: "pad-saiu", d: { gm: g.id } }, { t: "Cadastro errado ou de teste: apagar tudo dele", act: "pad-apagar", d: { gm: g.id } }] },
  ];
}

function colocarNoPadrao(g, postoId, per) {
  const pd = ui.padrao, v = vigente(g, pd.desde), eqAtual = equipe(v.equipe);
  const eqs = equipesDoPadrao(pd.aba, pd.mes), eqNovo = eqAtual?.tipo === "semanal" ? eqAtual.id : data.equipes.find((e) => eqs.includes(e.id) && e.periodo === per).id;
  const mudouPeriodo = equipe(eqNovo).periodo !== eqAtual?.periodo || eqAtual?.tipo === "semanal" && eqNovo !== eqAtual.id;
  const segs = mudouPeriodo || !v.lotacao ? [{ ini: per === "dia" ? "07:00" : "19:00", fim: per === "dia" ? "19:00" : "07:00", tipo: "normal" }] : v.lotacao.segmentos;
  const lot = { ...(v.lotacao || {}), posto: postoId, funcao: v.lotacao?.posto === postoId ? v.lotacao.funcao : "", segmentos: segs };
  mudarLotacao(g, { equipe: eqNovo, lotacao: lot }, pd.desde, `${g.nome} no ${postoPorId(postoId).nome} (${rotuloEquipe(equipe(eqNovo), pd.desde)}) a partir de ${ddmm(pd.desde)}`);
}
document.addEventListener("contextmenu", (e) => {
  const b = e.target.closest(".pgm[data-gm]");
  if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const add = b.closest("td[data-pposto]")?.querySelector("[data-act=pad-add]");
  abrirMenu([...itensPadraoGm(gmPorId(b.dataset.gm)), ...(add ? [{ sep: true }, { t: "Pôr GM aqui também…", act: "mn-proxy", d: { i: String((ui.proxies ||= []).push(add) - 1) } }] : [])], e.clientX || b.getBoundingClientRect().left, e.clientY || b.getBoundingClientRect().bottom, b, { gm: b.dataset.gm });
}, true);

// ---------- eventos ----------
function abrirFuro(posto, turno) { // vai ao quadro e abre a escolha na própria célula
  mostrarPeriodo(turno);
  render();
  const td = document.querySelector(`table.quadro td[data-posto="${CSS.escape(posto)}"][data-turno="${turno}"]`) || [...document.querySelectorAll(`.int-cel[data-posto="${CSS.escape(posto)}"]`)].find((x) => x.dataset.turnos?.includes(turno)); if (!td) return;
  td.scrollIntoView({ block: "center" }); abrirEditor("add", td, { posto, turno });
}
document.addEventListener("click", (e) => {
  if (ui.colando && e.target.closest("table.quadro td[data-posto]") && !e.target.closest("#menu, #pop, #inline")) { e.preventDefault(); colar(e.target.closest("td[data-posto]")); return; }
  if (ui.ignorarClique) { const toq = ui.ignorarToque, recente = Date.now() - ui.ignorarClique < (toq ? 6000 : 400); ui.ignorarClique = 0; ui.ignorarToque = false; if (recente && (toq || !e.target.closest("#menu"))) { e.preventDefault(); return; } } // o clique que encerra um arrasto não abre o cartão
  const noMenu = e.target.closest("#menu");
  if (!noMenu) fecharMenu();
  else {
    const sub = e.target.closest(".mn-sub > .mn-item");
    if (sub) { const aberto = sub.parentElement.classList.toggle("aberto"); sub.setAttribute("aria-expanded", String(aberto)); if (aberto) sub.nextElementSibling.querySelector(".mn-item")?.focus(); return; }
    const it = e.target.closest(".mn-item[data-act]");
    if (it && !it.dataset.act.startsWith("mn-")) { const m0 = ui.menu; setTimeout(() => { if (ui.menu === m0) fecharMenu(); }); } // se a ação abriu outro menu, ele fica
  }
  if (ui.pop && !e.target.closest("#pop")) fecharPop();
  const cm = !noMenu && e.target.closest("td[data-hc]");
  if (cm) { if (!e.target.closest("input")) editarHora(cm); return; }
  const foraGm = !noMenu && ui.view === "quadro" && !soVer() && e.target.closest(".papel-ed .fg[data-gm]");
  if (foraGm) { if (trancado()) pedirEdicao(); else abrirMenu(itensFora(foraGm.dataset.gm), e.clientX, e.clientY, foraGm, {}); return; }
  let el = e.target.closest("[data-act],[data-nav]");
  if (!el && !soVer() && !noMenu) el = e.target.closest("table.quadro td[data-posto], table.quadro td[data-pposto]")?.querySelector(":scope > .add, [data-act=pad-add]"); // célula de rondas ou sem ninguém
  if (!el) return;
  if (el.dataset.nav && !podeView(el.dataset.nav)) { e.preventDefault(); return; }
  if (!el.dataset.nav && !somenteLeitura() && trancado()) { // escala finalizada: clicar para mudar algo pergunta antes
    if (!e.target.closest("#drawer, #toast, #cmd-prev, .ch-bloco") && !LIVRES.has(el.dataset.act) && !LIVRES_TRANCADA.test(el.dataset.act)) { e.preventDefault(); fecharMenu(); pedirEdicao(); return; }
  } else if (!el.dataset.nav && soVer()) { // quem só visualiza: clicar num GM mostra onde ele está; o resto fica travado
    const chip = e.target.closest("button.chip[data-des]");
    if (chip && bloqueadoParaPerfil(el.dataset.act)) { e.preventDefault(); const d = ui.desMap.get(chip.dataset.des); if (d) abrirPop("buscagm", chip, { q: "", gm: d.gm }); return; }
    if (bloqueadoParaPerfil(el.dataset.act)) { e.preventDefault(); return; }
  }
  if (el.dataset.nav) { ui.view = el.dataset.nav; ui.drawer = null; ui.plano = null; location.hash = ui.view; render(); return; }
  const a = el.dataset.act;
  const d = ui.drawer;
  if (a !== "apagar" && a !== "pre-apagar") ui.confirmar = null;
  if (a.startsWith("sn-")) { senhaAcao(a, el); return; }
  if (a.startsWith("in-")) { inscAcao(a, el); return; }
  switch (a) {
    case "dia": ui.dia = diaVizinho(Number(el.dataset.n)); ui.mes = mesDe(ui.dia); ui.drawer = null; ui.plano = null; render(); break;
    case "mes": ui.mes = Number(el.dataset.n) > 0 ? mesSeguinte(ui.mes) : mesAnterior(ui.mes); render(); break;
    case "lmes": ui.filtroLanc.mes = Number(el.dataset.n) > 0 ? mesSeguinte(ui.filtroLanc.mes) : mesAnterior(ui.filtroLanc.mes); render(); break;
    case "furo": abrirFuro(el.dataset.posto, el.dataset.turno); break;
    case "pop-hora": abrirPop("hora", el, { des: ui.desMap.get(el.dataset.des) }); return;
    case "pop-gm": abrirEditor("nome", el, { des: ui.desMap.get(el.dataset.des) }); return;
    case "pop-add": abrirEditor("add", el, { posto: el.dataset.posto, turno: el.dataset.turno }); return;
    case "pop-fechar": fecharPop(); return;
    case "pad-aba": ui.padrao.aba = el.dataset.aba; render(); return;
    case "pad-mais": { const r = el.getBoundingClientRect(), n = semPadrao(ui.padrao.desde).length, x = postosExcluidos().length, v = (k) => (ui.padrao.aba === k ? "✓ " : "");
      abrirMenu([mb(`${v("efetivo")}Todos os GMs${n ? ` (${n} sem posto)` : ""}`, "pad-aba", { aba: "efetivo" }), mb(`${v("habs")}Habilitações`, "pad-aba", { aba: "habs" }), mb(`${v("inspetores")}Inspetores do mês`, "pad-aba", { aba: "inspetores" }), { sep: true }, mb("Buscar GM…", "busca-gm", {}, { atalho: "Ctrl+F" }), ...(x ? [mb(`Postos excluídos (${x})…`, "ex-abrir")] : [])], r.left, r.bottom + 2, el, {}); return; }
    case "pad-mais-novo": { const r = el.getBoundingClientRect(); abrirMenu([mb("GM…", "pad-novo-gm"), mb("Posto, viatura ou seção…", "pad-novo")], r.left, r.bottom + 2, el, {}); return; }
    case "pad-mes": { const pd = ui.padrao; pd.mes = Number(el.dataset.n) > 0 ? mesSeguinte(pd.mes) : mesAnterior(pd.mes); if (pd.desde.slice(0, 7) < pd.mes) pd.desde = `${pd.mes}-01`; render(); return; }
    case "pad-gm": { const r = el.getBoundingClientRect(); abrirMenu(itensPadraoGm(gmPorId(el.dataset.gm)), r.left, r.bottom + 2, el, { gm: el.dataset.gm }); return; }
    case "pad-editar": { const g = el.dataset.gm; fecharMenu(); ui.drawer = { tipo: "gm", gm: g, acao: "lotacao", desde: ui.padrao?.desde || ui.dia }; render(); setTimeout(previaHorarioFixo); return; }
    case "pad-ficha": { const g = el.dataset.gm; fecharMenu(); ui.gm = g; ui.view = "ficha"; location.hash = "ficha"; render(); return; }
    case "pad-trocar": {
      const g = gmPorId(el.dataset.gm), eqNovo = el.dataset.eq, v = vigente(g, ui.padrao.desde);
      fecharMenu();
      if (!eqNovo) return;
      const per = equipe(eqNovo).periodo, mudouPer = per !== equipe(v.equipe).periodo;
      const lot = mudouPer ? { ...v.lotacao, segmentos: [{ ini: per === "dia" ? "07:00" : "19:00", fim: per === "dia" ? "19:00" : "07:00", tipo: "normal" }] } : v.lotacao;
      mudarLotacao(g, { equipe: eqNovo, lotacao: lot }, ui.padrao.desde, `${g.nome} passa para ${rotuloEquipe(equipe(eqNovo), ui.padrao.desde)} a partir de ${ddmm(ui.padrao.desde)}`);
      return;
    }
    case "pad-saiu": {
      const g = gmPorId(el.dataset.gm), hj = hojeBase(); fecharMenu();
      mudar(`${g.nome} saiu da escala a partir de ${ddmm(hj)}. Os dias que passaram ficam como estavam`, () => { g.ativo = false; g.saida = hj; tirarLancamentos(g.id, hj); }); return;
    }
    case "pad-apagar": {
      const g = gmPorId(el.dataset.gm); fecharMenu();
      mudar(`${g.nome} apagado do sistema`, () => { tirarLancamentos(g.id, ""); data.gms = data.gms.filter((x) => x !== g); data.controle = (data.controle || []).filter((c) => c.gm !== g.id); if (ui.gm === g.id) ui.gm = null; }); return;
    }
    case "pad-add": abrirEditor("padrao", el, { posto: el.dataset.posto, per: el.dataset.per }); return;
    case "hf-modelo": { const m = modelosHorario()[Number(el.dataset.i)]; $("#hf-hor").value = m.hor; $("#hf-he").value = m.he; previaHorarioFixo(); return; }
    case "hf-salvar-modelo": {
      const hor = $("#hf-hor").value.trim(), he = Number($("#hf-he").value || 0);
      if (!lerFaixas(hor)) { toast("Escreva um horário válido antes (ex.: 18-07)."); return; }
      const nome = prompt("Nome do modelo", `${hor.replace(/ /g, " · ")}${he ? ` + ${he}HE` : ""}`)?.trim(); if (!nome) return;
      mudar(`Modelo "${nome}" salvo`, () => { data.config.modelosHorario = [...(data.config.modelosHorario || []), { nome, hor, he }]; });
      previaHorarioFixo(); return;
    }
    case "hf-salvar": {
      const g = gmPorId(ui.drawer.gm), r = previaHorarioFixo(), desde = $("#hf-desde").value;
      if (!r) return;
      if (!desde) { toast("Informe a partir de quando vale."); return; }
      const eqId = $("#hf-eq").value, semanal = equipe(eqId)?.tipo === "semanal";
      const lot = { posto: $("#hf-posto").value, funcao: $("#hf-fn").value.trim(), segmentos: r.segs, ...(r.alt ? { alternativa: r.alt } : {}) };
      const dias = semanal ? [...document.querySelectorAll("#hf-dias input:checked")].map((i) => Number(i.value)) : undefined;
      if (semanal && !dias.length) { toast("Marque pelo menos um dia."); return; }
      ui.drawer = null;
      mudarLotacao(g, { equipe: eqId, lotacao: lot, ...(semanal ? { dias } : {}) }, desde, `${g.nome}: ${textoHorario(lot.segmentos)} em ${postoPorId(lot.posto).nome}, a partir de ${ddmm(desde)}`);
      return;
    }
    case "dr-cancelar": fecharMenu(); return;
    case "dr-rem": case "dr-rem-parcial": {
      const { des: d, drop } = ui.menu, p = postoPorId(drop.posto), t = TURNOS.find((x) => x.id === drop.turno), parcial = el.dataset.act === "dr-rem-parcial";
      fecharMenu();
      const oc = { id: novoId(), tipo: "REMANEJ", gm: d.gm, de: ui.dia, ate: ui.dia, posto: p.id, ...(el.dataset.ini ? { ini: el.dataset.ini, fim: el.dataset.fim } : {}) };
      if (parcial) { oc.ini = fmtHm(Math.max(d.ini, t.ini)); oc.fim = fmtHm(Math.min(d.fim, t.fim)); }
      mudar(`${nomeGm(d.gm)} remanejado para ${p.nome}${oc.ini ? ` (${oc.ini}–${oc.fim})` : ""}`, () => data.ocorrencias.push(oc));
      return;
    }
    case "dr-trocar-lugar": {
      const { des: d, drop } = ui.menu, o = drop.des;
      fecharMenu();
      mudar(`${nomeGm(d.gm)} e ${nomeGm(o.gm)} trocaram de lugar`, () => {
        data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: d.gm, de: ui.dia, ate: ui.dia, posto: o.posto, funcao: o.funcao || "", obs: "Troca de lugar no quadro" });
        data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: o.gm, de: ui.dia, ate: ui.dia, posto: d.posto, funcao: d.funcao || "", obs: "Troca de lugar no quadro" });
      });
      return;
    }
    case "dr-mover-he": {
      const { des: d, drop } = ui.menu, p = postoPorId(drop.posto);
      fecharMenu();
      mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)} em ${p.nome}, ${el.dataset.ini}–${el.dataset.fim}`, () => { const o = data.ocorrencias.find((x) => x.id === d.origem); Object.assign(o, { posto: p.id, ini: el.dataset.ini, fim: el.dataset.fim }); if (!ehViatura(p)) delete o.funcao; });
      return;
    }
    case "dr-he": {
      const { des: d, drop } = ui.menu, p = postoPorId(drop.posto), t = TURNOS.find((x) => x.id === drop.turno);
      fecharMenu();
      mudar(`${nomeGm(d.gm)} com hora extra em ${p.nome} ${fmtHm(t.ini)}–${fmtHm(t.fim)}`, () => data.ocorrencias.push({ id: novoId(), tipo: "HE", gm: d.gm, de: ui.dia, ini: fmtHm(t.ini), fim: fmtHm(t.fim), posto: p.id, req: "" }));
      return;
    }
    case "dr-deslocar": {
      const { des: d, drop } = ui.menu, ini = el.dataset.ini, fim = el.dataset.fim, p = postoPorId(drop.posto);
      fecharMenu();
      const alvo = d.alvo || `${d.ini}-${d.fim}`, quem = d.titular || d.gm;
      const atual = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
      mudar(`${nomeGm(d.gm)} trabalha ${ini}–${fim}${d.posto !== p.id ? ` em ${p.nome}` : ""}, sem hora extra`, () => {
        if (atual) Object.assign(atual, { ini, fim, semHE: true }); else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ini, fim, semHE: true });
        if (d.posto !== p.id) data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: d.gm, de: ui.dia, ate: ui.dia, posto: p.id });
      });
      return;
    }
    case "dr-hora": {
      const { des: d, drop } = ui.menu, t = TURNOS.find((x) => x.id === drop.turno);
      fecharMenu();
      const alvo = d.alvo || `${d.ini}-${d.fim}`, quem = d.titular || d.gm, ini = el.dataset.ini || fmtHm(t.ini), fim = el.dataset.fim || fmtHm(t.fim);
      const atual = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
      mudar(`${nomeGm(d.gm)}: horário ${ini}–${fim}`, () => { if (atual) Object.assign(atual, { ini, fim }); else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ini, fim }); });
      return;
    }
    case "mn-card": abrirPop("card", ui.menu.alvo, { des: ui.menu.des }); fecharMenu(); return;
    case "mn-trocar": { const { alvo, des } = ui.menu; fecharMenu(); abrirEditor("nome", alvo.querySelector?.(".nm") || alvo, { des }); return; }
    case "mn-parte": { const d = ui.menu.des, { ini, fim } = el.dataset, o = { id: novoId(), tipo: "PARTE", gm: d.gm, de: ui.dia, ate: ui.dia, ini, fim }; fecharMenu(); const nao = impedeLancar(o); if (nao) { toast(`${nao}.`); return; } mudarComEfeito(`${nomeGm(d.gm)}: dispensa ${horaParte(o)}`, [ui.dia], () => data.ocorrencias.push(o)); return; }
    case "pt-dia": case "pt-noite": ptEstado()[el.dataset.act.slice(3)] = el.dataset.m; redesenharParte(); return;
    case "mn-tirar": { const d = ui.menu.des; fecharMenu(); tirarDoDia(d, el.dataset.m); return; }
    case "conta-como": { const d = ui.menu?.des || (ui.pop && !$("#pop").hidden ? ui.pop.des : ed.modo ? ed.d : null), nat = el.dataset.nat; fecharMenu(); fecharPop(); fecharEditor(); if (d) contarComo(d, nat); return; }
    case "mn-remover-turno": { const d = ui.menu.des, t = el.dataset.turno; fecharMenu(); removerTurnoHE(d, t); return; }
    case "mn-remover-he": { const d = ui.menu.des; fecharMenu(); mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)} ${d.nat === "bh" ? "removido" : "removida"}`, () => { data.ocorrencias = data.ocorrencias.filter((o) => o.id !== d.origem); }); return; }
    case "mn-drawer": { const d = ui.menu.des; fecharMenu(); ui.drawer = { tipo: "gm", gm: d.gm, acao: el.dataset.acao, ...(ehHeLancada(d) ? { he: d.origem } : {}) }; render(); if (el.dataset.acao === "lotacao") previaHorarioFixo(); return; }
    case "mn-ficha": { const d = ui.menu.des; fecharMenu(); ui.gm = d.gm; ui.mes = mesDe(ui.dia); ui.view = "ficha"; ui.drawer = null; location.hash = "ficha"; render(); window.scrollTo(0, 0); return; }
    case "mn-req": { const r = el.dataset.req; fecharMenu(); ui.filtroLanc.req = r; ui.view = "lancamentos"; location.hash = "lancamentos"; render(); return; }
    case "msg-gm": copiarTexto(mensagemGm(el.dataset.dia, el.dataset.gm)); return;
    case "msg-gm-todas": copiarTexto(el.dataset.dias.split(",").flatMap((dia) => (el.dataset.gms ? el.dataset.gms.split(",") : gmsComMudanca(dia)).map((gm) => mensagemGm(dia, gm))).join("\n\n———\n\n")); return;
    case "mn-msg-escala": { const d = ui.menu.des; fecharMenu(); if (d) copiarTexto(mensagemGm(ui.dia, d.gm)); return; }
    case "mn-hist": { const alvo = ui.menu.alvo, td = alvo?.closest?.("td[data-turno]"), posto = el.dataset.posto || td?.dataset.posto, turno = el.dataset.turno || td?.dataset.turno; fecharMenu();
      if (!posto || !turno) { toast("Abra o histórico pelo botão direito numa célula do quadro."); return; } abrirHistCel(alvo, ui.dia, posto, turno); return; }
    case "mn-posto": { const alvo = ui.menu.alvo, posto = ui.menu.posto; fecharMenu(); abrirPop("posto", alvo, { posto, aba: el.dataset.aba }); return; }
    case "mn-fechar": { const p = postoPorId(ui.menu.posto), tipo = el.dataset.tipo, oculto = !!el.dataset.oculto; fecharMenu(); mudar(`${p.nome} ${tipo === "FA" ? "em manutenção" : "fechado"} neste dia${oculto ? " e oculto da escala e da folha" : ""}. Quem estava lá foi para À disposição.`, () => data.ocorrencias.push({ id: novoId(), tipo, posto: p.id, de: ui.dia, ate: ui.dia, ...(oculto ? { oculto: true } : {}) })); return; }
    case "mn-ocultar": case "posto-ocultar": { const oc = data.ocorrencias.find((o) => o.id === el.dataset.oc), p = postoPorId(oc?.posto); fecharMenu(); fecharPop(); if (!oc) return;
      mudar(oc.oculto ? `${p.nome} volta a aparecer na escala e na folha` : `${p.nome} oculto da escala e da folha`, () => { if (oc.oculto) delete oc.oculto; else oc.oculto = true; }); return; }
    case "mn-reabrir": { const p = postoPorId(ui.menu.posto), oc = data.ocorrencias.find((o) => o.id === el.dataset.oc); fecharMenu(); mudar(`${p.nome} volta a funcionar a partir de ${ddmm(ui.dia)}`, () => encerrarEm(oc, ui.dia)); return; }
    case "mn-mover": {
      const p = postoPorId(ui.menu.posto), d = Number(el.dataset.d), irmaos = data.postos.filter((x) => x.secao === p.secao), viz = irmaos[irmaos.indexOf(p) + d];
      fecharMenu();
      if (viz) mudar(`${p.nome} ${d < 0 ? "subiu" : "desceu"} na escala`, () => { const a = data.postos.indexOf(p), b = data.postos.indexOf(viz); [data.postos[a], data.postos[b]] = [data.postos[b], data.postos[a]]; });
      return;
    }
    case "mn-add": { const alvo = ui.menu.alvo; fecharMenu(); abrirEditor("add", alvo, { posto: el.dataset.posto, turno: el.dataset.turno, nat: el.dataset.nat || "he", ...(el.dataset.ini ? { ini: Number(el.dataset.ini), fim: Number(el.dataset.fim) } : {}) }); return; }
    case "mn-est-cel": { const d = ui.desMap.get(el.dataset.des); fecharMenu(); if (d) aplicarHorario(d, valoresCartao(d).ini, el.dataset.fim); return; }
    case "mn-cedo-cel": { const d = ui.desMap.get(el.dataset.des); fecharMenu(); if (d) aplicarHorario(d, el.dataset.ini, valoresCartao(d).fim); return; }
    case "ed-oferecer": {
      ed.oferta = new Set();
      const box = $(".ed-lista-box"); if (box && !$("#ed-of-rodape")) box.insertAdjacentHTML("beforeend", `<div id="ed-of-rodape" class="ed-of-rodape"></div>`);
      el.remove(); atualizarRodapeOferta(); atualizarLista(); $("#ed-in").focus(); return;
    }
    case "ed-copiar": case "ed-ofertar": {
      const { posto, turno } = ed.ctx, [vi, vf] = ed.ctx.ini != null ? [ed.ctx.ini, ed.ctx.fim] : intervaloVaga(posto, turno), nat = ed.ctx.nat || "he";
      const fake = { posto, de: ui.dia, ini: fmtHm(vi), fim: fmtHm(vf), nat };
      const gms = [...(ed.oferta || [])], txt = mensagemOferta(fake, gms);
      if (el.dataset.act === "ed-copiar") { copiarTexto(txt); return; }
      fecharEditor(); copiarQuieto(txt);
      if (ofertar(posto, ui.dia, vi, vf, gms, nat)) toast(`Mensagem copiada e ${gms.length === 1 ? nomeGm(gms[0]) + " marcado" : gms.length + " GMs marcados"} como aguardando resposta. É só colar no WhatsApp.`, true);
      return;
    }
    case "oferta-abrir": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id); if (o) menuOferta(o, el); return; }
    case "of-resp": { const barra = !!el.closest("#cmd-prev"); fecharMenu(); responderOferta(el.dataset.id, el.dataset.gm, el.dataset.e, el.dataset.fn || "");
      if (barra) { if (ui.drawer) limparBarra(); else { previaComando($("#cmd").value); if (!$("#tranca") || $("#tranca").hidden) $("#cmd").focus(); } } return; }
    case "of-copiar": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id); fecharMenu(); copiarTexto(mensagemOferta(o)); return; }
    case "of-cancelar": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id); fecharMenu(); mudar("Oferta encerrada: envio cancelado para quem não respondeu", () => { for (const g of aguardando(o)) g.estado = "cancelada"; o.fechada = true; }); return; }
    case "of-mais": {
      const o = data.ocorrencias.find((x) => x.id === el.dataset.id), alvo = ui.menu.alvo; fecharMenu();
      const t = TURNOS.find((x) => sobrepoe(...intervalo(o.ini, o.fim), x.ini, x.fim) > 0);
      if (ui.view === "quadro" && alvo?.closest("td")) { abrirEditor("add", alvo.closest("td"), { posto: o.posto, turno: t.id, ini: intervalo(o.ini, o.fim)[0], fim: intervalo(o.ini, o.fim)[1], nat: o.nat }); $("[data-act=ed-oferecer]")?.click(); }
      else { ui.dia = o.de; ui.view = "quadro"; location.hash = "quadro"; render(); }
      return;
    }
    case "pend-oferecer": { fecharMenu(); const x = el.dataset; ofertar(x.posto, x.dia, x.ini, x.fim, [x.gm], x.nat || "he"); return; }
    case "pend-copiar": { fecharMenu(); const x = el.dataset; copiarTexto(mensagemOferta({ posto: x.posto, de: x.dia, ini: x.ini, fim: x.fim, nat: x.nat || "he" }, x.gm ? [x.gm] : [])); return; }
    case "ed-fechar": fecharEditor(); return;
    case "ed-salvar": $("#ed-in").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return;
    case "ed-semgm": { const { posto, turno } = ed.ctx; fecharEditor(); deixarSemGm(posto, [turno], ui.dia); return; }
    case "pend-semgm": fecharMenu(); deixarSemGm(el.dataset.posto, el.dataset.turnos.split(","), el.dataset.dia); return;
    case "ed-nat": ed.ctx.nat = el.dataset.nat; ed.sel = 0; atualizarLista(); $("#ed-in").focus(); return;
    case "ed-opcoes": { const o = $("#ed-opcoes"); o.hidden = !o.hidden; el.setAttribute("aria-expanded", String(!o.hidden)); el.querySelector("u").textContent = o.hidden ? "Mudar" : "Fechar"; atualizarLista(); $("#ed-in").focus(); return; }
    case "ed-dur": { ed.ctx.ini = Number(el.dataset.ini); ed.ctx.fim = Number(el.dataset.fim); if ($("#ed-outro")) $("#ed-outro").value = ""; document.querySelectorAll(".ed-dur .ed-chip").forEach((c) => c.classList.toggle("on", c === el)); ed.sel = 0; atualizarLista(); $("#ed-in").focus(); return; }
    case "mn-secao": { const alvo = ui.menu.alvo; fecharMenu(); abrirPop("secao", alvo, { secao: el.dataset.secao, excluir: !!el.dataset.excluir }); return; }
    case "card": {
      const d = ui.desMap.get(el.dataset.des);
      if (!d) return;
      if (celular()) { // no dedo não dá para mirar no nome ou no horário: qualquer toque abre o cartão completo (ou o menu, se há mais de um trecho)
        if (el.dataset.trechos || el.querySelector("[data-junto]")) { const tr = itensTrechos(el, d); abrirMenu([...itensGm(d, el.closest("td[data-turno]")?.dataset.turno), ...(tr.length ? [{ sep: true }, ...tr] : [])], 0, 0, el, { des: d }); }
        else abrirPop("card", el, { des: d });
        return;
      }
      if (e.target.closest(".nm")) abrirEditor("nome", e.target.closest(".nm"), { des: d });
      else if (e.target.closest(".hr")) { const hr = e.target.closest(".hr");
        const tr = el.dataset.direto ? [] : trechosDoChip(el, d);
        if (tr.length) { const r = hr.getBoundingClientRect(); abrirMenu([{ t: "Mudar o horário de qual trecho?", act: "ed-nada", desab: true }, { sep: true }, ...[d, ...tr].sort((a, b) => a.ini - b.ini).map((x) => ({ t: `${rotuloTrecho(x)}…`, act: "mn-trecho", d: { des: x.id, a: "hora" } }))], r.left, r.bottom + 2, el, { des: d }); return; }
        abrirEditor("hora", hr, { des: d, junto: hr.dataset.junto ? ui.desMap.get(hr.dataset.junto) : null }); }
      else abrirPop("card", el, { des: d });
      return;
    }
    case "ed-motivo": { const { des, escolhido, via } = ui.menu; fecharMenu(); substituirGm(des, escolhido, via, el.dataset.m); return; }
    case "ed-nada": return;
    case "mn-copiar": { const d = ui.menu.des; fecharMenu(); copiar(d); return; }
    case "colar-cancelar": pararColar(); return;
    case "mn-colar": { const alvo = ui.menu.alvo; fecharMenu(); colar(alvo); return; }
    case "card-trocar": { const des = ui.pop.des, c = document.querySelector(`button.chip[data-des="${CSS.escape(des.id)}"]`); fecharPop(); if (c) abrirEditor("nome", c.querySelector(".nm") || c, { des }); return; }
    case "card-tirar": {
      const d = ui.pop.des;
      if (d.recorrente) { fecharPop(); mudar(`${nomeGm(d.gm)}: HE recorrente suspensa em ${ddmm(ui.dia)}`, () => data.ocorrencias.push({ id: novoId(), tipo: "SEM_HE_REC", gm: d.gm, de: ui.dia })); return; }
      const opsHE = ehHeLancada(d) ? itensRemoverHE(d, ui.pop.turno) : [];
      if (opsHE.length > 1) { const r = el.getBoundingClientRect(); fecharPop(); abrirMenu([...opsHE, { sep: true }, { t: "Cancelar", act: "dr-cancelar" }], r.left, r.bottom + 2, null, { des: d }); return; }
      if (ehHeLancada(d)) { fecharPop(); mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)} ${d.nat === "bh" ? "removido" : "removida"}`, () => { data.ocorrencias = data.ocorrencias.filter((o) => o.id !== d.origem); }); return; }
      ui.pop.modo = "tirar"; desenharPop(); return;
    }
    case "card-voltar": ui.pop.modo = "card"; desenharPop(); return;
    case "card-mais": { const d = ui.pop.des; fecharPop(); ui.drawer = { tipo: "gm", gm: d.gm }; render(); return; }
    case "tirar-motivo": {
      const d = ui.pop.des, m = el.dataset.m, quem = d.gm, dispensa = !!$("#tr-dispensa")?.checked;
      const antes = new Set(calcularDia(data, ui.dia).furos.filter((f) => f.posto === d.posto).map((f) => f.turno));
      fecharPop();
      mudar(`${TIPOS[m]} para ${nomeGm(d.gm)}. ${dispensa ? "Vaga dispensada neste dia." : fraseVaga(d, m)}`, () => {
        data.ocorrencias.push({ id: novoId(), tipo: m, gm: quem, de: ui.dia });
        if (dispensa && d.posto) { limparCache(); aplicarSemGm(d.posto, calcularDia(data, ui.dia).furos.filter((f) => f.posto === d.posto && !antes.has(f.turno)).map((f) => f.turno), ui.dia); }
      });
      return;
    }
    case "card-salvar": {
      const d = ui.pop.des, ini = $("#p-ini").value, fim = $("#p-fim").value;
      const req = $("#c-req").value.trim().toUpperCase(), obs = $("#c-obs").value.trim(), tipoNovo = $("#c-req-tipo")?.value || "";
      if (!ini || !fim) { toast("Informe a entrada e a saída."); return; }
      if (req && !sentidoReq(req) && !tipoNovo) { toast(`Escolha de que é o REQ ${req}.`); $("#c-req-tipo")?.focus(); return; }
      const [a, b] = intervalo(ini, fim);
      const choca = chocaHorario(d, ini, fim); if (choca) { toast(`${choca}. Ajuste a entrada ou a saída.`); return; }
      const tipoReq = req ? sentidoReq(req) || tipoNovo : "";
      fecharPop();
      mudar(`${nomeGm(d.gm)}: alterações salvas`, () => {
        if (req) { data.requerimentos ||= {}; if (!data.requerimentos[req]) data.requerimentos[req] = { tipo: tipoReq }; }
        if (ehHeLancada(d)) { const o = data.ocorrencias.find((x) => x.id === d.origem); Object.assign(o, { ini, fim, req, obs }); return; }
        if (d.partido) { mexerTrecho(d, ini, fim, { req, obs }); return; }
        const rem = d.remanej && !d.ajuste ? data.ocorrencias.find((x) => x.id === d.remanej) : null;
        if (rem && (rem.ini || (a === d.ini && b === d.fim))) { // REQ/observação (e horário, se parcial) ficam no próprio remanejamento
          if (rem.ini) { rem.ini = ini; rem.fim = fim; }
          rem.req = req; rem.obs = obs; return;
        }
        const alvo = d.alvo || `${d.ini}-${d.fim}`, [a0, b0] = alvo.split("-").map(Number), quem = d.titular || d.gm;
        const atual = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
        const igual = a === a0 && b === b0 && !obs && (!req || req === (d.nat === "troca" ? data.ocorrencias.find((x) => x.id === d.origem)?.req : ""));
        if (igual) { if (atual) data.ocorrencias = data.ocorrencias.filter((o) => o !== atual); }
        else if (atual) Object.assign(atual, { ini, fim, req, obs });
        else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ini, fim, req, obs });
      });
      return;
    }
    case "ver-req": { const r = el.dataset.req; fecharPop(); ui.drawer = null; ui.filtroLanc.req = r; ui.view = "lancamentos"; location.hash = "lancamentos"; render(); return; }
    case "limpar-req": ui.filtroLanc.req = ""; render(); return;
    case "pop-insp": abrirPop("insp", el, { equipe: el.dataset.equipe }); return;
    case "insp-salvar": {
      const eq = equipe(ui.pop.equipe), nome = $("#in-nome").value.trim().toUpperCase();
      if (!nome) { toast("Digite o nome do inspetor."); return; }
      const escopo = el.dataset.escopo;
      fecharPop();
      mudar(`Inspetor ${nome} ${escopo === "dia" ? `em ${ddmm(ui.dia)}` : `para a equipe ${eq.id}`}`, () => {
        const atual = data.ocorrencias.find((o) => o.tipo === "INSPETOR" && o.equipe === eq.id && o.de === ui.dia);
        if (escopo === "sempre") { eq.inspetor = nome; if (atual) data.ocorrencias = data.ocorrencias.filter((o) => o !== atual); }
        else { if (atual) data.ocorrencias = data.ocorrencias.filter((o) => o !== atual); data.inspetores ||= {}; (data.inspetores[ui.dia] ||= {})[eq.periodo] = nome; }
      });
      return;
    }
    case "pop-posto": abrirPop("posto", el, { posto: el.dataset.posto, aba: "dia" }); return;
    case "pad-novo-gm": {
      fecharMenu(); const pd = (ui.padrao ||= { aba: "impar", mes: mesDe(ui.dia), desde: ui.dia }), eqs = pd.aba === "semanal" ? [] : equipesDoPadrao(pd.aba, pd.mes);
      const eq = pd.aba === "semanal" ? data.equipes.find((e) => e.tipo === "semanal") : data.equipes.find((e) => eqs.includes(e.id) && e.periodo === "dia");
      ui.drawer = { tipo: "gmnovo", equipe: eq?.id }; render(); previaHorarioFixo(); $("#ng-nome")?.focus(); return;
    }
    case "ng-salvar": {
      const nome = $("#ng-nome").value.trim().toUpperCase(), r = previaHorarioFixo(), desde = $("#hf-desde").value;
      if (!nome) { toast("Escreva o nome do GM."); $("#ng-nome").focus(); return; }
      if (!r) return;
      const eqId = $("#hf-eq").value, semanal = equipe(eqId)?.tipo === "semanal";
      const lot = { posto: $("#hf-posto").value, funcao: $("#hf-fn").value.trim(), segmentos: r.segs, ...(r.alt ? { alternativa: r.alt } : {}) };
      const dias = semanal ? [...document.querySelectorAll("#hf-dias input:checked")].map((i) => Number(i.value)) : undefined;
      if (semanal && !dias.length) { toast("Marque pelo menos um dia."); return; }
      const existe = data.gms.find((g) => norm(g.nome) === norm(nome));
      ui.drawer = null;
      if (existe) { if (existe.ativo === false) { existe.ativo = true; delete existe.saida; } mudarLotacao(existe, { equipe: eqId, lotacao: lot, ...(semanal ? { dias } : {}) }, desde || ui.dia, `${existe.nome} passa para ${rotuloEquipe(equipe(eqId), desde)} · ${textoHorario(lot.segmentos)} em ${postoPorId(lot.posto).nome}`); return; }
      mudar(`${nome} cadastrado: ${textoHorario(lot.segmentos)} em ${postoPorId(lot.posto).nome}`, () => data.gms.push({ id: novoId(), nome, equipe: eqId, lotacao: lot, entrada: desde || ui.dia, ...(semanal ? { dias } : {}) }));
      return;
    }
    case "mn-excluir-posto": {
      const p = postoPorId(ui.menu.posto), r = ui.menu.alvo.getBoundingClientRect(), alvo = ui.menu.alvo;
      const lot = data.gms.filter((g) => g.ativo !== false && vigente(g, ui.dia).lotacao?.posto === p.id).length;
      fecharMenu();
      abrirMenu([{ t: `Excluir ${p.nome}?${lot ? ` ${lot} GM${lot === 1 ? " lotado" : "s lotados"} aqui ${lot === 1 ? "vai" : "vão"} para À disposição.` : ""}`, act: "ed-nada", desab: true }, { sep: true },
        { t: "Sim, excluir", act: "mn-excluir-ok", padrao: true }, { t: "Cancelar", act: "dr-cancelar" }], r.left, r.bottom + 2, alvo, { posto: p.id });
      return;
    }
    case "mn-excluir-ok": { const p = postoPorId(ui.menu.posto); fecharMenu(); mudar(`${p.nome} excluído (desfazer volta ele)`, () => { p.ativo = false; }); return; }
    case "mn-funcao": {
      const d = ui.menu.des, f = el.dataset.f, quem = d.titular || d.gm, g = gmPorId(quem); fecharMenu();
      if (el.dataset.escopo === "sempre") { const v = vigente(g, ui.dia); mudarLotacao(g, { lotacao: { ...v.lotacao, funcao: f } }, ui.dia, `${g.nome}: ${f || "sem função"} no padrão a partir de ${ddmm(ui.dia)}`); return; }
      mudar(`${nomeGm(d.gm)}: ${f ? f.toLowerCase() : "sem função"} em ${ddmm(ui.dia)}`, () => {
        data.ocorrencias = data.ocorrencias.filter((o) => !(o.tipo === "FUNCAO" && o.gm === d.gm && o.de === ui.dia));
        if (f !== (vigente(gmPorId(d.gm), ui.dia).lotacao?.funcao || "")) data.ocorrencias.push({ id: novoId(), tipo: "FUNCAO", gm: d.gm, de: ui.dia, funcao: f });
      });
      return;
    }
    case "mn-funcao-he": { const d = ui.menu.des, f = el.dataset.f, oc = data.ocorrencias.find((o) => o.id === d.origem); fecharMenu(); if (!oc) return;
      mudar(`${nomeGm(d.gm)}: ${f ? f.toLowerCase() : "sem função"} na HE`, () => { if (f) oc.funcao = f; else delete oc.funcao; }); return; }
    case "pad-funcao": { const g = gmPorId(el.dataset.gm), f = el.dataset.f, v = vigente(g, ui.padrao.desde); fecharMenu(); mudarLotacao(g, { lotacao: { ...v.lotacao, funcao: f } }, ui.padrao.desde, `${g.nome}: ${f || "sem função"} no padrão a partir de ${ddmm(ui.padrao.desde)}`); return; }
    case "insp-rodizio": {
      const lista = (id) => $(id).value.split(/[,;\n]/).map((x) => x.trim().toUpperCase()).filter(Boolean);
      const rd = lista("#rod-dia"), rn = lista("#rod-noite"), de = $("#rod-de").value, mes = ui.padrao.mes;
      if (!rd.length && !rn.length) { toast("Escreva os nomes do rodízio."); return; }
      const dias = diasDoMes(mes).filter((d) => d >= de);
      mudar(`Inspetores de ${nomeMes(mes).toLowerCase()} preenchidos pelo rodízio a partir de ${ddmm(de)}`, () => {
        data.inspetores ||= {}; data.config.rodizioInsp = { dia: rd, noite: rn };
        const nome = (n, d) => (afastDoInspetor(n, d) ? "" : n); // quem está afastado não entra: o serviço fica "falta inspetor"
        dias.forEach((d, i) => { const x = (data.inspetores[d] ||= {}); if (rd.length) x.dia = nome(rd[i % rd.length], d); if (rn.length) x.noite = nome(rn[i % rn.length], d); });
        data.ocorrencias = data.ocorrencias.filter((o) => !(o.tipo === "INSPETOR" && dias.includes(o.de)));
      });
      return;
    }
    case "insp-afastar": {
      const quem = $("#af-quem").value.trim().toUpperCase(), tipo = $("#af-tipo").value, de = $("#af-de").value, ate = $("#af-ate").value || de;
      if (!quem || !de) { toast("Informe o inspetor e o período."); return; }
      const alvo = [];
      for (let d = de; d <= ate; d = somaDias(d, 1)) for (const per of ["dia", "noite"]) if (norm(inspetorDe(d, per)) === norm(quem)) alvo.push([d, per]);
      mudar(`${quem}: ${TIPOS[tipo].toLowerCase()} de ${ddmm(de)} a ${ddmm(ate)}${alvo.length ? ` · ${alvo.length} serviço${alvo.length === 1 ? "" : "s"} ficaram sem inspetor` : ""}`, () => {
        data.inspetores ||= {};
        (data.inspetores._afast ||= []).push({ id: novoId(), nome: quem, tipo, de, ate });
        for (const [d, per] of alvo) (data.inspetores[d] ||= {})[per] = "";
      });
      return;
    }
    case "insp-afast-del": { const id = el.dataset.id; mudar("Registro de afastamento removido", () => { data.inspetores._afast = afastInsp().filter((a) => a.id !== id); }); return; }
    case "fr-sit": { const v = data.frota.find((x) => x.id === el.dataset.fr), k = el.dataset.sit; if (v.situacao === k) return; mudar(`Viatura ${v.prefixo}: ${SIT[k][0]}`, () => { v.situacao = k; }); return; }
    case "fr-filtro": ui.frota.sit = ui.frota.sit === el.dataset.sit ? "" : el.dataset.sit; render(); return;
    case "fr-add": { const id = novoId(); mudar(`Nova viatura em ${el.dataset.modelo}`, () => (data.frota ||= []).push({ id, prefixo: "", modelo: el.dataset.modelo, situacao: "QAP", finalidade: "", guarnicao: "" })); document.querySelector(`[data-fr="${id}"][data-campo=prefixo]`)?.focus(); return; }
    case "fr-del": { const v = data.frota.find((x) => x.id === el.dataset.fr); mudar(`Viatura ${v.prefixo} excluída`, () => { data.frota = data.frota.filter((x) => x !== v); }); return; }
    case "fr-novo": { const m = $("#fr-nm").value.trim().toUpperCase(), pf = $("#fr-np").value.trim(); if (!m) { toast("Escreva o modelo."); return; } mudar(`Modelo ${m} adicionado`, () => (data.frota ||= []).push({ id: novoId(), prefixo: pf, modelo: m, situacao: "QAP", finalidade: "", guarnicao: "" })); return; }
    case "fr-renomear": { const m = el.dataset.modelo, novo = prompt("Nome do modelo", m)?.trim().toUpperCase(); if (!novo || novo === m) return; mudar(`Modelo ${m} → ${novo}`, () => { for (const v of data.frota) if ((v.modelo || "SEM MODELO") === m) v.modelo = novo; }); return; }
    case "pad-novo": abrirPop("novo", el, { secao: el.dataset.secao }); $("#np-nome")?.focus(); return;
    case "lanc-tipo": ui.filtroLanc.tipo = el.dataset.tipo; render(); scrollTo(0, 0); return;
    case "lanc-aba": ui.lanc.aba = el.dataset.aba; ui.lanc.sel = []; render(); return;
    case "lg-por": if (!ui.lanc.sel.includes(el.dataset.gm)) ui.lanc.sel.push(el.dataset.gm); redesenharSel(); if (celular()) $(".form-lanc")?.scrollIntoView({ block: "start" }); $("#lg-de")?.focus(); toast(`${nomeGm(el.dataset.gm)} no formulário. Confira as datas e clique em Lançar férias.`); return;
    case "ficha-volta": ui.view = ui.deOnde || "quadro"; location.hash = ui.view; render(); return;
    case "ms-zap": { const l = ofertasPendentes().find(([g]) => g === el.dataset.gm); if (!l) return; const t = mensagemHE(...l); copiarQuieto(t); window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, "_blank", "noopener"); (ui.msgCop ||= new Map()).set(l[0], t); render(); return; }
    case "lg-tirar": ui.lanc.sel = ui.lanc.sel.filter((g) => g !== el.dataset.gm); redesenharSel(); return;
    case "lg-lancar": {
      const tipo = el.dataset.tipo === "ATESTADO" ? $("#la-tipo").value : el.dataset.tipo, L = ui.lanc;
      const pend = $("#lg-gm")?.value.trim(); if (pend) { const g = data.gms.find((x) => norm(x.nome) === norm(pend)); if (g && !L.sel.includes(g.id)) L.sel.push(g.id); }
      const de = $("#lg-de").value, ate = tipo === "FOLGA" ? de : $("#lg-ate")?.value || de, req = $("#lg-req")?.value.trim() || "", obs = $("#lg-obs")?.value.trim() || "";
      const curso = $("#lc-nome")?.value.trim().toUpperCase() || "", local = $("#lc-local")?.value.trim() || "";
      if (pend && L.sel.length) redesenharSel();
      if (!L.sel.length) { toast(pend ? `Não achei “${pend}” na lista de GMs.` : "Escolha pelo menos um GM."); $("#lg-gm")?.focus(); return; }
      if (!de || ate < de) { toast("Confira o período."); return; }
      if (tipo === "CURSO" && !curso) { toast("Escreva o nome do curso."); $("#lc-nome").focus(); return; }
      if (["CURSO", "DISPENSA"].includes(tipo)) { lancarParte(tipo, [...L.sel], de, ate, { req, obs, curso, local }); return; }
      const gms = [...L.sel], nao = gms.map((gm) => impedeLancar({ tipo, gm, de, ate })).filter(Boolean);
      if (nao.length) { if (pend) redesenharSel(); toast(`${nao.slice(0, 3).join(". ")}${nao.length > 3 ? ` e mais ${nao.length - 3}` : ""}. Nada foi lançado.`); return; }
      mudar(`${TIPOS[tipo]}${curso ? ` ${curso}` : ""}: ${gms.length === 1 ? nomeGm(gms[0]) : `${gms.length} GMs`} · ${ddmm(de)}${ate !== de ? ` a ${ddmm(ate)}` : ""}`, () => {
        for (const g of gms) data.ocorrencias.push({ id: novoId(), tipo, gm: g, de, ...(tipo === "FOLGA" ? {} : { ate }), ...(req ? { req } : {}), ...(obs ? { obs } : {}), ...(curso ? { curso } : {}), ...(local ? { local } : {}) });
        L.sel = []; ui.filtroLanc.mes = mesDe(de); // a lista vai para o mês do que foi lançado
      });
      return;
    }
    case "tr-lancar": {
      const t = ui.lanc.troca, a = acharGmPorNome($("#tr-a").value)?.id, b = acharGmPorNome($("#tr-b").value)?.id, d1 = $("#tr-dia1").value, volta = $("#tr-volta").checked, d2 = $("#tr-dia2")?.value, req = $("#tr-req").value.trim();
      if (!a || !b || a === b) { toast("Escolha os dois GMs."); return; }
      if (!d1) { toast("Informe o dia do serviço."); return; }
      if (!servicoDe(a, d1).length) { toast(`${nomeGm(a)} não está escalado em ${ddmm(d1)}.`); return; }
      if (volta && !d2) { toast("Informe o dia da devolução (ou desmarque “com devolução”)."); return; }
      if (volta && !servicoDe(b, d2).length) { toast(`${nomeGm(b)} não está escalado em ${ddmm(d2)}.`); return; }
      const nao = impedeLancar({ tipo: "TROCA", gm: a, substituto: b, de: d1 }) || (volta && d2 !== d1 && impedeLancar({ tipo: "TROCA", gm: b, substituto: a, de: d2 })); if (nao) { toast(`${nao}. Nada foi lançado.`); return; }
      const par = novoId();
      mudar(`Troca: ${nomeGm(b)} cobre ${nomeGm(a)} em ${ddmm(d1)}${volta ? ` e ${nomeGm(a)} devolve em ${ddmm(d2)}` : ""}${req ? ` · REQ ${req}` : ""}`, () => {
        data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm: a, substituto: b, de: d1, par, ...(req ? { req } : {}) });
        if (volta) data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm: b, substituto: a, de: d2, par, ...(req ? { req } : {}) });
        if (req) { data.requerimentos ||= {}; data.requerimentos[req] ||= { tipo: "TROCA" }; }
        ui.lanc.troca = {}; void t; ui.filtroLanc.mes = mesDe(d1);
      });
      return;
    }
    case "tr-apagar": { const par = el.dataset.par; ui.confirmar = null; mudar("Troca excluída", () => { data.ocorrencias = data.ocorrencias.filter((o) => !(o.tipo === "TROCA" && (o.par === par || o.id === par))); }); return; }
    case "av-salvar": {
      const de = $("#av-de").value, ate = $("#av-ate").value || de, texto = $("#av-txt").value.trim(), folha = $("#av-folha").checked, ed = ui.lanc.avisoEd && data.ocorrencias.find((o) => o.id === ui.lanc.avisoEd);
      if (!texto) { toast("Escreva o aviso."); $("#av-txt").focus(); return; }
      if (!de || ate < de) { toast("Confira as datas."); return; }
      mudar(`Aviso ${ed ? "atualizado" : "lançado"} para ${ddmm(de)}${ate !== de ? ` a ${ddmm(ate)}` : ""}`, () => {
        if (ed) Object.assign(ed, { de, ate, texto, folha }); else data.ocorrencias.push({ id: novoId(), tipo: "AVISO", de, ate, texto, folha, lidos: [] });
        ui.lanc.avisoEd = null;
      });
      return;
    }
    case "av-editar": ui.lanc.avisoEd = el.dataset.id; render(); $("#av-txt")?.focus(); return;
    case "av-cancelar": ui.lanc.avisoEd = null; render(); return;
    case "av-lido": case "av-naolido": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id), lido = el.dataset.act === "av-lido"; mudar(lido ? "Aviso marcado como lido" : "Aviso voltou a aparecer", () => { o.lidos = lido ? [...new Set([...(o.lidos || []), ui.dia])] : (o.lidos || []).filter((d) => d !== ui.dia); }); return; }
    case "av-ver-lidos": ui.verLidos = !ui.verLidos; render(); return;
    case "lc-mais": { const c = el.dataset.curso, o = data.ocorrencias.find((x) => ["CURSO", "PARTE"].includes(x.tipo) && x.curso === c); ui.lanc.sel = []; redesenharSel(); $("#lc-nome").value = c; if (o) { $("#lc-local").value = o.local || ""; $("#lg-de").value = o.de; $("#lg-ate").value = o.ate || o.de; } $("#lg-gm").focus(); return; }
    case "fg-cancelar": ui.lanc.import = null; render(); return;
    case "folgas-mud": {
      if (!syncFolgas.mudancas.length && syncFolgas.prontos.length) { ui.view = "lancamentos"; location.hash = "lancamentos"; (ui.lanc ||= { aba: "folgas", sel: [] }).aba = "folgas"; ui.filtroLanc.mes = syncFolgas.prontos[0]; render(); return; }
      ui.drawer = { tipo: "folgasmud" }; render(); return;
    }
    case "fm-conferir": conferirFolgas(true).then(() => { render(); toast(`${syncFolgas.mudancas.length} alteraç${syncFolgas.mudancas.length === 1 ? "ão" : "ões"} no Sistema de Folgas`); }); return;
    case "fm-aplicar": case "fm-ignorar": {
      const x = syncFolgas.mudancas[Number(el.dataset.i)], aplicar = el.dataset.act === "fm-aplicar";
      mudar(aplicar ? `Folgas de ${nomeGm(x.gm)} atualizadas pelo Sistema de Folgas` : `Alteração de ${x.gm ? nomeGm(x.gm) : x.nome} ignorada (a escala fica como está)`, () => { if (aplicar) aplicarFolgasNaEscala(x); registrarFolgas(x); });
      syncFolgas.mudancas = syncFolgas.mudancas.filter((y) => y !== x); mostrarSeloFolgas(); render();
      return;
    }
    case "fm-todas": {
      const ms = syncFolgas.mudancas.filter((x) => x.gm);
      mudar(`${ms.length} alteraç${ms.length === 1 ? "ão" : "ões"} do Sistema de Folgas aplicada${ms.length === 1 ? "" : "s"}`, () => { for (const x of ms) { aplicarFolgasNaEscala(x); registrarFolgas(x); } });
      syncFolgas.mudancas = syncFolgas.mudancas.filter((x) => !x.gm); mostrarSeloFolgas(); render();
      return;
    }
    case "fg-buscar": {
      el.disabled = true; el.textContent = "Buscando…";
      api(`/api/folgas?mes=${ui.filtroLanc.mes}`).then(({ status, corpo }) => {
        if (status !== 200) { toast(corpo?.erro || "Não foi possível buscar no Sistema de Folgas."); render(); return; }
        ui.lanc.import = { competencia: corpo.competencia, linhas: corpo.linhas.map((x) => ({ ...x, gm: acharGmPorNome(x.nome)?.id || "" })) };
        render();
      }).catch(() => { toast("Sem conexão com o servidor."); render(); });
      return;
    }
    case "fg-aplicar": {
      const imp = ui.lanc.import, ok = imp.linhas.filter((x) => x.gm);
      const dias = new Set(ok.flatMap((x) => [...x.folgas, ...x.he])), meses = new Set([...dias].map((d) => d.slice(0, 7)));
      const nF = ok.reduce((t, x) => t + x.folgas.length, 0), nH = ok.reduce((t, x) => t + x.he.length, 0);
      mudar(`Sistema de Folgas: ${nF} folgas de ${ok.length} GMs${nH ? ` e ${nH} disponibilidades para HE` : ""}`, () => {
        const foi = new Map(ok.map((x) => [x.gm, new Map([...meses].flatMap((m) => [...folgasMovidas(x.gm, m)]))])); // o que foi mudado de dia aqui continua mudado
        data.ocorrencias = data.ocorrencias.filter((o) => !(o.origem === "folgas-gmnh" && (meses.has(o.de.slice(0, 7)) || meses.has((o.eraDe || "").slice(0, 7)))));
        for (const x of ok) {
          for (const d0 of x.folgas) for (const d of [foi.get(x.gm)?.get(d0) || d0]) if (!data.ocorrencias.some((o) => o.tipo === "FOLGA" && o.gm === x.gm && o.de === d)) data.ocorrencias.push({ id: novoId(), tipo: "FOLGA", gm: x.gm, de: d, origem: "folgas-gmnh", ...(d !== d0 ? { eraDe: d0 } : {}), ...(x.protocolo ? { req: x.protocolo } : {}) });
          for (const d of x.he) data.ocorrencias.push({ id: novoId(), tipo: "DISP_HE", gm: x.gm, de: d, origem: "folgas-gmnh" });
          if (x.ferias && x.folgas[0]) data.ocorrencias.push({ id: novoId(), tipo: "DISP_FERIAS", gm: x.gm, de: x.folgas[0].slice(0, 7) + "-01", origem: "folgas-gmnh" });
        }
        if (imp.competencia) { // veio direto do sistema: guarda o retrato para avisar as próximas mudanças
          const mes = imp.competencia.mes, snap = ((data.folgasSync ||= {})[mes] = { em: new Date().toISOString(), linhas: {} });
          for (const x of imp.linhas) if (x.fgId) snap.linhas[x.fgId] = { versao: x.versao, nome: x.nome, gm: x.gm, folgas: x.folgas, he: x.he, ferias: !!x.ferias, protocolo: x.protocolo || "" };
        }
        ui.lanc.import = null;
      });
      if (imp.competencia) { syncFolgas.mudancas = syncFolgas.mudancas.filter((x) => x.mes !== imp.competencia.mes); syncFolgas.prontos = syncFolgas.prontos.filter((m) => m !== imp.competencia.mes); try { localStorage.removeItem("folgas-cache2"); } catch { /* ignora */ } mostrarSeloFolgas(); }
      return;
    }
    case "op-excluir": {
      const s = data.secoes.find((x) => x.id === el.dataset.secao), ps = new Set(data.postos.filter((p) => p.secao === s.id).map((p) => p.id));
      const ocs = data.ocorrencias.filter((o) => ps.has(o.posto)), gms = new Set(ocs.filter((o) => o.gm).map((o) => o.gm));
      fecharMenu();
      perguntar({ tit: `Excluir ${esc(s.nome)}?`, nao: "Não", sim: "Excluir", corpo: `<p id="tr-d">${gms.size ? `${gms.size} ${gms.size === 1 ? "GM escalado nela volta" : "GMs escalados nela voltam"} para onde ${gms.size === 1 ? "estava" : "estavam"}; as horas extras da operação saem.` : "Ninguém está escalado nela."}${inscPaginas().some((x) => (x.vagas || []).some((v) => ps.has(v.posto) && v.dia >= hojeBase())) ? " As vagas dela também saem do painel de inscrições." : ""}</p>` }, () => mudar(`Operação ${s.nome} excluída${gms.size ? ` · ${gms.size} GM(s) voltaram ao lugar de origem` : ""}`, () => {
        data.ocorrencias = data.ocorrencias.filter((o) => !ps.has(o.posto));
        data.postos = data.postos.filter((p) => !ps.has(p.id));
        data.secoes = data.secoes.filter((x) => x !== s);
        for (const x of data.inscricoes || []) { x.vagas = (x.vagas || []).filter((v) => !ps.has(v.posto)); if (x.secao === s.id) delete x.secao; }
      }));
      return;
    }
    case "hab-ir": case "hab-criar": case "hab-tirar": case "hab-modo": case "hab-gms": case "hab-locais": case "hab-gm": case "hab-salvar": case "hab-todos": habAcao(el.dataset.act, el); return;
    case "op-nova": fecharMenu(); abrirOperacao(""); return;
    case "op-editar": fecharMenu(); abrirOperacao(el.dataset.secao); return;
    case "op-repetir": fecharMenu(); abrirOperacao(el.dataset.secao, true); toast("Cópia pronta: confira o dia e crie."); return;
    case "op-ver": verOperacao(el.dataset.secao); return;
    case "op-ir": fecharMenu(); ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); render(); setTimeout(() => verOperacao(el.dataset.secao), 60); return;
    case "op-add-outra": { const t = $("#op-outra").value.trim().toUpperCase(); if (!t) { toast("Escreva a viatura ou equipe."); $("#op-outra").focus(); return; } porNaOperacao(t); return; }
    case "op-hab-por": case "op-hab-tirar": { const l = ui.drawer.precisa;
      if (el.dataset.act === "op-hab-tirar") l.splice(Number(el.dataset.i), 1); else { const ns = listaHabs(data).map((h) => h.nome); l.push({ n: 1, hab: ns.find((n) => !l.some((x) => mesmaHab(x.hab, n))) || ns[0] }); }
      render(); return; }
    case "op-papel": { const { secao, gm, papel } = el.dataset; fecharMenu(); mudar(`${nomeGm(gm)}: ${papel ? papel.toLowerCase() : "sem papel"} na operação`, () => porPapel(data.secoes.find((x) => x.id === secao), gm, papel)); return; }
    case "op-papel-outro": { const { secao, gm } = el.dataset; fecharMenu(); fecharPop(); abrirOperacao(secao); const c = document.querySelector(`[data-oppapel="${gm}"]`); c?.scrollIntoView({ block: "center" }); c?.focus(); c?.select(); return; }
    case "op-tirar": { const [x] = ui.drawer.eq.splice(Number(el.dataset.i), 1); if (x.id) ui.drawer.fora.push(x.id); render(); return; }
    case "op-salvar": salvarOperacao(ui.drawer); return;
    case "disp-mandar": {
      const d = ui.desMap.get(el.dataset.des), r = el.getBoundingClientRect();
      abrirMenu(itensDisposicao(d), r.left, r.bottom + 2, el, { des: d });
      return;
    }
    case "disp-sem-ext": { const gm = el.dataset.gm; fecharMenu(); mudar(`${nomeGm(gm)}: horário voltou ao normal (sem HE)`, () => { data.ocorrencias = data.ocorrencias.filter((o) => !(o.tipo === "HORARIO" && o.gm === gm && o.de === ui.dia)); }); return; }
    case "disp-reativar": { const p = postoPorId(el.dataset.posto); fecharMenu(); mudar(`${p.nome} reativada: a guarnição volta para ela`, () => { delete p.ativo; }); return; }
    case "disp-voltar": { const d = ui.menu.des, p = postoPorId(el.dataset.posto); fecharMenu(); mudar(`${nomeGm(d.gm)} voltou para ${p.nome}`, () => data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: d.gm, de: ui.dia, ate: ui.dia, posto: p.id, ficaNaFA: true })); return; }
    case "disp-ir": { const d = ui.menu.des, p = postoPorId(el.dataset.posto); fecharMenu(); mudar(`${nomeGm(d.gm)} saiu de À disposição para ${p.nome}`, () => data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: d.gm, de: ui.dia, ate: ui.dia, posto: p.id })); return; }
    case "ex-abrir": ui.drawer = { tipo: "excluidos" }; render(); return;
    case "ex-reativar": { const p = postoPorId(el.dataset.posto); mudar(`${p.nome} reativado`, () => { delete p.ativo; }); return; }
    case "ex-apagar": { const p = postoPorId(el.dataset.posto); mudar(`${p.nome} tirado da lista (o histórico continua)`, () => { p.apagado = true; }); return; }
    case "ex-passar": {
      const p = postoPorId(el.dataset.posto), dest = postoPorId(document.querySelector(`[data-ex-dest="${p.id}"]`).value), dia = ui.padrao?.desde || ui.dia, lot = lotadosEm(p.id, dia);
      mudar(`${lot.length} GM${lot.length === 1 ? "" : "s"} de ${p.nome} passa${lot.length === 1 ? "" : "m"} para ${dest.nome} a partir de ${ddmm(dia)}`, () => {
        for (const g of lot) { const antes = vigente(g, somaDias(dia, -1)); g.historico = [...(g.historico || []).filter((h) => h.ate < somaDias(dia, -1)), { ate: somaDias(dia, -1), equipe: antes.equipe, lotacao: antes.lotacao, dias: antes.dias }]; g.lotacao = { ...g.lotacao, posto: dest.id }; }
      });
      return;
    }
    case "rst-abrir": ui.drawer = { tipo: "resetdia", fora: [] }; render(); return;
    case "rst-ok": {
      const fora = new Set(ui.drawer.fora || []), { ocs, extras } = alteracoesDoDia(ui.dia);
      const tirarOc = new Set(ocs.filter((o) => !fora.has(o.id)).map((o) => o.id)), tirarP = new Set(extras.filter((p) => !fora.has("p:" + p.id)).map((p) => p.id));
      mudar(`Escala de ${ddmm(ui.dia)}: ${tirarOc.size + tirarP.size} alteraç${tirarOc.size + tirarP.size === 1 ? "ão desfeita" : "ões desfeitas"}`, () => {
        data.ocorrencias = data.ocorrencias.filter((o) => !tirarOc.has(o.id));
        data.postos = data.postos.filter((p) => !tirarP.has(p.id));
        ui.drawer = null;
      });
      return;
    }
    case "ef-filtro": ui.efetivo.so = el.dataset.so; render(); return;
    case "ef-reativar": { const g = gmPorId(el.dataset.gm); mudar(`${g.nome} reativado`, () => { delete g.ativo; delete g.saida; }); return; }
    case "busca-gm": abrirPop("buscagm", el, { q: "" }); setTimeout(() => $("#bg-in")?.focus(), 30); return;
    case "bg-escolher": ui.pop.gm = el.dataset.gm; $("#bg-res").innerHTML = resultadosBuscaGm("", el.dataset.gm); return;
    case "bg-posto": fecharPop(); mostrarPosto(el.dataset.posto); return;
    case "bg-limpar": ui.pop.gm = null; ui.pop.q = ""; desenharPop(); setTimeout(() => $("#bg-in")?.focus(), 30); return;
    case "bg-mostrar": { const gm = el.dataset.gm; fecharPop(); if (somenteLeitura()) { ui.verQ = nomeGm(gm); const ds = calcularDia(data, ui.dia).designacoes.filter((d) => d.gm === gm && d.posto); ui.verPer = !celular() ? "" : ds.some((d) => d.ini < 1140) ? "dia" : "noite"; if (P().modo === "vtr") ui.verModo = "posto"; ui.view = "ver"; location.hash = "ver"; render(); return; } if (ui.view !== "quadro") { ui.view = "quadro"; location.hash = "quadro"; render(); } destacarGm(gm); return; }
    case "bg-lotacao": { const gm = el.dataset.gm; fecharPop(); ui.drawer = { tipo: "gm", gm, acao: "lotacao" }; render(); previaHorarioFixo(); return; }
    case "pad-posto": abrirPop("posto", el, { posto: el.dataset.posto, aba: "sempre" }); return;
    case "pad-semvaga": mudarVagasPeriodo(postoPorId(el.dataset.posto), el.dataset.per, 0); return;
    case "pad-vagas": { const p = postoPorId(ui.menu.posto); fecharMenu(); mudarVagasPeriodo(p, el.dataset.per, Number(el.dataset.n)); return; }
    case "pop-secao": abrirPop("secao", el, { secao: el.dataset.secao }); return;
    case "pop-aba": ui.pop.aba = el.dataset.aba; ui.pop.confirmarDesativar = false; desenharPop(); return;
    case "step": { const i = $("#" + el.dataset.alvo); i.value = Math.max(0, Math.min(9, (Number(i.value) || 0) + Number(el.dataset.d))); return; }
    case "posto-fechar": {
      const s = ui.pop, p = postoPorId(s.posto), ate = $("#pp-ate")?.value || ui.dia, tipo = el.dataset.tipo;
      if (ate < ui.dia) { toast("A data final é anterior ao dia aberto."); return; }
      const oculto = !!$("#pp-ocultar")?.checked; fecharPop();
      mudar(`${p.nome} ${tipo === "FA" ? "em manutenção" : "fechado"} ${ate !== ui.dia ? `até ${ddmm(ate)}` : "neste dia"}${oculto ? " e oculto da escala e da folha" : ""}. Quem estava lá foi para À disposição.`, () => data.ocorrencias.push({ id: novoId(), tipo, posto: p.id, de: ui.dia, ate, ...(oculto ? { oculto: true } : {}) }));
      return;
    }
    case "posto-reabrir": { const p = postoPorId(ui.pop.posto), oc = data.ocorrencias.find((o) => o.id === el.dataset.oc); fecharPop(); mudar(`${p.nome} volta a funcionar a partir de ${ddmm(ui.dia)}`, () => encerrarEm(oc, ui.dia)); return; }
    case "pp-usar": $("#pp-prefixo").value = el.dataset.pref; // segue para salvar
    // falls through
    case "posto-prefixo": {
      const p = postoPorId(ui.pop.posto), v = $("#pp-prefixo").value.trim().toUpperCase();
      if (!v) { toast("Digite o número da viatura."); return; }
      const nome = /^\d+$/.test(v) ? `${p.tipo === "moto" ? "MT" : "VTR"} ${v}` : v;
      const atual = calcularDia(data, ui.dia).ajustesPosto.get(p.id)?.prefixo;
      fecharPop();
      mudar(`${nome} no lugar da ${p.nome} em ${ddmm(ui.dia)}`, () => { if (atual) atual.nome = nome; else data.ocorrencias.push({ id: novoId(), tipo: "PREFIXO", posto: p.id, de: ui.dia, ate: ui.dia, nome }); });
      return;
    }
    case "pp-zona": $("#pp-area").value = el.dataset.z; // segue para salvar
    // falls through
    case "posto-area": {
      const p = postoPorId(ui.pop.posto), v = $("#pp-area").value.trim().toUpperCase(), at = data.ocorrencias.find((o) => o.tipo === "AREA" && o.posto === p.id && o.de === ui.dia);
      fecharPop();
      mudar(`${p.nome} em ${ddmm(ui.dia)}: ${v || "sem complemento"}`, () => { if (at) at.sub = v; else data.ocorrencias.push({ id: novoId(), tipo: "AREA", posto: p.id, de: ui.dia, ate: ui.dia, sub: v }); });
      return;
    }
    case "posto-prefixo-reset": case "posto-vagas-reset": { const oc = data.ocorrencias.find((o) => o.id === el.dataset.oc); fecharPop(); mudar("Voltou ao normal neste dia", () => encerrarEm(oc, ui.dia)); return; }
    case "posto-vagas-dia": {
      const p = postoPorId(ui.pop.posto), vagas = lerStepper("pd");
      const atual = calcularDia(data, ui.dia).ajustesPosto.get(p.id)?.vagas;
      fecharPop();
      mudar(`${p.nome}: vagas de ${ddmm(ui.dia)} ajustadas`, () => { if (atual && atual.de === ui.dia && (atual.ate || atual.de) === ui.dia) atual.vagas = vagas; else data.ocorrencias.push({ id: novoId(), tipo: "VAGAS", posto: p.id, de: ui.dia, ate: ui.dia, vagas }); });
      return;
    }
    case "posto-salvar": {
      const p = postoPorId(ui.pop.posto), nome = $("#ps-nome").value.trim().toUpperCase();
      if (!nome) { toast("O nome não pode ficar vazio."); return; }
      const novo = { nome, sub: $("#ps-sub").value.trim().toUpperCase(), tipo: $("#ps-tipo").value, secao: $("#ps-secao").value, vagas: lerStepper("ps-v"), rondas: $("#ps-rondas").checked, cargoProprio: $("#ps-cargo").checked, dias: $("#ps-dias").value ? (p.dias || [1, 2, 3, 4, 5]) : undefined };
      const um = novo.tipo === "vtr" && $("#ps-umgm") && $("#ps-umgm").checked !== podeUmGm(p) ? $("#ps-umgm").checked : null;
      fecharPop();
      mudar(`${nome} atualizado para todos os dias`, () => { Object.assign(p, novo); if (!novo.sub) delete p.sub; if (!novo.dias) delete p.dias; if (novo.tipo === "posto") delete p.tipo; if (um !== null) p.umGm = um; });
      return;
    }
    case "posto-mover": {
      const p = postoPorId(ui.pop.posto), d = Number(el.dataset.d);
      const irmaos = data.postos.filter((x) => x.secao === p.secao);
      const viz = irmaos[irmaos.indexOf(p) + d];
      if (!viz) return;
      mudar(`${p.nome} ${d < 0 ? "subiu" : "desceu"} na escala`, () => { const a = data.postos.indexOf(p), b = data.postos.indexOf(viz); [data.postos[a], data.postos[b]] = [data.postos[b], data.postos[a]]; });
      return;
    }
    case "pad-so": {
      const p = postoPorId(ui.menu.posto), q = el.dataset.qual; fecharMenu(); if (!p) return;
      const eqs = q ? equipesDoPadrao(q, ui.padrao.mes) : null;
      mudar(q ? `${p.nome} agora só existe no padrão ${q === "impar" ? "ímpar" : "par"}` : `${p.nome} agora existe nos dois padrões`, () => { if (eqs) p.equipes = eqs; else delete p.equipes; });
      return;
    }
    case "perfil-sair": ui.perfilTeste = ""; render(); toast("De volta ao acesso do escalante."); return;
    case "perfil-ver": { ui.perfilTeste = el.dataset.perfil; ui.verModo = ui.verPer = ui.verQ = ""; ui.verAberta = false; ui.g2 = null; scrollTo(0, 0); ui.view = PERFIS[el.dataset.perfil].views[0]; location.hash = ui.view; render(); toast(`Vendo como ${PERFIS[el.dataset.perfil].nome}. Para voltar, clique em "Voltar" no alto, à direita.`); return; }
    case "acesso-salvar": case "acesso-remover": salvarAcesso(el.dataset.perfil, el.dataset.act === "acesso-remover"); return;
    case "mn-usar-vtr": { const p = postoPorId(el.dataset.posto), pref = el.dataset.pref, nome = `${p.tipo === "moto" ? "MT" : "VTR"} ${pref}`, atual = calcularDia(data, ui.dia).ajustesPosto.get(p.id)?.prefixo; fecharMenu();
      mudar(`${nome} no lugar da ${p.nome} em ${ddmm(ui.dia)}`, () => { if (atual) atual.nome = nome; else data.ocorrencias.push({ id: novoId(), tipo: "PREFIXO", posto: p.id, de: ui.dia, ate: ui.dia, nome }); }); return; }
    case "pend-copiar-of": { fecharMenu(); const x = el.dataset, txt = mensagemOferta({ posto: x.posto, de: x.dia, ini: x.ini, fim: x.fim, nat: x.nat || "he" }, [x.gm]);
      copiarQuieto(txt);
      if (ofertar(x.posto, x.dia, x.ini, x.fim, [x.gm], x.nat || "he")) toast(`Mensagem copiada e ${nomeGm(x.gm)} marcado como aguardando resposta. É só colar no WhatsApp.`, true);
      return; }
    case "fr-reservar": abrirPop("reservavtr", document.querySelector(`[data-act="fr-menu"][data-fr="${CSS.escape(el.dataset.fr)}"]`) || el, { fr: el.dataset.fr }); return;
    case "rv-abrir": abrirPop("reservavtr", el, {}); return;
    case "rv-salvar": {
      const v = (data.frota || []).find((x) => x.id === $("#rv-v")?.value), motivo = $("#rv-motivo").value.trim(), de = $("#rv-de").value, ate = $("#rv-ate").value || de;
      if (!v) { toast("Escolha a viatura."); return; } if (!motivo) { toast("Escreva o motivo da reserva."); $("#rv-motivo").focus(); return; } if (!de || ate < de) { toast("Confira as datas."); return; }
      fecharPop(); mudar(`${v.prefixo} reservada ${ddmm(de)}${ate !== de ? ` a ${ddmm(ate)}` : ""}: ${motivo}`, () => { v.reservas = [...(v.reservas || []).filter((r) => (r.ate || r.de) < de || r.de > ate), { de, ate, motivo }]; });
      return;
    }
    case "fr-res-del": { const v = (data.frota || []).find((x) => x.id === el.dataset.fr); mudar(`Reserva da ${v.prefixo} cancelada`, () => { v.reservas = (v.reservas || []).filter((r) => r.de !== el.dataset.de); }); return; }
    case "letra-nomes": { const l = letraFolha() >= 1.3 ? 1 : Math.round((letraFolha() + 0.15) * 100) / 100; ui.letra = l; gravarPref("escala-letra-nomes", String(l)); render(); toast(l > 1 ? `Letra dos nomes em ${Math.round(l * 100)}%` : "Letra normal"); return; }
    case "zoom": { const z = Math.min(1.6, Math.max(0.35, Math.round((zoomFolha() + Number(el.dataset.d) * 0.1) * 10) / 10)); ui.zoom = z; gravarPref(celular() ? "escala-zoom-cel" : "escala-zoom", String(z)); render(); return; }
    case "mn-nova-aba": fecharMenu(); window.open(location.pathname + location.search + el.dataset.href, "_blank"); return;
    case "mn-ed-escolher": { fecharMenu(); escolherEditor(Number(el.dataset.i)); return; }
    case "perfil-menu": { if (ui.menu?.mb === "perfil") { fecharMenu(); return; } const r = el.getBoundingClientRect(); abrirMenu(itensPerfil(), r.right - 250, r.bottom + 4, el, { mb: "perfil" }); return; }
    case "mais-telas": { if (ui.menu?.mb === "telas") { fecharMenu(); return; } const r = el.getBoundingClientRect(); abrirMenu([...abasResto().map(([v, t]) => mb(`${ui.view === v ? "✓ " : ""}${t}`, "mb-nav", { v }))], r.left, r.top, el, { mb: "telas", tit: ["Outras telas", ""] }); return; }
    case "mb-abrir": { const r = el.getBoundingClientRect(); if (ui.menu?.mb === el.dataset.m) { fecharMenu(); return; } abrirMenu(itensMenuTopo(el.dataset.m), r.left, r.bottom + 2, el, { mb: el.dataset.m }); return; }
    case "mb": { // item de menu do topo: fecha o menu e aciona a mesma ação, ancorada no botão do menu
      const ds = { ...el.dataset }, alvo = ui.menu?.alvo || document.body; fecharMenu(); const a = ds.a; delete ds.a; delete ds.act;
      if (a === "mb-nav") { if (ds.aba && ds.v === "lancamentos") (ui.lanc ||= { aba: "ferias", sel: [] }).aba = ds.aba; if (ds.aba && ds.v === "padroes") (ui.padrao ||= { aba: "impar", mes: mesDe(ui.dia), desde: ui.dia }).aba = ds.aba; location.hash = ds.v; if (ui.view === ds.v) render(); return; }
      if (a === "mb-cmd") { document.body.classList.add("cmd-aberto"); setTimeout(() => $("#cmd")?.focus(), 20); return; }
      if (a === "mb-senha") { abrirSenha(); return; }
      if (a === "mb-sair") { location.href = "/sair"; return; }
      if (a === "mb-restaurar") { if (confirm("Apagar os seus lançamentos neste navegador e restaurar o exemplo?")) { try { localStorage.removeItem(CHAVE); } catch { /* ignora */ } data = criarExemplo(); desfazer.length = 0; refazer.length = 0; render(); toast("Dados de exemplo restaurados"); } return; }
      if (a === "imprimir-folha") { imprimirFolha(); return; }
      if (a === "so-furos-t") { if (ui.view !== "quadro") { ui.view = "quadro"; history.pushState(null, "", "#quadro"); } ui.soFuros = !ui.soFuros; render(); return; }
      if (DO_QUADRO.has(a) && ui.view !== "quadro") { ui.view = "quadro"; ui.drawer = null; history.pushState(null, "", "#quadro"); render(); } // o menu é o mesmo em toda aba: leva ao quadro do mesmo dia
      const r = alvo.getBoundingClientRect(), b = document.createElement("button");
      b.dataset.act = a; Object.assign(b.dataset, ds); b.style.cssText = `position:fixed;left:${r.left}px;top:${r.bottom}px;width:1px;height:1px;opacity:0;pointer-events:none`;
      document.body.appendChild(b); b.click(); b.remove(); return;
    }
    case "mn-proxy": { const b = ui.proxies?.[Number(el.dataset.i)]; fecharMenu(); if (b?.isConnected) b.click(); return; }
    case "mn-busca-gm": { const gm = el.dataset.gm, alvo = ui.menu?.alvo || (el.isConnected && el.matches(".vh, .ver-t .chip") ? el : document.body); fecharMenu(); fecharEditor(); abrirPop("buscagm", alvo, { q: "", gm, fixo: !gm }); if (!gm) setTimeout(() => $("#bg-in")?.focus(), 30); return; }
    case "copiar-modelo": { ui.modeloCopiado = el.dataset.id; fecharMenu(); toast(`${postoPorId(el.dataset.id).nome} copiado como modelo. Botão direito numa seção → "Colar modelo aqui", ou use "+ Posto / viatura".`); return; }
    case "colar-modelo": { const alvo = ui.menu.alvo; fecharMenu(); abrirPop("novo", alvo, { secao: el.dataset.secao, modeloPosto: "copiar:" + ui.modeloCopiado }); $("#np-nome")?.focus(); return; }
    case "pad-vazios": { const set = (ui.padVazios ||= new Set()), id = el.dataset.secao; if (set.has(id)) set.delete(id); else set.add(id); render(); return; }
    case "posto-desativar": ui.pop.confirmarDesativar = true; desenharPop(); return;
    case "posto-desativar-ok": { const p = postoPorId(ui.pop.posto); fecharPop(); mudar(`${p.nome} desativado`, () => { p.ativo = false; }); return; }
    case "posto-reativar": { const p = postoPorId(el.dataset.posto); fecharPop(); mudar(`${p.nome} reativado`, () => { delete p.ativo; }); return; }
    case "posto-criar": {
      const sec = $("#np-secao")?.value || ui.pop.secao, nome = $("#np-nome").value.trim().toUpperCase();
      if (!nome) { toast("Digite o nome do posto ou viatura."); return; }
      const igual = data.postos.find((x) => x.ativo === false && !x.apagado && !x.so && !x.de && norm(x.nome) === norm(nome));
      if (igual && !$("#np-so")?.checked) {
        const lot = lotadosEm(igual.id, ui.padrao?.desde || ui.dia).length;
        if (confirm(`Já existe "${igual.nome}" excluída${lot ? ` (com ${lot} GM${lot === 1 ? "" : "s"} lotado${lot === 1 ? "" : "s"} nela)` : ""}.\n\nOK = reativar a antiga (recomendado: mantém a guarnição e o histórico)\nCancelar = criar uma nova mesmo assim`)) {
          fecharPop(); mudar(`${igual.nome} reativada`, () => { delete igual.ativo; }); return;
        }
      }
      const soPad = document.querySelector("input[name=np-pad]:checked")?.value || "", eqsPad = soPad ? equipesDoPadrao(soPad, ui.padrao?.mes || mesDe(ui.dia)) : null;
      const tipo = $("#np-tipo").value, nd = Number($("#np-dia")?.value) || 0, nn = Number($("#np-noite")?.value) || 0, sub = $("#np-sub")?.value.trim().toUpperCase() || "", so = $("#np-so")?.checked ? ui.dia : "";
      const mod = modeloDoPosto($("#np-modelo")?.value) || {};
      let reforco = null, dias = null;
      if ($("#np-ri")) {
        const ri = normHora($("#np-ri").value), rf = normHora($("#np-rf").value);
        if (!ri || !rf) { toast("Horário do reforço inválido. Ex.: 19:00 às 23:00"); return; }
        reforco = { ini: ri, fim: rf }; dias = [...document.querySelectorAll(".np-dias input:checked")].map((x) => Number(x.value)).sort();
        if (!dias.length) { toast("Marque pelo menos um dia da semana."); return; }
      }
      const nRef = Number($("#np-n")?.value) || 1;
      if (!reforco && $(".np-dias")) { dias = [...document.querySelectorAll(".np-dias input:checked")].map((x) => Number(x.value)).sort(); if (!dias.length) { toast("Marque pelo menos um dia da semana."); return; } }
      fecharPop();
      (ui.padVazios ||= new Set()).add(sec);
      mudar(`${nome} criado${so ? ` só para ${ddmm(so)}` : soPad ? ` só no padrão ${soPad === "impar" ? "ímpar" : "par"}` : reforco ? ` (reforço ${reforco.ini}–${reforco.fim})` : " nos dois padrões"}. Clique em "+ pôr GM" para escalar alguém.`, () => {
        const p = { id: "p" + novoId(), secao: sec, nome, vagas: reforco ? vagaDoReforco(reforco.ini, reforco.fim, nRef) : { t2: nd, t3: nd, t4: nn, t1: nn } };
        if (reforco) { p.reforco = reforco; if (dias.length < 7) p.dias = dias; if (mod.rondas) p.rondas = true; }
        if (!reforco && dias?.length && dias.length < 7) { p.dias = dias; if (!mod.obs) p.obs = dias.join() === "1,2,3,4,5" ? "SEG A SEX" : dias.map((d) => SEMANA[d].slice(0, 3)).join(", "); }
        if (mod.obs) p.obs = mod.obs;
        if (eqsPad?.length && !so) p.equipes = eqsPad;
        if (tipo !== "posto") p.tipo = tipo;
        if (sub) p.sub = sub;
        if (so) p.so = so;
        const ult = data.postos.map((x, i) => [x, i]).filter(([x]) => x.secao === sec).pop();
        data.postos.splice(ult ? ult[1] + 1 : data.postos.length, 0, p);
      });
      return;
    }
    case "secao-salvar": { const sec = data.secoes.find((x) => x.id === ui.pop.secao), nome = $("#sc-nome").value.trim().toUpperCase(), grupo = $("#sc-grupo")?.checked; if (!nome) { toast("O nome não pode ficar vazio."); return; } fecharPop(); mudar(`Seção ${nome} salva`, () => { sec.nome = nome; if (grupo) sec.grupamento = true; else delete sec.grupamento; }); return; }
    case "secao-mover": {
      const id = ui.pop.secao; fecharPop(); passoSecao(id, Number(el.dataset.d));
      return;
    }
    case "secao-nome": abrirEditorSecao(el, el.dataset.secao); return;
    case "mn-secao-nome": { const alvo = ui.menu.alvo, id = el.dataset.secao; fecharMenu(); abrirEditorSecao(alvo, id); return; }
    case "ord-sec": fecharMenu(); moverSecao(el.dataset.id, el.dataset.antes); return;
    case "ord-posto": fecharMenu(); moverPosto(el.dataset.id, el.dataset.sec, el.dataset.antes); return;
    case "mn-secao-mover": fecharMenu(); passoSecao(el.dataset.secao, Number(el.dataset.d)); return;
    case "secao-grupo": {
      const sec = data.secoes.find((x) => x.id === (el.dataset.secao || ui.pop?.secao));
      fecharMenu(); fecharPop();
      mudar(sec.grupamento ? `${sec.nome} não é mais grupamento` : `${sec.nome} destacada como grupamento`, () => { if (sec.grupamento) delete sec.grupamento; else sec.grupamento = true; });
      return;
    }
    case "secao-excluir": {
      const sec = data.secoes.find((x) => x.id === ui.pop.secao), destino = $("#sc-destino")?.value;
      fecharPop();
      mudar(`Seção ${sec.nome} excluída`, () => {
        if (destino) for (const p of data.postos) if (p.secao === sec.id) p.secao = destino;
        data.secoes = data.secoes.filter((x) => x !== sec);
      });
      return;
    }
    case "mn-estender": {
      const d = ui.menu.des; fecharMenu();
      const pf = parFixa(d);
      if (pf) { aplicarHorarioJunto(pf.normal, pf.he, valoresCartao(pf.normal).ini, el.dataset.fim); return; }
      aplicarHorario(d, valoresCartao(d).ini, el.dataset.fim); return;
    }
    case "mn-outro-horario": { const d = ui.menu.des, alvo = ui.menu.alvo; fecharMenu(); abrirEditor("hora", alvo.querySelector(".hr") || alvo, { des: d }); return; }
    case "mn-trecho": {
      const x = ui.desMap.get(el.dataset.des), alvo = ui.menu.alvo, a = el.dataset.a; fecharMenu(); if (!x) return;
      if (a === "hora") { abrirEditor("hora", alvo.querySelector?.(".hr") || alvo, { des: x }); return; }
      if (a === "semrec") { mudar(`${nomeGm(x.gm)}: HE recorrente suspensa em ${ddmm(ui.dia)}`, () => data.ocorrencias.push({ id: novoId(), tipo: "SEM_HE_REC", gm: x.gm, de: ui.dia })); return; }
      if (ehHeLancada(x)) { mudar(`${nomeExtra(x)} de ${nomeGm(x.gm)} ${fmtHm(x.ini)}–${fmtHm(x.fim)}: tirado`, () => { data.ocorrencias = data.ocorrencias.filter((o) => o.id !== x.origem); }); return; }
      const v = valoresCartao(x), [n0, n1] = x.alvo.split("-").map(Number), [i0, f0] = intervalo(v.ini, v.fim); // extensão: volta só esta ponta ao normal
      aplicarHorario(x, fmtHm(x.ini < n0 ? n0 : i0), fmtHm(x.fim > n1 ? n1 : f0)); return;
    }
    case "mn-sem-rec": { const d = ui.menu.des; fecharMenu(); mudar(`${nomeGm(d.gm)}: HE recorrente suspensa em ${ddmm(ui.dia)}`, () => data.ocorrencias.push({ id: novoId(), tipo: "SEM_HE_REC", gm: d.gm, de: ui.dia })); return; }
    case "ed-estender": { const inp = $("#ed-in"), f = parseFaixa(inp.value); if (f) { inp.value = `${f[0]}–${el.dataset.fim}`; atualizarDicaHora(); } inp.focus(); return; }
    case "secao-criar": {
      const nome = $("#ns-nome").value.trim().toUpperCase(), i = ui.pop.modo === "novo" ? data.secoes.length - 1 : data.secoes.findIndex((x) => x.id === ui.pop.secao), grupo = !!$("#ns-grupo")?.checked;
      if (!nome) { toast("Digite o nome da seção."); return; }
      fecharPop();
      mudar(`${grupo ? "Grupamento" : "Seção"} ${nome} criad${grupo ? "o" : "a"}. Use "+ posto/viatura" nela para pôr postos.`, () => data.secoes.splice(i + 1, 0, { id: "s" + novoId(), nome, ...(grupo ? { grupamento: true } : {}) }));
      return;
    }
    case "salvar-lotacao": {
      const g = gmPorId(ui.drawer.gm), desde = $("#lo-desde").value, posto = $("#lo-posto").value, hor = $("#lo-hor").value;
      if (!desde) { toast("Informe a data."); return; }
      const antes = vigente(g, somaDias(desde, -1));
      const lot = { posto, funcao: $("#lo-fn").value.trim(), segmentos: hor ? [{ ini: hor.slice(0, 5), fim: hor.slice(6), tipo: "normal" }] : g.lotacao.segmentos };
      mudar(`${g.nome}: nova lotação a partir de ${ddmm(desde)} (${postoPorId(posto).nome})`, () => {
        g.historico = [...(g.historico || []).filter((h) => h.ate < somaDias(desde, -1)), { ate: somaDias(desde, -1), equipe: antes.equipe, lotacao: antes.lotacao, dias: antes.dias }];
        g.equipe = $("#lo-eq").value; g.lotacao = lot;
        ui.drawer = null;
      });
      return;
    }
    case "pop-preset": $("#p-ini").value = el.dataset.ini; $("#p-fim").value = el.dataset.fim; previaHora(); return;
    case "pop-salvar-hora": {
      const d = ui.pop.des, ini = $("#p-ini").value, fim = $("#p-fim").value;
      if (!ini || !fim) { toast("Informe a entrada e a saída."); return; }
      const [a, b] = intervalo(ini, fim);
      fecharPop();
      if (ehHeLancada(d)) { mudar(`${nomeExtra(d)} de ${nomeGm(d.gm)}: ${ini}–${fim}`, () => { const o = data.ocorrencias.find((x) => x.id === d.origem); o.ini = ini; o.fim = fim; }); return; }
      const alvo = d.alvo || `${d.ini}-${d.fim}`, [a0, b0] = alvo.split("-").map(Number), quem = d.titular || d.gm;
      const atual = data.ocorrencias.find((o) => o.tipo === "HORARIO" && o.gm === quem && o.de === ui.dia && o.alvo === alvo);
      const extra = b - a - sobrepoe(a, b, a0, b0);
      mudar(`${nomeGm(d.gm)}: ${ini}–${fim}${extra > 0 ? ` (${fmtHoras(extra)} de hora extra)` : ""}`, () => {
        if (a === a0 && b === b0) { if (atual) data.ocorrencias = data.ocorrencias.filter((o) => o !== atual); }
        else if (atual) { atual.ini = ini; atual.fim = fim; }
        else data.ocorrencias.push({ id: novoId(), tipo: "HORARIO", gm: quem, de: ui.dia, alvo, ini, fim });
      });
      return;
    }
    case "pop-hora-reset": { const d = ui.pop.des; fecharPop(); mudar(`${nomeGm(d.gm)} voltou ao horário normal`, () => { data.ocorrencias = data.ocorrencias.filter((o) => o.id !== d.ajuste); }); return; }
    case "auto": { const n = Number(el.dataset.dias); ui.plano = planoSemOfertados(Array.from({ length: n }, (_, i) => somaDias(ui.dia, i))).map((x) => ({ ...x, ok: !!x.tipo })); render(); break; }
    case "plano-cancelar": ui.plano = null; render(); break;
    case "plano-aplicar": {
      const itens = ui.plano.filter((x) => x.ok && x.tipo);
      ui.plano = null;
      if (!itens.length) { render(); break; }
      mudar(`${itens.length} lançamentos feitos de uma vez`, () => { for (const x of itens) data.ocorrencias.push(x.tipo === "REMANEJ"
        ? { id: novoId(), tipo: "REMANEJ", gm: x.gm, de: x.dia, ate: x.dia, posto: x.posto, obs: "Preenchido automaticamente" }
        : { id: novoId(), tipo: "HE", gm: x.gm, de: x.dia, ini: fmtHm(x.ini), fim: fmtHm(x.fim), posto: x.posto, req: "" }); });
      break;
    }
    case "letra": { const on = document.documentElement.classList.toggle("letra-grande"); try { localStorage.setItem("escala-letra", on ? "1" : ""); } catch { /* ignora */ } el.setAttribute("aria-pressed", String(on)); if (ui.pop) desenharPop(); return; }
    case "pend-rem": fecharMenu(); mudar(`${nomeGm(el.dataset.gm)} remanejado para ${postoPorId(el.dataset.posto).nome} em ${ddmm(el.dataset.dia)}`, () => data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: el.dataset.gm, de: el.dataset.dia, ate: el.dataset.dia, posto: el.dataset.posto })); break;
    case "pend-he": fecharMenu(); mudar(`${el.dataset.nat === "bh" ? "BH+" : "HE"}: ${nomeGm(el.dataset.gm)} ${el.dataset.ini}–${el.dataset.fim} em ${postoPorId(el.dataset.posto).nome} (${ddmm(el.dataset.dia)})`, () => data.ocorrencias.push({ id: novoId(), tipo: el.dataset.nat === "bh" ? "BH_MAIS" : "HE", gm: el.dataset.gm, de: el.dataset.dia, ini: el.dataset.ini, fim: el.dataset.fim, posto: el.dataset.posto, req: el.dataset.req || "", ...(el.dataset.fn ? { funcao: el.dataset.fn } : {}) })); break;
    case "pn-dia": { ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); ui.plano = null; if (el.dataset.modo) ui.pnModo = el.dataset.modo; render();
      const pn = $(".pn-dia"); if (pn) { if (!semAnim()) pn.animate([{ opacity: 0.2, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" }); const r = pn.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * 0.6) pn.scrollIntoView({ behavior: semAnim() ? "auto" : "smooth", block: "start" }); } return; }
    case "pad-umgm": { const p = postoPorId(el.dataset.posto), v = !podeUmGm(p); fecharMenu(); mudar(v ? `${p.nome} pode andar com 1 GM` : `${p.nome}: sempre com 2 GMs`, () => { p.umGm = v; }); return; }
    case "mu-abrir": ui.drawer = { tipo: "mudou", dia: ui.dia }; render(); return;
    case "mu-copiar": { const t = mensagemGm(d.dia, el.dataset.gm); copiarTexto(t); (ui.msgDia ||= new Map()).set(`${d.dia}|${el.dataset.gm}`, t); render(); return; }
    case "dica-ok": ui.dicaOn = false; desenharDica(); return;
    case "dica-todas": gravarPref("escala-dicas", ""); ui.dicaK = null; render(); return;
    case "mes-folga": { const { gm, dia } = el.dataset; fecharMenu(); mudarComEfeito(`Folga de ${nomeGm(gm)} em ${ddmm(dia)}`, [dia], () => data.ocorrencias.push({ id: novoId(), tipo: "FOLGA", gm, de: dia })); return; }
    case "mes-ferias": { const { gm, dia, n } = el.dataset, ate = somaDias(dia, Number(n) - 1); fecharMenu(); mudarComEfeito(`Férias de ${nomeGm(gm)}: ${ddmm(dia)} a ${ddmm(ate)}`, Array.from({ length: Number(n) }, (_, i) => somaDias(dia, i)), () => data.ocorrencias.push({ id: novoId(), tipo: "FERIAS", gm, de: dia, ate })); return; }
    case "mes-tirar": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id); fecharMenu(); if (o) excluirOc(o); return; }
    case "mes-outro": { const { gm, dia, aba } = el.dataset; fecharMenu(); if (!["cursos", "dispensas"].includes(aba)) ui.dia = dia; /* o quadro continua no dia em que estava */ ui.filtroLanc.mes = mesDe(dia); ui.lanc = { aba, sel: [gm], de: dia }; ui.view = "lancamentos"; location.hash = "lancamentos"; render(); return; }
    case "mes-troca": fecharMenu(); ui.drawer = { tipo: "mtroca", gm: el.dataset.gm, dia: el.dataset.dia, q: "" }; render(); return;
    case "tq-por": d.b = el.dataset.gm; render(); return;
    case "tq-ok": { const v = $("#tq-v").value, req = $("#tq-req").value.trim(), par = novoId(), { gm, b, dia } = d; mudar(`Troca: ${nomeGm(b)} cobre ${nomeGm(gm)} em ${ddmm(dia)}${v ? ` e ${nomeGm(gm)} paga em ${ddmm(v)}` : ""}`, () => { data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm, substituto: b, de: dia, par, ...(req ? { req } : {}) }); if (v) data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm: b, substituto: gm, de: v, par, ...(req ? { req } : {}) }); if (req) { data.requerimentos ||= {}; data.requerimentos[req] ||= { tipo: "TROCA" }; } ui.drawer = null; }); return; }
    case "qd-pend": { const r = el.getBoundingClientRect(); abrirMenu(itensPendencias(), r.left, r.bottom + 2, el, { tit: ["Pendências do dia", "Toque para ver no quadro"] }); return; }
    case "qd-mais": { const r = el.getBoundingClientRect(); abrirMenu(itensMaisDia(), r.right - 260, r.bottom + 2, el, { tit: [tituloDia(ui.dia), ""] }); return; }
    case "qd-busca": document.body.classList.add("cmd-aberto"); $("#cmd").focus(); return;
    case "at-ir": irParaPonto(el.dataset.k); return;
    case "ps-abrir": abrirPasso(el.dataset.dia || ui.dia); return;
    case "ps-lista": d.lista = !d.lista; render(); return;
    case "ps-escolher": d.alt = Number(el.dataset.i); d.lista = false; render(); return;
    case "ps-ord": d.ord = el.dataset.m; render(); return;
    case "ps-todos": d.todos = true; render(); return;
    case "ps-pular": d.pulou.push(el.dataset.k); render(); return;
    case "ps-rever": d.pulou = []; render(); return;
    case "lt-abrir": abrirLote(el.dataset.q); return;
    case "lt-dia": for (const x of d.itens) if (x.dia === el.dataset.dia) x.ok = !!el.dataset.ok && !!x.tipo; render(); return;
    case "lt-trocar": { const x = d.itens[Number(el.dataset.i)], r = el.getBoundingClientRect(), ops = opcoesLote(d, x);
      abrirMenu([{ t: `${postoPorId(x.posto).nome} · ${ddmm(x.dia)}: quem cobre?`, act: "ed-nada", desab: true }, { sep: true }, ...ops.map((s) => ({ t: `${nomeGm(s.gm)} · ${fmtHoras(minHE(s.gm, x.dia))} no mês · ${s.motivo}${((f) => (f ? ` · férias ${txtFerias(f)}` : ""))(feriasNoMes(data, mesDe(x.dia)).get(s.gm))}`, act: "lt-por", d: { i: el.dataset.i, gm: s.gm, ini: String(s.ini), fim: String(s.fim) } })), ...(ops.length ? [] : [{ t: "Não há outra pessoa livre", act: "ed-nada", desab: true }])], r.left, r.bottom + 2, el, {}); return; }
    case "lt-por": { fecharMenu(); Object.assign(d.itens[Number(el.dataset.i)], { tipo: "HE", ok: true, gm: el.dataset.gm, ini: Number(el.dataset.ini), fim: Number(el.dataset.fim) }); render(); return; }
    case "lt-ofertar": aplicarLote(d, true); return;
    case "lt-lancar": aplicarLote(d, false); return;
    case "msgs-abrir": ui.drawer = { tipo: "msgs" }; render(); return;
    case "ms-copiar": { const l = ofertasPendentes().find(([g]) => g === el.dataset.gm); if (!l) return; const t = mensagemHE(...l); copiarTexto(t); (ui.msgCop ||= new Map()).set(l[0], t); render(); return; }
    case "inteira": ui.inteira = !modoInteira(); gravarPref("escala-inteira", ui.inteira ? "1" : ""); render(); scrollTo(0, 0); return;
    case "mapa-furos": ui.mapaFuros = el.dataset.m; render(); return;
    case "mini-abrir": ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); ui.plano = null; ui.drawer = { tipo: "mini", dia: ui.dia }; render(); return;
    case "mini-dia": d.dia = ui.dia = somaDias(d.dia, Number(el.dataset.n)); ui.mes = mesDe(ui.dia); d.furos = d.furos && panoramaDia(d.dia).falta > 0; render(); return;
    case "mini-so": d.furos = !d.furos; render(); return;
    case "hr-ord": { const f = ui.filtroMes, k = el.dataset.k; if (f.ordem === k) f.desc = !f.desc; else { f.ordem = k; f.desc = !["nome", "feita", "oferta"].includes(k); } ui.ordemHoras = null; render(); return; }
    case "hr-ver": ui.horasVer = el.dataset.m; try { localStorage.setItem("escala-horas", ui.horasVer); } catch { /* sem armazenamento */ } render(); return;
    case "hr-limpar": Object.assign(ui.filtroMes, { so: "", mais: "", equipe: "", q: "" }); render(); return;
    case "hr-so": ui.filtroMes.so = el.dataset.m; render(); return;
    case "hr-auto": { const { gm, dia } = el.dataset; fecharMenu(); mudar(`${nomeGm(gm)}, dia ${ddmm(dia)}: voltou ao automático`, () => gravarHoraDia(gm, dia, null)); return; }
    case "hr-gm": ui.horasVer = "dias"; ui.filtroMes = { ...ui.filtroMes, equipe: "", so: "", mais: "", q: nomeGm(el.dataset.gm) }; ui.drawer = null; ui.view = "mes"; location.hash = "mes"; render(); return;
    case "fr-menu": { const r = el.getBoundingClientRect(), fr = el.dataset.fr; const v = data.frota.find((x) => x.id === fr); abrirMenu(itensViatura(v), r.left, r.bottom + 2, el, { tit: [`Viatura ${v.prefixo}`, v.modelo || ""] }); return; }
    case "fr-ver": mostrarPosto(el.dataset.posto); return;
    case "dia-fin": { ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); if (el.dataset.reabrir) { const dia = ui.dia; mudar(`Escala de ${ddmm(dia)} reaberta`, () => { data.controle = (data.controle || []).filter((c) => !(c.dia === dia && c.tipo === "FECHADO")); }); } else abrirFinalizar(ui.dia); return; }
    case "vaga-quadro": limparBarra(); fecharPop(); ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); fecharMenu(); ui.soFuros = false; ui.view = ""; mostrarPosto(el.dataset.posto); return;
    case "fi-lancar": { const r = el.getBoundingClientRect(), gm = ui.gm, dia = mesDe(hojeBase()) === ui.mes ? hojeBase() : `${ui.mes}-01`, d = (aba) => ({ gm, dia, aba }); abrirMenu([{ t: "Férias…", act: "mes-outro", d: d("ferias") }, { t: "Folga…", act: "mes-outro", d: d("folgas") }, { t: "Atestado ou licença…", act: "mes-outro", d: d("atestados") }, { t: "Troca de serviço…", act: "mes-outro", d: d("trocas") }, { t: "Curso…", act: "mes-outro", d: d("cursos") }, { t: "Dispensa…", act: "mes-outro", d: d("dispensas") }], r.left, r.bottom + 2, el, {}); return; }
    case "dia-imprimir": ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); imprimirFolha(); return;
    case "oq-abre": $("#oque").classList.remove("dobrado"); return;
    case "oq-fechar": fecharEfeito(); return;
    case "oq-todos": ui.oque.todos = !ui.oque.todos; desenharEfeito(); return;
    case "oq-nao": ui.oque.pergs.splice(Number(el.dataset.i), 1); if (!ui.oque.pergs.length && !ui.oque.dias.length) fecharEfeito(); else desenharEfeito(); return;
    case "oq-sim": { const q = ui.oque, p = q.pergs[Number(el.dataset.i)], op = p.ops[Number(el.dataset.j)]; q.pergs = q.pergs.filter((x) => x !== p); q.respondendo = true; if (!mudar(op.msg, op.fn) && ui.oque) { q.pergs.unshift(p); q.respondendo = false; } return; }
    case "oq-dia": ui.drawer = { tipo: "mini", dia: el.dataset.dia }; ui.dia = el.dataset.dia; render(); return;
    case "oq-cobrir": { const { dia, posto, per } = el.dataset, x = semOferta(dia).find((y) => y.posto.id === posto && y.per === per); if (!x) { toast("Esta vaga já foi oferecida. Veja em Mensagens."); return; } ui.drawer = { tipo: "passo", dia, so: chaveVaga(x), cobrir: true, pulou: [], alt: 0, chave: "", total: 0, antes: new Set(data.ocorrencias.map((y) => y.id)) }; if (ui.oque) ui.oque.respondendo = "cobrir"; render(); return; }
    case "oc-mudar": fecharMenu(); ui.drawer = { tipo: "mudadia", id: el.dataset.id }; render(); return;
    case "oc-mudar-ok": {
      const o = data.ocorrencias.find((x) => x.id === d.id), dia = $("#md-dia")?.value, de = dia || $("#md-de")?.value, ate = dia || $("#md-ate")?.value;
      if (!o || !de || !ate) { toast("Escolha o dia."); return; } if (ate < de) { toast("A data final não pode ser antes da inicial."); return; }
      const hi = $("#md-ini")?.value, hf = $("#md-fim")?.value; if (o.tipo === "PARTE" && (!hi || !hf || hi === hf)) { toast("Confira o horário."); return; }
      const alvoPt = o.tipo === "PARTE" && impedeLancar({ ...o, de, ate, ini: hi, fim: hf }); if (alvoPt) { toast(`${alvoPt}.`); return; }
      ui.drawer = null; if (o.tipo === "PARTE") { mudar(`${nomeTipo(o)} de ${nomeGm(o.gm)}: ${de === ate ? ddmm(de) : `${ddmm(de)} a ${ddmm(ate)}`}, ${horaParte({ ini: hi, fim: hf })}`, () => { const x = data.ocorrencias.find((y) => y.id === o.id); if (x.de !== de) { delete x.junto; delete x.evento; } Object.assign(x, { de, ate, ini: hi, fim: hf }); }); render(); return; }
      mudar(`${TIPOS[o.tipo]} de ${nomeGm(o.gm)}: de ${perOc(o)} para ${de === ate ? ddmm(de) : `${ddmm(de)} a ${ddmm(ate)}`}`, () => { const x = data.ocorrencias.find((y) => y.id === o.id); if (x.origem && x.tipo === "FOLGA") x.eraDe ||= x.de; x.de = de; if (LONGOS.includes(x.tipo)) x.ate = ate; else delete x.ate; }); render(); return;
    }
    case "prox-vaga": { $("#toast").hidden = true; // a vaga aberta seguinte, na ordem da escala
      const l = [...document.querySelectorAll("table.quadro td[data-turno]")], i = l.findIndex((x) => x.dataset.posto === ui.ultVaga?.posto && x.dataset.turno === ui.ultVaga?.turno), tem = (x) => x.querySelector(":scope > .furo:not(.oferecida)");
      const f = l.slice(i + 1).find(tem) || l.find(tem); if (f) abrirFuro(f.dataset.posto, f.dataset.turno); return; }
    case "turno-furo": { const tu = el.dataset.turno; fecharMenu(); const f = [...document.querySelectorAll("table.quadro td[data-turno]")].find((x) => x.dataset.turno === tu && x.querySelector(".furo")); if (f) abrirFuro(f.dataset.posto, tu); return; }
    case "turno-copiar": copiarTexto(textoTurno(TURNOS.find((x) => x.id === el.dataset.turno))); return;
    case "gm-semhe": { const g = gmPorId(el.dataset.gm), n = !g.naoFazHE; mudar(n ? `${g.nome} não aparece mais nas sugestões de hora extra` : `${g.nome} volta a aparecer nas sugestões de hora extra`, () => { g.naoFazHE = n; }); return; }
    case "g2-dia": case "g2-passo": case "g2-turno": case "g2-cont": case "g2-lista": case "g2-abrir": case "g2-resp": case "g2-linha": case "g2-resto": case "g2-avulso-ok": case "g2-mat": case "g2-msg": case "g2-zap": case "g2-vtr-volta": case "g2-vtr-nova": case "g2-link": case "g2-link-novo": case "g2-copiar-link": case "g2-sempre": case "g2-sempre-todos": case "g2-area": case "g2-varea": case "g2-nunca": case "g2-pedidos": case "g2-ir": g2Clique(el); return;
    case "ver-modo": ui.verModo = el.dataset.v; render(); return;
    case "ver-per": ui.verPer = el.dataset.v; render(); return;
    case "cel-per": ui.celPer = el.dataset.p; render(); return;
    case "cab-abrir": if (!soVer()) abrirCabecalho(); return;
    case "cab-mais": lerCabecalho(d); d.linhas.push(""); render(); [...document.querySelectorAll(".cab-l input")].at(-1)?.focus(); return;
    case "cab-tirar": lerCabecalho(d); d.linhas.splice(Number(el.dataset.i), 1); render(); return;
    case "cab-bras-tirar": lerCabecalho(d); d.bras[el.dataset.k] = ""; render(); return;
    case "ir-insp": { // do lembrete direto para a tabela de inspetores, já na primeira casa que falta
      const d0 = el.dataset.dia; ui.drawer = null; ui.view = "padroes"; ui.padrao = { desde: ui.dia, ...ui.padrao, mes: mesDe(d0), aba: "inspetores" }; location.hash = "padroes"; render();
      setTimeout(() => { const c = $(`[data-insp-dia="${d0}"][data-insp-per="${data.inspetores?.[d0]?.dia ? "noite" : "dia"}"]`); c?.scrollIntoView({ block: "center" }); c?.focus(); c?.select(); }, 60);
      toast(`Escreva o inspetor de ${ddmm(d0)}.`); return;
    }
    case "cab-insp": ui.drawer = null; ui.view = "padroes"; (ui.padrao ||= { mes: mesDe(ui.dia), desde: ui.dia }).aba = "inspetores"; location.hash = "padroes"; render(); return;
    case "cab-salvar": { lerCabecalho(d); const ls = d.linhas.map((x) => x.trim()).filter(Boolean), rot = Object.fromEntries(Object.entries(d.rot).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim().replace(/:$/, "").toUpperCase()]));
      mudar("Cabeçalho da folha alterado", () => { Object.assign(data.config, { cabecalhoLinhas: ls, cabecalho: ls.join(" · "), inspetorChefe: d.chefe.trim().toUpperCase(), rotulosCab: rot, brasoes: { ...d.bras }, papel: d.papel }); ui.drawer = null; }); return; }
    case "pn-varios": ui.pnVarios = ui.pnVarios ? null : new Set(); ui.plano = null; render(); return;
    case "pn-marca": { const x = el.dataset.dia; ui.pnVarios.has(x) ? ui.pnVarios.delete(x) : ui.pnVarios.add(x); render(); document.querySelector(`.cal-d[data-dia="${x}"]`)?.focus({ preventScroll: true }); return; }
    case "pn-pega": for (const x of diasDoLote(el.dataset.q)) ui.pnVarios.add(x); render(); return;
    case "pn-montar": { const ds = diasDoLote("escolha"); if (ds.length === 1) { ui.pnVarios = null; abrirPasso(ds[0]); } else abrirLote("escolha"); return; }
    case "pn-modo": ui.pnVarios = null; ui.pnModo = el.dataset.m; ui.plano = null; render(); return;
    case "pn-mes": { const m = Number(el.dataset.n) > 0 ? mesSeguinte(mesDe(ui.dia)) : mesAnterior(mesDe(ui.dia)), hj = hojeBase(); ui.dia = mesDe(hj) === m ? hj : `${m}-01`; ui.mes = m; ui.plano = null; render(); return; }
    case "pn-antes": { const ab = antesAberto(); ui.pnAntes = !ab; if (ab && ui.dia < inicioSemana()) ui.dia = hojeBase(); render(); return; }
    case "vg-mais": { ui.proxies = []; const r = el.getBoundingClientRect(), v = itensVaga(el.closest("li"), el); abrirMenu(v.itens.filter((i) => ["pend-mais", "pend-semgm", "vaga-quadro"].includes(i.act)), r.right - 260, r.bottom + 2, el, { tit: v.tit }); return; }
    case "pn-todas": ui.pnTodas = ui.pnTodas === el.dataset.dia ? "" : el.dataset.dia; render(); return;
    case "pend-mais": { const k = el.dataset.k; ui.pendMais.has(k) ? ui.pendMais.delete(k) : ui.pendMais.add(k); render(); return; }
    case "pend-pergunta": {
      const x = el.dataset, r = el.getBoundingClientRect(), p = postoPorId(x.posto)?.nome;
      const txt = x.via === "rem" ? `Remanejar ${nomeGm(x.gm)} para ${p} em ${ddmm(x.dia)}?` : `${nomeGm(x.gm)} · ${p} ${x.ini}–${x.fim} (${ddmm(x.dia)})`;
      const dd = { dia: x.dia, posto: x.posto, gm: x.gm, ini: x.ini || "", fim: x.fim || "" };
      const turno = x.via === "rem" ? "" : TURNOS.find((t) => sobrepoe(...intervalo(x.ini, x.fim), t.ini, t.fim) > 0)?.id || "t2";
      abrirMenu(x.via === "rem" ? [{ t: txt, act: "ed-nada", desab: true }, { sep: true }, { t: "Sim, remanejar", act: "pend-rem", d: dd, padrao: true }, { t: "Cancelar", act: "dr-cancelar" }]
        : itensOferecer(dd, dd, [{ t: "Mudar o horário antes…", act: "pend-abrir", d: { dia: x.dia, posto: x.posto, turno } }]), r.left, r.bottom + 2, el, {});
      return;
    }
    case "pend-aceitar-pergunta": {
      const r = el.getBoundingClientRect(), d = el.dataset.dia;
      abrirMenu([{ t: `Lançar as ${el.dataset.n} sugestões de ${ddmm(d)}?`, act: "ed-nada", desab: true }, { sep: true }, { t: "Sim, lançar todas", act: "pend-aceitar-dia", d: { dia: d }, padrao: true }, { t: "Cancelar", act: "dr-cancelar" }], r.left, r.bottom + 2, el, {});
      return;
    }
    case "pend-aceitar-dia": {
      fecharMenu();
      const d = el.dataset.dia, plano = juntarPlano(planejarCobertura(data, [d])).filter((x) => x.tipo);
      mudar(`${plano.length} vaga${plano.length === 1 ? "" : "s"} de ${ddmm(d)} resolvida${plano.length === 1 ? "" : "s"}`, () => {
        for (const x of plano) data.ocorrencias.push(x.tipo === "REMANEJ" ? { id: novoId(), tipo: "REMANEJ", gm: x.gm, de: d, ate: d, posto: x.posto } : { id: novoId(), tipo: "HE", gm: x.gm, de: d, ini: fmtHm(x.ini), fim: fmtHm(x.fim), posto: x.posto, req: "" });
      });
      return;
    }
    case "so-furos": fecharMenu(); ui.soFuros = el.closest("#menu") ? !ui.soFuros : true; render(); return;
    case "lemb-todos": { const k = el.dataset.k, a = (ui.lembAberto ||= new Set()); a.has(k) ? a.delete(k) : a.add(k); render(); return; }
    case "ir-efetivo": ui.view = "padroes"; (ui.padrao ||= { aba: "efetivo", mes: mesDe(ui.dia), desde: ui.dia }).aba = "efetivo"; ui.efetivo = { busca: "", so: "sem" }; location.hash = "padroes"; render(); return;
    case "ir-insc": ui.insc = { p: el.dataset.p }; ui.view = "inscricoes"; location.hash = "inscricoes"; render(); return;
    case "ir-frota": ui.view = "frota"; location.hash = "frota"; render(); return;

    case "pend-abrir": fecharMenu(); ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); ui.view = "quadro"; location.hash = "quadro"; abrirFuro(el.dataset.posto, el.dataset.turno); break;
    case "ir-hoje": ui.dia = hojeBase(); ui.mes = mesDe(ui.dia); render(); break;
    case "cmd-ex": $("#cmd").value = el.dataset.txt; $("#cmd").focus(); previaComando(el.dataset.txt); return;
    case "cmd-lancar": lancarComando(); return;
    case "cmd-gm": $("#cmd").value = gmPorId(el.dataset.gm).nome; $("#cmd").focus(); $("#cmd-prev").hidden = false; previaComando($("#cmd").value); return;
    case "salvar-ajustes": {
      const teto = Number($("#aj-teto").value);
      if (!(teto > 0)) { toast("Informe um teto de HE válido."); break; }
      data.config.ancora = { data: $("#aj-data").value, equipes: [$("#aj-dia").value, $("#aj-noite").value] };
      data.config.tetoHE = teto;
      data._versao++; salvar(); render(); toast("Ajustes salvos. A escala foi recalculada.");
      break;
    }
    case "gm": ui.drawer = { tipo: "gm", gm: el.dataset.gm }; render(); break;
    case "gm-acao": d.acao = d.acao === el.dataset.acao ? "" : el.dataset.acao; render(); if (d.acao === "lotacao") previaHorarioFixo(); break;
    case "folga": case "bhcomp": { const nao = impedeLancar({ tipo: el.dataset.act === "folga" ? "FOLGA" : "BH_COMP", gm: d.gm, de: ui.dia }); if (nao) { toast(`${nao}.`); return; } }
      if (el.dataset.act === "folga") mudar(`Folga lançada para ${nomeGm(d.gm)}`, () => { data.ocorrencias.push({ id: novoId(), tipo: "FOLGA", gm: d.gm, de: ui.dia }); ui.drawer = null; });
      else mudar(`Compensação lançada para ${nomeGm(d.gm)}`, () => { data.ocorrencias.push({ id: novoId(), tipo: "BH_COMP", gm: d.gm, de: ui.dia }); ui.drawer = null; }); break;
    case "salvar-afast": {
      const tipo = $("#a-tipo").value, de = $("#a-de").value, ate = $("#a-ate").value || de, req = $("#a-req").value.trim();
      if (ate < de) { toast("A data final é anterior à inicial."); break; }
      const nao = impedeLancar({ tipo, gm: d.gm, de, ate }); if (nao) { toast(`${nao}.`); return; }
      mudar(`${TIPOS[tipo]} lançada para ${nomeGm(d.gm)}`, () => { data.ocorrencias.push({ id: novoId(), tipo, gm: d.gm, de, ate, req }); ui.drawer = null; });
      break;
    }
    case "salvar-troca": {
      const sub = $("#t-sub").value; if (!sub) { toast("Escolha quem assume o serviço."); $("#t-sub").focus(); return; }
      mudar(`${nomeGm(sub)} assume o serviço de ${nomeGm(d.gm)}`, () => { data.ocorrencias.push({ id: novoId(), tipo: "TROCA", gm: d.gm, substituto: sub, de: ui.dia, req: $("#t-req").value.trim() }); ui.drawer = null; });
      break;
    }
    case "salvar-remanej": {
      const posto = $("#r-posto").value; if (!posto) { toast("Escolha para qual posto."); $("#r-posto").focus(); return; }
      if (!postoAtivoEm(postoPorId(posto), $("#r-de").value)) { toast(`${postoPorId(posto).nome} não está ativo nesse dia. Escolha outro posto.`); return; }
      const rDe = $("#r-de").value, rAte = $("#r-ate").value || rDe, rFn = $("#r-fn").value.trim(); if (rAte < rDe) { toast("A data final é anterior à inicial."); return; }
      // hora extra tem o posto no próprio lançamento: muda nele (o remanejamento só mexe no serviço normal)
      const hes = data.ocorrencias.filter((o) => ["HE", "BH_MAIS"].includes(o.tipo) && o.gm === d.gm && o.de >= rDe && o.de <= rAte && (d.he ? o.id === d.he : true)), normal = calcularDia(data, ui.dia).designacoes.some((x) => x.gm === d.gm && !ehHeLancada(x));
      if (hes.length && (d.he || !normal)) { mudar(`${hes[0].tipo === "HE" ? "Hora extra" : "Banco de horas"} de ${nomeGm(d.gm)} em ${postoPorId(posto).nome}`, () => { for (const o of hes) { o.posto = posto; if (rFn) o.funcao = rFn; else delete o.funcao; } ui.drawer = null; }); return; }
      mudar(`${nomeGm(d.gm)} remanejado para ${postoPorId(posto).nome}`, () => { data.ocorrencias.push({ id: novoId(), tipo: "REMANEJ", gm: d.gm, posto, funcao: $("#r-fn").value.trim(), de: $("#r-de").value, ate: $("#r-ate").value || $("#r-de").value }); ui.drawer = null; });
      break;
    }
    case "pre-apagar": ui.confirmar = el.dataset.id; render(); break;
    case "apagar": { const o = data.ocorrencias.find((x) => x.id === el.dataset.id); if (o) excluirOc(o); break; }
    case "abrir-ficha": limparBarra(); fecharEditor(); fecharPop(); ui.gm = el.dataset.gm; ui.mes = mesDe(ui.dia); ui.view = "ficha"; ui.drawer = null; location.hash = "ficha"; render(); window.scrollTo(0, 0); break;
    case "folha-dia": ui.dia = el.dataset.dia; ui.mes = mesDe(ui.dia); render(); break;
    case "ir-dia": ui.dia = el.dataset.dia; ui.view = "quadro"; location.hash = "quadro"; render(); break;
    case "fechar": ui.drawer = null; render(); break;
    case "fin-abrir": abrirFinalizar(ui.dia); return;
    case "fin-ok": {
      const d = ui.drawer, fora = new Set(d.fora || []);
      const min = d.dias.flatMap((dia) => heDoDia(data, dia)).filter((h) => !fora.has(h.id)).reduce((t, h) => t + h.min, 0);
      mudar(`${d.dias.length === 1 ? `Escala de ${ddmm(d.dias[0])} finalizada` : `${d.dias.length} dias finalizados`}: ${fmtHoras(min)} de hora extra`, () => { finalizar(d.dias, fora); ui.drawer = null; });
      return;
    }
    case "tr-editar": if (ui.drawer) { ui.drawer = null; render(); } pedirEdicao(); return;
    case "tr-trancar": liberados.delete(ui.dia); render(); toast(`Escala de ${ddmm(ui.dia)} trancada de novo`); return;
    case "fin-reabrir": {
      const dia = ui.dia;
      mudar(`Escala de ${ddmm(dia)} reaberta`, () => { data.controle = (data.controle || []).filter((c) => !(c.dia === dia && c.tipo === "FECHADO")); });
      return;
    }
    case "srv-exemplo": {
      el.disabled = true; el.textContent = "Carregando…";
      const est = criarExemplo(); delete est._versao;
      api("/api/importar", { method: "POST", body: JSON.stringify({ estado: est }) })
        .then(({ status, corpo }) => { if (status !== 200) throw new Error(corpo.erro); return carregarDoServidor(); })
        .then(() => toast("Dados de exemplo carregados"))
        .catch((e) => { el.disabled = false; el.textContent = "Começar com dados de exemplo"; toast("Não deu certo: " + (e.message || "erro")); });
      return;
    }
    case "desfazer": voltarNoTempo(desfazer, refazer, "Desfeito"); break;
    case "refazer": voltarNoTempo(refazer, desfazer, "Refeito"); break;
    case "imprimir": window.print(); break;
    case "imprimir-folha": imprimirFolha(); return;
    case "restaurar": ui.confirmar = "restaurar"; $("#restaurar").outerHTML = `<button id="restaurar" class="btn perigo" data-act="restaurar-ok">Apagar meus lançamentos e restaurar</button>`; return;
    case "restaurar-ok": try { localStorage.removeItem(CHAVE); } catch { /* ignora */ } data = criarExemplo(); desfazer.length = 0; refazer.length = 0; $("#restaurar").outerHTML = `<button id="restaurar" class="link" data-act="restaurar">Restaurar exemplo</button>`; render(); toast("Dados de exemplo restaurados"); break;
    case "lancar": {
      const t = ui.form.tipo, v = (id) => $(id)?.value?.trim() || "";
      const o = { id: novoId(), tipo: t, de: v("#l-de"), req: v("#l-req"), obs: v("#l-obs") };
      if (t !== "FA") { o.gm = acharGmPorNome(v("#l-gm"))?.id; if (!v("#l-gm") || !o.gm) { toast(v("#l-gm") ? `Não achei "${v("#l-gm")}". Escolha o nome na lista.` : "Escolha o GM."); $("#l-gm").focus(); return; } }
      if (["FERIAS", "LICENCA", "ATESTADO", "CURSO", "REMANEJ", "FA"].includes(t)) o.ate = v("#l-ate") || o.de;
      if (["HE", "BH_MAIS", "REMANEJ", "FA"].includes(t)) { o.posto = v("#l-posto"); if (!o.posto) { toast(t === "FA" ? "Escolha a viatura." : "Escolha o posto."); $("#l-posto").focus(); return; } }
      if (t === "HE" || t === "BH_MAIS") { o.ini = v("#l-ini"); o.fim = v("#l-fim"); if (!o.ini || !o.fim) { toast("Informe início e fim."); return; } }
      if (t === "TROCA") { o.substituto = acharGmPorNome(v("#l-sub"))?.id; if (!v("#l-sub") || !o.substituto || o.substituto === o.gm) { toast(o.substituto === o.gm ? "Quem cobre precisa ser outro GM." : "Escolha quem cobre."); $("#l-sub").focus(); return; } }
      if (!o.de) { toast("Informe a data."); return; }
      if (o.ate && o.ate < o.de) { toast("A data final é anterior à inicial."); return; }
      const nao = impedeLancar(o); if (nao) { toast(`${nao}. Nada foi lançado.`); return; }
      mudar(`${TIPOS[t]} lançado${o.gm ? " para " + nomeGm(o.gm) : ""}`, () => { data.ocorrencias.push(o); ui.form = { tipo: t }; ui.filtroLanc.mes = mesDe(o.de); });
      break;
    }
  }
});
document.addEventListener("input", (e) => { const qid = e.target.id; if (!["tq-q", "lc-q"].includes(qid) || !ui.drawer) return; ui.drawer.q = e.target.value; const c = e.target.selectionStart; render(); const n = document.getElementById(qid); n?.focus(); try { n?.setSelectionRange(c, c); } catch { /* ignora */ } });
document.addEventListener("change", (e) => {
  const id = e.target.id, v = e.target.value;
  if (e.target.dataset.g2v) { g2Fazer([{ a: "vtr", id: e.target.dataset.g2v, slot: v }]); return; }
  if (e.target.dataset.g2vt) { g2MudaVtr(e.target); return; }
  if (e.target.dataset.g2obs) { g2Fazer([{ a: "mat", id: e.target.dataset.g2obs, mat: g2.linhas[e.target.dataset.g2obs]?.mat || [], obs: v }], "", true); return; }
  if (id === "g2-prazo") { const dia = g2Dia(), t = e.target.dataset.v; g2Fazer([{ a: "prazo", min: Number(v) }, ...(g2ModoLink(g2.linhas, dia, t) ? [{ a: "pedidos", dia, turno: t, modo: "" }] : [])], `Pronto. Os GMs podem pedir até ${G2_PRAZOS.find(([m]) => m === Number(v))[1]}. Vale todos os dias.`); return; }
  if (somenteLeitura() && !["q-dia", "aj-perfil"].includes(id) && !(editaFrota() && e.target.matches(".fr-in, #fr-busca"))) return;
  if (id === "np-modelo" && ui.pop) { const nome = $("#np-nome")?.value || "", sec = $("#np-secao")?.value; ui.pop.modeloPosto = v; if (sec && ui.pop.modo === "novo") ui.pop.secao = sec; desenharPop(); const n = $("#np-nome"); if (n) { n.value = nome; n.focus(); } return; }
  if (id === "pad-desde" && v) { ui.padrao.desde = v; ui.padrao.mes = mesDe(v); render(); return; }
  if (e.target.closest?.(".form-hf")) { previaHorarioFixo(); return; }
  if (["lg-de", "lg-ate", "pt-ini", "pt-fim"].includes(id) && $("#pt-bloco")) {
    if (id.startsWith("pt-")) ptEstado()[id.slice(3)] = v;
    else { if (id === "lg-de" && v) { ui.lanc.de = v; if ($("#lg-ate") && $("#lg-ate").value < v) $("#lg-ate").value = v; } if (ui.lanc.pt) ui.lanc.pt.noite = null; }
    redesenharParte(); return;
  }
  if (e.target.classList?.contains("lg-data")) {
    const o = data.ocorrencias.find((x) => x.id === e.target.dataset.oc), campo = e.target.dataset.campo;
    if (!o || !v) return;
    const de = campo === "de" ? v : o.de, ate = campo === "ate" ? v : o.ate || o.de;
    if (ate < de) { toast("A data final não pode ser antes da inicial."); render(); return; }
    if (de === o.de && ate === (o.ate || o.de)) return;
    mudar(`${TIPOS[o.tipo]} de ${nomeGm(o.gm)}: ${ddmm(de)} a ${ddmm(ate)}`, () => { o.de = de; o.ate = ate; });
    return;
  }
  if (e.target.id === "fg-arq") {
    const f = e.target.files?.[0]; if (!f) return;
    f.text().then((txt) => { const r = lerCsvFolgas(txt); if (!r || !r.linhas.length) { toast("Não reconheci o arquivo. Use o CSV exportado pelo Sistema de Folgas."); return; } ui.lanc.import = r; render(); });
    return;
  }
  if (["tr-a", "tr-b", "tr-dia1", "tr-dia2", "tr-req", "tr-volta"].includes(e.target.id)) {
    const t = (ui.lanc.troca ||= {});
    t.a = acharGmPorNome($("#tr-a").value)?.id; t.b = acharGmPorNome($("#tr-b").value)?.id; t.dia1 = $("#tr-dia1").value; t.dia2 = $("#tr-dia2")?.value; t.req = $("#tr-req").value; t.volta = $("#tr-volta").checked;
    $("#tr-volta-campos").hidden = !t.volta; $("#tr-chk1").textContent = checarTroca(t.a, t.b, t.dia1); $("#tr-chk2").textContent = checarTroca(t.b, t.a, t.dia2);
    return;
  }
  if (e.target.dataset?.imp) { ui.lanc.import.linhas[Number(e.target.dataset.imp)].gm = v; render(); return; }
  if (e.target.id === "lg-gm" && v.trim()) { const g = data.gms.find((x) => norm(x.nome) === norm(v.trim())); if (g && !ui.lanc.sel.includes(g.id)) ui.lanc.sel.push(g.id); if (g) { e.target.value = ""; redesenharSel(); e.target.focus(); } return; }
  if (e.target.dataset?.fr && e.target.dataset.campo) {
    const x = data.frota.find((y) => y.id === e.target.dataset.fr), campo = e.target.dataset.campo, val = v.replace(/\s*\n\s*/g, " ").trim();
    if (!x || (x[campo] || "") === val) return;
    mudar(`Viatura ${x.prefixo || val}: ${campo} atualizado`, () => { x[campo] = val; });
    return;
  }
  if (e.target.dataset?.habNome) { habRenomear(e.target.dataset.habNome, v); return; }
  if (e.target.dataset?.hbk) { const s = new Set(ui.drawer.sel), k = e.target.dataset.hbk; if (e.target.checked) s.add(k); else s.delete(k); ui.drawer.sel = [...s]; $("[data-act=hab-salvar]").textContent = habBotao(ui.drawer); return; }
  if (e.target.dataset?.ef) {
    const g = gmPorId(e.target.dataset.ef), campo = e.target.dataset.campo, desde = ui.padrao.desde, v0 = vigente(g, desde);
    if (campo === "equipe") { mudarLotacao(g, { equipe: v || undefined, lotacao: v0.lotacao }, desde, `${g.nome}: ${v ? rotuloEquipe(equipe(v), desde) : "sem escala"} a partir de ${ddmm(desde)}`); return; }
    if (campo === "posto") { mudarLotacao(g, { equipe: v0.equipe, lotacao: { ...(v0.lotacao || { segmentos: [{ ini: "07:00", fim: "19:00" }] }), posto: v || "" } }, desde, `${g.nome}: ${v ? postoPorId(v).nome : "sem posto"} a partir de ${ddmm(desde)}`); return; }
    if (campo === "funcao") { mudarLotacao(g, { equipe: v0.equipe, lotacao: { ...v0.lotacao, funcao: v } }, desde, `${g.nome}: ${v || "sem função"} a partir de ${ddmm(desde)}`); return; }
    mudar(`${g.nome}: ${campo === "cnh" ? "CNH" : "observação"} atualizado`, () => {
      if (v.trim()) g[campo] = v.trim(); else delete g[campo];
    });
    return;
  }
  if (e.target.dataset?.inspDia) {
    const dia = e.target.dataset.inspDia, per = e.target.dataset.inspPer, nome = v.trim().toUpperCase();
    mudar(`Inspetor ${per === "dia" ? "do dia" : "da noite"} em ${ddmm(dia)}: ${nome || "da equipe"}`, () => {
      data.inspetores ||= {};
      if (nome) (data.inspetores[dia] ||= {})[per] = nome; else if (data.inspetores[dia]) { delete data.inspetores[dia][per]; if (!Object.keys(data.inspetores[dia]).length) delete data.inspetores[dia]; }
      const eqs = data.equipes.filter((x) => x.periodo === per).map((x) => x.id);
      data.ocorrencias = data.ocorrencias.filter((o) => !(o.tipo === "INSPETOR" && o.de === dia && eqs.includes(o.equipe)));
    });
    return;
  }
  if (id === "ed-ordem") { ui.edOrdem = v; ed.sel = 0; atualizarLista(); $("#ed-in")?.focus(); return; }
  if (id === "ed-sem-of") { ui.edSemOfertados = e.target.checked; ed.sel = 0; atualizarLista(); $("#ed-in")?.focus(); return; }
  if (id === "op-frota") { const x = data.frota.find((y) => String(y.prefixo) === v), moto = ehMoto(x?.modelo); if (x) porNaOperacao(`${moto ? "MT" : "VTR"} ${v}`, moto ? "moto" : "vtr"); return; }
  if (["op-de", "op-ate", "op-ini", "op-fim"].includes(id)) { const d = ui.drawer; if (id === "op-de" && d.f.ate < v) $("#op-ate").value = d.f.ate = v; // o período acompanha o dia
    d.eq.forEach((n) => { if (n.id) return; const u = usoDaViatura(numeroDe(n.nome), d.f, d.secao); Object.assign(n, { uso: u?.posto?.nome || "", usoPosto: u?.posto?.id || "", op: u?.op || "" }); });
    $("#op-eqs").innerHTML = equipesOp(d); $("#op-frota").innerHTML = frotaOp(d); return; }
  if (e.target.dataset?.oplevar) { ui.drawer.eq[Number(e.target.dataset.oplevar)].levar = e.target.checked; return; }
  if (e.target.dataset?.opp) { const x = ui.drawer.precisa[Number(e.target.dataset.opp)]; if (e.target.dataset.c === "n") x.n = Math.max(1, Number(v) || 1); else x.hab = v; return; }
  if (e.target.dataset?.opn) { ui.drawer.eq[Number(e.target.dataset.opn)].n = Math.max(1, Number(v) || 1); return; }
  if (e.target.dataset?.rst) {
    const f = new Set(ui.drawer.fora || []); if (e.target.checked) f.delete(e.target.dataset.rst); else f.add(e.target.dataset.rst); ui.drawer.fora = [...f];
    const n = document.querySelectorAll("[data-rst]:checked").length; $("[data-act=rst-ok]").textContent = `Desfazer ${n} alteraç${n === 1 ? "ão" : "ões"}`; return;
  }
  if (e.target.dataset?.lt) { ui.drawer.itens[Number(e.target.dataset.lt)].ok = e.target.checked; render(); return; }
  if (e.target.dataset?.fin) { // confirmação da finalização: marca/desmarca sem redesenhar
    const fora = new Set(ui.drawer.fora); if (e.target.checked) fora.delete(e.target.dataset.fin); else fora.add(e.target.dataset.fin); ui.drawer.fora = [...fora];
    const min = [...document.querySelectorAll("[data-fin]:checked")].reduce((t, x) => t + Number(x.dataset.min), 0);
    $("#fin-ok").textContent = `Finalizar com ${fmtHoras(min)} de hora extra`; return;
  }
  if (e.target.dataset.cabBras) {
    const k0 = e.target.dataset.cabBras;
    const f = e.target.files?.[0];
    if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { // reduz para no máximo 240 px de altura, para a folha carregar rápido
      const k = Math.min(1, 240 / img.height), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      if (ui.drawer?.tipo !== "cabec") return;
      lerCabecalho(ui.drawer); ui.drawer.bras[k0] = c.toDataURL("image/png"); render();
    };
    img.src = url;
    return;
  }
  if (e.target.classList.contains("plano-ck")) { ui.plano[Number(e.target.dataset.i)].ok = e.target.checked; const n = ui.plano.filter((x) => x.ok && x.tipo).length; const b = $("[data-act=plano-aplicar]"); if (b) b.textContent = `Confirmar ${n} ${n === 1 ? "lançamento" : "lançamentos"}`; return; }
  if (["p-ini", "p-fim", "c-req", "c-req-tipo"].includes(id)) { previaHora(); return; }
  if (id === "q-dia" && v) { ui.dia = v; ui.mes = mesDe(v); ui.drawer = null; render(); }

  else if (id === "f-ini" || id === "f-fim") { ui.drawer[id === "f-ini" ? "ini" : "fim"] = v; ui.drawer.req = $("#f-req").value; render(); }
  else if (id === "f-req") ui.drawer.req = v;
  else if (id === "l-tipo") { ui.form = { tipo: v }; render(); }
  else if (id === "lf-tipo") { ui.filtroLanc.tipo = v; render(); }
  else if (id === "m-mais") { ui.filtroMes.mais = v; render(); }
  else if (id === "m-ord") { if (v) { ui.filtroMes.ordem = v.replace("-", ""); ui.filtroMes.desc = v.endsWith("-"); ui.ordemHoras = null; render(); } }
  else if (id === "m-eq") { ui.filtroMes.equipe = v; render(); }
  else if (id === "fi-gm") { const q = norm(v.trim()), x = q && (data.gms.find((g) => norm(g.nome) === q) || (data.gms.filter((g) => norm(g.nome).startsWith(q)).length === 1 && data.gms.find((g) => norm(g.nome).startsWith(q)))); if (x) { ui.gm = x.id; render(); } else { if (q) toast("Não achei esse nome. Escolha um da lista."); e.target.value = e.target.dataset.nome; } }
  else if (id === "fi-semhe") { const g = gmPorId(ui.gm); g.naoFazHE = e.target.checked; data._versao++; salvar(); render(); toast(g.naoFazHE ? `${g.nome} não aparece mais nas sugestões de HE` : `${g.nome} volta às sugestões de HE`); }
});
// na ficha, tocar no nome limpa o campo para a lista mostrar todo mundo; sair sem escolher devolve o nome
document.addEventListener("focusin", (e) => { if (e.target.id === "fi-gm") { e.target.placeholder = e.target.dataset.nome; e.target.value = ""; } });
document.addEventListener("focusout", (e) => { if (e.target.id === "fi-gm" && !e.target.value.trim()) e.target.value = e.target.dataset.nome; });
document.addEventListener("input", (e) => {
  if (e.target.id === "fi-gm") { const x = data.gms.find((g) => g.nome === e.target.value); if (x && e.inputType !== "insertText") { ui.gm = x.id; render(); } return; }
  if (e.target.id === "cmd") { $("#cmd-prev").hidden = false; previaComando(e.target.value); return; }
  if (["p-ini", "p-fim", "c-req"].includes(e.target.id)) { previaHora(); return; }
  if (e.target.id === "p-busca") { const q = norm(e.target.value.trim()); document.querySelectorAll("#p-lista li").forEach((li, i) => { li.hidden = q ? !li.dataset.nome.includes(q) : i >= 6; }); return; }
  if (e.target.id === "m-busca") ui.filtroMes.q = e.target.value;
  const map = { "f-busca": ".sug li", "m-busca": "table.hx tbody tr", "lf-busca": "table.lanc tbody tr" };
  const sel = map[e.target.id];
  if (!sel) return;
  const q = norm(e.target.value.trim()); // sem acento e sem maiúscula: "goncalves" acha GONÇALVES
  document.querySelectorAll(sel).forEach((el) => { if (el.dataset.nome == null) return; el.hidden = q ? !norm(el.dataset.nome).includes(q) : el.classList.contains("mais"); });
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "cmd" && e.key === "Enter") { e.preventDefault(); lancarComando(); return; }
  if (e.target.id === "cmd" && (e.key === "ArrowDown" || e.key === "ArrowUp")) { // setas escolhem a pessoa na lista
    const bs = [...document.querySelectorAll(".cmd-gms .pessoa")]; if (!bs.length) return;
    e.preventDefault(); const i = bs.findIndex((b) => b.classList.contains("sel")), n = (i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length; bs.forEach((b, k) => b.classList.toggle("sel", k === n)); bs[n].scrollIntoView({ block: "nearest" }); return;
  }
  if (e.target.id === "cmd" && e.key === "Escape") { e.target.blur(); return; }
  if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); $("#cmd").focus(); return; }
  if (e.key === "Escape" && ui.colando && $("#menu").hidden && !ed.modo) { pararColar(); return; }
  if (e.key === "Escape" && ui.pop) { fecharPop(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f" && ["quadro", "padroes"].includes(ui.view) && ui.pop?.modo !== "buscagm") {
    e.preventDefault(); fecharMenu(); abrirPop("buscagm", $("[data-act=busca-gm]") || document.body, { q: "", fixo: true }); setTimeout(() => $("#bg-in")?.focus(), 30); return; // Ctrl+F de novo = busca normal do navegador
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); $("#btn-desfazer").click(); return; }
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z")) && refazer.length && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); fecharMenu(); voltarNoTempo(refazer, desfazer, "Refeito"); return; }
  if (e.key === "Enter" && e.target.id === "bg-in") { const b = $("#bg-res button"); if (b) { e.preventDefault(); b.click(); } return; }
  if (e.key === "Enter" && ui.pop?.modo === "card" && /p-ini|p-fim|c-req|c-obs/.test(e.target.id)) { $("[data-act=card-salvar]").click(); return; }
  if (e.key === "Enter" && ui.pop?.modo === "insp" && e.target.id === "in-nome") { $("[data-act=insp-salvar]").click(); return; }
  if (e.key === "Escape" && ui.drawer) { ui.drawer = null; render(); }
});
document.addEventListener("focusin", (e) => { if (e.target.id === "cmd") { $("#cmd-prev").hidden = false; previaComando(e.target.value); } });
document.addEventListener("focusout", (e) => { if (e.target.id === "cmd") setTimeout(() => { if (!document.querySelector(".cmd")?.contains(document.activeElement)) $("#cmd-prev").hidden = true; }, 150); });
$("#veu").addEventListener("click", () => { ui.drawer = null; render(); });
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (VIEWS.includes(h) && h !== ui.view) { fecharMenu(); fecharPop(); ui.view = h; ui.drawer = null; render(); } });

// App aberto de um dia para o outro: "hoje" anda sozinho. Os outros perfis passam para a folha nova às 7h, na rendição;
// quem monta a escala só muda de dia se a tela está parada há 10 minutos (nunca no meio de um trabalho).
let diaAuto = hojeBase(), ultimoToque = Date.now();
for (const ev of ["pointerdown", "keydown"]) document.addEventListener(ev, () => { ultimoToque = Date.now(); }, { passive: true, capture: true });
function conferirVirada() {
  if (SERVIDOR && !ui.pronto) return;
  const novo = dataDeHoje(), virou = novo !== hojeReal; if (virou) { hojeReal = novo; limparCache(); }
  const ontem = somaDias(hojeBase(), -1), alvo = somenteLeitura() && new Date().getHours() < 7 && diaFinalizado(data, ontem) ? ontem : hojeBase();
  if (alvo === diaAuto && !virou) return;
  const livre = !telaOcupada() && !ui.drawer && !ui.pop;
  if (ui.dia !== diaAuto) diaAuto = alvo; // está olhando outro dia de propósito: fica
  else if (alvo !== diaAuto && livre && (somenteLeitura() || Date.now() - ultimoToque > 600e3)) {
    if (ui.mes === mesDe(ui.dia)) ui.mes = mesDe(alvo); if (ui.filtroLanc.mes === mesDe(ui.dia)) ui.filtroLanc.mes = mesDe(alvo);
    ui.dia = diaAuto = alvo; ui.celPer = null; render(); toast(`Agora vale a escala de ${SEMANA[diaSemana(alvo)].toLowerCase()} ${ddmm(alvo)}.`); return;
  }
  if (virou && livre) render();
}
setInterval(conferirVirada, 30000); document.addEventListener("visibilitychange", () => { if (!document.hidden) conferirVirada(); });
window.addEventListener("scroll", posicionarPop, { passive: true });
document.addEventListener("scroll", (e) => { if (ui.pop && !celular() && e.target !== document && !e.target.closest?.("#pop")) fecharPop(); }, { passive: true, capture: true });
window.addEventListener("resize", () => { if (ui.pop) desenharPop(); });
try { if (localStorage.getItem("escala-letra")) { document.documentElement.classList.add("letra-grande"); $("#btn-letra")?.setAttribute("aria-pressed", "true"); } } catch { /* ignora */ }
void hm; void trabalhaNoDia; void resumoMes; void norm;
window.addEventListener("beforeunload", (e) => { if (SERVIDOR && ui.pronto && !ui.vazio && (srv.enviando || diferenca().length)) { e.preventDefault(); e.returnValue = ""; } });
render();
if (SERVIDOR) iniciarServidor();

// Passar o mouse num GM destaca ele nas outras colunas (dia inteiro, HE em outro posto…)
if (typeof document !== "undefined") document.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse" || arr.ativo) return;
  const c = e.target.closest?.("table.quadro button.chip[data-des]"), gm = c && ui.desMap?.get(c.dataset.des)?.gm; if (gm === onde.gm) return; onde.gm = gm;
  document.querySelectorAll(".mesmo-gm").forEach((x) => x.classList.remove("mesmo-gm")); if (!gm) return;
  const l = [...document.querySelectorAll("table.quadro button.chip[data-des]")].filter((x) => ui.desMap.get(x.dataset.des)?.gm === gm); if (l.length > 1) l.forEach((x) => x.classList.add("mesmo-gm"));
});

// ao voltar para o formulário ou a lista, o aviso do que mudou encolhe para uma linha
if (typeof document !== "undefined") for (const ev of ["pointerdown", "focusin"]) document.addEventListener(ev, (e) => { const q = $("#oque"); if (q && !q.hidden && e.target.closest?.("#main") && !(ev === "focusin" && onde.mudando)) q.classList.add("dobrado"); });
