// Funcoes puras da etapa Turnos (sem browser/rede) — testadas em test/turnos.test.js.

const { anoMesVigente } = require("./util");

const pad2 = (n) => String(n).padStart(2, "0");

// Dia do mes (1-31) de hoje no timezone alvo.
function diaVigente(tz, now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, day: "2-digit" }).formatToParts(now);
  return Number(p.find((x) => x.type === "day").value);
}

// Meses a baixar neste run. Sempre o vigente; nos primeiros `ateDia` dias do mes
// tambem o anterior, pra fechar os turnos abertos no fim do mes (dia do turno =
// dia da ABERTURA, entao um turno de 30/11 fechado em 01/12 vive no arquivo de
// novembro e so ganha "Data fim"/situacao final depois da virada).
// Devolve [{ ano, mes, mesAno: "mm.aaaa" }], o anterior primeiro.
function mesesAlvo(tz, ateDia = 0, now = new Date()) {
  const { ano, mes } = anoMesVigente(tz, now);
  const alvos = [];
  if (ateDia > 0 && diaVigente(tz, now) <= ateDia) {
    const a = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
    alvos.push({ ...a, mesAno: `${pad2(a.mes)}.${a.ano}` });
  }
  alvos.push({ ano, mes, mesAno: `${pad2(mes)}.${ano}` });
  return alvos;
}

// Quebra o texto do CSV em registros, respeitando aspas (um campo entre aspas
// pode conter ";" ou quebra de linha). Devolve [{ raw, campos }]: `raw` e o texto
// exato do registro (sem o terminador) pra remontar o arquivo sem mexer nos bytes.
function registrosCsv(txt, sep = ";") {
  const regs = [];
  let i = 0;
  const n = txt.length;
  while (i < n) {
    const ini = i;
    const campos = [];
    let campo = "";
    let aspas = false;
    for (; i < n; i++) {
      const c = txt[i];
      if (aspas) {
        if (c === '"') {
          if (txt[i + 1] === '"') { campo += '"'; i++; } else aspas = false;
        } else campo += c;
      } else if (c === '"') aspas = true;
      else if (c === sep) { campos.push(campo); campo = ""; }
      else if (c === "\n" || c === "\r") break;
      else campo += c;
    }
    campos.push(campo);
    const raw = txt.slice(ini, i);
    if (txt[i] === "\r") i++;
    if (txt[i] === "\n") i++;
    if (raw.trim() !== "") regs.push({ raw, campos });
  }
  return regs;
}

const normaliza = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

// Mantem so os turnos cuja "Data inicio" (abertura) cai em mm/aaaa. Preserva
// BOM, cabecalho e o texto de cada linha; o terminador vira o detectado no
// arquivo (CRLF ou LF), com quebra final so se o original tinha. Lanca erro se a coluna nao existir (sem ela nao da pra
// garantir que o arquivo do mes so tem turnos do mes).
function filtrarPorMesAbertura(buffer, ano, mes, coluna = "Data início") {
  let txt = buffer.toString("utf8");
  const bom = txt.charCodeAt(0) === 0xfeff ? "\ufeff" : "";
  if (bom) txt = txt.slice(1);
  const eol = /\r\n/.test(txt) ? "\r\n" : "\n";
  const regs = registrosCsv(txt);
  if (!regs.length) return { buffer, mantidas: 0, removidas: 0 };

  const [cab, ...dados] = regs;
  const idx = cab.campos.findIndex((c) => normaliza(c) === normaliza(coluna));
  if (idx < 0) throw new Error(`Coluna "${coluna}" nao encontrada no CSV de turnos. Cabecalho: ${cab.campos.join(" | ")}`);

  const alvo = `${pad2(mes)}/${ano}`;
  const mantidos = dados.filter((r) => {
    const m = String(r.campos[idx] || "").match(/^\s*\d{1,2}\/(\d{1,2})\/(\d{4})/);
    return m && `${pad2(m[1])}/${m[2]}` === alvo;
  });
  const fimComQuebra = /\r?\n$/.test(txt);
  const out = bom + [cab, ...mantidos].map((r) => r.raw).join(eol) + (fimComQuebra ? eol : "");
  return { buffer: Buffer.from(out, "utf8"), mantidas: mantidos.length, removidas: dados.length - mantidos.length };
}

module.exports = { diaVigente, mesesAlvo, registrosCsv, filtrarPorMesAbertura };
