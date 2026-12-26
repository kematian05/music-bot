FROM rust:1-slim AS build
RUN apt-get update && apt-get install -y cmake pkg-config build-essential libopus-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN cargo build --release

FROM debian:stable-slim
RUN apt-get update && apt-get install -y ca-certificates curl libopus0 ffmpeg python3 && rm -rf /var/lib/apt/lists/*
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod +x /usr/local/bin/yt-dlp
COPY --from=build /app/target/release/musicbot /usr/local/bin/musicbot
CMD ["musicbot"]
