// Automacao da tela Consulta Turno do GPM CE (Playwright, headless).
// Menu: Servico > Turnos > Consulta Turno. Passos (iguais ao manual):
//   Data Inicial = dia 1 do mes -> Contrato -> Pesquisar -> botao verde "CSV".
//
// Reaproveita do resto do repo: login/dump (src/gpm.js). O botao "CSV" e o do
// DataTables (classe buttons-csv), o mesmo do robo consulta-vistoria-obras: gera
// o .csv no cliente e baixa DIRETO (sem zip, sem popup), ";" + BOM.
//
// URL: se config.json -> turnos.consultaUrl estiver null, a tela e achada pelo
// link "Consulta Turno" do menu e a URL sai no log ("[turnos] URL da tela: ...")
// pra ser fixada no config. Seletores com override em turnos.selectors.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dump, dumpFrame } = require("./gpm");
const { contarLinhasDados } = require("./util");

const DEBUG_DIR = path.join(process.cwd(), "debug");
const FRAME_SEL = "#frameTelasGPM";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, "0");

class SemResultados extends Error {
  constructor(msg) {
    super(msg);
    this.name = "SemResultados";
    this.semResultados = true;
  }
}

async function primeiroVisivel(root, candidatos, { timeout = 8000 } = {}) {
  const deadline = Date.now() + timeout;
  let ultimoErro;
  while (Date.now() < deadline) {
    for (const c of candidatos) {
      if (!c) continue;
      try {
        const loc = typeof c === "function" ? c(root) : root.locator(c);
        const first = loc.first();
        if (await first.isVisible().catch(() => false)) return first;
      } catch (e) {
        ultimoErro = e;
      }
    }
    await sleep(250);
  }
  throw new Error("Nenhum candidato visivel encontrado." + (ultimoErro ? ` Ultimo erro: ${ultimoErro.message}` : ""));
}

async function frameDaTela(page) {
  const iframeEl = await page.waitForSelector(FRAME_SEL, { timeout: 20000 });
  const frame = await iframeEl.contentFrame();
  if (!frame) throw new Error("iframe #frameTelasGPM nao tem contentFrame.");
  await frame.waitForLoadState("domcontentloaded").catch(() => {});
  return frame;
}

// Procura no menu (documento de topo) o link "Consulta Turno" e devolve a URL
// absoluta. O GPM monta o menu com <a href="/ci/..."> que carrega no iframe.
async function urlPeloMenu(page, cfg) {
  const re = cfg.turnos.menuTexto || "Consulta Turno";
  const links = await page.evaluate((txt) => {
    const alvo = txt.toLowerCase().replace(/\s+/g, " ").trim();
    return [...document.querySelectorAll("a")]
      .filter((a) => (a.textContent || "").toLowerCase().replace(/\s+/g, " ").trim() === alvo)
      .map((a) => ({ href: a.getAttribute("href"), abs: a.href, onclick: a.getAttribute("onclick") }));
  }, re);
  console.log(`[turnos] links "${re}" no menu: ${JSON.stringify(links)}`);
  const bom = links.find((l) => l.href && !/^(#|javascript:)/i.test(l.href));
  if (!bom) {
    await dump(page, "turnos-menu-sem-link");
    throw new Error(`Link "${re}" nao achado no menu (ou sem href). Fixe turnos.consultaUrl no config.json.`);
  }
  return bom.abs;
}

async function abrirConsultaTurno(page, cfg) {
  let url = cfg.turnos.consultaUrl;
  if (!url) {
    await page.goto(cfg.baseUrl, { waitUntil: "domcontentloaded" });
    await sleep(1500);
    url = await urlPeloMenu(page, cfg);
  }
  console.log(`[turnos] URL da tela: ${url}`);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const frame = await frameDaTela(page);
  try {
    await primeiroVisivel(frame, [
      cfg.turnos.selectors.pesquisar,
      (f) => f.getByRole("button", { name: /Pesquisar/i }),
    ], { timeout: 20000 });
  } catch (e) {
    await dump(page, "turnos-tela-nao-abriu");
    await dumpFrame(frame, "turnos-tela-nao-abriu-frame");
    throw new Error(`Consulta Turno nao carregou (sem botao Pesquisar): ${e.message}`);
  }
  if (process.env.DEBUG_DUMP) await dumpFrame(frame, "turnos-tela");
  console.log("[turnos] Consulta Turno aberta.");
  return frame;
}

// Data Inicial = dia 1 do mes alvo. Preferencia: API do flatpickr no input de
// inicio; sem flatpickr, digita dd/mm/aaaa e dispara input/change. Deixa a data
// final vazia (como no manual).
async function setDataInicial(frame, cfg, ano, mes) {
  const sel = cfg.turnos.selectors.dataInicial;
  await frame.waitForFunction((sel) => {
    const ehInicio = (i) => (sel && i.matches(sel)) ||
      /data_inicial|data_inicio|dt_ini/i.test(`${i.className} ${i.name} ${i.id}`) ||
      /in[ií]cial|in[ií]cio/i.test(i.placeholder || "");
    return [...document.querySelectorAll("input")].some((i) => ehInicio(i) && (i._flatpickr || i.offsetParent));
  }, sel, { timeout: 25000 }).catch(() => {});

  const r = await frame.evaluate(({ sel, ano, mes }) => {
    const inputs = [...document.querySelectorAll("input")];
    const ehInicio = (i) => (sel && i.matches(sel)) ||
      /data_inicial|data_inicio|dt_ini/i.test(`${i.className} ${i.name} ${i.id}`) ||
      /in[ií]cial|in[ií]cio/i.test(i.placeholder || "");
    const desc = (i) => ({ id: i.id, name: i.name, cls: (i.className || "").slice(0, 60), ph: i.placeholder || null, fp: !!i._flatpickr, vis: !!i.offsetParent });
    const cands = inputs.filter(ehInicio);
    const comFp = cands.find((i) => i._flatpickr);
    if (comFp) {
      comFp._flatpickr.setDate(new Date(ano, mes - 1, 1), true);
      return { ok: true, via: "flatpickr", valor: comFp.value, el: desc(comFp) };
    }
    const vis = cands.find((i) => i.offsetParent && i.type !== "hidden");
    if (vis) {
      const v = `01/${String(mes).padStart(2, "0")}/${ano}`;
      vis.value = v;
      vis.dispatchEvent(new Event("input", { bubbles: true }));
      vis.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true, via: "digitado", valor: vis.value, el: desc(vis) };
    }
    return { ok: false, cands: cands.map(desc), datas: inputs.filter((i) => /data|dt_/i.test(`${i.className} ${i.name} ${i.id} ${i.placeholder}`)).map(desc) };
  }, { sel, ano, mes });

  if (!r.ok) {
    await dumpFrame(frame, "turnos-data-falha");
    throw new Error(`Campo Data Inicial nao achado. Diag: ${JSON.stringify(r)}`);
  }
  await sleep(400);
  console.log(`[turnos] Data Inicial = 01/${pad2(mes)}/${ano} via ${r.via} (valor: ${r.valor}; campo ${JSON.stringify(r.el)}).`);
}

// Contrato: na Consulta Turno e um Choices.js multiplo (#contratos): o <select>
// nativo nasce VAZIO e a opcao (value=7) so existe na lista do widget; ao
// escolher, o Choices cria o <option selected> no nativo (que vai no submit).
// Entao: acha o item do Choices pelo texto, abre o dropdown, clica no item e
// confere no nativo. Se a tela tiver <select> comum com a opcao, marca direto.
async function selecionarContrato(frame, cfg, contrato) {
  const alvo = contrato.dropdown;
  await frame.waitForFunction((alvo) =>
    [...document.querySelectorAll("select option, .choices__item--choice")]
      .some((o) => (o.textContent || "").includes(alvo)),
  alvo, { timeout: 20000 }).catch(() => {});

  const r = await frame.evaluate((alvo) => {
    const item = [...document.querySelectorAll(".choices__item--choice")].find((o) => (o.textContent || "").includes(alvo));
    if (item) {
      const s = item.closest(".choices").querySelector("select");
      return { ok: true, via: "choices", id: s.id, name: s.name, itemId: item.id };
    }
    const s = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.text.includes(alvo)));
    if (s) return { ok: true, via: "nativo", id: s.id, name: s.name };
    return { ok: false, selects: [...document.querySelectorAll("select")].map((x) => ({ id: x.id, n: x.options.length })) };
  }, alvo);
  if (!r.ok) {
    await dumpFrame(frame, `turnos-contrato-falha-${contrato.prefixo}`);
    throw new Error(`Contrato "${alvo}" nao achado nem em select nem no Choices. Selects: ${JSON.stringify(r.selects)}`);
  }
  const selCss = r.id ? `#${r.id}` : `select[name="${r.name}"]`;

  const lerSelecionados = () => frame.evaluate((selCss) =>
    [...document.querySelector(selCss).selectedOptions].map((o) => o.text.trim()), selCss);

  if (r.via === "choices") {
    const wrap = frame.locator(`div.choices:has(${selCss})`).first();
    const item = wrap.locator(`#${r.itemId}`);
    for (let i = 0; i < 3 && !(await lerSelecionados()).some((t) => t.includes(alvo)); i++) {
      await wrap.locator(".choices__inner").first().click({ force: true }).catch(() => {});
      await sleep(400);
      await item.click({ force: true, timeout: 5000 }).catch(() => {});
      await sleep(500);
    }
    await frame.locator("body").click({ position: { x: 4, y: 4 } }).catch(() => {});
  } else {
    await frame.evaluate(({ selCss, alvo }) => {
      const s = document.querySelector(selCss);
      const op = [...s.options].find((o) => o.text.includes(alvo));
      if (!s.multiple) s.value = op.value;
      op.selected = true;
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }, { selCss, alvo });
  }

  const final = await lerSelecionados();
  if (!final.some((t) => t.includes(alvo))) {
    await dumpFrame(frame, `turnos-contrato-falha-${contrato.prefixo}`);
    throw new Error(`Contrato nao ficou selecionado (${selCss} via ${r.via}: ${JSON.stringify(final)}).`);
  }
  console.log(`[turnos] Contrato (${selCss} via ${r.via}): ${final.join(" | ")}`);
}

const SEL_CSV = (cfg) => [
  cfg.turnos.selectors.exportarCsv,
  ".dt-buttons a.buttons-csv", ".dt-buttons button.buttons-csv", "a.buttons-csv", "button.buttons-csv",
  (f) => f.getByRole("button", { name: /^\s*CSV\s*$/i }),
  (f) => f.getByRole("link", { name: /^\s*CSV\s*$/i }),
];

// Vazio = linha .dataTables_empty / tbody sem linhas. NAO usar o texto "Nenhum
// registro encontrado" solto: e rotulo i18n do DataTables e aparece sempre.
async function buscaVazia(frame) {
  return frame.evaluate(() => {
    const t = document.querySelector("#tab_resultados") || document.querySelector("table.dataTable");
    if (!t) return false;
    if (t.querySelector("td.dataTables_empty, tr.dataTables_empty")) return true;
    return t.querySelectorAll("tbody tr").length === 0;
  }).catch(() => false);
}

async function pesquisar(page, frame, cfg) {
  const botao = await primeiroVisivel(frame, [
    cfg.turnos.selectors.pesquisar, (f) => f.getByRole("button", { name: /Pesquisar/i }),
  ]);
  await botao.click();
  // Pesquisar re-renderiza o iframe: pega o frame de novo depois do submit.
  await sleep(1500);
  const f2 = await frameDaTela(page);
  try {
    await primeiroVisivel(f2, [
      ...SEL_CSV(cfg),
      "td.dataTables_empty",
    ], { timeout: 45000 });
  } catch (e) {
    await dumpFrame(f2, "turnos-pesquisa-sem-resultado");
    throw new Error(`Pesquisa: nem botao CSV nem tabela vazia em 45s. (${e.message})`);
  }
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(1500);
  if (await buscaVazia(f2)) throw new SemResultados("nenhum turno no periodo/contrato pesquisado.");
  console.log("[turnos] Pesquisa concluida.");
  return f2;
}

async function exportarCsv(page, frame, cfg) {
  if (process.env.DEBUG_DUMP) await dumpFrame(frame, "turnos-pre-export");
  let botao;
  try {
    botao = await primeiroVisivel(frame, SEL_CSV(cfg), { timeout: 20000 });
  } catch (e) {
    await dumpFrame(frame, "turnos-export-sem-botao");
    throw new Error(`Botao "CSV" nao encontrado: ${e.message}`);
  }
  const ctx = page.context();
  let onPage;
  const viaPopup = new Promise((resolve) => {
    onPage = (p) => p.waitForEvent("download", { timeout: 30000 }).then(resolve).catch(() => {});
    ctx.on("page", onPage);
  });
  const viaPage = page.waitForEvent("download", { timeout: 32000 });
  let download;
  try {
    await botao.scrollIntoViewIfNeeded().catch(() => {});
    await botao.click({ force: true });
    download = await Promise.race([viaPage, viaPopup]);
  } catch (e) {
    await dumpFrame(frame, "turnos-export-sem-download");
    throw new Error(`Cliquei no "CSV" mas nenhum download veio em 30s. ${e.message}`);
  } finally {
    ctx.off("page", onPage);
    viaPage.catch(() => {});
  }
  if (!download) throw new Error("Export sem objeto de download.");
  const sug = download.suggestedFilename();
  // Fora de debug/ (sobe como artefato; repo publico).
  const dir = path.join(process.cwd(), "downloads");
  fs.mkdirSync(dir, { recursive: true });
  const destino = path.join(dir, `turnos-download-${sug || "arquivo.csv"}`);
  await download.saveAs(destino);
  console.log(`[turnos] download recebido: "${sug}" -> ${destino}`);
  return destino;
}

function lerCsv(arqPath) {
  const buffer = fs.readFileSync(arqPath);
  const inicio = buffer.slice(0, 64).toString("utf8").toLowerCase();
  if (inicio.includes("<!doctype") || inicio.includes("<html")) {
    throw new Error("O download veio como HTML (provavel pagina de erro/sessao), nao CSV.");
  }
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) throw new Error("O download veio como ZIP/XLSX: clicou no botao errado (Excel?).");
  return buffer;
}

// Um mes de um contrato: devolve o buffer cru do CSV exportado.
async function baixarTurnos(page, cfg, contrato, { ano, mes }) {
  console.log(`\n=== Turnos ${contrato.prefixo} ${pad2(mes)}.${ano} ===`);
  const frame = await abrirConsultaTurno(page, cfg);
  await setDataInicial(frame, cfg, ano, mes);
  await selecionarContrato(frame, cfg, contrato);
  const f2 = await pesquisar(page, frame, cfg);
  let arq;
  try {
    arq = await exportarCsv(page, f2, cfg);
  } catch (e) {
    await dump(page, `turnos-export-falha-${contrato.prefixo}`);
    throw e;
  }
  const buffer = lerCsv(arq);
  const md5 = crypto.createHash("md5").update(buffer).digest("hex");
  console.log(`[turnos] CSV bruto: ${buffer.length} bytes, ${contarLinhasDados(buffer)} linhas, md5=${md5}`);
  return buffer;
}

module.exports = { baixarTurnos, SemResultados };
