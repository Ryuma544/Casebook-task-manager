// Task actions shared by the list, the calendar day panel and OS notification
// actions: complete (with the next occurrence), undo, snooze and delete with a
// six second soft-delete window.

import { showToast, announce } from './toast.js'
import { createEditor } from './editor.js'
import { fmtFull } from '../dates.js'

export function createTaskActions({ store, reminders, onChange }) {
  const editor = createEditor({
    store,
    onSaved: () => onChange?.(),
    onDelete: (task) => remove(task)
  })

  function hour12() {
    return store.getSettings().hour12
  }

  async function toggle(task) {
    if (!task) return
    if (task.done) {
      await store.reopenTask(task.id)
      announce('Task reopened')
      onChange?.()
      return
    }
    await complete(task)
  }

  async function complete(task) {
    const result = await store.completeTask(task.id)
    if (!result) return
    const next = result.next
    showToast({
      title: next ? 'Done · next one created' : 'Task completed',
      description: next ? next.title + ' · ' + fmtFull(next.dueAt, hour12()) : task.title,
      duration: 6000,
      actions: [{
        label: 'Undo',
        onClick: async () => {
          if (next) await store.purgeTask(next.id)
          await store.reopenTask(task.id)
          onChange?.()
          announce('Task restored')
        }
      }]
    })
    announce('Task completed')
    onChange?.()
  }

  function remove(task) {
    if (!task) return
    let undone = false
    const timer = setTimeout(() => {
      if (!undone) store.purgeTask(task.id)
    }, 6500)

    store.deleteTask(task.id).then(() => {
      showToast({
        title: 'Task deleted',
        description: task.title,
        duration: 6000,
        actions: [{
          label: 'Undo',
          onClick: async () => {
            undone = true
            clearTimeout(timer)
            await store.restoreTask(task.id)
            onChange?.()
            announce('Task restored')
          }
        }]
      })
      announce('Task deleted')
      onChange?.()
    })
  }

  async function clearDone(doneTasks) {
    if (!doneTasks.length) return
    const ids = doneTasks.map((task) => task.id)
    await store.deleteMany(ids)
    let undone = false
    const timer = setTimeout(() => {
      if (!undone) ids.forEach((id) => store.purgeTask(id))
    }, 6500)
    showToast({
      title: ids.length + (ids.length === 1 ? ' task cleared' : ' tasks cleared'),
      duration: 6000,
      actions: [{
        label: 'Undo',
        onClick: async () => {
          undone = true
          clearTimeout(timer)
          await store.restoreMany(ids)
          onChange?.()
          announce('Tasks restored')
        }
      }]
    })
    announce(ids.length + ' completed tasks cleared')
    onChange?.()
  }

  async function snooze(task, value) {
    if (!task) return
    await reminders.snooze(task.id, value)
    const label = value === 'tomorrow' ? 'tomorrow at 9:00 AM' : value + ' minutes'
    showToast({ title: 'Snoozed for ' + label, description: task.title, duration: 3000 })
    announce('Snoozed for ' + label)
    onChange?.()
  }

  function edit(task) {
    editor.open(task)
  }

  function openEditorFor(id) {
    const task = store.find(id)
    if (task) editor.open(task)
  }

  return { toggle, complete, reopen: (task) => store.reopenTask(task.id), remove, clearDone, snooze, edit, openEditorFor, editor }
}
