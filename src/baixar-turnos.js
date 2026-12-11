// Etapa Turnos: login -> por contrato e mes alvo: Consulta Turno -> CSV ->
// filtra pelo mes da abertura -> sobe "PREFIXO - mm.aaaa.csv" na pasta Turnos.
// HEADED=1 abre o browser; DRY_RUN=1 baixa e filtra mas nao envia (so loga um
// resumo: bytes, colunas, qtd de turnos, faixa de datas — nada de dado pessoal).

const { chromium } = require("playwright");
const cfg = require("../config.json");
const { login, dump } = require("./gpm");
const { uploadCsv } = require("./drive");
const { baixarTurnos } = require("./turnos");
const { mesesAlvo, filtrarPorMesAbertura } = require("./turnos-util");

async function comRetry(fn, label, tentativas = 2) {
  let err;
  for (let i = 1; i <= tentativas; i++) {
    try {
      return await fn();
    } catch (e) {
      err = e;
      if (e.semResultados) break;
      if (i < tentativas) console.warn(`[turnos] ${label}: tentativa ${i}/${tentativas} falhou (${e.message}); tentando de novo...`);
    }
  }
  throw err;
}

(async () => {
  const t = cfg.turnos;
  const headless = !process.env.HEADED;
  const dryRun = !!process.env.DRY_RUN;
  const alvos = mesesAlvo(cfg.timezone, t.mesAnteriorAteDia ?? 0);
  const contratos = t.contratos || cfg.contratos;
  console.log(`[turnos] meses=${alvos.map((a) => a.mesAno).join(", ")} | headless=${headless} | dryRun=${dryRun} | contratos=${contratos.length}`);

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({ acceptDownloads: true, timezoneId: cfg.timezone, locale: "pt-BR" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  const ok = [];
  const vazios = [];
  let falhou = false;
  try {
    await login(page, cfg);
    for (const contrato of contratos) {
      for (const alvo of alvos) {
        const nomeFinal = `${contrato.prefixo} - ${alvo.mesAno}.csv`;
        try {
          const bruto = await comRetry(() => baixarTurnos(page, cfg, contrato, alvo), nomeFinal);
          const { buffer, mantidas, removidas } = filtrarPorMesAbertura(bruto, alvo.ano, alvo.mes, t.colunaAbertura);
          console.log(`[turnos] ${nomeFinal}: ${mantidas} turno(s) abertos no mes, ${removidas} de outros meses descartados.`);
          if (mantidas < (t.minLinhasDados ?? 1)) {
            throw new Error(`${mantidas} turno(s) no mes (< minimo ${t.minLinhasDados ?? 1}). NAO sobrescrevo o arquivo do mes.`);
          }
          if (dryRun) {
            // Repo publico: o CSV (nomes, placas, matriculas) NAO vai pra artefato
            // nem pro log. So o resumo, pra conferir contra o arquivo manual.
            const { registrosCsv } = require("./turnos-util");
            const regs = registrosCsv(buffer.toString("utf8").replace(/^\ufeff/, ""));
            const iAb = regs[0].campos.findIndex((c) => /data in[ií]cio$/i.test(c.trim()));
            const datas = regs.slice(1).map((r) => r.campos[iAb]).sort((a, b) => a.slice(6, 10) + a.slice(3, 5) + a.slice(0, 2) < b.slice(6, 10) + b.slice(3, 5) + b.slice(0, 2) ? -1 : 1);
            console.log(`[turnos] DRY_RUN: ${nomeFinal} NAO enviado. ${buffer.length} bytes, BOM=${buffer[0] === 0xef}, ${regs[0].campos.length} colunas, ${mantidas} turnos, abertura de ${datas[0]} a ${datas[datas.length - 1]}.`);
            console.log(`[turnos] DRY_RUN: cabecalho = ${regs[0].campos.join(" | ")}`);
            ok.push(`${nomeFinal}: dry-run (${mantidas} turnos)`);
          } else {
            const r = await uploadCsv(buffer, nomeFinal, { destFolderId: t.destFolderId });
            ok.push(`${nomeFinal}: ${r.acao} (${mantidas} turnos)`);
          }
        } catch (e) {
          if (e.semResultados) {
            vazios.push(nomeFinal);
            console.log(`[turnos] ${nomeFinal}: ${e.message} Arquivo do mes preservado.`);
            continue;
          }
          falhou = true;
          console.error(`[turnos] ERRO em ${nomeFinal}: ${e.message}`);
        }
      }
    }
  } catch (e) {
    falhou = true;
    console.error(`[turnos] ERRO fatal: ${e.message}`);
    await dump(page, "turnos-erro-fatal");
  } finally {
    await browser.close();
  }

  console.log("\n=== Resumo Turnos ===");
  for (const l of ok) console.log(`  ${l}`);
  for (const v of vazios) console.log(`  ${v}: sem turnos — nada enviado.`);
  if (falhou) {
    console.error("[turnos] terminou COM falhas.");
    process.exit(1);
  }
  console.log("[turnos] terminou OK.");
})();
