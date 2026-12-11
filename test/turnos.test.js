const { test } = require("node:test");
const assert = require("node:assert");
const { registrosCsv, filtrarPorMesAbertura } = require("../src/turnos-util");
const { periodosAlvo } = require("../src/util");

const TZ = "America/Sao_Paulo";

test("periodosAlvo: 11/12/2026 -> novembro fechado (ate 30) + dezembro aberto", () => {
  assert.deepStrictEqual(periodosAlvo(TZ, true, new Date("2026-12-11T15:00:00Z")), [
    { ano: 2026, mes: 11, mesAno: "11.2026", ultimoDia: 30 },
    { ano: 2026, mes: 12, mesAno: "12.2026", ultimoDia: null },
  ]);
});

test("periodosAlvo: virada de ano e fevereiro", () => {
  assert.deepStrictEqual(periodosAlvo(TZ, true, new Date("2027-01-05T15:00:00Z")).map((x) => [x.mesAno, x.ultimoDia]),
    [["12.2026", 31], ["01.2027", null]]);
  assert.strictEqual(periodosAlvo(TZ, true, new Date("2028-03-10T15:00:00Z"))[0].ultimoDia, 29); // 2028 bissexto
});

test("periodosAlvo: fuso de SP (02h UTC do dia 1 ainda e o mes anterior em SP)", () => {
  assert.deepStrictEqual(periodosAlvo(TZ, true, new Date("2026-12-01T02:00:00Z")).map((x) => x.mesAno), ["10.2026", "11.2026"]);
});

test("periodosAlvo: incluirAnterior=false = so o vigente", () => {
  assert.deepStrictEqual(periodosAlvo(TZ, false, new Date("2026-12-11T15:00:00Z")).map((x) => x.mesAno), ["12.2026"]);
});

test("registrosCsv: respeita aspas com ; e quebra de linha dentro", () => {
  const regs = registrosCsv('"a";"b"\r\n"1;x";"linha\r\nnova"\r\n"2";"y"\r\n');
  assert.strictEqual(regs.length, 3);
  assert.deepStrictEqual(regs[1].campos, ["1;x", "linha\r\nnova"]);
  assert.strictEqual(regs[1].raw, '"1;x";"linha\r\nnova"');
});

const CAB = '"Cód. do Turno";"Equipe";"Data início";"Data fim";"Situação"';
const csv = (linhas, eol = "\r\n") => Buffer.from("\ufeff" + [CAB, ...linhas].join(eol) + eol, "utf8");

test("filtrarPorMesAbertura: mantem so turnos abertos no mes, preserva BOM/CRLF/texto", () => {
  const nov = '"1";"EQ-1";"30/11/2026 07:10:00";"01/12/2026 18:00:00";"Fechado/Finalizado"';
  const dez = '"2";"EQ-2";"01/12/2026 07:00:00";"";"Aberto"';
  const r = filtrarPorMesAbertura(csv([nov, dez]), 2026, 11);
  assert.strictEqual(r.mantidas, 1);
  assert.strictEqual(r.removidas, 1);
  assert.strictEqual(r.buffer.toString("utf8"), "\ufeff" + CAB + "\r\n" + nov + "\r\n");
});

test("filtrarPorMesAbertura: arquivo so com o mes alvo sai byte a byte igual", () => {
  const b = csv(['"2";"EQ-2";"01/12/2026 07:00:00";"";"Aberto"']);
  assert.ok(filtrarPorMesAbertura(b, 2026, 12).buffer.equals(b));
});

test("filtrarPorMesAbertura: LF sem quebra final (formato do GPM) sai igual", () => {
  const b = Buffer.from("\ufeff" + CAB + '\n"2";"EQ-2";"01/12/2026 07:00:00";"";"Aberto"', "utf8");
  assert.ok(filtrarPorMesAbertura(b, 2026, 12).buffer.equals(b));
});

test("filtrarPorMesAbertura: sem a coluna Data inicio lanca erro", () => {
  const b = Buffer.from('"a";"b"\n"1";"2"\n', "utf8");
  assert.throws(() => filtrarPorMesAbertura(b, 2026, 12), /Data início/);
});
