import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
const SUPABASE_URL='https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_KEY='sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const supabase=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
let products=[];
function say(text,error=false){$('adminMessage').innerHTML='';const p=document.createElement('p');p.className=error?'order-alert':'order-ok';p.textContent=text;$('adminMessage').append(p);}
async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action,...extra}});if(error)throw new Error(error.message||'REQUEST_FAILED');if(!data?.ok)throw new Error(data?.error||'REQUEST_FAILED');return data;}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function iranWeekStart(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const offset={Sat:0,Sun:1,Mon:2,Tue:3,Wed:4,Thu:5,Fri:6}[p.weekday]??0;return new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day))-offset*86400000).toISOString().slice(0,10);}
const labels={queued:'در صف',contact_window_wait:'منتظر ساعات ارتباط',contact_requested:'درخواست ارتباط ارسال شد',contact_accepted:'ارتباط پذیرفته شد',awaiting_payment:'در انتظار پرداخت',payment_confirmed:'پرداخت تأیید شد',delivery_wait:'زمان‌سنج ۴۸ ساعته',code_ready:'کد آماده',delivered:'تحویل‌شده',delivery_blocked:'کمبود کد',cancelled:'لغوشده',rejected:'ردشده'};
async function load(){
 const data=await call('admin_queue');products=(await supabase.from('products').select('id,label').eq('active',true)).data||[];
 const activeWeek=iranWeekStart();
 $('inventoryProducts').innerHTML=products.map(p=>'<label class="order-plan"><input type="checkbox" name="invProduct" value="'+esc(p.id)+'"><span>'+esc(p.label)+'</span></label>').join('');
 $('weekCapacity').innerHTML=(data.weeks||[]).map(w=>{const count=(data.orders||[]).filter(o=>o.service_week_start===w.week_start&&['admitted','random_selected'].includes(o.capacity_status)).length;return '<div class="order-card"><strong>هفته '+esc(w.week_start)+'</strong><p>ظرفیت پایه: ۵۰ · اضافه: '+esc(w.extra_capacity)+' · سفارش‌های پذیرفته‌شده: '+count+'</p><p class="order-muted">'+(w.random_selection_at?'انتخاب تصادفی انجام شده':'انتخاب تصادفی هنوز انجام نشده')+'</p>'+(w.random_selection_at||w.week_start!==activeWeek?'':'<button data-random-select="'+esc(w.week_start)+'">انتخاب تصادفی حداکثر ۱۰ نفر</button>')+'</div>';}).join('')||'<p class="order-muted">هنوز هفته‌ای ثبت نشده است.</p>';
 $('adminOrders').innerHTML='';
 for(const row of data.orders||[]){
  const card=document.createElement('article');card.className='order-card';
  const title=document.createElement('div');title.className='order-toolbar';const h=document.createElement('strong');h.textContent=row.request_ref+' · '+(row.account?.display_name||row.account?.username||row.requester_user_id);const status=document.createElement('span');status.className='order-status';status.textContent=(labels[row.order_stage]||row.order_stage)+' / '+row.capacity_status;title.append(h,status);card.append(title);
  const meta=document.createElement('p');meta.className='order-muted';meta.textContent='پلن: '+row.plan_id+' · مبلغ: '+(row.amount_irt>0?Number(row.amount_irt).toLocaleString('fa-IR')+' ریال':'تعیین‌نشده')+' · هفته: '+row.service_week_start;card.append(meta);
  for(const [label,url] of [['تصویر درخواست',row.initial_image_url],['رسید پرداخت',row.receipt_url]])if(url){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.textContent='مشاهده '+label;card.append(a);}
  const actions=document.createElement('div');actions.className='order-actions';
  if(['queued','contact_window_wait'].includes(row.order_stage)){const b=document.createElement('button');b.textContent='ثبت درخواست ارتباط';b.onclick=()=>act('admin_contact_request',{requestId:row.id});actions.append(b);}
  if(row.order_stage==='contact_accepted'){const amount=document.createElement('input');amount.type='number';amount.min='1';amount.placeholder='مبلغ به ریال';amount.id='quote-'+row.id;const b=document.createElement('button');b.textContent='ثبت مبلغ و انتظار پرداخت';b.onclick=()=>act('admin_set_quote',{requestId:row.id,amountIrt:Number(amount.value)});actions.append(amount,b);}
  if(row.order_stage==='awaiting_payment'){const auto=document.createElement('label');auto.innerHTML='<input type="checkbox" id="auto-'+esc(row.id)+'"> تحویل خودکار پس از ۴۸ ساعت';const b=document.createElement('button');b.textContent='تأیید پرداخت';b.onclick=()=>act('admin_confirm_payment',{requestId:row.id,autoDelivery:document.getElementById('auto-'+row.id).checked});actions.append(auto,b);}
  if(['payment_confirmed','delivery_wait','delivery_blocked'].includes(row.order_stage)){const b=document.createElement('button');b.textContent='تحویل دستی کد';b.onclick=async()=>{try{const r=await call('admin_manual_deliver',{requestId:row.id});await navigator.clipboard.writeText(r.activation_code);say('کد به‌صورت امن رزرو شد و در کلیپ‌بورد کپی شد. آن را فقط به همان کاربر تحویل بده.');await load();}catch(e){say(e.message,true);}};actions.append(b);}
  if(row.ip_hash){const b=document.createElement('button');b.className='danger';b.textContent='مسدودسازی IP این سفارش';b.onclick=()=>act('admin_block_ip',{requestId:row.id,reason:'Admin blocked from subscription order'});actions.append(b);}
  if(row.auto_delivery_due_at){const p=document.createElement('p');p.className='order-muted';p.textContent='موعد تحویل خودکار: '+new Date(row.auto_delivery_due_at).toLocaleString('fa-IR');card.append(p);}
  if(row.last_delivery_error){const p=document.createElement('p');p.className='order-alert';p.textContent='خطای تحویل: '+row.last_delivery_error;card.append(p);}
  if(actions.childElementCount)card.append(actions);$('adminOrders').append(card);
 }
 document.querySelectorAll('[data-random-select]').forEach(b=>b.addEventListener('click',()=>act('admin_random_select',{weekStart:b.dataset.randomSelect})));
}
async function act(action,payload){try{const r=await call(action,payload);say(action==='admin_contact_request'?'وضعیت درخواست ارتباط ثبت شد؛ اما ارسال دایرکت تا اتصال زیرسامانه پیام‌رسانی فعال نیست.':r.selected!==undefined?'انتخاب تصادفی انجام شد؛ '+r.selected+' نفر انتخاب شدند.':'عملیات با موفقیت ثبت شد.',action==='admin_contact_request');await load();}catch(e){say(e.message==='CONTACT_WINDOW_CLOSED'?'درخواست در صف باقی می‌ماند؛ زمان ارتباط پنج‌شنبه ۲۰ تا ۲۳ و جمعه ۱۸ تا ۲۴ تهران است.':e.message,true);}}
$('refreshAdmin').addEventListener('click',()=>load().catch(e=>say(e.message,true)));
$('generateAndVault').addEventListener('click',async()=>{try{const planId=$('inventoryPlan').value;const productIds=[...document.querySelectorAll('input[name="invProduct"]:checked')].map(x=>x.value);const r=await call('admin_create_and_inventory',{planId,productIds});$('generatedCode').hidden=false;$('generatedCode').textContent=r.code;try{await navigator.clipboard.writeText(r.code);say('کد جدید ساخته، رمزنگاری و در مخزن ثبت شد؛ نسخه یک‌باره کد نیز کپی شد.');}catch{say('کد ساخته و در مخزن ثبت شد؛ آن را از کادر زیر کپی کن.');}await load();}catch(e){say(e.message,true);}});
$('importExistingCodes').addEventListener('click',async()=>{try{const r=await call('admin_vault_existing');say('کدهای قابل استفاده رمزنگاری شدند: '+r.imported+' · ردیف‌های متن ساده پاک شدند: '+r.cleared_plaintext_rows+' · موارد نیازمند بررسی: '+r.skipped);await load();}catch(e){say(e.message,true);}});
$('addInventory').addEventListener('click',async()=>{try{const code=$('inventoryCode').value.trim();const planId=$('inventoryPlan').value;const productIds=[...document.querySelectorAll('input[name="invProduct"]:checked')].map(x=>x.value);const r=await call('admin_inventory_add',{code,planId,productIds});$('inventoryCode').value='';document.querySelectorAll('input[name="invProduct"]').forEach(x=>x.checked=false);say('کد با موفقیت در مخزن رمزنگاری‌شده ثبت شد.');await load();}catch(e){say(e.message,true);}});
async function bootAdmin(){
 try{
  const {data:{user},error}=await supabase.auth.getUser();
  if(error||!user||user.id!=='fb4fe27c-1bbd-4b12-b890-fe74abeeaff0') { window.location.replace('/'); return; }
  const {data,error:gateError}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action:'admin_queue'}});
  if(gateError||!data?.ok){ window.location.replace('/'); return; }
  document.body.style.visibility='visible';
  await load();
 }catch(e){ window.location.replace('/'); }
}
bootAdmin();
