// Timetable PDF viewer. pdf.js is bundled locally (no CDN) and the file never
// leaves the device: it is stored as a Blob and rendered to a canvas.

import { esc, icon } from './dom.js'
import { announce, showToast } from './toast.js'
import { uid } from '../model.js'

const MAX_SIZE = 20 * 1024 * 1024

function stripExt(name) {
  return String(name || 'timetable').replace(/\.pdf$/i, '').slice(0, 80) || 'timetable'
}

export function createTimetableView({ platform, store }) {
  const root = document.getElementById('timetableView')
  let pdfjsPromise = null
  let doc = null
  let currentId = null
  let pageNum = 1
  let zoom = 'fit'
  let effectiveScale = 1
  let pdfs = []
  let token = 0
  let renderToken = 0
  let saveTimer = null
  const pointers = new Map()
  let pinch = null
  let panStart = null

  let stage = null
  let canvas = null
  let tabsEl = null
  let pageLabel = null
  let zoomLabel = null
  let toolbar = null
  let emptyEl = null

  function getPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = (async () => {
        const pdfjs = await import('pdfjs-dist')
        const Worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')).default
        pdfjs.GlobalWorkerOptions.workerPort = new Worker()
        return pdfjs
      })()
    }
    return pdfjsPromise
  }

  function buildShell() {
    root.innerHTML =
      '<div class="pdf">' +
        '<div class="pdf-head">' +
          '<div class="pdf-tabs" role="tablist" aria-label="Timetable PDFs"></div>' +
          '<button type="button" class="btn btn-secondary btn-sm pdf-upload" data-pdf="upload">' + icon('upload', 15) + '<span>Upload PDF</span></button>' +
        '</div>' +
        '<div class="pdf-stage" data-drop tabindex="0" aria-label="PDF viewer">' +
          '<canvas class="pdf-canvas"></canvas>' +
          '<div class="pdf-empty">' +
            icon('file', 22) +
            '<p><strong>No timetable yet</strong></p>' +
            '<p class="pdf-empty-hint">Drop a PDF here, or use Upload. Files stay on this device.</p>' +
          '</div>' +
        '</div>' +
        '<div class="pdf-dock pdf-toolbar" role="toolbar" aria-label="PDF controls">' +
          '<div class="pdf-group">' +
            '<button type="button" class="pdf-dock-btn" data-pdf="prev" aria-label="Previous page">' + icon('chevronLeft', 16) + '</button>' +
            '<span class="pdf-page" data-pdf="pageLabel">–</span>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="next" aria-label="Next page">' + icon('chevronRight', 16) + '</button>' +
          '</div>' +
          '<span class="pdf-divider" aria-hidden="true"></span>' +
          '<div class="pdf-group">' +
            '<button type="button" class="pdf-dock-btn" data-pdf="zoomOut" aria-label="Zoom out">' + icon('zoomOut', 16) + '</button>' +
            '<button type="button" class="pdf-fit" data-pdf="fit" aria-label="Fit width">Fit</button>' +
            '<span class="pdf-zoom" data-pdf="zoomLabel">100%</span>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="zoomIn" aria-label="Zoom in">' + icon('zoomIn', 16) + '</button>' +
          '</div>' +
          '<span class="pdf-divider" aria-hidden="true"></span>' +
          '<div class="pdf-group">' +
            '<button type="button" class="pdf-dock-btn" data-pdf="fullscreen" aria-label="Fullscreen">' + icon('maximize', 16) + '</button>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="download" aria-label="Download PDF">' + icon('download', 16) + '</button>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="share" aria-label="Share PDF">' + icon('share', 16) + '</button>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="external" aria-label="Open in another app">' + icon('external', 16) + '</button>' +
            '<button type="button" class="pdf-dock-btn" data-pdf="replace" aria-label="Replace PDF">' + icon('repeat', 16) + '</button>' +
            '<button type="button" class="pdf-dock-btn pdf-dock-btn--danger" data-pdf="remove" aria-label="Remove PDF">' + icon('trash', 16) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>'

    stage = root.querySelector('.pdf-stage')
    canvas = root.querySelector('.pdf-canvas')
    tabsEl = root.querySelector('.pdf-tabs')
    pageLabel = root.querySelector('[data-pdf="pageLabel"]')
    zoomLabel = root.querySelector('[data-pdf="zoomLabel"]')
    toolbar = root.querySelector('.pdf-toolbar')
    emptyEl = root.querySelector('.pdf-empty')

    root.addEventListener('click', onToolbarClick)
    tabsEl.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-pdf-id]')
      if (tab) selectPdf(tab.dataset.pdfId)
    })
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerUp)
    stage.addEventListener('pointercancel', onPointerUp)
    stage.addEventListener('dragover', (event) => {
      event.preventDefault()
      stage.classList.add('is-drop')
    })
    stage.addEventListener('dragleave', () => stage.classList.remove('is-drop'))
    stage.addEventListener('drop', async (event) => {
      event.preventDefault()
      stage.classList.remove('is-drop')
      const file = event.dataTransfer?.files?.[0]
      if (file) await addFile(file)
    })
    document.addEventListener('fullscreenchange', () => {
      setTimeout(() => { if (doc) renderPage() }, 90)
    })
    window.addEventListener('resize', () => {
      if (doc && zoom === 'fit' && !root.hidden) {
        clearTimeout(saveTimer)
        saveTimer = setTimeout(renderPage, 120)
      }
    })
    document.addEventListener('dragover', (event) => event.preventDefault())
    document.addEventListener('drop', (event) => event.preventDefault())
  }

  function renderTabs() {
    tabsEl.innerHTML = pdfs.map((pdf) =>
      '<button type="button" role="tab" class="pdf-tab" data-pdf-id="' + esc(pdf.id) + '" aria-selected="' +
      String(pdf.id === currentId) + '" title="' + esc(pdf.name) + '">' + esc(pdf.name) + '</button>'
    ).join('')
    tabsEl.hidden = pdfs.length === 0
  }

  function showEmpty() {
    emptyEl.hidden = false
    canvas.hidden = true
    stage.classList.remove('has-pdf')
    pageLabel.textContent = '–'
    zoomLabel.textContent = '100%'
    toolbar.querySelectorAll('button').forEach((button) => {
      if (button.dataset.pdf !== 'upload') button.disabled = true
    })
  }

  function updateToolbar() {
    if (!doc) return
    pageLabel.textContent = pageNum + ' / ' + doc.numPages
    zoomLabel.textContent = Math.round(effectiveScale * 100) + '%'
    toolbar.querySelector('[data-pdf="prev"]').disabled = pageNum <= 1
    toolbar.querySelector('[data-pdf="next"]').disabled = pageNum >= doc.numPages
  }

  function saveView() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (currentId) platform.storage.putMeta('pdfView:' + currentId, { page: pageNum, zoom })
    }, 400)
  }

  function fitScale() {
    const width = Math.max(200, stage.clientWidth - 32)
    return width / 612 // A4 width in points; refined per page below
  }

  async function renderPage() {
    if (!doc) return
    const myToken = ++renderToken
    const page = await doc.getPage(Math.min(Math.max(1, pageNum), doc.numPages))
    if (myToken !== renderToken) return

    const base = page.getViewport({ scale: 1 })
    const available = Math.max(160, stage.clientWidth - 32)
    const scale = zoom === 'fit' ? available / base.width : Number(zoom)
    effectiveScale = Math.min(8, Math.max(0.15, scale))
    const viewport = page.getViewport({ scale: effectiveScale })

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(viewport.width * dpr)
    canvas.height = Math.round(viewport.height * dpr)
    canvas.style.width = Math.round(viewport.width) + 'px'
    canvas.style.height = Math.round(viewport.height) + 'px'
    canvas.hidden = false
    emptyEl.hidden = true
    stage.classList.add('has-pdf')

    const context = canvas.getContext('2d', { alpha: false })
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)

    try {
      await page.render({
        canvasContext: context,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
      }).promise
    } catch (error) {
      if (myToken === renderToken) console.warn('PDF render failed', error)
      return
    }
    if (myToken !== renderToken) return
    updateToolbar()
    saveView()
  }

  async function loadDocument() {
    const myToken = ++token
    if (doc) {
      try { await doc.destroy() } catch (error) { /* already gone */ }
      doc = null
    }
    if (!currentId) {
      showEmpty()
      return
    }

    const record = await platform.storage.getPdf(currentId)
    if (!record || !record.blob) {
      showEmpty()
      return
    }

    try {
      const pdfjs = await getPdfjs()
      const data = new Uint8Array(await record.blob.arrayBuffer())
      const loading = pdfjs.getDocument({ data })
      const loaded = await loading.promise
      if (myToken !== token) {
        loaded.destroy()
        return
      }
      doc = loaded
      const saved = await platform.storage.getMeta('pdfView:' + currentId)
      pageNum = Math.min(doc.numPages, Math.max(1, saved?.page || 1))
      zoom = saved?.zoom === 'fit' || typeof saved?.zoom === 'number' ? saved.zoom : 'fit'
      toolbar.querySelectorAll('button').forEach((button) => { button.disabled = false })
      await renderPage()
    } catch (error) {
      console.error('Could not open PDF', error)
      showToast({ title: 'Could not open this PDF', description: 'The file may be corrupted.', duration: 5000 })
      showEmpty()
    }
  }

  async function refreshList() {
    pdfs = await platform.storage.listPdfs()
    if (currentId && !pdfs.some((pdf) => pdf.id === currentId)) currentId = null
    renderTabs()
  }

  async function selectPdf(id) {
    if (!id || id === currentId) return
    currentId = id
    renderTabs()
    await store.setSettings({ pdfId: id })
    await loadDocument()
  }

  async function addFile(file) {
    if (!file) return
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf) {
      showToast({ title: 'Choose a PDF file', duration: 4000 })
      return
    }
    if (file.size > MAX_SIZE) {
      showToast({ title: 'PDF is larger than 20 MB', description: 'Compress it or split it first.', duration: 5000 })
      return
    }
    const record = {
      id: uid(),
      name: stripExt(file.name),
      size: file.size,
      mime: 'application/pdf',
      createdAt: Date.now(),
      blob: file
    }
    await platform.storage.putPdf(record)
    currentId = record.id
    await store.setSettings({ pdfId: record.id })
    await refreshList()
    await loadDocument()
    announce('Timetable added')
  }

  async function upload() {
    const file = await platform.pickFile({ accept: 'application/pdf' })
    if (file) await addFile(file)
  }

  async function replaceCurrent() {
    if (!currentId) return
    const file = await platform.pickFile({ accept: 'application/pdf' })
    if (!file) return
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf || file.size > MAX_SIZE) {
      showToast({ title: isPdf ? 'PDF is larger than 20 MB' : 'Choose a PDF file', duration: 5000 })
      return
    }
    const existing = await platform.storage.getPdf(currentId)
    if (!existing) return
    await platform.storage.putPdf({
      ...existing,
      name: stripExt(file.name),
      size: file.size,
      blob: file
    })
    await platform.storage.putMeta('pdfView:' + currentId, { page: 1, zoom: 'fit' })
    pageNum = 1
    zoom = 'fit'
    await refreshList()
    await loadDocument()
    announce('Timetable replaced')
  }

  async function removeCurrent() {
    if (!currentId) return
    const record = await platform.storage.getPdf(currentId)
    if (!record) return
    await platform.storage.deletePdf(currentId)
    currentId = null
    doc?.destroy()
    doc = null
    await refreshList()

    if (pdfs.length) {
      currentId = pdfs[0].id
      await store.setSettings({ pdfId: currentId })
      await loadDocument()
    } else {
      await store.setSettings({ pdfId: null })
      showEmpty()
    }

    let undone = false
    showToast({
      title: 'Timetable removed',
      description: record.name,
      duration: 6000,
      actions: [{
        label: 'Undo',
        onClick: async () => {
          undone = true
          await platform.storage.putPdf(record)
          currentId = record.id
          await store.setSettings({ pdfId: record.id })
          await refreshList()
          await loadDocument()
          announce('Timetable restored')
        }
      }]
    })
    announce(undone ? 'Timetable removed' : 'Timetable removed')
  }

  async function currentBlob() {
    if (!currentId) return null
    return platform.storage.getPdf(currentId)
  }

  async function onToolbarClick(event) {
    const button = event.target.closest('[data-pdf]')
    if (!button) return
    const action = button.dataset.pdf

    if (action === 'upload') return upload()
    if (!doc && action !== 'upload') return

    if (action === 'prev' && pageNum > 1) {
      pageNum -= 1
      await renderPage()
    } else if (action === 'next' && doc && pageNum < doc.numPages) {
      pageNum += 1
      await renderPage()
    } else if (action === 'zoomIn' || action === 'zoomOut') {
      const base = zoom === 'fit' ? effectiveScale : Number(zoom)
      const next = action === 'zoomIn' ? base * 1.25 : base / 1.25
      zoom = Math.min(6, Math.max(0.2, next))
      await renderPage()
    } else if (action === 'fit') {
      zoom = 'fit'
      await renderPage()
    } else if (action === 'fullscreen') {
      if (document.fullscreenElement) document.exitFullscreen?.()
      else stage.requestFullscreen?.().catch(() => {})
    } else if (action === 'download') {
      const record = await currentBlob()
      if (record) await platform.saveFile({ name: record.name + '.pdf', blob: record.blob })
    } else if (action === 'share') {
      const record = await currentBlob()
      if (record) await platform.shareFile({ name: record.name + '.pdf', blob: record.blob, mime: 'application/pdf' })
    } else if (action === 'external') {
      const record = await currentBlob()
      if (!record) return
      if (platform.id === 'android') {
        // Android has no file provider for the WebView blob, so the share sheet
        // is the equivalent of "open externally".
        await platform.shareFile({ name: record.name + '.pdf', blob: record.blob, mime: 'application/pdf' })
      } else if (platform.id === 'desktop') {
        // A blob URL only exists inside the renderer; save it instead.
        await platform.saveFile({ name: record.name + '.pdf', blob: record.blob })
        showToast({ title: 'Saved PDF', description: 'Open it from the file dialog location.', duration: 4500 })
      } else {
        const url = URL.createObjectURL(record.blob)
        await platform.openExternal(url)
        setTimeout(() => URL.revokeObjectURL(url), 60000)
      }
    } else if (action === 'replace') {
      await replaceCurrent()
    } else if (action === 'remove') {
      await removeCurrent()
    }
  }

  function onPointerDown(event) {
    if (!doc) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale: effectiveScale, factor: 1 }
      panStart = null
    } else if (pointers.size === 1) {
      panStart = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop }
    }
    try { stage.setPointerCapture(event.pointerId) } catch (error) { /* unsupported */ }
  }

  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      pinch.factor = Math.min(4, Math.max(0.35, distance / (pinch.distance || 1)))
      canvas.style.transformOrigin = 'center top'
      canvas.style.transform = 'scale(' + pinch.factor + ')'
      event.preventDefault()
    } else if (panStart && pointers.size === 1) {
      stage.scrollLeft = panStart.left - (event.clientX - panStart.x)
      stage.scrollTop = panStart.top - (event.clientY - panStart.y)
    }
  }

  function onPointerUp(event) {
    if (!pointers.has(event.pointerId)) return
    pointers.delete(event.pointerId)
    if (pinch && pointers.size < 2) {
      const startScale = pinch.scale
      const factor = pinch.factor
      pinch = null
      canvas.style.transform = ''
      if (Math.abs(factor - 1) > 0.02) {
        zoom = Math.min(6, Math.max(0.2, startScale * factor))
        renderPage()
      }
    }
    if (pointers.size === 0) panStart = null
  }

  async function init() {
    buildShell()
    showEmpty()
    await refreshList()
    const preferred = store.getSettings().pdfId
    currentId = pdfs.find((pdf) => pdf.id === preferred)?.id || pdfs[0]?.id || null
    if (currentId) {
      renderTabs()
      await loadDocument()
    } else {
      renderTabs()
    }
  }

  async function show() {
    if (!doc && currentId) await loadDocument()
    else if (doc && zoom === 'fit') await renderPage()
  }

  // Called after a backup import so newly restored PDFs show up.
  async function refresh() {
    await refreshList()
    if (!currentId) {
      currentId = pdfs[0]?.id || null
      if (currentId) await loadDocument()
      else showEmpty()
    } else {
      renderTabs()
    }
  }

  return { init, show, refresh }
}
