data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  env        = var.env
  prefix     = "scheduler-app-${local.env}"
  region     = data.aws_region.current.name
  account_id = data.aws_caller_identity.current.account_id

  tags = {
    Environment = local.env
    Project     = "scheduler-app"
    ManagedBy   = "terraform"
    Team        = var.team_name
  }
}
