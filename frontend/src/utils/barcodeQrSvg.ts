import QRCode from 'qrcode'

const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

export interface BarcodeSvgModel {
  totalWidth: number
  pathData: string
}

export interface QrSvgModel {
  size: number
  pathData: string
}

/**
 * Bangkitkan jalur SVG Barcode Code 128B murni di client-side (offline-ready, 0 network).
 */
export function buildCode128SvgModel(rawValue: string): BarcodeSvgModel {
  const safeText = (rawValue || 'NIATRA')
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 32 && code <= 126 ? ch : '-'
    })
    .join('')

  const startB = 104
  const codes: number[] = [startB]
  let checksum = startB

  for (let i = 0; i < safeText.length; i += 1) {
    const val = safeText.charCodeAt(i) - 32
    codes.push(val)
    checksum += val * (i + 1)
  }
  codes.push(checksum % 103)
  codes.push(106) // Stop pattern

  const quietZone = 8
  let cursorX = quietZone
  const segments: string[] = []

  for (const symbolCode of codes) {
    const pattern = CODE128_PATTERNS[symbolCode]
    if (!pattern) continue
    for (let idx = 0; idx < pattern.length; idx += 1) {
      const width = Number(pattern[idx])
      const isBar = idx % 2 === 0
      if (isBar && width > 0) {
        segments.push(`M${cursorX} 0h${width}v40h-${width}z`)
      }
      cursorX += width
    }
  }

  return {
    totalWidth: cursorX + quietZone,
    pathData: segments.join(''),
  }
}

/**
 * Bangkitkan jalur SVG QR Code murni client-side (tanpa fetch API eksternal).
 */
export function buildQrSvgModel(rawValue: string): QrSvgModel {
  const text = (rawValue || 'NIATRA').trim() || 'NIATRA'
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const count = qr.modules.size
  const margin = 1
  const segments: string[] = []

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.modules.get(r, c)) {
        segments.push(`M${c + margin} ${r + margin}h1v1h-1z`)
      }
    }
  }

  return {
    size: count + margin * 2,
    pathData: segments.join(''),
  }
}
