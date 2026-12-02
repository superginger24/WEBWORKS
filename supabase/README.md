# Client account setup

1. In Supabase's SQL Editor, run `migrations/20261202000000_client_profiles.sql`, then `migrations/20261202000001_signup_profiles.sql`. If the first migration is already applied, only run the second. Row-level security lets authenticated users access only their own profile; login email remains in Supabase Auth. The second migration saves profile details when a user signs up.
2. In Authentication settings, enable email sign-ups and **Confirm email**. Email confirmation must stay enabled to prevent unverified users from signing in. Set the site URL to your production site and add `https://webworks-one.vercel.app/client.html` and `http://localhost:3000/client.html` to the allowed redirect URLs. Add any custom domain or preview URLs you use as well.
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the local `.env` and in Vercel's environment variables. Use only a publishable or legacy anon key, never a secret or service-role key: the public key is embedded in the browser bundle.
4. Run `npm run dev` locally. Restart it after editing `src/client.js` or `.env` to rebuild the client bundle. Deploy a new build to Vercel after setting its variables. The build outputs the static site to `dist`.

Clients create their account on the site, then confirm their email before signing in. With PKCE, open the confirmation link in the browser used to sign up. Supabase's email service has delivery and rate limits; configure custom SMTP as needed for production.
