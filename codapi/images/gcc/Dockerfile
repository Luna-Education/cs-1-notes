# Sandbox image shared by the gcc (C) and cpp (C++) sandboxes.
FROM alpine:3.21

RUN apk add --no-cache gcc g++ musl-dev \
 && adduser --home /sandbox --disabled-password sandbox

USER sandbox
WORKDIR /sandbox
