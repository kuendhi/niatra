import { useRef, type ChangeEvent, type Ref } from 'react'

interface RupiahInputProps {
  id?: string
  name?: string
  value: string
  onChange: (rawNumericString: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  autoFocus?: boolean
  testId?: string
  ariaLabel?: string
  inputRef?: Ref<HTMLInputElement>
  className?: string
  inputClassName?: string
}

export function cleanRupiahDigits(raw: string): string {
  const str = String(raw || '').trim()
  if (!str) return ''
  // Jika nilai bawaan backend datang sebagai "250000.00", ambil bagian bulatnya saja
  const withoutTrailingZeroFraction = /^\d+\.0{1,2}$/.test(str) ? str.split('.')[0] : str
  const digits = withoutTrailingZeroFraction.replace(/\D/g, '')
  if (!digits) return ''
  const strippedLeading = digits.replace(/^0+/, '')
  return strippedLeading === '' ? '0' : strippedLeading
}

export function formatIndonesianThousands(raw: string): string {
  const clean = cleanRupiahDigits(raw)
  if (!clean) return ''
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function RupiahInput({
  id,
  name,
  value,
  onChange,
  placeholder = '0',
  required = false,
  disabled = false,
  autoFocus = false,
  testId,
  ariaLabel,
  inputRef: externalInputRef,
  className = '',
  inputClassName = '',
}: RupiahInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const displayValue = formatIndonesianThousands(value)

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const rawText = event.target.value
    const selEnd = event.target.selectionStart ?? rawText.length
    const digitsBeforeCaret = rawText.slice(0, selEnd).replace(/\D/g, '').length

    const clean = cleanRupiahDigits(rawText)
    onChange(clean)

    const formatted = formatIndonesianThousands(clean)
    window.requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el || document.activeElement !== el) return
      if (digitsBeforeCaret === 0) {
        el.setSelectionRange(0, 0)
        return
      }
      let seenDigits = 0
      let targetPos = formatted.length
      for (let i = 0; i < formatted.length; i += 1) {
        if (/\d/.test(formatted[i])) {
          seenDigits += 1
          if (seenDigits === digitsBeforeCaret) {
            targetPos = i + 1
            break
          }
        }
      }
      el.setSelectionRange(targetPos, targetPos)
    })
  }

  return (
    <div
      className={`flex items-center overflow-hidden rounded-[12px] border border-[var(--border)] bg-white transition focus-within:border-[#0A6EBD] focus-within:ring-2 focus-within:ring-[#2EC5E6]/35 ${
        disabled ? 'opacity-65' : ''
      } ${className}`}
    >
      <span className="flex h-full shrink-0 select-none items-center border-r border-[var(--border-soft)] bg-[#EFF8FD] px-2.5 text-[12.5px] font-extrabold text-[#063A5E]">
        Rp
      </span>
      <input
        ref={(el) => {
          inputRef.current = el
          if (typeof externalInputRef === 'function') {
            externalInputRef(el)
          } else if (externalInputRef && typeof externalInputRef === 'object') {
            ;(externalInputRef as { current: HTMLInputElement | null }).current = el
          }
        }}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        data-testid={testId}
        aria-label={ariaLabel}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        value={displayValue}
        onChange={handleChange}
        placeholder={placeholder}
        className={`w-full min-w-0 bg-transparent px-2.5 py-2 font-bold tabular-nums text-[var(--blue-navy-text)] outline-none placeholder:font-medium placeholder:text-[var(--text-muted)]/60 ${inputClassName}`}
      />
    </div>
  )
}
