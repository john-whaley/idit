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
  assert.equal((source.match(/f_draw_nearest_gaps\(candidates, borders, true\)/g) ?? []).length, 1);
  assert.equal((source.match(/f_draw_nearest_gaps\(candidates, borders, false\)/g) ?? []).length, 1);
  assert(!/^\s+f_drawNearestFvgs\([^\n]+currentFvgTransparency/gm.test(source));
  assert.match(source, /showHigherFvgMap = input\.bool\(false,/);
  assert.match(source, /maxMapFvgsPerSide = showHigherFvgMap and show_fvg \? 2 : 0/);
  assert.match(source, /showHigherFvgMap and show_fvg and show1wFvgs and is1D/);
  assert.match(source, /showHigherFvgMap and show_fvg and show1mFvgs and is1D/);
  assert(!/manage_retouch|retouch_extra_bars|fvg_default_extend/.test(source));
});

test('native FVGs select the nearest three above and below live price across directions', () => {
  assert.match(source, /fvg_visible_per_side = input\.int\(3,/);
  assert.match(source, /fvg_candidates_per_side = input\.int\(100,/);
  assert.match(source, /f_collect_live_gaps\(bull_gaps, true, fvg_bull_border, candidates, borders\)/);
  assert.match(source, /f_collect_live_gaps\(bear_gaps, false, fvg_bear_border, candidates, borders\)/);
  const eligible = source.match(/bool eligible = ([^\r\n]+)/)?.[1];
  const distance = source.match(/array\.push\(distances, (above \? [^\r\n]+)\)/)?.[1];
  assert(eligible && distance);
  const gaps = [
    { bottom: 140, top: 145 }, { bottom: 105, top: 110 },
    { bottom: 120, top: 125 }, { bottom: 115, top: 118 },
    { bottom: 50, top: 60 }, { bottom: 90, top: 95 },
    { bottom: 70, top: 75 }, { bottom: 80, top: 85 },
    { bottom: 99, top: 101 }, { bottom: 100, top: 103 },
    { bottom: 97, top: 100 },
  ];
  const select = (above, close) => gaps
    .filter(gap => expression(eligible, { above, close, gap }))
    .sort((a, b) => expression(distance, { above, close, gap: a }) - expression(distance, { above, close, gap: b }))
    .slice(0, 3);
  assert.deepEqual(select(true, 100).map(gap => gap.bottom), [105, 115, 120]);
  assert.deepEqual(select(false, 100).map(gap => gap.top), [95, 85, 75]);
  assert.deepEqual(select(true, 130).map(gap => gap.bottom), [140]);
  assert.deepEqual(select(false, 40), []);
  assert.match(source, /box area = box\.new\(gap\.left_time,[^\r\n]*bgcolor = na,/);
  assert.match(source, /box gap_box = box\.new\([^\r\n]*bgcolor = na,/);
});

test('all four right-side timeframe modules default enabled', () => {
  for (const [slot, tf] of [[1, '5'], [2, '15'], [3, '60'], [4, '240']]) {
    assert.match(source, new RegExp(`show_tf${slot} = input\\.bool\\(true,`));
    assert.match(source, new RegExp(`htf${slot} = input\\.timeframe\\("${tf}",`));
  }
});

test('ATR matches the supplied smoothing choices and follows the current candle', () => {
  assert.match(source, /show_atr = input\.bool\(true,/);
  assert.match(source, /atr_length = input\.int\(14, "Length", minval = 1,/);
  assert.match(source, /atr_smoothing = input\.string\("RMA", "Smoothing", options = \["RMA", "SMA", "EMA", "WMA"\]/);
  const average = source.match(/f_atr_average\([^\r\n]+\) =>([\s\S]*?)\r?\n\r?\n/)[1];
  for (const method of ['rma', 'sma', 'ema', 'wma']) {
    assert(average.includes(`ta.${method}(source, length)`));
  }
  assert.match(source, /atr_value = f_atr_average\(ta\.tr\(true\), atr_length\)/);
  assert.match(source, /plot\(show_atr \? atr_value : na,[^\r\n]+display = display\.data_window\)/);
  assert.match(source, /atr_offset = input\.int\(2,/);
  assert.match(source, /atr_font_size = input\.string\("Normal",/);
  assert.match(source, /label\.set_xy\(atr_label, bar_index \+ atr_offset, close\)/);
  assert.match(source, /label\.set_size\(atr_label, atr_label_size\)/);
  assert.match(source, /label\.delete\(atr_label\)/);
  assert(!/atr_table/.test(source));
  assert.match(source, /na\(atr_value\) \? "N\/A"/);
  assert.match(source, /atr_bar_range = high - low/);
  const text = source.match(/string atr_text = ([^\r\n]+)/)[1];
  const render = (atr_value, atr_bar_range) => expression(text, {
    atr_value, atr_bar_range, na: value => value == null,
    str: { tostring: value => String(value) }, format: { mintick: 'mintick' },
  });
  assert.equal(render(25, 16), 'atr(25) 16');
  assert.equal(render(null, 16), 'atr(N/A) 16');
  assert(!/atr_length|atr_smoothing/.test(text));
});

test('falling through several FVGs preserves the next three below, regardless of distance', () => {
  const fill = source.match(/f_gap_filled\([^\r\n]+\) =>\r?\n\s+(bullish \?[^\r\n]+)/)[1];
  const eligible = source.match(/bool eligible = ([^\r\n]+)/)[1];
  const distance = source.match(/array\.push\(distances, (above \? [^\r\n]+)\)/)[1];
  const queue = [95, 85, 75, 65, 55, 45].map(top => ({ top, bottom: top - 5 }));
  const select = (close, bar_low, confirmed) => {
    if (confirmed) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (expression(fill, { gap: queue[i], bullish: true, bar_high: 100, bar_low })) queue.splice(i, 1);
      }
    }
    return queue.filter(gap => !expression(fill, { gap, bullish: true, bar_high: 100, bar_low }))
      .filter(gap => expression(eligible, { gap, above: false, close }))
      .sort((a, b) => expression(distance, { gap: a, above: false, close }) - expression(distance, { gap: b, above: false, close }))
      .slice(0, 3).map(gap => gap.top);
  };
  assert.deepEqual(select(100, 100, true), [95, 85, 75]);
  assert.deepEqual(select(92, 89, false), [85, 75, 65]);
  assert.deepEqual(select(92, 89, true), [85, 75, 65]);
  assert.deepEqual(select(72, 69, false), [65, 55, 45]);
  assert.deepEqual(select(72, 69, true), [65, 55, 45]);
  for (const gap of queue) { gap.top -= 10000; gap.bottom -= 10000; }
  assert.deepEqual(select(72, 69, false), [-9935, -9945, -9955]);
  const renderer = source.match(/f_draw_nearest_gaps\([^\r\n]+\) =>([\s\S]*?)\r?\nbool bull_fvg/)[1];
  assert(!/f_mapCandidateAllowed|atrLimit|fvg_lookback|500/.test(renderer));
});

test('optional diagnostics report actual native pool settings, eligible counts and below price', () => {
  assert.match(source, /show_fvg_diagnostics = input\.bool\(false,/);
  assert.match(source, /fvg_diagnostics = table\.new\(position\.bottom_left, 1, 1\)/);
  for (const token of ['str.tostring(fvg_candidates_per_side)', 'str.tostring(above_count)',
    'str.tostring(below_count)', 'str.tostring(nearest_below, format.mintick)']) {
    assert(source.includes(token));
  }
  assert(!/fvg_lookback_bars/.test(source));
});

test('EMA220 defaults hidden and previous-week levels default enabled', () => {
  assert.match(source, /show_ema_slow = input\.bool\(false,/);
  assert.match(source, /plot\(show_ema and show_ema_slow \? ema_slow : na,/);
  assert.match(source, /showPreviousWeekLevels = input\.bool\(true,/);
});

test('5m PDA is independent, confirmed-source, bounded and limited to sub-5m charts', () => {
  assert.match(source, /show5mPda = input\.bool\(true,/);
  assert.match(source, /isSub5m = \(timeframe\.isseconds or timeframe\.isminutes\) and timeframe\.in_seconds\(\) < 300/);
  assert.match(source, /use5mPda = show5mPda and isSub5m/);
  const request = source.match(/\[tf5TimeRaw,[\s\S]+?lookahead = barmerge\.lookahead_on\)/)?.[0];
  assert(request);
  assert.match(request, /request\.security\(syminfo\.tickerid, "5",/);
  assert.match(request, /time\[1\], high\[1\], low\[1\], close\[1\]/);
  assert.match(request, /low\[1\] > high\[3\]/);
  assert.match(request, /high\[1\] < low\[3\]/);
  assert.match(request, /f_lastPivotHigh\(swingLength\)\[1\]/);
  assert.match(request, /f_lastPivotLow\(swingLength\)\[1\]/);
  assert.match(source, /f_update_gap\(array\.get\(gaps, index\), bullish, tf5HighRaw, tf5LowRaw, tf5CloseRaw\)/);
  assert.match(source, /while array\.size\(gaps\) > 100/);
  assert.match(source, /pda5LastTime := tf5TimeRaw/);
  assert.match(source, /f_gap_filled\(gap, bullish, pda5LiveHigh, pda5LiveLow\)/);
  for (const side of ['true', 'false']) {
    assert(source.includes(`f_draw_nearest_gaps(pda5Candidates, pda5Borders, ${side}, 1, "5m FVG")`));
  }
  assert.match(source, /pda5Swing\.drawHigh\(showStructureMap/);
  assert.match(source, /pda5Swing\.drawLow\(showStructureMap/);
});

test('gap far-edge comparisons distinguish a partial touch from a full fill', () => {
  const formula = source.match(/f_gap_filled\([^\r\n]+\) =>\r?\n\s+(bullish \?[^\r\n]+)/)?.[1];
  assert(formula);
  const gap = { top: 110, bottom: 100 };
  for (const [bullish, bar_high, bar_low, expected] of [
    [true, 115, 105, false], [true, 115, 100, true], [true, 115, 99, true],
    [false, 105, 95, false], [false, 110, 95, true], [false, 111, 95, true],
  ]) assert.equal(expression(formula, { bullish, bar_high, bar_low, gap }), expected);
});

test('intrabar wick fills immediately make room for the next nearest FVG', () => {
  assert.match(source, /bool filled = f_gap_filled\(gap, bullish, bar_high, bar_low\)/);
  const collector = source.match(/f_collect_live_gaps\([^\r\n]+\) =>([\s\S]*?)\n\/\//)?.[1];
  assert(collector);
  assert.match(collector, /if not f_gap_filled\(gap, bullish, high, low\)/);
  assert(!/barstate\.isconfirmed|gap\.(top|bottom)\s*:=|array\.(remove|shift|pop)\(gaps/.test(collector));
  const fill = source.match(/f_gap_filled\([^\r\n]+\) =>\r?\n\s+(bullish \?[^\r\n]+)/)[1];
  const eligible = source.match(/bool eligible = ([^\r\n]+)/)[1];
  const distance = source.match(/array\.push\(distances, (above \? [^\r\n]+)\)/)[1];
  const close = 100;
  for (const above of [true, false]) {
    const bullish = !above;
    const gaps = (above ? [105, 115, 125, 135] : [90, 80, 70, 60])
      .map(bottom => ({ bottom, top: bottom + 5 }));
    const select = (bar_high, bar_low) => gaps
      .filter(gap => !expression(fill, { gap, bullish, bar_high, bar_low }))
      .filter(gap => expression(eligible, { gap, above, close }))
      .sort((a, b) => expression(distance, { gap: a, above, close }) - expression(distance, { gap: b, above, close }))
      .slice(0, 3).map(gap => gap.bottom);
    assert.deepEqual(select(100, 100), above ? [105, 115, 125] : [90, 80, 70]);
    const filledHigh = above ? 110 : 100;
    const filledLow = above ? 100 : 90;
    assert.deepEqual(select(filledHigh, filledLow), above ? [115, 125, 135] : [80, 70, 60]);
    // Price returns to 100 after the wick: the filled gap must not reappear.
    assert.deepEqual(select(filledHigh, filledLow), above ? [115, 125, 135] : [80, 70, 60]);
    assert.deepEqual(select(above ? 108 : 100, above ? 100 : 93), above ? [105, 115, 125] : [90, 80, 70]);
  }
});

test('session, numbering and per-frame drawings fit shared object limits', () => {
  const sessionMax = Number(source.match(/keepSessionBoxes = input\.int\([^\n]+maxval = (\d+)/)?.[1]);
  const numberMax = Number(source.match(/safe_number_labels = (\d+)/)?.[1]);
  assert.equal(sessionMax, 120);
  assert(numberMax <= 400);
  // Four modules: bodies + gaps + backgrounds. Add native/map gaps and Moonlight.
  const maxBoxes = sessionMax + 4 * (20 + 17 + 1) + 10 + 6 + 2 + 2;
  const maxLabels = numberMax + 6 + 8 + 7 + 4 + 12 + 3;
  const maxLines = 4 * 20 * 2 + 4 + 8 + 7 + 4 + 12 + 8 + 2;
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
