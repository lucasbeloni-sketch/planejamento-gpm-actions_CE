// Funcoes puras (sem browser/rede) — testaveis isoladamente.

// ano/mes (1-12) do mes vigente no timezone alvo.
function anoMesVigente(tz, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" })
    .formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { ano: Number(p.year), mes: Number(p.month) };
}

// "mm.aaaa" do mes vigente (mesmo mes da Data Servico Inicio).
function mesAnoVigente(tz, now = new Date()) {
  const { ano, mes } = anoMesVigente(tz, now);
  return `${String(mes).padStart(2, "0")}.${ano}`;
}

const pad2 = (n) => String(n).padStart(2, "0");

// Periodos a baixar em cada run: o mes ANTERIOR fechado (dia 1 ao ultimo dia) e
// o mes VIGENTE aberto (dia 1 em diante, sem data final). O anterior e rebaixado
// sempre pra pegar o que muda depois da virada (status, retorno de campo,
// fechamento de turno). incluirAnterior=false volta ao so-vigente.
// Devolve [{ ano, mes, mesAno: "mm.aaaa", ultimoDia: n|null }], anterior primeiro.
function periodosAlvo(tz, incluirAnterior = true, now = new Date()) {
  const { ano, mes } = anoMesVigente(tz, now);
  const alvos = [];
  if (incluirAnterior) {
    const a = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
    const ultimoDia = new Date(Date.UTC(a.ano, a.mes, 0)).getUTCDate();
    alvos.push({ ...a, mesAno: `${pad2(a.mes)}.${a.ano}`, ultimoDia });
  }
  alvos.push({ ano, mes, mesAno: `${pad2(mes)}.${ano}`, ultimoDia: null });
  return alvos;
}

// Conta linhas de DADOS de um CSV (buffer com/sem BOM). Cabecalho nao conta.
function contarLinhasDados(buffer) {
  let txt = Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer);
  if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1); // tira BOM
  const linhas = txt.split(/\r?\n/).filter((l) => l.trim() !== "");
  return Math.max(0, linhas.length - 1);
}

module.exports = { anoMesVigente, mesAnoVigente, periodosAlvo, contarLinhasDados };
