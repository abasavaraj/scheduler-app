# ─── Shared Lambda Assume-Role Policy ────────────────────────────────────────

data "aws_iam_policy_document" "lambda_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# ─── Scheduler API Lambda Role ────────────────────────────────────────────────

resource "aws_iam_role" "scheduler_api" {
  name               = "${local.prefix}-api-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
  tags               = local.tags
}

resource "aws_iam_role_policy_attachment" "scheduler_api_basic_execution" {
  role       = aws_iam_role.scheduler_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "scheduler_api" {
  name = "${local.prefix}-api-policy"
  role = aws_iam_role.scheduler_api.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      # DynamoDB — full CRUD on all three tables
      {
        Sid    = "DynamoDBAccess"
        Effect = "Allow"
        Action = [
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:DeleteItem",
          "dynamodb:Scan",
          "dynamodb:Query",
        ]
        Resource = [
          aws_dynamodb_table.schedulers.arn,
          aws_dynamodb_table.scheduler_history.arn,
          "${aws_dynamodb_table.scheduler_history.arn}/index/*",
          aws_dynamodb_table.scheduler_audit_log.arn,
          "${aws_dynamodb_table.scheduler_audit_log.arn}/index/*",
        ]
      },
      # Cognito — read users and their groups (for /users endpoint)
      {
        Sid    = "CognitoReadUsers"
        Effect = "Allow"
        Action = [
          "cognito-idp:ListUsers",
          "cognito-idp:AdminListGroupsForUser",
        ]
        Resource = aws_cognito_user_pool.scheduler.arn
      },
      # EventBridge — manage scheduler-* rules
      {
        Sid    = "EventBridgeManageRules"
        Effect = "Allow"
        Action = [
          "events:PutRule",
          "events:PutTargets",
          "events:DeleteRule",
          "events:RemoveTargets",
          "events:EnableRule",
          "events:DisableRule",
        ]
        Resource = "arn:aws:events:${local.region}:${local.account_id}:rule/scheduler-*"
      },
      # Lambda — invoke executor (manual trigger) + grant EventBridge permission
      {
        Sid    = "LambdaInvokeExecutor"
        Effect = "Allow"
        Action = [
          "lambda:InvokeFunction",
          "lambda:AddPermission",
        ]
        Resource = aws_lambda_function.scheduler_executor.arn
      },
    ]
  })
}

# ─── Scheduler Executor Lambda Role ──────────────────────────────────────────

resource "aws_iam_role" "scheduler_executor" {
  name               = "${local.prefix}-executor-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
  tags               = local.tags
}

resource "aws_iam_role_policy_attachment" "scheduler_executor_basic_execution" {
  role       = aws_iam_role.scheduler_executor.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "scheduler_executor" {
  name = "${local.prefix}-executor-policy"
  role = aws_iam_role.scheduler_executor.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      # DynamoDB — read-only on schedulers table
      {
        Sid      = "SchedulersReadOnly"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem"]
        Resource = aws_dynamodb_table.schedulers.arn
      },
      # DynamoDB — full write on history table (record run results)
      {
        Sid    = "HistoryWrite"
        Effect = "Allow"
        Action = [
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:Query",
        ]
        Resource = [
          aws_dynamodb_table.scheduler_history.arn,
          "${aws_dynamodb_table.scheduler_history.arn}/index/*",
        ]
      },
    ]
  })
}
