const { test } = require("node:test");
const assert = require("node:assert");
const { mesesAlvo, registrosCsv, filtrarPorMesAbertura } = require("../src/turnos-util");

const TZ = "America/Sao_Paulo";

test("mesesAlvo: meio do mes baixa so o vigente", () => {
  const r = mesesAlvo(TZ, 3, new Date("2026-12-10T15:00:00Z"));
  assert.deepStrictEqual(r.map((x) => x.mesAno), ["12.2026"]);
});

test("mesesAlvo: ate o dia 3 inclui o mes anterior (virada de ano)", () => {
  const r = mesesAlvo(TZ, 3, new Date("2027-01-03T15:00:00Z"));
  assert.deepStrictEqual(r.map((x) => x.mesAno), ["12.2026", "01.2027"]);
  assert.deepStrictEqual(r[0], { ano: 2026, mes: 12, mesAno: "12.2026" });
});

test("mesesAlvo: usa o fuso de SP (02h UTC do dia 4 ainda e dia 3 em SP)", () => {
  const r = mesesAlvo(TZ, 3, new Date("2026-12-04T02:00:00Z"));
  assert.deepStrictEqual(r.map((x) => x.mesAno), ["11.2026", "12.2026"]);
});

test("mesesAlvo: ateDia=0 desliga o mes anterior", () => {
  const r = mesesAlvo(TZ, 0, new Date("2026-12-01T15:00:00Z"));
  assert.deepStrictEqual(r.map((x) => x.mesAno), ["12.2026"]);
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
