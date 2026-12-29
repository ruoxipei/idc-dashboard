import fs from 'node:fs/promises';
import path from 'node:path';
import { SpreadsheetFile, Workbook } from '@oai/artifact-tool';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const data = JSON.parse(await fs.readFile(path.join(root, 'data/overseas_2026Q3.json'), 'utf8'));
const publicChecks = JSON.parse(await fs.readFile(path.join(root, 'data/idc_public_vendor_checks_25Q1_26Q3.json'), 'utf8'));
const periods = data.meta.detailQuarters;
const brands = data.meta.brandOrder;
const outputDir = process.env.OVERSEAS_XLSX_OUTPUT_DIR || path.join(root, 'work','overseas');
const outputPath = path.join(outputDir, 'IDC海外手机出货_25Q1-26Q3.xlsx');
await fs.mkdir(outputDir, { recursive: true });

const workbook = Workbook.create();
const globalSheet = workbook.worksheets.add('全球厂商出货');
const chinaSheet = workbook.worksheets.add('中国厂商出货');
const overseasSheet = workbook.worksheets.add('海外厂商出货');
const audit = workbook.worksheets.add('校验结果');
const calc = workbook.worksheets.add('计算底稿');
const sources = workbook.worksheets.add('来源说明');

const bodyBorder = { preset: 'all', style: 'thin', color: '#D1D5DB' };
const titleStyle = {
  fill: '#111827',
  font: { bold: true, color: '#FFFFFF', size: 15 },
  horizontalAlignment: 'left',
  verticalAlignment: 'center',
};
const blackHeader = {
  fill: '#000000',
  font: { bold: true, color: '#FFFFFF' },
  horizontalAlignment: 'center',
  verticalAlignment: 'center',
  borders: bodyBorder,
};
const blueHeader = {
  fill: '#1E3A8A',
  font: { bold: true, color: '#FFFFFF' },
  horizontalAlignment: 'center',
  verticalAlignment: 'center',
  borders: bodyBorder,
};
const calcRows = [];
const calcIndex = new Map();
const extraCheckMap = new Map(publicChecks.additionalPublicChecks.map((item) => [`${item.brand}|${item.period}`, item]));

function validationFor(brand, period, shipment) {
  const official = publicChecks[period].vendors[brand];
  if (official !== undefined) {
    if (Math.abs(shipment - official) > 1e-9) throw new Error(`${brand} ${period} differs from IDC public table: ${shipment} vs ${official}`);
    return '与IDC公开表一致';
  }
  const extra = extraCheckMap.get(`${brand}|${period}`);
  if (extra) {
    if (Math.abs(shipment - extra.shipment) > 1e-9) throw new Error(`${brand} ${period} differs from supplemental IDC table`);
    return '与IDC当期公开表一致';
  }
  const status = data.brandQuarterlyStatus[brand][period];
  if (status === 'IDC_VIA_MM') return 'MacroMicro 转引 IDC';
  if (status === 'IDC_OLD_SCOPE') return '旧口径/非当前Top 5，无法用当前公开表复核';
  return '公开信息估算，非IDC直接披露';
}

for (const period of periods) {
  const expected = publicChecks[period];
  if (Math.abs(data.globalQuarterly[period].total - expected.total) > 1e-9) {
    throw new Error(`${period} global total differs from IDC public table`);
  }
}

for (const brand of brands) {
  for (const period of periods) {
    const prev = `${String(Number(period.slice(0, 2)) - 1).padStart(2, '0')}${period.slice(2)}`;
    const source = publicChecks[period];
    const shipment = data.brandQuarterly[brand][period];
    const validation = validationFor(brand, period, shipment);
    calcIndex.set(`${brand}|${period}`, calcRows.length + 2);
    calcRows.push([
      period,
      brand,
      shipment,
      data.brandChinaQuarterly[brand][period],
      null,
      data.brandQuarterly[brand][prev],
      data.brandChinaQuarterly[brand][prev],
      null,
      null,
      null,
      null,
      data.brandQuarterlyStatus[brand][period],
      data.brandMethods[brand][period],
      extraCheckMap.get(`${brand}|${period}`)?.url ?? (source.vendors[brand] !== undefined ? source.url : '见来源说明'),
      validation,
      null,
    ]);
  }
}

for (const period of periods) {
  const prev = `${String(Number(period.slice(0, 2)) - 1).padStart(2, '0')}${period.slice(2)}`;
  const source = publicChecks[period];
  calcIndex.set(`市场总计|${period}`, calcRows.length + 2);
  calcRows.push([
    period,
    '市场总计',
    source.total,
    data.globalQuarterly[period].china,
    null,
    source.priorTotal,
    data.globalQuarterly[prev].china,
    null,
    null,
    null,
    null,
    `${source.status} / CHINA_CONFIRMED`,
    `${source.label}；中国总量取 IDC PRC 1125`,
    source.url,
    '全球总量与IDC公开表一致',
    source.totalYoy / 100,
  ]);
}

calc.showGridLines = false;
calc.getRange('A1:P1').values = [[
  '季度','厂商','全球出货(M)','中国出货(M)','海外出货(M)',
  '上年同期全球(M)','上年同期中国(M)','上年同期海外(M)',
  '全球YoY计算','中国YoY','海外YoY','来源状态','公开来源说明','公开来源URL','全球值校验','全球YoY展示',
]];
calc.getRange('A1:P1').format = blueHeader;
const calcEndRow = calcRows.length + 1;
calc.getRange(`A2:P${calcEndRow}`).values = calcRows;
for (let row = 2; row <= calcEndRow; row += 1) {
  const [q,b] = calcRows[row-2];
  const prior = calcIndex.get((b+'|25'+q.slice(2)));
  if (q.startsWith('26')) calc.getRange(`F${row}:G${row}`).formulas = [[`=C${prior}`,`=D${prior}`]];
  calc.getRange(`E${row}`).formulas = [[`=C${row}-D${row}`]];
  calc.getRange(`H${row}`).formulas = [[`=F${row}-G${row}`]];
  calc.getRange(`I${row}`).formulas = [[`=IF(F${row}=0,"",C${row}/F${row}-1)`]];
  calc.getRange(`J${row}`).formulas = [[`=IF(G${row}=0,"",D${row}/G${row}-1)`]];
  calc.getRange(`K${row}`).formulas = [[`=IF(H${row}=0,"",E${row}/H${row}-1)`]];
  if ((q.startsWith('25') && ['Honor','Huawei','OPPO'].includes(b)) || (b==='Huawei' && q==='26Q3')) calc.getRange(`K${row}`).values = [['—']];
  if (q.startsWith('25') && b==='OPPO') calc.getRange(`I${row}`).values = [['—']];
  if (calcRows[row - 2][15] === null) {
    const [period, brand] = calcRows[row - 2];
    const officialYoy = publicChecks[period].officialYoy[brand];
    const extraYoy = extraCheckMap.get(`${brand}|${period}`)?.yoy;
    if (officialYoy !== undefined) calc.getRange(`P${row}`).values = [[officialYoy / 100]];
    else if (extraYoy !== undefined) calc.getRange(`P${row}`).values = [[extraYoy / 100]];
    else calc.getRange(`P${row}`).formulas = [[`=I${row}`]];
  }
}
calc.getRange(`A2:P${calcEndRow}`).format = { borders: bodyBorder, verticalAlignment: 'center' };
calc.getRange(`C2:H${calcEndRow}`).format.numberFormat = '0.00';
calc.getRange(`I2:K${calcEndRow}`).format.numberFormat = '+0.0%;-0.0%;0.0%';
calc.getRange(`P2:P${calcEndRow}`).format.numberFormat = '+0.0%;-0.0%;0.0%';
calc.getRange(`A1:P${calcEndRow}`).format.font = { name: 'Arial' };
calc.getRange(`A1:B${calcEndRow}`).format.columnWidth = 13;
calc.getRange(`C1:K${calcEndRow}`).format.columnWidth = 16;
calc.getRange(`L1:L${calcEndRow}`).format.columnWidth = 34;
calc.getRange(`M1:M${calcEndRow}`).format.columnWidth = 50;
calc.getRange(`N1:N${calcEndRow}`).format.columnWidth = 58;
calc.getRange(`O1:O${calcEndRow}`).format.columnWidth = 36;
calc.getRange(`P1:P${calcEndRow}`).format.columnWidth = 18;
calc.getRange(`M2:O${calcEndRow}`).format.wrapText = true;
calc.freezePanes.freezeRows(1);

const marketConfigs = [
  {
    sheet: globalSheet,
    name: '全球',
    valueCol: 'C',
    priorCol: 'F',
    yoyCol: 'P',
    accent: '#DBEAFE',
    note: '橙色表示估算或反推。OPPO 含 realme 和一加，vivo 含 iQOO。2024 年 OPPO 范围不同，相关同比留空。',
  },
  {
    sheet: chinaSheet,
    name: '中国',
    valueCol: 'D',
    priorCol: 'G',
    yoyCol: 'J',
    accent: '#FEE2E2',
    note: '中国大陆采用 IDC PRC 1125 版智能手机出货。传音大陆按约定记零，华为仅计本品牌。',
  },
  {
    sheet: overseasSheet,
    name: '海外',
    valueCol: 'E',
    priorCol: 'H',
    yoyCol: 'K',
    accent: '#CFFAFE',
    note: '橙色表示估算或反推。海外按全球减大陆计算，传音按全球计。荣耀、华为、OPPO 的 2025 年海外同比缺少可比基数，华为 26Q3 采用比例估算，相关同比留空。',
  },
];

const quarterColumns = [['I','J'], ['K','L'], ['M','N'], ['O','P'], ['Q','R'], ['S','T'], ['U','V']];
const halfDefs = [
  { label: '26YTD', cols: ['W','X'], current: ['Q','S','U'], periods: ['26Q1','26Q2','26Q3'] },
  { label: '25H1', cols: ['B','C'], current: ['I','K'], periods: ['25Q1','25Q2'] },
  { label: '25H2', cols: ['D','E'], current: ['M','O'], periods: ['25Q3','25Q4'] },
  { label: '26H1', cols: ['F','G'], current: ['Q','S'], periods: ['26Q1','26Q2'], compareCell: 'B' },
];

function sourceFill(status, fallback) {
  if (status === 'ESTIMATE') return '#FFF7ED';
  if (status === 'IDC_YOY_DERIVED') return '#F5F3FF';
  if (status === 'IDC_OLD_SCOPE') return '#FEF2F2';
  return fallback;
}

function priorRefs(config, sourcePeriods, brand = null) {
  return sourcePeriods.map((period) => {
    const row = calcIndex.get(`${brand || '市场总计'}|${period}`);
    return `'计算底稿'!${config.priorCol}${row}`;
  }).join(',');
}

function vendorPriorRefs(config, sourcePeriods) {
  return sourcePeriods.flatMap((period) => brands.map((brand) => {
    const row = calcIndex.get(`${brand}|${period}`);
    return `'计算底稿'!${config.priorCol}${row}`;
  })).join(',');
}

for (const config of marketConfigs) {
  const sheet = config.sheet;
  sheet.showGridLines = false;
  sheet.getRange('A1:X1').merge();
  sheet.getRange('A1').values = [[`${config.name}智能手机出货｜25Q1–26Q3 · 半年及前三季累计`]];
  sheet.getRange('A1:X1').format = titleStyle;
  sheet.getRange('A1:X1').format.rowHeight = 30;
  sheet.getRange('A2:A3').merge();
  sheet.getRange('A2').values = [['厂商']];
  sheet.getRange('A2:A3').format = blackHeader;
  halfDefs.forEach((def) => {
    sheet.getRange(`${def.cols[0]}2:${def.cols[1]}2`).merge();
    sheet.getRange(`${def.cols[0]}2`).values = [[def.label]];
    sheet.getRange(`${def.cols[0]}2:${def.cols[1]}2`).format = blackHeader;
    sheet.getRange(`${def.cols[0]}3:${def.cols[1]}3`).values = [[`出货量(M)`, 'YoY']];
    sheet.getRange(`${def.cols[0]}3:${def.cols[1]}3`).format = blackHeader;
  });
  periods.forEach((period, index) => {
    const [shipmentCol, yoyCol] = quarterColumns[index];
    sheet.getRange(`${shipmentCol}2:${yoyCol}2`).merge();
    sheet.getRange(`${shipmentCol}2`).values = [[period]];
    sheet.getRange(`${shipmentCol}2:${yoyCol}2`).format = blackHeader;
    sheet.getRange(`${shipmentCol}3:${yoyCol}3`).values = [[`出货量(M)`, 'YoY']];
    sheet.getRange(`${shipmentCol}3:${yoyCol}3`).format = blackHeader;
  });

  brands.forEach((brand, brandIndex) => {
    const row = 4 + brandIndex;
    const baseFill = brandIndex % 2 ? '#F8FAFC' : '#FFFFFF';
    sheet.getRange(`A${row}`).values = [[brand]];
    sheet.getRange(`A${row}`).format = { fill: baseFill, font: { bold: true, color: '#1F2937' }, borders: bodyBorder };
    periods.forEach((period, index) => {
      const [shipmentCol, yoyCol] = quarterColumns[index];
      const calcRow = calcIndex.get(`${brand}|${period}`);
      sheet.getRange(`${shipmentCol}${row}`).formulas = [[`='计算底稿'!${config.valueCol}${calcRow}`]];
      sheet.getRange(`${yoyCol}${row}`).formulas = [[`='计算底稿'!${config.yoyCol}${calcRow}`]];
      const fill = config.name === '中国' ? baseFill : sourceFill(data.brandQuarterlyStatus[brand][period], baseFill);
      sheet.getRange(`${shipmentCol}${row}:${yoyCol}${row}`).format = { fill, borders: bodyBorder, horizontalAlignment: 'center' };
    });
    for (const def of halfDefs) {
      const [shipmentCol, yoyCol] = def.cols;
      sheet.getRange(`${shipmentCol}${row}`).formulas = [[`=SUM(${def.current.map(col => col+row).join(',')})`]];
      if (def.compareCell) {
        sheet.getRange(`${yoyCol}${row}`).formulas = [[`=IF(${def.compareCell}${row}=0,"",${shipmentCol}${row}/${def.compareCell}${row}-1)`]];
      } else {
        const refs = priorRefs(config, def.periods, brand);
        sheet.getRange(`${yoyCol}${row}`).formulas = [[`=IF(SUM(${refs})=0,"",${shipmentCol}${row}/SUM(${refs})-1)`]];
      }
      const statuses = def.periods.map((period) => data.brandQuarterlyStatus[brand][period]);
      const fill = config.name === '中国' ? '#F8FAFC' : statuses.includes('IDC_OLD_SCOPE') ? '#FEF2F2' : statuses.includes('ESTIMATE') ? '#FFF7ED' : statuses.includes('IDC_YOY_DERIVED') ? '#F5F3FF' : '#EFF6FF';
      sheet.getRange(`${shipmentCol}${row}:${yoyCol}${row}`).format = { fill, borders: bodyBorder, horizontalAlignment: 'center' };
    }
  });

  const vendorTotalRow = 13;
  const marketTotalRow = 14;
  sheet.getRange(`A${vendorTotalRow}`).values = [['8厂商合计']];
  sheet.getRange(`A${marketTotalRow}`).values = [[`${config.name}市场总计`]];
  sheet.getRange(`A${vendorTotalRow}:X${vendorTotalRow}`).format = { fill: '#ECFDF5', font: { bold: true, color: '#065F46' }, borders: bodyBorder };
  sheet.getRange(`A${marketTotalRow}:X${marketTotalRow}`).format = { fill: config.accent, font: { bold: true, color: '#1E3A8A' }, borders: bodyBorder };

  periods.forEach((period, index) => {
    const [shipmentCol, yoyCol] = quarterColumns[index];
    const calcMarketRow = calcIndex.get(`市场总计|${period}`);
    sheet.getRange(`${shipmentCol}${vendorTotalRow}`).formulas = [[`=SUM(${shipmentCol}4:${shipmentCol}11)`]];
    const refs = vendorPriorRefs(config, [period]);
    sheet.getRange(`${yoyCol}${vendorTotalRow}`).formulas = [[`=IF(SUM(${refs})=0,"",${shipmentCol}${vendorTotalRow}/SUM(${refs})-1)`]];
    sheet.getRange(`${shipmentCol}${marketTotalRow}`).formulas = [[`='计算底稿'!${config.valueCol}${calcMarketRow}`]];
    sheet.getRange(`${yoyCol}${marketTotalRow}`).formulas = [[`='计算底稿'!${config.yoyCol}${calcMarketRow}`]];
  });

  for (const def of halfDefs) {
    const [shipmentCol, yoyCol] = def.cols;
    for (const row of [vendorTotalRow, marketTotalRow]) {
      sheet.getRange(`${shipmentCol}${row}`).formulas = [[`=SUM(${def.current.map(col => col+row).join(',')})`]];
    }
    if (def.compareCell) {
      for (const row of [vendorTotalRow, marketTotalRow]) {
        sheet.getRange(`${yoyCol}${row}`).formulas = [[`=IF(${def.compareCell}${row}=0,"",${shipmentCol}${row}/${def.compareCell}${row}-1)`]];
      }
    } else {
      const vendorRefs = vendorPriorRefs(config, def.periods);
      const marketRefs = priorRefs(config, def.periods);
      sheet.getRange(`${yoyCol}${vendorTotalRow}`).formulas = [[`=IF(SUM(${vendorRefs})=0,"",${shipmentCol}${vendorTotalRow}/SUM(${vendorRefs})-1)`]];
      sheet.getRange(`${yoyCol}${marketTotalRow}`).formulas = [[`=IF(SUM(${marketRefs})=0,"",${shipmentCol}${marketTotalRow}/SUM(${marketRefs})-1)`]];
    }
  }

  for (const row of [...Array(8).keys()].map((n) => n + 4).concat([vendorTotalRow, marketTotalRow])) {
    for (const col of ['B','D','F','I','K','M','O','Q','S','U','W']) sheet.getRange(`${col}${row}`).format.numberFormat = '0.0';
    for (const col of ['C','E','G','J','L','N','P','R','T','V','X']) sheet.getRange(`${col}${row}`).format.numberFormat = '+0.0%;-0.0%;0.0%';
  }
  // Keep non-comparable growth blank even in aggregate columns.
  for (const [shipment,yoy] of [...quarterColumns,...halfDefs.map(d=>d.cols)]) {
    const last = ['U','W'].includes(shipment);
    const early = ['B','D','I','K','M','O'].includes(shipment);
    if (early && config.name!=='中国') {
      for (const r of (config.name==='海外'?[7,9,10,13]:[9,13])) sheet.getRange(yoy+r).values=[['—']];
    }
    if(last && config.name==='海外') sheet.getRange(yoy+'10').values=[['—']];
    if(config.name==='中国') sheet.getRange(yoy+'11').values=[['—']];
  }
  sheet.getRange('A15:X15').merge();
  sheet.getRange('A15').values = [[config.note]];
  sheet.getRange('A15:X15').format = { fill: '#F3F4F6', font: { color: '#4B5563', italic: true }, wrapText: true, verticalAlignment: 'center' };
  sheet.getRange('A15:X15').format.rowHeight = 32;
  sheet.getRange('A1:X15').format.font = { name: 'Arial' };
  sheet.getRange('A1:A15').format.columnWidth = 15;
  sheet.getRange('B1:G15').format.columnWidth = 12;
  sheet.getRange('H1:H15').format.columnWidth = 3;
  sheet.getRange('I1:X15').format.columnWidth = 12;
  sheet.getRange('A2:X14').format.rowHeight = 23;
  sheet.freezePanes.freezeRows(3);
  sheet.freezePanes.freezeColumns(1);
}

audit.showGridLines = false;
audit.getRange('A1:L1').values = [[
  '季度','厂商','全球出货(M)','中国出货(M)','海外出货(M)','海外公式核对','全球YoY展示','全球值校验结论','来源状态','来源说明','来源URL','口径备注',
]];
audit.getRange('A1:L1').format = blueHeader;
const auditEntries = [];
for (const brand of [...brands, '市场总计']) {
  for (const period of periods) auditEntries.push({ brand, period, calcRow: calcIndex.get(`${brand}|${period}`) });
}
auditEntries.forEach((entry, index) => {
  const row = index + 2;
  const { brand, period, calcRow } = entry;
  const source = publicChecks[period];
  audit.getRange(`A${row}:B${row}`).values = [[period, brand]];
  audit.getRange(`C${row}`).formulas = [[`='计算底稿'!C${calcRow}`]];
  audit.getRange(`D${row}`).formulas = [[`='计算底稿'!D${calcRow}`]];
  audit.getRange(`E${row}`).formulas = [[`='计算底稿'!E${calcRow}`]];
  audit.getRange(`F${row}`).formulas = [[`=IF(ABS(E${row}-(C${row}-D${row}))<0.000001,"PASS","FAIL")`]];
  audit.getRange(`G${row}`).formulas = [[`='计算底稿'!P${calcRow}`]];
  audit.getRange(`H${row}`).formulas = [[`='计算底稿'!O${calcRow}`]];
  audit.getRange(`I${row}`).formulas = [[`='计算底稿'!L${calcRow}`]];
  audit.getRange(`J${row}`).formulas = [[`='计算底稿'!M${calcRow}`]];
  audit.getRange(`K${row}`).formulas = [[`='计算底稿'!N${calcRow}`]];
  const note = brand === '市场总计'
    ? '全球总量取IDC公开表；中国总量取 IDC PRC 1125；海外为差值'
    : source.vendors[brand] !== undefined || extraCheckMap.has(`${brand}|${period}`)
      ? '全球绝对量已与IDC公开表逐项对齐'
      : '不在当期IDC公开Top 5绝对量表内，不声称为IDC直接值';
  audit.getRange(`L${row}`).values = [[note]];
});
const auditEndRow = auditEntries.length + 1;
audit.getRange(`A2:L${auditEndRow}`).format = { borders: bodyBorder, verticalAlignment: 'top' };
audit.getRange(`C2:E${auditEndRow}`).format.numberFormat = '0.00';
audit.getRange(`G2:G${auditEndRow}`).format.numberFormat = '+0.0%;-0.0%;0.0%';
audit.getRange(`F2:F${auditEndRow}`).format = { fill: '#ECFDF5', font: { bold: true, color: '#065F46' }, horizontalAlignment: 'center', borders: bodyBorder };
audit.getRange(`A1:L${auditEndRow}`).format.font = { name: 'Arial' };
audit.getRange(`A1:B${auditEndRow}`).format.columnWidth = 13;
audit.getRange(`C1:G${auditEndRow}`).format.columnWidth = 17;
audit.getRange(`H1:I${auditEndRow}`).format.columnWidth = 34;
audit.getRange(`J1:J${auditEndRow}`).format.columnWidth = 48;
audit.getRange(`K1:K${auditEndRow}`).format.columnWidth = 62;
audit.getRange(`L1:L${auditEndRow}`).format.columnWidth = 44;
audit.getRange(`H2:L${auditEndRow}`).format.wrapText = true;
audit.freezePanes.freezeRows(1);
audit.freezePanes.freezeColumns(2);

sources.showGridLines = false;
sources.getRange('A1:D1').merge();
sources.getRange('A1').values = [['数据来源、校验规则与口径边界']];
sources.getRange('A1:D1').format = titleStyle;
sources.getRange('A3:D8').values = [
  ['项目','定义','校验方式','结论边界'],
  ['全球厂商','IDC公开Top 5表优先','公开的绝对量逐格匹配','未公开厂商只标估算/反推，不声称官方'],
  ['中国厂商','IDC PRC 1125','按品牌汇总智能手机出货',data.meta.note],
  ['海外厂商','全球出货 − 中国出货','每格使用Excel公式倒减','不是IDC直接披露的海外字段'],
  ['季度全市场YoY','优先采用 IDC 终值','无同版同比时按同期计算','2024 年采用原看板数据'],
  ['半年YoY','当期两季度合计/上年同期两季度合计−1','Excel公式计算','25H1涉及IDC历史重列，按公开可得对比值计算'],
];
sources.getRange('A3:D3').format = blueHeader;
sources.getRange('A4:D8').format = { borders: bodyBorder, wrapText: true, verticalAlignment: 'top' };
sources.getRange('A10:D10').values = [['季度','IDC核对基准','状态','URL']];
sources.getRange('A10:D10').format = blueHeader;
const sourceRows = periods.map((period) => [period, publicChecks[period].label, publicChecks[period].status, publicChecks[period].url]);
sources.getRange(`A11:D${10 + sourceRows.length}`).values = sourceRows;
sources.getRange(`A11:D${10 + sourceRows.length}`).format = { borders: bodyBorder, wrapText: true, verticalAlignment: 'top' };
sources.getRange('A18:D22').values = [
  ['状态代码','含义','是否IDC直接绝对量','颜色'],
  ['IDC_FINAL / IDC_PRELIM / IDC_REVISED','IDC最终、初值或回溯重列','是（仅限公开表所列厂商）','白/蓝'],
  ['IDC_VIA_MM','MacroMicro 转引 IDC','转引','白/蓝'],
  ['ESTIMATE','公开信息约束估算','否','橙'],
  ['缺失值','未披露或缺少同口径基数','留空或以横线表示',''],
];
sources.getRange('A18:D18').format = blueHeader;
sources.getRange('A19:D22').format = { borders: bodyBorder, wrapText: true };
sources.getRange('A1:D22').format.font = { name: 'Arial' };
sources.getRange('A1:A22').format.columnWidth = 26;
sources.getRange('B1:B22').format.columnWidth = 58;
sources.getRange('C1:C22').format.columnWidth = 34;
sources.getRange('D1:D22').format.columnWidth = 70;
sources.freezePanes.freezeRows(1);

const refs = [...data.sourceLedger.slice(7).map(s=>[s.period,s.label,'补充来源',s.url]),
  ...Object.entries(data.regionSources).flatMap(([r,list])=>list.map(s=>[r,s.label,'区域参考',s.url]))];
sources.getRange('A24:D24').values=[['区域或期间','资料','类别','URL']];
sources.getRange('A24:D24').format=blueHeader;
sources.getRange('A25:D'+(24+refs.length)).values=refs;
sources.getRange('A25:D'+(24+refs.length)).format={borders:bodyBorder,wrapText:true,rowHeight:58};
sources.getRange('A4:D22').format.rowHeight=52;
calc.getRange('A2:P'+calcEndRow).format.rowHeight=55;
audit.getRange('A2:L'+auditEndRow).format.rowHeight=55;
const region = workbook.worksheets.add('区域市场');
region.showGridLines=false;
const regionalRows = [], formulas = [];
for (const r of data.meta.regionOrder) for(const q of periods) {
 const shares = data.regionBrandShare[q][r];
 const mass = data.regionQuarterlyTotal[r][q];
 const weight = data.regionWeights[r][q];
 const keys = Object.keys(shares);
 const anchor = regionalRows.length + 5;
 for(const [i,b] of (keys.length?keys:['—']).entries()) {
  const actual=data.regionBrandUnits[q][r][b];
  const shared=shares[b]!=null;
  const row=regionalRows.length+5;
  regionalRows.push([r,q,i?null:mass,data.regionVolumeSource[r]+(data.regionVolumeEstimates[r]?.includes(q)?' 估算':''),b,shared?shares[b]/100:null,data.regionSource[r]+(data.regionEstimates[q][r].includes(b)?' 估算':''),i?null:weight,actual??null,actual!=null?'报告披露':shared&&weight?'按份额估算':'—']);
  if(i && mass!=null) formulas.push(['C'+row,'=C'+anchor]);
  if(weight && (i||weight===mass)) formulas.push(['H'+row, i?'=H'+anchor:'=C'+row]);
  if(actual==null && shared && weight) formulas.push(['I'+row,'=H'+row+'*F'+row]);
 }
}
const end=regionalRows.length+4;
for(const [i,line] of ['区域智能手机出货与份额 · 单位为百万台',data.regionNotes,data.regionSupplement+' 区域总量按厂商重复展示，请勿跨行加总。'].entries()){
 const cells=region.getRange('A'+(i+1)+':J'+(i+1));cells.merge();region.getRange('A'+(i+1)).values=[[line]];cells.format=i?{fill:'#EFF6FF',wrapText:true,rowHeight:38}:titleStyle;
}
region.getRange('A4:J4').values=[['市场','季度','总量 (M)','总量来源','厂商','出货份额','份额来源','同源总量 (M)','厂商出货 (M)','数量依据']];
region.getRange('A4:J4').format=blueHeader;
region.getRange('A5:J'+end).values=regionalRows;
for(const [cell,expr] of formulas) region.getRange(cell).formulas=[[expr]];
region.getRange('A5:J'+end).format={borders:bodyBorder,rowHeight:20};
region.getRange('A1:J'+end).format.columnWidth=17;
for(const col of ['D','G'])region.getRange(col+'1:'+col+end).format.columnWidth=23;
for(const col of ['C','H','I'])region.getRange(col+'5:'+col+end).format.numberFormat='0.00';
region.getRange('F5:F'+end).format.numberFormat='0.0%';
region.freezePanes.freezeRows(4);
const overview = await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 5000 });
console.log(overview.ndjson || overview);
const errorScan = await workbook.inspect({
  kind: 'match',
  searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A',
  options: { useRegex: true, maxResults: 300 },
  summary: 'builder formula error scan',
  maxChars: 8000,
});
console.log(errorScan.ndjson || errorScan);

const previewRanges = {
  '全球厂商出货': 'A1:X15',
  '中国厂商出货': 'A1:X15',
  '海外厂商出货': 'A1:X15',
  '校验结果': `A1:L${auditEndRow}`,
  '计算底稿': `A1:P${calcEndRow}`,
  '来源说明': 'A1:D22', '区域市场':'A1:J13',
};
for (const [sheetName, range] of Object.entries(previewRanges)) {
  const preview = await workbook.render({ sheetName, range, scale: 1, format: 'png' });
  await fs.writeFile(path.join(outputDir, `${sheetName}.png`), new Uint8Array(await preview.arrayBuffer()));
}

const xlsx = await SpreadsheetFile.exportXlsx(workbook);
await xlsx.save(outputPath);
console.log(`SAVED ${outputPath}`);
