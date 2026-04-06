variable "aws_region" {
  description = "AWS region to deploy resources into"
  type        = string
  default     = "us-east-1"
}

variable "env" {
  description = "Deployment environment (e.g. dev, staging, prod)"
  type        = string
  default     = "dev"
}

variable "team_name" {
  description = "Team name tag applied to all resources"
  type        = string
  default     = "scheduler-app"
}
