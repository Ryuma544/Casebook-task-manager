// Uploaded timetable PDFs have to outlive the session, but the file itself is
// far too large for the desk's JSON drawer. The main process keeps the bytes in
// userData/pdfs; only the small parsed summary is ever written to the desk.
//
// Every call goes through the preload bridge, so the renderer stays sandboxed.
// A renderer without the bridge (a test harness, a stray window) behaves as if
// the folder were empty rather than reaching for browser storage.

const bridge = typeof window !== 'undefined' ? window.taskBridge : null

export async function storePdf(id, blob) {
  if (!id || !bridge?.writePdf) return false
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return bridge.writePdf(String(id), bytes)
}

export async function readStoredPdf(id) {
  if (!id || !bridge?.readPdf) return null
  const bytes = await bridge.readPdf(String(id))
  if (!bytes || !bytes.byteLength) return null
  return new Blob([bytes], { type: 'application/pdf' })
}

export async function deleteStoredPdf(id) {
  if (!id || !bridge?.deletePdf) return false
  return bridge.deletePdf(String(id))
}

// The pages drawn from a PDF are cached separately. Parsing and painting the
// PDF again on every launch is the slow part (and the part that can stall), so
// the folder prefers this cache and only redraws when it is missing.
export async function readStoredPages(id) {
  if (!id || !bridge?.readPages) return null
  const pages = await bridge.readPages(String(id))
  return Array.isArray(pages) && pages.length ? pages : null
}

export async function storePages(id, pages) {
  if (!id || !Array.isArray(pages) || !pages.length || !bridge?.writePages) return false
  return bridge.writePages(String(id), pages)
}

export async function deleteStoredPages(id) {
  if (!id || !bridge?.deletePages) return false
  return bridge.deletePages(String(id))
}
