# ─── Schedulers Table ─────────────────────────────────────────────────────────

resource "aws_dynamodb_table" "schedulers" {
  name         = "schedulers-${local.env}"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }

  tags = local.tags
}

# ─── Scheduler History Table ──────────────────────────────────────────────────

resource "aws_dynamodb_table" "scheduler_history" {
  name         = "scheduler-history-${local.env}"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }

  attribute {
    name = "schedulerId"
    type = "S"
  }

  attribute {
    name = "triggeredAt"
    type = "S"
  }

  global_secondary_index {
    name            = "schedulerId-index"
    hash_key        = "schedulerId"
    range_key       = "triggeredAt"
    projection_type = "ALL"
  }

  tags = local.tags
}

# ─── Audit Log Table ──────────────────────────────────────────────────────────

resource "aws_dynamodb_table" "scheduler_audit_log" {
  name         = "scheduler-audit-log-${local.env}"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }

  attribute {
    name = "schedulerId"
    type = "S"
  }

  attribute {
    name = "timestamp"
    type = "S"
  }

  global_secondary_index {
    name            = "schedulerId-index"
    hash_key        = "schedulerId"
    range_key       = "timestamp"
    projection_type = "ALL"
  }

  # Items auto-expire after 30 days (ttl field set by the app)
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  tags = local.tags
}
