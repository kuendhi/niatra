import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAccess } from '../utils/access'
import {
  hasAndroidNativeSpeechBridge,
  requestDevicePermission,
  startAndroidSpeechRecognition,
  stopAndroidSpeechRecognition,
} from '../utils/androidBridge'

interface BrowserSpeechRecognitionAlternative {
  transcript?: string
  confidence?: number
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean
  length: number
  [index: number]: BrowserSpeechRecognitionAlternative
}

interface BrowserSpeechRecognitionResultList {
  length: number
  [index: number]: BrowserSpeechRecognitionResult
}

interface BrowserSpeechRecognitionEvent {
  resultIndex?: number
  results: BrowserSpeechRecognitionResultList
}

interface BrowserSpeechRecognitionErrorEvent {
  error?: string
  message?: string
}

interface BrowserSpeechRecognitionInstance {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance

interface VoiceMicButtonProps {
  value: string
  onChange: (nextValue: string) => void
  lang?: string
  disabled?: boolean
  label?: string
  activeLabel?: string
  compact?: boolean
  hero?: boolean
  className?: string
  dataTestId?: string
  onListeningChange?: (listening: boolean) => void
  autoStartSignal?: number
  stopSignal?: number
  restartSignal?: number
}

const MAX_SILENT_RESTARTS = 20
const RESTART_DELAY_MS = 140
const ECHO_WINDOW_MS = 2500
const MIC_DENIED_SHORT_MESSAGE =
  'Izin mikrofon belum diizinkan. Izinkan akses mikrofon agar bisa merekam suara.'

function normalizeSentence(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function normalizeToken(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

/**
 * Menggabungkan potongan suara baru ke teks existing sambil menyaring gema / duplikasi
 * kata yang sering muncul di akhir kalimat Android IME & Web Speech API.
 */
export function mergeSpokenChunk(baseText: string, nextChunk: string): string {
  const cleanChunk = normalizeSentence(nextChunk)
  if (!cleanChunk) return baseText

  const cleanBase = normalizeSentence(baseText)
  if (!cleanBase) return cleanChunk

  const lowerBase = cleanBase.toLowerCase()
  const lowerChunk = cleanChunk.toLowerCase()
  if (lowerBase === lowerChunk || lowerBase.endsWith(lowerChunk)) {
    return baseText
  }

  const baseWords = cleanBase.split(' ')
  const chunkWords = cleanChunk.split(' ')
  const maxOverlap = Math.min(baseWords.length, chunkWords.length, 12)

  let overlapCount = 0
  for (let size = maxOverlap; size >= 1; size -= 1) {
    let allMatch = true
    for (let idx = 0; idx < size; idx += 1) {
      const bWord = normalizeToken(baseWords[baseWords.length - size + idx] || '')
      const cWord = normalizeToken(chunkWords[idx] || '')
      if (!bWord || !cWord || bWord !== cWord) {
        allMatch = false
        break
      }
    }
    if (allMatch) {
      overlapCount = size
      break
    }
  }

  const remainingWords = overlapCount > 0 ? chunkWords.slice(overlapCount) : chunkWords
  const addition = remainingWords.join(' ').trim()
  if (!addition) return baseText

  const separator =
    baseText.length === 0 || /[\s\n]$/.test(baseText) ? '' : ' '
  return `${baseText}${separator}${addition}`
}

function getWebSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor
  }
  return win.SpeechRecognition || win.webkitSpeechRecognition || null
}

function mapSpeechErrorToIndonesian(rawCode: string, fallback?: string): {
  message: string
  fatal: boolean
} {
  const code = rawCode.toLowerCase()
  if (code === 'not-allowed' || code === 'service-not-allowed' || code.includes('permission')) {
    return {
      message: MIC_DENIED_SHORT_MESSAGE,
      fatal: true,
    }
  }
  if (code === 'audio-capture') {
    return {
      message: 'Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.',
      fatal: true,
    }
  }
  if (code === 'network') {
    return {
      message: 'Suara gagal diproses karena koneksi internet terganggu.',
      fatal: false,
    }
  }
  if (code === 'no-speech' || code === 'aborted') {
    return { message: '', fatal: false }
  }
  return {
    message: fallback || 'Dikte suara terhenti sementara. Silakan ulangi bila perlu.',
    fatal: false,
  }
}

export function VoiceMicButton({
  value,
  onChange,
  lang = 'id-ID',
  disabled = false,
  label = 'Dikte Suara',
  activeLabel = 'Stop Mic',
  compact = false,
  hero = false,
  className = '',
  dataTestId,
  onListeningChange,
  autoStartSignal = 0,
  stopSignal = 0,
  restartSignal = 0,
}: VoiceMicButtonProps) {
  const { hasAddon } = useAccess()
  const aiAddonActive = hasAddon('ai_assistant')
  const isAddonLocked = !aiAddonActive
  const effectiveDisabled = disabled || isAddonLocked
  const [isListening, setIsListening] = useState(false)
  const [interimText, setInterimText] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const latestValueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onListeningChangeRef = useRef(onListeningChange)
  const isListeningRef = useRef(isListening)
  const lastAutoStartSignalRef = useRef(0)
  const lastStopSignalRef = useRef(0)
  const lastRestartSignalRef = useRef(0)
  isListeningRef.current = isListening
  const userStoppedRef = useRef(true)
  const pendingInterimRef = useRef('')
  const silentRestartsRef = useRef(0)
  const receivedSpeechInCycleRef = useRef(false)
  const lastCommittedRef = useRef<{ norm: string; atMs: number }>({ norm: '', atMs: 0 })
  const lastAndroidSeqRef = useRef<number>(-1)
  const restartTimerRef = useRef<number | null>(null)
  const cleanupAndroidRef = useRef<(() => void) | null>(null)
  const webRecognitionRef = useRef<BrowserSpeechRecognitionInstance | null>(null)
  const startSessionRef = useRef<() => void>(() => undefined)
  const mountedRef = useRef(true)
  const stopEpochRef = useRef(0)

  useEffect(() => {
    latestValueRef.current = value
  }, [value])

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    onListeningChangeRef.current = onListeningChange
  }, [onListeningChange])

  useEffect(() => {
    onListeningChangeRef.current?.(isListening)
  }, [isListening])

  const useAndroidNative = useMemo(() => hasAndroidNativeSpeechBridge(), [])
  const webSpeechCtor = useMemo(() => getWebSpeechRecognitionCtor(), [])
  const isSupported = useAndroidNative || Boolean(webSpeechCtor)

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }, [])

  const teardownActiveEngines = useCallback(() => {
    clearRestartTimer()
    if (cleanupAndroidRef.current) {
      cleanupAndroidRef.current()
      cleanupAndroidRef.current = null
    } else if (useAndroidNative) {
      stopAndroidSpeechRecognition()
    }
    if (webRecognitionRef.current) {
      const rec = webRecognitionRef.current
      webRecognitionRef.current = null
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try {
        rec.stop()
      } catch {
        try {
          rec.abort()
        } catch {
          // Abaikan error abort saat komponen ditutup
        }
      }
    }
  }, [clearRestartTimer, useAndroidNative])

  const commitFinalText = useCallback((spoken: string) => {
    const clean = normalizeSentence(spoken)
    if (!clean) return

    const norm = clean.toLowerCase()
    const now = Date.now()
    if (
      lastCommittedRef.current.norm === norm &&
      now - lastCommittedRef.current.atMs < ECHO_WINDOW_MS
    ) {
      return
    }

    const merged = mergeSpokenChunk(latestValueRef.current, clean)
    if (merged !== latestValueRef.current) {
      latestValueRef.current = merged
      onChangeRef.current(merged)
    }
    lastCommittedRef.current = { norm, atMs: now }
  }, [])

  const stopListening = useCallback(
    (flushInterim = true) => {
      userStoppedRef.current = true
      if (flushInterim && pendingInterimRef.current) {
        commitFinalText(pendingInterimRef.current)
      }
      pendingInterimRef.current = ''
      setInterimText('')
      teardownActiveEngines()
      setIsListening(false)
    },
    [commitFinalText, teardownActiveEngines],
  )

  const scheduleAutoRestart = useCallback(() => {
    if (userStoppedRef.current) {
      setIsListening(false)
      return
    }

    if (pendingInterimRef.current) {
      commitFinalText(pendingInterimRef.current)
      pendingInterimRef.current = ''
      setInterimText('')
    }

    if (!receivedSpeechInCycleRef.current) {
      silentRestartsRef.current += 1
      if (silentRestartsRef.current >= MAX_SILENT_RESTARTS) {
        userStoppedRef.current = true
        setIsListening(false)
        setErrorMessage('Mikrofon berhenti otomatis karena hening cukup lama. Tekan lagi untuk melanjutkan.')
        return
      }
    } else {
      silentRestartsRef.current = 0
    }

    receivedSpeechInCycleRef.current = false
    clearRestartTimer()
    restartTimerRef.current = window.setTimeout(() => {
      if (!userStoppedRef.current) {
        startSessionRef.current()
      }
    }, RESTART_DELAY_MS)
  }, [clearRestartTimer, commitFinalText])

  const startEngineSession = useCallback(() => {
    if (userStoppedRef.current) return
    teardownActiveEngines()
    receivedSpeechInCycleRef.current = false

    if (hasAndroidNativeSpeechBridge()) {
      cleanupAndroidRef.current = startAndroidSpeechRecognition(lang, {
        onResult: (text, isFinal, seq) => {
          if (userStoppedRef.current) return
          if (typeof seq === 'number') {
            if (seq <= lastAndroidSeqRef.current) return
            lastAndroidSeqRef.current = seq
          }
          receivedSpeechInCycleRef.current = true
          silentRestartsRef.current = 0
          if (isFinal) {
            pendingInterimRef.current = ''
            setInterimText('')
            commitFinalText(text)
          } else {
            pendingInterimRef.current = text
            setInterimText(text)
          }
        },
        onError: (message, fatal) => {
          const isPermissionMsg = /izin|permission|setelan|pengaturan/i.test(message || '')
          if (fatal) {
            setErrorMessage(isPermissionMsg ? MIC_DENIED_SHORT_MESSAGE : message)
            stopListening(false)
          } else if (message) {
            setErrorMessage(isPermissionMsg ? MIC_DENIED_SHORT_MESSAGE : message)
          }
        },
        onEnd: () => {
          cleanupAndroidRef.current = null
          scheduleAutoRestart()
        },
      })
      return
    }

    const Ctor = getWebSpeechRecognitionCtor()
    if (!Ctor) {
      userStoppedRef.current = true
      setIsListening(false)
      setErrorMessage('Dikte suara belum didukung di browser ini. Gunakan Chrome atau aplikasi Android.')
      return
    }

    const recognition = new Ctor()
    recognition.lang = lang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    const consumedFinalIndex = { maxIndex: -1 }

    recognition.onresult = (event: BrowserSpeechRecognitionEvent) => {
      if (userStoppedRef.current) return
      const startIndex = Math.max(0, event.resultIndex ?? 0)
      const finalPieces: string[] = []
      const interimPieces: string[] = []

      for (let i = startIndex; i < event.results.length; i += 1) {
        const res = event.results[i]
        const transcript = normalizeSentence(res?.[0]?.transcript || '')
        if (!transcript) continue
        if (res.isFinal) {
          if (i > consumedFinalIndex.maxIndex) {
            consumedFinalIndex.maxIndex = i
            finalPieces.push(transcript)
          }
        } else {
          interimPieces.push(transcript)
        }
      }

      if (finalPieces.length > 0 || interimPieces.length > 0) {
        receivedSpeechInCycleRef.current = true
        silentRestartsRef.current = 0
      }

      if (finalPieces.length > 0) {
        pendingInterimRef.current = ''
        setInterimText('')
        commitFinalText(finalPieces.join(' '))
      }

      if (interimPieces.length > 0) {
        const interim = interimPieces.join(' ')
        pendingInterimRef.current = interim
        setInterimText(interim)
      }
    }

    recognition.onerror = (event: BrowserSpeechRecognitionErrorEvent) => {
      const mapped = mapSpeechErrorToIndonesian(event.error || '', event.message)
      if (mapped.fatal) {
        setErrorMessage(mapped.message)
        stopListening(false)
      } else if (mapped.message) {
        setErrorMessage(mapped.message)
      }
    }

    recognition.onend = () => {
      if (webRecognitionRef.current === recognition) {
        webRecognitionRef.current = null
      }
      scheduleAutoRestart()
    }

    webRecognitionRef.current = recognition
    try {
      recognition.start()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyalakan mikrofon.'
      setErrorMessage(msg)
      userStoppedRef.current = true
      setIsListening(false)
    }
  }, [commitFinalText, lang, scheduleAutoRestart, stopListening, teardownActiveEngines])

  useEffect(() => {
    startSessionRef.current = startEngineSession
  }, [startEngineSession])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopEpochRef.current += 1
      userStoppedRef.current = true
      isListeningRef.current = false
      teardownActiveEngines()
    }
  }, [teardownActiveEngines])

  const startListening = useCallback(async () => {
    if (effectiveDisabled || isListeningRef.current) return
    if (!isSupported) {
      setErrorMessage('Dikte suara belum didukung di browser ini. Gunakan Chrome atau aplikasi Android.')
      return
    }
    const startEpoch = stopEpochRef.current
    setErrorMessage(null)
    const micState = await requestDevicePermission('microphone')
    if (!mountedRef.current || stopEpochRef.current !== startEpoch) {
      return
    }
    if (micState === 'denied') {
      setErrorMessage(MIC_DENIED_SHORT_MESSAGE)
      return
    }
    silentRestartsRef.current = 0
    lastAndroidSeqRef.current = -1
    pendingInterimRef.current = ''
    setInterimText('')
    userStoppedRef.current = false
    setIsListening(true)
    startSessionRef.current()
  }, [effectiveDisabled, isSupported])

  const handleToggle = async () => {
    if (effectiveDisabled) return
    if (isListening) {
      stopListening(true)
      return
    }
    await startListening()
  }

  const discardAndStopListening = useCallback(() => {
    stopEpochRef.current += 1
    userStoppedRef.current = true
    pendingInterimRef.current = ''
    lastCommittedRef.current = { norm: '', atMs: 0 }
    setInterimText('')
    setErrorMessage(null)
    teardownActiveEngines()
    isListeningRef.current = false
    setIsListening(false)
  }, [teardownActiveEngines])

  useEffect(() => {
    if (effectiveDisabled) return
    if (autoStartSignal > 0 && autoStartSignal !== lastAutoStartSignalRef.current) {
      lastAutoStartSignalRef.current = autoStartSignal
      if (!isListeningRef.current) {
        void startListening()
      }
    }
  }, [autoStartSignal, effectiveDisabled, startListening])

  useEffect(() => {
    if (stopSignal > 0 && stopSignal !== lastStopSignalRef.current) {
      lastStopSignalRef.current = stopSignal
      discardAndStopListening()
    }
  }, [discardAndStopListening, stopSignal])

  useEffect(() => {
    if (effectiveDisabled) return
    if (restartSignal > 0 && restartSignal !== lastRestartSignalRef.current) {
      lastRestartSignalRef.current = restartSignal
      discardAndStopListening()
      void startListening()
    }
  }, [discardAndStopListening, effectiveDisabled, restartSignal, startListening])

  return (
    <div className={`inline-flex flex-col gap-1.5 ${className}`}>
      <button
        type="button"
        data-testid={dataTestId}
        onClick={() => void handleToggle()}
        disabled={effectiveDisabled}
        aria-pressed={isListening}
        title={
          isAddonLocked
            ? 'Catat Suara membutuhkan Add-On Asisten AI Petani & Catat Suara (tidak termasuk Paket Basic).'
            : !isSupported
              ? 'Dikte suara butuh Chrome atau Aplikasi Android Niatra'
              : isListening
                ? 'Tekan untuk menghentikan mikrofon'
                : 'Bicara untuk mengisi catatan otomatis'
        }
        className={`anim-bounce-btn inline-flex items-center justify-center gap-2 rounded-xl border font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
          hero
            ? 'min-h-[52px] w-full px-4 py-3 text-[15px] font-extrabold shadow-sm'
            : 'min-h-[44px] px-3.5 py-2 text-sm'
        } ${
          isListening
            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
            : hero
              ? 'border-[#063A5E] bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] text-white hover:opacity-95'
              : 'border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#063A5E] hover:bg-[#D5ECFA]'
        }`}
      >
        {isListening ? (
          <span className="relative flex h-3 w-3 shrink-0 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#DC2626] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
          </span>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
          </svg>
        )}
        <span>
          {isListening
            ? activeLabel
            : isAddonLocked
              ? compact
                ? 'Suara (Add-On)'
                : `${label} (Add-On)`
              : compact
                ? 'Suara'
                : label}
        </span>
      </button>

      {isListening ? (
        <div className="rounded-lg border border-[#0A6EBD]/25 bg-[#E6F4FB]/80 px-2.5 py-1.5 text-xs text-[#063A5E]">
          <span className="font-semibold">Sedang mendengarkan: </span>
          <span>{interimText || 'Silakan bicara pelan & jelas... (tekan Stop Mic saat selesai)'}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <p className="text-xs font-medium text-[#B91C1C]" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  )
}

export default VoiceMicButton
