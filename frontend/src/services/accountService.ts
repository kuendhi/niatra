import { apiRequest } from './api'
import type { UserProfile } from '../types/niatra'

export interface UpdateAccountProfilePayload {
  full_name: string
  email: string
  phone?: string | null
  current_password?: string
}

export interface UpdateAccountPinPayload {
  current_pin?: string
  new_pin: string
  confirm_pin: string
}

export interface UpdateAccountPasswordPayload {
  current_password?: string
  new_password: string
  confirm_password: string
}

export async function updateAccountProfile(
  payload: UpdateAccountProfilePayload,
): Promise<UserProfile> {
  return apiRequest<UserProfile>('/v1/account/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function uploadAccountAvatar(
  file: File,
): Promise<{ avatar_url: string | null }> {
  const formData = new FormData()
  formData.append('file', file)
  return apiRequest<{ avatar_url: string | null }>('/v1/account/avatar', {
    method: 'POST',
    body: formData,
  })
}

export async function deleteAccountAvatar(): Promise<{ avatar_url: string | null }> {
  return apiRequest<{ avatar_url: string | null }>('/v1/account/avatar', {
    method: 'DELETE',
  })
}

export async function drawAccountSignature(imageDataUrl: string): Promise<UserProfile> {
  return apiRequest<UserProfile>('/v1/account/signature/draw', {
    method: 'POST',
    body: JSON.stringify({ image_data_url: imageDataUrl }),
  })
}

export async function deleteAccountSignature(): Promise<UserProfile> {
  return apiRequest<UserProfile>('/v1/account/signature', {
    method: 'DELETE',
  })
}

export async function updateAccountPin(
  payload: UpdateAccountPinPayload,
): Promise<{ status: string; message: string }> {
  return apiRequest<{ status: string; message: string }>('/v1/account/pin', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function updateAccountPassword(
  payload: UpdateAccountPasswordPayload,
): Promise<{ status: string; message: string }> {
  return updateAccountPin({
    current_pin: payload.current_password,
    new_pin: payload.new_password,
    confirm_pin: payload.confirm_password,
  })
}
