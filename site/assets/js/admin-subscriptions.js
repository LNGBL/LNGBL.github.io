import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
const SUPABASE_URL='https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_KEY='sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const supabase=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);

function say(text,error=false){$('adminMessage').innerHTML='';const p=document.createElement('p');p.className=error?'order-alert':'order-ok';p.textContent=text;$('adminMessage').append(p);}
async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action,...extra}});if(error){let detail=error.message||'REQUEST_FAILED';try{const payload=await error.context?.json();if(payload?.error)detail=payload.error;else if(payload?.message)detail=payload.message;}catch{}throw new Error(detail);}if(!data?.ok)throw new Error(data?.error||'REQUEST_FAILED');return data;}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function iranWeekStart(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const offset={Sat:0,Sun:1,Mon:2,Tue:3,Wed:4,Thu:5,Fri:6}[p.weekday]??0;return new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day))-offset*86400000).toISOString().slice(0,10);}
const labels={queued:'در صف',contact_window_wait:'منتظر ساعات ارتباط',contact_requested:'درخواست ارتباط ارسال شد',contact_accepted:'ارتباط پذیرفته شد',awaiting_payment:'در انتظار پرداخت',payment_confirmed:'پرداخت تأیید شد',delivery_wait:'زمان‌سنج ۴۸ ساعته',code_ready:'کد آماده',delivered:'تحویل‌شده',delivery_blocked:'کمبود کد',cancelled:'لغوشده',rejected:'ردشده'};
async function load(){
 const data=await call('admin_queue');
 const activeWeek=iranWeekStart();
 $('weekCapacity').innerHTML=(data.weeks||[]).map(w=>{const count=(data.orders||[]).filter(o=>o.service_week_start===w.week_start&&['admitted','random_selected'].includes(o.capacity_status)).length;return '<div class="order-card"><strong>هفته '+esc(w.week_start)+'</strong><p>ظرفیت پایه: ۵۰ · اضافه: '+esc(w.extra_capacity)+' · سفارش‌های پذیرفته‌شده: '+count+'</p><p class="order-muted">'+(w.random_selection_at?'انتخاب تصادفی انجام شده':'انتخاب تصادفی هنوز انجام نشده')+'</p>'+(w.random_selection_at||w.week_start!==activeWeek?'':'<button data-random-select="'+esc(w.week_start)+'">انتخاب تصادفی حداکثر ۱۰ نفر</button>')+'</div>';}).join('')||'<p class="order-muted">هنوز هفته‌ای ثبت نشده است.</p>';
 $('adminOrders').innerHTML='';
 for(const row of data.orders||[]){
  const card=document.createElement('article');card.className='order-card';
  const title=document.createElement('div');title.className='order-toolbar';const h=document.createElement('strong');h.textContent=row.request_ref+' · '+(row.account?.display_name||row.account?.username||row.requester_user_id);const status=document.createElement('span');status.className='order-status';status.textContent=(labels[row.order_stage]||row.order_stage)+' / '+row.capacity_status;title.append(h,status);card.append(title);
  const meta=document.createElement('p');meta.className='order-muted';meta.textContent='پلن: '+row.plan_id+' · مبلغ: '+(row.amount_irt>0?Number(row.amount_irt).toLocaleString('fa-IR')+' تومان':'تعیین‌نشده')+' · هفته: '+row.service_week_start;card.append(meta);
  for(const [label,url] of [['تصویر درخواست',row.initial_image_url],['رسید پرداخت',row.receipt_url]])if(url){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.textContent='مشاهده '+label;card.append(a);}
  const actions=document.createElement('div');actions.className='order-actions';
  if(['queued','contact_window_wait'].includes(row.order_stage)){const b=document.createElement('button');b.textContent='ثبت درخواست ارتباط';b.onclick=()=>act('admin_contact_request',{requestId:row.id});actions.append(b);}
  if(row.order_stage==='contact_accepted'){const b=document.createElement('button');b.textContent='محاسبه و ثبت مبلغ طبق سیاست قیمت‌گذاری';b.onclick=()=>act('admin_set_quote',{requestId:row.id});actions.append(b);}
  if(row.order_stage==='awaiting_payment'){const auto=document.createElement('label');auto.innerHTML='<input type="checkbox" id="auto-'+esc(row.id)+'"> تحویل خودکار پس از ۴۸ ساعت';const b=document.createElement('button');b.textContent='تأیید پرداخت';b.onclick=()=>act('admin_confirm_payment',{requestId:row.id,autoDelivery:document.getElementById('auto-'+row.id).checked});actions.append(auto,b);}
  if(['payment_confirmed','delivery_wait','delivery_blocked'].includes(row.order_stage)){const b=document.createElement('button');b.textContent='تحویل دستی کد';b.onclick=async()=>{try{const r=await call('admin_manual_deliver',{requestId:row.id});await navigator.clipboard.writeText(r.activation_code);say('کد به‌صورت امن رزرو شد و در کلیپ‌بورد کپی شد. آن را فقط به همان کاربر تحویل بده.');await load();}catch(e){say(e.message,true);}};actions.append(b);}
  if(row.ip_hash){const b=document.createElement('button');b.className='danger';b.textContent='مسدودسازی IP این سفارش';b.onclick=()=>act('admin_block_ip',{requestId:row.id,reason:'Admin blocked from subscription order'});actions.append(b);}
  if(row.auto_delivery_due_at){const p=document.createElement('p');p.className='order-muted';p.textContent='موعد تحویل خودکار: '+new Date(row.auto_delivery_due_at).toLocaleString('fa-IR');card.append(p);}
  if(row.last_delivery_error){const p=document.createElement('p');p.className='order-alert';p.textContent='خطای تحویل: '+row.last_delivery_error;card.append(p);}
  if(actions.childElementCount)card.append(actions);$('adminOrders').append(card);
 }
 document.querySelectorAll('[data-random-select]').forEach(b=>b.addEventListener('click',()=>act('admin_random_select',{weekStart:b.dataset.randomSelect})));
}
async function act(action,payload){try{const r=await call(action,payload);let message=action==='admin_contact_request'?'وضعیت درخواست ارتباط ثبت شد؛ اما ارسال دایرکت تا اتصال زیرسامانه پیام‌رسانی فعال نیست.':r.selected!==undefined?'انتخاب تصادفی انجام شد؛ '+r.selected+' نفر انتخاب شدند.':'عملیات با موفقیت ثبت شد.';if(action==='admin_set_quote'){message='مبلغ نهایی: '+Number(r.amount_toman).toLocaleString('fa-IR')+' تومان · ضریب قیمت: '+r.multiplier+' برابر قیمت پایه.';}say(message,action==='admin_contact_request');await load();}catch(e){say(e.message==='CONTACT_WINDOW_CLOSED'?'درخواست در صف باقی می‌ماند؛ زمان ارتباط پنج‌شنبه ۲۰ تا ۲۳ و جمعه ۱۸ تا ۲۴ تهران است.':e.message,true);}}
$('refreshAdmin').addEventListener('click',()=>load().catch(e=>say(e.message,true)));
$('generateAndVault').addEventListener('click',async()=>{try{const planId=$('inventoryPlan').value;const r=await call('admin_create_and_inventory',{planId,productIds:[]});$('generatedCode').hidden=false;$('generatedCode').textContent=r.code;try{await navigator.clipboard.writeText(r.code);say('کد جدید ساخته، رمزنگاری و در مخزن ثبت شد؛ نسخه یک‌باره کد نیز کپی شد.');}catch{say('کد ساخته و در مخزن ثبت شد؛ آن را از کادر زیر کپی کن.');}await load();}catch(e){say(e.message,true);}});
$('addInventory').addEventListener('click',async()=>{try{const code=$('inventoryCode').value.trim();const planId=$('inventoryPlan').value;const r=await call('admin_inventory_add',{code,planId,productIds:[]});$('inventoryCode').value='';say('کد با موفقیت در مخزن رمزنگاری‌شده ثبت شد.');await load();}catch(e){say(e.message,true);}});

function buildMembershipWindow(root,dock,card,order){
 const panel=document.createElement('section');
 panel.className='membership-chat-window';
 panel.dataset.orderId=order.id;
 const bar=document.createElement('div');bar.className='membership-window-bar';
 const title=document.createElement('strong');title.textContent=order.request_ref+' · '+(order.account?.display_name||order.account?.username||'عضو');
 const controls=document.createElement('div');controls.className='membership-window-controls';
 const minimize=document.createElement('button');minimize.type='button';minimize.className='membership-window-control';minimize.textContent='—';minimize.setAttribute('aria-label','کوچک‌کردن گفت‌وگو');minimize.title='کوچک‌کردن';
 const close=document.createElement('button');close.type='button';close.className='membership-window-control close';close.textContent='×';close.setAttribute('aria-label','بستن پنجره گفت‌وگو');close.title='بستن پنجره';
 const tab=document.createElement('button');tab.type='button';tab.className='membership-window-tab';tab.textContent=order.request_ref+' · بازکردن';tab.hidden=true;
 const reopen=()=>{panel.hidden=false;panel.classList.remove('is-minimized');tab.hidden=true;};
 minimize.addEventListener('click',()=>{panel.hidden=true;panel.classList.add('is-minimized');tab.hidden=false;});
 close.addEventListener('click',()=>{
  const terminal=['delivered','cancelled','completed'].includes(String(order.order_stage||'').toLowerCase());
  if(!terminal&&!window.confirm('این گفت‌وگو هنوز به مرحله پایانی نرسیده است. آیا می‌خواهید پنجره را ببندید؟ گفت‌وگو حذف نمی‌شود و از نوار پایین قابل بازگشایی است.'))return;
  panel.hidden=true;panel.classList.add('is-closed');tab.hidden=false;
 });
 tab.addEventListener('click',reopen);
 controls.append(minimize,close);bar.append(title,controls);
 card.classList.add('membership-window-content');
 panel.append(bar,card);root.append(panel);dock.append(tab);
}
async function loadMembership(){
 const data=await call('membership_admin_queue');
 const root=$('membershipAdminOrders');if(!root)return;root.innerHTML='';const workspace=document.createElement('div');workspace.className='membership-window-grid';const dock=document.createElement('div');dock.className='membership-window-dock';root.append(workspace,dock);
 if(!(data.orders||[]).length){root.textContent='در حال حاضر درخواستی برای پیگیری در صف مدیر وجود ندارد؛ سفارش‌های تکمیل‌شده پس از ثبت لایک یا دیسلایک از این صف خارج می‌شوند.';return;}
 for(const order of data.orders){
  const card=document.createElement('article');card.className='order-card';
  const head=document.createElement('div');head.className='order-toolbar';
  const title=document.createElement('strong');title.textContent=order.request_ref+' · '+(order.account?.display_name||order.account?.username||order.requester_user_id)+' · '+(order.account?.public_id||'');
  const status=document.createElement('span');status.className='order-status';status.textContent=order.order_stage;head.append(title,status);card.append(head);
  const meta=document.createElement('p');meta.className='order-muted';meta.textContent='پلن: '+order.plan_id+' · قیمت پایه: '+Number(order.plan_price_toman).toLocaleString('fa-IR')+' تومان · درخواست: '+order.requested_items;card.append(meta);
  const thread=document.createElement('div');thread.className='membership-thread';
  for(const m of (data.messages||[]).filter(x=>x.order_id===order.id)){const item=document.createElement('div');item.className='membership-message '+(m.sender_user_id===order.requester_user_id?'theirs':'mine');const p=document.createElement('p');p.textContent=m.body;const tm=document.createElement('small');tm.textContent=new Date(m.created_at).toLocaleString('fa-IR');item.append(p,tm);thread.append(item);}card.append(thread);
  if(!order.conversation_closed_at){const reply=document.createElement('form');reply.className='membership-send';const msg=document.createElement('textarea');msg.placeholder='پاسخ خصوصی به همین عضو…';msg.maxLength=5000;msg.required=true;const send=document.createElement('button');send.textContent='ارسال پیام خصوصی';reply.append(msg,send);reply.onsubmit=async e=>{e.preventDefault();try{await call('membership_admin_send_message',{orderId:order.id,message:msg.value});await loadMembership();say('پیام فقط برای صاحب همین سفارش ارسال شد.');}catch(err){say(err.message,true);}};card.append(reply);}else{const closed=document.createElement('p');closed.className='order-muted';closed.textContent='گفت‌وگو پس از ۱۴ روز عدم فعالیت بسته و پیام‌های آن حذف شده‌اند.';card.append(closed);}
  if(['requested','quoted'].includes(order.order_stage)){
   const quote=document.createElement('form');quote.className='membership-send';const amount=document.createElement('input');amount.type='number';amount.min='1';amount.value=order.quote_toman||order.plan_price_toman;amount.placeholder='مبلغ نهایی به تومان';amount.required=true;
   const instructions=document.createElement('textarea');instructions.placeholder='اطلاعات پرداخت / شماره کارت و نام صاحب حساب';instructions.value=order.payment_instructions||'';instructions.required=true;
   const submit=document.createElement('button');submit.textContent='ثبت مبلغ و ارسال اطلاعات پرداخت';quote.append(amount,instructions,submit);quote.onsubmit=async e=>{e.preventDefault();try{await call('membership_admin_quote',{orderId:order.id,amountToman:Number(amount.value),paymentInstructions:instructions.value});say('مبلغ و اطلاعات پرداخت در دایرکت خصوصی همان کاربر ارسال شد.');await loadMembership();}catch(err){say(err.message,true);}};card.append(quote);
  }
  if(order.order_stage==='quoted'){const p=document.createElement('p');p.className='order-muted';p.textContent='در انتظار گزارش پرداخت از سوی کاربر؛ پس از ثبت گزارش و بررسی آن، امکان تأیید پرداخت فعال می‌شود.';card.append(p);}
  if(order.order_stage==='payment_reported'){const b=document.createElement('button');b.textContent='تأیید پرداخت و شروع مهلت ۱۰ ساعته';b.onclick=async()=>{try{const r=await call('membership_admin_confirm_payment',{orderId:order.id});say('پرداخت تأیید شد؛ ارسال خودکار کد برای '+new Date(r.delivery_due_at).toLocaleString('fa-IR')+' زمان‌بندی شد.');await loadMembership();}catch(e){say(e.message,true);}};card.append(b);}
  if(order.delivery_due_at){const due=document.createElement('p');due.className='order-muted';due.textContent='موعد تأیید خودکار ربات: '+new Date(order.delivery_due_at).toLocaleString('fa-IR');card.append(due);}
  if(['delivery_wait','delivery_blocked'].includes(order.order_stage)){const p=document.createElement('p');p.className='order-muted';p.textContent=order.order_stage==='delivery_blocked'?'کد متناسب با این پلن فعلاً در مخزن موجود نیست؛ ربات هر دقیقه دوباره تلاش می‌کند.':'پس از پایان ۱۰ ساعت، اگر کد هنوز ارسال نشده باشد، ربات آن را خودکار در همین گفت‌وگو می‌فرستد.';card.append(p);}
  if(order.order_stage==='delivered'){const p=document.createElement('p');p.className='order-ok';p.textContent='کد وریفای در همین گفت‌وگو ارسال شده است.';card.append(p);if(!order.feedback_at){const waiting=document.createElement('p');waiting.className='order-muted';waiting.textContent='در انتظار انتخاب لایک یا دیسلایک از سوی عضو؛ پس از ثبت بازخورد، سفارش و اتاق از صف مدیر خارج می‌شوند.';card.append(waiting);}}
  buildMembershipWindow(workspace,dock,card,order);
 }
}
$('refreshAdmin').addEventListener('click',()=>loadMembership().catch(e=>say(e.message,true)));

async function bootAdmin(){
 try{
  const {data:{user},error}=await supabase.auth.getUser();
  if(error||!user||user.id!=='b4287410-c3da-42e6-b9e4-5cce18ff1995') { window.location.replace('/'); return; }
  const {data,error:gateError}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action:'admin_queue'}});
  if(gateError||!data?.ok){ window.location.replace('/'); return; }
  document.body.style.visibility='visible';
  await load();
  await loadMembership();
 }catch(e){ window.location.replace('/'); }
}
bootAdmin();
