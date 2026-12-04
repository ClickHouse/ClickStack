---
"@hyperdx/common-utils": patch
---

fix: a Drain miner with extra delimiters set drops the empty token (like
`drain3` does) where a line starts or ends with a delimiter.
