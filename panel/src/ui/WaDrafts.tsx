import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sb } from '../lib/supabase'
import { useT } from '../lib/i18n'
import { money, fromNow } from '../lib/fmt'
import Modal from './Modal'

interface Draft {
  id: string
  wa_code: string | null
  created_at: string
  locale: string
  items: { name?: string; qty?: number }[]
  totals: { total?: number; approx?: boolean }
  comment: string | null
  urgent: boolean
  phone: string | null
  callback: boolean
  wa_alerted_at: string | null
}

/** Первое сообщение клиенту — на языке, на котором он смотрел сайт
 *  (тот же текст, что в письме офису из функции `lead`). */
const HELLO: Record<string, string> = {
  pl: 'Dzień dobry! Tu HAWK.FIX. Otrzymaliśmy zgłoszenie {code} ze strony hawkfix.pl. Kiedy fachowiec może przyjechać i pod jaki adres?',
  uk: 'Добрий день! Це HAWK.FIX. Ми отримали вашу заявку {code} з сайту hawkfix.pl. Коли й за якою адресою майстру приїхати?',
  ru: 'Здравствуйте! Это HAWK.FIX. Мы получили вашу заявку {code} с сайта hawkfix.pl. Когда и по какому адресу мастеру приехать?',
  en: 'Hello! This is HAWK.FIX. We received your request {code} from hawkfix.pl. When and where can our specialist come?',
}
const waTo = (r: Draft) =>
  `https://wa.me/${(r.phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent((HELLO[r.locale] ?? HELLO.pl).replace('{code}', r.wa_code ?? ''))}`
const pretty = (p: string) => {
  const m = /^\+48(\d{3})(\d{3})(\d{3})$/.exec(p)
  return m ? `+48 ${m[1]} ${m[2]} ${m[3]}` : p
}

/** Черновики «Wyślij na WhatsApp» с сайта.
 *
 *  Клиент собрал смету и нажал WhatsApp: в чат пришло «Zamówienie HF-7K3F9»
 *  со сметой, а здесь лежит тот же черновик — с номером, который клиент
 *  оставил на сайте (с 2026-12-06). Написал в чат — офис принимает по коду.
 *  Не написал — у строки «Zadzwoń» и «Napisz» (WhatsApp с приветствием и
 *  кодом), так что заявка не теряется. «Oddzwoń» — клиент без WhatsApp
 *  просил звонок; такие стоят первыми. Черновики старше 7 дней скрыты. */
export default function WaDrafts() {
  const { t, lang } = useT()
  const nav = useNavigate()
  const [rows, setRows] = useState<Draft[]>([])
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<Draft | null>(null)

  const load = () => { sb.rpc('wa_drafts').then(({ data }) => setRows((data ?? []) as Draft[])) }
  useEffect(load, [])
  useEffect(() => {
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [])

  if (rows.length === 0) return null

  // Ищем и по коду, и по последним цифрам номера (клиент пишет с того же)
  const needle = q.trim().toUpperCase().replace(/^HF-?/, '')
  const digits = q.replace(/\D/g, '')
  const shown = needle
    ? rows.filter((r) => (r.wa_code ?? '').toUpperCase().includes(needle)
        || (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits)))
    : rows

  async function drop(r: Draft) {
    if (!window.confirm(t('wa.dropAsk', { code: r.wa_code ?? '' }))) return
    await sb.rpc('wa_draft_drop', { l_id: r.id })
    load()
  }

  return (
    <div className="card card--flush">
      <div className="card__head" style={{ padding: '20px 22px 0', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="h2">{t('wa.title')}</h2>
          <p className="card__note">{t('wa.note')}</p>
        </div>
        <div className="field" style={{ minWidth: 160 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="HF-7K3F9 · 600…"
                 aria-label={t('wa.find')} autoCapitalize="characters" />
        </div>
      </div>

      <div className="tablewrap">
        <table className="tbl">
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="num">
                  <b>{r.wa_code ?? '—'}</b>
                  {r.urgent && <span className="badge badge--warn" style={{ marginInlineStart: 6 }}>!</span>}
                  {r.callback && (
                    <span className="badge badge--warn" style={{ marginInlineStart: 6 }} title={t('wa.callbackHint')}>{t('wa.callback')}</span>
                  )}
                  <small className="muted" style={{ display: 'block' }}>{fromNow(r.created_at, lang)} · {r.locale.toUpperCase()}</small>
                </td>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>
                  {r.phone ? (
                    <>
                      <b>{pretty(r.phone)}</b>
                      <span style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <a className="btn btn--ghost btn--sm" href={`tel:${r.phone}`}>{t('wa.call')}</a>
                        <a className="btn btn--ghost btn--sm" href={waTo(r)} target="_blank" rel="noopener">{t('wa.write')}</a>
                      </span>
                      {r.wa_alerted_at && <small className="muted" style={{ display: 'block', marginTop: 4 }}>{t('wa.alerted')}</small>}
                    </>
                  ) : <span className="muted">{t('wa.noPhone')}</span>}
                </td>
                <td>
                  {r.items.length
                    ? r.items.map((i) => `${i.name} ×${i.qty}`).join(', ')
                    : <span className="muted">{t('wa.noItems')}</span>}
                  {r.comment && <small className="muted" style={{ display: 'block' }}>{r.comment.slice(0, 140)}</small>}
                </td>
                <td className="right num">{r.totals?.total ? `${r.totals.approx ? '≥ ' : ''}${money(r.totals.total, lang)}` : '—'}</td>
                <td className="right" style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn btn--dark btn--sm" onClick={() => setPick(r)}>{t('wa.accept')}</button>{' '}
                  <button className="btn btn--ghost btn--sm" onClick={() => drop(r)} aria-label={t('wa.drop')}>✕</button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td className="muted" colSpan={5}>{t('wa.notFound')}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pick && (
        <Accept draft={pick} onClose={() => setPick(null)}
                onDone={(orderId) => { setPick(null); load(); nav(`/orders/${orderId}`) }} />
      )}
    </div>
  )
}

function Accept({ draft, onClose, onDone }: { draft: Draft; onClose: () => void; onDone: (id: string) => void }) {
  const { t } = useT()
  const [phone, setPhone] = useState(draft.phone ? pretty(draft.phone) : '')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (phone.replace(/\D/g, '').length < 9) { setErr(t('wa.phoneBad')); return }
    setBusy(true); setErr('')
    const { data, error } = await sb.rpc('wa_draft_accept', {
      l_id: draft.id, p_name: name, p_phone: phone, p_address: address || null,
    })
    setBusy(false)
    if (error) { setErr(error.message.includes('draft_not_found') ? t('wa.gone') : error.message); return }
    onDone(String(data))
  }

  return (
    <Modal title={`${t('wa.accept')} · ${draft.wa_code ?? ''}`} onClose={onClose}>
      <form onSubmit={save} style={{ display: 'grid', gap: 14 }}>
        <p className="card__note" style={{ margin: 0 }}>{t('wa.acceptNote')}</p>
        <div className="field">
          <label htmlFor="wa-phone">{t('wa.phone')} *</label>
          <input id="wa-phone" type="tel" inputMode="tel" autoComplete="off" value={phone}
                 onChange={(e) => setPhone(e.target.value)} placeholder="+48 …" autoFocus={!draft.phone} />
        </div>
        <div className="field">
          <label htmlFor="wa-name">{t('wa.name')}</label>
          <input id="wa-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
                 autoFocus={Boolean(draft.phone)} />
        </div>
        <div className="field">
          <label htmlFor="wa-addr">{t('wa.address')}</label>
          <input id="wa-addr" autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        {err && <p role="alert" style={{ color: 'var(--bad)', margin: 0 }}>{err}</p>}
        <div className="split" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{t('wa.toOrder')}</button>
        </div>
      </form>
    </Modal>
  )
}
