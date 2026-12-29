import fs from 'node:fs';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

const workbookPath = process.argv[2];
if (!workbookPath) throw new Error('usage: node verify_overseas_excel.mjs <workbook.xlsx>');

const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(workbookPath));
const sheets = await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 3000 });
console.log(sheets.ndjson || sheets);

const requiredSheets = ['全球厂商出货', '中国厂商出货', '海外厂商出货', '计算底稿', '来源说明','校验结果','区域市场'];
const sheetText = sheets.ndjson || String(sheets);
for (const name of requiredSheets) {
  if (!sheetText.includes(`"name":"${name}"`)) throw new Error(`missing required sheet: ${name}`);
}

async function inspectTable(sheetName) {
  const result = await workbook.inspect({
    kind: 'table',
    range: `${sheetName}!A2:X14`,
    include: 'values,formulas',
    tableMaxRows: 14,
    tableMaxCols: 24,
    maxChars: 18000,
  });
  const text = result.ndjson || String(result);

  const record = text.split('\n').map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).find((item) => item?.kind === 'table');
  if (!record) throw new Error(`unable to inspect table: ${sheetName}`);
  return record.values;
}

const globalValues = await inspectTable('全球厂商出货');
const chinaValues = await inspectTable('中国厂商出货');
const overseasValues = await inspectTable('海外厂商出货');

function rowMap(values) {
  return new Map(values.slice(2).map((row) => [row[0], row]));
}

const globalRows = rowMap(globalValues);
const chinaRows = rowMap(chinaValues);
const overseasRows = rowMap(overseasValues);
const data = JSON.parse(fs.readFileSync(new URL('../data/overseas_2026Q3.json', import.meta.url)));
for (const b of data.meta.brandOrder) {
  const gl=globalRows.get(b), cn=chinaRows.get(b), ov=overseasRows.get(b);
  let ytd=0;
  data.meta.detailQuarters.forEach((q,index)=>{
    const i=8+index*2;
    const G=data.brandQuarterly[b][q], C=data.brandChinaQuarterly[b][q];
    if (q.startsWith('26')) ytd+=G-C;
    for(const [actual,target] of [[gl[i],G],[cn[i],C],[ov[i],G-C]]) {
      if (actual == null || !(Math.abs(actual-target)<1e-6)) throw Error([b,q,actual,target].join(' '));
    }
  });
  if (!(Math.abs(ov[22]-ytd)<1e-6)) throw Error(b+' YTD mismatch');
}
const errors = await workbook.inspect({
  kind: 'match',
  searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A',
  options: { useRegex: true, maxResults: 300 },
  summary: 'final formula error scan',
  maxChars: 8000,
});
const errorText = errors.ndjson || String(errors);
console.log(errorText);
if (errorText.includes('"match"')) process.exit(1);
console.log('PASS: three market sheets, seven quarters and YTD, overseas formulas and formula-error scan verified.');
