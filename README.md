# Channel Compass

Paste a YouTube channel link → get the channel's stats, its outlier videos, and 10 video ideas based on its own data.

- Static pages (HTML/CSS/JS) + one serverless function: `api/analyze.js`
- Data: YouTube Data API v3 (free quota, ~10,000 units/day; one analysis uses about 3 units)
- AI: Google Gemini API (free tier; set a paid key later for more traffic)
- Hosting: Vercel free plan, no build step

## 1. Get two free API keys

**YouTube Data API key**
1. Go to https://console.cloud.google.com/ and create a project (e.g. "channel-compass").
2. APIs & Services → Library → search "YouTube Data API v3" → Enable.
3. APIs & Services → Credentials → Create credentials → API key. Copy it.
4. (Recommended) Edit the key → API restrictions → restrict to YouTube Data API v3.

**Gemini API key**
1. Go to https://aistudio.google.com/apikey → Create API key. Copy it.

## 2. Deploy on Vercel (free)
1. Put this folder in a GitHub repository (github.com → New repository → "uploading an existing file" → drag all files and folders in).
2. Go to https://vercel.com → sign up with GitHub → Add New → Project → import the repository.
3. Before clicking Deploy, open **Environment Variables** and add:
   - `YOUTUBE_API_KEY` = your YouTube key
   - `GEMINI_API_KEY` = your Gemini key
   - optional `GEMINI_MODEL` (default tries `gemini-flash-lite-latest`, then `gemini-flash-latest`)
   - optional `RATE_LIMIT_PER_HOUR` (default 8 analyses per visitor per hour)
4. Deploy. Your site is live at `https://<project-name>.vercel.app`.

If your project name is not `channelcompass`, replace `https://channelcompass.vercel.app` in `sitemap.xml`, `robots.txt` and the `<link rel="canonical">` tags (search and replace across files).

## 3. Turn on ads
Open `assets/ads.js` and paste each ad code from your ad network into a slot:
- `loading` – shown while the analysis runs
- `results` – between stats and ideas
- `sidebar` – bottom of guide pages

Commit the change on GitHub; Vercel redeploys automatically.
For Google AdSense (after you have your own domain and approval), also paste AdSense's line into `ads.txt` and add the AdSense `<script>` they give you to the `<head>` of each page.

Rules to keep your ad account safe: never ask visitors to click ads, don't place ads where they can be clicked by accident, and avoid pop-unders.

## 4. Add a domain later
Vercel → Project → Settings → Domains → add your domain and follow the DNS steps. Then update the URLs as in step 2.

## Editing pages
Pages are plain HTML and can be edited directly. They were generated from a small script; to add guide articles, copy an existing folder in `guides/` and edit its text, then add it to `sitemap.xml` and `guides/index.html`.
