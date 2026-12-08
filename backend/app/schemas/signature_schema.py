from typing import List, Literal, Optional
from pydantic import BaseModel, Field

from app.schemas.auth_schema import SignerInfoResponse

SignatureStatusLiteral = Literal["ready", "fallback_owner", "missing_signature"]
SignatureSourceLiteral = Literal["staff", "fallback_owner", "missing_signature"]
PublicVerifyStatusLiteral = Literal["valid", "invalid", "missing_signature"]


class SignatureStaffStatusItem(BaseModel):
    user_public_id: str
    full_name: str
    role: str
    role_label: str
    branch_id: Optional[str] = None
    branch_name: Optional[str] = None
    has_own_signature: bool
    signature_url: Optional[str] = None
    effective_source: SignatureSourceLiteral
    signature_status: SignatureStatusLiteral
    missing_signature: bool
    signer_name: str
    signer_role_label: str
    is_fallback_owner: bool


class SignatureOverviewResponse(BaseModel):
    tenant_name: str
    branch_public_id: Optional[str] = None
    branch_name: Optional[str] = None
    owner_configured: bool
    owner_signer_name: str
    owner_signature_url: Optional[str] = None
    missing_signature: bool
    setup_notice: str
    effective_current_user: SignerInfoResponse
    staff_signatures: List[SignatureStaffStatusItem] = Field(default_factory=list)


class SignatureQrTokenRequest(BaseModel):
    doc_type: str = Field(default="customer_invoice", min_length=2, max_length=40)
    doc_number: str = Field(..., min_length=1, max_length=80)
    doc_public_id: Optional[str] = Field(default=None, max_length=64)
    doc_date: Optional[str] = Field(default=None, max_length=32)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    staff_user_public_id: Optional[str] = Field(default=None, max_length=36)


class SignatureQrTokenResponse(BaseModel):
    qr_token: str
    qr_verify_url: str
    signature_status: SignatureStatusLiteral
    missing_signature: bool
    signer_info: SignerInfoResponse


class PublicSignatureVerifyResponse(BaseModel):
    valid: bool
    status: PublicVerifyStatusLiteral
    is_official: bool
    is_legal: bool
    is_encrypted: bool
    verification_badge: str
    message: str
    signer_name: Optional[str] = None
    signer_role_label: Optional[str] = None
    is_fallback_owner: bool = False
    business_name: Optional[str] = None
    outlet_name: Optional[str] = None
    document_type: Optional[str] = None
    document_type_label: Optional[str] = None
    document_number: Optional[str] = None
    document_date: Optional[str] = None
    signed_at_wib: Optional[str] = None
