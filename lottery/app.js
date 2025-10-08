// 仙人微彩期望计算器（前端单页）
// 规则假设：九宫格填入1-9且不重复；玩家事先已揭示4个格子。
// 玩家最终需从三个方向各选一条线（横/竖/斜）共3条线，取每条线3数之和，对应赔付表求和作为总奖金。
// 我们计算在未知格子按等概率填入剩余数字排列的前提下，每条线的期望奖金，并给出期望最大的方向组合建议。

(function () {
  const boardEl = document.getElementById('board');
  const overlay = document.getElementById('overlay');
  const recommendEl = document.getElementById('recommend');
  const errEl = document.getElementById('error');
  const payoutLeft = document.getElementById('payoutL');
  const payoutRight = document.getElementById('payoutR');
  const previewEl = null;

  // 赔付表：和 -> 奖金（示例基于截图，缺失的和用常见表填充，可自行修改）
  const PAY = new Map([
    [6, 10000],
    [7, 36],
    [8, 720],
    [9, 360],
    [10, 80],
    [11, 252],
    [12, 108],
    [13, 72],
    [14, 54],
    [15, 180],
    [16, 72],
    [17, 180],
    [18, 119],
    [19, 36],
    [20, 306],
    [21, 1080],
    [22, 144],
    [23, 1800],
    [24, 3600]
  ]);

  // 9宫格索引到行列
  const idxToRC = (i) => [Math.floor(i / 3), i % 3];
  const rcToIdx = (r, c) => r * 3 + c;

  // 8条线（每条为3个索引）
  const LINES = [
    // rows
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    // cols
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    // diagonals
    [0, 4, 8],
    [2, 4, 6]
  ];

  // 三个方向的线索引集合
  const DIR_GROUPS = {
    row: [0, 1, 2],
    col: [3, 4, 5],
    diag: [6, 7]
  };

  // 构建UI格子
  const cells = [];
  for (let i = 0; i < 9; i++) {
    const div = document.createElement('div');
    div.className = 'cell';
    const inp = document.createElement('input');
    inp.inputMode = 'numeric';
    inp.maxLength = 1;
    inp.placeholder = '';
    inp.addEventListener('input', () => {
      // 仅允许1-9
      inp.value = inp.value.replace(/[^1-9]/g, '');
    });
    inp.addEventListener('focus', () => div.dataset.fixed = 'true');
    inp.addEventListener('blur', () => {
      if (!inp.value) div.dataset.fixed = 'false';
    });
    div.appendChild(inp);
    boardEl.appendChild(div);
    cells.push(inp);
  }

  function getKnown() {
    const used = new Set();
    const known = [];
    for (let i = 0; i < 9; i++) {
      const v = cells[i].value ? Number(cells[i].value) : 0;
      if (v) {
        if (v < 1 || v > 9 || used.has(v)) {
          throw new Error('输入必须是1-9且不重复');
        }
        used.add(v);
        known.push({ idx: i, val: v });
      }
    }
    if (known.length !== 4) throw new Error('请恰好填写4个格子');
    return known;
  }

  // 生成剩余数字数组
  function getRemainders(known) {
    const all = new Set([1,2,3,4,5,6,7,8,9]);
    for (const k of known) all.delete(k.val);
    return Array.from(all);
  }

  // 穷举排列（小规模，至多5! = 120）
  function* permutations(arr) {
    const a = arr.slice();
    const n = a.length;
    const c = new Array(n).fill(0);
    yield a.slice();
    let i = 0;
    while (i < n) {
      if (c[i] < i) {
        if (i % 2 === 0) [a[0], a[i]] = [a[i], a[0]]; else [a[c[i]], a[i]] = [a[i], a[c[i]]];
        yield a.slice();
        c[i]++;
        i = 0;
      } else {
        c[i] = 0; i++;
      }
    }
  }

  function sum(arr) { return arr.reduce((s, x) => s + x, 0); }

  function linePayout(values, line) {
    const s = values[line[0]] + values[line[1]] + values[line[2]];
    return PAY.get(s) ?? 0;
  }

  // 计算：给定4已知，未知按均匀排列，统计每条线的“和”分布与期望
  function computeStats(known) {
    const values = new Array(9).fill(0);
    for (const k of known) values[k.idx] = k.val;
    const emptyIdx = [];
    for (let i = 0; i < 9; i++) if (values[i] === 0) emptyIdx.push(i);
    const rem = getRemainders(known);

    const total = factorial(rem.length);
    const accum = new Array(LINES.length).fill(0);
    const counts = Array.from({ length: LINES.length }, () => ({})); // sum -> count

    for (const perm of permutations(rem)) {
      for (let j = 0; j < emptyIdx.length; j++) values[emptyIdx[j]] = perm[j];
      for (let li = 0; li < LINES.length; li++) {
        const s = values[LINES[li][0]] + values[LINES[li][1]] + values[LINES[li][2]];
        accum[li] += PAY.get(s) ?? 0;
        counts[li][s] = (counts[li][s] || 0) + 1;
      }
    }

    const ev = accum.map(x => x / total);
    return { ev, total, counts };
  }

  function factorial(n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }

  // 单线优先策略选择：先最大化P(sum=6)，否则最大化P(sum=24)，否则最大化EV
  function bestSingleLine(stats) {
    const { ev, total, counts } = stats;
    let bestIdx = -1; let bestP = -1;
    // 1) 优先和=6
    for (let i = 0; i < LINES.length; i++) {
      const p6 = (counts[i][6] || 0) / total;
      if (p6 > bestP + 1e-12) { bestP = p6; bestIdx = i; }
    }
    if (bestP > 0) return { index: bestIdx, reason: '优先博取 1+2+3', prob6: bestP, ev: ev[bestIdx] };
    // 2) 次选和=24
    bestIdx = -1; bestP = -1;
    for (let i = 0; i < LINES.length; i++) {
      const p24 = (counts[i][24] || 0) / total;
      if (p24 > bestP + 1e-12) { bestP = p24; bestIdx = i; }
    }
    if (bestP > 0) return { index: bestIdx, reason: '次选博取 7+8+9', prob24: bestP, ev: ev[bestIdx] };
    // 3) 否则按期望值最高
    let bestEV = -Infinity; bestIdx = -1;
    for (let i = 0; i < LINES.length; i++) {
      if (ev[i] > bestEV) { bestEV = ev[i]; bestIdx = i; }
    }
    return { index: bestIdx, reason: '无6/24可能，选期望最高', ev: ev[bestIdx] };
  }

  // 递归建议：在已知不足4格时，选择下一格使得未来指标[ P(sum=6), P(sum=24), EV ] 按字典序最大
  function suggestNextCell(known) {
    const memo = new Map();
    const keyOf = (vals) => {
      const arr = new Array(9).fill(0);
      for (const k of vals) arr[k.idx] = k.val;
      return arr.join('');
    };

    const usedDigits = (vals) => new Set(vals.map(v => v.val));
    const lexMax = (a, b) => {
      if (!b) return a; if (!a) return b;
      if (a.p6 !== b.p6) return a.p6 > b.p6 ? a : b;
      if (a.p24 !== b.p24) return a.p24 > b.p24 ? a : b;
      return a.ev >= b.ev ? a : b;
    };

    function recurse(state) {
      const key = keyOf(state);
      if (memo.has(key)) return memo.get(key);
      if (state.length >= 4) {
        const stats = computeStats(state);
        const best = bestSingleLine(stats);
        const li = best.index;
        const p6 = (stats.counts[li][6] || 0) / stats.total;
        const p24 = (stats.counts[li][24] || 0) / stats.total;
        const res = { bestPos: -1, p6, p24, ev: stats.ev[li] };
        memo.set(key, res); return res;
      }
      // 未满4格：选择一个空位，均匀考虑所有剩余数字
      const takenIdx = new Set(state.map(s => s.idx));
      const remainIdx = [];
      for (let i = 0; i < 9; i++) if (!takenIdx.has(i)) remainIdx.push(i);
      const used = usedDigits(state);
      const remainDigits = [];
      for (let d = 1; d <= 9; d++) if (!used.has(d)) remainDigits.push(d);

      let best = null;
      for (const pos of remainIdx) {
        let agg = { p6: 0, p24: 0, ev: 0 };
        for (const d of remainDigits) {
          const r = recurse([...state, { idx: pos, val: d }]);
          agg.p6 += r.p6; agg.p24 += r.p24; agg.ev += r.ev;
        }
        // 平均
        agg.p6 /= remainDigits.length; agg.p24 /= remainDigits.length; agg.ev /= remainDigits.length;
        const candidate = { bestPos: pos, ...agg };
        best = lexMax(best, candidate);
      }
      memo.set(key, best);
      return best;
    }

    return recurse(known);
  }

  function clearOverlay() { overlay.setAttribute('width','0'); overlay.setAttribute('height','0'); overlay.innerHTML = ''; }

  function drawBestLine(lineIndex) {
    // 计算棋盘每格中心点
    const cellSize = boardEl.querySelector('.cell').getBoundingClientRect();
    const wrapRect = document.getElementById('boardWrap').getBoundingClientRect();
    const boardRect = boardEl.getBoundingClientRect();
    const offsetX = boardRect.left - wrapRect.left;
    const offsetY = boardRect.top - wrapRect.top;
    const w = boardRect.width, h = boardRect.height;
    overlay.setAttribute('width', String(w));
    overlay.setAttribute('height', String(h));
    overlay.style.left = offsetX + 'px';
    overlay.style.top = offsetY + 'px';
    overlay.innerHTML = '';

    const centers = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const cell = boardEl.children[r*3 + c].getBoundingClientRect();
        centers.push({
          x: (cell.left - boardRect.left) + cell.width/2,
          y: (cell.top - boardRect.top) + cell.height/2
        });
      }
    }

    const [a, , c] = LINES[lineIndex];
    const p1 = centers[a];
    const p2 = centers[c];
    const path = document.createElementNS('http://www.w3.org/2000/svg','line');
    path.setAttribute('x1', p1.x);
    path.setAttribute('y1', p1.y);
    path.setAttribute('x2', p2.x);
    path.setAttribute('y2', p2.y);
    path.setAttribute('stroke', '#ff4d4f');
    path.setAttribute('stroke-width', '6');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('opacity', '0.9');
    overlay.appendChild(path);
  }

  function renderRecommend(best) {
    const name = (i) => ['R1','R2','R3','C1','C2','C3','D1','D2'][i];
    recommendEl.innerHTML = `
      <div>最佳组合：
        <span class="badge good">${name(best.pick.row)}</span>
        <span class="badge good">${name(best.pick.col)}</span>
        <span class="badge good">${name(best.pick.diag)}</span>
      </div>
      <div style="margin-top:6px">期望总奖金：<strong>${best.sum.toFixed(2)}</strong></div>
    `;
  }

  function syncPreview() {}

  // 自动计算：无按钮

  // 清空/随机/洗牌逻辑移除

  // 初始预览
  syncPreview();

  // 输入变更时自动给出“下一格建议”（当已填1-3格）
  boardEl.addEventListener('input', () => {
    try {
      const known = [];
      const used = new Set();
      for (let i = 0; i < 9; i++) {
        const v = cells[i].value ? Number(cells[i].value) : 0;
        if (v) { if (used.has(v)) return; used.add(v); known.push({ idx: i, val: v }); }
      }
      // 达到4格时，禁用所有空格（仅保留已填格可编辑）；少于4格时恢复可输入
      if (known.length >= 4) {
        for (let i = 0; i < 9; i++) {
          const filled = !!cells[i].value;
          cells[i].disabled = !filled; // 仅允许修改已填的4格
        }
      } else {
        for (let i = 0; i < 9; i++) cells[i].disabled = false;
      }
      // 无论当前状态，先清除上一轮绘制的线
      clearOverlay();
      highlightSuggestion(-1);
      if (known.length >= 1 && known.length < 4) {
        const sug = suggestNextCell(known);
        highlightSuggestion(sug.bestPos);
        const info = [];
        info.push(`<div>下一步建议开启：<span class=\"badge warn\">格 ${sug.bestPos + 1}</span></div>`);
        info.push(`<div class=\"hint\">E[P(1+2+3)] = ${(sug.p6*100).toFixed(2)}%，E[P(7+8+9)] = ${(sug.p24*100).toFixed(2)}%</div>`);
        info.push('<div class=\"hint\">继续按提示至4格，系统将自动计算</div>');
        recommendEl.innerHTML = info.join('');
      } else if (known.length === 4) {
        errEl.textContent = '';
        const stats = computeStats(known);
        const best = bestSingleLine(stats);
        renderRecommendSingle(best, stats);
        drawBestLine(best.index);
      } else { clearOverlay(); recommendEl.textContent = '—'; }
    } catch (_) {
      // 忽略临时输入错误
    }
  });

  function highlightSuggestion(pos) {
    const boxes = boardEl.querySelectorAll('.cell');
    boxes.forEach((b, i) => {
      if (i === pos) b.classList.add('suggest'); else b.classList.remove('suggest');
    });
  }

  function renderRecommendSingle(best, stats) {
    const name = (i) => ['R1','R2','R3','C1','C2','C3','D1','D2'][i];
    const parts = [];
    parts.push(`<div>推荐单线：<span class="badge good">${name(best.index)}</span></div>`);
    if (best.prob6 !== undefined) parts.push(`<div class="hint">P(1+2+3) = ${(best.prob6*100).toFixed(2)}%</div>`);
    if (best.prob24 !== undefined) parts.push(`<div class="hint">P(7+8+9) = ${(best.prob24*100).toFixed(2)}%</div>`);
    parts.push(`<div style="margin-top:6px">期望奖金：<strong>${best.ev.toFixed(2)}</strong>（${best.reason}）</div>`);
    recommendEl.innerHTML = parts.join('');
  }

  // 渲染奖励一览（两列）
  (function renderPayoutTable(){
    if (!payoutLeft || !payoutRight) return;
    const keys = Array.from(PAY.keys()).sort((a,b)=>a-b);
    const mid = Math.ceil(keys.length / 2);
    const render = (ks) => {
      const rows = [];
      rows.push('<tr><th>合计</th><th class="r">金碟币</th></tr>');
      for (const k of ks) rows.push(`<tr><td>${k}</td><td class="r">${PAY.get(k)}</td></tr>`);
      return rows.join('');
    };
    payoutLeft.innerHTML = render(keys.slice(0, mid));
    payoutRight.innerHTML = render(keys.slice(mid));
  })();
})();


