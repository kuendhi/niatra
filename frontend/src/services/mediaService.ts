import { apiRequest } from './api'

export interface TransactionImageUploadDto {
  attachment_url: string
  size_bytes: number
}

export async function uploadTransactionImage(
  file: File,
): Promise<TransactionImageUploadDto> {
  const formData = new FormData()
  formData.append('file', file)
  return apiRequest<TransactionImageUploadDto>('/v1/media/transaction-image', {
    method: 'POST',
    body: formData,
  })
}
