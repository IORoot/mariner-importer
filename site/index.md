---
layout: home
hero:
  name: Mariner importer
  text: Diagrams from the code you deploy
  tagline: Point it at Terraform, Docker Compose or Kubernetes. Run it again when the code changes, and your own edits stay.
  image:
    light: /logo.svg
    dark: /logo-dark.svg
    alt: ''
  actions:
    - theme: brand
      text: Quick start
      link: /quick-start/install
    - theme: alt
      text: Tutorial
      link: /tutorial
    - theme: alt
      text: Choose an importer
      link: /importers/
features:
  - title: Terraform
    details: Azure resources, nested by subscription, resource group, network and subnet.
    link: /importers/terraform
  - title: Docker Compose
    details: Services on their networks, with their volumes, joined by what they use.
    link: /importers/docker-compose
  - title: Kubernetes
    details: Workloads in their namespaces, from manifests, Helm charts and Kustomize overlays.
    link: /importers/kubernetes
---

<br>

<Diagram name="terraform" label="A shop drawn from its Terraform: a web app, a database and two workers, each in its subnet, inside one network, resource group and subscription" />
