import { useMemo, useState } from 'react'
import type { Quote } from '../../lib/quote'
import { formatMoney } from '../../lib/quote'
import { settings } from '../../data/content'
import { fromWord, nameOf } from '../../lib/price'
import { CONTACT } from '../../lib/ui'
import { draftCode, draftText, postDraft, waHref, type DraftBody } from '../../lib/wa'
import { normPhone, phoneOk, rememberPhone, usePhone } from '../../lib/phone'
import { track } from '../../lib/track'
import { usePage } from '../PageContext'

/** Смета, описание и код — общие для кнопки WhatsApp и «Oddzwońcie». */
function useDraft(quote: Quote, urgent: boolean, comment: string) {
  const { locale } = usePage()
  const [phone] = usePhone()
  const lines = quote.lines.map((l) => `• ${nameOf(l.item, locale)} ×${l.qty}`)
  const total = quote.lines.length
    ? `${quote.hasScope ? `${fromWord(locale)} ` : ''}${formatMoney(quote.total, settings, locale)}`
    : ''
  const text = comment.trim()
  const empty = !lines.length && !text
  // Та же смета с тем же описанием — тот же код: повторное нажатие не плодит
  // черновики. Описание в подписи обязательно: иначе две разные проблемы без
  // работ из прайса получали один код, и вторая терялась как «повтор».
  // Номера в подписи нет: исправленный номер — та же заявка, сервер его обновит
  const sig = JSON.stringify([quote.lines.map((l) => [l.item.key, l.qty]).sort(), urgent, text])
  // Код считается при рендере, а не в эффекте: иначе сразу после правки
  // ссылка ещё несла прежний код, а черновик в базу уходил с новым.
  // На сервере смета всегда пуста, так что sessionStorage здесь не трогается.
  const code = useMemo(() => (empty || typeof window === 'undefined' ? '' : draftCode(sig)), [sig, empty])

  const body = (extra: Partial<DraftBody> = {}): DraftBody => ({
    code, locale, urgent, comment: text, phone: normPhone(phone),
    items: quote.lines.map((l) => ({
      key: l.item.key, name: nameOf(l.item, locale), qty: l.qty, sum: l.sum,
      ...(l.item.ptype && l.item.ptype !== 'fixed' ? { ptype: l.item.ptype } : {}),
    })),
    totals: {
      labour: quote.labour, minimum: quote.minimum, urgentFee: quote.urgentFee, total: quote.total, hours: quote.hours,
      ...(quote.hasScope ? { approx: true } : {}),
    },
    ...extra,
  })
  return { locale, phone, lines, total, text, empty, code, body, phoneValid: phoneOk(phone) }
}

/** «Napisz na WhatsApp» со сметой и кодом заявки.
 *
 *  Это настоящая ссылка, готовая до нажатия: на iPhone WhatsApp открывается
 *  только по прямому касанию ссылки, а не после ответа сервера. Черновик
 *  уходит в базу фоном в момент нажатия — вместе с номером телефона, чтобы
 *  офис мог написать или позвонить сам, если человек так и не отправил
 *  сообщение в чате.
 *
 *  Пока ссылку открывать рано, вместо неё кнопка:
 *  - пустая смета и пустое описание → `onEmpty` (просим написать, что
 *    случилось; без `onEmpty` — обычная ссылка, её перехватит общий
 *    обработчик и откроет попап с формой);
 *  - нет номера или он неполный → `onBadPhone` (подсветить поле). Без
 *    `onBadPhone` номер не проверяется — так ведут себя места, где поля
 *    номера нет и не будет. */
export default function WaDraft({ quote, urgent, comment = '', className, label, children, onEmpty, onBadPhone, onSent }: {
  quote: Quote; urgent: boolean; comment?: string; className?: string
  /** Подпись для скринридера, если внутри только иконка */
  label?: string
  children: React.ReactNode
  onEmpty?: () => void
  onBadPhone?: () => void
  onSent?: (code: string) => void
}) {
  const d = useDraft(quote, urgent, comment)

  if (d.empty && onEmpty) {
    return <button type="button" className={className} aria-label={label} onClick={onEmpty}>{children}</button>
  }
  if (!d.empty && onBadPhone && !d.phoneValid) {
    return (
      <button type="button" className={className} aria-label={label}
              onClick={() => { track('wa_phone_miss', d.locale); onBadPhone() }}>
        {children}
      </button>
    )
  }

  const ready = !d.empty && d.code
  const href = ready ? waHref(draftText(d.locale, d.code, d.lines, d.total, d.text, quote.hasScope)) : CONTACT.whatsappHref

  return (
    <a
      className={className} href={href} target="_blank" rel="noopener"
      aria-label={label} data-wa={ready ? 'draft' : undefined}
      onClick={() => {
        if (!ready) return
        postDraft(d.body())
        rememberPhone(d.phone)
        onSent?.(d.code)
      }}
    >
      {children}
    </a>
  )
}

/** «Nie masz WhatsAppa? Zadzwonimy» — тот же черновик с пометкой «перезвонить».
 *
 *  Для тех, у кого нет WhatsApp (или он на другом телефоне): ничего не
 *  открываем, офис получает письмо «oddzwoń» сразу. Код тот же, что у кнопки
 *  WhatsApp, поэтому если человек сначала пробовал чат, а потом попросил
 *  звонок, заявка остаётся одна. */
export function CallBack({ quote, comment = '', onEmpty, onBadPhone }: {
  quote: Quote; comment?: string; onEmpty: () => void; onBadPhone: () => void
}) {
  const d = useDraft(quote, false, comment)
  const T = CB_TEXT[d.locale] ?? CB_TEXT.pl
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle')
  const [doneFor, setDoneFor] = useState('')

  async function go() {
    if (d.empty) { onEmpty(); return }
    if (!d.phoneValid) { onBadPhone(); return }
    setState('busy')
    track('wa_callback', d.locale)
    const ok = await postDraft(d.body({ callback: true }), true)
    if (ok) { rememberPhone(d.phone); setDoneFor(`${d.code}|${normPhone(d.phone)}`) }
    setState(ok ? 'ok' : 'fail')
  }

  // Поменяли смету или номер после «Zadzwońcie» — можно попросить снова
  const done = state === 'ok' && doneFor === `${d.code}|${normPhone(d.phone)}`

  if (done) {
    return (
      <p className="wcb wcb--ok" role="status">
        {T.ok.replace('{code}', d.code).replace('{phone}', d.phone)}
      </p>
    )
  }
  return (
    <p className="wcb">
      <span>{T.ask}</span>{' '}
      <button type="button" className="wcb__btn" onClick={go} disabled={state === 'busy'}>
        {state === 'busy' ? T.busy : T.btn}
      </button>
      {state === 'fail' && <span className="wcb__err" role="alert">{T.fail}</span>}
    </p>
  )
}

const CB_TEXT: Record<string, Record<string, string>> = {
  pl: {
    ask: 'Nie masz WhatsAppa?', btn: 'Zadzwońcie do mnie', busy: 'Wysyłam…',
    ok: 'Mamy zgłoszenie {code}. Zadzwonimy na {phone} w godzinach pracy: pn–pt 9:00–17:00.',
    fail: 'Nie udało się wysłać. Sprawdź internet i spróbuj jeszcze raz.',
  },
  uk: {
    ask: 'Немає WhatsApp?', btn: 'Зателефонуйте мені', busy: 'Надсилаю…',
    ok: 'Заявку {code} отримано. Зателефонуємо на {phone} у робочий час: пн–пт 9:00–17:00.',
    fail: 'Не вдалося надіслати. Перевірте інтернет і спробуйте ще раз.',
  },
  ru: {
    ask: 'Нет WhatsApp?', btn: 'Позвоните мне', busy: 'Отправляю…',
    ok: 'Заявка {code} получена. Позвоним на {phone} в рабочее время: пн–пт 9:00–17:00.',
    fail: 'Не удалось отправить. Проверьте интернет и попробуйте ещё раз.',
  },
  en: {
    ask: 'No WhatsApp?', btn: 'Call me instead', busy: 'Sending…',
    ok: 'Request {code} received. We will call {phone} during working hours: Mon–Fri 9:00–17:00.',
    fail: 'Could not send. Check your connection and try again.',
  },
}
