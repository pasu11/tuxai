# TuxAI — project notes

##version increment

After completing any change, change version number by +0.01 and add brief change note to what's news.txt.

The version lives in `package.json`; `scripts/build.mjs` copies it into the built
`dist/chrome/manifest.json` and `dist/firefox/manifest.json`. Keep the source
`manifest.json` and `manifest.firefox.json` in sync as well (the sidebar shows
`getManifest().version`, so a stale manifest makes the UI display the old version).

## Always package after finishing a task

After completing any change, run the full build + package step so `dist/` is up to date:

```bash
npm run build          # or: node scripts/build.mjs
node scripts/package.mjs   # or: npm run package:only
```

`package.mjs` produces `dist/tuxai.crx` and `dist/tuxai.xpi`. Do not consider a task
finished until both the build and the package step have run successfully.
