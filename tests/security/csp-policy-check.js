'use strict';
// CSP policy regression check for Phase C-1 + D.
// This validates the policies actually shipped in the HTML documents.
// Browser-level behavior is covered separately by the manual Chrome/Safari flow.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..', '..', 'contents');

function readPolicy(file) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const tag = html.match(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/i);
  if (!tag) throw new Error(file + ': CSP meta element not found');
  const content = tag[0].match(/\bcontent\s*=\s*(["'])(.*?)\1/i);
  if (!content) throw new Error(file + ': CSP content attribute not found');

  const directives = new Map();
  for (const raw of content[2].split(';')) {
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const name = parts.shift().toLowerCase();
    if (directives.has(name)) throw new Error(file + ': duplicate CSP directive: ' + name);
    directives.set(name, parts);
  }
  return directives;
}

function requireDirective(directives, file, name, expected) {
  const actual = directives.get(name);
  if (!actual) throw new Error(file + ': missing ' + name + ' directive');
  const sortedActual = [...actual].sort();
  const sortedExpected = [...expected].sort();
  if (JSON.stringify(sortedActual) !== JSON.stringify(sortedExpected)) {
    throw new Error(file + ': expected ' + name + ' ' + expected.join(' ') + ', got ' + actual.join(' '));
  }
}

const main = readPolicy('index.html');
requireDirective(main, 'index.html', 'script-src', ["'self'", "'wasm-unsafe-eval'"]);
requireDirective(main, 'index.html', 'style-src', ["'self'", "'unsafe-inline'"]);
requireDirective(main, 'index.html', 'worker-src', ["'self'"]);
requireDirective(main, 'index.html', 'frame-src', ["'none'"]);

const recovery = readPolicy('timelock-recover.html');
requireDirective(recovery, 'timelock-recover.html', 'script-src', ["'self'", "'wasm-unsafe-eval'"]);
requireDirective(recovery, 'timelock-recover.html', 'style-src', ["'self'", "'unsafe-inline'"]);

// KeeWeb (vendored single-file app) pins its inline <script>/<style> blocks
// by SHA-512 hash in its CSP. Verify the hashes listed in script-src /
// style-src exactly match the inline blocks actually present, so a stale
// or mistyped hash (which would silently break KeeWeb under CSP) or an
// unlisted inline block fails CI instead of only showing up in a browser.
function inlineBlocks(html) {
  // Sequential scan: once inside a script/style block, skip to its close
  // tag, so '<style>' etc. appearing inside JS strings are not counted.
  const blocks = { script: [], style: [] };
  const openRe = /<(script|style)\b([^>]*)>/gi;
  let m;
  while ((m = openRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const close = html.indexOf('</' + tag + '>', openRe.lastIndex);
    if (close < 0) throw new Error('keeweb/index.html: unclosed <' + tag + '> block');
    const body = html.slice(openRe.lastIndex, close);
    if (/\ssrc\s*=/i.test(m[2])) {
      throw new Error('keeweb/index.html: external <' + tag + ' src> is not covered by hash pinning');
    }
    blocks[tag].push(body);
    openRe.lastIndex = close + tag.length + 3;
  }
  return blocks;
}

function checkKeeWebHashes() {
  const file = 'keeweb/index.html';
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const directives = readPolicy(file);
  const blocks = inlineBlocks(html);
  for (const [tag, directive] of [['script', 'script-src'], ['style', 'style-src']]) {
    const sources = directives.get(directive);
    if (!sources) throw new Error(file + ': missing ' + directive + ' directive');
    if (sources.includes("'unsafe-inline'")) {
      throw new Error(file + ': ' + directive + " must pin hashes, not 'unsafe-inline'");
    }
    // Design: SHA-512 only. CSP hash sources are base64 digests
    // ('sha512-<base64>'), and the verification below computes the same
    // representation, so the two sides always compare like with like.
    // A hash source in any other algorithm (or a malformed base64
    // digest) is rejected outright instead of silently never matching.
    const listed = [];
    for (const s of sources) {
      const m = /^'sha(\d+)-([A-Za-z0-9+/]+={0,2})'$/.exec(s);
      if (!m) {
        if (/^'sha/.test(s)) {
          throw new Error(file + ': ' + directive + ' has a malformed hash source ' + s.slice(0, 24) + '...');
        }
        continue;
      }
      if (m[1] !== '512') {
        throw new Error(file + ': ' + directive + ' must use sha512 hashes only, found sha' + m[1]);
      }
      if (m[2].length !== 88 || Buffer.from(m[2], 'base64').length !== 64) {
        throw new Error(file + ': ' + directive + ' sha512 hash is not a 64-byte base64 digest');
      }
      listed.push('sha512-' + m[2]);
    }
    listed.sort();
    const actual = blocks[tag]
      .map((body) => 'sha512-' + crypto.createHash('sha512').update(body, 'utf8').digest('base64'))
      .sort();
    if (!actual.length) throw new Error(file + ': no inline <' + tag + '> blocks found');
    if (JSON.stringify(listed) !== JSON.stringify(actual)) {
      const missing = actual.filter((h) => !listed.includes(h));
      const extra = listed.filter((h) => !actual.includes(h));
      throw new Error(file + ': ' + directive + ' hash mismatch (' +
        blocks[tag].length + ' inline <' + tag + '> blocks, ' + listed.length + ' hashes listed' +
        (missing.length ? '; unlisted block hash ' + missing[0].slice(0, 24) + '...' : '') +
        (extra.length ? '; listed hash with no block ' + extra[0].slice(0, 24) + '...' : '') + ')');
    }
  }
  return blocks.script.length + ' script + ' + blocks.style.length + ' style blocks';
}

const keewebBlocks = checkKeeWebHashes();

console.log('CSP policy check: PASS (index C-1 + D; recovery external CSS allowed; KeeWeb inline hashes match ' + keewebBlocks + ')');
