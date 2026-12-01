# Codapi server for local development. It starts sandbox containers through
# the host's Docker daemon, so it needs the Docker CLI and the mounted socket.
FROM alpine:3.21

ARG CODAPI_VERSION=0.14.2
ARG TARGETARCH

RUN apk add --no-cache docker-cli ca-certificates curl \
 && curl -fsSL -o /tmp/codapi.tar.gz \
    "https://github.com/nalgeon/codapi/releases/download/v${CODAPI_VERSION}/codapi_${CODAPI_VERSION}_linux_${TARGETARCH:-amd64}.tar.gz" \
 && mkdir -p /opt/codapi \
 && tar -xzf /tmp/codapi.tar.gz -C /opt/codapi codapi \
 && rm /tmp/codapi.tar.gz

WORKDIR /opt/codapi
COPY codapi.json ./
COPY sandboxes ./sandboxes

EXPOSE 1313
CMD ["./codapi"]
