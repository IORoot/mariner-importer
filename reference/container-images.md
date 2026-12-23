# Container images

Which Mariner type a service or workload is drawn as, by its image. It is the same for [Docker Compose](/importers/docker-compose) and [Kubernetes](/importers/kubernetes).

<!--@include: ../examples/out/container-images.md-->

Only the last part of the image's name counts. The registry, the publisher, the tag and the digest don't. So `postgres:18` and `registry.example.com/team/postgres@sha256:…` are both databases. If that part is only `server`, as in `mssql/server`, the part before it counts.

An image that isn't here is a [`container`](https://ioroot.github.io/mariner-docs/syntax/entity-types#container) with no icon. If you change its type in the diagram, an update [keeps your choice](/learn/keeping-up-to-date#your-changes).
