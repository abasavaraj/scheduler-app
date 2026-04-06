# ─── CloudWatch Log Groups ────────────────────────────────────────────────────

resource "aws_cloudwatch_log_group" "scheduler_api" {
  name              = "/aws/lambda/${local.prefix}-api"
  retention_in_days = 30
  tags              = local.tags
}

resource "aws_cloudwatch_log_group" "scheduler_executor" {
  name              = "/aws/lambda/${local.prefix}-executor"
  retention_in_days = 30
  tags              = local.tags
}

# ─── Scheduler API Lambda ─────────────────────────────────────────────────────
# Lambda code is deployed by Buildkite (see .buildkite/pipeline.yml).
# Terraform manages configuration only; code changes are ignored here.

resource "aws_lambda_function" "scheduler_api" {
  function_name = "${local.prefix}-api"
  role          = aws_iam_role.scheduler_api.arn
  runtime       = "nodejs20.x"
  handler       = "schedulers.handler"
  timeout       = 29 # API GW max integration timeout is 29s
  memory_size   = 256

  # Code is uploaded to S3 by Buildkite; placeholder is set on first apply.
  s3_bucket = aws_s3_bucket.lambda_artifacts.bucket
  s3_key    = aws_s3_object.lambda_api_placeholder.key

  environment {
    variables = {
      SCHEDULERS_TABLE      = aws_dynamodb_table.schedulers.name
      HISTORY_TABLE         = aws_dynamodb_table.scheduler_history.name
      AUDIT_LOG_TABLE       = aws_dynamodb_table.scheduler_audit_log.name
      EXECUTOR_FUNCTION_ARN = aws_lambda_function.scheduler_executor.arn
      CALLBACK_BASE_URL     = "https://${aws_api_gateway_rest_api.scheduler.id}.execute-api.${local.region}.amazonaws.com/${local.env}"
      CALLBACK_SECRET       = "{{resolve:ssm:${aws_ssm_parameter.callback_secret.name}}}"
      USER_POOL_ID          = aws_cognito_user_pool.scheduler.id
      AUTH_PROVIDER         = "cognito"
      AWS_ACCOUNT_ID        = local.account_id
      AWS_REGION_NAME       = local.region
      MAX_ASYNC_DURATION_MS = "3600000"
    }
  }

  # Buildkite owns the code — Terraform must not overwrite it on apply.
  lifecycle {
    ignore_changes = [s3_key, source_code_hash]
  }

  depends_on = [
    aws_cloudwatch_log_group.scheduler_api,
    aws_iam_role_policy_attachment.scheduler_api_basic_execution,
    aws_s3_object.lambda_api_placeholder,
  ]

  tags = local.tags
}

# ─── Scheduler Executor Lambda ────────────────────────────────────────────────

resource "aws_lambda_function" "scheduler_executor" {
  function_name = "${local.prefix}-executor"
  role          = aws_iam_role.scheduler_executor.arn
  runtime       = "nodejs20.x"
  handler       = "executor.handler"
  timeout       = 300 # Up to 5 min for long-running sync jobs
  memory_size   = 256

  s3_bucket = aws_s3_bucket.lambda_artifacts.bucket
  s3_key    = aws_s3_object.lambda_executor_placeholder.key

  environment {
    variables = {
      SCHEDULERS_TABLE      = aws_dynamodb_table.schedulers.name
      HISTORY_TABLE         = aws_dynamodb_table.scheduler_history.name
      AUDIT_LOG_TABLE       = aws_dynamodb_table.scheduler_audit_log.name
      CALLBACK_SECRET       = "{{resolve:ssm:${aws_ssm_parameter.callback_secret.name}}}"
      AWS_ACCOUNT_ID        = local.account_id
      AWS_REGION_NAME       = local.region
      MAX_ASYNC_DURATION_MS = "3600000"
    }
  }

  lifecycle {
    ignore_changes = [s3_key, source_code_hash]
  }

  depends_on = [
    aws_cloudwatch_log_group.scheduler_executor,
    aws_iam_role_policy_attachment.scheduler_executor_basic_execution,
    aws_s3_object.lambda_executor_placeholder,
  ]

  tags = local.tags
}

# ─── EventBridge → Executor Permission ───────────────────────────────────────

resource "aws_lambda_permission" "eventbridge_invoke_executor" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.scheduler_executor.function_name
  principal     = "events.amazonaws.com"
  source_arn    = "arn:aws:events:${local.region}:${local.account_id}:rule/scheduler-*"
}
