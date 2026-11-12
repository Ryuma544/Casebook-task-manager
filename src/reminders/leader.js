// BroadcastChannel leader election for the web fallback. The first tab claims
// leadership; later tabs follow. If the leader goes quiet, the next tab takes
// over. Native platforms use their single OS scheduler instead.

export function createLeaderGate(options = {}) {
  const {
    name = 'task-reminder-leader',
    onChange,
    watchdogMs = 9000,
    heartbeatMs = 4000
  } = options

  const tabId = Math.random().toString(36).slice(2) + Date.now().toString(36)
  let channel = null
  let leader = false
  let lastLeaderAt = 0
  let heartbeat = null
  let watchdog = null
  let startTimer = null
  let running = false

  function announce(kind) {
    try {
      channel?.postMessage({ kind, id: tabId, at: Date.now() })
    } catch (error) {
      /* channel closed */
    }
  }

  function setLeader(next) {
    if (leader === next) return
    leader = next
    onChange?.(next)
  }

  function claim() {
    lastLeaderAt = Date.now()
    setLeader(true)
    announce('leader')
  }

  function start() {
    if (running) return
    running = true

    if (typeof BroadcastChannel === 'undefined') {
      claim()
      return
    }

    channel = new BroadcastChannel(name)
    channel.onmessage = (event) => {
      const message = event.data
      if (!message || message.id === tabId) return
      if (message.kind === 'probe') {
        if (leader) {
          lastLeaderAt = Date.now()
          announce('leader')
        }
        return
      }
      if (message.kind === 'leader') {
        lastLeaderAt = Date.now()
        // Two tabs can claim at the same moment; the lower id wins.
        if (leader && String(message.id) < tabId) setLeader(false)
        return
      }
      if (message.kind === 'bye') {
        lastLeaderAt = 0
      }
    }

    announce('probe')
    startTimer = setTimeout(() => {
      if (!leader && Date.now() - lastLeaderAt > 250) claim()
    }, 300)

    heartbeat = setInterval(() => {
      if (!leader) return
      lastLeaderAt = Date.now()
      announce('leader')
    }, heartbeatMs)

    watchdog = setInterval(() => {
      if (leader) return
      if (Date.now() - lastLeaderAt > watchdogMs) claim()
    }, 2500)
  }

  function stop() {
    running = false
    clearTimeout(startTimer)
    clearInterval(heartbeat)
    clearInterval(watchdog)
    if (leader) announce('bye')
    setLeader(false)
    try { channel?.close() } catch (error) { /* already closed */ }
    channel = null
  }

  return {
    start,
    stop,
    isLeader: () => leader,
    id: tabId
  }
}
