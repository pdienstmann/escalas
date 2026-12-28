// Inscrições: a escalante abre uma página com dias, horários e locais; o GM entra pelo link e se inscreve.
// A inscrição É um lançamento de HE (ou BH+) na escala, com { insc: { p: página, v: vaga, em } }: não há duas listas para combinar.
// Regras puras, usadas pelo servidor (que decide) e pela tela.
import { calcularDia, controleMes, intervalo, fmtHm, fmtHoras, somaDias, sobrepoe, mesDe, diaSemana, parseData, diaFinalizado, afastamentoNoDia, foraDoQuadro, podeCobrir, gmDoGrupo, TURNOS } from "./engine.js";

export const INSC_REGRAS = { abre: "", fecha: "", cancela: 5, cancelaUn: "dias", antecede: 2, maxPessoa: 0, umPorDia: true, teto: true, maxSeguidas: 18, grupo: "", nat: "he", nomes: true };
export const inscRegras = (p) => ({ ...INSC_REGRAS, ...(p.regras || {}) });
const MIN = 60000, SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const inscDia = (d) => `${SEM[diaSemana(d)]} ${dm(d)}`;
const local = (txt) => (txt ? Date.parse(`${txt.length === 10 ? `${txt}T00:00` : txt.slice(0, 16)}:00-03:00`) : null); // horário de Brasília
const quando = (ms) => { const t = new Date(ms - 180 * MIN).toISOString(); return `${dm(t.slice(0, 10))} às ${t.slice(11, 16)}`; };
export const inscInicio = (dia, ini, fim) => parseData(dia) + (intervalo(ini, fim)[0] + 180) * MIN; // em ms
// "5 dias antes" vale até o fim daquele dia; "12 horas antes" conta da hora em que o serviço começa
export function inscPrazo(p, dia, ini, fim) {
  const r = inscRegras(p); if (r.cancela === null || r.cancela === "") return null;
  return r.cancelaUn === "horas" ? inscInicio(dia, ini, fim) - r.cancela * 60 * MIN : Math.min(inscInicio(dia, ini, fim), parseData(somaDias(dia, 1 - r.cancela)) + 180 * MIN - 1);
}
export const inscSituacao = (p, agora) => { // aberta | espera (ainda não abriu) | encerrada (passou do prazo) | fechada
  const r = inscRegras(p); if (!p.aberta) return "fechada";
  if (r.abre && agora < local(r.abre)) return "espera"; return r.fecha && agora >= local(r.fecha) ? "encerrada" : "aberta";
};
export const inscAviso = (p, agora) => ({ aberta: "", fechada: "As inscrições estão fechadas.", espera: `As inscrições abrem em ${quando(local(inscRegras(p).abre) || agora)}.`, encerrada: "O prazo para se inscrever terminou." })[inscSituacao(p, agora)];
const h2 = (n) => (n === 1 ? "1 hora" : `${n} horas`), d2 = (n) => (n === 1 ? "1 dia" : `${n} dias`);
export function inscTextoRegras(p, teto = 60) {
  const r = inscRegras(p), l = [];
  if (r.abre) l.push(`Abre em ${quando(local(r.abre))}`); if (r.fecha) l.push(`Fecha em ${quando(local(r.fecha))}`);
  l.push(r.cancela === null || r.cancela === "" ? "Depois de inscrito, só a escalante tira o nome" : Number(r.cancela) === 0 ? `Dá para sair até ${r.cancelaUn === "horas" ? "a hora do serviço" : "o começo do serviço"}` : `Dá para sair até ${r.cancelaUn === "horas" ? h2(Number(r.cancela)) : d2(Number(r.cancela))} antes`);
  if (r.antecede) l.push(`Inscrição até ${h2(r.antecede)} antes do serviço`);
  if (r.umPorDia) l.push("Um horário por dia"); if (r.maxPessoa) l.push(`No máximo ${r.maxPessoa} ${r.maxPessoa === 1 ? "inscrição" : "inscrições"} por GM`);
  if (r.teto && r.nat !== "bh") l.push(`Respeita o limite de ${teto}h extras no mês`); if (r.maxSeguidas) l.push(`Até ${r.maxSeguidas}h seguidas de serviço`);
  if (r.grupo) l.push(`Só para ${r.grupo}`); if (r.nat === "bh") l.push("Conta como banco de horas"); return l;
}
export function inscInscritos(data, vaga) { // na ordem em que se inscreveram
  const m = new Map(); for (const o of data.ocorrencias) if (o.insc?.v === vaga.id) { const x = m.get(o.gm); if (x) x.ids.push(o.id); else m.set(o.gm, { gm: o.gm, ini: o.ini, fim: o.fim, dia: o.de, em: o.insc.em || "", d: o.insc.d || "", ids: [o.id] }); }
  return [...m.values()].sort((a, b) => a.em.localeCompare(b.em));
}
// Vaga trazida do quadro: se alguém já foi posto lá por fora, ela também deixa de estar livre
export function inscLivres(data, vaga) {
  const n = Math.max(0, vaga.qtd - inscInscritos(data, vaga).length); if (!vaga.furo || !n) return n;
  const [a, b] = intervalo(...vaga.hs[0]), f = calcularDia(data, vaga.dia).furos.filter((x) => { const t = TURNOS.find((y) => y.id === x.turno); return x.posto === vaga.posto && sobrepoe(a, b, t.ini, t.fim) > 0; });
  return Math.min(n, Math.max(0, ...f.map((x) => x.faltam)));
}
// Só o que interessa para um GM (e com quem ele trocou): deixa as contas do mês leves
let serie = 0;
export function inscSoDoGm(data, gm) {
  const ids = new Set([gm]); for (const o of data.ocorrencias) if (o.tipo === "TROCA") { if (o.gm === gm) ids.add(o.substituto); else if (o.substituto === gm) ids.add(o.gm); }
  const gms = data.gms.filter((g) => ids.has(g.id)), ocorrencias = data.ocorrencias.filter((o) => o.tipo !== "OFERTA" && (!o.gm || ids.has(o.gm) || ids.has(o.substituto))), txt = JSON.stringify([gms, ocorrencias.filter((o) => o.gm)]);
  return { ...data, _versao: `insc${++serie}`, gms, ocorrencias, postos: data.postos.filter((p) => txt.includes(`"${p.id}"`)), controle: (data.controle || []).filter((c) => !c.gm || ids.has(c.gm)) };
}
const servicos = (so, gm, dia) => [-1, 0, 1].flatMap((k) => calcularDia(so, somaDias(dia, k)).designacoes.filter((d) => d.gm === gm).map((d) => [d.ini + k * 1440, d.fim + k * 1440]));
function seguidas(lista, a, b) { // emenda serviços com menos de 1h de intervalo
  let mudou = true, x = a, y = b; while (mudou) { mudou = false; for (const [i, f] of lista) if (f > x - 60 && i < y + 60 && (i < x || f > y)) { x = Math.min(x, i); y = Math.max(y, f); mudou = true; } } return y - x;
}
const AFAST = { FERIAS: "Tu estás de férias neste dia", LICENCA: "Tu estás de licença neste dia", ATESTADO: "Tu estás de atestado neste dia", CURSO: "Tu tens curso neste dia", FALTA: "Fala com a escalante sobre este dia" };
// Por que este GM não pode pegar este horário ("" = pode). "so" é o recorte de inscSoDoGm.
export function inscMotivo(data, p, vaga, h, gm, agora, so = inscSoDoGm(data, gm.id), livres = inscLivres(data, vaga), horas = null, sv = null) {
  const r = inscRegras(p), par = vaga.hs[h]; if (!par) return "Horário não encontrado";
  const [a, b] = intervalo(...par), minhas = data.ocorrencias.filter((o) => o.insc && o.gm === gm.id);
  if (minhas.some((o) => o.insc.v === vaga.id)) return "Tu já estás nesta vaga";
  if (inscSituacao(p, agora) !== "aberta") return inscAviso(p, agora).replace(/\.$/, "");
  if (diaFinalizado(data, vaga.dia)) return "A escala deste dia já foi fechada";
  if (agora > inscInicio(vaga.dia, ...par) - (r.antecede || 0) * 60 * MIN) return "Passou do prazo para este dia";
  if (livres <= 0) return "Sem vaga";
  if (foraDoQuadro(gm, vaga.dia)) return "Fala com a escalante";
  if (gm.naoFazHE) return "No teu cadastro consta que não fazes hora extra";
  if (!podeCobrir(data, gm, vaga.dia, vaga.posto)) return "Vaga só para guardas";
  if (r.grupo && !gmDoGrupo(gm, r.grupo)) return `Vaga só para ${r.grupo}`;
  const af = afastamentoNoDia(so, gm.id, vaga.dia); if (af && AFAST[af.tipo]) return AFAST[af.tipo];
  if (r.umPorDia && minhas.some((o) => o.de === vaga.dia)) return "Tu já tens inscrição neste dia";
  if (r.maxPessoa && new Set(minhas.filter((o) => o.insc.p === p.id).map((o) => o.insc.v)).size >= r.maxPessoa) return `Já chegaste ao máximo de ${r.maxPessoa} ${r.maxPessoa === 1 ? "inscrição" : "inscrições"}`;
  sv ||= servicos(so, gm.id, vaga.dia); if (sv.some(([i, f]) => sobrepoe(i, f, a, b) > 0)) return "Tu já estás de serviço nesse horário";
  if (r.maxSeguidas) { const s = seguidas(sv, a, b); if (s > r.maxSeguidas * 60) return `Darias ${fmtHoras(s)} seguidas (o máximo é ${r.maxSeguidas}h)`; }
  if (r.teto && r.nat !== "bh") { const t = (data.config?.tetoHE ?? 60) * 60, x = (horas || inscHoras(so, gm.id))(mesDe(vaga.dia)); if (x + b - a > t) return `Passa de ${fmtHoras(t)} extras no mês (tens ${fmtHoras(x)})`; }
  return "";
}
export function inscHoras(so, gm) { const m = new Map(); return (mes) => { if (!m.has(mes)) { const l = controleMes(so, mes).get(gm); m.set(mes, l ? l.he + l.prevista + l.transporte : 0); } return m.get(mes); }; }

const nomePosto = (data, id) => { const p = data.postos.find((x) => x.id === id); return p ? p.nome : "Local a definir"; };
const subPosto = (data, id) => data.postos.find((x) => x.id === id)?.sub || "";
const celulas = (data, dia, posto, ini, fim, resumo, antes, depois) => { const [a, b] = intervalo(ini, fim); return TURNOS.filter((t) => sobrepoe(a, b, t.ini, t.fim) > 0).map((t) => ({ dia, posto, turno: t.id, resumo, antes, depois })); };
// Devolvem { ops, resumo, celulas } ou dão erro com a explicação para o GM
export function inscEntrar(data, p, vagaId, h, gm, agora, id, { disp = "", forcar = false } = {}) {
  const v = (p.vagas || []).find((x) => x.id === vagaId); if (!v || !v.hs[h]) throw new Error("Esta vaga não existe mais.");
  if (!forcar) { const m = inscMotivo(data, p, v, h, gm, agora); if (m) throw new Error(m === "Sem vaga" ? "Alguém pegou a última vaga antes. Escolhe outra." : `${m}.`); }
  const [ini, fim] = v.hs[h], o = { id, tipo: inscRegras(p).nat === "bh" ? "BH_MAIS" : "HE", gm: gm.id, de: v.dia, ini, fim, posto: v.posto, req: "", insc: { p: p.id, v: v.id, em: new Date(agora).toISOString(), ...(disp ? { d: disp } : {}) } };
  const resumo = `Inscrição (${p.nome}): ${gm.nome} em ${dm(v.dia)}, ${ini}–${fim}, ${nomePosto(data, v.posto)}`;
  return { ops: [{ t: "put", c: "ocorrencias", id, v: o }], resumo, celulas: celulas(data, v.dia, v.posto, ini, fim, resumo, "", `${gm.nome} ${ini}–${fim}`) };
}
// Sem senha: só sai pelo mesmo aparelho em que se inscreveu ("disp"); fora isso, é com a escalante
const OUTRO = "Este nome foi inscrito por outro aparelho";
export function inscSair(data, p, vagaId, gm, agora, disp = "") {
  const os = data.ocorrencias.filter((o) => o.insc?.v === vagaId && o.insc.p === p.id && o.gm === gm.id); if (!os.length) throw new Error("Teu nome já não está nesta vaga.");
  const o = os[0], ate = inscPrazo(p, o.de, o.ini, o.fim);
  if (diaFinalizado(data, o.de)) throw new Error("A escala deste dia já foi fechada. Fala com a escalante.");
  if (ate === null || agora > ate) throw new Error("O prazo para sair terminou. Fala com a escalante.");
  if (!disp || o.insc.d !== disp) throw new Error(`${OUTRO}. Para sair, fala com a escalante.`);
  const resumo = `Inscrição cancelada (${p.nome}): ${gm.nome} saiu de ${dm(o.de)}, ${o.ini}–${o.fim}, ${nomePosto(data, o.posto)}`;
  return { ops: os.map((x) => ({ t: "del", c: "ocorrencias", id: x.id })), resumo, celulas: celulas(data, o.de, o.posto, o.ini, o.fim, resumo, `${gm.nome} ${o.ini}–${o.fim}`, "") };
}
export function inscAplicar(data, ops) { // as mesmas operações do servidor, na memória
  const fora = new Set(ops.map((x) => x.id)); return { ...data, ocorrencias: [...data.ocorrencias.filter((o) => !fora.has(o.id)), ...ops.filter((x) => x.t === "put").map((x) => x.v)] };
}
// O que a página do GM mostra
export function inscVisao(data, p, gm, agora, disp = "") {
  const r = inscRegras(p), so = inscSoDoGm(data, gm.id), horas = inscHoras(so, gm.id), nome = new Map(data.gms.map((g) => [g.id, g.nome])), dias = new Map(), minhas = [];
  for (const v of [...(p.vagas || [])].sort((a, b) => a.dia.localeCompare(b.dia) || intervalo(...a.hs[0])[0] - intervalo(...b.hs[0])[0])) {
    if (Math.max(...v.hs.map((x) => inscInicio(v.dia, ...x))) < agora) continue;
    const l = inscInscritos(data, v), livres = inscLivres(data, v), sv = servicos(so, gm.id, v.dia), meu = l.find((x) => x.gm === gm.id);
    if (meu) { const ate = inscPrazo(p, meu.dia, meu.ini, meu.fim), dentro = ate !== null && agora <= ate && !diaFinalizado(data, meu.dia), pode = dentro && !!disp && meu.d === disp; minhas.push({ id: v.id, dia: meu.dia, rot: inscDia(meu.dia), ini: meu.ini, fim: meu.fim, local: nomePosto(data, v.posto), pode, prazo: pode ? `Dá para sair até ${quando(ate)}` : dentro ? `${OUTRO}. Para sair, fala com a escalante` : "Para sair, fala com a escalante" }); }
    if (!dias.has(v.dia)) dias.set(v.dia, { dia: v.dia, rot: inscDia(v.dia), vagas: [] });
    dias.get(v.dia).vagas.push({ id: v.id, local: nomePosto(data, v.posto), sub: subPosto(data, v.posto), qtd: v.qtd, livres, meu: !!meu, nomes: r.nomes ? l.map((x) => `${nome.get(x.gm) || "?"} ${x.ini}–${x.fim}`) : [],
      hs: v.hs.map((x, h) => { const [a, b] = intervalo(...x), ate = inscPrazo(p, v.dia, ...x); return { ini: x[0], fim: x[1], dur: fmtHoras(b - a), motivo: inscMotivo(data, p, v, h, gm, agora, so, livres, horas, sv), prazo: ate !== null && ate > agora ? `Depois dá para sair até ${quando(ate)}, por este mesmo aparelho.` : "Depois de confirmar, só a escalante tira o teu nome." }; }) });
  }
  return { gm: { id: gm.id, nome: gm.nome }, pagina: { nome: p.nome, texto: p.texto || "", aviso: inscAviso(p, agora) }, regras: inscTextoRegras(p, data.config?.tetoHE ?? 60), minhas, dias: [...dias.values()] };
}
