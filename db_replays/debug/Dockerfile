FROM postgres:17-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8 AS postgres
FROM postgres AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl gcc make libsqlite3-dev postgresql-server-dev-17
WORKDIR /build
RUN curl -fsSL https://codeload.github.com/pgspider/sqlite_fdw/tar.gz/ea52a24f63dda31bbf72270ba32f8217cd6232be -o fdw.tar.gz \
    && echo '970c5af94ff35b58bca0567c9dfe2d52692aab85d621b9532a5000bbd10fe4e3  fdw.tar.gz' | sha256sum -c - \
    && tar xzf fdw.tar.gz --strip-components=1 \
    && make USE_PGXS=1 with_llvm=no \
    && make USE_PGXS=1 with_llvm=no DESTDIR=/extension install

FROM postgres
COPY --from=build /extension/ /
