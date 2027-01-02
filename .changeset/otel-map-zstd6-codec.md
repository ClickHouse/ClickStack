---
'@hyperdx/otel-collector': patch
---

perf: use `ZSTD(6)` for `Map` columns in OTel seed schemas

Use `CODEC(ZSTD(6))` instead of `CODEC(ZSTD(3))` on `Map` and nested
`Array(Map(...))` attribute columns in the default OTel ClickHouse seed schemas
to avoid poor string-length stream compression under ClickHouse 26.3+
`with_size_stream` serialization. Non-`Map` columns keep `ZSTD(3)`. Only newly
created tables are affected; existing tables keep their codecs.
