import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';

const SUPABASE_URL = 'https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = (id) => document.getElementById(id);
const translations = {
  en: {
    subtitle:'Private conversations, built around respect.',backHome:'Back to community',title:'Messages',
    intro:'A quieter place for direct conversations. You decide which requests become conversations.',
    privateByDefault:'Private by default',signInTitle:'Sign in to open your messages',
    signInCopy:'Your conversations are available only to your LangBlue account.',signInLink:'Go to sign in',
    profileTitle:'Finish setting up your profile',profileCopy:'Create your LangBlue community profile before starting a conversation.',
    profileLink:'Open your profile',inboxLabel:'YOUR INBOX',inbox:'Inbox',findMember:'Find a member',
    searchPlaceholder:'Search username…',search:'Search',filterConversations:'Filter conversations',
    filterPlaceholder:'Filter conversations…',all:'All',requests:'Requests',archived:'Archived',
    loading:'Loading conversations…',chooseConversation:'Choose a conversation',
    chooseConversationCopy:'Select a conversation or find a member to send a message request.',
    requestTitle:'Message request',accept:'Accept',decline:'Decline',archive:'Archive',block:'Block',
    searchInConversation:'Search in this conversation',searchMessagesPlaceholder:'Search in this conversation…',
    clear:'Clear',selectConversation:'Select a conversation to view messages.',writeMessage:'Write a message',
    messagePlaceholder:'Write a thoughtful message…',messageHint:'Be respectful. You can report or block unwanted contact.',
    send:'Send',noConversations:'No conversations yet.',noRequests:'No message requests.',
    noMembers:'No matching members found.',searchMembersHint:'Search by username to start a request.',mutualFollowRequired:'You can start a message request after you follow each other.',
    requestIncoming:'This member would like to start a conversation. Accept only if you are comfortable.',
    requestOutgoing:'Your request has been sent. You can send one short introduction while it is pending.',
    accepted:'Conversation open',pending:'Request pending',declined:'Request declined',
    archivedStatus:'Archived',incoming:'Incoming request',outgoing:'Sent request',
    sendFirst:'Only one short introduction is allowed until the other member accepts.',
    blocked:'This conversation is unavailable because one member has blocked the other.',
    acceptedToast:'Request accepted. You can now exchange messages.',
    declinedToast:'Request declined.',sent:'Message sent.',archivedToast:'Conversation archived.',
    blockedToast:'Member blocked. New messages are now prevented.',
    report:'Report',newLabel:'New',
    reportPrompt:'Why are you reporting this message? (harassment, spam, threats, privacy, other)',
    reportDetails:'Optional details (max 500 characters)',reported:'Report submitted for review.',
    confirmBlock:'Block this member? They will not be able to send you new messages.',
    confirmDecline:'Decline this message request?',emptySearch:'Enter at least 2 characters.',
    noMatches:'No messages match this search.',loadError:'Could not load messages.',
    noProfile:'Your profile is not ready yet. Please complete it in the community first.',
    dailyLimit:'The message-request limit has been reached. Try again later.',
    sendFailed:'Message could not be sent. Please try again.',
    messageFrom:'Message from',you:'You',today:'Today',requestNotice:'You have a new message request.',
    archiveAction:'Conversation archived on this device view.'
  },
  fa: {
    subtitle:'گفتگوهای خصوصی بر پایه احترام.',backHome:'بازگشت به جامعه',title:'پیام‌ها',
    intro:'فضایی آرام‌تر برای گفتگوی مستقیم؛ شما تصمیم می‌گیرید کدام درخواست به گفتگو تبدیل شود.',
    privateByDefault:'حریم خصوصی در اولویت',signInTitle:'برای دیدن پیام‌ها وارد شوید',
    signInCopy:'گفتگوها فقط در دسترس حساب لنگ‌بلو شما هستند.',signInLink:'رفتن به صفحه ورود',
    profileTitle:'تکمیل نمایه کاربری',profileCopy:'پیش از شروع گفتگو، نمایه جامعه لنگ‌بلو را تکمیل کنید.',
    profileLink:'بازکردن نمایه',inboxLabel:'صندوق پیام‌ها',inbox:'پیام‌ها',findMember:'پیدا کردن کاربر',
    searchPlaceholder:'جست‌وجوی نام کاربری…',search:'جست‌وجو',filterConversations:'فیلتر گفتگوها',
    filterPlaceholder:'فیلتر گفتگوها…',all:'همه',requests:'درخواست‌ها',archived:'بایگانی',
    loading:'در حال بارگذاری گفتگوها…',chooseConversation:'یک گفتگو انتخاب کنید',
    chooseConversationCopy:'گفتگویی را انتخاب کنید یا برای ارسال درخواست، کاربری را پیدا کنید.',
    requestTitle:'درخواست گفتگو',accept:'پذیرفتن',decline:'رد کردن',archive:'بایگانی',block:'مسدودکردن',
    searchInConversation:'جست‌وجو در این گفتگو',searchMessagesPlaceholder:'جست‌وجو در گفتگو…',
    clear:'پاک‌کردن',selectConversation:'برای دیدن پیام‌ها یک گفتگو انتخاب کنید.',writeMessage:'نوشتن پیام',
    messagePlaceholder:'پیام خود را بنویسید…',messageHint:'با احترام گفتگو کنید؛ می‌توانید تماس ناخواسته را گزارش یا مسدود کنید.',
    send:'ارسال',noConversations:'هنوز گفتگویی ندارید.',noRequests:'درخواست پیامی وجود ندارد.',
    noMembers:'کاربری با این مشخصات پیدا نشد.',searchMembersHint:'برای شروع درخواست، نام کاربری را جست‌وجو کنید.',mutualFollowRequired:'پس از دنبال‌کردن متقابل یکدیگر می‌توانید درخواست گفتگو بفرستید.',
    requestIncoming:'این کاربر می‌خواهد گفتگو را آغاز کند. فقط در صورت تمایل درخواست را بپذیرید.',
    requestOutgoing:'درخواست شما ارسال شد. تا زمان پذیرش، فقط یک پیام معرفی کوتاه می‌توانید بفرستید.',
    accepted:'گفتگو فعال است',pending:'در انتظار پاسخ',declined:'درخواست رد شده',
    archivedStatus:'بایگانی‌شده',incoming:'درخواست دریافتی',outgoing:'درخواست ارسالی',
    sendFirst:'تا زمان پذیرش درخواست، فقط یک پیام معرفی کوتاه مجاز است.',
    blocked:'به دلیل مسدودشدن یکی از کاربران، این گفتگو در دسترس نیست.',
    acceptedToast:'درخواست پذیرفته شد. اکنون می‌توانید گفتگو کنید.',
    declinedToast:'درخواست رد شد.',sent:'پیام ارسال شد.',archivedToast:'گفتگو بایگانی شد.',
    blockedToast:'کاربر مسدود شد؛ ارسال پیام جدید متوقف شد.',
    report:'گزارش',newLabel:'جدید',
    reportPrompt:'دلیل گزارش پیام چیست؟ (آزار، هرزنامه، تهدید، حریم خصوصی، سایر)',
    reportDetails:'توضیحات اختیاری (حداکثر ۵۰۰ نویسه)',reported:'گزارش برای بررسی ثبت شد.',
    confirmBlock:'این کاربر مسدود شود؟ دیگر نمی‌تواند پیام جدیدی برای شما بفرستد.',
    confirmDecline:'این درخواست گفتگو رد شود؟',emptySearch:'حداقل دو نویسه وارد کنید.',
    noMatches:'پیامی با این عبارت پیدا نشد.',loadError:'بارگذاری پیام‌ها انجام نشد.',
    noProfile:'نمایه شما هنوز آماده نیست. ابتدا آن را در بخش جامعه تکمیل کنید.',
    dailyLimit:'محدودیت درخواست پیام امروز به پایان رسیده است. بعداً دوباره تلاش کنید.',
    sendFailed:'پیام ارسال نشد. دوباره تلاش کنید.',
    messageFrom:'پیام از',you:'شما',today:'امروز',requestNotice:'یک درخواست گفتگوی تازه دارید.',
    archiveAction:'گفتگو در نمای شما بایگانی شد.'
  },
  uz: {
    subtitle:'Hurmatga asoslangan shaxsiy suhbatlar.',backHome:'Hamjamiyatga qaytish',title:'Xabarlar',
    intro:'Shaxsiy suhbatlar uchun sokinroq joy. Qaysi so‘rov suhbatga aylanishini o‘zingiz hal qilasiz.',
    privateByDefault:'Maxfiylik birinchi o‘rinda',signInTitle:'Xabarlarni ko‘rish uchun kiring',
    signInCopy:'Suhbatlaringiz faqat LangBlue hisobingizda mavjud.',signInLink:'Kirish sahifasiga o‘tish',
    profileTitle:'Profilni yakunlang',profileCopy:'Suhbat boshlashdan oldin LangBlue hamjamiyat profilingizni yarating.',
    profileLink:'Profilni ochish',inboxLabel:'KIRUVCHI XABARLAR',inbox:'Xabarlar',findMember:'A’zoni topish',
    searchPlaceholder:'Foydalanuvchi nomi…',search:'Qidirish',filterConversations:'Suhbatlarni filtrlash',
    filterPlaceholder:'Suhbatlarni filtrlash…',all:'Hammasi',requests:'So‘rovlar',archived:'Arxiv',
    loading:'Suhbatlar yuklanmoqda…',chooseConversation:'Suhbatni tanlang',
    chooseConversationCopy:'Suhbatni tanlang yoki xabar so‘rovi yuborish uchun a’zo toping.',
    requestTitle:'Xabar so‘rovi',accept:'Qabul qilish',decline:'Rad etish',archive:'Arxivlash',block:'Bloklash',
    searchInConversation:'Suhbat ichidan qidirish',searchMessagesPlaceholder:'Suhbatdan qidirish…',
    clear:'Tozalash',selectConversation:'Xabarlarni ko‘rish uchun suhbatni tanlang.',writeMessage:'Xabar yozish',
    messagePlaceholder:'Xabaringizni yozing…',messageHint:'Hurmat bilan yozing. Keraksiz aloqani xabar qilishingiz yoki bloklashingiz mumkin.',
    send:'Yuborish',noConversations:'Hozircha suhbatlar yo‘q.',noRequests:'Xabar so‘rovlari yo‘q.',
    noMembers:'Mos a’zo topilmadi.',searchMembersHint:'So‘rov boshlash uchun foydalanuvchi nomini qidiring.',mutualFollowRequired:'Bir-biringizni kuzatganingizdan keyin suhbat so‘rovi yuborishingiz mumkin.',
    requestIncoming:'Bu a’zo suhbat boshlamoqchi. Faqat xohlasangiz qabul qiling.',
    requestOutgoing:'So‘rovingiz yuborildi. Qabul qilinmaguncha bitta qisqa tanishtiruv yuborishingiz mumkin.',
    accepted:'Suhbat ochiq',pending:'Javob kutilmoqda',declined:'So‘rov rad etildi',
    archivedStatus:'Arxivlangan',incoming:'Kiruvchi so‘rov',outgoing:'Yuborilgan so‘rov',
    sendFirst:'Qabul qilinmaguncha faqat bitta qisqa tanishtiruv xabari mumkin.',
    blocked:'A’zolardan biri bloklagani sababli bu suhbat mavjud emas.',
    acceptedToast:'So‘rov qabul qilindi. Endi yozishishingiz mumkin.',
    declinedToast:'So‘rov rad etildi.',sent:'Xabar yuborildi.',archivedToast:'Suhbat arxivlandi.',
    blockedToast:'A’zo bloklandi. Yangi xabarlar to‘xtatildi.',
    report:'Xabar qilish',newLabel:'Yangi',
    reportPrompt:'Xabarni nima sababdan xabar qilmoqchisiz? (bezorilik, spam, tahdid, maxfiylik, boshqa)',
    reportDetails:'Ixtiyoriy izoh (500 belgigacha)',reported:'Xabar tekshiruv uchun yuborildi.',
    confirmBlock:'Bu a’zoni bloklaysizmi? U sizga yangi xabar yubora olmaydi.',
    confirmDecline:'Bu xabar so‘rovini rad etasizmi?',emptySearch:'Kamida 2 ta belgi kiriting.',
    noMatches:'Bu so‘z bilan xabar topilmadi.',loadError:'Xabarlarni yuklab bo‘lmadi.',
    noProfile:'Profilingiz hali tayyor emas. Avval hamjamiyatda uni to‘ldiring.',
    dailyLimit:'Bugungi xabar so‘rovlari chegarasiga yetdingiz. Keyinroq urinib ko‘ring.',
    sendFailed:'Xabar yuborilmadi. Qayta urinib ko‘ring.',
    messageFrom:'Xabar muallifi',you:'Siz',today:'Bugun',requestNotice:'Yangi suhbat so‘rovi bor.',
    archiveAction:'Suhbat sizning ko‘rinishingizda arxivlandi.'
  }
};
const locale = (navigator.language || 'en').toLowerCase().startsWith('fa') ? 'fa'
  : (navigator.language || '').toLowerCase().startsWith('uz') ? 'uz' : 'en';
const t = (key) => translations[locale][key] || translations.en[key] || key;
let currentUser = null;
let currentProfile = null;
let conversations = [];
let selectedConversation = null;
let selectedMessages = [];
let memberCache = new Map();
let conversationStates = new Map();
let activeFilter = 'all';
let refreshTimer = null;
let loadingMessages = false;
let activeUserId = null;

function applyLanguage() {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(node => {
    node.textContent = t(node.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(node => {
    node.placeholder = t(node.dataset.i18nPlaceholder);
  });
}
function setStatus(message, isError = false) {
  const node = $('messagesStatus');
  node.textContent = message || '';
  node.classList.toggle('is-error', isError);
}
function formatTime(value) {
  if (!value) return '';
  try { return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : locale === 'uz' ? 'uz-UZ' : 'en-GB', {hour:'2-digit',minute:'2-digit'}).format(new Date(value)); }
  catch { return new Date(value).toLocaleTimeString(); }
}
function formatDay(value) {
  if (!value) return '';
  try { return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : locale === 'uz' ? 'uz-UZ' : 'en-GB', {month:'short',day:'numeric'}).format(new Date(value)); }
  catch { return ''; }
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function showPanel(id) {
  ['signedOutPanel','profileMissingPanel','messengerApp'].forEach(key => { $(key).hidden = key !== id; });
}
function getOtherId(conversation) {
  return conversation.user_low_id === currentUser.id ? conversation.user_high_id : conversation.user_low_id;
}
function isIncomingRequest(conversation) {
  return conversation.status === 'pending' && conversation.requested_by !== currentUser.id;
}
function isOutgoingRequest(conversation) {
  return conversation.status === 'pending' && conversation.requested_by === currentUser.id;
}
function statusLabel(conversation) {
  if (conversation.status === 'accepted') return t('accepted');
  if (conversation.status === 'declined') return t('declined');
  return isIncomingRequest(conversation) ? t('incoming') : t('outgoing');
}
function isArchived(conversation) {
  return Boolean(conversationStates.get(conversation.id)?.archived_at);
}
function latestMessageFor(conversationId) {
  return selectedMessages.find(message => message.conversation_id === conversationId) || null;
}
async function loadBlockedIds() {
  const {data,error} = await supabase.from('community_blocks').select('blocked_id').eq('blocker_id',currentUser.id);
  if (error) throw error;
  return new Set((data || []).map(row => row.blocked_id));
}
async function loadConversations() {
  if (!currentUser) return;
  const {data,error} = await supabase.from('community_direct_conversations')
    .select('id,user_low_id,user_high_id,requested_by,status,created_at,updated_at,accepted_at,last_message_at')
    .or('user_low_id.eq.'+currentUser.id+',user_high_id.eq.'+currentUser.id)
    .order('last_message_at',{ascending:false,nullsFirst:false})
    .limit(100);
  if (error) throw error;
  conversations = data || [];
  const otherIds = [...new Set(conversations.map(getOtherId))];
  if (!otherIds.length) {
    memberCache = new Map();
    conversationStates = new Map();
    renderConversationList();
    updateRequestCount();
    return;
  }
  const [profiles,states,recentMessages] = await Promise.all([
    supabase.from('community_profiles').select('id,username,display_name').in('id',otherIds),
    supabase.from('community_direct_conversation_state').select('conversation_id,user_id,last_read_at,archived_at,muted_until')
      .eq('user_id',currentUser.id).in('conversation_id',conversations.map(c=>c.id)),
    supabase.from('community_direct_messages').select('id,conversation_id,sender_id,body,created_at')
      .in('conversation_id',conversations.map(c=>c.id)).order('created_at',{ascending:false}).limit(300)
  ]);
  if (profiles.error) throw profiles.error;
  if (states.error) throw states.error;
  if (recentMessages.error) throw recentMessages.error;
  memberCache = new Map((profiles.data || []).map(profile=>[profile.id,profile]));
  conversationStates = new Map((states.data || []).map(state=>[state.conversation_id,state]));
  const latestByConversation = new Map();
  for (const message of recentMessages.data || []) {
    if (!latestByConversation.has(message.conversation_id)) latestByConversation.set(message.conversation_id,message);
  }
  conversations = conversations.map(conversation=>({...conversation,_lastMessage:latestByConversation.get(conversation.id)||null}));
  renderConversationList();
  updateRequestCount();
}
function updateRequestCount() {
  const count = conversations.filter(isIncomingRequest).length;
  $('requestCount').textContent = String(count);
  $('requestCount').hidden = count === 0;
}
function conversationPreview(conversation) {
  const last = conversation._lastMessage;
  if (last) return (last.sender_id===currentUser.id ? t('you')+': ' : '') + last.body;
  return statusLabel(conversation);
}
function renderConversationList() {
  const box = $('conversationList');
  box.replaceChildren();
  let rows = conversations.map(conversation=>{
    const profile = memberCache.get(getOtherId(conversation)) || {};
    return {...conversation,_profile:profile};
  });
  if (activeFilter === 'requests') rows=rows.filter(row=>row.status==='pending');
  if (activeFilter === 'archived') rows=rows.filter(isArchived);
  else rows=rows.filter(row=>!isArchived(row));
  const query=$('conversationFilter').value.trim().toLowerCase();
  if (query) rows=rows.filter(row=>{
    const name=(row._profile.display_name||'').toLowerCase();
    const username=(row._profile.username||'').toLowerCase();
    return name.includes(query)||username.includes(query)||(row._lastMessage?.body||'').toLowerCase().includes(query);
  });
  if (!rows.length) {
    box.append(element('p','messages-muted',activeFilter==='requests'?t('noRequests'):t('noConversations')));
    return;
  }
  for (const row of rows) {
    const button=element('button','conversation-item'+(selectedConversation?.id===row.id?' active':''));
    button.type='button';
    button.addEventListener('click',()=>void openConversation(row.id));
    const avatar=element('span','member-result-avatar',(row._profile.display_name||row._profile.username||'L').slice(0,1).toUpperCase());
    const copy=element('span','conversation-item-copy');
    const top=element('span','conversation-item-top');
    top.append(element('strong','',row._profile.display_name||row._profile.username||'LangBlue member'));
    top.append(element('time','',formatDay(row.last_message_at||row.created_at)));
    copy.append(top,element('span','conversation-preview',conversationPreview(row)));
    if (row.status!=='accepted') copy.append(element('span','conversation-badge',statusLabel(row)));
    const state=conversationStates.get(row.id);
    const unread=Boolean(row._lastMessage&&row._lastMessage.sender_id!==currentUser.id
      &&(!state?.last_read_at||new Date(row._lastMessage.created_at)>new Date(state.last_read_at)));
    if (unread) copy.append(element('span','conversation-badge','● '+t('newLabel')));
    button.append(avatar,copy);box.append(button);
  }
}
async function loadConversationMessages(conversationId) {
  const {data,error}=await supabase.from('community_direct_messages')
    .select('id,conversation_id,sender_id,body,created_at')
    .eq('conversation_id',conversationId).order('created_at',{ascending:false}).limit(150);
  if (error) throw error;
  return (data || []).reverse();
}
async function markConversationRead(conversationId) {
  const now=new Date().toISOString();
  const {error}=await supabase.from('community_direct_conversation_state')
    .upsert({conversation_id:conversationId,user_id:currentUser.id,last_read_at:now,updated_at:now},
      {onConflict:'conversation_id,user_id'});
  if (error) throw error;
  const old=conversationStates.get(conversationId)||{};
  conversationStates.set(conversationId,{...old,conversation_id:conversationId,user_id:currentUser.id,last_read_at:now});
}
function renderMessages() {
  const box=$('messageTimeline');
  box.replaceChildren();
  const query=$('messageSearch').value.trim().toLowerCase();
  const visible=selectedMessages.filter(message=>!query||message.body.toLowerCase().includes(query));
  if (!visible.length) {
    box.append(element('p','messages-muted',query?t('noMatches'):t('selectConversation')));
    return;
  }
  for (const message of visible) {
    const mine=message.sender_id===currentUser.id;
    const row=element('article','message-row'+(mine?' mine':''));
    const bubble=element('div','message-bubble',message.body);
    const meta=element('div','message-meta');
    meta.append(element('time','',formatTime(message.created_at)));
    if (!mine) {
      const report=element('button','message-report',t('report'));
      report.type='button';
      report.addEventListener('click',()=>void reportMessage(message));
      meta.append(report);
    }
    row.append(bubble,meta);box.append(row);
  }
  if (!query) box.scrollTop=box.scrollHeight;
}
function updateComposerState() {
  const conversation=selectedConversation;
  const accepted=conversation?.status==='accepted';
  const pendingOutgoing=conversation&&isOutgoingRequest(conversation);
  const canSend=accepted || (pendingOutgoing&&selectedMessages.length===0);
  $('messageBody').disabled=!canSend;
  $('sendMessage').disabled=!canSend;
  $('messageBody').placeholder=canSend?t('messagePlaceholder'):t('sendFirst');
  $('composerHint').textContent=accepted?t('messageHint'):pendingOutgoing?t('sendFirst'):'';
  $('requestNotice').hidden=!(conversation&&isIncomingRequest(conversation));
  if (conversation&&isIncomingRequest(conversation)) $('requestDescription').textContent=t('requestIncoming');
  else if (conversation&&isOutgoingRequest(conversation)) $('requestDescription').textContent=t('requestOutgoing');
  $('acceptRequest').hidden=!(conversation&&isIncomingRequest(conversation));
  $('declineRequest').hidden=!(conversation&&isIncomingRequest(conversation));
}
async function openConversation(id) {
  const conversation=conversations.find(row=>row.id===id);
  if (!conversation) return;
  selectedConversation=conversation;
  $('conversationEmpty').hidden=true;
  $('conversationView').hidden=false;
  const profile=memberCache.get(getOtherId(conversation))||{};
  $('conversationName').textContent=profile.display_name||profile.username||'LangBlue member';
  $('conversationHandle').textContent=profile.username?'@'+profile.username:'';
  $('conversationAvatar').textContent=(profile.display_name||profile.username||'L').slice(0,1).toUpperCase();
  $('conversationStatus').textContent=statusLabel(conversation);
  $('blockMember').disabled=false;
  $('archiveConversation').textContent=isArchived(conversation)?t('archivedStatus'):t('archive');
  $('messageSearch').value='';
  $('messageTimeline').replaceChildren(element('p','messages-muted',t('loading')));
  try {
    selectedMessages=await loadConversationMessages(id);
    await markConversationRead(id);
    conversation._lastMessage=selectedMessages[selectedMessages.length-1]||null;
    renderMessages();updateComposerState();renderConversationList();
  } catch(error) { setStatus(error.message||t('loadError'),true); }
}
async function searchMembers(event) {
  event?.preventDefault();
  const query=$('memberSearch').value.trim().replace(/^@/,'');
  const box=$('memberSearchResults');box.replaceChildren();
  if (query.length<2) {box.append(element('p','messages-muted',t('emptySearch')));return;}
  const {data,error}=await supabase.from('community_profiles')
    .select('id,username,display_name,profile_visibility').eq('profile_visibility','public')
    .ilike('username','%'+query+'%').neq('id',currentUser.id).order('username').limit(12);
  if (error) {setStatus(error.message,true);return;}
  const blocked=await loadBlockedIds();
  const rows=(data||[]).filter(row=>!blocked.has(row.id));
  if (!rows.length) {box.append(element('p','messages-muted',t('noMembers')));return;}
  for (const profile of rows) {
    const button=element('button','member-result');
    button.type='button';
    const avatar=element('span','member-result-avatar',(profile.display_name||profile.username).slice(0,1).toUpperCase());
    const copy=element('span','');
    copy.append(element('strong','',profile.display_name||profile.username),element('small','', '@'+profile.username));
    button.append(avatar,copy);
    button.addEventListener('click',()=>void startConversation(profile));
    box.append(button);
  }
}
async function startConversation(profile) {
  if (!currentUser||!profile?.id||profile.id===currentUser.id) return;
  const [low,high]=[currentUser.id,profile.id].sort();
  let conversation=conversations.find(row=>row.user_low_id===low&&row.user_high_id===high&&row.status!=='declined');
  let createdNew=false;
  let introText='';
  if (!conversation) {
    const [following,followedBy]=await Promise.all([
      supabase.from('community_follows').select('follower_id').eq('follower_id',currentUser.id).eq('followed_id',profile.id).maybeSingle(),
      supabase.from('community_follows').select('follower_id').eq('follower_id',profile.id).eq('followed_id',currentUser.id).maybeSingle()
    ]);
    if (following.error||followedBy.error) {setStatus(following.error?.message||followedBy.error?.message,true);return;}
    if (!following.data||!followedBy.data) {setStatus(t('mutualFollowRequired'),true);return;}
    introText=window.prompt(locale==='fa'?'یک پیام معرفی کوتاه (حداکثر ۵۰۰ نویسه) بنویسید:':locale==='uz'?'Qisqa tanishtiruv xabarini yozing (500 belgigacha):':'Write a short introduction (up to 500 characters):');
    if (!introText?.trim()) return;
    introText=introText.trim().slice(0,500);
    const {data,error}=await supabase.from('community_direct_conversations')
      .insert({user_low_id:low,user_high_id:high,requested_by:currentUser.id})
      .select('id,user_low_id,user_high_id,requested_by,status,created_at,updated_at,accepted_at,last_message_at')
      .single();
    if (error) {
      if (error.code==='23505') {
        const existing=await supabase.from('community_direct_conversations')
          .select('id,user_low_id,user_high_id,requested_by,status,created_at,updated_at,accepted_at,last_message_at')
          .eq('user_low_id',low).eq('user_high_id',high).in('status',['pending','accepted']).maybeSingle();
        if (existing.error||!existing.data) {setStatus(existing.error?.message||error.message,true);return;}
        conversation=existing.data;
      } else {setStatus(error.message,true);return;}
    } else {conversation=data;createdNew=true;}
  }
  if (!createdNew) {
    memberCache.set(profile.id,profile);
    await loadConversations();
    await openConversation(conversation.id);
    return;
  }
  memberCache.set(profile.id,profile);
  selectedConversation=conversation;
  const {error}=await supabase.from('community_direct_messages')
    .insert({conversation_id:conversation.id,sender_id:currentUser.id,body:introText});
  if (error) {setStatus(error.message,true);return;}
  await loadConversations();await openConversation(conversation.id);
  $('memberSearchResults').replaceChildren();
}
async function acceptRequest() {
  if (!selectedConversation||!isIncomingRequest(selectedConversation)) return;
  const {error}=await supabase.from('community_direct_conversations').update({status:'accepted'}).eq('id',selectedConversation.id);
  if (error) {setStatus(error.message,true);return;}
  setStatus(t('acceptedToast'));await loadConversations();await openConversation(selectedConversation.id);
}
async function declineRequest() {
  if (!selectedConversation||!isIncomingRequest(selectedConversation)||!window.confirm(t('confirmDecline'))) return;
  const {error}=await supabase.from('community_direct_conversations').update({status:'declined'}).eq('id',selectedConversation.id);
  if (error) {setStatus(error.message,true);return;}
  setStatus(t('declinedToast'));await loadConversations();await openConversation(selectedConversation.id);
}
async function sendMessage(event) {
  event.preventDefault();
  if (!selectedConversation||!currentUser) return;
  const body=$('messageBody').value.trim();
  if (!body) return;
  if (body.length>3000) {setStatus(t('sendFailed'),true);return;}
  $('sendMessage').disabled=true;
  const {error}=await supabase.from('community_direct_messages')
    .insert({conversation_id:selectedConversation.id,sender_id:currentUser.id,body});
  $('sendMessage').disabled=false;
  if (error) {setStatus(error.message||t('sendFailed'),true);updateComposerState();return;}
  $('messageBody').value='';
  setStatus(t('sent'));await loadConversations();await openConversation(selectedConversation.id);
}
async function archiveConversation() {
  if (!selectedConversation) return;
  const archived=isArchived(selectedConversation);
  const now=new Date().toISOString();
  const {error}=await supabase.from('community_direct_conversation_state')
    .upsert({conversation_id:selectedConversation.id,user_id:currentUser.id,archived_at:archived?null:now,updated_at:now},
      {onConflict:'conversation_id,user_id'});
  if (error) {setStatus(error.message,true);return;}
  await loadConversations();await openConversation(selectedConversation.id);
  setStatus(t('archivedToast'));
}
async function blockMember() {
  if (!selectedConversation||!window.confirm(t('confirmBlock'))) return;
  const otherId=getOtherId(selectedConversation);
  const {error}=await supabase.from('community_blocks')
    .insert({blocker_id:currentUser.id,blocked_id:otherId});
  if (error&&error.code!=='23505') {setStatus(error.message,true);return;}
  setStatus(t('blockedToast'));
  selectedConversation=null;selectedMessages=[];
  $('conversationView').hidden=true;$('conversationEmpty').hidden=false;
  await loadConversations();
}
async function reportMessage(message) {
  const reason=window.prompt(t('reportPrompt'),'other');
  if (!reason) return;
  const allowed=['harassment','spam','threats','privacy','other'];
  const rawReason=reason.trim().toLowerCase();
  const aliases={
    'آزار':'harassment','آزار و اذیت':'harassment','هرزنامه':'spam','تهدید':'threats',
    'حریم خصوصی':'privacy','سایر':'other',
    'bezorilik':'harassment','spam':'spam','tahdid':'threats','maxfiylik':'privacy','boshqa':'other'
  };
  const normalized=aliases[rawReason]||rawReason;
  if (!allowed.includes(normalized)) {setStatus('Choose one of: '+allowed.join(', '),true);return;}
  const details=window.prompt(t('reportDetails'))||'';
  const {error}=await supabase.from('community_direct_message_reports')
    .insert({message_id:message.id,reporter_id:currentUser.id,reason:normalized,details:details.slice(0,500)});
  if (error&&error.code!=='23505') {setStatus(error.message,true);return;}
  setStatus(t('reported'));
}
function filterMessages() { renderMessages(); }
function bindEvents() {
  $('memberSearchForm').addEventListener('submit',searchMembers);
  $('conversationFilter').addEventListener('input',renderConversationList);
  $('messageSearch').addEventListener('input',filterMessages);
  $('clearMessageSearch').addEventListener('click',()=>{$('messageSearch').value='';renderMessages();});
  document.querySelectorAll('[data-conversation-filter]').forEach(button=>button.addEventListener('click',()=>{
    activeFilter=button.dataset.conversationFilter;
    document.querySelectorAll('[data-conversation-filter]').forEach(item=>item.classList.toggle('active',item===button));
    renderConversationList();
  }));
  $('acceptRequest').addEventListener('click',()=>void acceptRequest());
  $('declineRequest').addEventListener('click',()=>void declineRequest());
  $('archiveConversation').addEventListener('click',()=>void archiveConversation());
  $('blockMember').addEventListener('click',()=>void blockMember());
  $('messageComposer').addEventListener('submit',sendMessage);
}
async function initialize(session) {
  const nextUserId=session?.user?.id||null;
  if (activeUserId!==nextUserId) {
    activeUserId=nextUserId;
    selectedConversation=null;selectedMessages=[];conversations=[];
    memberCache=new Map();conversationStates=new Map();
    $('conversationView').hidden=true;$('conversationEmpty').hidden=false;
    if (refreshTimer) {window.clearInterval(refreshTimer);refreshTimer=null;}
  }
  currentUser=session?.user||null;
  if (!currentUser) {currentProfile=null;$('accountLabel').textContent='';showPanel('signedOutPanel');return;}
  const {data:profile,error}=await supabase.from('community_profiles')
    .select('id,username,display_name').eq('id',currentUser.id).maybeSingle();
  if (error) {setStatus(error.message,true);return;}
  currentProfile=profile;
  if (!currentProfile) {showPanel('profileMissingPanel');return;}
  $('accountLabel').textContent=currentProfile.username?'@'+currentProfile.username:'';
  showPanel('messengerApp');
  try {
    await loadConversations();
    if (refreshTimer) window.clearInterval(refreshTimer);
    refreshTimer=window.setInterval(async()=>{
      if (document.visibilityState!=='visible'||!currentUser) return;
      try {
        await loadConversations();
        if (selectedConversation) {
          const updated=conversations.find(row=>row.id===selectedConversation.id);
          if (updated) {
            selectedConversation=updated;
            selectedMessages=await loadConversationMessages(updated.id);
            renderMessages();updateComposerState();
          }
        }
      } catch(error) { console.warn('Message refresh failed:',error); }
    },12000);
  } catch(error) {setStatus(error.message||t('loadError'),true);}
}
applyLanguage();
bindEvents();
supabase.auth.getSession().then(({data,error})=>{
  if (error) setStatus(error.message,true);
  void initialize(data?.session||null);
});
supabase.auth.onAuthStateChange((event,session)=>{
  if (event==='TOKEN_REFRESHED') return;
  if (['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT','USER_UPDATED'].includes(event)) {
    window.setTimeout(()=>void initialize(session),0);
  }
});
