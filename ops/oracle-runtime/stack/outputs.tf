output "instance_id" {
  value = oci_core_instance.runtime.id
}

output "instance_public_ip" {
  description = "Outbound address only. No port on it answers from the internet."
  value       = oci_core_instance.runtime.public_ip
}

output "runtime_secret_id" {
  description = "Put the real ATLAS_RUNTIME_TOKEN here as a new secret version (Console > Vault > atlas-vault > Secrets)."
  value       = oci_vault_secret.runtime_token.id
}

output "bastion_id" {
  value = oci_bastion_bastion.atlas.id
}

output "image_used" {
  value = data.oci_core_images.ubuntu.images[0].display_name
}
