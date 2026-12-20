const ExcelJS = require('exceljs');
const path = require('path');
const workbook = new ExcelJS.Workbook();
workbook.xlsx.readFile(path.join(__dirname, 'templates', 'LISTADOGENERAL.xlsx')).then(() => {
  const sheet = workbook.getWorksheet(1);
  console.log('Sheet name:', sheet.name);
  for (let i = 1; i <= 20; i++) {
    const row = sheet.getRow(i);
    const values = row.values;
    if (values && values.length > 1) console.log(i, JSON.stringify(values.slice(1)));
  }
}).catch(err => {
  console.error(err);
  process.exit(1);
});
