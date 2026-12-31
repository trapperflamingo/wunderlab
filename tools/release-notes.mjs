// Prints what CHANGELOG.md says about the app's version, for its page under
// Releases. Fails when nothing is written about it.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function releaseNotes(appVersion, changelog) {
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
  process.stdout.write(releaseNotes(JSON.parse(read('package.json')).version, read('CHANGELOG.md')));
}
