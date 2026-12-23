/** What a container image is in Mariner, by its name. To know another image, add it to a list here. */

export interface Look {
  /** The Mariner Entity type. */
  readonly type: string;
  /** Slug of its Simple Icons icon. */
  readonly icon?: string;
}

/** By Mariner type: each image name, with its icon if that is called something else, or `-` if there is none. */
const IMAGES: Readonly<Record<string, string>> = {
  database:
    "postgres=postgresql postgresql postgis=postgresql pgvector=postgresql timescaledb=timescale timescaledb-ha=timescale mysql mysql-server=mysql mariadb mongo=mongodb mongodb mongodb-community-server=mongodb elasticsearch opensearch influxdb clickhouse clickhouse-server=clickhouse neo4j cockroach=cockroachlabs cassandra=apachecassandra scylla=scylladb couchdb=- couchbase surrealdb mssql=- mssql-server=- etcd meilisearch qdrant milvus weaviate=- typesense=- victoria-metrics=victoriametrics",
  cache:
    "redis redis-stack=redis redis-stack-server=redis valkey=- valkey-server=- memcached=- dragonfly=- keydb=- garnet=-",
  queue:
    "rabbitmq kafka=apachekafka cp-kafka=apachekafka cp-server=apachekafka redpanda=- nats=natsdotio pulsar=apachepulsar activemq=- activemq-artemis=- eclipse-mosquitto=eclipsemosquitto mosquitto=eclipsemosquitto",
  bucket: "minio azurite=- seaweedfs=- garage=-",
  proxy:
    "nginx nginx-unprivileged=nginx openresty=nginx nginx-proxy=nginx nginx-proxy-manager=nginx traefik=traefikproxy caddy envoy=envoyproxy haproxy kong",
  dns: "pihole=pihole adguardhome=adguard coredns=- bind9=- unbound=-",
  vpn: "wireguard wg-easy=wireguard tailscale openvpn",
  tunnel: "cloudflared=cloudflare",
  container:
    "grafana prometheus alertmanager=prometheus wordpress temporal opentelemetry-collector=opentelemetry opentelemetry-collector-contrib=opentelemetry opentelemetry-collector-k8s=opentelemetry jaeger all-in-one=jaeger keycloak kibana logstash fluentd fluent-bit=fluentbit phpmyadmin adminer sentry n8n nextcloud home-assistant=homeassistant portainer portainer-ce=portainer vault consul httpd=apache php python node=nodedotjs ghost gitea gitlab gitlab-ce=gitlab jenkins jellyfin argocd=argo directus strapi metabase ollama uptime-kuma=uptimekuma authentik airflow=apacheairflow spark=apachespark drupal joomla matomo mattermost vaultwarden syncthing homepage",
};

const LOOKS: ReadonlyMap<string, Look> = new Map(
  Object.entries(IMAGES).flatMap(([type, images]) =>
    images.split(" ").map((entry) => {
      const [name, icon = name] = entry.split("=") as [string, string?];
      return [name, { type, ...(icon !== "-" && { icon: icon! }) }] as const;
    }),
  ),
);

export const PLAIN_CONTAINER: Look = { type: "container" };

/** `docker.io/bitnami/postgresql:16@sha256:…` is PostgreSQL. */
export const lookOf = (image: string | undefined): Look => {
  if (!image) return PLAIN_CONTAINER;
  const parts = image
    .replace(/@.*$/, "")
    .replace(/:[^/]*$/, "")
    .toLowerCase()
    .split("/");
  // `mssql/server` and `clickhouse/server` say what they are one step up.
  const name = parts.at(-1) === "server" ? parts.at(-2) : parts.at(-1);
  return LOOKS.get(name ?? "") ?? PLAIN_CONTAINER;
};
