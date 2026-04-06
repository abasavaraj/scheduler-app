output "api_url" {
  description = "API Gateway endpoint URL"
  value       = "https://${aws_api_gateway_rest_api.scheduler.id}.execute-api.${local.region}.amazonaws.com/${local.env}"
}

output "cloudfront_url" {
  description = "CloudFront distribution URL (frontend app)"
  value       = "https://${aws_cloudfront_distribution.frontend.domain_name}"
}

output "user_pool_id" {
  description = "Cognito User Pool ID"
  value       = aws_cognito_user_pool.scheduler.id
}

output "user_pool_client_id" {
  description = "Cognito User Pool Client ID"
  value       = aws_cognito_user_pool_client.scheduler.id
}

output "frontend_bucket_name" {
  description = "S3 bucket for frontend assets"
  value       = aws_s3_bucket.frontend.bucket
}

output "cloudfront_distribution_id" {
  description = "CloudFront distribution ID (for cache invalidation)"
  value       = aws_cloudfront_distribution.frontend.id
}

output "schedulers_table_name" {
  description = "DynamoDB schedulers table name"
  value       = aws_dynamodb_table.schedulers.name
}

output "history_table_name" {
  description = "DynamoDB history table name"
  value       = aws_dynamodb_table.scheduler_history.name
}
