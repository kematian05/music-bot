FROM rust:1-slim AS build
RUN apt-get update && apt-get install -y cmake pkg-config build-essential && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN cargo build --release

FROM debian:stable-slim
RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/target/release/musicbot /usr/local/bin/musicbot
CMD ["musicbot"]
