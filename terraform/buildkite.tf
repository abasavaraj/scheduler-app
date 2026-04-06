# ─── S3 Bucket for Lambda Artifacts ──────────────────────────────────────────
# CI/CD uploads Lambda zips here; Lambda functions reference this bucket.

resource "aws_s3_bucket" "lambda_artifacts" {
  bucket = "scheduler-app-lambda-${local.account_id}"
  tags   = local.tags
}

resource "aws_s3_bucket_versioning" "lambda_artifacts" {
  bucket = aws_s3_bucket.lambda_artifacts.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "lambda_artifacts" {
  bucket = aws_s3_bucket.lambda_artifacts.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ─── Placeholder Lambda Zips ──────────────────────────────────────────────────
# Uploaded once on first `tofu apply` so Lambda functions can be created.
# CI/CD overwrites these with real code on first deploy.

data "archive_file" "lambda_placeholder" {
  type = "zip"
  source {
    content  = "exports.handler = async () => ({ statusCode: 503, body: JSON.stringify({ error: 'Deploying — check back shortly.' }) });"
    filename = "index.js"
  }
  output_path = "${path.module}/.terraform/placeholder.zip"
}

resource "aws_s3_object" "lambda_api_placeholder" {
  bucket = aws_s3_bucket.lambda_artifacts.bucket
  key    = "scheduler-app/api.zip"
  source = data.archive_file.lambda_placeholder.output_path
  etag   = data.archive_file.lambda_placeholder.output_md5

  lifecycle {
    # Never overwrite once CI/CD has deployed real code
    ignore_changes = [source, etag, source_hash]
  }
}

resource "aws_s3_object" "lambda_executor_placeholder" {
  bucket = aws_s3_bucket.lambda_artifacts.bucket
  key    = "scheduler-app/executor.zip"
  source = data.archive_file.lambda_placeholder.output_path
  etag   = data.archive_file.lambda_placeholder.output_md5

  lifecycle {
    ignore_changes = [source, etag, source_hash]
  }
}

# ─── IAM Policy for CI/CD Deployments ────────────────────────────────────────
# Attach this policy to the IAM user or role used by your CI/CD system.
# For GitHub Actions: create an IAM user and store its credentials as
# repository secrets (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY).
# For OIDC-based auth (recommended): use an IAM role with a GitHub OIDC trust policy.
# Run: aws iam list-roles | grep -i github   to find an existing OIDC role.

data "aws_iam_policy_document" "ci_deploy" {
  # Upload Lambda zips to artifacts bucket
  statement {
    sid    = "LambdaArtifactsS3"
    effect = "Allow"
    actions = [
      "s3:PutObject",
      "s3:GetObject",
      "s3:ListBucket",
    ]
    resources = [
      aws_s3_bucket.lambda_artifacts.arn,
      "${aws_s3_bucket.lambda_artifacts.arn}/*",
    ]
  }

  # Update Lambda function code
  statement {
    sid    = "LambdaUpdateCode"
    effect = "Allow"
    actions = [
      "lambda:UpdateFunctionCode",
      "lambda:GetFunction",
      "lambda:PublishVersion",
    ]
    resources = [
      aws_lambda_function.scheduler_api.arn,
      aws_lambda_function.scheduler_executor.arn,
    ]
  }

  # Deploy frontend assets
  statement {
    sid    = "FrontendS3"
    effect = "Allow"
    actions = [
      "s3:PutObject",
      "s3:DeleteObject",
      "s3:GetObject",
      "s3:ListBucket",
    ]
    resources = [
      aws_s3_bucket.frontend.arn,
      "${aws_s3_bucket.frontend.arn}/*",
    ]
  }

  # Invalidate CloudFront after deploy
  statement {
    sid    = "CloudFrontInvalidate"
    effect = "Allow"
    actions = [
      "cloudfront:CreateInvalidation",
      "cloudfront:GetInvalidation",
    ]
    resources = [
      aws_cloudfront_distribution.frontend.arn,
    ]
  }
}

resource "aws_iam_policy" "ci_deploy" {
  name        = "${local.prefix}-ci-deploy-policy"
  description = "Grants CI/CD system permission to deploy scheduler-app to ${local.env}"
  policy      = data.aws_iam_policy_document.ci_deploy.json
  tags        = local.tags
}

# Attach to your CI/CD IAM role or user — uncomment and update the role/user name:
#
# resource "aws_iam_role_policy_attachment" "ci_deploy" {
#   role       = "your-github-actions-role"   # <-- update this
#   policy_arn = aws_iam_policy.ci_deploy.arn
# }
