// A valid one-page PDF, built byte by byte so the verification run does not
// need a binary fixture in the repository. pdf.js is strict about the cross
// reference table, so the offsets are computed from the real object positions.

export function buildOnePagePdf(text = 'Timetable') {
  const escaped = String(text).replace(/[\\()]/g, '\\$&')
  const stream = 'BT /F1 24 Tf 40 320 Td (' + escaped + ') Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + Buffer.byteLength(stream, 'latin1') + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n'
  })

  const xrefOffset = Buffer.byteLength(pdf, 'latin1')
  const rows = ['0000000000 65535 f ']
  for (const offset of offsets) rows.push(String(offset).padStart(10, '0') + ' 00000 n ')
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n' + rows.join('\n') + '\n'
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\n'
  pdf += 'startxref\n' + xrefOffset + '\n%%EOF\n'

  return Buffer.from(pdf, 'latin1')
}
