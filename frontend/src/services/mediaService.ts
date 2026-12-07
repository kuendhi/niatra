import { ApiError, apiRequest } from './api'

export interface TransactionImageUploadDto {
  attachment_url: string
  size_bytes: number
}

const MAX_FALLBACK_DATA_URL_CHARS = 1_900_000

export async function uploadTransactionImage(
  file: Blob,
  filename = 'bukti-pembayaran.webp',
): Promise<TransactionImageUploadDto> {
  const formData = new FormData()
  formData.append('file', file, filename)
  return apiRequest<TransactionImageUploadDto>('/v1/media/transaction-image', {
    method: 'POST',
    body: formData,
  })
}

export async function uploadTransactionImageWithMitigation(
  fileToSend: Blob,
  filename: string,
  fallbackDataUrl?: string,
): Promise<TransactionImageUploadDto> {
  try {
    return await uploadTransactionImage(fileToSend, filename)
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.status === 401 || err.status === 403 || err.status === 413)
    ) {
      throw err
    }

    if (
      fallbackDataUrl &&
      /^data:(?:image\/|application\/octet-stream;base64,)/i.test(fallbackDataUrl) &&
      fallbackDataUrl.length <= MAX_FALLBACK_DATA_URL_CHARS
    ) {
      try {
        return await apiRequest<TransactionImageUploadDto>('/v1/media/transaction-image/fallback', {
          method: 'POST',
          body: JSON.stringify({ image_data_url: fallbackDataUrl }),
        })
      } catch (fallbackErr) {
        if (fallbackErr instanceof ApiError) {
          throw fallbackErr
        }
      }
    }

    throw err
  }
}
