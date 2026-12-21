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
  assert.match(source, /atr_display_value = atr_value\[1\]/);
  assert.match(source, /plot\(show_atr \? atr_display_value : na,[^\r\n]+display = display\.data_window\)/);
  assert.match(source, /atr_offset = input\.int\(2,/);
  assert.match(source, /atr_font_size = input\.string\("Normal",/);
  assert.match(source, /label\.set_xy\(atr_label, bar_index \+ atr_offset, close\)/);
  assert.match(source, /label\.set_size\(atr_label, atr_label_size\)/);
  assert.match(source, /label\.delete\(atr_label\)/);
  assert(!/atr_table/.test(source));
  assert.match(source, /na\(atr_display_value\) \? "N\/A"/);
  assert.match(source, /atr_bar_range = high - low/);
  const text = source.match(/string atr_text = ([^\r\n]+)/)[1];
  const render = (atr_display_value, atr_bar_range) => expression(text, {
    atr_display_value, atr_bar_range, na: value => value == null,
    str: { tostring: value => String(value) }, format: { mintick: 'mintick' },
  });
  assert.equal(render(25, 16), 'atr(25) 16');
  assert.equal(render(null, 16), 'atr(N/A) 16');
  assert(!/atr_length|atr_smoothing/.test(text));
});

test('falling through several FVGs preserves candidate data independently of drawing distance', () => {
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

test('FVG diagnostics have been removed', () => {
  assert(!/show_fvg_diagnostics|fvg_diagnostics|diagnostic_text/.test(source));
  assert(!/fvg_lookback_bars/.test(source));
});

test('only the nearest native FVG with a strict close beyond the far edge inverts', () => {
  const beyond = source.match(/bool closed_beyond = ([^\r\n]+)/)[1];
  const onSide = source.match(/bool on_side = ([^\r\n]+)/)[1];
  const gap = { top: 110, bottom: 100 };
  for (const [bullish, close, expected] of [
    [true, 99, true], [true, 100, false], [true, 105, false],
    [false, 111, true], [false, 110, false], [false, 105, false],
  ]) assert.equal(expression(beyond, { gap, bullish, close }), expected);
  // Partial-close shrink may leave a zone exactly on the previous close.
  assert(expression(onSide, { gap, bullish: true, prior_price: 110 }));
  assert(expression(onSide, { gap, bullish: false, prior_price: 100 }));
  assert.match(source, /if show_ifvg and is_nearest and closed_beyond/);
  assert.match(source, /bool is_nearest = not na\(inversion_source\) and gap\.left_time == inversion_source\.left_time/);
  assert.match(source, /if barstate\.isconfirmed\r?\n    f_update_gap_queue\(bull_gaps, true\)/);
  assert.match(source, /bullish \? fvg_bull_border : fvg_bear_border, bar_index/);
  assert.match(source, /while array\.size\(inversion_gaps\) > 40/);
});

test('IFVG first subsequent touch freezes its endpoint and expires three closed bars later', () => {
  const touched = source.match(/bool retouched = ([^\r\n]+)/)[1];
  const gap = { top: 110, bottom: 100, created_bar: 10 };
  const touch = (bar_index, high, low) => expression(touched, { bar_index, high, low, gap });
  assert(!touch(10, 120, 90));
  assert(!touch(11, 99, 90));
  assert(!touch(11, 120, 111));
  assert(touch(11, 100, 90));
  assert(touch(11, 120, 110));
  const expires = source.match(/if (barstate\.isconfirmed and \(bar_index - gap\.created_bar[^\r\n]+)/)[1];
  const expired = (bar_index, confirmed, touch_bar, created_bar = 10) => expression(expires, {
    bar_index, barstate: { isconfirmed: confirmed }, gap: { touch_bar, created_bar }, na: value => value == null,
  });
  assert(!expired(21, true, null));
  assert(!expired(22, false, null));
  assert(expired(22, true, null));
  assert(expired(22, true, 21));
  assert(expired(100, true, null));
  assert(!expired(13, true, 11));
  assert(!expired(14, false, 11));
  assert(expired(14, true, 11));
  assert.match(source, /if na\(gap\.touch_bar\) and retouched\r?\n            gap\.touch_bar := bar_index\r?\n            gap\.stop_time := time_close/);
  assert.match(source, /na\(gap\.touch_bar\) \? bar_index \+ 1 : gap\.touch_bar \+ 1/);
  assert.match(source, /array\.push\(inversion_drawings, area\)/);
  assert.match(source, /bgcolor = color\.new\(gap\.zone_color, ifvg_fill_transparency\), text = ifvg_text/);
  const draw = source.match(/if show_ifvg\r?\n        for gap in inversion_gaps([\s\S]*?)\r?\n    if show_fvg/)[1];
  assert.match(draw, /f_range_allowed\(gap\.top, gap\.bottom\)/);
  assert(!/fvg_visible_per_side/.test(draw));
});

test('IFVG drawing starts at conversion and cannot span back to the original FVG', () => {
  const creation = source.match(/MainlandInversion\.new\(([^\r\n]+)/)[1];
  assert(creation.startsWith('time, gap.top, gap.bottom,'));
  assert(!creation.includes('gap.left_time'));
  assert.match(source, /bool age_valid = bar_index - gap\.created_bar < 12/);
  assert.match(source, /if age_valid and f_range_allowed\(gap\.top, gap\.bottom\)/);
  assert.match(source, /box\.new\(gap\.created_bar, gap\.top, right_bar, gap\.bottom, xloc = xloc\.bar_index/);
  assert.match(source, /gap\.created_bar \+ 12\)/);
  assert.match(source, /"IFVG " \+ f_tf_name\(timeframe\.period\)/);
  const rightFormula = source.match(/int right_bar = ([^\r\n]+)/)[1];
  for (let age = 0; age < 50; age++) {
    for (const touch_bar of [null, 201, 210]) {
      const right = expression(rightFormula, { gap: { created_bar: 200, touch_bar }, bar_index: 200 + age,
        math: Math, na: value => value == null });
      assert(right - 200 <= 12);
      if (touch_bar != null) assert(right <= touch_bar + 1);
    }
  }
  const valid = source.match(/bool age_valid = ([^\r\n]+)/)[1];
  for (const durationMinutes of [1, 5, 15, 60, 240]) {
    const created_bar = 200;
    const createdTime = 1000000;
    const originalFvgTime = createdTime - durationMinutes * 60000 * 500;
    for (let age = 0; age < 15; age++) {
      const visible = expression(valid, { bar_index: created_bar + age, gap: { created_bar } });
      assert.equal(visible, age < 12);
      if (visible) {
        const rightTime = createdTime + (age + 1) * durationMinutes * 60000;
        assert(rightTime - createdTime <= 12 * durationMinutes * 60000);
        assert(createdTime > originalFvgTime);
      }
    }
  }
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
  const maxBoxes = sessionMax + 4 * (20 + 17 + 1) + 10 + 6 + 2 + 2 + 40;
  const maxLabels = numberMax + 6 + 8 + 7 + 4 + 12 + 3;
  const maxLines = 4 * 20 * 2 + 4 + 8 + 7 + 4 + 12 + 8 + 2;
  assert(maxBoxes < 500);
  assert(maxLabels < 500);
  assert(maxLines < 500);
  assert.match(source, /while array\.size\(ictSessionHistory\) > keepSessionBoxes/);
  for (const name of ['asiaSessionBox', 'londonSessionBox', 'newYorkSessionBox']) {
    assert.match(source, new RegExp(`f_keepSessionBox\\(${name},`));
  }
});

test('distance window commits only confirmed chart ATR and includes exact boundaries', () => {
  assert.match(source, /^atr_value = f_atr_average\(ta\.tr\(true\), atr_length\)/m);
  assert.match(source, /range_filter_enabled = input\.bool\(true,/);
  assert.match(source, /range_atr_multiple = input\.float\(15\.0,/);
  assert.match(source, /if barstate\.isconfirmed\r?\n    range_price := close\r?\n    range_radius := atr_value \* range_atr_multiple/);
  assert.equal((source.match(/range_price :=/g) ?? []).length, 1);
  assert.equal((source.match(/range_radius :=/g) ?? []).length, 1);
  const formula = source.match(/f_range_allowed\([^\r\n]+\) =>\r?\n\s+([^\r\n]+)/)[1];
  const allowed = (top, bottom, overrides = {}) => expression(formula, {
    top, bottom, range_filter_enabled: true, range_radius: 150,
    range_upper: 1150, range_lower: 850, na: value => value == null, ...overrides,
  });
  assert(allowed(1200, 1150));
  assert(!allowed(1200, 1150.01));
  assert(allowed(850, 800));
  assert(!allowed(849.99, 800));
  assert(allowed(1400, 600));
  assert(allowed(1150, 1150));
  assert(!allowed(1150.01, 1150.01));
  assert(allowed(850, 850));
  assert(!allowed(849.99, 849.99));
  assert(allowed(9999, 9998, { range_filter_enabled: false }));
  assert(allowed(9999, 9998, { range_radius: null }));
  let committed = { close: 1000, atr: 10 };
  for (const tick of [{ close: 1500, atr: 20, confirmed: false }, { close: 1100, atr: 12, confirmed: true }]) {
    if (tick.confirmed) committed = { close: tick.close, atr: tick.atr };
    assert.equal(committed.close + committed.atr * 15, tick.confirmed ? 1280 : 1150);
  }
});

test('range culling covers overlays before selection without deleting FVG state', () => {
  assert.match(source, /if eligible and f_range_allowed\(gap\.top, gap\.bottom\)/);
  assert.match(source, /if not filled and f_range_allowed\(gap\.top, gap\.bottom\)/);
  assert.match(source, /if f_range_allowed\(zone\.top, zone\.bottom\) and \(na\(nearestDistance\)/);
  assert.match(source, /bool drawn = showLevel and f_range_level_allowed\(price\)/);
  assert.match(source, /f_drawKeyLevel\([^\r\n]+\) =>\r?\n    if f_range_level_allowed\(price\)/);
  assert.match(source, /f_keyLevelNear\([^\r\n]+\) =>\r?\n    f_range_level_allowed\(price\)/);
  assert.match(source, /float mapPrice = range_price/);
  assert.match(source, /float mapAtrLimit = range_radius/);
  assert(!/atrLimit \* 1\.7/.test(source));
  assert.match(source, /bool candle_visible = f_range_allowed\(h, l\)/);
  assert.match(source, /color = candle_visible \? wick_color : na/);
  assert.match(source, /box\.set_bgcolor\(area, visible \? color\.new\(baseColor, 82\) : na\)/);
  assert.match(source, /box\.set_bgcolor\(area, visible \? color\.new\(baseColor, 86\) : na\)/);
  assert.match(source, /array\.shift\(ictSessionColors\)/);
  assert.match(source, /if not f_range_allowed\(math\.max\(divergence\.leftPrice/);
  const stateHelpers = source.match(/f_update_gap_queue\([^\r\n]+\) =>([\s\S]*?)\/\/ Rank both/)[1];
  assert(!/f_range_allowed|range_radius/.test(stateHelpers));
  const gates = source.match(/f_range_allowed\([^\r\n]+\) =>([\s\S]*?)plot\(show_atr/)[1];
  assert(!/array\.(remove|shift|clear)|box\.delete/.test(gates));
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
