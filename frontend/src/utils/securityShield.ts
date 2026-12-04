/**
 * Frontend Shield (Anti-Intip)
 * Aktif hanya pada mode produksi agar debugging lokal tetap nyaman.
 */
export function activateSecurityShield(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined') {
    return
  }

  document.addEventListener('contextmenu', (event) => {
    event.preventDefault()
  })

  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase()
    const isCtrlOrMeta = event.ctrlKey || event.metaKey

    if (event.key === 'F12') {
      event.preventDefault()
      return
    }

    if (isCtrlOrMeta && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
      event.preventDefault()
      return
    }

    if (isCtrlOrMeta && key === 'u') {
      event.preventDefault()
    }
  })
}
