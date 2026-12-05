const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
]

function convertUnderThousand(num: number): string {
  const n = Math.floor(num)
  if (n <= 0) return ''
  if (n < 12) return SATUAN[n]
  if (n < 20) return `${SATUAN[n - 10]} Belas`
  if (n < 100) {
    const tens = Math.floor(n / 10)
    const rest = n % 10
    return `${SATUAN[tens]} Puluh${rest > 0 ? ` ${SATUAN[rest]}` : ''}`
  }
  const hundreds = Math.floor(n / 100)
  const rest = n % 100
  const prefix = hundreds === 1 ? 'Seratus' : `${SATUAN[hundreds]} Ratus`
  return `${prefix}${rest > 0 ? ` ${convertUnderThousand(rest)}` : ''}`
}

function convertIntegerWords(n: number): string {
  if (n === 0) return 'Nol'

  const scales: Array<{ value: number; label: string }> = [
    { value: 1_000_000_000_000, label: 'Triliun' },
    { value: 1_000_000_000, label: 'Miliar' },
    { value: 1_000_000, label: 'Juta' },
    { value: 1_000, label: 'Ribu' },
    { value: 1, label: '' },
  ]

  let remaining = Math.floor(n)
  const parts: string[] = []

  for (const scale of scales) {
    if (remaining >= scale.value) {
      const chunk = Math.floor(remaining / scale.value)
      remaining = remaining % scale.value
      if (scale.value === 1_000 && chunk === 1) {
        parts.push('Seribu')
      } else if (scale.label) {
        parts.push(`${convertUnderThousand(chunk)} ${scale.label}`)
      } else {
        parts.push(convertUnderThousand(chunk))
      }
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

export function terbilangRupiah(nominal: number | string): string {
  let numVal: number
  if (typeof nominal === 'string') {
    const clean = nominal.trim().replace(/,/g, '')
    numVal = Number(clean)
  } else {
    numVal = nominal
  }

  if (!Number.isFinite(numVal)) {
    return 'Nol Rupiah'
  }

  const isNegative = numVal < 0
  const rounded = Math.round(Math.abs(numVal))
  const words = convertIntegerWords(rounded)
  return `${isNegative ? 'Minus ' : ''}${words} Rupiah`
}
