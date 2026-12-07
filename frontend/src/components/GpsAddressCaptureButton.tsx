import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ensureDevicePermissionBeforeFeature,
  hasAndroidNativeGpsBridge,
  isDeviceOffline,
  isRunningInsideNiatraApp,
  openAndroidAppPermissionSettings,
  requestAndroidGpsAddress,
} from '../utils/androidBridge'

interface GpsAddressCaptureButtonProps {
  value: string
  onChange: (nextAddress: string, coords?: { latitude: number; longitude: number }) => void
  disabled?: boolean
  label?: string
  compact?: boolean
  className?: string
}

interface NominatimAddress {
  road?: string
  neighbourhood?: string
  suburb?: string
  village?: string
  hamlet?: string
  town?: string
  city?: string
  municipality?: string
  county?: string
  state?: string
  postcode?: string
}

interface NominatimResponse {
  display_name?: string
  address?: NominatimAddress
}

const GEO_TIMEOUT_MS = 10000
const REVERSE_GEOCODE_TIMEOUT_MS = 4500

function stripExistingGpsSuffix(text: string): string {
  return text
    .replace(/\s*\(GPS:\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildGpsUpdatedAddress(
  currentValue: string,
  resolvedAddress: string | undefined,
  latitude: number,
  longitude: number,
): string {
  const latStr = latitude.toFixed(5)
  const lngStr = longitude.toFixed(5)
  const gpsTag = `(GPS: ${latStr}, ${lngStr})`
  const cleanedExisting = stripExistingGpsSuffix(currentValue)

  if (cleanedExisting && !cleanedExisting.startsWith('Koordinat GPS:')) {
    return `${cleanedExisting} ${gpsTag}`
  }

  const cleanResolved = resolvedAddress?.replace(/\s+/g, ' ').trim()
  if (cleanResolved) {
    return `${cleanResolved} ${gpsTag}`
  }

  return `Koordinat GPS: ${latStr}, ${lngStr}`
}

function formatReadableNominatim(data: NominatimResponse | null): string | undefined {
  if (!data) return undefined
  const addr = data.address
  if (addr) {
    const parts = [
      addr.road,
      addr.hamlet || addr.neighbourhood || addr.village || addr.suburb,
      addr.town || addr.city || addr.municipality || addr.county,
      addr.state,
      addr.postcode,
    ].filter((part): part is string => Boolean(part && part.trim()))
    if (parts.length > 0) {
      return parts.join(', ')
    }
  }
  if (data.display_name?.trim()) {
    return data.display_name.trim()
  }
  return undefined
}

async function tryReverseGeocodeOnline(
  latitude: number,
  longitude: number,
): Promise<string | undefined> {
  if (isDeviceOffline()) return undefined
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), REVERSE_GEOCODE_TIMEOUT_MS)
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude,
    )}&lon=${encodeURIComponent(longitude)}&accept-language=id`
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    })
    if (!response.ok) return undefined
    const json = (await response.json()) as NominatimResponse
    return formatReadableNominatim(json)
  } catch {
    return undefined
  } finally {
    window.clearTimeout(timer)
  }
}

function getBrowserCoordinates(highAccuracy: boolean): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS tidak didukung di browser ini.'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: highAccuracy,
      timeout: GEO_TIMEOUT_MS,
      maximumAge: highAccuracy ? 15000 : 60000,
    })
  })
}

function mapGeolocationError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = Number((err as { code?: unknown }).code)
    if (code === 1) {
      return 'Izin lokasi GPS ditolak. Buka izin lokasi HP/browser untuk mengambil alamat.'
    }
    if (code === 2) {
      return 'Sinyal GPS sedang lemah. Pastikan GPS/Lokasi HP sudah menyala.'
    }
    if (code === 3) {
      return 'Waktu mengambil lokasi habis. Coba tekan lagi di area terbuka.'
    }
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return 'Gagal mengambil titik lokasi GPS.'
}

export function GpsAddressCaptureButton({
  value,
  onChange,
  disabled = false,
  label = 'Ambil Alamat GPS',
  compact = false,
  className = '',
}: GpsAddressCaptureButtonProps) {
  const [isCapturing, setIsCapturing] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const latestValueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const mountedRef = useRef(true)

  useEffect(() => {
    latestValueRef.current = value
  }, [value])

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const handleCapture = useCallback(async () => {
    if (disabled || isCapturing) return
    setIsCapturing(true)
    setErrorMessage(null)
    setStatusMessage(null)

    try {
      const permCheck = await ensureDevicePermissionBeforeFeature('gps')
      if (!permCheck.ok) {
        setErrorMessage(
          permCheck.message ||
            'Izin lokasi (GPS) belum aktif. Izinkan Lokasi HP saat diminta lalu coba lagi.',
        )
        return
      }

      let latitude: number | undefined
      let longitude: number | undefined
      let resolvedAddress: string | undefined
      let accuracyMeters: number | undefined

      if (hasAndroidNativeGpsBridge()) {
        const nativeRes = await requestAndroidGpsAddress(15000)
        if (!nativeRes.success) {
          if (mountedRef.current) {
            setErrorMessage(nativeRes.message || 'Gagal mengambil lokasi dari aplikasi Android.')
          }
          return
        }
        latitude = nativeRes.latitude
        longitude = nativeRes.longitude
        resolvedAddress = nativeRes.address || nativeRes.formattedAddress
        accuracyMeters = nativeRes.accuracyMeters
      } else {
        let position: GeolocationPosition
        try {
          position = await getBrowserCoordinates(true)
        } catch (firstErr) {
          const code =
            firstErr && typeof firstErr === 'object' && 'code' in firstErr
              ? Number((firstErr as { code?: unknown }).code)
              : 0
          if (code === 1) throw firstErr
          position = await getBrowserCoordinates(false)
        }
        latitude = position.coords.latitude
        longitude = position.coords.longitude
        accuracyMeters = position.coords.accuracy
      }

      if (latitude === undefined || longitude === undefined) {
        if (mountedRef.current) {
          setErrorMessage('Koordinat GPS tidak ditemukan. Pastikan GPS HP aktif.')
        }
        return
      }

      if (!resolvedAddress) {
        resolvedAddress = await tryReverseGeocodeOnline(latitude, longitude)
      }

      const nextAddress = buildGpsUpdatedAddress(
        latestValueRef.current,
        resolvedAddress,
        latitude,
        longitude,
      )
      latestValueRef.current = nextAddress
      onChangeRef.current(nextAddress, { latitude, longitude })

      if (mountedRef.current) {
        const accPart =
          typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
            ? ` (akurasi ±${Math.round(accuracyMeters)} m)`
            : ''
        setStatusMessage(
          `Lokasi terpasang: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}${accPart}`,
        )
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(mapGeolocationError(err))
      }
    } finally {
      if (mountedRef.current) {
        setIsCapturing(false)
      }
    }
  }, [disabled, isCapturing])

  return (
    <div className={`inline-flex flex-col gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={() => void handleCapture()}
        disabled={disabled || isCapturing}
        title="Ambil titik koordinat & alamat otomatis dari GPS HP"
        className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 py-2 text-sm font-semibold text-[#063A5E] hover:bg-[#D5ECFA] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 shrink-0 ${isCapturing ? 'animate-spin' : ''}`}
          aria-hidden="true"
        >
          <path d="M12 22s-7-5.5-7-12a7 7 0 1 1 14 0c0 6.5-7 12-7 12Z" />
          <circle cx="12" cy="10" r="2.5" />
        </svg>
        <span>{isCapturing ? 'Mencari Lokasi...' : compact ? 'GPS' : label}</span>
      </button>

      {statusMessage ? (
        <p className="text-xs font-medium text-[#0A6EBD]">{statusMessage}</p>
      ) : null}
      {errorMessage ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#B91C1C]">{errorMessage}</p>
          {isRunningInsideNiatraApp() ? (
            <button
              type="button"
              onClick={() => openAndroidAppPermissionSettings()}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
            >
              Buka Pengaturan Izin HP
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export default GpsAddressCaptureButton
