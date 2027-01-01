# Releasing a new version

1. Set the new version in `package.json` and `src-tauri/Cargo.toml` (run
   `npm install` and `cargo check` so both lock files follow). Use three
   numbers, such as 0.2.0, always higher than the last.
2. Write what changed, in plain words, under `## 0.2.0` at the top of
   `CHANGELOG.md`.
3. Push to `main` and wait for the checks to pass.
4. On GitHub open **Actions**, choose **Release** on the left, then **Run
   workflow** on `main`. It builds the files, which takes a while, and puts them
   in a draft on the Releases page.
5. Download a file from the draft and try it on a real computer, with a lab that
   an older version made.
6. Press **Publish release**, with "Set as the latest release" ticked. Now
   growers can download it, and the app tells those who allowed it to check.
   GitHub makes the version's tag at the same moment.

**After updating Tauri**, check the names and addresses in
`tools/appimage-tools.sh` against Tauri's own, and run a release to a draft. The
build stops if a tool no longer has the fingerprint written there.

Something wrong with the draft? Delete the draft, fix it, and run the
workflow again. Once it is published, never replace its files: release a higher version.

Anyone can check that a file was built here from this code:
`gh attestation verify <file> --repo trapperflamingo/wunderlab`.
