---
'@hyperdx/api': patch
---

fix: password login uses the maintained `passport-local-mongoose` package instead of a fork, which removes the deprecated `scmp` package from the image. Failed logins for an email with no account now take as long as a wrong password, so response times no longer show whether that email is registered.
