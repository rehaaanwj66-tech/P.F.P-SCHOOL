import * as XLSX from 'xlsx';

export function exportToExcel(
  fileName: string,
  sheetName: string,
  rows: Array<Record<string, string | number>>,
): void {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const safeName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(workbook, safeName);
}

export async function parseExcelFile(file: File): Promise<Array<Record<string, unknown>>> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, {type: 'array'});
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const worksheet = workbook.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);
}
