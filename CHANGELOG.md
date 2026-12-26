# Changelog

## Unreleased

Built with Mariner.js 0.6.0.

### Changes

- Updates Mariner.js to 0.6.0.
- Draws the diagrams on the docs site live, so they can be panned, zoomed and rotated, instead of showing pictures.
- Set mariner-js to 0.5.0 and add the update workflow.

## 0.1.0 (2026-12-24)

Built with Mariner.js 0.4.1.

The first version: diagrams from Terraform, Docker Compose and Kubernetes.

### New features

- Imports Azure Terraform, without running it.
- Imports Docker Compose projects, as `docker compose up` would read them.
- Imports Kubernetes manifests in YAML or JSON, Helm charts and Kustomize overlays, with no cluster or network.
- Updates a diagram in place when the code changes, and keeps your own edits.
- Draws several Terraform roots, Compose projects or charts side by side in one diagram.
- Leaves out the links that bury everything else, unless `--all-links` is given.
- Takes one file in place of a folder, except for Terraform.

### Bug fixes

- Edits are kept when a second project joins the diagram.
- A mistake made by hand in a diagram is reported without a stack trace.

### Changes

- Uses mariner-js 0.4.1.
