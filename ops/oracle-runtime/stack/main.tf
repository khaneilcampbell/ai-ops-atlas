locals {
  tags = { "atlas-role" = "cloud-runtime", "atlas-cost" = "always-free" }
  # Fixed, so the worker never sees a key value in metadata or in this stack's state.
  runtime_token_placeholder = "replace-me-in-the-oracle-console"
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# ---------------------------------------------------------------- compartment
resource "oci_identity_compartment" "atlas" {
  compartment_id = var.tenancy_ocid
  name           = "atlas"
  description    = "Atlas cloud runtime (Always Free only). Managed by the Atlas Resource Manager stack."
  enable_delete  = true
  freeform_tags  = local.tags
}

# ---------------------------------------------------------------- network
# Public subnet with an internet gateway (free) instead of a private subnet with a NAT gateway (not on the
# Always Free list). The VM gets no inbound internet access at all: the security list and NSG below allow
# SSH only from the Bastion subnet inside this VCN, and nothing from the internet.
resource "oci_core_vcn" "atlas" {
  compartment_id = oci_identity_compartment.atlas.id
  cidr_blocks    = ["10.20.0.0/16"]
  display_name   = "atlas-vcn"
  dns_label      = "atlas"
  freeform_tags  = local.tags
}

resource "oci_core_internet_gateway" "atlas" {
  compartment_id = oci_identity_compartment.atlas.id
  vcn_id         = oci_core_vcn.atlas.id
  display_name   = "atlas-igw"
  enabled        = true
}

resource "oci_core_route_table" "public" {
  compartment_id = oci_identity_compartment.atlas.id
  vcn_id         = oci_core_vcn.atlas.id
  display_name   = "atlas-public-rt"
  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.atlas.id
  }
}

# Replaces the default security list (which opens port 22 to the internet) with one that opens nothing.
resource "oci_core_security_list" "runtime" {
  compartment_id = oci_identity_compartment.atlas.id
  vcn_id         = oci_core_vcn.atlas.id
  display_name   = "atlas-runtime-sl"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }

  ingress_security_rules {
    source   = "10.20.9.0/24"
    protocol = "6"
    tcp_options {
      min = 22
      max = 22
    }
    description = "SSH from Oracle Bastion only"
  }
}

resource "oci_core_subnet" "runtime" {
  compartment_id             = oci_identity_compartment.atlas.id
  vcn_id                     = oci_core_vcn.atlas.id
  cidr_block                 = "10.20.1.0/24"
  display_name               = "atlas-runtime-subnet"
  dns_label                  = "runtime"
  route_table_id             = oci_core_route_table.public.id
  security_list_ids          = [oci_core_security_list.runtime.id]
  prohibit_public_ip_on_vnic = false
}

# Bastion's own subnet: private, no route to the internet.
resource "oci_core_subnet" "bastion" {
  compartment_id             = oci_identity_compartment.atlas.id
  vcn_id                     = oci_core_vcn.atlas.id
  cidr_block                 = "10.20.9.0/24"
  display_name               = "atlas-bastion-subnet"
  dns_label                  = "bastion"
  security_list_ids          = [oci_core_security_list.runtime.id]
  prohibit_public_ip_on_vnic = true
}

resource "oci_core_network_security_group" "runtime" {
  compartment_id = oci_identity_compartment.atlas.id
  vcn_id         = oci_core_vcn.atlas.id
  display_name   = "atlas-runtime-nsg"
}

resource "oci_core_network_security_group_security_rule" "egress_https" {
  network_security_group_id = oci_core_network_security_group.runtime.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = "0.0.0.0/0"
  destination_type          = "CIDR_BLOCK"
  description               = "HTTPS out: Atlas site, GitHub, Docker images, Oracle APIs"
  tcp_options {
    destination_port_range {
      min = 443
      max = 443
    }
  }
}

resource "oci_core_network_security_group_security_rule" "egress_http" {
  network_security_group_id = oci_core_network_security_group.runtime.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = "0.0.0.0/0"
  destination_type          = "CIDR_BLOCK"
  description               = "HTTP out: Ubuntu package mirrors"
  tcp_options {
    destination_port_range {
      min = 80
      max = 80
    }
  }
}

resource "oci_core_network_security_group_security_rule" "egress_ntp" {
  network_security_group_id = oci_core_network_security_group.runtime.id
  direction                 = "EGRESS"
  protocol                  = "17"
  destination               = "0.0.0.0/0"
  destination_type          = "CIDR_BLOCK"
  description               = "Time sync"
  udp_options {
    destination_port_range {
      min = 123
      max = 123
    }
  }
}

resource "oci_core_network_security_group_security_rule" "ingress_bastion_ssh" {
  network_security_group_id = oci_core_network_security_group.runtime.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "10.20.9.0/24"
  source_type               = "CIDR_BLOCK"
  description               = "SSH from Oracle Bastion only; nothing from the internet"
  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

resource "oci_bastion_bastion" "atlas" {
  compartment_id               = oci_identity_compartment.atlas.id
  bastion_type                 = "STANDARD"
  target_subnet_id             = oci_core_subnet.bastion.id
  name                         = "atlasbastion"
  client_cidr_block_allow_list = [var.bastion_allowed_cidr]
  max_session_ttl_in_seconds   = 10800
}

# ---------------------------------------------------------------- vault and keys
# A default (virtual) vault with one HSM key: inside the Always Free allowance (20 key versions, 150 secrets).
resource "oci_kms_vault" "atlas" {
  compartment_id = oci_identity_compartment.atlas.id
  display_name   = "atlas-vault"
  vault_type     = "DEFAULT"
}

resource "oci_kms_key" "atlas" {
  compartment_id      = oci_identity_compartment.atlas.id
  display_name        = "atlas-key"
  management_endpoint = oci_kms_vault.atlas.management_endpoint
  protection_mode     = "HSM"
  key_shape {
    algorithm = "AES"
    length    = 32
  }
}

# Created with a placeholder. Khaneil puts the real value in as a new secret version in the Console, so the
# real key is never in this stack's state or in GitHub. The worker refuses to start on the placeholder.
resource "oci_vault_secret" "runtime_token" {
  compartment_id = oci_identity_compartment.atlas.id
  vault_id       = oci_kms_vault.atlas.id
  key_id         = oci_kms_key.atlas.id
  secret_name    = "atlas-runtime-token"
  description    = "ATLAS_RUNTIME_TOKEN: opens only /api/hooks/runtime/* on the Atlas site. Same value as the Cloudflare Pages secret."
  secret_content {
    content_type = "BASE64"
    content      = base64encode(local.runtime_token_placeholder)
  }
  lifecycle {
    ignore_changes = [secret_content]
  }
}

# ---------------------------------------------------------------- encrypted backups
# Encrypted at rest with Oracle-managed keys (Object Storage always encrypts). Not with atlas-key: that would
# need a policy letting the Object Storage service use the key, and the first Apply (Dec 18) failed with
# 404-NotAuthorizedOrFoundKmsKey without one. One less grant is the safer choice.
resource "oci_objectstorage_bucket" "backups" {
  compartment_id = oci_identity_compartment.atlas.id
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = "atlas-runtime-backups"
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Disabled"
}

data "oci_objectstorage_namespace" "ns" {
  compartment_id = var.tenancy_ocid
}

# ---------------------------------------------------------------- the VM
# The Always Free Micro shape is offered in only some Ashburn zones; find them instead of guessing.
data "oci_core_shapes" "per_ad" {
  count               = length(data.oci_identity_availability_domains.ads.availability_domains)
  compartment_id      = var.tenancy_ocid
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[count.index].name
}

locals {
  is_micro  = var.shape == "VM.Standard.E2.1.Micro"
  micro_ads = [for i, ad in data.oci_core_shapes.per_ad : i + 1 if contains(ad.shapes[*].name, "VM.Standard.E2.1.Micro")]
  ad_number = local.is_micro && length(local.micro_ads) > 0 ? local.micro_ads[0] : var.availability_domain_number
  # 1 GB of memory: one job at a time, a small container and a swap file. A1 keeps the measured defaults.
  worker_concurrency = local.is_micro ? 1 : var.worker_concurrency
  worker_mem_limit   = local.is_micro ? "640m" : "4g"
  worker_cpus        = local.is_micro ? "0.9" : "1.5"
  swap_gb            = local.is_micro ? 2 : 0
  # Each build (shape and crew setting) gets its own host name, so the new VM can start next to the old one
  # during a rebuild (below): runtime01 Micro, runtime02 A1, runtime03 Micro with crew, runtime04 A1 with crew,
  # then 4 higher for each rebuild number (rebuild 1 with Micro and crew is runtime07).
  hostname_label = format("runtime%02d", (local.is_micro ? 1 : 2) + (var.crew_runtime ? 2 : 0) + 4 * var.rebuild)
  # CrewAI jobs (ATLAS-INTEL-001) need the larger image with Python and CrewAI. Off unless crew_runtime is true.
  worker_dockerfile = var.crew_runtime ? "ops/oracle-runtime/worker/Dockerfile.crew" : "ops/oracle-runtime/worker/Dockerfile"
}

# A change of shape (Micro <-> A1, x86 <-> Arm) can't be done in place, and the crew setting is only read when a
# VM boots, so either one replaces the VM. With create_before_destroy below, the new VM is built first and the
# old one is removed only once that worked: if Oracle has no capacity, Apply fails and the running worker is left
# exactly as it was. Two Micro VMs side by side are inside Always Free (2 Micro instances, 2 x 100 GB = 200 GB).
# Raising var.rebuild builds a fresh VM with nothing else changed (it boots from the newest main and gets its own
# host name). Adding rebuild here changes the input once, so the first Apply of this version rebuilds the VM: set
# rebuild to 1 for it, or the new VM's host name clashes with the running one and Apply stops before any change.
resource "terraform_data" "shape" {
  input = { shape = var.shape, crew_runtime = var.crew_runtime, rebuild = var.rebuild }
}

data "oci_core_images" "ubuntu" {
  compartment_id           = var.tenancy_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_instance" "runtime" {
  compartment_id      = oci_identity_compartment.atlas.id
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[local.ad_number - 1].name
  display_name        = var.instance_name
  shape               = var.shape
  freeform_tags       = local.tags

  # Only the Flex shape takes a size; the Micro shape has a fixed 1/8 OCPU and 1 GB.
  dynamic "shape_config" {
    for_each = local.is_micro ? [] : [1]
    content {
      ocpus         = var.ocpus
      memory_in_gbs = var.memory_gb
    }
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.runtime.id
    assign_public_ip = true
    nsg_ids          = [oci_core_network_security_group.runtime.id]
    hostname_label   = local.hostname_label
  }

  agent_config {
    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
  }

  metadata = merge(
    var.admin_ssh_public_key == "" ? {} : { ssh_authorized_keys = var.admin_ssh_public_key },
    {
      user_data = base64encode(templatefile("${path.module}/cloud-init.yaml", {
        atlas_repo         = var.atlas_repo
        atlas_ref          = var.atlas_ref
        atlas_site_url     = var.atlas_site_url
        worker_concurrency = local.worker_concurrency
        worker_mem_limit   = local.worker_mem_limit
        worker_cpus        = local.worker_cpus
        swap_gb            = local.swap_gb
        worker_dockerfile  = local.worker_dockerfile
        crew_runtime       = var.crew_runtime ? "on" : "off"
        # ATLAS-AGENT-DEV-001 step 4: the no-network tool sandbox runs beside the crew image (compose profile
        # "tools"). It only answers the worker; the site decides whether any job may use a tool.
        compose_profiles   = var.crew_runtime ? "tools" : ""
        runtime_secret_id  = oci_vault_secret.runtime_token.id
        backup_bucket      = oci_objectstorage_bucket.backups.name
        backup_namespace   = data.oci_objectstorage_namespace.ns.namespace
        instance_name      = var.instance_name
      }))
    }
  )

  # A newer Ubuntu image must not rebuild a running worker on the next Apply. A new shape does, new VM first.
  lifecycle {
    ignore_changes        = [source_details[0].source_id, metadata]
    create_before_destroy = true
    replace_triggered_by  = [terraform_data.shape]
  }
}

# ---------------------------------------------------------------- access (least privilege)
# Only this one VM, by its own id, may read this one secret and write the backup bucket. No user API keys,
# no dynamic group with wider reach, nothing on billing, compute or networking.
resource "oci_identity_policy" "runtime" {
  compartment_id = oci_identity_compartment.atlas.id
  name           = "atlas-runtime-instance"
  description    = "The Atlas runtime VM reads its own secret and writes its own backups. Nothing else."
  statements = [
    "Allow any-user to read secret-bundles in compartment id ${oci_identity_compartment.atlas.id} where all {request.principal.id = '${oci_core_instance.runtime.id}', target.secret.id = '${oci_vault_secret.runtime_token.id}'}",
    "Allow any-user to use keys in compartment id ${oci_identity_compartment.atlas.id} where all {request.principal.id = '${oci_core_instance.runtime.id}', target.key.id = '${oci_kms_key.atlas.id}'}",
    "Allow any-user to manage objects in compartment id ${oci_identity_compartment.atlas.id} where all {request.principal.id = '${oci_core_instance.runtime.id}', target.bucket.name = '${oci_objectstorage_bucket.backups.name}', any {request.permission = 'OBJECT_CREATE', request.permission = 'OBJECT_INSPECT', request.permission = 'OBJECT_READ', request.permission = 'OBJECT_OVERWRITE'}}",
  ]
}

# ---------------------------------------------------------------- $0 guard
resource "oci_budget_budget" "atlas" {
  compartment_id = var.tenancy_ocid
  amount         = 1
  reset_period   = "MONTHLY"
  target_type    = "COMPARTMENT"
  targets        = [oci_identity_compartment.atlas.id]
  display_name   = "atlas-zero-dollar-guard"
  description    = "Atlas must cost $0. Any spend at all emails Khaneil."
}

resource "oci_budget_alert_rule" "any_spend" {
  budget_id      = oci_budget_budget.atlas.id
  threshold      = 1
  threshold_type = "PERCENTAGE"
  type           = "ACTUAL"
  display_name   = "any-spend"
  recipients     = var.budget_alert_email
  message        = "Atlas Oracle compartment shows spend. It should be $0: check for anything that isn't Always Free."
}
