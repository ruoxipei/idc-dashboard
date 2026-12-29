/* IDC PRC Dashboard — 单文件 SPA, 数据外挂 JSON */

// ================== 全局状态 ==================
let DATA = null;            // 当前加载的数据
let STATE = {
  selectedBrands: ['华为','小米','OPPO','vivo','荣耀','Apple'],
  startMonth: null,         // YYYY-MM, 由数据加载后自动初始化
  endMonth: null,           // YYYY-MM
  selectedModels: new Set(),
  priceView: 'market',
  activePreset: null,
  flagshipPair: 'all',
  flagshipMonths: 6
};

// ================== 工具函数 ==================
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const fmtW = (n) => (n/10000).toFixed(1);
const fmtPct = (n) => (n>=0?'+':'') + n.toFixed(1) + '%';
const fmt0 = (n) => Math.round(n).toLocaleString();
// 自适应单位：≥1亿用"亿"，否则用"万"。返回 {val, unit}
const fmtAuto = (n) => {
  const abs = Math.abs(n);
  if (abs >= 1e8) return { val: (n/1e8).toFixed(2), unit: '亿' };
  return { val: (n/10000).toFixed(1), unit: '万' };
};
const fmtAutoStr = (n, suffix='台') => {
  const o = fmtAuto(n);
  return `${o.val} ${o.unit}${suffix}`;
};

function showStatus(msg, ms=1800) {
  const el = $('#status');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showStatus._t);
  showStatus._t = setTimeout(()=>el.classList.remove('show'), ms);
}

// === 时间相关 ===
function monthToIdx(m) { return DATA.meta.months.indexOf(m); }
function idxToMonth(i) { return DATA.meta.months[i]; }
function shiftMonth(m, delta) {
  const [y, mn] = m.split('-').map(Number);
  const d = new Date(y, mn - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}

// 当前选中的月份序列
function getMonthsInRange() {
  if (!STATE.startMonth || !STATE.endMonth) return DATA.meta.months;
  const i1 = monthToIdx(STATE.startMonth);
  const i2 = monthToIdx(STATE.endMonth);
  if (i1 < 0 || i2 < 0) return DATA.meta.months;
  return DATA.meta.months.slice(Math.min(i1,i2), Math.max(i1,i2)+1);
}

function expandMonthsToMin(xs, minBars) {
  if (!xs.length || xs.length >= minBars) return xs;
  const allMonths = DATA.meta.months;
  const lastIdx = allMonths.indexOf(xs[xs.length - 1]);
  if (lastIdx < 0) return xs;
  const startIdx = Math.max(0, lastIdx - minBars + 1);
  return allMonths.slice(startIdx, lastIdx + 1);
}

// 对比期：YoY = 起止各回退 12 个月
function getPrevMonths() {
  const xs = getMonthsInRange();
  return xs.map(m => shiftMonth(m, -12));
}

function quarterOf(m) { const [y,mn] = m.split('-').map(Number); return `${y}Q${Math.ceil(mn/3)}`; }

function getQuarterMonths(q) {
  const m = q.match(/(\d{4})Q(\d)/);
  if (!m) return [];
  const y = +m[1], qn = +m[2];
  return [(qn-1)*3+1, (qn-1)*3+2, (qn-1)*3+3].map(x=>`${y}-${String(x).padStart(2,'0')}`);
}

// 全局品牌配色（前端覆盖，确保统一）
const BRAND_COLORS = {
  '华为':   '#c8102e',  // 深红
  '小米':   '#ff8c00',  // 橙
  'OPPO':   '#5cb85c',  // 绿
  'vivo':   '#1f8efa',  // 亮蓝
  '荣耀':   '#7dc8f7',  // 浅蓝
  'Apple':  '#a8a8a8',  // 中灰
  '其他品牌':'#e5e7eb'   // 极浅灰（白）
};
function brandColor(b) { return BRAND_COLORS[b] || (DATA && DATA.meta.brandColors[b]) || '#94a3b8'; }

// 描述当前时间区间
function periodDesc() {
  const xs = getMonthsInRange();
  if (xs.length === 0) return '--';
  if (xs.length === 1) return xs[0];
  return `${xs[0]} ~ ${xs[xs.length-1]} (${xs.length}个月)`;
}

function comparePeriodDesc() {
  const xs = getMonthsInRange();
  if (xs.length === 0) return '--';
  const prev = xs.map(m => shiftMonth(m, -12));
  if (prev.length === 1) return `去年同月 ${prev[0]}`;
  return `去年同期 ${prev[0]} ~ ${prev[prev.length-1]}`;
}

// ================== 数据加载 ==================
async function loadData(url='data/latest.json') {
  showStatus('加载数据中...');
  try {
    const res = await fetch(url + (url.includes('?')?'&':'?') + 't=' + Date.now());
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    DATA = await res.json();
    // 并行加载海外/新闻数据（失败不阻塞）
    loadOverseasData();
    loadNewsData();
    afterDataLoaded();
    showStatus(`✅ 加载成功 (${DATA.meta.period})`);
  } catch (e) {
    showStatus(`❌ 加载失败: ${e.message}`, 4000);
    console.error(e);
  }
}

let OVERSEAS = null;
let OVERSEAS_STATE = { period: null };
async function loadOverseasData() {
  try {
    const res = await fetch('data/overseas_2026Q3.json?t=' + Date.now());
    if (!res.ok) return;
    OVERSEAS = await res.json();
    OVERSEAS_STATE.period = OVERSEAS.meta.defaultPeriod
      || OVERSEAS.meta.quarters[OVERSEAS.meta.quarters.length - 1];
    buildOverseasPeriodBtns();
    if (DATA) renderOverseas();
  } catch (e) { console.warn('海外数据加载失败:', e); }
}

let NEWS = { week: null, month: null };
let NEWS_STATE = { region: 'domestic', period: 'week' };
async function loadNewsData() {
  const t = Date.now(); // cache-bust
  try {
    const resW = await fetch('data/news_2026-W17.json?t=' + t);
    if (resW.ok) NEWS.week = await resW.json();
    try {
      const resM = await fetch('data/news_2026-04.json?t=' + t);
      if (resM.ok) NEWS.month = await resM.json();
    } catch(_) {}
    if (!NEWS.month) NEWS.month = NEWS.week;
    renderNews();
  } catch (e) { console.warn('新闻数据加载失败:', e); }
}

function afterDataLoaded() {
  $('#periodLabel').textContent = DATA.meta.period;
  $('#monthRange').textContent = `${DATA.meta.months[0]} ~ ${DATA.meta.months.slice(-1)[0]}`;
  $('#modelCount').textContent = DATA.models.length;
  // 默认：最新 6 个月（月度走势更易读）
  const ms = DATA.meta.months;
  STATE.startMonth = ms[Math.max(0, ms.length-6)];
  STATE.endMonth = ms[ms.length-1];
  buildBrandPills();
  buildMonthSelectors();
  buildFlagshipControls();
  populatePeriodSelect();
  updateComparePeriodLabel();
  setActivePreset('latest6');
  renderAll();
}

function buildMonthSelectors() {
  const months = DATA.meta.months;
  const startSel = $('#startMonth'), endSel = $('#endMonth');
  const opts = months.map(m => `<option value="${m}">${m}</option>`).join('');
  startSel.innerHTML = opts;
  endSel.innerHTML = opts;
  startSel.value = STATE.startMonth;
  endSel.value = STATE.endMonth;
}

function updateComparePeriodLabel() {
  $('#comparePeriod').textContent = comparePeriodDesc();
}

const FLAGSHIP_PAIRS = [
  { key:'huawei_mate', label:'华为 Mate', cur:'华为 Mate 80 系列', prev:'华为 Mate 70 系列' },
  { key:'huawei_pura', label:'华为 Pura', cur:'华为 Pura 80 系列', prev:'华为 Pura 70 系列' },
  { key:'xiaomi_num', label:'小米 数字', cur:'小米 17 系列', prev:'小米 15 系列' },
  { key:'oppo_findx', label:'OPPO Find X', cur:'OPPO Find X9 系列', prev:'OPPO Find X8 系列' },
  { key:'vivo_x', label:'vivo X', cur:'vivo X300 系列', prev:'vivo X200 系列' },
  { key:'honor_magic', label:'荣耀 Magic', cur:'荣耀 Magic 8 系列', prev:'荣耀 Magic 7 系列' }
];

function buildFlagshipControls() {
  const pairSel = $('#flagshipPairSelect');
  if (!pairSel) return;
  pairSel.innerHTML = '<option value="all">全部系列</option>' + FLAGSHIP_PAIRS.map(p => `<option value="${p.key}">${p.label}：${p.cur.replace(/^.*? /,'')} vs ${p.prev.replace(/^.*? /,'')}</option>`).join('');
  pairSel.value = STATE.flagshipPair;
  const monthSel = $('#flagshipMonthsSelect');
  if (monthSel) monthSel.value = String(STATE.flagshipMonths);
}

function buildBrandPills() {
  const wrap = $('#brandPills');
  wrap.innerHTML = '';
  DATA.meta.brandOrder.forEach(b => {
    const c = brandColor(b);
    // 颜色过浅时（如 Apple/其他品牌），active 文字用深色避免不可读
    const isLight = ['#a8a8a8','#e5e7eb','#7dc8f7','#cbd5e1'].includes(c);
    const activeText = isLight ? '#1e293b' : '#fff';
    const pill = document.createElement('span');
    pill.className = 'brand-pill' + (STATE.selectedBrands.includes(b) ? ' active' : '');
    pill.textContent = b;
    pill.style.borderColor = c;
    pill.style.background = STATE.selectedBrands.includes(b) ? c : '#fff';
    pill.style.color = STATE.selectedBrands.includes(b) ? activeText : (isLight ? '#475569' : c);
    pill.onclick = () => {
      const idx = STATE.selectedBrands.indexOf(b);
      if (idx >= 0) STATE.selectedBrands.splice(idx, 1);
      else STATE.selectedBrands.push(b);
      buildBrandPills();
      renderAll();
    };
    wrap.appendChild(pill);
  });
}

async function populatePeriodSelect() {
  // 简易实现：硬编码当前可用的（无 server 列目录能力）
  const periods = [DATA.meta.period];
  const sel = $('#periodSelect');
  sel.innerHTML = periods.map(p => `<option value="${p}">${p}</option>`).join('');
}

// ================== 渲染调度 ==================
function renderAll() {
  if (!DATA) return;
  renderOverview();
  renderBrand();
  renderModel();
  renderPrice();
  renderHarmony();
  renderOverseas();
}

// ================== Tab 1: 总览 ==================
function renderOverview() {
  const xs = getMonthsInRange();
  if (xs.length === 0) return;

  // 当期 = 时间范围内合计；同期 = 各回退12月
  const prevXs = getPrevMonths();
  const periodLabel = periodDesc();

  // ===== 第一行：两张大卡 =====
  // 大卡A：当期总出货量（含全部品牌：HMOVR+Apple+其他品牌，作为权威总量口径）
  let totCur = 0, totPrev = 0;
  DATA.meta.brandOrder.forEach(b => {
    xs.forEach(m => totCur += DATA.groupMonthly[b]?.[m] || 0);
    prevXs.forEach(m => totPrev += DATA.groupMonthly[b]?.[m] || 0);
  });
  const totYoy = totPrev ? ((totCur/totPrev-1)*100) : null;
  const yoyCls = totYoy == null ? '' : (totYoy >= 0 ? 'pos-w' : 'neg-w');
  const yoyStr = totYoy == null ? '-' : fmtPct(totYoy);

  // 大卡B：今年累计 (YTD) — 取最新月所在年的 1月 ~ 最新月（同样含全部品牌）
  const lastM = DATA.meta.months[DATA.meta.months.length-1];
  const curYear = lastM.slice(0, 4);
  const ytdMonths = DATA.meta.months.filter(m => m.startsWith(curYear));
  const ytdPrevMonths = ytdMonths.map(m => shiftMonth(m, -12));
  let ytdCur = 0, ytdPrev = 0;
  DATA.meta.brandOrder.forEach(b => {
    ytdMonths.forEach(m => ytdCur += DATA.groupMonthly[b]?.[m] || 0);
    ytdPrevMonths.forEach(m => ytdPrev += DATA.groupMonthly[b]?.[m] || 0);
  });
  const ytdYoy = ytdPrev ? ((ytdCur/ytdPrev-1)*100) : null;
  const ytdYoyCls = ytdYoy == null ? '' : (ytdYoy >= 0 ? 'pos-w' : 'neg-w');
  const ytdLabel = `${ytdMonths[0]} ~ ${ytdMonths[ytdMonths.length-1]} (${ytdMonths.length}个月)`;

  const totCurFmt = fmtAuto(totCur), ytdCurFmt = fmtAuto(ytdCur);
  const totPrevFmt = fmtAuto(totPrev), ytdPrevFmt = fmtAuto(ytdPrev);
  const totAvgFmt = fmtAuto(totCur/xs.length), ytdAvgFmt = fmtAuto(ytdCur/ytdMonths.length);
  $('#overviewKpiTotal').innerHTML = `
    <div class="kpi-total">
      <div class="left">
        <div>
          <div class="label-big">当期总出货量</div>
          <div class="value-big">${totCurFmt.val} <span class="unit">${totCurFmt.unit}台</span></div>
        </div>
        <div style="font-size:11.5px; opacity:0.85;">${periodLabel}</div>
      </div>
      <div class="compare">
        <div class="item">同期: <b>${totPrevFmt.val}</b> ${totPrevFmt.unit}</div>
        <div class="item">YoY: <b class="${yoyCls}">${yoyStr}</b></div>
        <div class="item">月均: <b>${totAvgFmt.val}</b> ${totAvgFmt.unit}</div>
      </div>
    </div>
    <div class="kpi-total alt">
      <div class="left">
        <div>
          <div class="label-big">📅 今年累计 (${curYear} YTD)</div>
          <div class="value-big">${ytdCurFmt.val} <span class="unit">${ytdCurFmt.unit}台</span></div>
        </div>
        <div style="font-size:11.5px; opacity:0.85;">${ytdLabel}</div>
      </div>
      <div class="compare">
        <div class="item">去年同期: <b>${ytdPrevFmt.val}</b> ${ytdPrevFmt.unit}</div>
        <div class="item">YoY: <b class="${ytdYoyCls}">${ytdYoy == null ? '-' : fmtPct(ytdYoy)}</b></div>
        <div class="item">月均: <b>${ytdAvgFmt.val}</b> ${ytdAvgFmt.unit}</div>
      </div>
    </div>
  `;

  // ===== HMOVR 厂商小卡（不含 Apple、不含其他品牌） =====
  const brandKpis = [];
  ['华为','小米','OPPO','vivo','荣耀'].forEach(b => {
    if (!STATE.selectedBrands.includes(b)) return;
    let cur = 0, prev = 0;
    xs.forEach(m => cur += DATA.groupMonthly[b]?.[m] || 0);
    prevXs.forEach(m => prev += DATA.groupMonthly[b]?.[m] || 0);
    const yoy = prev ? ((cur/prev-1)*100) : null;
    const share = totCur ? (cur/totCur*100) : 0;
    brandKpis.push({ b, cur, yoy, share, color: brandColor(b) });
  });
  $('#overviewKpiBrands').innerHTML = brandKpis.map(k => {
    const cls = k.yoy == null ? 'flat' : (k.yoy >= 0 ? 'pos' : 'neg');
    const yoyStr = k.yoy == null ? '-' : fmtPct(k.yoy);
    const f = fmtAuto(k.cur);
    return `<div class="kpi" style="border-left-color:${k.color}">
      <div class="label">${k.b}</div>
      <div class="value">${f.val} <span style="font-size:13px; font-weight:500; color:#94a3b8;">${f.unit}</span></div>
      <div class="delta ${cls}">YoY ${yoyStr} ｜ 份额 ${k.share.toFixed(1)}%</div>
    </div>`;
  }).join('');

  // ===== 月度堆叠图（柱内显示份额%，柱顶显示总量，顶部加YoY折线） =====
  // 默认始终展示至少6个柱子：若筛选区间 <6 个月，往前补齐到6个月
  // 若筛选区间 >=6 个月，则按实际数量展示
  const MIN_BARS = 6;
  const chartXs = expandMonthsToMin(xs, MIN_BARS);
  const chartPrevXs = chartXs.map(m => shiftMonth(m, -12));

  // 每月各品牌出货：总览堆叠图自动补「其他品牌」，确保柱顶总量与大卡全市场口径一致
  const stackBrands = [...STATE.selectedBrands];
  if (!stackBrands.includes('其他品牌')) stackBrands.push('其他品牌');
  const monthTotals = chartXs.map(m => {
    let s = 0;
    stackBrands.forEach(b => s += DATA.groupMonthly[b]?.[m] || 0);
    return s / 10000; // 万台
  });
  // YoY 数组
  const monthYoy = chartXs.map((m, i) => {
    const prevM = chartPrevXs[i];
    let cur = 0, prev = 0;
    stackBrands.forEach(b => {
      cur += DATA.groupMonthly[b]?.[m] || 0;
      prev += DATA.groupMonthly[b]?.[prevM] || 0;
    });
    return prev ? ((cur/prev-1)*100) : null;
  });

  // 每个厂商一组堆叠柱，柱内文本=份额%
  const stackTraces = stackBrands.map(b => {
    const ys = chartXs.map(m => (DATA.groupMonthly[b]?.[m] || 0) / 10000);
    const txts = chartXs.map((m, i) => {
      const total = monthTotals[i];
      if (total === 0) return '';
      const pct = (ys[i] / total) * 100;
      return pct >= 4 ? pct.toFixed(0) + '%' : ''; // 占比 < 4% 不显示，避免拥挤
    });
    return {
      x: chartXs, y: ys, name: b, type: 'bar',
      marker: { color: brandColor(b) },
      text: txts, textposition: 'inside',
      textfont: { size: 11, color: '#fff', weight: 700 },
      insidetextanchor: 'middle',
      hovertemplate: '%{x}<br>'+b+': %{y:.1f} 万 (%{text})<extra></extra>',
      yaxis: 'y'
    };
  });

  // 柱顶总量数字（透明 scatter + 文本）
  stackTraces.push({
    x: chartXs, y: monthTotals,
    text: monthTotals.map(v => Math.round(v).toString()),
    textposition: 'top center',
    textfont: { size: 12, color: '#1e3a8a', weight: 700 },
    mode: 'text', type: 'scatter',
    showlegend: false, hoverinfo: 'skip', cliponaxis: false,
    yaxis: 'y'
  });

  // 顶部 YoY 折线（独立 y2 轴）
  stackTraces.push({
    x: chartXs,
    y: monthYoy,
    name: 'YoY',
    type: 'scatter',
    mode: 'lines+markers+text',
    line: { color: '#0ea5e9', width: 2 },
    marker: { color: '#0ea5e9', size: 7 },
    text: monthYoy.map(v => v == null ? '' : (v >= 0 ? '+' : '') + Math.round(v) + '%'),
    textposition: 'top center',
    textfont: { size: 10, color: '#0ea5e9', weight: 600 },
    yaxis: 'y2',
    hovertemplate: '%{x}<br>YoY: %{text}<extra></extra>',
    cliponaxis: false
  });

  Plotly.newPlot('chartMonthlyStack', stackTraces, {
    barmode: 'stack',
    yaxis: { title: '出货量 (万台)', automargin: true, domain: [0, 0.82] },
    yaxis2: {
      title: { text: 'YoY (%)', font: { size: 10, color: '#0ea5e9' } },
      ticksuffix: '%', side: 'left',
      domain: [0.88, 1], showgrid: false, zeroline: true,
      zerolinecolor: '#cbd5e1', tickfont: { size: 9, color: '#0ea5e9' }
    },
    xaxis: {
      type: 'category',
      tickmode: 'array',
      tickvals: chartXs,
      ticktext: chartXs.map(m => m.slice(5)+'\n'+m.slice(0,4)), // "01\n2026"
      tickfont: { size: 10 }
    },
    legend: { orientation: 'h', y: -0.18, font: { size: 11 } },
    margin: { t: 30, b: 70, l: 60, r: 30 },
    bargap: 0.55
  }, { responsive: true, displayModeBar: false });

  // ===== TOP10 机型（按时间范围合计，仅 HMOVR） =====
  const HMOVR = ['华为','小米','OPPO','vivo','荣耀'];
  const modelInRange = DATA.models.map(m => {
    let u = 0;
    xs.forEach(mo => u += m.byMonth[mo] || 0);
    return { ...m, periodUnits: u };
  }).filter(m => m.periodUnits > 0
    && HMOVR.includes(m.group)
    && STATE.selectedBrands.includes(m.group)
  ).sort((a,b)=>b.periodUnits-a.periodUnits).slice(0,10);

  Plotly.newPlot('chartTopModel', [{
    x: modelInRange.map(m => m.periodUnits/10000),
    y: modelInRange.map(m => `${m.brand} ${m.model}`),
    type:'bar', orientation:'h',
    marker:{color: modelInRange.map(m => brandColor(m.group))},
    text: modelInRange.map(m => fmtW(m.periodUnits)+'万'),
    textposition:'outside',
    cliponaxis: false
  }], {
    yaxis:{autorange:'reversed', automargin:true},
    margin:{t:30, b:30, l:140, r:80},
    title: { text: periodLabel, font: { size: 11, color: '#64748b' }, x: 0, xanchor: 'left' }
  }, {responsive:true, displayModeBar:false});

  // ===== YTD 累计明细表（仅展示合计/同期/YoY/份额，不再列各月明细） =====
  // 总计行口径 = 大卡口径（含全部品牌），与顶部大卡一致
  const ytdTbl = $('#overviewYtdTable');
  let ytdHtml = `<thead><tr><th>厂商</th>`;
  ytdHtml += `<th>${curYear} YTD 合计</th><th>去年同期</th><th>YoY</th><th>份额</th></tr></thead><tbody>`;
  // 总计：用 brandOrder 全量（= 大卡口径）
  let ytdGrand = 0, ytdGrandPrev = 0;
  DATA.meta.brandOrder.forEach(b => {
    ytdMonths.forEach(m => ytdGrand += DATA.groupMonthly[b]?.[m] || 0);
    ytdPrevMonths.forEach(m => ytdGrandPrev += DATA.groupMonthly[b]?.[m] || 0);
  });
  // 各厂商行：selectedBrands + 其他品牌（让数据闭环与大卡一致）
  const ytdRowBrands = [...STATE.selectedBrands];
  if (!ytdRowBrands.includes('其他品牌')) ytdRowBrands.push('其他品牌');
  ytdRowBrands.forEach(b => {
    ytdHtml += `<tr><td><span style="display:inline-block;width:10px;height:10px;background:${brandColor(b)};border-radius:50%;margin-right:6px;"></span>${b}</td>`;
    let cur=0, prev=0;
    ytdMonths.forEach(m => cur += DATA.groupMonthly[b]?.[m] || 0);
    ytdPrevMonths.forEach(m => prev += DATA.groupMonthly[b]?.[m] || 0);
    const yoy = prev ? ((cur/prev-1)*100) : null;
    const share = ytdGrand ? (cur/ytdGrand*100) : 0;
    ytdHtml += `<td><b>${fmtW(cur)}</b></td><td>${fmtW(prev)}</td>
      <td class="${yoy>=0?'pos':'neg'}">${yoy==null?'-':fmtPct(yoy)}</td>
      <td>${share.toFixed(1)}%</td></tr>`;
  });
  const grandYoy = ytdGrandPrev ? ((ytdGrand/ytdGrandPrev-1)*100) : null;
  ytdHtml += `<tr class="total-row"><td>全市场总计 (含其他品牌)</td>`;
  ytdHtml += `<td><b>${fmtW(ytdGrand)}</b></td><td>${fmtW(ytdGrandPrev)}</td>
    <td class="${grandYoy>=0?'pos':'neg'}">${grandYoy==null?'-':fmtPct(grandYoy)}</td>
    <td>100.0%</td></tr></tbody>`;
  ytdTbl.innerHTML = ytdHtml;

  // ===== 月度明细表（按时间范围 + YoY） =====
  // 始终包含"其他品牌"让数字闭环（= 大卡全市场口径）
  const tbl = $('#overviewMonthlyTable');
  let html = '<thead><tr><th>厂商</th>';
  xs.forEach(m => html += `<th>${m}</th>`);
  html += `<th>当期合计</th><th>YoY</th></tr></thead><tbody>`;
  // 展示行：selectedBrands + 其他品牌（如果不在 selectedBrands 里）
  const rowBrands = [...STATE.selectedBrands];
  if (!rowBrands.includes('其他品牌')) rowBrands.push('其他品牌');
  rowBrands.forEach(b => {
    html += `<tr><td><span style="display:inline-block;width:10px;height:10px;background:${brandColor(b)};border-radius:50%;margin-right:6px;"></span>${b}</td>`;
    xs.forEach(m => html += `<td>${fmtW(DATA.groupMonthly[b]?.[m]||0)}</td>`);
    let cur=0, prev=0;
    xs.forEach(m => cur += DATA.groupMonthly[b]?.[m] || 0);
    prevXs.forEach(m => prev += DATA.groupMonthly[b]?.[m] || 0);
    const yoy = prev ? ((cur/prev-1)*100) : null;
    html += `<td><b>${fmtW(cur)}</b></td><td class="${yoy>=0?'pos':'neg'}">${yoy==null?'-':fmtPct(yoy)}</td></tr>`;
  });
  html += `<tr class="total-row"><td>全市场总计 (含其他品牌)</td>`;
  xs.forEach(m => {
    let s = 0;
    DATA.meta.brandOrder.forEach(b => s += DATA.groupMonthly[b]?.[m] || 0);
    html += `<td>${fmtW(s)}</td>`;
  });
  let qtotCur=0, qtotPrev=0;
  xs.forEach(m => DATA.meta.brandOrder.forEach(b => qtotCur += DATA.groupMonthly[b]?.[m] || 0));
  prevXs.forEach(m => DATA.meta.brandOrder.forEach(b => qtotPrev += DATA.groupMonthly[b]?.[m] || 0));
  const tYoy = qtotPrev ? ((qtotCur/qtotPrev-1)*100) : null;
  html += `<td><b>${fmtW(qtotCur)}</b></td><td class="${tYoy>=0?'pos':'neg'}">${tYoy==null?'-':fmtPct(tYoy)}</td></tr>`;
  html += '</tbody>';
  tbl.innerHTML = html;
}

// ================== Tab 2: 厂商深钻 ==================
function renderBrand() {
  const xs = getMonthsInRange();
  const periodLabel = periodDesc();
  const sel = STATE.selectedBrands.filter(b => b !== '其他品牌');

  // 月度对比：维度转置 —— 横轴=厂商，每月一组柱
  // 月份按时间顺序用蓝→红渐变（早→近），强化时间感
  function monthGradient(idx, total) {
    if (total <= 1) return '#1e3a8a';
    const t = idx / (total - 1);
    // 早期：浅蓝 #93c5fd → 中期：紫 #6d28d9 → 近期：红 #dc2626
    const lerp = (a,b,k) => Math.round(a + (b-a)*k);
    let r, g, b;
    if (t < 0.5) {
      const k = t * 2;
      r = lerp(147, 109, k); g = lerp(197, 40, k); b = lerp(253, 217, k);
    } else {
      const k = (t - 0.5) * 2;
      r = lerp(109, 220, k); g = lerp(40, 38, k); b = lerp(217, 38, k);
    }
    return `rgb(${r},${g},${b})`;
  }
  const traces = xs.map((m, i) => ({
    x: sel,
    y: sel.map(b => (DATA.groupMonthly[b]?.[m] || 0) / 10000),
    name: m, type:'bar',
    marker:{color: monthGradient(i, xs.length)},
    hovertemplate: '%{x}<br>'+m+': %{y:.1f} 万<extra></extra>'
  }));
  Plotly.newPlot('chartBrandTrend', traces, {
    barmode:'group',
    yaxis:{title:'出货量 (万台)', automargin:true},
    xaxis:{type:'category', tickfont:{size:12, color:'#1e293b'}, tickangle:0},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    margin:{t:20, b:60, l:55, r:30},
    bargap:0.25, bargroupgap:0.06
  }, {responsive:true, displayModeBar:false});

  // $500+ 高端段份额演变（按季度）—— 已搬到价格段 section 用 chartPriceHigh 渲染，这里不再单独渲染
  // 留空以兼容历史代码引用

  // 各品牌 TOP10
  const brandsToShow = sel.slice(0, 5); // 最多展示 5 家
  const top10Traces = [];
  const ann = [];
  const N = brandsToShow.length;
  if (N === 0) {
    Plotly.purge('chartBrandTop10');
    $('#chartBrandTop10').innerHTML = '<div class="empty">请在顶部至少选择一个厂商</div>';
  } else {
    // 加大子图间距，避免左侧标签与上一子图柱体重叠
    const xGap = 0.06;
    const xSlot = (1 - xGap*(N-1)) / N;
    brandsToShow.forEach((b, idx) => {
      const xL = idx * (xSlot + xGap);
      const xR = xL + xSlot;
      const top = DATA.models.filter(m => m.group === b).map(m => {
        let u = 0;
        xs.forEach(mo => u += m.byMonth[mo] || 0);
        return { model: `${m.brand}/${m.model}`, units: u };
      }).filter(m => m.units > 0).sort((a,c)=>c.units-a.units).slice(0,10);
      const i = idx+1;
      const xKey = idx===0?'x':'x'+i, yKey = idx===0?'y':'y'+i;
      top10Traces.push({
        x: top.map(t=>t.units/10000),
        // 完全去掉品牌前缀，仅保留机型名（如 Mate 80 / 17 Pro Max）
        y: top.map(t=>{
          // 去除 brand/ 前缀（如 "Huawei/" "Xiaomi/" "OnePlus/"）
          let name = t.model.replace(/^[^\/]+\//, '');
          return name.length > 14 ? name.slice(0, 14) + '…' : name;
        }),
        type:'bar', orientation:'h',
        marker:{color: brandColor(b)},
        text: top.map(t=>fmtW(t.units)),
        // 数值放柱内右侧，避免溢出到下一子图
        textposition:'inside',
        insidetextanchor:'end',
        textfont:{size:9, color:'#fff'},
        constraintext:'inside',
        xaxis: xKey, yaxis: yKey, showlegend: false, name: b,
        hovertemplate: '%{y}: %{x:.1f}万<extra></extra>'
      });
      ann.push({
        text: `<b style="color:${brandColor(b)}">${b}</b>`,
        xref:'paper', yref:'paper', x: xL, y: 1.02,
        xanchor:'left', yanchor:'bottom', showarrow:false, font:{size:13}
      });
    });
    const layout = {
      margin:{t:40, l:10, r:10, b:10}, height: 420,
      annotations: ann, showlegend: false,
      title: { text: periodLabel, font: { size: 11, color: '#64748b' }, x: 0, xanchor: 'left', y: 0.995 }
    };
    brandsToShow.forEach((b, idx) => {
      const xL = idx * (xSlot + xGap);
      const xR = xL + xSlot;
      const i = idx+1;
      const xKey = idx===0?'xaxis':'xaxis'+i, yKey = idx===0?'yaxis':'yaxis'+i;
      // 隐藏 X 轴刻度数值（柱内已显示数值）
      layout[xKey] = { domain:[xL,xR], anchor: idx===0?'y':'y'+i, automargin:true, showticklabels:false, showgrid:false, zeroline:false };
      layout[yKey] = { domain:[0,1], anchor: idx===0?'x':'x'+i, autorange:'reversed', automargin:true, tickfont:{size:9}, showgrid:false };
    });
    Plotly.newPlot('chartBrandTop10', top10Traces, layout, {responsive:true, displayModeBar:false});
  }
}

// ================== Tab 3: 机型分析 ==================
function renderModel() {
  searchModel();
  renderModelLifecycle();
  renderFlagshipBar();
}

function searchModel() {
  const kw = ($('#modelSearch').value || '').trim().toLowerCase();
  let list = DATA.models.slice(0, 100); // 默认前100
  if (kw) list = DATA.models.filter(m => `${m.brand} ${m.model}`.toLowerCase().includes(kw));
  list = list.slice(0, 60);
  let html = '<thead><tr><th></th><th>厂商</th><th>品牌</th><th>机型</th><th>累计(万)</th><th>价格段</th><th>上市</th></tr></thead><tbody>';
  list.forEach(m => {
    const key = `${m.company}|${m.brand}|${m.model}`;
    const checked = STATE.selectedModels.has(key) ? 'checked' : '';
    html += `<tr><td><input type="checkbox" data-key="${encodeURIComponent(key)}" ${checked} onchange="toggleModel(this)"></td>
      <td><span style="display:inline-block;width:10px;height:10px;background:${brandColor(m.group)};border-radius:50%;margin-right:6px;"></span>${m.group}</td>
      <td>${m.brand}</td><td>${m.model}</td>
      <td>${fmtW(m.total)}</td><td style="font-size:11px;">${m.priceBand||'-'}</td><td style="font-size:11px;">${m.launchDate||'-'}</td></tr>`;
  });
  html += '</tbody>';
  $('#modelSearchTable').innerHTML = html;
}

function toggleModel(checkbox) {
  const key = decodeURIComponent(checkbox.dataset.key);
  if (checkbox.checked) {
    if (STATE.selectedModels.size >= 6) {
      checkbox.checked = false;
      showStatus('最多选 6 个机型', 2000); return;
    }
    STATE.selectedModels.add(key);
  } else {
    STATE.selectedModels.delete(key);
  }
  renderModelLifecycle();
}

function renderModelLifecycle() {
  if (STATE.selectedModels.size === 0) {
    Plotly.purge('chartModelLifecycle');
    $('#chartModelLifecycle').innerHTML = '<div class="empty">在上方表格勾选机型查看生命周期对比</div>';
    return;
  }
  const lcM = ['M0','M1','M2','M3','M4','M5','M6','M7','M8','M9','M10','M11'];
  const palette = ['#dc2626','#f59e0b','#10b981','#3b82f6','#8b5cf6','#0ea5e9'];
  const traces = [];
  let i = 0;
  STATE.selectedModels.forEach(key => {
    const m = DATA.models.find(x => `${x.company}|${x.brand}|${x.model}` === key);
    if (!m || !m.launchDate) return;
    const d = new Date(m.launchDate);
    if (isNaN(d)) return;
    const ys = [];
    for (let k=0; k<12; k++) {
      const dt = new Date(d.getFullYear(), d.getMonth()+k, 1);
      const mk = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`;
      ys.push((m.byMonth[mk]||0)/10000);
    }
    traces.push({
      x: lcM, y: ys, name: `${m.brand} ${m.model} (${m.launchDate})`,
      type:'scatter', mode:'lines+markers',
      line:{color: palette[i % palette.length], width: 2.5}
    });
    i++;
  });
  Plotly.newPlot('chartModelLifecycle', traces, {
    yaxis:{title:'月度出货 (万台)'},
    xaxis:{title:'上市后第 N 个月'},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    margin:{t:20, b:80, l:55, r:30}
  }, {responsive:true, displayModeBar:false});
}

function renderFlagshipBar() {
  const monthsN = Number(STATE.flagshipMonths) || 6;
  const lcLabel = `M0~M${monthsN - 1}`;
  const items = Object.values(DATA.flagships).map(f => {
    if (!f.byMonth || Object.keys(f.byMonth).length === 0) return null;
    const ms = Object.keys(f.byMonth).sort();
    const launch = ms[0];
    const [yL, mL] = launch.split('-').map(Number);
    let lcTotal = 0;
    for (let k=0; k<monthsN; k++) {
      const dt = new Date(yL, mL-1+k, 1);
      const mk = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`;
      lcTotal += f.byMonth[mk] || 0;
    }
    return { ...f, lcTotal, launch };
  }).filter(Boolean);

  const pairs = STATE.flagshipPair === 'all' ? FLAGSHIP_PAIRS : FLAGSHIP_PAIRS.filter(p => p.key === STATE.flagshipPair);
  $('#flagshipSeriesNote').innerHTML = pairs.map(p => `<b>${p.label}</b>：本代 ${p.cur} vs 上代 ${p.prev}`).join('　｜　');
  const cats = pairs.map(p => p.label);
  const cur = pairs.map(p => {
    const it = items.find(i => i.name === p.cur);
    return it ? it.lcTotal/10000 : 0;
  });
  const prev = pairs.map(p => {
    const it = items.find(i => i.name === p.prev);
    return it ? it.lcTotal/10000 : 0;
  });
  const curHover = pairs.map((p,i) => `${p.cur}<br>${lcLabel}: ${cur[i].toFixed(1)}万`);
  const prevHover = pairs.map((p,i) => `${p.prev}<br>${lcLabel}: ${prev[i].toFixed(1)}万`);
  Plotly.newPlot('chartFlagshipBar', [
    { x: cats, y: cur, name:`本代 (${lcLabel})`, type:'bar', marker:{color:'#1e3a8a'},
      customdata: curHover,
      hovertemplate: '%{customdata}<extra></extra>',
      text: cur.map((v,i)=>{
        const yoy = prev[i] ? ((v/prev[i]-1)*100) : null;
        return '<b>'+v.toFixed(0)+'万</b>' + (yoy == null ? '' : ' ('+(yoy>=0?'+':'')+yoy.toFixed(0)+'%)');
      }), textposition:'outside', textfont:{size:11, color:'#1e3a8a'}, cliponaxis:false },
    { x: cats, y: prev, name:`上代 (${lcLabel})`, type:'bar', marker:{color:'#cbd5e1'},
      customdata: prevHover,
      hovertemplate: '%{customdata}<extra></extra>',
      text: prev.map(v=>v.toFixed(0)+'万'), textposition:'outside',
      textfont:{size:10, color:'#64748b'}, cliponaxis:false }
  ], {
    barmode:'group', yaxis:{title:'万台', automargin:true},
    xaxis:{tickfont:{size:12}},
    legend:{orientation:'h', y:-0.18, font:{size:11}, traceorder:'normal'},
    margin:{t:30, b:60, l:55, r:30}
  }, {responsive:true, displayModeBar:false});
}

// ================== Tab 4: 价格段 ==================
function renderPrice() {
  const tiers = DATA.meta.tiers;
  const tierColors = {'<$150':'#cbd5e1','$150-300':'#94a3b8','$300-500':'#3b82f6','$500-700':'#1e3a8a','$700-1000':'#7c3aed','$1000+':'#be185d'};
  const allQs = [...new Set(DATA.meta.months.map(quarterOf))];
  const xs = getMonthsInRange();
  const visibleQs = allQs.filter(q => {
    const qms = getQuarterMonths(q);
    return qms.some(m => xs.includes(m));
  });

  // 价格段堆叠
  let qTierData; // {q: {tier: units}}
  if (STATE.priceView === 'market') {
    qTierData = {};
    visibleQs.forEach(q => {
      qTierData[q] = {};
      getQuarterMonths(q).forEach(m => {
        const tm = DATA.marketTier[m] || {};
        Object.entries(tm).forEach(([t,u]) => qTierData[q][t] = (qTierData[q][t]||0) + u);
      });
    });
  } else {
    // 选中厂商合计
    qTierData = {};
    visibleQs.forEach(q => {
      qTierData[q] = {};
      getQuarterMonths(q).forEach(m => {
        STATE.selectedBrands.forEach(b => {
          const tm = DATA.groupMonthlyTier[b]?.[m] || {};
          Object.entries(tm).forEach(([t,u]) => qTierData[q][t] = (qTierData[q][t]||0) + u);
        });
      });
    });
  }
  const totalsByQ = visibleQs.map(q => Object.values(qTierData[q]||{}).reduce((s,v)=>s+v,0));
  const tierTraces = tiers.map(t => ({
    x: visibleQs,
    y: visibleQs.map((q,i) => totalsByQ[i] ? ((qTierData[q]?.[t]||0)/totalsByQ[i]*100) : 0),
    name: t, type:'bar', marker:{color: tierColors[t]},
    text: visibleQs.map((q,i) => {
      const v = totalsByQ[i] ? ((qTierData[q]?.[t]||0)/totalsByQ[i]*100) : 0;
      return v >= 3 ? v.toFixed(1)+'%' : '';
    }),
    textposition:'inside', textfont:{size:10, color:'#fff'}
  }));
  Plotly.newPlot('chartPriceStack', tierTraces, {
    barmode:'stack', yaxis:{title:'份额 (%)', ticksuffix:'%'},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    margin:{t:20, b:60, l:55, r:30}
  }, {responsive:true, displayModeBar:false});

  renderRmbPriceSection(xs, visibleQs);

  // 各厂商 $700+ 高端段份额（当期 vs 去年同期）柱状对比
  const sel = STATE.selectedBrands.filter(b => b !== '其他品牌');
  const lastM = DATA.meta.months[DATA.meta.months.length-1];
  const curQ = quarterOf(lastM);
  const prevYQ = `${+curQ.slice(0,4)-1}${curQ.slice(4)}`;
  const curQMs = getQuarterMonths(curQ);
  const prevQMs = getQuarterMonths(prevYQ);
  const HIGH_TIERS = ['$700-1000','$1000+'];

  function calcHighShare(b, ms) {
    let tot=0, high=0;
    ms.forEach(m => {
      const tm = DATA.groupMonthlyTier[b]?.[m] || {};
      Object.entries(tm).forEach(([t,u]) => {
        tot += u;
        if (HIGH_TIERS.includes(t)) high += u;
      });
    });
    return tot ? (high/tot*100) : 0;
  }
  const curShares = sel.map(b => calcHighShare(b, curQMs));
  const prevShares = sel.map(b => calcHighShare(b, prevQMs));

  Plotly.newPlot('chartPriceHigh', [
    { x: sel, y: prevShares, name: `${prevYQ} ($700+)`, type:'bar', marker:{color:'#cbd5e1'},
      text: prevShares.map(v => v.toFixed(1)+'%'), textposition:'outside',
      textfont:{size:10, color:'#64748b'}, cliponaxis:false },
    { x: sel, y: curShares, name: `${curQ} ($700+)`, type:'bar', marker:{color:'#1e3a8a'},
      text: curShares.map((v,i) => {
        const dlt = v - prevShares[i];
        return '<b>'+v.toFixed(1)+'%</b> ('+(dlt>=0?'+':'')+dlt.toFixed(1)+'pp)';
      }), textposition:'outside',
      textfont:{size:11, color:'#1e3a8a'}, cliponaxis:false }
  ], {
    barmode:'group',
    yaxis:{
      title:'$700+ 高端段份额 (%)',
      ticksuffix:'%',
      automargin:true,
      // 留 15% 顶部空间给数据标签，避免 Apple 这种 ~90% 时溢出
      range:[0, Math.max(100, Math.max(...curShares, ...prevShares) * 1.15)]
    },
    legend:{orientation:'h', y:-0.18, font:{size:11}, traceorder:'normal'},
    margin:{t:30, b:60, l:55, r:30},
    bargap:0.3
  }, {responsive:true, displayModeBar:false});
}

const RMB_PRICE_TIERS = [
  { key:'2k以下', label:'<¥2k', min:0, max:2000, color:'#cbd5e1' },
  { key:'2k-4k', label:'¥2k-4k', min:2000, max:4000, color:'#60a5fa' },
  { key:'4k-6k', label:'¥4k-6k', min:4000, max:6000, color:'#1e3a8a' },
  { key:'6k以上', label:'¥6k+', min:6000, max:Infinity, color:'#be185d' }
];
function rmbTier(priceUSD) {
  if (priceUSD == null || isNaN(priceUSD)) return null;
  const rmb = priceUSD * 7;
  return RMB_PRICE_TIERS.find(t => rmb >= t.min && rmb < t.max)?.key || null;
}
function calcRmbTierByBrand(brands, months) {
  const data = {};
  brands.forEach(b => {
    data[b] = {};
    RMB_PRICE_TIERS.forEach(t => data[b][t.key] = 0);
  });
  DATA.models.forEach(model => {
    if (!brands.includes(model.group)) return;
    const tier = rmbTier(model.priceUSD);
    if (!tier) return;
    let u = 0;
    months.forEach(m => u += model.byMonth[m] || 0);
    if (u > 0) data[model.group][tier] += u;
  });
  return data;
}
function renderRmbPriceSection(xs, visibleQs) {
  const brands = STATE.selectedBrands.filter(b => b !== '其他品牌');
  if (!brands.length) return;
  const data = calcRmbTierByBrand(brands, xs);
  const prevXs = xs.map(m => shiftMonth(m, -12));
  const prevData = calcRmbTierByBrand(brands, prevXs);
  const totals = brands.map(b => Object.values(data[b] || {}).reduce((s,v)=>s+v,0));
  const prevTotals = brands.map(b => Object.values(prevData[b] || {}).reduce((s,v)=>s+v,0));

  const xBrands = [];
  const xPeriods = [];
  brands.forEach(b => {
    xBrands.push(b, b);
    xPeriods.push('当期', '去年同期');
  });
  const traces = RMB_PRICE_TIERS.map(t => {
    const ys = [];
    const cds = [];
    const txts = [];
    brands.forEach((b, i) => {
      const curUnits = data[b][t.key] || 0;
      const prevUnits = prevData[b]?.[t.key] || 0;
      const curPct = totals[i] ? curUnits / totals[i] * 100 : 0;
      const prevPct = prevTotals[i] ? prevUnits / prevTotals[i] * 100 : 0;
      ys.push(curPct, prevPct);
      cds.push([curUnits, '当期'], [prevUnits, '去年同期']);
      txts.push(curPct >= 5 ? curPct.toFixed(0)+'%' : '', prevPct >= 5 ? prevPct.toFixed(0)+'%' : '');
    });
    return {
      x: [xBrands, xPeriods],
      y: ys,
      name: t.label,
      type: 'bar',
      marker: { color: t.color },
      customdata: cds,
      text: txts,
      textposition:'inside', textfont:{size:10, color:'#fff'},
      hovertemplate: '%{x}<br>%{customdata[1]} '+t.label+': %{customdata[0]:,.0f} 台<br>份额 %{y:.1f}%<extra></extra>'
    };
  });
  Plotly.newPlot('chartRmbPriceBrand', traces, {
    barmode:'stack',
    yaxis:{title:'份额 (%)', ticksuffix:'%', range:[0,100]},
    xaxis:{type:'multicategory', tickfont:{size:11}},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    title:{text:`当期：${periodDesc()} ｜ 去年同期：${comparePeriodDesc()}`, font:{size:11, color:'#64748b'}, x:0, xanchor:'left'},
    margin:{t:45, b:90, l:55, r:20}
  }, {responsive:true, displayModeBar:false});

  let html = '<thead><tr><th>品牌</th><th>当期合计(万)</th>';
  RMB_PRICE_TIERS.forEach(t => html += `<th>${t.label}</th>`);
  html += '<th>¥6k+份额</th></tr></thead><tbody>';
  brands.forEach((b,i) => {
    html += `<tr><td><span style="display:inline-block;width:10px;height:10px;background:${brandColor(b)};border-radius:50%;margin-right:6px;"></span>${b}</td><td>${fmtW(totals[i])}</td>`;
    RMB_PRICE_TIERS.forEach(t => {
      const v = data[b][t.key] || 0;
      const pct = totals[i] ? (v / totals[i] * 100) : 0;
      html += `<td>${fmtW(v)} <span style="color:#64748b;">(${pct.toFixed(1)}%)</span></td>`;
    });
    const highShare = totals[i] ? ((data[b]['6k以上'] || 0) / totals[i] * 100) : 0;
    html += `<td><b>${highShare.toFixed(1)}%</b></td></tr>`;
  });
  html += '</tbody>';
  $('#rmbPriceTable').innerHTML = html;
}

// ================== Tab 5: 鸿蒙 ==================
function renderHarmony() {
  // 全量月份（用于"累计"统计）
  const hmDataMonths = Object.keys(DATA.huaweiHM).sort();
  // KPI / 排行按实际时间筛选；月度图在单月/近3月/季度时补足展示月份，避免单柱过丑
  const xs = getMonthsInRange();
  let chartXs = xs;
  if (['latest','latest3'].includes(STATE.activePreset)) chartXs = expandMonthsToMin(xs, 6);
  else if (STATE.activePreset === 'curQ') chartXs = expandMonthsToMin(xs, 5);
  const hwM = chartXs.filter(m => DATA.huaweiHM[m]);
  const purePure = hwM.map(m => DATA.huaweiHM[m].pure / 10000);
  const pureOld = hwM.map(m => DATA.huaweiHM[m].oldHM / 10000);
  const pureAnd = hwM.map(m => DATA.huaweiHM[m].android / 10000);

  // KPI 累计（全量，不随筛选变动）
  let totPure=0, totOld=0;
  hmDataMonths.forEach(m => { totPure += DATA.huaweiHM[m].pure; totOld += DATA.huaweiHM[m].oldHM; });

  // 第三、四张卡跟随顶部「时间范围」筛选
  const periodLabel = periodDesc();
  let pPure = 0, pHmAll = 0, pHwTotal = 0;
  xs.forEach(m => {
    pPure += DATA.huaweiHM[m]?.pure || 0;
    pHmAll += (DATA.huaweiHM[m]?.pure || 0) + (DATA.huaweiHM[m]?.oldHM || 0);
    pHwTotal += DATA.groupMonthly['华为']?.[m] || 0;
  });
  const pShare = pHwTotal ? (pPure/pHwTotal*100).toFixed(1) : 0;
  const hmAllShare = pHwTotal ? (pHmAll/pHwTotal*100).toFixed(1) : 0;

  const totOldFmt = fmtAuto(totOld), totPureFmt = fmtAuto(totPure);
  const pPureFmt = fmtAuto(pPure), pHmAllFmt = fmtAuto(pHmAll), pHwTotalFmt = fmtAuto(pHwTotal);

  $('#harmonyKpi').innerHTML = `
    <div class="kpi" style="border-left-color:#fb923c;">
      <div class="label">Next 双框 累计 (${hmDataMonths[0]} 起)</div>
      <div class="value">${totOldFmt.val} ${totOldFmt.unit}</div>
      <div class="delta flat">含 Mate 60/70、Pura 70、nova 12/13、Mate X5/X6 等</div>
    </div>
    <div class="kpi" style="border-left-color:#dc2626;">
      <div class="label">纯血鸿蒙 累计 (25-03 起)</div>
      <div class="value">${totPureFmt.val} ${totPureFmt.unit}</div>
      <div class="delta flat">含 nova 14/15、Pura 80、Mate 80、Pura X 等纯血新旗舰</div>
    </div>
    <div class="kpi" style="border-left-color:#dc2626; background:linear-gradient(135deg,#fef2f2,#fff);">
      <div class="label">纯血鸿蒙 ${periodLabel} 出货</div>
      <div class="value" style="color:#dc2626;">${pPureFmt.val} ${pPureFmt.unit}</div>
      <div class="delta pos">占华为 ${pShare}%</div>
    </div>
    <div class="kpi" style="border-left-color:#f97316; background:linear-gradient(135deg,#fff7ed,#fff);">
      <div class="label">Next 双框+纯血鸿蒙 ${periodLabel} 占华为</div>
      <div class="value" style="color:#f97316;">${hmAllShare}%</div>
      <div class="delta flat">${pHmAllFmt.val} ${pHmAllFmt.unit} / ${pHwTotalFmt.val} ${pHwTotalFmt.unit}</div>
    </div>`;

  // 堆叠图（随时间筛选联动）
  Plotly.newPlot('chartHmStack', [
    { x: hwM, y: purePure, name:'纯血鸿蒙 (HarmonyOS NEXT)', type:'bar', marker:{color:'#dc2626'} },
    { x: hwM, y: pureOld, name:'Next 双框', type:'bar', marker:{color:'#fb923c'} },
    { x: hwM, y: pureAnd, name:'Android', type:'bar', marker:{color:'#94a3b8'} }
  ], {
    barmode:'stack',
    xaxis:{type:'category'},
    yaxis:{title:'万台'},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    margin:{t:20, b:60, l:55, r:30}
  }, {responsive:true, displayModeBar:false});

  // 占比折线（随时间筛选联动）
  const totalArr = hwM.map(m => (DATA.huaweiHM[m].pure + DATA.huaweiHM[m].oldHM + DATA.huaweiHM[m].android));
  const pureShare = hwM.map((m,i) => totalArr[i] ? (DATA.huaweiHM[m].pure/totalArr[i]*100) : 0);
  Plotly.newPlot('chartHmShare', [{
    x: hwM, y: pureShare, type:'scatter', mode:'lines+markers',
    line:{color:'#dc2626', width:3}, marker:{size:6},
    fill:'tozeroy', fillcolor:'rgba(220,38,38,0.12)'
  }], {
    xaxis:{type:'category'},
    yaxis:{title:'占比 (%)', ticksuffix:'%', range:[0,100], dtick:20},
    margin:{t:20, b:60, l:50, r:20}
  }, {responsive:true, displayModeBar:false});

  // Next 双框系列 Top10（跟随时间筛选；选全部=累计；不足10个有量系列时用同类累计Top补足）
  const seriesPeriod = DATA.series.map(s => {
    let units = 0;
    xs.forEach(m => units += s.byMonth?.[m] || 0);
    return { ...s, periodUnits: units };
  }).filter(s => !s.isPure).sort((a,b)=>(b.periodUnits-a.periodUnits) || (b.total-a.total)).slice(0, 10);
  Plotly.newPlot('chartHmSeries', [{
    x: seriesPeriod.map(s => s.periodUnits/10000),
    y: seriesPeriod.map(s => s.series),
    type:'bar', orientation:'h',
    marker:{color:'#fb923c'},
    text: seriesPeriod.map(s => fmtW(s.periodUnits)+'万'),
    textposition:'outside', textfont:{size:10}, cliponaxis:false
  }], {
    yaxis:{autorange:'reversed', automargin:true},
    xaxis:{title:`${periodLabel} 出货 (万台)`},
    margin:{t:10, b:40, l:120, r:110}
  }, {responsive:true, displayModeBar:false});

  // 纯血鸿蒙（单框）机型 Top10（跟随时间筛选；用机型维度保证固定Top10，更适合看当期主力）
  const pureRank = DATA.models.map(m => {
    let units = 0;
    xs.forEach(mo => units += m.byMonth?.[mo] || 0);
    const info = DATA.hmMap?.[m.model];
    return { ...m, hmSeries: info?.series || '', isPure: !!info?.isPure, periodUnits: units };
  }).filter(m => m.group === '华为' && m.isPure)
    .sort((a,b)=>(b.periodUnits-a.periodUnits) || (b.total-a.total)).slice(0, 10);
  Plotly.newPlot('chartHmPureRank', [{
    x: pureRank.map(m => m.periodUnits/10000),
    y: pureRank.map(m => m.model),
    type:'bar', orientation:'h',
    marker:{color:'#dc2626'},
    customdata: pureRank.map(m => m.hmSeries || '-'),
    text: pureRank.map(m => fmtW(m.periodUnits)+'万'),
    textposition:'outside', textfont:{size:10, color:'#dc2626'}, cliponaxis:false,
    hovertemplate:'%{y}<br>系列: %{customdata}<br>出货: %{x:.1f}万<extra></extra>'
  }], {
    yaxis:{autorange:'reversed', automargin:true},
    xaxis:{title:`${periodLabel} 出货 (万台)`},
    margin:{t:10, b:40, l:135, r:120}
  }, {responsive:true, displayModeBar:false});
}

// ================== 导出功能 ==================
function downloadChart(divId, filename) {
  Plotly.downloadImage(divId, { format:'png', filename: filename, width: 1400, height: 700, scale: 2 });
  showStatus('📷 已导出 PNG');
}

function downloadTable(tableId, filename) {
  const tbl = document.getElementById(tableId);
  if (!tbl || typeof XLSX === 'undefined') { showStatus('❌ XLSX 未加载'); return; }
  const wb = XLSX.utils.table_to_book(tbl, { sheet: filename });
  XLSX.writeFile(wb, `${filename}_${DATA.meta.period}.xlsx`);
  showStatus('📊 已导出 Excel');
}

function downloadHMData() {
  const xs = getMonthsInRange();
  const rows = xs.filter(m => DATA.huaweiHM[m]).map(m => {
    const h = DATA.huaweiHM[m];
    const total = DATA.groupMonthly['华为']?.[m] || 0;
    return [m, h.pure, h.oldHM, h.android, total];
  });
  if (!rows.length) { showStatus('❌ 当前筛选范围无鸿蒙数据'); return; }
  const header = ['月份', '纯血鸿蒙(HarmonyOS NEXT)', 'Next双框', 'Android', '华为总计'];
  const csv = [header, ...rows].map(r => r.map(c => {
    const s = String(c).replace(/"/g, '""');
    return /[\,"\n\r]/.test(s) ? '"' + s + '"' : s;
  }).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `华为鸿蒙月度出货_${periodDesc()}_${DATA.meta.period}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
  showStatus('📥 已导出 CSV：鸿蒙月度出货数据');
}

// ================== 事件绑定 ==================
function bindEvents() {
  $$('.tab').forEach(tab => tab.onclick = () => {
    $$('.tab').forEach(t => t.classList.remove('active'));
    $$('.tab-pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    $('#tab-' + tab.dataset.tab).classList.add('active');
    // 切换 Tab 后强制重绘所有 Plotly 图，让宽度自适应
    setTimeout(() => {
      $$('.chart').forEach(div => {
        if (div.offsetParent !== null && typeof Plotly !== 'undefined') {
          try { Plotly.Plots.resize(div); } catch(_) {}
        }
      });
    }, 50);
  });

  // 窗口 resize 时也触发
  window.addEventListener('resize', () => {
    if (typeof Plotly === 'undefined') return;
    $$('.chart').forEach(div => {
      if (div.offsetParent !== null) {
        try { Plotly.Plots.resize(div); } catch(_) {}
      }
    });
  });

  // 月份起止下拉
  $('#startMonth').onchange = (e) => {
    STATE.startMonth = e.target.value;
    // 自动校正：起 > 止时交换
    if (monthToIdx(STATE.startMonth) > monthToIdx(STATE.endMonth)) {
      STATE.endMonth = STATE.startMonth;
      $('#endMonth').value = STATE.endMonth;
    }
    setActivePreset(null);
    updateComparePeriodLabel();
    renderAll();
  };
  $('#endMonth').onchange = (e) => {
    STATE.endMonth = e.target.value;
    if (monthToIdx(STATE.endMonth) < monthToIdx(STATE.startMonth)) {
      STATE.startMonth = STATE.endMonth;
      $('#startMonth').value = STATE.startMonth;
    }
    setActivePreset(null);
    updateComparePeriodLabel();
    renderAll();
  };

  // 快捷按钮
  $$('.preset-btn').forEach(btn => btn.onclick = () => {
    applyPreset(btn.dataset.preset);
    setActivePreset(btn.dataset.preset);
  });

  $('#resetFilter').onclick = () => {
    STATE.selectedBrands = ['华为','小米','OPPO','vivo','荣耀','Apple'];
    STATE.selectedModels.clear();
    applyPreset('latest6'); // 默认近6月
    setActivePreset('latest6');
    buildBrandPills();
  };

  $('#periodSelect').onchange = (e) => loadData(`data/data_${e.target.value}.json`);

  // 加载文件
  $('#loadFileBtn').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = (e) => handleFile(e.target.files[0]);

  // 拖文件
  document.addEventListener('dragover', (e) => { e.preventDefault(); $('#dropzone').classList.add('show'); });
  document.addEventListener('dragleave', (e) => { if (e.clientX===0 && e.clientY===0) $('#dropzone').classList.remove('show'); });
  document.addEventListener('drop', (e) => {
    e.preventDefault(); $('#dropzone').classList.remove('show');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  // 机型搜索与生命周期
  $('#modelSearchBtn').onclick = searchModel;
  $('#modelSearch').addEventListener('keypress', (e) => { if (e.key === 'Enter') searchModel(); });
  $('#modelClearBtn').onclick = () => {
    STATE.selectedModels.clear();
    searchModel();
    renderModelLifecycle();
  };

  $('#flagshipPairSelect').onchange = (e) => {
    STATE.flagshipPair = e.target.value;
    renderFlagshipBar();
  };
  $('#flagshipMonthsSelect').onchange = (e) => {
    STATE.flagshipMonths = Number(e.target.value) || 6;
    renderFlagshipBar();
  };

  // 价格段视角切换（active 高亮）
  const updatePriceViewBtn = () => {
    $('#priceViewMarket').style.background = STATE.priceView === 'market' ? '#1e3a8a' : '';
    $('#priceViewMarket').style.color = STATE.priceView === 'market' ? '#fff' : '';
    $('#priceViewBrand').style.background = STATE.priceView === 'brand' ? '#1e3a8a' : '';
    $('#priceViewBrand').style.color = STATE.priceView === 'brand' ? '#fff' : '';
  };
  $('#priceViewMarket').onclick = () => { STATE.priceView = 'market'; updatePriceViewBtn(); renderPrice(); };
  $('#priceViewBrand').onclick = () => { STATE.priceView = 'brand'; updatePriceViewBtn(); renderPrice(); };
  setTimeout(updatePriceViewBtn, 100);

  // 新闻 Tab 切换
  $$('#newsRegionGroup .news-toggle').forEach(btn => {
    btn.onclick = () => {
      $$('#newsRegionGroup .news-toggle').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      NEWS_STATE.region = btn.dataset.region;
      renderNews();
    };
  });
  $$('#newsPeriodGroup .news-toggle').forEach(btn => {
    btn.onclick = () => {
      $$('#newsPeriodGroup .news-toggle').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      NEWS_STATE.period = btn.dataset.period;
      renderNews();
    };
  });
}

function applyPreset(name) {
  STATE.activePreset = name;
  const months = DATA.meta.months;
  const last = months[months.length-1];
  switch (name) {
    case 'latest':
      STATE.startMonth = last; STATE.endMonth = last; break;
    case 'latest3':
      STATE.startMonth = months[Math.max(0, months.length-3)]; STATE.endMonth = last; break;
    case 'latest6':
      STATE.startMonth = months[Math.max(0, months.length-6)]; STATE.endMonth = last; break;
    case 'curQ': {
      // 最新月所在的整季度（含当月所有月份，即使尚未结束）
      const q = quarterOf(last);
      const qms = getQuarterMonths(q).filter(m => months.includes(m));
      STATE.startMonth = qms[0]; STATE.endMonth = qms[qms.length-1];
      break;
    }
    case 'curY': {
      const y = last.slice(0,4);
      const ymonths = months.filter(m => m.startsWith(y));
      STATE.startMonth = ymonths[0]; STATE.endMonth = ymonths[ymonths.length-1];
      break;
    }
    case 'lastY':
      STATE.startMonth = months[Math.max(0, months.length-12)]; STATE.endMonth = last; break;
    case 'all':
      STATE.startMonth = months[0]; STATE.endMonth = last; break;
  }
  $('#startMonth').value = STATE.startMonth;
  $('#endMonth').value = STATE.endMonth;
  updateComparePeriodLabel();
  renderAll();
}

function setActivePreset(name) {
  STATE.activePreset = name;
  $$('.preset-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === name));
}

function handleFile(file) {
  if (!file) return;
  if (file.name.endsWith('.json')) {
    const r = new FileReader();
    r.onload = () => {
      try { DATA = JSON.parse(r.result); afterDataLoaded(); showStatus('✅ 已加载 ' + file.name); }
      catch(e) { showStatus('❌ JSON 解析失败'); }
    };
    r.readAsText(file);
  } else if (file.name.endsWith('.xlsx')) {
    showStatus('⚠️ Excel 直接解析尚未实现，请先用 build_data.js 转 JSON', 4000);
  }
}

// ================== Tab 4: 海外 / 全球 ==================
// ---- 期间定义：单季度 + 半年(H1/H2) + 全年 ----
function ovPeriodList() {
  const qs = OVERSEAS.meta.quarters;
  const has = (q) => qs.includes(q);
  const quarters = qs.slice().reverse().map(q => ({ key: q, label: q, quarters: [q], type: 'q' }));
  const aggs = [];
  const years = [...new Set(qs.map(q => q.slice(0, 2)))].sort().reverse();
  years.forEach(y => {
    const h1 = [`${y}Q1`, `${y}Q2`].filter(has);
    const h2 = [`${y}Q3`, `${y}Q4`].filter(has);
    if (h1.length === 2 && h2.length && y === qs.at(-1).slice(0, 2))
      aggs.push({ key: y+'YTD', label: y+'YTD', quarters: [...h1,...h2], type: 'ytd' });
    if (h1.length === 2) aggs.push({ key: `${y}H1`, label: `${y}H1`, quarters: h1, type: 'h' });
    if (h2.length === 2) aggs.push({ key: `${y}H2`, label: `${y}H2`, quarters: h2, type: 'h' });
    if (h1.length + h2.length === 4) aggs.push({ key: `${y}FY`, label: `20${y}全年`, quarters: [...h1, ...h2], type: 'y' });
  });
  return { quarters, aggs, all: [...quarters, ...aggs] };
}
function ovFindPeriod(key) {
  const list = ovPeriodList().all;
  return list.find(p => p.key === key) || list[0];
}
// 同比对应期间：所含季度年份各回退 1 年
function ovPrevQuarters(quarters) {
  return quarters.map(q => `${String(+q.slice(0, 2) - 1).padStart(2, '0')}${q.slice(2)}`);
}
function ovPrevLabel(period) {
  const pq = ovPrevQuarters(period.quarters);
  if (period.type === 'q') return pq[0];
  const y = pq[0].slice(0, 2);
  if (period.type === 'y') return `20${y}全年`;
  return `${y}${period.key.slice(2)}`;
}
// 期间聚合：出货量可加总
function ovAgg(quarters) {
  const O = OVERSEAS;
  const valid = quarters.filter(q => O.globalQuarterly[q]);
  const sum = (obj) => valid.reduce((s, q) => s + (obj?.[q] || 0), 0);
  const res = { quarters: valid, ok: valid.length > 0, total: 0, china: 0, brand: {}, brandCn: {}, region: {} };
  valid.forEach(q => { res.total += O.globalQuarterly[q].total; res.china += O.globalQuarterly[q].china; });
  O.meta.brandOrder.forEach(b => {
    res.brand[b] = sum(O.brandQuarterly[b]);
    res.brandCn[b] = sum(O.brandChinaQuarterly[b]);
  });
  O.meta.regionOrder.forEach(r => {
    const volumes = O.regionQuarterlyTotal[r];
    res.region[r] = quarters.every(q => Number.isFinite(volumes[q])) ? sum(volumes) : null;
  });
  return res;
}
// 全球 YoY：单季度优先用 IDC 官方值，多季度按合计计算
function ovGlobalYoY(period, cur, prev) {
  if (period.type === 'q') {
    const g = OVERSEAS.globalQuarterly[period.quarters[0]];
    if (g && g.yoy != null) return g.yoy;
  }
  return prev.total ? (cur.total / prev.total - 1) * 100 : null;
}
// 厂商 YoY：单季度优先用 IDC 官方公布值
function ovBrandYoY(period, brand, cur, prev) {
  if (period.type === 'q') {
    const v = OVERSEAS.brandQuarterlyYoyOfficial?.[brand]?.[period.quarters[0]];
    if (v != null) return { val: v, official: true };
  }
  const val = prev ? (cur / prev - 1) * 100 : null;
  return { val, official: false };
}
// 区域份额只使用同一市场、同一来源的完整季度。未披露的厂商不填零。
function ovRegionalShares(O, quarters) {
  const out = {};
  for (const r of O.meta.regionOrder) {
    const rows = quarters.map(q => O.regionBrandShare[q]?.[r] || {});
    const weights = quarters.map(q => O.regionWeights[r][q]);
    const one = quarters.length === 1;
    const total = weights.reduce((a,b)=>a+b, 0);
    out[r] = {};
    for (const b of Object.keys(rows[0])) {
      if (b === '其他' || !rows.every(row=>Number.isFinite(row[b]))) continue;
      if (!one && !weights.every(w=>w>0)) continue;
      const pct = one ? rows[0][b] : rows.reduce((s,row,i)=>s+row[b]*weights[i],0)/total;
      const units = quarters.map(q=>O.regionBrandUnits[q][r][b]);
      const direct = units.every(Number.isFinite);
      const volume = direct ? units.reduce((a,b)=>a+b,0) : (total>0 ? total*pct/100 : null);
      const est = quarters.some(q=>O.regionEstimates[q][r].includes(b) || (!one && O.regionVolumeEstimates[r]?.includes(q)));
      out[r][b] = {pct, est, volume, direct};
    }
  }
  return out;
}
function ovComparable(b, quarters, overseas) {
  if ((b === 'OPPO' || (overseas && ['Huawei','Honor'].includes(b))) && quarters.some(q=>q.startsWith('25'))) return false;
  return !(overseas && b === 'Huawei' && quarters.includes('26Q3'));
}
function ovEstimated(b, quarters) {
  return quarters.some(q=>OVERSEAS.brandQuarterlyStatus[b]?.[q] === 'ESTIMATE');
}

function buildOverseasPeriodBtns() {
  if (!OVERSEAS) return;
  const { quarters, aggs } = ovPeriodList();
  const render = (el, list) => {
    if (!el) return;
    el.innerHTML = list.map(p =>
      `<button class="ghost preset-btn ov-period-btn" data-ovperiod="${p.key}">${p.label}</button>`
    ).join('');
  };
  render($('#overseasQuarterBtns'), quarters);
  render($('#overseasAggBtns'), aggs);
  $$('.ov-period-btn').forEach(btn => btn.onclick = () => {
    OVERSEAS_STATE.period = btn.dataset.ovperiod;
    renderOverseas();
  });
  const est = $('#overseasEstNote');
  if (est && OVERSEAS.meta.estimateNote) {
    est.innerHTML = `<br>ℹ️ ${OVERSEAS.meta.estimateNote}`;
  }
}

function renderOverseas() {
  if (!OVERSEAS) return;
  const O = OVERSEAS;
  const qs = O.meta.quarters;
  const brands = O.meta.brandOrder;
  const regions = O.meta.regionOrder;
  const bColor = (b) => O.meta.brandColors[b] || '#94a3b8';
  const rColor = (r) => O.meta.regionColors[r] || '#94a3b8';

  const period = ovFindPeriod(OVERSEAS_STATE.period);
  OVERSEAS_STATE.period = period.key;
  const prevQs = ovPrevQuarters(period.quarters);
  const cur = ovAgg(period.quarters);
  const prev = ovAgg(prevQs);
  const pLabel = period.label;
  const prevLabel = ovPrevLabel(period);

  // 按钮高亮 + 期间标签
  $$('.ov-period-btn').forEach(b => b.classList.toggle('active', b.dataset.ovperiod === period.key));
  if ($('#overseasPeriodLabel')) $('#overseasPeriodLabel').textContent = pLabel;
  if ($('#overseasComparePeriod')) $('#overseasComparePeriod').textContent = prev.ok ? prevLabel : '无同期数据';
  $$('.ov-period').forEach(el => el.textContent = pLabel);

  // ===== KPI 三大卡 =====
  const overseasCur = cur.total - cur.china;
  const overseasPrev = prev.total - prev.china;
  const globalYoY = ovGlobalYoY(period, cur, prev);
  const overseasYoY = overseasPrev ? ((overseasCur / overseasPrev - 1) * 100) : null;
  const chinaYoY = prev.china ? ((cur.china / prev.china - 1) * 100) : null;
  const fmtYoY = (v) => v == null ? '-' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  const clsYoY = (v) => v == null ? '' : (v >= 0 ? 'pos-w' : 'neg-w');
  const periodSub = period.type === 'q' ? pLabel : `${pLabel}（${period.quarters.join(' + ')}）`;

  $('#overseasKpiTotal').innerHTML = `
    <div class="kpi-total" style="background:linear-gradient(135deg,#1e3a8a,#3730a3);">
      <div class="left">
        <div>
          <div class="label-big">🌐 全球总出货</div>
          <div class="value-big">${cur.total.toFixed(1)} <span class="unit">M</span></div>
        </div>
        <div style="font-size:11.5px; opacity:0.85;">${periodSub}</div>
      </div>
      <div class="compare">
        <div class="item">${prevLabel}: <b>${prev.ok ? prev.total.toFixed(1) + 'M' : '-'}</b></div>
        <div class="item">YoY: <b class="${clsYoY(globalYoY)}">${fmtYoY(globalYoY)}</b></div>
      </div>
    </div>
    <div class="kpi-total" style="background:linear-gradient(135deg,#0e7490,#0891b2);">
      <div class="left">
        <div>
          <div class="label-big">🌍 海外出货 (全球-中国)</div>
          <div class="value-big">${overseasCur.toFixed(1)} <span class="unit">M</span></div>
        </div>
        <div style="font-size:11.5px; opacity:0.85;">占全球 ${(overseasCur / cur.total * 100).toFixed(1)}%</div>
      </div>
      <div class="compare">
        <div class="item">${prevLabel}: <b>${prev.ok ? overseasPrev.toFixed(1) + 'M' : '-'}</b></div>
        <div class="item">YoY: <b class="${clsYoY(overseasYoY)}">${fmtYoY(overseasYoY)}</b></div>
      </div>
    </div>
    <div class="kpi-total" style="background:linear-gradient(135deg,#c8102e,#9f1239);">
      <div class="left">
        <div>
          <div class="label-big">🇨🇳 中国出货</div>
          <div class="value-big">${cur.china.toFixed(1)} <span class="unit">M</span></div>
        </div>
        <div style="font-size:11.5px; opacity:0.85;">占全球 ${(cur.china / cur.total * 100).toFixed(1)}%</div>
      </div>
      <div class="compare">
        <div class="item">${prevLabel}: <b>${prev.ok ? prev.china.toFixed(1) + 'M' : '-'}</b></div>
        <div class="item">YoY: <b class="${clsYoY(chinaYoY)}">${fmtYoY(chinaYoY)}</b></div>
      </div>
    </div>
  `;

  // ===== ① 全球走势：中国 vs 海外 堆叠 + YoY 折线（全序列，高亮所选期间）=====
  const totalArr = qs.map(q => O.globalQuarterly[q].total);
  const chinaArr = qs.map(q => O.globalQuarterly[q].china);
  const overseasArr = qs.map(q => O.globalQuarterly[q].total - O.globalQuarterly[q].china);
  const yoyArr = qs.map(q => O.globalQuarterly[q].yoy);
  const inPeriod = qs.map(q => period.quarters.includes(q));
  const lineOf = (sel) => sel ? { color: '#facc15', width: 2.5 } : { color: 'rgba(0,0,0,0)', width: 0 };

  Plotly.newPlot('chartGlobalTrend', [
    { x: qs, y: overseasArr, name:'海外', type:'bar',
      marker:{ color:'#0891b2', line: { color: inPeriod.map(s => lineOf(s).color), width: inPeriod.map(s => lineOf(s).width) } },
      text: overseasArr.map(v=>v.toFixed(0)), textposition:'inside', textfont:{size:10,color:'#fff'}, yaxis:'y' },
    { x: qs, y: chinaArr, name:'中国', type:'bar',
      marker:{ color:'#c8102e', line: { color: inPeriod.map(s => lineOf(s).color), width: inPeriod.map(s => lineOf(s).width) } },
      text: chinaArr.map(v=>v.toFixed(0)), textposition:'inside', textfont:{size:10,color:'#fff'}, yaxis:'y' },
    { x: qs, y: totalArr.map(v=>v.toFixed(0)), text: totalArr.map(v=>Math.round(v)+'M'), mode:'text',
      type:'scatter', textposition:'top center', textfont:{size:11,color:'#1e3a8a',weight:700},
      showlegend:false, hoverinfo:'skip', cliponaxis:false, yaxis:'y' },
    { x: qs, y: yoyArr, name:'YoY %', type:'scatter', mode:'lines+markers+text',
      line:{color:'#0ea5e9',width:2}, marker:{color:'#0ea5e9',size:7},
      text: yoyArr.map(v=>(v>=0?'+':'')+v.toFixed(1)+'%'),
      textposition:'top center', textfont:{size:10,color:'#0ea5e9',weight:600}, yaxis:'y2', cliponaxis:false }
  ], {
    barmode:'stack',
    yaxis:{title:'出货量 (M)', domain:[0,0.78], automargin:true},
    yaxis2:{title:{text:'YoY (%)',font:{size:10,color:'#0ea5e9'}}, domain:[0.85,1],
      ticksuffix:'%', showgrid:false, zeroline:true, zerolinecolor:'#cbd5e1', tickfont:{size:9,color:'#0ea5e9'}},
    xaxis:{type:'category'},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    title:{ text:`黄框 = 当前所选期间：${pLabel}`, font:{size:11, color:'#64748b'}, x:0, xanchor:'left' },
    margin:{t:40, b:60, l:55, r:30}, bargap:0.4
  }, {responsive:true, displayModeBar:false});

  // ===== ② TOP 厂商表（含全球+海外双 YoY）=====
  const ranking = brands.map(b => {
    const c = cur.brand[b] || 0;
    const p = prev.brand[b] || 0;
    const yoyInfo = ovComparable(b,period.quarters,false) ? ovBrandYoY(period, b, c, p) : {val:null};
    const share = cur.total ? (c / cur.total * 100) : 0;
    const curOv = Math.max(0, c - (cur.brandCn[b] || 0));
    const prevOv = Math.max(0, p - (prev.brandCn[b] || 0));
    const ovYoy = prevOv && ovComparable(b,period.quarters,true) ? ((curOv / prevOv - 1) * 100) : null;
    return { b, cur: c, prev: p, yoy: yoyInfo.val, official: yoyInfo.official, share, curOv, prevOv, ovYoy };
  }).sort((a, c) => c.cur - a.cur);

  let topHtml = `<thead><tr>
    <th style="text-align:center;">排名</th>
    <th style="text-align:left;">厂商</th>
    <th style="text-align:center;">${pLabel} 全球出货 (M)</th>
    <th style="text-align:center;">份额</th>
    <th style="text-align:center;">${prevLabel} 同期</th>
    <th style="text-align:center;">全球 YoY</th>
    <th style="text-align:center;">${pLabel} 海外出货 (M)</th>
    <th style="text-align:center;">海外 YoY</th>
  </tr></thead><tbody>`;
  ranking.forEach((r, i) => {
    let rowStyle = '';
    if (r.yoy != null && r.yoy >= 15) rowStyle = 'background:#ecfdf5; font-weight:700;';
    else if (r.yoy != null && r.yoy <= -15) rowStyle = 'background:#fef2f2; font-weight:700;';
    const ovCls = r.ovYoy == null ? '' : (r.ovYoy >= 0 ? 'pos' : 'neg');
    const mark = r.official ? '<span title="IDC 官方公布值" style="color:#0ea5e9;">*</span>' : '';
    const est = ovEstimated(r.b,period.quarters) ? '†' : '';
    const baseEst = ovEstimated(r.b,prevQs) ? '†' : '';
    topHtml += `<tr style="${rowStyle}">
      <td style="text-align:center;">#${i+1}</td>
      <td style="text-align:left;"><span style="display:inline-block;width:10px;height:10px;background:${bColor(r.b)};border-radius:50%;margin-right:6px;vertical-align:middle;"></span>${r.b}</td>
      <td style="text-align:center;"><b>${r.cur.toFixed(1)}</b>${est}</td>
      <td style="text-align:center;">${r.share.toFixed(1)}%</td>
      <td style="text-align:center;">${r.prev ? r.prev.toFixed(1)+baseEst : '-'}</td>
      <td style="text-align:center;" class="${r.yoy==null?'':(r.yoy>=0?'pos':'neg')}">${r.yoy==null?'-':((r.yoy>=0?'+':'')+r.yoy.toFixed(1)+'%'+(mark||est||baseEst))}</td>
      <td style="text-align:center;"><b>${r.curOv.toFixed(1)}</b>${est}</td>
      <td style="text-align:center;" class="${ovCls}">${r.ovYoy==null?'-':((r.ovYoy>=0?'+':'')+r.ovYoy.toFixed(1)+'%'+(est||baseEst))}</td>
    </tr>`;
  });
  const totOv = cur.total - cur.china;
  const totOvPrev = prev.total - prev.china;
  topHtml += `<tr style="background:#f1f5f9; font-weight:700;">
    <td style="text-align:center;">—</td>
    <td style="text-align:left;">全球合计</td>
    <td style="text-align:center;">${cur.total.toFixed(1)}</td>
    <td style="text-align:center;">100.0%</td>
    <td style="text-align:center;">${prev.ok ? prev.total.toFixed(1) : '-'}</td>
    <td style="text-align:center;" class="${globalYoY==null?'':(globalYoY>=0?'pos':'neg')}">${fmtYoY(globalYoY)}</td>
    <td style="text-align:center;">${totOv.toFixed(1)}</td>
    <td style="text-align:center;" class="${overseasYoY==null?'':(overseasYoY>=0?'pos':'neg')}">${fmtYoY(overseasYoY)}</td>
  </tr>`;
  topHtml += `</tbody><tfoot><tr><td colspan="8" style="text-align:left; font-size:11px; color:#64748b; font-weight:400;">
    <span style="color:#0ea5e9;">*</span> IDC 公布的全球同比　† 含估算或反推　— 缺少可比数据。累计同比按两期出货总量计算。
  </td></tr></tfoot>`;
  $('#overseasTopTbl').innerHTML = topHtml;

  // ===== ③ 海外拆分（所选期间 各厂商 海外 vs 中国）=====
  const splitData = brands.map(b => {
    const total = cur.brand[b] || 0;
    const china = cur.brandCn[b] || 0;
    const overseas = Math.max(0, total - china);
    return {b, total, china, overseas, ovRate: total ? overseas/total*100 : 0};
  }).sort((a,c) => c.total - a.total);

  Plotly.newPlot('chartOverseasSplit', [
    { x: splitData.map(d=>d.b), y: splitData.map(d=>d.overseas), name:'海外', type:'bar',
      marker:{color:'#0891b2'},
      text: splitData.map(d=>d.overseas.toFixed(1)+'M'+(ovEstimated(d.b,period.quarters)?'†':'')+' ('+d.ovRate.toFixed(0)+'%)'),
      textposition:'inside', textfont:{size:10,color:'#fff'} },
    { x: splitData.map(d=>d.b), y: splitData.map(d=>d.china), name:'中国', type:'bar',
      marker:{color:'#c8102e'},
      text: splitData.map(d=>d.china.toFixed(1)+'M'),
      textposition:'inside', textfont:{size:10,color:'#fff'} }
  ], {
    barmode:'stack',
    yaxis:{title:pLabel+' 出货 (M)', automargin:true},
    xaxis:{type:'category'},
    legend:{orientation:'h', y:-0.18, font:{size:11}},
    margin:{t:20, b:60, l:55, r:30}, bargap:0.3
  }, {responsive:true, displayModeBar:false});

  // ===== ③-b 25Q1–26Q3 分厂商海外出货与 YoY 固定明细 =====
  const detailQs = O.meta.detailQuarters;
  let detailHtml = '<thead><tr><th rowspan="2" style="text-align:left;min-width:92px;position:sticky;left:0;background:#f8fafc;z-index:2;">厂商</th>' +
    detailQs.map(q => `<th colspan="2" style="text-align:center;">${q}</th>`).join('') +
    '</tr><tr>' + detailQs.map(() => '<th style="text-align:center;min-width:82px;">海外(M)</th><th style="text-align:center;min-width:76px;">YoY</th>').join('') + '</tr></thead><tbody>';
  brands.forEach(b => {
    detailHtml += `<tr><td style="text-align:left;position:sticky;left:0;background:#fff;z-index:1;"><span style="display:inline-block;width:10px;height:10px;background:${bColor(b)};border-radius:50%;margin-right:6px;"></span><b>${b}</b></td>`;
    detailQs.forEach(q => {
      const prevQ = `${String(+q.slice(0,2)-1).padStart(2,'0')}${q.slice(2)}`;
      const global = O.brandQuarterly[b]?.[q] || 0;
      const china = O.brandChinaQuarterly[b]?.[q] || 0;
      const prevGlobal = O.brandQuarterly[b]?.[prevQ] || 0;
      const prevChina = O.brandChinaQuarterly[b]?.[prevQ] || 0;
      const overseas = Math.max(0, global - china);
      const prevOverseas = Math.max(0, prevGlobal - prevChina);
      const yoy = prevOverseas && ovComparable(b,[q],true) ? (overseas / prevOverseas - 1) * 100 : null;
      const mark = ovEstimated(b,[q]) ? '<span style="color:#d97706;">†</span>' : '';
      detailHtml += `<td style="text-align:center;"><b>${overseas.toFixed(1)}</b>${mark}</td><td style="text-align:center;" class="${yoy==null?'':(yoy>=0?'pos':'neg')}">${yoy==null?'-':fmtYoY(yoy)+(ovEstimated(b,[q,prevQ])?'†':'')}</td>`;
    });
    detailHtml += '</tr>';
  });
  detailHtml += '</tbody><tfoot><tr><td colspan="15" style="text-align:left;font-size:11px;color:#64748b;font-weight:400;line-height:1.7;">' +
    '† 含估算或反推，详见下载表。2024 年 OPPO 未合并 realme，荣耀、华为海外基数待核，三家 2025 年海外同比留空。' +
    '</td></tr></tfoot>';
  $('#overseasVendorQuarterlyTbl').innerHTML = detailHtml;

  const sourceLedger = $('#overseasSourceLedger');
  if (sourceLedger && O.sourceLedger) {
    sourceLedger.innerHTML = O.sourceLedger.map(s =>
      `<div><b>${s.period}</b>：<a href="${s.url}" target="_blank" rel="noopener" style="color:#2563eb;">${s.label}</a></div>`
    ).join('') + '<div style="margin-top:6px;color:#92400e;">'+O.meta.note+'</div>';
  }

  // ===== ④ 各区域 TOP 厂商 — 多子图水平柱 =====
  const regionShare = ovRegionalShares(O, period.quarters);
  const shareText = d => d ? Number(d.pct.toFixed(1))+'%'+(d.est?'†':'') : '—';
  const info = (r,b) => {
    const d = regionShare[r][b];
    if (!d) return '未披露';
    const volume = d.volume == null ? '' : '<br>出货'+(d.direct?'':'约')+(d.volume*100).toFixed(1)+' 万台'+(d.direct?'':'†');
    return shareText(d)+volume+'<br>'+O.regionSource[r];
  };
  $('#regionScope').textContent = O.regionNotes + ' † 含估算。合计按当地出货量加权，缺少完整季度份额或权重时留空。悬停可查看可核实的出货量或按份额推算的数量。' + O.regionSupplement;
  const N = regions.length;
  const xGap = 0.063;
  const xSlot = (1 - xGap*(N-1)) / N;
  const regionTraces2 = [];
  const regionAnn = [];
  regions.forEach((r, idx) => {
    const xL = idx*(xSlot+xGap);
    const shares = regionShare[r] || {};
    const arr = Object.entries(shares).sort((a,b)=>b[1].pct-a[1].pct).slice(0,6);
    const i = idx+1;
    const xKey = idx===0?'x':'x'+i, yKey = idx===0?'y':'y'+i;
    regionTraces2.push({
      x: arr.map(e=>e[1].pct),
      y: arr.map(e=>e[0]),
      type:'bar', orientation:'h',
      marker:{color: arr.map(e=>bColor(e[0]) || '#94a3b8')},
      text: arr.map(e=>shareText(e[1])),
      customdata: arr.map(e=>info(r,e[0])),
      textposition:arr.map(e=>e[1].pct < arr[0][1].pct*.45 ? 'outside' : 'inside'), textangle:0, cliponaxis:false, outsidetextfont:{color:'#334155',size:10},
      textfont:{size:10,color:'#fff'},
      hovertemplate:'%{y} 在 '+r+'　%{customdata}<extra></extra>',
      xaxis: xKey, yaxis: yKey, showlegend: false
    });
    const approx = period.quarters.some(q=>O.regionVolumeEstimates[r]?.includes(q));
    const size = cur.region[r] == null ? '总量 —' : (approx?'约':'')+Number((cur.region[r]*100).toFixed(1))+'万台';
    if (!arr.length) regionAnn.push({text:'暂无数据',font:{size:10,color:'#94a3b8'},xanchor:'center',xref:'paper',yref:'paper',x:xL+xSlot/2,y:0.5,showarrow:false});
    regionAnn.push({
      text:`<b style="color:${rColor(r)}">${r}</b><br>${size}`, xref:'paper', yref:'paper',
      x: xL, y: 1.02, xanchor:'left', yanchor:'bottom', showarrow:false, font:{size:12}
    });
  });
  const layoutR = { margin:{t:56,l:64,r:20,b:10}, height:460, annotations: regionAnn, showlegend:false };
  regions.forEach((r, idx) => {
    const xL = idx*(xSlot+xGap), xR = xL+xSlot;
    const i = idx+1;
    const xKey = idx===0?'xaxis':'xaxis'+i, yKey = idx===0?'yaxis':'yaxis'+i;
    layoutR[xKey] = {domain:[xL,xR], anchor:idx===0?'y':'y'+i, showticklabels:false, showgrid:false, zeroline:false};
    layoutR[yKey] = {domain:[0,1], anchor:idx===0?'x':'x'+i, visible:Object.keys(regionShare[r]).length>0, zeroline:false, autorange:'reversed', automargin:true, tickfont:{size:10}, showgrid:false};
  });
  Plotly.newPlot('chartRegionShare', regionTraces2, layoutR, {responsive:true, displayModeBar:false});

  // ===== ⑤ 品牌×区域 热力图 =====
  const z = brands.map(b => regions.map(r => regionShare[r][b]?.pct ?? null));
  Plotly.newPlot('chartBrandRegion', [{
    z: z, x: regions, y: brands, type:'heatmap',
    colorscale:[[0,'#f8fafc'],[0.3,'#bfdbfe'],[0.6,'#3b82f6'],[1,'#1e3a8a']],
    text: brands.map(b=>regions.map(r=>shareText(regionShare[r][b]))),
    customdata: brands.map(b=>regions.map(r=>info(r,b))), hoverongaps:false,
    texttemplate:'%{text}', textfont:{size:11},
    hovertemplate:'%{y} 在 %{x}　%{customdata}<extra></extra>',
    colorbar:{title:'份额 %', tickfont:{size:9}}
  }], {
    margin:{t:20,b:60,l:80,r:30},
    xaxis:{tickfont:{size:11},showgrid:false}, yaxis:{tickfont:{size:11}, automargin:true,showgrid:false}
  }, {responsive:true, displayModeBar:false});

  // ===== ⑤ 中国厂商海外占比柱状对比 =====
  const cnBrands = ['Huawei','Honor','Xiaomi','OPPO','vivo','Transsion'];
  const cnData = cnBrands.map(b => {
    const total = cur.brand[b] || 0;
    const china = cur.brandCn[b] || 0;
    const overseas = Math.max(0, total - china);
    return { b, total, overseasRate: total ? overseas/total*100 : 0, overseas };
  }).sort((a,c) => c.overseasRate - a.overseasRate);

  Plotly.newPlot('chartChinaGo', [{
    x: cnData.map(d=>d.b),
    y: cnData.map(d=>d.overseasRate),
    type:'bar',
    marker:{color: cnData.map(d=>bColor(d.b))},
    text: cnData.map(d => d.overseasRate.toFixed(0)+'% ('+d.overseas.toFixed(1)+'M)'+(ovEstimated(d.b,period.quarters)?'†':'')),
    textposition:'outside', textfont:{size:11,color:'#1e293b',weight:700}, cliponaxis:false
  }], {
    yaxis:{title:'海外出货占比 (%)', ticksuffix:'%', range:[0, 110], automargin:true},
    xaxis:{tickfont:{size:12}, type:'category'},
    margin:{t:30, b:50, l:55, r:30}, bargap:0.4
  }, {responsive:true, displayModeBar:false});
}

// ================== Tab 5: 行业新闻动态 ==================
function renderNews() {
  const data = NEWS[NEWS_STATE.period];
  if (!data) {
    $('#newsContainer').innerHTML = '<div class="news-empty">暂无新闻数据，请稍后重试</div>';
    $('#newsPeriodLabel').textContent = '--';
    return;
  }
  $('#newsPeriodLabel').textContent = data.meta.periodLabel;
  const regionData = data[NEWS_STATE.region] || {};
  const cats = data.meta.categoryOrder;
  const colors = data.meta.categoryColors;
  const icons = data.meta.categoryIcons;

  let html = '';
  cats.forEach(cat => {
    const items = regionData[cat] || [];
    if (items.length === 0) return; // 跳过无新闻分类
    const color = colors[cat] || '#94a3b8';
    const icon = icons[cat] || '📌';

    html += `<div class="news-section">
      <div class="news-section-header">
        <span class="bar" style="background:${color};"></span>
        <span class="icon">${icon}</span>
        <span class="title">${cat}</span>
        <span class="count">${items.length} 条</span>
      </div>
      <div class="news-list">`;
    // 按日期倒序
    items.slice().sort((a,b)=>b.date.localeCompare(a.date)).forEach(it => {
      const safeUrl = it.url || '#';
      html += `<div class="news-item">
        <div class="meta">
          <span class="date">${it.date.slice(5)}</span>
          <span class="source">${it.source || '--'}</span>
        </div>
        <div class="body">
          <div class="title"><a href="${safeUrl}" target="_blank" rel="noopener">${it.title}</a></div>
          <div class="summary">${it.summary || ''}</div>
          ${safeUrl !== '#' ? `<a class="link" href="${safeUrl}" target="_blank" rel="noopener">🔗 查看原文</a>` : ''}
        </div>
      </div>`;
    });
    html += '</div></div>';
  });

  if (!html) html = '<div class="news-empty">本周/本月该地区暂无收录新闻</div>';
  $('#newsContainer').innerHTML = html;
}

// ================== 启动 ==================
window.toggleModel = toggleModel; // 暴露给行内 onclick
bindEvents();
if (location.hash === '#overseas' || location.hash.startsWith('#osec-')) {
  document.querySelector('[data-tab="overseas"]').click();
}
loadData();
