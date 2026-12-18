# Atlas Oracle Cloud runtime: Oracle Resource Manager stack (Terraform).
# Khaneil uploads this folder as a zip in the Oracle Console (Resource Manager > Stacks), reads the Plan,
# then presses Apply. It runs with Khaneil's own Console identity, so no Oracle API key or password ever
# leaves Oracle. Everything here is on Oracle's Always Free list (docs read 2026-12-18); see README.md.
terraform {
  required_version = ">= 1.5.0"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 6.0.0"
    }
  }
}

provider "oci" {
  region = var.region
}
