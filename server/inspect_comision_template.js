const Excel = require('exceljs');
const path = require('path');
const fs = require('fs');
const template = path.join(__dirname, 'templates', 'REPORTE(COMISION).xlsx');
console.log('Template exists:', fs.existsSync(template), template);
(async () => {
  const wb = new Excel.Workbook();
  await wb.xlsx.readFile(template);
  const sheet = wb.getWorksheet(1);
  console.log('Sheet name:', sheet.name);
  const merges = sheet._merges || {};
  const mergeKeys = Array.isArray(merges) ? merges : Object.keys(merges);
  console.log('Merged ranges:', mergeKeys.length ? mergeKeys : mergeKeys);
  const targets = ['C12','D12','E12','F12','G12','H12','I12','J12','K12','D14','D15','D16','D17','D18','E15','F15'];
  targets.forEach(addr => {
    const cell = sheet.getCell(addr);
    console.log(addr, 'value=', JSON.stringify(cell.value), 'master=', cell.master ? cell.master.address : null, 'type=', cell.type, 'style=', cell.style && Object.keys(cell.style));
  });
  console.log('Rows 10-20:');
  for (let r = 10; r <= 20; r++) {
    const row = sheet.getRow(r);
    const vals = [];
    for (let c = 1; c <= 12; c++) {
      vals.push(sheet.getRow(r).getCell(c).value);
    }
    console.log(r, JSON.stringify(vals));
  }
})();
