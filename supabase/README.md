# Client account setup

1. In Supabase's SQL Editor, run `migrations/20261202000000_client_profiles.sql`. The migration grants authenticated users access only to their own profile through row-level security. Login email remains in Supabase Auth.
2. In Authentication settings, enable email sign-ups and magic links. Set the site URL to your production site and add `https://webworks-one.vercel.app/client.html` and `http://localhost:3000/client.html` to the allowed redirect URLs. Add any custom domain or preview URLs you use as well.
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the local `.env` and in Vercel's environment variables. Use only a publishable or legacy anon key, never a secret or service-role key: the public key is embedded in the browser bundle.
4. Run `npm run dev` locally. Restart it after editing `src/client.js` or `.env` to rebuild the client bundle. Deploy a new build to Vercel after setting its variables. The build outputs the static site to `dist`.

The sign-in link must be opened in the browser where it was requested. Supabase's email service has delivery and rate limits; configure custom SMTP as needed for production.
