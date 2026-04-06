# ─── Cognito User Pool ────────────────────────────────────────────────────────

resource "aws_cognito_user_pool" "scheduler" {
  name = "${local.prefix}-user-pool"

  auto_verified_attributes = ["email"]

  password_policy {
    minimum_length    = 8
    require_uppercase = true
    require_lowercase = true
    require_numbers   = true
    require_symbols   = false
  }

  tags = local.tags
}

# ─── User Pool Client ─────────────────────────────────────────────────────────

resource "aws_cognito_user_pool_client" "scheduler" {
  name         = "${local.prefix}-client"
  user_pool_id = aws_cognito_user_pool.scheduler.id

  generate_secret = false

  explicit_auth_flows = [
    "ALLOW_USER_SRP_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
    "ALLOW_USER_PASSWORD_AUTH",
  ]
}

# ─── User Pool Groups (RBAC) ──────────────────────────────────────────────────

resource "aws_cognito_user_pool_group" "admin" {
  name         = "admin"
  description  = "Full access — create, edit, delete, toggle schedulers"
  user_pool_id = aws_cognito_user_pool.scheduler.id
  precedence   = 1
}

resource "aws_cognito_user_pool_group" "developer" {
  name         = "developer"
  description  = "Can create, edit and toggle schedulers but cannot delete"
  user_pool_id = aws_cognito_user_pool.scheduler.id
  precedence   = 2
}

resource "aws_cognito_user_pool_group" "viewer" {
  name         = "viewer"
  description  = "Read-only access — view schedulers and history only"
  user_pool_id = aws_cognito_user_pool.scheduler.id
  precedence   = 3
}
