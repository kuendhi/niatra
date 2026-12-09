function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-allow-paste="true"]',
    ),
  )
}

/**
 * Frontend Shield (Anti-Intip)
 * Aktif hanya pada mode produksi agar debugging lokal tetap nyaman.
 */
export function activateSecurityShield(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined') {
    return
  }

  document.addEventListener('contextmenu', (event) => {
    if (isEditableEventTarget(event.target)) {
      return
    }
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
