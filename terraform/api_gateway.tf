# ─── REST API ─────────────────────────────────────────────────────────────────

resource "aws_api_gateway_rest_api" "scheduler" {
  name        = "${local.prefix}-api"
  description = "Scheduler App REST API"

  tags = local.tags
}

# ─── Cognito Authorizer ───────────────────────────────────────────────────────

resource "aws_api_gateway_authorizer" "cognito" {
  name            = "CognitoAuthorizer"
  rest_api_id     = aws_api_gateway_rest_api.scheduler.id
  type            = "COGNITO_USER_POOLS"
  provider_arns   = [aws_cognito_user_pool.scheduler.arn]
  identity_source = "method.request.header.Authorization"
}

# ─── Root resource (/) ───────────────────────────────────────────────────────

resource "aws_api_gateway_method" "root_any" {
  rest_api_id   = aws_api_gateway_rest_api.scheduler.id
  resource_id   = aws_api_gateway_rest_api.scheduler.root_resource_id
  http_method   = "ANY"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = aws_api_gateway_authorizer.cognito.id
}

resource "aws_api_gateway_integration" "root_any" {
  rest_api_id             = aws_api_gateway_rest_api.scheduler.id
  resource_id             = aws_api_gateway_rest_api.scheduler.root_resource_id
  http_method             = aws_api_gateway_method.root_any.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.scheduler_api.invoke_arn
}

# ─── Proxy resource (/{proxy+}) ───────────────────────────────────────────────

resource "aws_api_gateway_resource" "proxy" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  parent_id   = aws_api_gateway_rest_api.scheduler.root_resource_id
  path_part   = "{proxy+}"
}

resource "aws_api_gateway_method" "proxy_any" {
  rest_api_id   = aws_api_gateway_rest_api.scheduler.id
  resource_id   = aws_api_gateway_resource.proxy.id
  http_method   = "ANY"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = aws_api_gateway_authorizer.cognito.id
}

resource "aws_api_gateway_integration" "proxy_any" {
  rest_api_id             = aws_api_gateway_rest_api.scheduler.id
  resource_id             = aws_api_gateway_resource.proxy.id
  http_method             = aws_api_gateway_method.proxy_any.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.scheduler_api.invoke_arn
}

# OPTIONS preflight (CORS) on /{proxy+}
resource "aws_api_gateway_method" "proxy_options" {
  rest_api_id   = aws_api_gateway_rest_api.scheduler.id
  resource_id   = aws_api_gateway_resource.proxy.id
  http_method   = "OPTIONS"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "proxy_options" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  resource_id = aws_api_gateway_resource.proxy.id
  http_method = aws_api_gateway_method.proxy_options.http_method
  type        = "MOCK"

  request_templates = {
    "application/json" = "{\"statusCode\": 200}"
  }
}

resource "aws_api_gateway_method_response" "proxy_options_200" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  resource_id = aws_api_gateway_resource.proxy.id
  http_method = aws_api_gateway_method.proxy_options.http_method
  status_code = "200"

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = true
    "method.response.header.Access-Control-Allow-Methods" = true
    "method.response.header.Access-Control-Allow-Origin"  = true
  }
}

resource "aws_api_gateway_integration_response" "proxy_options_200" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  resource_id = aws_api_gateway_resource.proxy.id
  http_method = aws_api_gateway_method.proxy_options.http_method
  status_code = "200"

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = "'Content-Type,Authorization'"
    "method.response.header.Access-Control-Allow-Methods" = "'GET,POST,PUT,DELETE,OPTIONS'"
    "method.response.header.Access-Control-Allow-Origin"  = "'*'"
  }

  depends_on = [aws_api_gateway_integration.proxy_options]
}

# ─── Async callback endpoint (/async-callback/{runId}) — no auth ─────────────

resource "aws_api_gateway_resource" "async_callback" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  parent_id   = aws_api_gateway_rest_api.scheduler.root_resource_id
  path_part   = "async-callback"
}

resource "aws_api_gateway_resource" "async_callback_run_id" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id
  parent_id   = aws_api_gateway_resource.async_callback.id
  path_part   = "{runId}"
}

resource "aws_api_gateway_method" "async_callback_post" {
  rest_api_id   = aws_api_gateway_rest_api.scheduler.id
  resource_id   = aws_api_gateway_resource.async_callback_run_id.id
  http_method   = "POST"
  authorization = "NONE" # Token-based auth handled inside Lambda (HMAC)
}

resource "aws_api_gateway_integration" "async_callback_post" {
  rest_api_id             = aws_api_gateway_rest_api.scheduler.id
  resource_id             = aws_api_gateway_resource.async_callback_run_id.id
  http_method             = aws_api_gateway_method.async_callback_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.scheduler_api.invoke_arn
}

# ─── Deployment + Stage ───────────────────────────────────────────────────────

resource "aws_api_gateway_deployment" "scheduler" {
  rest_api_id = aws_api_gateway_rest_api.scheduler.id

  # Force re-deploy when any method/integration changes
  triggers = {
    redeployment = sha1(jsonencode([
      aws_api_gateway_integration.root_any,
      aws_api_gateway_integration.proxy_any,
      aws_api_gateway_integration.proxy_options,
      aws_api_gateway_integration.async_callback_post,
    ]))
  }

  lifecycle {
    create_before_destroy = true
  }

  depends_on = [
    aws_api_gateway_method.root_any,
    aws_api_gateway_method.proxy_any,
    aws_api_gateway_method.proxy_options,
    aws_api_gateway_method.async_callback_post,
    aws_api_gateway_integration.root_any,
    aws_api_gateway_integration.proxy_any,
    aws_api_gateway_integration.proxy_options,
    aws_api_gateway_integration.async_callback_post,
    aws_api_gateway_integration_response.proxy_options_200,
  ]
}

resource "aws_api_gateway_stage" "scheduler" {
  rest_api_id   = aws_api_gateway_rest_api.scheduler.id
  deployment_id = aws_api_gateway_deployment.scheduler.id
  stage_name    = local.env

  tags = local.tags
}

# ─── Lambda Permission for API Gateway ───────────────────────────────────────

resource "aws_lambda_permission" "api_gw_invoke_api" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.scheduler_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.scheduler.execution_arn}/*/*"
}
