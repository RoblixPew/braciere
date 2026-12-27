"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const dice = require("../modules/dice.js");

function withAdv(adv, fn) {
  dice.configure({ state: { adv } });
  try { return fn(); } finally { dice.configure({ state: { adv: "normale" } }); }
}

test("parseFormula: forme valide", () => {
  assert.deepEqual(dice.parseFormula("1d20+5"),
    [{ sign: 1, n: 1, sides: 20 }, { sign: 1, flat: 5 }]);
  assert.deepEqual(dice.parseFormula("d6"), [{ sign: 1, n: 1, sides: 6 }]);
  assert.deepEqual(dice.parseFormula(" 2D6 - 3 "),
    [{ sign: 1, n: 2, sides: 6 }, { sign: -1, flat: 3 }]);
  assert.deepEqual(dice.parseFormula("d%"), [{ sign: 1, n: 1, sides: 100 }]);
  assert.deepEqual(dice.parseFormula("-1d4"), [{ sign: -1, n: 1, sides: 4 }]);
  assert.deepEqual(dice.parseFormula("4d6kh3"),
    [{ sign: 1, n: 4, sides: 6, keepMode: "kh", keep: 3 }]);
  assert.deepEqual(dice.parseFormula("2d20kl"),
    [{ sign: 1, n: 2, sides: 20, keepMode: "kl", keep: 1 }]);
  assert.deepEqual(dice.parseFormula("42"), [{ sign: 1, flat: 42 }]);
});

test("parseFormula: rifiuti (mai un tiro inventato)", () => {
  for (const bad of ["", "abc", "1d", "d", "1d1", "0d6", "101d6", "1d1001",
    "2d6kh3", "2d6kh0", "1d6+", "1d6++2", "1.5d6", "1000000",
    "100d6+100d6+1d6", Array(25).fill("1").join("+"), null, undefined, {}])
    assert.equal(dice.parseFormula(bad), null, JSON.stringify(bad));
});

test("isSingleD20", () => {
  assert.equal(dice.isSingleD20(dice.parseFormula("1d20+5")), true);
  assert.equal(dice.isSingleD20(dice.parseFormula("2d20")), false);
  assert.equal(dice.isSingleD20(dice.parseFormula("-1d20")), false);
  assert.equal(dice.isSingleD20(dice.parseFormula("2d20kh1")), false);
  assert.equal(dice.isSingleD20(dice.parseFormula("1d20+1d4")), false);
});

test("planRoll + entryFromValues: totale, dettaglio, nat", () => {
  const plan = dice.planRoll("2d6+3", "Danni");
  assert.equal(plan.logical.length, 2);
  const { entry } = dice.entryFromValues(plan, [4, 5]);
  assert.equal(entry.total, 12);
  assert.equal(entry.nat, null);
  assert.match(entry.detail, /2d6 \[4, 5\]/);
  const p20 = dice.planRoll("1d20+5", "Attacco");
  const e20 = dice.entryFromValues(p20, [20]).entry;
  assert.equal(e20.total, 25);
  assert.equal(e20.nat, 20);
  assert.equal(dice.planRoll("non una formula"), null);
});

test("vantaggio/svantaggio solo su singolo d20", () => {
  withAdv("vantaggio", () => {
    const plan = dice.planRoll("1d20+5", "x");
    assert.equal(plan.useAdv, true);
    assert.equal(plan.logical.length, 2);
    const { entry, logicalState } = dice.entryFromValues(plan, [7, 15]);
    assert.equal(entry.total, 20);
    assert.equal(entry.nat, 15);
    assert.deepEqual(logicalState, ["scartato", "tenuto"]);
    assert.equal(dice.planRoll("2d6", "x").useAdv, false);
    assert.equal(dice.planRoll("1d20+1d4", "x").useAdv, false);
  });
  withAdv("svantaggio", () => {
    const plan = dice.planRoll("1d20", "x");
    assert.equal(dice.entryFromValues(plan, [7, 15]).entry.total, 7);
  });
});

test("kh/kl: tenuti e scartati", () => {
  const plan = dice.planRoll("4d6kh3", "Caratteristica");
  const { entry, logicalState } = dice.entryFromValues(plan, [6, 1, 4, 3]);
  assert.equal(entry.total, 13);
  assert.equal(logicalState[1], "scartato");
  const kl = dice.planRoll("2d20kl1", "x");
  assert.equal(dice.entryFromValues(kl, [18, 3]).entry.total, 3);
});

test("physicalSpecsFor: standard, d100, non standard, negativo", () => {
  const specs = dice.physicalSpecsFor(dice.planRoll("1d100+1d7-1d6", "x").logical);
  assert.deepEqual(specs.map(s => s.role),
    ["tens", "units", "raw", "single"]);
  assert.equal(specs[2].shape, 8);           /* d7 -> poliedro d8 */
  assert.equal(specs[3].variant, "negativo");
  assert.deepEqual(specs[0].labels,
    ["00", "10", "20", "30", "40", "50", "60", "70", "80", "90"]);
  const big = dice.physicalSpecsFor(dice.planRoll("1d500", "x").logical);
  assert.deepEqual(big.map(s => s.role),
    ["hundredsRaw", "tensRaw", "unitsRaw"]);
});

test("combineReadings: d100, d10, rifiuti fuori intervallo", () => {
  const combine = (formula, readings) => {
    const plan = dice.planRoll(formula, "x");
    return dice.combineReadings(plan,
      dice.physicalSpecsFor(plan.logical), readings);
  };
  assert.deepEqual(combine("1d100", [1, 1]).values, [100]);
  assert.deepEqual(combine("1d100", [4, 3]).values, [32]);
  assert.deepEqual(combine("1d10", [1]).values, [10]);  /* faccia 0 = 10 */
  assert.deepEqual(combine("1d10", [5]).values, [4]);
  assert.deepEqual(combine("1d7", [7]).values, [7]);
  assert.deepEqual(combine("1d7", [8]).reject, [0]);    /* rilanciare */
  assert.deepEqual(combine("1d30", [3, 5]).values, [24]);
  assert.equal(combine("1d30", [1, 1]).reject.length, 2);
  assert.deepEqual(combine("1d500", [1, 1, 1]).values, [1]);
  assert.equal(combine("1d500", [6, 1, 1]).reject.length, 3);
  assert.deepEqual(combine("2d6", [3, null]).values, [3, null]);
});

test("specStatesFor: critico/fallimento, scartato escluso", () => {
  const plan = dice.planRoll("1d20", "x");
  const specs = dice.physicalSpecsFor(plan.logical);
  assert.deepEqual(dice.specStatesFor(plan, specs, [20], [""]),
    [{ state: "", crit: true, fumble: false }]);
  assert.deepEqual(dice.specStatesFor(plan, specs, [1], [""]),
    [{ state: "", crit: false, fumble: true }]);
  assert.equal(dice.specStatesFor(plan, specs, [20], ["scartato"])[0].crit,
    false);
});

test("cleanRollName / rollTitle", () => {
  assert.equal(dice.cleanRollName("<b>Attacco</b>\n furtivo"), "Attacco furtivo");
  assert.equal(dice.cleanRollName(null), "");
  assert.equal(dice.cleanRollName("x".repeat(200)).length, 80);
  assert.equal(dice.rollTitle({ name: "N", label: "L" }), "N");
  assert.equal(dice.rollTitle({ label: "L" }), "L");
  assert.equal(dice.rollTitle(null), "");
});

test("rollDie resta in [1, sides]", () => {
  for (const sides of [4, 6, 20, 100])
    for (let i = 0; i < 2000; i++) {
      const v = dice.rollDie(sides);
      assert.ok(v >= 1 && v <= sides && Number.isInteger(v));
    }
});
