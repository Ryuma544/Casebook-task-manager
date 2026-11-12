// Desktop storage. The Electron main process owns a single JSON document in
// app.getPath('userData') and writes it atomically (tmp file + rename), so the
// scheduler can read tasks while the window is closed.
//
// PDF blobs live as files in userData/pdfs; their metadata sits in the document.

export function createFileStorage(bridge) {
  if (!bridge) throw new Error('Desktop bridge unavailable')

  let doc = null
  let chain = Promise.resolve()

  async function ensure() {
    if (doc) return doc
    const loaded = await bridge.load()
    doc = loaded && typeof loaded === 'object' ? loaded : {}
    if (!Array.isArray(doc.tasks)) doc.tasks = []
    if (!Array.isArray(doc.pdfs)) doc.pdfs = []
    if (!doc.meta || typeof doc.meta !== 'object') doc.meta = {}
    if (!doc.settings || typeof doc.settings !== 'object') doc.settings = {}
    return doc
  }

  function save() {
    const snapshot = doc
    chain = chain.then(() => bridge.save(snapshot)).catch((error) => {
      console.error('Could not save tasks', error)
    })
    return chain
  }

  return {
    kind: 'file',

    async getAllTasks() {
      const data = await ensure()
      return data.tasks.slice()
    },

    async putTask(task) {
      const data = await ensure()
      const index = data.tasks.findIndex((item) => item.id === task.id)
      if (index === -1) data.tasks.push(task)
      else data.tasks[index] = task
      await save()
      return task
    },

    async putTasks(list) {
      const data = await ensure()
      const byId = new Map(data.tasks.map((task) => [task.id, task]))
      list.forEach((task) => byId.set(task.id, task))
      data.tasks = [...byId.values()]
      await save()
    },

    async deleteTask(id) {
      const data = await ensure()
      data.tasks = data.tasks.filter((task) => task.id !== id)
      await save()
    },

    async getSettings() {
      const data = await ensure()
      return data.settings || null
    },

    async putSettings(settings) {
      const data = await ensure()
      data.settings = settings
      await save()
    },

    async listPdfs() {
      const data = await ensure()
      return data.pdfs.slice().sort((a, b) => a.createdAt - b.createdAt)
    },

    async getPdf(id) {
      const data = await ensure()
      const meta = data.pdfs.find((item) => item.id === id)
      if (!meta) return null
      const bytes = await bridge.readPdf(id)
      if (!bytes) return null
      return { ...meta, blob: new Blob([bytes], { type: meta.mime || 'application/pdf' }) }
    },

    async putPdf(record) {
      const data = await ensure()
      const bytes = new Uint8Array(await record.blob.arrayBuffer())
      await bridge.writePdf(record.id, bytes)
      const meta = { id: record.id, name: record.name, size: record.size, mime: record.mime, createdAt: record.createdAt }
      const index = data.pdfs.findIndex((item) => item.id === record.id)
      if (index === -1) data.pdfs.push(meta)
      else data.pdfs[index] = meta
      await save()
    },

    async deletePdf(id) {
      const data = await ensure()
      data.pdfs = data.pdfs.filter((item) => item.id !== id)
      await bridge.deletePdf(id)
      await save()
    },

    async getMeta(key) {
      const data = await ensure()
      return data.meta[key]
    },

    async putMeta(key, value) {
      const data = await ensure()
      data.meta[key] = value
      await save()
    },

    async clearAll() {
      const data = await ensure()
      const pdfIds = data.pdfs.map((item) => item.id)
      data.tasks = []
      data.pdfs = []
      data.settings = {}
      await Promise.all(pdfIds.map((id) => bridge.deletePdf(id)))
      await save()
    },

    async close() {
      await chain
    }
  }
}
