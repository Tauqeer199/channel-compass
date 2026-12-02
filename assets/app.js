{
const $ = id => document.getElementById(id);
const t = s => `<span dir="auto">${esc(s)}</span>`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n == null ? 'Hidden' : Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const safeImg = u => /^https:\/\/(yt\d\.ggpht\.com|i\.ytimg\.com|yt\d\.googleusercontent\.com)\//.test(u || '') ? u : '';
let last = null, timers = [];

try { const s = JSON.parse(localStorage.getItem('cc-form') || 'null'); if (s) ['url', 'goal', 'lang'].forEach(k => { if (s[k]) $(k).value = s[k]; }); } catch (e) {}
const q = new URLSearchParams(location.search).get('channel'); if (q) $('url').value = q;

function steps(on) {
  const li = [...document.querySelectorAll('#steps li')];
  li.forEach((x, i) => x.className = i < on ? 'done' : i === on ? 'on' : '');
}

function render(d) {
  const c = d.channel, s = d.stats, a = d.ai;
  const img = safeImg(c.thumb);
  $('chhead').innerHTML = `${img ? `<img src="${esc(img)}" alt="" width="72" height="72">` : ''}
    <div><h2 style="margin:0">${esc(c.title)}</h2><div class="hint">${t(a.channel_summary)}</div></div>`;
  $('tiles').innerHTML = [
    [fmt(c.subscribers), 'Subscribers'], [fmt(s.medianViews), 'Typical views per video'],
    [s.uploadsPerWeek, 'Uploads per week'], [s.daysSinceLastUpload ?? '–', 'Days since last upload'],
    [`${s.shorts.count} / ${s.longform.count}`, 'Shorts / long videos (last ' + s.count + ')'],
  ].map(([b, t]) => `<div class="tile"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  $('opp').innerHTML = `<p><b>Audience:</b> ${t(a.audience)}</p><p><b>Biggest opportunity:</b> ${t(a.biggest_opportunity)}</p>`;
  $('pat').innerHTML = a.patterns.map(p => `<li><b dir="auto">${esc(p.title)}</b>${t(p.detail)}</li>`).join('') +
    (a.avoid.length ? `<li><b>Do less of</b>${a.avoid.map(t).join(' · ')}</li>` : '');
  const max = Math.max(...s.top.map(v => v.score), 1);
  $('top').innerHTML = s.top.map(v => {
    const t = safeImg(v.thumb);
    return `<div class="vid">${t ? `<img src="${esc(t)}" alt="" loading="lazy">` : '<span></span>'}
      <div><a href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}" target="_blank" rel="noopener">${esc(v.title)}</a>
      <div class="meta">${fmt(v.views)} views · ${esc(v.score)}× typical${v.short ? ' · Short' : ''}</div>
      <div class="bar"><i style="width:${Math.min(100, v.score / max * 100).toFixed(0)}%"></i></div></div></div>`;
  }).join('');
  $('ideas').innerHTML = a.ideas.map((i, n) => `<article class="card idea">
    <div class="top"><h3 dir="auto">${n + 1}. ${esc(i.title)}</h3><span class="tag ${/high/i.test(i.potential) ? 'hi' : ''}">${esc(i.potential)}</span></div>
    <p><b>Hook:</b> ${t(i.hook)}</p><p><b>Why it fits:</b> ${t(i.why)}</p>
    <p><b>Format:</b> ${t(i.format)}</p><p><b>Thumbnail:</b> ${t(i.thumbnail)}</p>
    <p><b>Keywords:</b> ${esc((i.keywords || []).join(', '))}</p></article>`).join('');
  $('out').style.display = 'block';
  window.loadAd && loadAd('results');
  $('out').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

$('f').addEventListener('submit', async e => {
  e.preventDefault();
  const body = { url: $('url').value.trim(), goal: $('goal').value, lang: $('lang').value };
  try { localStorage.setItem('cc-form', JSON.stringify(body)); } catch (e) {}
  $('go').disabled = true; $('status').textContent = ''; $('out').style.display = 'none';
  $('loading').style.display = 'block'; window.loadAd && loadAd('loading');
  timers.forEach(clearTimeout); steps(0);
  timers = [setTimeout(() => steps(1), 1500), setTimeout(() => steps(2), 3500), setTimeout(() => steps(3), 7000)];
  try {
    const r = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({ error: 'The server sent an unexpected reply. Please try again.' }));
    if (!r.ok || d.error) throw new Error(d.error || 'Something went wrong.');
    last = d; steps(4); render(d);
  } catch (err) {
    $('status').innerHTML = `<span class="err">${esc(err.message)}</span>`;
  } finally {
    timers.forEach(clearTimeout); $('go').disabled = false; $('loading').style.display = 'none';
  }
});

$('copy').addEventListener('click', async () => {
  if (!last) return;
  const t = `Video ideas for ${last.channel.title}\n\n` + last.ai.ideas.map((i, n) =>
    `${n + 1}. ${i.title}\n   Hook: ${i.hook}\n   Why: ${i.why}\n   Format: ${i.format}\n   Thumbnail: ${i.thumbnail}\n   Keywords: ${(i.keywords || []).join(', ')}`).join('\n\n');
  try { await navigator.clipboard.writeText(t); $('copy').textContent = 'Copied'; } catch (e) { $('copy').textContent = 'Copy blocked'; }
  setTimeout(() => $('copy').textContent = 'Copy all ideas', 1800);
});

$('again').addEventListener('click', () => { $('out').style.display = 'none'; window.scrollTo(0, 0); $('url').focus(); });
}
