---
"@hyperdx/app": minor
"@hyperdx/api": minor
"@hyperdx/common-utils": minor
---

feat: add a "Compatibility mode for seeking" setting to session sources. When on, the replay player seeks without rrweb's virtual DOM, which keeps pages styled with CSS-in-JS libraries such as Emotion from losing their styles after a forward jump.
