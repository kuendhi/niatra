from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


AiProviderCode = Literal["gemini", "openai", "anthropic", "groq", "deepseek", "openrouter"]
SmtpEncryption = Literal["tls", "ssl", "none"]
PaymentGatewayCode = Literal["midtrans", "xendit", "duitku", "tripay"]
GatewayEnvironment = Literal["sandbox", "production"]
WhatsappGatewayCode = Literal["fonnte", "wablas", "starsender"]


class AiProviderResponse(BaseModel):
    public_id: Optional[str] = None
    provider_code: str
    display_name: str
    model_name: str
    api_key_masked: str = ""
    has_api_key: bool = False
    base_url: Optional[str] = None
    is_active: bool = False
    is_primary: bool = False
    priority_order: int = 1
    last_test_status: Optional[str] = None
    last_test_message: Optional[str] = None
    last_tested_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class AiProviderUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    model_name: str = Field(..., min_length=2, max_length=120)
    api_key: Optional[str] = Field(default=None, max_length=500)
    base_url: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = False
    is_primary: bool = False
    priority_order: int = Field(default=1, ge=1, le=99)


class EmailSettingResponse(BaseModel):
    smtp_host: str = ""
    smtp_port: int = 587
    encryption: SmtpEncryption = "tls"
    smtp_username: str = ""
    smtp_password_masked: str = ""
    has_password: bool = False
    from_name: str = ""
    from_email: str = ""
    is_active: bool = False
    last_test_status: Optional[str] = None
    last_test_message: Optional[str] = None
    last_tested_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class EmailSettingUpdateRequest(BaseModel):
    smtp_host: str = Field(default="", max_length=150)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    encryption: SmtpEncryption = "tls"
    smtp_username: str = Field(default="", max_length=150)
    smtp_password: Optional[str] = Field(default=None, max_length=300)
    from_name: str = Field(default="", max_length=120)
    from_email: Optional[str] = Field(default="", max_length=150)
    is_active: bool = False


class EmailTestRequest(BaseModel):
    test_recipient_email: str = Field(
        ...,
        min_length=5,
        max_length=150,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
    )


class PaymentGatewayResponse(BaseModel):
    public_id: Optional[str] = None
    provider_code: str
    display_name: str
    environment: GatewayEnvironment = "sandbox"
    merchant_code: Optional[str] = None
    api_key_masked: str = ""
    has_api_key: bool = False
    client_key_masked: str = ""
    has_client_key: bool = False
    webhook_secret_masked: str = ""
    has_webhook_secret: bool = False
    callback_url: str
    is_active: bool = False
    is_primary: bool = False
    last_test_status: Optional[str] = None
    last_test_message: Optional[str] = None
    last_tested_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class PaymentGatewayUpdateRequest(BaseModel):
    environment: GatewayEnvironment = "sandbox"
    merchant_code: Optional[str] = Field(default=None, max_length=120)
    api_key: Optional[str] = Field(default=None, max_length=500)
    client_key: Optional[str] = Field(default=None, max_length=500)
    webhook_secret: Optional[str] = Field(default=None, max_length=500)
    is_active: bool = False
    is_primary: bool = False


class WhatsappGatewayResponse(BaseModel):
    public_id: Optional[str] = None
    provider_code: str
    display_name: str
    api_token_masked: str = ""
    has_api_token: bool = False
    secret_key_masked: str = ""
    has_secret_key: bool = False
    sender_number: Optional[str] = None
    base_url: Optional[str] = None
    is_active: bool = False
    is_primary: bool = False
    last_test_status: Optional[str] = None
    last_test_message: Optional[str] = None
    last_tested_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class WhatsappGatewayUpdateRequest(BaseModel):
    api_token: Optional[str] = Field(default=None, max_length=500)
    secret_key: Optional[str] = Field(default=None, max_length=500)
    sender_number: Optional[str] = Field(default=None, max_length=30)
    base_url: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = False
    is_primary: bool = False


class WhatsappTestRequest(BaseModel):
    test_phone: str = Field(..., min_length=8, max_length=30)


class IntegrationTestResponse(BaseModel):
    provider_code: str
    status: Literal["success", "failed"]
    message: str
    latency_ms: int
    tested_at: datetime
