import { describe, it, expect } from 'vitest'
import { createStore } from '../src/state.js'

function memoryStorage() {
  let tasks = []
  let settings = null
  return {
    kind: 'memory',
    async getAllTasks() { return tasks.map((task) => ({ ...task })) },
    async putTask(task) {
      const index = tasks.findIndex((item) => item.id === task.id)
      if (index === -1) tasks.push({ ...task })
      else tasks[index] = { ...task }
      return task
    },
    async putTasks(list) { for (const task of list) await this.putTask(task) },
    async deleteTask(id) { tasks = tasks.filter((task) => task.id !== id) },
    async getSettings() { return settings },
    async putSettings(value) { settings = value },
    async clearAll() { tasks = []; settings = null }
  }
}

describe('store', () => {
  it('creates exactly N occurrences for a counted series', async () => {
    const store = createStore(memoryStorage(), { tasks: [] })
    const dueAt = new Date(2026, 10, 12, 9, 0).getTime()
    const task = await store.addTask({
      title: 'Standup',
      dueAt,
      repeat: { freq: 'daily', count: 2 }
    })

    const first = await store.completeTask(task.id)
    expect(first.next).toBeTruthy()
    expect(first.task.nextId).toBe(first.next.id)
    expect(first.next.dueAt).toBe(dueAt + 86400000)

    // Completing the final occurrence must not create a third one.
    const second = await store.completeTask(first.next.id)
    expect(second.next).toBeNull()
    expect(store.getTasks()).toHaveLength(2)
  })

  it('removes the generated next occurrence when a task is reopened', async () => {
    const store = createStore(memoryStorage(), { tasks: [] })
    const dueAt = new Date(2026, 10, 12, 9, 0).getTime()
    const task = await store.addTask({ title: 'Water', dueAt, repeat: { freq: 'daily' } })

    const first = await store.completeTask(task.id)
    const nextId = first.next.id
    await store.reopenTask(task.id)

    expect(store.find(nextId)).toBeNull()
    expect(store.find(task.id).done).toBe(false)
    expect(store.find(task.id).nextId).toBeNull()
    expect(store.getTasks()).toHaveLength(1)
  })

  it('keeps snooze and notifiedFor semantics', async () => {
    const store = createStore(memoryStorage(), { tasks: [] })
    const dueAt = Date.now() + 3600000
    const task = await store.addTask({ title: 'Call', dueAt })

    await store.setNotified(task.id, dueAt)
    expect(store.find(task.id).notifiedFor).toBe(dueAt)

    const before = Date.now()
    await store.snoozeTask(task.id, 5)
    const snoozed = store.find(task.id)
    expect(snoozed.snoozeUntil).toBeGreaterThanOrEqual(before + 5 * 60000)
    expect(snoozed.notifiedFor).toBeNull()
  })

  it('soft deletes, restores and purges', async () => {
    const store = createStore(memoryStorage(), { tasks: [] })
    const task = await store.addTask({ title: 'Temp', dueAt: Date.now() + 60000 })

    await store.deleteTask(task.id)
    expect(store.find(task.id).deletedAt).toBeTruthy()
    expect(store.find(task.id).id).toBe(task.id)

    await store.restoreTask(task.id)
    expect(store.find(task.id).deletedAt).toBeNull()

    await store.purgeTask(task.id)
    expect(store.find(task.id)).toBeNull()
  })

  it('resets notification state when the due date changes', async () => {
    const store = createStore(memoryStorage(), { tasks: [] })
    const dueAt = Date.now() + 3600000
    const task = await store.addTask({ title: 'Move', dueAt })
    await store.setNotified(task.id, dueAt)
    await store.snoozeTask(task.id, 15)

    await store.updateTask(task.id, { dueAt: dueAt + 86400000 })
    const updated = store.find(task.id)
    expect(updated.notifiedFor).toBeNull()
    expect(updated.snoozeUntil).toBe(0)
  })
})
