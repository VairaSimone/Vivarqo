ALTER TABLE "email_delivery_attempts"
  ADD COLUMN "auth_token_id" UUID REFERENCES "auth_tokens"("id") ON DELETE SET NULL;
