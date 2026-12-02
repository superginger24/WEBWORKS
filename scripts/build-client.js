const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const env = dotenv.config({ path: path.join(root, '.env') });
if (env.error && env.error.code !== 'ENOENT') throw env.error;

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY before building the client login.');
}

const projectUrl = new URL(url);
if (projectUrl.protocol !== 'https:' || !projectUrl.hostname.endsWith('.supabase.co')) {
  throw new Error('SUPABASE_URL must be an HTTPS Supabase project URL.');
}

let publicKey = key.startsWith('sb_publishable_');
if (!publicKey && key.split('.').length === 3) {
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    publicKey = payload.role === 'anon';
  } catch (error) {
    throw new Error('SUPABASE_PUBLISHABLE_KEY is not a valid publishable or legacy anon key.', { cause: error });
  }
}
if (!publicKey) throw new Error('Only a Supabase publishable or legacy anon key can be included in the browser bundle.');

async function build() {
  const local = process.argv.includes('--local');
  const output = local ? root : path.join(root, 'dist');
  if (!local) {
    fs.mkdirSync(output, { recursive: true });
    for (const name of ['index.html', 'client.html', 'contact.html', 'process.html', 'redesign.html', 'why-custom.html', 'styles.css', 'projects.js']) {
      fs.copyFileSync(path.join(root, name), path.join(output, name));
    }
    for (const name of ['images', 'concepts']) {
      fs.cpSync(path.join(root, name), path.join(output, name), { recursive: true });
    }
  }
  await esbuild.build({
    entryPoints: [path.join(root, 'src', 'client.js')],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    outfile: path.join(output, 'client.bundle.js'),
    define: {
      SUPABASE_URL: JSON.stringify(projectUrl.origin),
      SUPABASE_PUBLISHABLE_KEY: JSON.stringify(key)
    }
  });
}

build().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
