# Website traffic

On Vercel and the backend, set TRAFFIC_PROXY_SECRET to the same private random value of at least 48 characters. Generate it once with a password manager. Do not prefix it with NEXT_PUBLIC or reuse either token secret. Restart the API with the new environment and redeploy the public site and admin app. No key is needed in the admin app.

The Next.js proxy reads x-vercel-forwarded-for on Vercel. Other environments use a single loopback address for local tests. Before self-hosting the public site behind another proxy, adapt that branch to a trusted source of client IPs. Unverified browser forwarding headers are ignored. Production ingestion rejects missing signatures.

Super admins can open Overview and select 7 or 30 UTC days. Page views count visible path navigations, including refreshes. Unique IPs count distinct keyed IP fingerprints across the range. They are an approximation of audience size. Shared networks undercount people and changing IPs overcount them. Recent IPs show a short prefix of the fingerprint, last activity in UTC and page views in the range. The report refreshes every 30 seconds while visible.

The API stores daily aggregates for 90 days after last activity. Listing counters are cumulative and increase once per IP per listing per UTC day, including direct visits. Totals start when tracking is enabled. No historical views are inferred. The analytics collection contains no raw IP addresses, account IDs, query parameters or referrers. Rotating JWT_SECRET also rotates the analytics fingerprint.

For a local integration check, build all three projects and run test/admin-browser.cjs from the backend with TEST_PUBLIC_SITE=yes and the test replica set running. The check uses disposable records and local ports 3159 and 3161.
