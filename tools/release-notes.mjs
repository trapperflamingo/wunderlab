// Prints what CHANGELOG.md says about a version, for its page under Releases:
//   node tools/release-notes.mjs v0.2.0
// Fails when the tag is not the app's version, or nothing is written about it.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function releaseNotes(tag, appVersion, changelog) {
  if (tag !== 'v' + appVersion) throw new Error(`The tag is ${tag}, but the app is version ${appVersion}.`);
  const sections = changelog.split(/^## /m).slice(1);
  const own = sections.find((s) => s.split('\n')[0].split(' ')[0] === appVersion);
  const text = own?.slice(own.indexOf('\n')).trim();
  if (!own?.includes('\n') || !text) throw new Error(`CHANGELOG.md says nothing about ${appVersion}.`);
  return `${text}

## Which file to get

- **Arch, CachyOS and most others:** the \`.AppImage\`. Make it executable (Properties → Permissions, or
  \`chmod +x\`) and open it.
- **Ubuntu, Debian, Mint:** the \`.deb\`. **Fedora, openSUSE:** the \`.rpm\`.

Your lab stays where it is when you update. Make a backup first all the same.
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  process.stdout.write(
    releaseNotes(process.argv[2] || '', JSON.parse(read('package.json')).version, read('CHANGELOG.md')),
  );
}
