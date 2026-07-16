# build stage — dependency layer cached separately from source
FROM rust:1.97-slim AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
    && cargo build --release \
    && rm -rf src
COPY src ./src
RUN touch src/main.rs && cargo build --release

# runtime — distroless: glibc + CA-free (reqwest bundles webpki roots)
FROM gcr.io/distroless/cc-debian12
WORKDIR /app
COPY --from=build /app/target/release/portfolio ./portfolio
COPY static ./static
COPY content ./content
ENV BIND=0.0.0.0:8080
EXPOSE 8080
CMD ["/app/portfolio"]
