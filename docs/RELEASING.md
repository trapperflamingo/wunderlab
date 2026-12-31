# Releasing a new version

1. Set the new version in `package.json` and `src-tauri/Cargo.toml` (run
   `npm install` and `cargo check` so both lock files follow). Use three
   numbers, such as 0.2.0, always higher than the last.
2. Write what changed, in plain words, under `## 0.2.0` at the top of
   `CHANGELOG.md`.
3. Push to `main` and wait for the checks to pass.
4. Tag that commit and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.
   `.github/workflows/release.yml` builds the files, which takes a while, and
   puts them in a draft on the Releases page.
5. Download a file from the draft and try it on a real computer, with a lab that
   an older version made.
6. Press **Publish release**, with "Set as the latest release" ticked. Now
   growers can download it, and the app tells those who allowed it to check.

Something wrong with the draft? Delete the draft and the tag, fix it, and tag
again. Once it is published, never replace its files: release a higher version.

Anyone can check that a file was built here from this code:
`gh attestation verify <file> --repo trapperflamingo/wunderlab`.
