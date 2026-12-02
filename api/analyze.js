// Vercel serverless function: POST /api/analyze  { url, goal, lang }
// Needs env vars: YOUTUBE_API_KEY, GEMINI_API_KEY. Optional: GEMINI_MODEL.

const YT = 'https://www.googleapis.com/youtube/v3';
const cache = new Map();            // per-instance cache: channelId+goal+lang -> result
const hits = new Map();             // per-instance rate limit: ip -> [timestamps]
const CACHE_MS = 6 * 60 * 60 * 1000;
const LIMIT_PER_HOUR = Number(process.env.RATE_LIMIT_PER_HOUR || 8);

class UserError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

function parseChannelUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new UserError('Please paste a YouTube channel link.');
  if (/^@[\w.\-]+$/.test(s)) return { handle: s };
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new UserError('That does not look like a valid link.'); }
  if (!/(^|\.)youtube\.com$/i.test(u.hostname)) throw new UserError('Please paste a youtube.com channel link.');
  const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (!parts.length) throw new UserError('Please paste a channel link, not the YouTube homepage.');
  if (parts[0].startsWith('@')) return { handle: parts[0] };
  if (parts[0] === 'channel' && /^UC[\w-]{20,}$/.test(parts[1] || '')) return { id: parts[1] };
  if (parts[0] === 'user' && parts[1]) return { username: parts[1] };
  if (parts[0] === 'c' && parts[1]) return { custom: parts[1] };
  if (parts[0] === 'watch' || parts[0] === 'shorts') throw new UserError('That is a video link. Please paste the channel link (youtube.com/@name).');
  return { custom: parts[0] };
}

async function yt(path, params) {
  const q = new URLSearchParams({ ...params, key: process.env.YOUTUBE_API_KEY });
  const r = await fetch(`${YT}/${path}?${q}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const reason = j?.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded') throw new UserError('Our daily YouTube limit is used up. Please try again tomorrow.', 503);
    throw new Error(`YouTube API ${r.status}: ${j?.error?.message || 'error'}`);
  }
  return j;
}

async function resolveChannel(ref) {
  const part = 'snippet,statistics,contentDetails';
  let res;
  if (ref.id) res = await yt('channels', { part, id: ref.id });
  else if (ref.handle) res = await yt('channels', { part, forHandle: ref.handle });
  else if (ref.username) res = await yt('channels', { part, forUsername: ref.username });
  if (!res?.items?.length && (ref.custom || ref.username)) {
    // Try as a handle first (cheap), then search (100 quota units).
    res = await yt('channels', { part, forHandle: '@' + (ref.custom || ref.username) });
    if (!res?.items?.length) {
      const s = await yt('search', { part: 'snippet', type: 'channel', q: ref.custom || ref.username, maxResults: 1 });
      const id = s?.items?.[0]?.snippet?.channelId;
      if (id) res = await yt('channels', { part, id });
    }
  }
  const ch = res?.items?.[0];
  if (!ch) throw new UserError('We could not find that channel. Check the link and try again.', 404);
  return ch;
}

function isoToSeconds(iso) {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || [];
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

async function fetchVideos(ch) {
  const uploads = ch.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const pl = await yt('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 50 });
  const ids = (pl.items || []).map(i => i.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return [];
  const v = await yt('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: 50 });
  return (v.items || []).map(x => ({
    id: x.id,
    title: x.snippet?.title || '',
    published: x.snippet?.publishedAt || '',
    views: +(x.statistics?.viewCount || 0),
    likes: +(x.statistics?.likeCount || 0),
    comments: +(x.statistics?.commentCount || 0),
    seconds: isoToSeconds(x.contentDetails?.duration),
    thumb: x.snippet?.thumbnails?.medium?.url || x.snippet?.thumbnails?.default?.url || '',
  }));
}

function computeStats(videos) {
  const now = Date.now();
  const med = median(videos.map(v => v.views));
  const withScore = videos.map(v => ({ ...v, short: v.seconds > 0 && v.seconds <= 180, score: med ? +(v.views / med).toFixed(2) : 0 }));
  const shorts = withScore.filter(v => v.short), longs = withScore.filter(v => !v.short);
  const dates = videos.map(v => Date.parse(v.published)).filter(Boolean).sort((a, b) => b - a);
  const spanDays = dates.length > 1 ? (dates[0] - dates[dates.length - 1]) / 864e5 : 0;
  const perWeek = spanDays ? +((dates.length - 1) / spanDays * 7).toFixed(1) : 0;
  const sorted = [...withScore].sort((a, b) => b.score - a.score);
  return {
    count: videos.length,
    medianViews: Math.round(med),
    uploadsPerWeek: perWeek,
    daysSinceLastUpload: dates[0] ? Math.round((now - dates[0]) / 864e5) : null,
    shorts: { count: shorts.length, medianViews: Math.round(median(shorts.map(v => v.views))) },
    longform: { count: longs.length, medianViews: Math.round(median(longs.map(v => v.views))), medianMinutes: Math.round(median(longs.map(v => v.seconds)) / 60) },
    top: sorted.slice(0, 8),
    bottom: sorted.slice(-5).reverse(),
  };
}

function buildPrompt(ch, stats, videos, goal, lang) {
  const list = videos.slice(0, 50).map(v =>
    `- "${v.title}" | ${v.views} views | ${v.short ? 'Short' : Math.round(v.seconds / 60) + ' min'} | ${String(v.published).slice(0, 10)} | ${v.score}x median`).join('\n');
  return `You are a senior YouTube growth strategist. Analyze this channel's real data and suggest new video ideas.

CHANNEL: ${ch.snippet?.title}
DESCRIPTION: ${(ch.snippet?.description || '').slice(0, 600)}
SUBSCRIBERS: ${ch.statistics?.hiddenSubscriberCount ? 'hidden' : ch.statistics?.subscriberCount}
TOTAL VIDEOS: ${ch.statistics?.videoCount}
CREATOR GOAL: ${goal}
STATS (last ${stats.count} uploads): median ${stats.medianViews} views; ${stats.uploadsPerWeek} uploads/week; Shorts ${stats.shorts.count} (median ${stats.shorts.medianViews}); long-form ${stats.longform.count} (median ${stats.longform.medianViews}, ~${stats.longform.medianMinutes} min).

RECENT VIDEOS ("Nx median" = views compared with this channel's typical video):
${list}

Rules: base every pattern on the data above and cite it (titles or numbers). Do not invent statistics. Ideas must be new (not repeats of existing titles), specific, and realistic for this creator. Write all text values in ${lang}.

Return ONLY JSON:
{"channel_summary":"one sentence","audience":"one sentence on who watches","biggest_opportunity":"1-2 sentences",
"patterns":[{"title":"short","detail":"one sentence citing evidence"}],
"avoid":["1-3 short things that underperform, citing evidence"],
"ideas":[{"title":"click-worthy title under 70 chars","hook":"what happens in the first 10 seconds","why":"why it fits, citing the data","format":"Short or long-form, length, style","thumbnail":"short thumbnail concept","potential":"High|Medium|Experimental","keywords":["3-5 search terms"]}]}
Give 3-5 patterns and exactly 10 ideas, best first.`;
}

// Accepts the shapes Gemini sometimes returns: the object itself, an array around it,
// the object nested under one key, or keys in a different case / naming.
function normalizeAi(x) {
  if (Array.isArray(x)) {
    const obj = x.find(o => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).some(k => /idea/i.test(k)));
    x = obj || (x.every(o => o && o.title) ? { ideas: x } : x[0] || {});
  }
  if (!x || typeof x !== 'object') x = {};
  const findKey = (o, re) => Object.keys(o).find(k => re.test(k));
  if (!findKey(x, /idea/i)) {
    for (const v of Object.values(x)) if (v && typeof v === 'object' && !Array.isArray(v) && findKey(v, /idea/i)) { x = v; break; }
  }
  const get = re => { const k = findKey(x, re); return k ? x[k] : undefined; };
  const arr = v => Array.isArray(v) ? v : [];
  const str = v => typeof v === 'string' ? v : '';
  const ideas = arr(get(/idea/i)).filter(i => i && typeof i === 'object').map(i => {
    const g = re => { const k = Object.keys(i).find(k => re.test(k)); return k ? i[k] : ''; };
    const kw = g(/keyword|tag/i);
    return {
      title: str(g(/^title|video_?title/i)) || str(g(/title/i)),
      hook: str(g(/hook/i)), why: str(g(/why|reason/i)), format: str(g(/format/i)),
      thumbnail: str(g(/thumb/i)), potential: str(g(/potential|rating/i)) || 'Medium',
      keywords: Array.isArray(kw) ? kw.map(String) : str(kw).split(',').map(s => s.trim()).filter(Boolean),
    };
  }).filter(i => i.title);
  return {
    channel_summary: str(get(/summary/i)), audience: str(get(/audience/i)),
    biggest_opportunity: str(get(/opportunit/i)),
    patterns: arr(get(/pattern/i)).map(p => typeof p === 'string' ? { title: p, detail: '' } : { title: str(p.title), detail: str(p.detail || p.description) }),
    avoid: arr(get(/avoid/i)).map(a => typeof a === 'string' ? a : str(a.title || a.detail)),
    ideas,
  };
}

// Parse JSON even when wrapped in code fences, prefixed with text, or with trailing junk.
function parseLoose(text) {
  const t = String(text || '').replace(/^\s*```(json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch {}
  const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return undefined;
}

async function gemini(prompt) {
  const deadline = Date.now() + 52000;
  const models = [process.env.GEMINI_MODEL, 'gemini-flash-lite-latest', 'gemini-flash-lite-latest', 'gemini-flash-latest'].filter(Boolean);
  let lastErr;
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 8000) break;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(left - 3000, 35000));
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      signal: ctrl.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.7, maxOutputTokens: 8192 },
      }),
    });
    } catch (e) {
      clearTimeout(timer);
      console.error('Gemini timeout/network', model, e.name);
      lastErr = new UserError('The AI took too long to answer. Please try again.', 504);
      continue;
    }
    clearTimeout(timer);
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const text = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      let parsed;
      parsed = parseLoose(text);
      if (parsed === undefined) { console.error('Gemini non-JSON', model, text.length, text.slice(-200)); lastErr = new UserError('The AI answer was incomplete. Please try again.', 502); continue; }
      const ai = normalizeAi(parsed);
      if (ai.ideas.length) return ai;
      console.error('Gemini empty ideas', model, text.slice(0, 500));
      lastErr = new Error('AI returned no ideas');
      continue;
    }
    lastErr = new Error(`Gemini ${model} ${r.status}: ${j?.error?.message || ''}`);
    if (r.status === 429) lastErr = new UserError('We are getting a lot of requests right now. Please try again in a few minutes.', 429);
  }
  throw lastErr;
}

function rateLimited(ip) {
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (arr.length >= LIMIT_PER_HOUR) return true;
  arr.push(now); hits.set(ip, arr); return false;
}

async function analyze({ url, goal = 'More views', lang = 'English' }) {
  const GOALS = ['More views', 'More subscribers', 'Longer watch time', 'Sponsorships and income'];
  const LANGS = ['English', 'Urdu', 'Hindi', 'Arabic', 'Spanish', 'Portuguese', 'Indonesian', 'Turkish'];
  if (!GOALS.includes(goal)) goal = GOALS[0];
  if (!LANGS.includes(lang)) lang = 'English';
  const ch = await resolveChannel(parseChannelUrl(url));
  const key = `${ch.id}|${goal}|${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return { ...hit.data, cached: true };
  const videos = await fetchVideos(ch);
  if (videos.length < 3) throw new UserError('This channel needs at least 3 public videos for a useful analysis.', 422);
  const stats = computeStats(videos);
  const scored = videos.map(v => ({ ...v, short: v.seconds > 0 && v.seconds <= 180, score: stats.medianViews ? +(v.views / stats.medianViews).toFixed(2) : 0 }));
  const ai = await gemini(buildPrompt(ch, stats, scored, goal, lang));
  const data = {
    channel: {
      id: ch.id,
      title: ch.snippet?.title,
      thumb: ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url || '',
      subscribers: ch.statistics?.hiddenSubscriberCount ? null : +(ch.statistics?.subscriberCount || 0),
      videoCount: +(ch.statistics?.videoCount || 0),
      totalViews: +(ch.statistics?.viewCount || 0),
    },
    stats: { ...stats, top: stats.top.map(({ id, title, views, score, short, thumb }) => ({ id, title, views, score, short, thumb })), bottom: stats.bottom.map(({ id, title, views, score }) => ({ id, title, views, score })) },
    ai: {
      channel_summary: String(ai.channel_summary || ''),
      audience: String(ai.audience || ''),
      biggest_opportunity: String(ai.biggest_opportunity || ''),
      patterns: (Array.isArray(ai.patterns) ? ai.patterns : []).slice(0, 6),
      avoid: (Array.isArray(ai.avoid) ? ai.avoid : []).slice(0, 4),
      ideas: (Array.isArray(ai.ideas) ? ai.ideas : []).slice(0, 10),
    },
  };
  cache.set(key, { t: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!process.env.YOUTUBE_API_KEY || !process.env.GEMINI_API_KEY)
    return res.status(500).json({ error: 'The site is not configured yet (missing API keys).' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) return res.status(429).json({ error: `You can run ${LIMIT_PER_HOUR} analyses per hour. Please try again later.` });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  try {
    return res.status(200).json(await analyze(body || {}));
  } catch (e) {
    if (e instanceof UserError) return res.status(e.status).json({ error: e.message });
    console.error(e);
    return res.status(500).json({ error: 'Something went wrong while analyzing. Please try again.' });
  }
}

module.exports = handler;
module.exports._test = { parseLoose, normalizeAi, parseChannelUrl, isoToSeconds, computeStats, analyze, cache, hits };
