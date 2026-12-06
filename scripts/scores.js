#!/usr/bin/env node
/*
  Measure a live site with Google Lighthouse (mobile) and print a "scores"
  block to paste into projects.js.

  Usage:
    npm run scores -- https://example.com

  Needs Chrome installed. Lighthouse is downloaded on first run via npx.
*/
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const url = process.argv[2];
if (!url) {
  console.error('Usage: npm run scores -- <url>');
  process.exit(1);
}

const out = path.join(os.tmpdir(), 'webworks-lighthouse-' + Date.now() + '.json');
console.log('Running Lighthouse (mobile) on ' + url + ' ...');
try {
  execFileSync('npx', [
    '--yes', 'lighthouse@12', url, '--quiet', '--output=json', '--output-path=' + out,
    '--chrome-flags=--headless=new',
    '--only-categories=performance,accessibility,best-practices,seo'
  ], { stdio: 'inherit', shell: process.platform === 'win32' });
} catch (e) {
  if (!fs.existsSync(out)) { console.error('Lighthouse failed.'); process.exit(1); }
}

const c = JSON.parse(fs.readFileSync(out, 'utf8')).categories;
fs.unlinkSync(out);
const s = k => Math.round(c[k].score * 100);
const month = new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' });

console.log('\nPaste into projects.js:\n');
console.log('    scores: { performance: ' + s('performance') + ', accessibility: ' + s('accessibility') +
  ', bestPractices: ' + s('best-practices') + ', seo: ' + s('seo') + ', measured: "' + month + '" },');
