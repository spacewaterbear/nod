FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391 AS download
ARG TARGETARCH
RUN apt-get update -o Acquire::Retries=3 && apt-get install -o Acquire::Retries=3 -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
  case "$TARGETARCH" in \
    amd64) asset=simplex-chat-ubuntu-24_04-x86_64; sum=c390d77490a8233ef7ddd83c755258df5b2f8b91e80da77847f70a74dc39e26d ;; \
    arm64) asset=simplex-chat-ubuntu-24_04-aarch64; sum=508ea0c8f98eaa3b44fcc3250e085909d4ba46655f040404cac637f29d238365 ;; \
    *) echo "SimpleX has no build for $TARGETARCH." >&2; exit 1 ;; \
  esac; \
  curl -fsSL --retry 3 -o /simplex-chat "https://github.com/simplex-chat/simplex-chat/releases/download/v7.1.5/$asset"; \
  echo "$sum  /simplex-chat" | sha256sum -c -; \
  chmod 755 /simplex-chat

FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391
RUN apt-get update -o Acquire::Retries=3 && apt-get install -o Acquire::Retries=3 -y --no-install-recommends ca-certificates libgmp10 libssl3t64 libzstd1 socat zlib1g \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir /data && chown 1000:1000 /data
COPY --from=download /simplex-chat /usr/local/bin/simplex-chat
COPY --chmod=755 simplex/entrypoint.sh /usr/local/bin/simplex-entrypoint
COPY --chmod=755 simplex/relay.sh /usr/local/bin/simplex-relay
ENV HOME=/data
USER 1000:1000
WORKDIR /data
ENTRYPOINT ["/usr/local/bin/simplex-entrypoint"]
