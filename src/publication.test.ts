import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// No shipped file names unpublished working files or build-process terms.
//
// A sentence that points at a document the published tree does not contain
// dangles for a reader, so every file `git ls-files` lists is held to this,
// this file included. The terms are stored as sha256 digests, not spelled
// out, so this file carries none of them itself. Each line is read four ways,
// and every piece is hashed and looked up:
//
//   - tokens: lowercased, split into runs of letters, digits, `.`, `_` and `-`;
//     digit runs become "0" (so a numbered form matches whatever the number);
//     every token and every pair of tokens separated by one space. A
//     token followed by a digit, as in the SVG path command "M7 2h10", is one
//     half of a coordinate and is read only as part of a pair;
//   - the same, after adjacent string literals joined with `+` are read as the
//     one string they build;
//   - letter runs: the lowercased letters only, every run of one to three
//     consecutive words glued together, so a term cut into pieces
//     (`'ab' + 'cd'`, `['ab', 'cd'].join('-')`) is still that term;
//   - capitals: the same runs over words written in capitals only, prefixed
//     `caps:`, for a term that is an ordinary word in lower case.
//
// To add a term, hash its normalised form:
//
//   printf '%s' 'the-token' | sha256sum
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const BANNED = new Set([
  'c18edc685e15bef7fb49700ea5ac09ef374d4051438ed18609fef23fcc77abc0',
  '90a4f99394c8c56005aeb1321fd26bf846d9ba568902e6f07da8f2f0619cbcb6',
  'ff0e60717e82d8c912c193821efebd1ea47681ca1b647c10b733d1bf246ec8ac',
  '22c2a3755137d3855db905740872b5b57673166f657825f7b3b97046867d51e0',
  '40505168c2ce70ab9a9016293113a36a75cdcb2c7f2c8105852c42b9efa78831',
  '12680dc716b00eb0b8bfebcc6c0395eb6b06194c1566489d626dcd0b9a229a0c',
  'f283e68dff4d3abcc150ab36eef9d100ade31295a21f5118f85423f20c2588fb',
  '81df17de69f22bd37256291ce8e2cdf38b1cad94048aee026750955e18717381',
  'f6cb9096baeabb8ff6e62ee907fe8f0fef676aa5eea812e34f600e0986b5df47',
  'd7986100fd6376a77552421dcba3af248b95d8eded613f0130d621709a761ce5',
  '39af1188d0b37515a486ec33e3ed6bea835782fd67ef890207dcc09b14834de1',
  'a7bccd0decb02328c1133d994855f00b14afea2aedf4ab3d4e44d8af5ac92aa7',
  '0eac387649ed731c6fa3b9f92bee8919a01f0845013f7edd5c8f8ffb717bada5',
  '799f02616e46a722b325873dd7185ea9e77eea60e4df951823fbe5f40827b157',
  '36f53d1dc2cef12d6395319c3dd2b6e370a8747093e29b7d09ebdd52a0e6007d',
  'adb1e9cbe38e55509263ad2b45ce2eb141be23aaeb20ed42538462fdc59347f4',
  'e4223ed20d7ea5740a326e2b268ca6db91d041cf5194f577e393a8ba3b85d8e9',
  'c02c0b965e023abee808f2b548d8d5193a8b5229be6f3121a6f16e2d41a449b3',
  '4423cd76e1dad815bc2647396de87f280c96d69c5da5d112410f046dc3bf48fb',
  '7c794c9c7015761e6f17802c7cf81e47159849365c9925cd5fdabc3926a99fcd',
  'd474005de567226fba283b47888180b8157c5f38d3308b6f20a288b3599525ca',
  'a939fef25825302adac29c70793be44f6714b1bed82bd80d25ad40200ee49223',
  '3d19c32bc3e37c1ead03b586d1ab59d1166d0567dbc57c2d8d4cc67a5f69ddfd',
  '786c805ceb4d06e0a4db78b423f09795be8e23a25f41bbed9f4f944b5b2fb48f',
  '1dc455eb39e2845d0bc839accc5a45b9a9e02bb9ac99c6b9a4a068977489880e',
  '5ff5dae4e872c96ad8458168564878a372e8315f0e1ce996b7840da1f4a4b14d',
  '8f383ccddc6f17eb57a96c711523e4a8072d8e791b4a773ea0153e0d993d03e1',
  '013d426819a5cd93d518009f3053258614768e890d62662beab80f5602879d38',
  '09cf980b5ff304ac11b7f6d2c5c263da2a867425798ef5cc5d2ebcf55c4fcd23',
  'c857d09db23e6822e3600bc06ad8d58f92ed62bc8efd81c753f77048662cb97d',
  '779e76b27cc6a2bcea01197a0a76bc1b498339cd17c56aeb4334cf2a1becabd9',
  'acb1e81bee1e6d80c39b764f31d58753b518db16cf318b34c9767c29c24cbbb6',
  '2fcaa2b0b5e2203d3fe0921e4d0600e76ab74d862d1673006aa465015858bd4d',
  '4914cc1fb5aca484c512ae73e361c6d4677b4b2b6f694e81fdac090856d648a2',
  '1bd7b7a22095068166976d68ed15190d5b7bb26531f3fccf44e09918b8f31e91',
  '20855ce8590ce92d753c7ff78a3031943743f26ffc3126f9e5814e4c9068163f',
  'c032d87b14925f326903c890af27ecce48a1a8a8d1a5cede07ec2eeb7f020676',
  '6b936693140e7f2ced856f612e18d2167d274a9fa198fca45cd048f06a91a188',
]);

// Working files tracked beside the source that the published tree does not
// contain, by the digest of their lowercased path with digit runs as "0".
const NOT_SHIPPED = new Set([
  '22c2a3755137d3855db905740872b5b57673166f657825f7b3b97046867d51e0',
  '12680dc716b00eb0b8bfebcc6c0395eb6b06194c1566489d626dcd0b9a229a0c',
  'f6cb9096baeabb8ff6e62ee907fe8f0fef676aa5eea812e34f600e0986b5df47',
]);

const digests = new Map<string, string>();
const sha256 = (s: string) => {
  let d = digests.get(s);
  if (d === undefined) {
    d = createHash('sha256').update(s).digest('hex');
    digests.set(s, d);
  }
  return d;
};

const norm = (w: string) => w.replace(/^[._-]+|[._-]+$/g, '').replace(/[0-9]+/g, '0');

export function tokens(line: string): string[] {
  const lower = line.toLowerCase();
  const words = [...lower.matchAll(/(?<![a-z0-9._-])([a-z0-9._-]+)(?![a-z0-9._-]|[ ,]?[0-9])/g)]
    .map((m) => norm(m[1]!))
    .filter(Boolean);
  // Pairs only across one space: "step 3" is a pointer; "step: 3", "steps[0]"
  // and a table cell padded to a column ("step     3") are not.
  const pairs = [...lower.matchAll(/(?<![a-z0-9._-])([a-z0-9._-]+)(?= ([a-z0-9._-]+))/g)].map(
    (m) => `${norm(m[1]!)} ${norm(m[2]!)}`,
  );
  return [...words, ...pairs];
}

function runs(words: string[], prefix = ''): string[] {
  const out: string[] = [];
  for (let n = 1; n <= 3; n++) {
    for (let i = 0; i + n <= words.length; i++) out.push(prefix + words.slice(i, i + n).join('').toLowerCase());
  }
  return out;
}

export const letterRuns = (line: string) => runs(line.toLowerCase().match(/[a-z]+/g) ?? []);

// Consecutive words in capitals; a lower-case word between them breaks the run.
export function capitalRuns(line: string): string[] {
  const out: string[] = [];
  let group: string[] = [];
  for (const w of [...(line.match(/[A-Za-z]+/g) ?? []), '']) {
    if (w.length > 1 && w === w.toUpperCase()) group.push(w);
    else {
      out.push(...runs(group, 'caps:'));
      group = [];
    }
  }
  return out;
}

const joinLiterals = (line: string) => line.replace(/(["'`])\s*\+\s*(["'`])/g, '');

export const flaggedBy = (line: string, banned: Set<string>) =>
  [...tokens(line), ...tokens(joinLiterals(line)), ...letterRuns(line), ...capitalRuns(line)].some((t) =>
    banned.has(sha256(t)),
  );

export const flagged = (line: string) => flaggedBy(line, BANNED);

const shipped = (rel: string) => !NOT_SHIPPED.has(sha256(norm(rel.toLowerCase())));

// Without a git checkout (a source tarball), walk the tree and leave out what
// the project's own .gitignore leaves out: literal entries and `*.ext` globs.
function walked(): string[] {
  const rules = readFileSync(join(ROOT, '.gitignore'), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'));
  const names = new Set(rules.map((l) => l.replace(/^\/|\/$/g, '')).filter((l) => !l.includes('*')));
  const suffixes = rules.filter((l) => /^\*\.[^*]+$/.test(l)).map((l) => l.slice(1));
  const ignored = (name: string, rel: string) =>
    name === '.git' || names.has(name) || names.has(rel) || suffixes.some((s) => name.endsWith(s));
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(join(ROOT, rel))) {
      const p = rel ? `${rel}/${name}` : name;
      if (ignored(name, p)) continue;
      if (statSync(join(ROOT, p)).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  walk('');
  return out;
}

function listed(): string[] {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
    const rel = out.split('\0').filter(Boolean);
    if (rel.length > 0) return rel;
  } catch {
    // Not a checkout, or no git: fall through to the walk.
  }
  return walked();
}

// Relative paths of every shipped text file; binaries (a NUL byte) and
// anything that is not a regular file are skipped.
const files = listed()
  .filter(shipped)
  .filter((rel) => existsSync(join(ROOT, rel)) && statSync(join(ROOT, rel)).isFile())
  .filter((rel) => !readFileSync(join(ROOT, rel)).includes(0));

describe('the published tree', () => {
  it('scans the whole shipped tree, this file included', () => {
    expect(files).toContain('README.md');
    expect(files).toContain('package.json');
    expect(files).toContain('.gitignore');
    expect(files).toContain('.github/workflows/ci.yml');
    expect(files).toContain('scripts/mutation-check.ts');
    expect(files).toContain('src/publication.test.ts');
    expect(files.filter((f) => f.startsWith('src/')).length).toBeGreaterThan(20);
    expect(files.some((f) => /\.(png|jpg|mp4|webm)$/.test(f))).toBe(false);
  });

  it('the tokenizer catches numbered, paired, split and capitalised forms', () => {
    // Synthetic terms, so the fixtures show the mechanism and not the list.
    const local = new Set([
      sha256('zork-0'), // a numbered token
      sha256('quux 0'), // a whitespace pair
      sha256('q0'), // a letter and a number
      sha256('plughxyzzy'), // a letter run
      sha256('caps:frobnitz'), // a word that counts only in capitals
    ]);
    expect(flaggedBy('see [ZORK-24] for why', local)).toBe(true);
    expect(flaggedBy('see zork-7.', local)).toBe(true);
    expect(flaggedBy('see quux 14', local)).toBe(true);
    expect(flaggedBy('that quux: 58 checks', local)).toBe(false);
    expect(flaggedBy('set quux      31/31', local)).toBe(false);
    expect(flaggedBy('expect(quuxs[1]).toMatch(x)', local)).toBe(false);
    expect(flaggedBy('as Q3 says', local)).toBe(true);
    expect(flaggedBy("d: 'Q7 2h10a2 2 0 0 1 2 2'", local)).toBe(false);
    expect(flaggedBy("const a = 'PLU' + 'GH-XYZZY';", local)).toBe(true);
    expect(flaggedBy("const b = 'ZO' + 'RK-3';", local)).toBe(true);
    expect(flaggedBy("['plugh', 'xyzzy'].join('-')", local)).toBe(true);
    expect(flaggedBy('plugh, then xyzzy', local)).toBe(false);
    expect(flaggedBy("const c = 'FROB' + 'NITZ';", local)).toBe(true);
    expect(flaggedBy('the frobnitz is warm', local)).toBe(false);
    // The real list leaves ordinary prose alone.
    expect(flagged('sanad is a progressive web app; the intake in progress')).toBe(false);
    expect(flagged('run it twice, then run: 58 checks')).toBe(false);
    expect(flagged('a fresh, original build; a new context')).toBe(false);
    expect(flagged('M7 2h10a2 2 0 0 1 2 2v16')).toBe(false);
  });

  it('no shipped file carries a banned term', () => {
    const hits: string[] = [];
    for (const f of files) {
      readFileSync(join(ROOT, f), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          // The location only: echoing the line would print the term.
          if (flagged(line)) hits.push(`${f}:${i + 1}`);
        });
    }
    expect(hits, hits.join('\n')).toEqual([]);
  });

  it('no shipped file is named after the process that produced it', () => {
    expect(files.filter((n) => flagged(n) || /-r[0-9]-|\bb1-/.test(n))).toEqual([]);
  });

  it('package.json names the author, repository and homepage', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.author).toBeTruthy();
    expect(pkg.repository?.url).toMatch(/^git\+https:\/\/github\.com\/.+\/sanad\.git$/);
    expect(pkg.homepage).toMatch(/^https:\/\/github\.com\/.+\/sanad#readme$/);
  });

  it('the README does not bold a project name it cannot link', () => {
    expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).not.toMatch(/\*\*LLM Clinical Failure Gallery\*\*/);
  });

  // The account is a placeholder until publication. Every GitHub URL must name
  // the same one, so filling it in one place and not another fails here.
  it('the README and package.json name one GitHub account', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const accounts = [pkg.homepage, pkg.repository?.url, readme]
      .flatMap((text: string) => [...text.matchAll(/github\.com\/([^/\s)]+)\//g)].map((m) => m[1]));
    expect(readme).toMatch(/git clone https:\/\/github\.com\/[^/\s]+\/sanad\.git/);
    expect(readme).toMatch(/\[LLM Clinical Failure Gallery\]\(https:\/\/github\.com\/[^/\s]+\/failure-gallery\)/);
    expect(accounts.length).toBeGreaterThanOrEqual(4);
    expect(new Set(accounts).size).toBe(1);
  });

  it('CI fails on any npm audit finding', () => {
    expect(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')).toMatch(/npm audit --audit-level=low/);
  });

  // jsdom does not lay text out, so the wrap itself is measured in a real
  // browser by phone:check; this only keeps the one-token fix from being
  // dropped between browser runs.
  it('English summary heading labels are declared unbreakable', () => {
    const css = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');
    expect(/:is\(h2, h3\) > \.en-label \{[^}]*display: inline-block;/.exec(css)).not.toBeNull();
  });
});
