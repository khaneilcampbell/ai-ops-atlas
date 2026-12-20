# Resource Manager fills tenancy_ocid and region itself.
variable "tenancy_ocid" {
  type = string
}

variable "region" {
  type        = string
  description = "Must be the tenancy's home region (US East (Ashburn) = us-ashburn-1): Always Free compute only runs there."
  default     = "us-ashburn-1"
}

variable "instance_name" {
  type    = string
  default = "atlas-cloud-runtime-01"
}

# Which Always Free shape the VM uses. Ashburn often has no free Ampere A1 machines ("Out of host capacity"),
# so the default is the small AMD VM.Standard.E2.1.Micro (1/8 OCPU, 1 GB, x86), which Oracle almost always has.
# Switch back to VM.Standard.A1.Flex when Ashburn has A1 room again. Both are Always Free; nothing else is allowed.
variable "shape" {
  type        = string
  description = "VM.Standard.E2.1.Micro (small AMD, usually available) or VM.Standard.A1.Flex (Arm, uses ocpus and memory_gb)."
  default     = "VM.Standard.E2.1.Micro"
  validation {
    condition     = contains(["VM.Standard.E2.1.Micro", "VM.Standard.A1.Flex"], var.shape)
    error_message = "Only the two Always Free shapes: VM.Standard.E2.1.Micro or VM.Standard.A1.Flex."
  }
}

# The whole Always Free Ampere A1 allowance since June 15, 2026: 2 OCPUs and 12 GB in total.
# The checks below refuse anything bigger, so this stack can never create a paid shape.
variable "ocpus" {
  type    = number
  default = 2
  validation {
    condition     = var.ocpus >= 1 && var.ocpus <= 2
    error_message = "Always Free allows at most 2 Ampere A1 OCPUs in total."
  }
}

variable "memory_gb" {
  type    = number
  default = 12
  validation {
    condition     = var.memory_gb >= 6 && var.memory_gb <= 12
    error_message = "Always Free allows at most 12 GB of Ampere A1 memory in total."
  }
}

variable "boot_volume_gb" {
  type    = number
  default = 100
  validation {
    condition     = var.boot_volume_gb >= 50 && var.boot_volume_gb <= 200
    error_message = "Always Free block storage is 200 GB in total (boot plus block volumes)."
  }
}

variable "availability_domain_number" {
  type        = number
  description = "A1 only: 1, 2 or 3. If Apply says 'Out of host capacity', run it again with another number. The Micro VM finds its own zone."
  default     = 1
  validation {
    condition     = contains([1, 2, 3], var.availability_domain_number)
    error_message = "Ashburn has availability domains 1, 2 and 3."
  }
}

variable "budget_alert_email" {
  type        = string
  description = "Gets an email if this compartment ever shows any spend (budget $1, alert at 1%)."
}

variable "admin_ssh_public_key" {
  type        = string
  description = "Optional. Your SSH PUBLIC key (starts with ssh-ed25519 or ssh-rsa), used only through Oracle Bastion. Never a private key."
  default     = ""
}

variable "bastion_allowed_cidr" {
  type        = string
  description = "Which addresses may open a Bastion session. Your home IP followed by /32 is safest."
  default     = "0.0.0.0/0"
}

variable "atlas_repo" {
  type    = string
  default = "https://github.com/khaneilcampbell/ai-ops-atlas.git"
}

variable "atlas_ref" {
  type        = string
  description = "Commit or branch of the Atlas repo the worker is built from on the VM."
  default     = "main"
}

variable "atlas_site_url" {
  type    = string
  default = "https://ai-ops-atlas.pages.dev"
}

variable "worker_concurrency" {
  type    = number
  default = 2
  validation {
    condition     = var.worker_concurrency >= 1 && var.worker_concurrency <= 2
    error_message = "Start at 2 jobs at a time at most; raise only after a week of real measurements."
  }
}

variable "rebuild" {
  type        = number
  description = "Raise by 1 to replace the worker VM with a fresh one built from the newest main (the new VM starts before the old one is removed). Leave it otherwise."
  default     = 0
  validation {
    condition     = var.rebuild >= 0 && var.rebuild <= 20 && floor(var.rebuild) == var.rebuild
    error_message = "rebuild is a whole number from 0 to 20."
  }
}

# ATLAS-INTEL-001: build the worker from Dockerfile.crew (adds Python and CrewAI, about 600 MB more disk) and let
# it run research.product_intelligence jobs. Needs Dockerfile.crew on main (PR #775) before it is switched on.
# The site has its own switch too, so this alone never runs a crew. Changing it rebuilds the VM (new one first),
# because the setting is read only when a VM boots.
variable "crew_runtime" {
  type        = bool
  description = "Turn on CrewAI crew jobs on this worker. Leave false until Khaneil approves the crew pilot."
  default     = false
}
