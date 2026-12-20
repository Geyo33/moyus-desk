// Release steps, run by .github/workflows/release.yml.
// Usage: node tools/release.mjs check-tag v1.2.3   the tag fits the version files and has release notes
//        node tools/release.mjs pack <dir>         copy the built installer to <dir> under its download name
//        node tools/release.mjs draft <dir>        check the signed installer in <dir>, then write latest.json and notes.md there
// Any problem stops with a message and exit code 1.
import { createHash, createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const DOWNLOADS = 'https://github.com/Geyo33/moyus-desk/releases/download';

/** The download's name. The installer's own name has a ’ and a space, which GitHub would change. @param {string} version */
export const installerName = (version) => `MoyusDesk_${version}_x64-setup.exe`;

/** @param {string} tag @param {string} version */
export function checkTag(tag, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`version ${version} is not plain 1.2.3: the app would ignore it`);
  if (tag !== `v${version}`) throw new Error(`tag ${tag} doesn't fit version ${version} in the files`);
}

/** The changelog text under `## <version>`. @param {string} version @param {string} changelog */
export function notesFor(version, changelog) {
  const section = changelog.replaceAll('\r\n', '\n').split(/^## /m).slice(1).find((s) => s.split('\n', 1)[0].trim() === version);
  const text = section?.slice(section.indexOf('\n') + 1).trim();
  if (!section?.includes('\n') || !text) throw new Error(`CHANGELOG.md has no notes under "## ${version}"`);
  return text;
}

/** What installed apps read to find the update. @param {{ version: string, sig: string, date: string }} p */
export function manifest({ version, sig, date }) {
  return {
    version,
    pub_date: date,
    platforms: { 'windows-x86_64': { signature: sig, url: `${DOWNLOADS}/v${version}/${installerName(version)}` } },
  };
}

/**
 * The checks an installed app makes, before anyone can download the update: a wrong key in the
 * workflow's secrets stops the release here.
 * The format is minisign's, in base64. Key: "Ed", key id (8 bytes), Ed25519 key. Signature: "ED", key id,
 * signature of the file's BLAKE2b hash; then a comment, and a signature of the first signature + comment.
 * @param {{ file: Buffer, sig: string, pubkey: string, version: string }} p
 */
export function verifyUpdate({ file, sig, pubkey, version }) {
  const lines = (/** @type {string} */ text) => Buffer.from(text, 'base64').toString('utf8').split(/\r?\n/);
  const key = Buffer.from(lines(pubkey)[1] ?? '', 'base64');
  const [, line = '', trusted = '', globalLine = ''] = lines(sig);
  const signed = Buffer.from(line, 'base64');
  if (key.length !== 42 || signed.length !== 74 || signed.toString('latin1', 0, 2) !== 'ED') throw new Error('the signature or the public key has an unknown format');
  if (!key.subarray(2, 10).equals(signed.subarray(2, 10))) throw new Error("the update was signed with another key than the app's public key");

  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: key.subarray(10).toString('base64url') } });
  const signature = signed.subarray(10);
  if (!verify(null, createHash('blake2b512').update(file).digest(), publicKey, signature)) throw new Error("the signature doesn't fit the installer");

  const comment = trusted.replace(/^trusted comment: /, '');
  if (!verify(null, Buffer.concat([signature, Buffer.from(comment)]), publicKey, Buffer.from(globalLine, 'base64'))) throw new Error("the signature's comment was changed");
  if (!comment.split('\t').includes(`version:${version}`)) throw new Error(`the signature isn't for version ${version} (sign with --app-version)`);
}

/** @param {string} file */
const read = (file) => fs.readFileSync(path.join(APP, file), 'utf8');
const conf = () => JSON.parse(read('src-tauri/tauri.conf.json'));
/** @param {string} version */
const notes = (version) => notesFor(version, read('../CHANGELOG.md'));

/** @type {Record<string, (arg: string) => void>} */
const COMMANDS = {
  'check-tag'(tag) {
    const { version } = conf();
    checkTag(tag, version);
    notes(version);
  },
  pack(dir) {
    const { version } = conf();
    const from = path.join(APP, 'src-tauri/target/release/bundle/nsis');
    const found = fs.readdirSync(from).filter((f) => f.endsWith(`_${version}_x64-setup.exe`));
    if (found.length !== 1) throw new Error(`expected one ${version} installer in ${from}, found ${found.length}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(from, found[0]), path.join(dir, installerName(version)));
  },
  draft(dir) {
    const { version, plugins } = conf();
    const installer = path.join(dir, installerName(version));
    const sig = fs.readFileSync(`${installer}.sig`, 'utf8').trim();
    verifyUpdate({ file: fs.readFileSync(installer), sig, pubkey: plugins.updater.pubkey, version });
    fs.writeFileSync(path.join(dir, 'latest.json'), `${JSON.stringify(manifest({ version, sig, date: new Date().toISOString() }), null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'notes.md'), `${notes(version)}\n`);
  },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, arg] = process.argv.slice(2);
  try {
    if (!Object.hasOwn(COMMANDS, name ?? '') || !arg) throw new Error('usage: release.mjs check-tag <tag> | pack <dir> | draft <dir>');
    COMMANDS[name](arg);
    console.log(`release ${name}: ok`);
  } catch (e) {
    console.error(`release: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
