import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../mainland_indicator.pine', import.meta.url), 'utf8');

function scrub(text) {
  return text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*/g,
    value => value.replace(/[^\n]/g, ' '));
}

function expression(pine, values) {
  const js = pine.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!');
  return Function(...Object.keys(values), `return (${js});`)(...Object.values(values));
}

test('one declaration, one coloring owner, no unbalanced delimiters or duplicate globals', () => {
  const code = scrub(source);
  assert.equal((code.match(/^indicator\(/gm) ?? []).length, 1);
  assert.equal((code.match(/^barcolor\(/gm) ?? []).length, 1);
  assert.equal((code.match(/^import /gm) ?? []).length, 1);
  const stack = [];
  for (const char of code) {
    if ('([{'.includes(char)) stack.push(char);
    else if (')]}'.includes(char)) assert.equal('([{'.indexOf(stack.pop()), ')]}'.indexOf(char));
  }
  assert.equal(stack.length, 0);

  const names = new Set();
  function declare(name) {
    assert(!names.has(name), `Duplicate global: ${name}`);
    names.add(name);
  }
  for (const line of code.split('\n')) {
    const match = line.match(/^(?:(?:var|varip|const)\s+)?(?:[A-Za-z_]\w*(?:<[^>]+>|\[\])?\s+)?([A-Za-z_]\w*)\s*=(?!=|>)/);
    if (match) declare(match[1]);
  }
  for (const match of code.matchAll(/^\[([\w,\s]+)\]\s*=/gm)) {
    for (const name of match[1].split(',').map(name => name.trim())) declare(name);
  }
  const definitions = new Set([...code.matchAll(/^(?:method )?(f_\w+)\([^\n]*\)\s*=>/gm)].map(match => match[1]));
  for (const match of code.matchAll(/\b(f_\w+)\s*\(/g)) assert(definitions.has(match[1]), `Undefined helper: ${match[1]}`);
});

test('glow colors take priority over 09:30 and normal candles', () => {
  const formula = source.match(/^barcolor\((.*)\)$/m)?.[1];
  assert(formula);
  const values = { show_glow: false, glow_up: false, glow_down: true,
    glow_bull_color: 'lime', glow_bear_color: 'red', mainlandBaseColor: 'black' };
  assert.equal(expression(formula, values), 'black');
  assert.equal(expression(formula, { ...values, show_glow: true }), 'red');
  assert.equal(expression(formula, { ...values, show_glow: true, glow_up: true, glow_down: false }), 'lime');
  assert.equal(expression(formula, { ...values, mainlandBaseColor: 'open-highlight' }), 'open-highlight');
  assert.equal(expression(formula, { ...values, show_glow: true, mainlandBaseColor: 'open-highlight' }), 'red');
  assert.match(source, /candleBearColor = input\.color\(color\.new\(color\.black, 0\)/);
});

test('native FVGs are rendered once and the higher-timeframe map defaults off', () => {
  assert.equal((source.match(/f_draw_nearest_gaps\(bull_gaps,/g) ?? []).length, 1);
  assert.equal((source.match(/f_draw_nearest_gaps\(bear_gaps,/g) ?? []).length, 1);
  assert(!/^\s+f_drawNearestFvgs\([^\n]+currentFvgTransparency/gm.test(source));
  assert.match(source, /showHigherFvgMap = input\.bool\(false,/);
  assert.match(source, /maxMapFvgsPerSide = showHigherFvgMap and show_fvg \? 2 : 0/);
  assert.match(source, /showHigherFvgMap and show_fvg and show1wFvgs and is1D/);
  assert.match(source, /showHigherFvgMap and show_fvg and show1mFvgs and is1D/);
  assert(!/manage_retouch|retouch_extra_bars|fvg_default_extend/.test(source));
});

test('gap far-edge comparisons distinguish a partial touch from a full fill', () => {
  const formula = source.match(/bool filled = (bullish \? bar_low[^\n]+)/)?.[1];
  assert(formula);
  const gap = { top: 110, bottom: 100 };
  for (const [bullish, bar_high, bar_low, expected] of [
    [true, 115, 105, false], [true, 115, 100, true], [true, 115, 99, true],
    [false, 105, 95, false], [false, 110, 95, true], [false, 111, 95, true],
  ]) assert.equal(expression(formula, { bullish, bar_high, bar_low, gap }), expected);
});

test('session, numbering and per-frame drawings fit shared object limits', () => {
  const sessionMax = Number(source.match(/keepSessionBoxes = input\.int\([^\n]+maxval = (\d+)/)?.[1]);
  const numberMax = Number(source.match(/safe_number_labels = (\d+)/)?.[1]);
  assert.equal(sessionMax, 120);
  assert(numberMax <= 400);
  // Four modules: bodies + gaps + backgrounds. Add native/map gaps and Moonlight.
  const maxBoxes = sessionMax + 4 * (20 + 17 + 1) + 10 + 6 + 2;
  const maxLabels = numberMax + 6 + 8 + 7 + 4 + 12;
  const maxLines = 4 * 20 * 2 + 4 + 8 + 7 + 4 + 12 + 8;
  assert(maxBoxes < 500);
  assert(maxLabels < 500);
  assert(maxLines < 500);
  assert.match(source, /while array\.size\(ictSessionHistory\) > keepSessionBoxes/);
  for (const name of ['asiaSessionBox', 'londonSessionBox', 'newYorkSessionBox']) {
    assert.match(source, new RegExp(`f_keepSessionBox\\(${name}\\)`));
  }
});

test('right module index bounds and future-coordinate guard cover allowed sizes', () => {
  for (let total = 1; total <= 20; total++) {
    for (let f = 1; f <= total - 3; f++) {
      assert(f + 1 < total - 1);
      assert(total - 3 - f >= 0);
      for (let newer = f - 1; newer >= 1; newer--) assert(newer - 1 < total - 1);
    }
  }
  assert.match(source, /bool right_layout_fits = .*<= bar_index \+ 500/);
  for (let slot = 1; slot <= 4; slot++) {
    assert.match(source, new RegExp(`if valid${slot} and right_layout_fits`));
  }
});

test('both fixed Moonlight tables retain their 09:30 through 11:00 entries', () => {
  for (const name of ['moonEsProbabilities', 'moonNqProbabilities']) {
    const body = source.match(new RegExp(`${name} = array\\.from\\(([\\s\\S]*?)\\)`))?.[1];
    assert(body);
    const values = body.split(',').map(Number);
    assert.equal(values.length, 91);
    assert(values.every(value => Number.isFinite(value) && value >= 0 && value <= 100));
  }
});
