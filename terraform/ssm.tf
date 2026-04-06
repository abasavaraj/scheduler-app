# ─── Callback Secret ─────────────────────────────────────────────────────────
# HMAC-SHA256 secret used to sign and verify async callback tokens.
# The Lambda reads this at runtime via {{resolve:ssm:...}} in env vars.

resource "random_password" "callback_secret" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "callback_secret" {
  name        = "/scheduler/${local.env}/callback-secret"
  description = "HMAC secret for scheduler async callback token verification"
  type        = "SecureString"
  value       = random_password.callback_secret.result

  tags = local.tags

  # Prevent Terraform from rotating the secret on every apply once set.
  lifecycle {
    ignore_changes = [value]
  }
}
