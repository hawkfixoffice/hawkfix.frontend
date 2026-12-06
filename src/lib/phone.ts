import { useSyncExternalStore } from 'react'

/** Номер клиента в формах «Napisz na WhatsApp».
 *
 *  Зачем он, если человек и так пишет в WhatsApp: чат может не открыться
 *  (WhatsApp не установлен, компьютер без WhatsApp Web), человек может
 *  передумать на полпути или закрыть чат, не нажав «Отправить». Тогда в
 *  панели остаётся черновик со сметой и номером — и офис пишет или звонит
 *  сам, а не теряет заявку.
 *
 *  Номер один на всю страницу: введённый в герое, он уже стоит в попапе
 *  и в калькуляторе. На устройстве запоминается только после отправки
 *  (а не на каждый символ — полуномер хранить незачем). */

const KEY = 'hawkfix.client'

/** «600 123 456» → «+48600123456», «0048…» и «+380…» → международный.
 *  Пустая строка — номер не разобрать. */
export function normPhone(raw: string): string {
  const s = raw.trim().replace(/[\s().-]/g, '')
  const d = s.replace(/\D/g, '')
  if (!d) return ''
  if (s.startsWith('+')) return `+${d}`
  if (s.startsWith('00')) return `+${d.slice(2)}`
  if (d.length === 11 && d.startsWith('48')) return `+${d}` // «48 600…» без плюса
  // Без «+» и «00» номер считаем польским: «600 123 45» — это недобранный
  // польский, а не малайзийский +60…, и должен получить «9 cyfr»
  return `+48${d}`
}

/** Польский — ровно 9 цифр после +48; чужие — 8…15 цифр (E.164). */
export function phoneOk(raw: string): boolean {
  const n = normPhone(raw)
  if (n.startsWith('+48')) return /^\+48\d{9}$/.test(n)
  return /^\+\d{8,15}$/.test(n)
}

/** Почему номер не подходит — для подсказки под полем. */
export function phoneProblem(raw: string): 'empty' | 'short' | 'long' | null {
  if (!raw.trim()) return 'empty'
  if (phoneOk(raw)) return null
  const n = normPhone(raw)
  const digits = n.startsWith('+48') ? n.length - 3 : n.length - 1
  return digits > (n.startsWith('+48') ? 9 : 15) ? 'long' : 'short'
}

/** «+48600123456» → «+48 600 123 456»; чужие номера оставляем как есть. */
export function prettyPhone(raw: string): string {
  const n = normPhone(raw)
  const m = /^\+48(\d{3})(\d{3})(\d{3})$/.exec(n)
  return m ? `+48 ${m[1]} ${m[2]} ${m[3]}` : raw.trim()
}

// ── Один номер на страницу ────────────────────────────────────────────────

let value = ''
let loaded = false
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

function load() {
  if (loaded || typeof localStorage === 'undefined') return
  loaded = true
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { phone?: string } | null
    if (p?.phone && !value) value = prettyPhone(p.phone)
  } catch { /* приватный режим — не помним */ }
}

export function setPhone(v: string) {
  value = v
  emit()
}

/** Запомнить проверенный номер на устройстве (рядом с именем из профиля). */
export function rememberPhone(raw: string) {
  if (!phoneOk(raw) || typeof localStorage === 'undefined') return
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}
    localStorage.setItem(KEY, JSON.stringify({ ...p, phone: normPhone(raw) }))
  } catch { /* не помним — не беда */ }
}

/** Номер, общий для героя, попапа и калькулятора. На сервере — пустой:
 *  страницы статические, localStorage читается только в браузере. */
export function usePhone(): [string, (v: string) => void] {
  const v = useSyncExternalStore(
    (f) => { subs.add(f); load(); if (value) queueMicrotask(f); return () => subs.delete(f) },
    () => value,
    () => '',
  )
  return [v, setPhone]
}
