import { describe, expect, it } from 'vitest'
import { buildOnePagePdf } from '../scripts/pdf-fixture.mjs'

describe('the PDF fixture', () => {
  const pdf = buildOnePagePdf()

  it('is a PDF with the expected objects', () => {
    expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4')
    const text = pdf.toString('latin1')
    expect(text).toContain('/Type /Catalog')
    expect(text).toContain('/Type /Pages')
    expect(text).toContain('/MediaBox [0 0 400 500]')
    expect(text).toContain('(Timetable)')
  })

  it('points startxref at the cross reference table', () => {
    const text = pdf.toString('latin1')
    const match = text.match(/startxref\n(\d+)\n%%EOF/)
    expect(match).not.toBeNull()
    const offset = Number(match[1])
    expect(offset).toBeGreaterThan(0)
    expect(offset).toBeLessThan(pdf.length)
    expect(text.slice(offset, offset + 4)).toBe('xref')
  })

  it('has an entry for every object, at the right offset', () => {
    const text = pdf.toString('latin1')
    const xrefAt = text.indexOf('xref\n')
    const header = text.slice(xrefAt).match(/^xref\n0 (\d+)\n([\s\S]*?)trailer/)
    expect(header).not.toBeNull()
    const entries = header[2].trim().split('\n')
    expect(entries).toHaveLength(Number(header[1]))
    entries.slice(1).forEach((row, index) => {
      const offset = Number(row.slice(0, 10))
      expect(text.slice(offset, offset + String(index + 1).length)).toBe(String(index + 1))
      expect(text.slice(offset + String(index + 1).length, offset + String(index + 1).length + 6)).toMatch(/^ 0 obj/)
    })
  })
})
