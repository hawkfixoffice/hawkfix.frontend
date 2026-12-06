import { forwardRef, useState } from 'react'
import { KEY_PAGES, pathOf } from '../../data/content'
import { phoneProblem, prettyPhone, usePhone } from '../../lib/phone'
import { usePage } from '../PageContext'

/** Поле «Twój numer» для отправки в WhatsApp.
 *
 *  Обязательное: если WhatsApp не откроется или человек передумает писать,
 *  офис увидит черновик с номером и свяжется сам. Поэтому под полем прямо
 *  сказано, зачем номер и что мы с ним сделаем (и ссылка на политику) —
 *  без объяснения просьба «дай телефон» отпугивает.
 *
 *  Ошибку показываем не на каждый символ, а после ухода из поля или после
 *  попытки отправить (`showErr`): «za krótki» на третьей цифре только злит. */
const PhoneField = forwardRef<HTMLInputElement, { id: string; showErr?: boolean; compact?: boolean }>(
  function PhoneField({ id, showErr = false, compact = false }, ref) {
    const { locale } = usePage()
    const T = TEXT[locale] ?? TEXT.pl
    const [phone, setPhone] = usePhone()
    const [blurred, setBlurred] = useState(false)
    const problem = phoneProblem(phone)
    const err = problem && (showErr || (blurred && problem !== 'empty')) ? T[problem] : ''

    return (
      <div className="wphone" data-compact={compact || undefined}>
        <label className="wphone__label" htmlFor={id}>{T.label}</label>
        <input
          ref={ref} id={id} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="send"
          value={phone} maxLength={24} placeholder={T.ph}
          onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s().-]/g, ''))}
          onBlur={() => { setBlurred(true); if (!phoneProblem(phone)) setPhone(prettyPhone(phone)) }}
          aria-invalid={err ? true : undefined} aria-describedby={`${id}-why`}
          aria-required="true"
        />
        <p className="wphone__why" id={`${id}-why`} data-err={err ? true : undefined} aria-live="polite">
          {err || <>
            {T.why}{' '}
            <a href={pathOf(KEY_PAGES.privacy, locale)} target="_blank" rel="noopener">{T.privacy}</a>
          </>}
        </p>
      </div>
    )
  },
)
export default PhoneField

const TEXT: Record<string, Record<string, string>> = {
  pl: {
    label: 'Twój numer telefonu', ph: 'np. 600 123 456',
    why: 'Gdyby WhatsApp się nie otworzył albo rozmowa się urwała — odezwiemy się sami. Tylko w sprawie tego zgłoszenia.',
    privacy: 'Prywatność',
    empty: 'Podaj numer — bez niego nie oddzwonimy, jeśli czat się nie otworzy.',
    short: 'Wpisz cały numer — 9 cyfr (z zagranicy zacznij od +).',
    long: 'Za dużo cyfr — sprawdź numer.',
  },
  uk: {
    label: 'Ваш номер телефону', ph: 'напр. 600 123 456',
    why: 'Якщо WhatsApp не відкриється або розмова обірветься — ми зв’яжемося самі. Лише щодо цієї заявки.',
    privacy: 'Приватність',
    empty: 'Вкажіть номер — без нього не зможемо передзвонити, якщо чат не відкриється.',
    short: 'Введіть номер повністю — 9 цифр (іноземний починайте з +).',
    long: 'Забагато цифр — перевірте номер.',
  },
  ru: {
    label: 'Ваш номер телефона', ph: 'напр. 600 123 456',
    why: 'Если WhatsApp не откроется или разговор прервётся — мы свяжемся сами. Только по этой заявке.',
    privacy: 'Конфиденциальность',
    empty: 'Укажите номер — без него не сможем перезвонить, если чат не откроется.',
    short: 'Введите номер целиком — 9 цифр (иностранный начинайте с +).',
    long: 'Слишком много цифр — проверьте номер.',
  },
  en: {
    label: 'Your phone number', ph: 'e.g. 600 123 456',
    why: 'If WhatsApp does not open or the chat breaks off, we will get in touch ourselves. Only about this request.',
    privacy: 'Privacy',
    empty: 'Add your number — without it we cannot call back if the chat does not open.',
    short: 'Enter the full number — 9 digits (start foreign numbers with +).',
    long: 'Too many digits — check the number.',
  },
}
