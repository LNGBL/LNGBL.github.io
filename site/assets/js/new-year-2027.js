import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';

const SUPABASE_URL = 'https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ciwi3i81I-1-h-rtFF5Djw_ZPthKnRg';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const ANNOUNCEMENT_KEY = 'langblue-new-year-2027';
const ANNOUNCEMENT_END = new Date(2027, 0, 4, 23, 59, 59, 999);
const EFFECT_END = new Date(2027, 0, 7, 23, 59, 59, 999);
const ANNOUNCEMENT_START = new Date(2027, 0, 1, 0, 0, 0, 0);
const localNow = () => new Date();
const activeBetween = (start, end, now) => now >= start && now <= end;

function addSnow() {
  if (document.getElementById('lbNewYearSnow')) return;
  const layer = document.createElement('div');
  layer.id = 'lbNewYearSnow';
  layer.className = 'lb-new-year-snow';
  layer.setAttribute('aria-hidden', 'true');
  const count = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 34;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement('i');
    flake.className = 'lb-snowflake';
    flake.style.setProperty('--x', (Math.random() * 100).toFixed(2) + 'vw');
    flake.style.setProperty('--delay', (-Math.random() * 14).toFixed(2) + 's');
    flake.style.setProperty('--duration', (9 + Math.random() * 12).toFixed(2) + 's');
    flake.style.setProperty('--drift', (Math.random() * 90 - 45).toFixed(0) + 'px');
    flake.style.setProperty('--size', (2 + Math.random() * 4).toFixed(1) + 'px');
    layer.appendChild(flake);
  }
  document.body.appendChild(layer);
  document.body.dataset.newYear2027 = 'active';
}

function createAnnouncement() {
  if (document.getElementById('lbNewYearAnnouncement')) return;
  const overlay = document.createElement('div');
  overlay.id = 'lbNewYearAnnouncement';
  overlay.className = 'lb-new-year-overlay';
  overlay.innerHTML = `
    <section class="lb-new-year-dialog" role="dialog" aria-modal="true" aria-labelledby="lbNewYearTitle" aria-describedby="lbNewYearCopy">
      <div class="lb-new-year-stars" aria-hidden="true">✦ ✧ ❄ ✧ ✦</div>
      <p class="lb-new-year-eyebrow">LANGBLUE · NEW YEAR 2027</p>
      <h2 id="lbNewYearTitle">به نام آغازهای تازه</h2>
      <div id="lbNewYearCopy" class="lb-new-year-copy">
        <p>با فرارسیدن نخستین لحظات سال ۲۰۲۷، خانوادهٔ لنگ‌بلو سالی تازه را آغاز می‌کند؛ سالی که امیدواریم برای همهٔ همراهان، کاربران و اعضای این مجموعه، سرشار از فرصت‌های نو، پیشرفت و تجربه‌های ارزشمند باشد.</p>
        <p>سال گذشته، بخشی از مسیر شکل‌گیری و توسعهٔ لنگ‌بلو بود؛ مسیری که با همراهی شما معنا پیدا کرد و انگیزه‌ای شد برای ساختن تجربه‌ای بهتر، مطمئن‌تر و گسترده‌تر.</p>
        <p>در سال جدید، ما همچنان به مسیر خود ادامه خواهیم داد؛ با تمرکز بر توسعهٔ خدمات، بهبود زیرساخت‌ها، ارتقای امنیت و فراهم‌کردن تجربه‌ای شایسته‌تر برای کاربرانمان.</p>
        <p>ما باور داریم که هر آغاز تازه، فرصتی برای ساختن چیزی بهتر است.</p>
        <p>از اینکه بخشی از مسیر لنگ‌بلو هستید، سپاسگزاریم.</p>
      </div>
      <strong class="lb-new-year-signoff">به استقبال ۲۰۲۷؛ سالی برای ساختن، پیشرفت کردن و فراتر رفتن.</strong>
      <p class="lb-new-year-team">LANGBLUE TEAM ✦</p>
      <button type="button" class="lb-new-year-dismiss">ادامه در لنگ‌بلو</button>
    </section>`;
  document.body.appendChild(overlay);
  const close = async () => {
    const button = overlay.querySelector('button');
    button.disabled = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        const { error } = await supabase.from('user_announcement_dismissals')
          .insert({ user_id: session.user.id, announcement_key: ANNOUNCEMENT_KEY });
        if (error && error.code !== '23505') console.warn('Announcement dismissal could not be saved:', error.message);
      } else {
        localStorage.setItem(ANNOUNCEMENT_KEY, 'dismissed');
      }
    } catch (error) {
      console.warn('Announcement dismissal could not be saved:', error);
    }
    overlay.remove();
  };
  overlay.querySelector('button').addEventListener('click', close);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  overlay.querySelector('button').focus();
}

async function shouldShowAnnouncement() {
  const now = localNow();
  if (!activeBetween(ANNOUNCEMENT_START, ANNOUNCEMENT_END, now)) return false;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) {
      const { data, error } = await supabase.from('user_announcement_dismissals')
        .select('announcement_key')
        .eq('user_id', session.user.id)
        .eq('announcement_key', ANNOUNCEMENT_KEY)
        .maybeSingle();
      if (error) {
        console.warn('Announcement status unavailable:', error.message);
        return false;
      }
      return !data;
    }
    return localStorage.getItem(ANNOUNCEMENT_KEY) !== 'dismissed';
  } catch (error) {
    console.warn('Announcement status unavailable:', error);
    return false;
  }
}

async function startNewYearEvent() {
  const now = localNow();
  if (activeBetween(ANNOUNCEMENT_START, EFFECT_END, now)) {
    addSnow();
  } else {
    document.getElementById('lbNewYearSnow')?.remove();
    delete document.body.dataset.newYear2027;
  }
  if (await shouldShowAnnouncement()) createAnnouncement();
}
startNewYearEvent();
window.setInterval(startNewYearEvent, 60000);
