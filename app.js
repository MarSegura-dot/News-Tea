'use strict';

// =====================================================
//  THE TEA — app.js
// =====================================================

// ── CONFIG ────────────────────────────────────────────
const FEEDS = {
  celebrity:     'https://people.com/feed/',
  entertainment: 'https://www.hollywoodreporter.com/feed/',
  tech:          'https://techcrunch.com/feed/',
  world:         'https://feeds.bbci.co.uk/news/world/rss.xml',
};

const FEED_FALLBACKS = {
  celebrity:     'https://www.usmagazine.com/feed/',
  entertainment: 'https://variety.com/feed/',
  tech:          'https://www.theverge.com/rss/index.xml',
  world:         'https://rss.cnn.com/rss/edition_world.rss',
};

const CAT_META = {
  celebrity:     { label: '💅 Celebrity',     emoji: '💅', badge: 'badge-celebrity',     grad: 'linear-gradient(135deg,#1f0a14,#380a22)' },
  entertainment: { label: '🎬 Entertainment', emoji: '🎬', badge: 'badge-entertainment', grad: 'linear-gradient(135deg,#1a0a2e,#290a42)' },
  tech:          { label: '💻 Tech',           emoji: '💻', badge: 'badge-tech',          grad: 'linear-gradient(135deg,#001c2e,#002e46)' },
  world:         { label: '🌍 World',          emoji: '🌍', badge: 'badge-world',         grad: 'linear-gradient(135deg,#201c00,#38300a)' },
};

const RSS2JSON   = 'https://api.rss2json.com/v1/api.json?rss_url=';
const CORS_PROXY = 'https://corsproxy.io/?';
const REFRESH_MS = 10 * 60 * 1000;

// ── GOSSIP TEMPLATES ─────────────────────────────────
const INTROS = [
  "Girl, you won't BELIEVE this —",
  "Okay so apparently",
  "Wait, hold on. WHAT?! So",
  "Not me absolutely spiraling because",
  "Bestie, buckle up —",
  "I'm screaming, crying, throwing up because apparently",
  "The tea is PIPING HOT today, darlings:",
  "Miss ma'am, did you hear that",
  "Sis, I literally cannot right now because",
  "Okay everyone needs to stay CALM because",
  "No but WHY is nobody talking about how",
  "Drop everything — the chaos is that",
  "Honey, I just found out that",
  "This is not a drill — apparently",
  "I am LOSING my mind because",
  "Spilling your afternoon tea:",
  "The drama department has an announcement —",
  "Oh sweetie, you are going to GASP because",
];

const OUTROS = [
  "The absolute AUDACITY.",
  "I am living for this drama.",
  "I need to sit down right now.",
  "We are processing this together.",
  "The internet is not ready.",
  "Period. Full stop. Done.",
  "And that is the tea, sis.",
  "I literally cannot make this up.",
  "Main character behavior.",
  "We love to see it. Or do we?",
  "Iconic, chaotic, unhinged. I love it.",
  "The girls are not okay.",
  "This is giving me everything.",
  "Someone call the drama department.",
  "No notes from me. None.",
  "Sending thoughts and prayers to everyone affected.",
  "The gag is that nobody saw this coming.",
];

function gossipify(headline) {
  const intro = INTROS[Math.floor(Math.random() * INTROS.length)];
  const outro = OUTROS[Math.floor(Math.random() * OUTROS.length)];
  const h = headline.replace(/[.!?]+$/, '').trim();
  return `${intro} ${h}. ${outro}`;
}

// ── STATE ─────────────────────────────────────────────
let currentCategory  = 'celebrity';
let articles         = [];
let synth            = window.speechSynthesis;
let voices           = [];
let currentUtterance = null;
let isPlaying        = false;
let playQueueIndex   = -1;
let refreshTimer     = null;
let wordSpanList     = [];

// ── DOM REFS ──────────────────────────────────────────
const newsGrid      = document.getElementById('newsGrid');
const playBtn       = document.getElementById('playBtn');
const stopBtn       = document.getElementById('stopBtn');
const speedRange    = document.getElementById('speedRange');
const speedVal      = document.getElementById('speedVal');
const voiceSelect   = document.getElementById('voiceSelect');
const speechDisplay = document.getElementById('speechDisplay');
const speechText    = document.getElementById('speechText');
const teaCup        = document.getElementById('teaCup');
const toastContainer= document.getElementById('toastContainer');
const spillBtn      = document.getElementById('spillBtn');
const tabs          = document.querySelectorAll('.tab');

// ── VOICE LOADING ─────────────────────────────────────
function loadVoices() {
  voices = synth.getVoices();
  if (!voices.length) return;

  const FEMALE_HINTS = ['female','woman','zira','samantha','victoria','karen','moira','susan','fiona','tessa','allison','ava','siri','cortana','google uk english female','google us english'];
  const female = voices.filter(v => FEMALE_HINTS.some(k => v.name.toLowerCase().includes(k)));
  const sorted = female.length ? [...female, ...voices.filter(v => !female.includes(v))] : voices;

  voiceSelect.innerHTML = '';
  sorted.forEach(v => {
    const opt = document.createElement('option');
    opt.value = voices.indexOf(v);
    opt.textContent = `${v.name} (${v.lang})`;
    voiceSelect.appendChild(opt);
  });
}

synth.onvoiceschanged = loadVoices;
loadVoices();

function getVoice() {
  return voices[parseInt(voiceSelect.value)] || null;
}

// ── TIME AGO ──────────────────────────────────────────
function timeAgo(str) {
  if (!str) return '';
  const d = new Date(str);
  if (isNaN(d)) return '';
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60)  return 'just now';
  if (s < 3600) return `${Math.floor(s/60)}m ago`;
  if (s < 86400) return `${Math.floor(s/3600)}h ago`;
  return `${Math.floor(s/86400)}d ago`;
}

// ── IMAGE EXTRACTION ──────────────────────────────────
function extractImage(item) {
  if (item.thumbnail && item.thumbnail.length > 10 && !/1x1/.test(item.thumbnail)) return item.thumbnail;
  if (item.enclosure?.link) return item.enclosure.link;
  if (item.description) {
    const m = item.description.match(/<img[^>]+src=["']([^"']{10,})["']/i);
    if (m) return m[1];
  }
  return null;
}

function extractDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// ── FETCH NEWS ────────────────────────────────────────
async function fetchNews(category) {
  showLoading();

  try {
    const data = await fetchViaRSS2JSON(FEEDS[category]);
    processData(data, category);
  } catch {
    try {
      const data = await fetchViaRSS2JSON(FEED_FALLBACKS[category]);
      processData(data, category);
    } catch {
      try {
        const data = await fetchViaCORSProxy(FEEDS[category], category);
        processData(data, category);
      } catch {
        showError(category);
        return;
      }
    }
  }
}

async function fetchViaRSS2JSON(feedUrl) {
  const res = await fetch(`${RSS2JSON}${encodeURIComponent(feedUrl)}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(json.message || 'RSS2JSON error');
  return json;
}

async function fetchViaCORSProxy(feedUrl, category) {
  const res = await fetch(`${CORS_PROXY}${encodeURIComponent(feedUrl)}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  return parseXML(text, feedUrl, category);
}

function parseXML(xml, feedUrl, category) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const chan = doc.querySelector('channel');
  const feedTitle = chan?.querySelector(':scope > title')?.textContent || extractDomain(feedUrl);
  const items = [...doc.querySelectorAll('item')].map(el => {
    const mediaUrl = el.querySelector('content')?.getAttribute('url')
                  || el.querySelector('thumbnail')?.getAttribute('url')
                  || el.querySelector('enclosure[type^="image"]')?.getAttribute('url')
                  || null;
    return {
      title:       el.querySelector('title')?.textContent?.trim() || '',
      link:        el.querySelector('link')?.textContent?.trim() || '',
      description: el.querySelector('description')?.textContent || '',
      pubDate:     el.querySelector('pubDate')?.textContent || '',
      thumbnail:   mediaUrl,
      enclosure:   { link: el.querySelector('enclosure')?.getAttribute('url') || '' },
    };
  });
  return { status: 'ok', feed: { title: feedTitle }, items };
}

function processData(data, category) {
  articles = data.items.slice(0, 16).map((item, i) => ({
    id:       i,
    title:    item.title || 'Untitled',
    link:     item.link  || '#',
    pubDate:  item.pubDate,
    image:    extractImage(item),
    source:   data.feed?.title || extractDomain(item.link),
    category,
  }));
  renderArticles(articles);
  showToast('New tea just dropped ☕');
}

// ── RENDER ────────────────────────────────────────────
function showLoading() {
  stopSpeaking();
  newsGrid.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'placeholder-state';
  el.innerHTML = '<div class="spinner"></div><p>Fetching the hottest tea… ☕</p>';
  newsGrid.appendChild(el);
}

function showError(category) {
  newsGrid.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'error-state';
  el.innerHTML = `
    <div style="font-size:3rem">😭</div>
    <p>The tea spilled everywhere… couldn't load this category.</p>
    <button class="retry-btn" id="retryBtn">Try Again ✨</button>
  `;
  newsGrid.appendChild(el);
  document.getElementById('retryBtn').addEventListener('click', () => fetchNews(category));
}

function renderArticles(items) {
  newsGrid.innerHTML = '';
  if (!items.length) {
    showError(currentCategory);
    return;
  }

  const meta = CAT_META[currentCategory];

  items.forEach((art, idx) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-wrapper';
    wrapper.dataset.index = idx;

    const card = document.createElement('div');
    card.className = 'news-card';

    // Image
    if (art.image) {
      card.innerHTML = `<img class="card-thumb" src="${art.image}" alt=""
        onerror="this.outerHTML='<div class=\\"card-thumb-ph\\" style=\\"background:${meta.grad}\\">${meta.emoji}</div>'">`
    } else {
      card.innerHTML = `<div class="card-thumb-ph" style="background:${meta.grad}">${meta.emoji}</div>`;
    }

    // Body
    const body = document.createElement('div');
    body.className = 'card-body';
    body.innerHTML = `
      <div class="card-meta">
        <span class="card-badge ${meta.badge}">${meta.label}</span>
        <span class="card-src">${escHtml(art.source)}</span>
        <span class="card-time">${timeAgo(art.pubDate)}</span>
      </div>
      <h2 class="card-headline">${escHtml(art.title)}</h2>
      <div class="card-actions">
        <button class="card-play-btn" data-idx="${idx}">▶ Spill</button>
        <a class="card-read-link" href="${art.link}" target="_blank" rel="noopener noreferrer">Read more →</a>
      </div>
    `;

    card.appendChild(body);
    wrapper.appendChild(card);
    newsGrid.appendChild(wrapper);

    // Events
    body.querySelector('.card-play-btn').addEventListener('click', e => {
      e.stopPropagation();
      speakArticle(idx);
    });
    card.addEventListener('click', () => window.open(art.link, '_blank', 'noopener'));
  });
}

function escHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

// ── SPEECH ────────────────────────────────────────────
function speakText(text, { onEnd } = {}) {
  synth.cancel();

  const gossip = gossipify(text);
  currentUtterance = new SpeechSynthesisUtterance(gossip);
  currentUtterance.rate  = parseFloat(speedRange.value);
  currentUtterance.pitch = 1.1;
  const voice = getVoice();
  if (voice) currentUtterance.voice = voice;

  // Build karaoke spans
  const words = gossip.split(/\s+/);
  speechText.innerHTML = words.map((w, i) => `<span class="word" data-i="${i}">${w}</span>`).join(' ');
  wordSpanList = [...speechText.querySelectorAll('.word')];
  speechDisplay.style.display = 'block';

  // Accumulate char offsets for each word
  let charPos = 0;
  const offsets = words.map(w => { const s = charPos; charPos += w.length + 1; return s; });

  currentUtterance.addEventListener('boundary', e => {
    if (e.name !== 'word') return;
    wordSpanList.forEach(s => s.classList.remove('active'));
    for (let i = offsets.length - 1; i >= 0; i--) {
      if (e.charIndex >= offsets[i]) {
        wordSpanList[i]?.classList.add('active');
        break;
      }
    }
  });

  currentUtterance.addEventListener('end', () => {
    wordSpanList.forEach(s => s.classList.remove('active'));
    if (!isPlaying) return;           // stopped externally
    if (onEnd) { onEnd(); }
    else       { setPlaying(false); }
  });

  currentUtterance.addEventListener('error', () => setPlaying(false));

  synth.speak(currentUtterance);
  setPlaying(true);
}

function speakArticle(idx) {
  const art = articles[idx];
  if (!art) return;

  // Update card highlights
  document.querySelectorAll('.card-wrapper').forEach(w => w.classList.remove('playing'));
  const wrapper = newsGrid.querySelector(`.card-wrapper[data-index="${idx}"]`);
  wrapper?.classList.add('playing');

  speakText(art.title, {
    onEnd: () => {
      wrapper?.classList.remove('playing');
      setPlaying(false);
    }
  });
}

function playAll() {
  if (!articles.length) return;
  isPlaying = true;
  playQueueIndex = 0;
  advanceQueue();
}

function advanceQueue() {
  if (!isPlaying || playQueueIndex >= articles.length) {
    setPlaying(false);
    return;
  }

  const idx = playQueueIndex;
  const art = articles[idx];

  document.querySelectorAll('.card-wrapper').forEach(w => w.classList.remove('playing'));
  const wrapper = newsGrid.querySelector(`.card-wrapper[data-index="${idx}"]`);
  wrapper?.classList.add('playing');
  wrapper?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  synth.cancel();
  const gossip = gossipify(art.title);
  currentUtterance = new SpeechSynthesisUtterance(gossip);
  currentUtterance.rate  = parseFloat(speedRange.value);
  currentUtterance.pitch = 1.1;
  const voice = getVoice();
  if (voice) currentUtterance.voice = voice;

  const words = gossip.split(/\s+/);
  speechText.innerHTML = words.map((w, i) => `<span class="word" data-i="${i}">${w}</span>`).join(' ');
  wordSpanList = [...speechText.querySelectorAll('.word')];
  speechDisplay.style.display = 'block';

  let charPos = 0;
  const offsets = words.map(w => { const s = charPos; charPos += w.length + 1; return s; });

  currentUtterance.addEventListener('boundary', e => {
    if (e.name !== 'word') return;
    wordSpanList.forEach(s => s.classList.remove('active'));
    for (let i = offsets.length - 1; i >= 0; i--) {
      if (e.charIndex >= offsets[i]) { wordSpanList[i]?.classList.add('active'); break; }
    }
  });

  currentUtterance.addEventListener('end', () => {
    if (!isPlaying) return;
    wrapper?.classList.remove('playing');
    wordSpanList.forEach(s => s.classList.remove('active'));
    playQueueIndex++;
    setTimeout(advanceQueue, 400);
  });

  currentUtterance.addEventListener('error', () => { if (isPlaying) { playQueueIndex++; setTimeout(advanceQueue, 400); } });

  setPlaying(true);
  synth.speak(currentUtterance);
}

function stopSpeaking() {
  synth.cancel();
  isPlaying = false;
  playQueueIndex = -1;
  document.querySelectorAll('.card-wrapper').forEach(w => w.classList.remove('playing'));
  speechDisplay.style.display = 'none';
  speechText.innerHTML = '';
  wordSpanList = [];
  setPlaying(false);
}

function setPlaying(val) {
  isPlaying = val;
  teaCup.classList.toggle('bouncing', val);
  stopBtn.disabled = !val;
  playBtn.textContent = val ? '⏸ Playing…' : '▶ Play All';
  if (!val) speechDisplay.style.display = 'none';
}

// ── SPILL ─────────────────────────────────────────────
function spillRandom() {
  if (!articles.length) { showToast('No tea loaded yet! ☕'); return; }
  const idx = Math.floor(Math.random() * articles.length);
  speakArticle(idx);
  newsGrid.querySelector(`.card-wrapper[data-index="${idx}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ── TOAST ─────────────────────────────────────────────
function showToast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  toastContainer.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    t.addEventListener('animationend', () => t.remove());
  }, 3400);
}

// ── PARTICLES ─────────────────────────────────────────
function initParticles() {
  const canvas = document.getElementById('particles-canvas');
  const ctx    = canvas.getContext('2d');
  const colors = ['#ff2d78','#9b30ff','#ffd700','#00f5ff','#ffffff'];
  let pts = [];

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  function mkPt() {
    return {
      x:   Math.random() * canvas.width,
      y:   Math.random() * canvas.height,
      r:   Math.random() * 1.6 + 0.3,
      vx:  (Math.random() - 0.5) * 0.25,
      vy:  -(Math.random() * 0.45 + 0.07),
      a:   Math.random(),
      tw:  Math.random() * Math.PI * 2,
      ts:  Math.random() * 0.03 + 0.008,
      c:   colors[Math.floor(Math.random() * colors.length)],
      star: Math.random() > 0.6,
    };
  }

  for (let i = 0; i < 90; i++) pts.push(mkPt());

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pts.forEach(p => {
      p.tw += p.ts;
      p.x  += p.vx;
      p.y  += p.vy;
      if (p.y < -8) { p.y = canvas.height + 8; p.x = Math.random() * canvas.width; }
      if (p.x < -8) p.x = canvas.width + 8;
      if (p.x > canvas.width + 8) p.x = -8;

      const alpha = p.a * (0.45 + 0.55 * Math.sin(p.tw));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle   = p.c;

      if (p.star && p.r > 0.9) {
        // 4-point star
        const s = p.r * 2.2;
        ctx.fillRect(p.x - s * 0.12, p.y - s, s * 0.24, s * 2);
        ctx.fillRect(p.x - s,        p.y - s * 0.12, s * 2, s * 0.24);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    requestAnimationFrame(draw);
  }
  draw();
}

// ── AUTO-REFRESH ──────────────────────────────────────
function startRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => fetchNews(currentCategory), REFRESH_MS);
}

// ── EVENTS ────────────────────────────────────────────
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected','false'); });
    tab.classList.add('active');
    tab.setAttribute('aria-selected','true');
    currentCategory = tab.dataset.category;
    stopSpeaking();
    fetchNews(currentCategory);
    startRefresh();
  });
});

playBtn.addEventListener('click', () => {
  if (isPlaying) stopSpeaking();
  else playAll();
});

stopBtn.addEventListener('click', stopSpeaking);

speedRange.addEventListener('input', () => {
  speedVal.textContent = parseFloat(speedRange.value).toFixed(1) + '×';
  if (currentUtterance) currentUtterance.rate = parseFloat(speedRange.value);
});

spillBtn.addEventListener('click', spillRandom);
teaCup.addEventListener('click', () => { if (isPlaying) stopSpeaking(); else spillRandom(); });

// ── INIT ──────────────────────────────────────────────
initParticles();
fetchNews(currentCategory);
startRefresh();
