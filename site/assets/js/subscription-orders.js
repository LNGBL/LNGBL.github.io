import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
const SUPABASE_URL='https://ocxeyponzzcvlrvwndji.supabase.co';
const SUPABASE_KEY='sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg';
const supabase=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
let user=null,plans=[],products=[];
const messages={
 IRAN_IP_REQUIRED:'این بخش فقط از IP شناسایی‌شده ایران در دسترس است.',
 IP_BLOCKED:'این IP اجازه استفاده از فرایند سفارش را ندارد.',
 AUTH_REQUIRED:'ابتدا از صفحه اصلی LangBlue وارد حساب خود شوید.',
 CONTACT_WINDOW_CLOSED:'زمان رسیدگی به ارتباط فقط پنج‌شنبه ۲۰ تا ۲۳ و جمعه ۱۸ تا ۲۴ به وقت تهران است.',
 CAPACITY_WAITLISTED:'این درخواست در صف انتظار ظرفیت قرار دارد.',
};
function say(message,error=false){$('orderMessage').innerHTML='';const p=document.createElement('p');p.className=error?'order-alert':'order-ok';p.textContent=message;$('orderMessage').append(p);}
function friendly(error){const code=error?.message||error?.error||'خطای نامشخص';return messages[code]||code;}
async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action,...extra}});if(error)throw new Error(error.message||'REQUEST_FAILED');if(!data?.ok)throw new Error(data?.error||'REQUEST_FAILED');return data;}
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function loadCatalog(){
 const data=await call('catalog');plans=data.plans||[];products=data.products||[];
 const groups=[['daily','پلن‌های روزانه'],['monthly','پلن‌های ماهانه'],['annual','پلن‌های سالانه']];
 $('planChoices').innerHTML=groups.map(([key,title])=>{
  const items=plans.filter(p=>p.category===key);
  if(!items.length)return '';
  return '<section class="order-plan-group"><h3>'+title+'</h3><div class="order-grid">'+items.map(p=>'<label class="order-plan"><input type="radio" name="plan" value="'+esc(p.id)+'"><span><strong>'+esc(p.label)+'</strong><br><small class="order-muted">قیمت پایه: '+Number(p.price_irt).toLocaleString('fa-IR')+' تومان</small></span></label>').join('')+'</div></section>';
 }).join('');
 const firstPlan=$('planChoices').querySelector('input[name="plan"]');if(firstPlan)firstPlan.checked=true;
 $('productChoices').innerHTML=products.map(p=>'<label class="order-plan"><input type="checkbox" name="product" value="'+esc(p.id)+'"><span>'+esc(p.label)+'</span></label>').join('');
}
function statusLabel(row){
 if(row.capacity_status==='waitlisted')return 'صف انتظار ظرفیت';
 if(row.capacity_status==='random_selected')return 'انتخاب‌شده در ظرفیت اضافه';
 const labels={queued:'در صف بررسی',contact_window_wait:'منتظر بازه ارتباط',contact_requested:'درخواست ارتباط ارسال شد',contact_accepted:'درخواست ارتباط پذیرفته شد',awaiting_payment:'در انتظار پرداخت',payment_confirmed:'پرداخت تأیید شد',delivery_wait:'در انتظار تحویل کد',code_ready:'کد آماده است',delivered:'تحویل/فعال‌سازی انجام شد',delivery_blocked:'نیازمند بررسی موجودی کد',cancelled:'لغوشده',rejected:'ردشده'};
 return labels[row.order_stage]||row.order_stage||row.status;
}
async function loadOrders(){
 const data=await call('my_orders');const rows=data.orders||[];const root=$('myOrders');root.innerHTML='';
 if(!rows.length){root.textContent='هنوز درخواستی ثبت نکرده‌اید.';return;}
 for(const row of rows){
  const card=document.createElement('article');card.className='order-card';
  const heading=document.createElement('div');heading.className='order-toolbar';
  const title=document.createElement('strong');title.textContent=row.request_ref+' · '+(plans.find(p=>p.id===row.plan_id)?.label||row.plan_id);
  const badge=document.createElement('span');badge.className='order-status';badge.textContent=statusLabel(row);heading.append(title,badge);card.append(heading);
  const meta=document.createElement('p');meta.className='order-muted';meta.textContent='ثبت: '+new Date(row.created_at).toLocaleString('fa-IR')+' · مبلغ اعلام‌شده: '+(row.amount_irt>0?Number(row.amount_irt).toLocaleString('fa-IR')+' تومان':'در انتظار اعلام ادمین');card.append(meta);
  if(row.capacity_status==='waitlisted'){const p=document.createElement('p');p.className='order-alert';p.textContent='درخواست شما حذف نشده و در صف هفتگی باقی می‌ماند.';card.append(p);}
  if(row.order_stage==='contact_requested'){
   const note=document.createElement('p');note.className='order-muted';note.textContent='ادمین درخواست ارتباط ثبت کرده است. پذیرش فقط در ساعات رسیدگی امکان‌پذیر است.';card.append(note);
   const btn=document.createElement('button');btn.textContent='پذیرش درخواست ارتباط';btn.onclick=async()=>{try{await call('accept_contact',{requestId:row.id});say('درخواست ارتباط پذیرفته شد.');await loadOrders();}catch(e){say(friendly(e),true);}};card.append(btn);
  }
  if(row.order_stage==='awaiting_payment'){
   const p=document.createElement('p');p.className='order-muted';p.textContent='پس از دریافت اطلاعات پرداخت از ادمین، رسید پرداخت را بارگذاری کنید.';card.append(p);
   const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';card.append(input);
   const btn=document.createElement('button');btn.textContent='ارسال رسید پرداخت';btn.onclick=async()=>{try{const file=input.files?.[0];if(!file)throw new Error('ابتدا تصویر رسید را انتخاب کنید.');if(file.size>5*1024*1024)throw new Error('حداکثر حجم تصویر ۵ مگابایت است.');const ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':file.type==='image/webp'?'webp':null;if(!ext)throw new Error('فرمت تصویر معتبر نیست.');const path=user.id+'/orders/'+crypto.randomUUID()+'.'+ext;const up=await supabase.storage.from('langblue-payment-receipts').upload(path,file,{upsert:false,contentType:file.type});if(up.error)throw up.error;await call('attach_receipt',{requestId:row.id,receiptPath:path});say('رسید پرداخت دریافت شد.');await loadOrders();}catch(e){say(friendly(e),true);}};card.append(btn);
  }
  if(row.order_stage==='delivery_wait'&&row.auto_delivery_due_at){const p=document.createElement('p');p.className='order-muted';p.textContent='زمان تقریبی تحویل خودکار: '+new Date(row.auto_delivery_due_at).toLocaleString('fa-IR');card.append(p);}
  if(row.activation_code){const label=document.createElement('p');label.textContent='کد وریفای شما:';const code=document.createElement('div');code.className='order-code';code.textContent=row.activation_code;const copy=document.createElement('button');copy.textContent='کپی کد';copy.onclick=async()=>{await navigator.clipboard.writeText(row.activation_code);say('کد کپی شد.');};card.append(label,code,copy);}
  if(row.last_delivery_error){const p=document.createElement('p');p.className='order-alert';p.textContent='تحویل خودکار به دلیل نبود کد منطبق متوقف شده و ادمین مطلع می‌شود.';card.append(p);}
  root.append(card);
 }
}
async function start(){
 const {data,error}=await supabase.auth.getUser();user=data?.user||null;
 if(error||!user){say('برای ثبت سفارش ابتدا از صفحه اصلی LangBlue وارد حساب خود شوید.',true);return;}
 try{await loadCatalog();await loadOrders();}catch(e){say(friendly(e),true);}
}
$('createOrder').addEventListener('click',async()=>{
 try{
  if(!user)throw new Error('AUTH_REQUIRED');
  const planId=document.querySelector('input[name="plan"]:checked')?.value;
  const productIds=[...document.querySelectorAll('input[name="product"]:checked')].map(x=>x.value);
  const file=$('initialImage').files?.[0];
  if(!planId||!productIds.length||!file)throw new Error('پلن، حداقل یک محصول و تصویر درخواست را انتخاب کنید.');
  if(file.size>5*1024*1024)throw new Error('حداکثر حجم تصویر ۵ مگابایت است.');
  const ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':file.type==='image/webp'?'webp':null;
  if(!ext)throw new Error('فرمت تصویر باید JPG، PNG یا WebP باشد.');
  const path=user.id+'/orders/'+crypto.randomUUID()+'.'+ext;
  const uploaded=await supabase.storage.from('langblue-payment-receipts').upload(path,file,{upsert:false,contentType:file.type});
  if(uploaded.error)throw uploaded.error;
  await call('create_order',{planId,productIds,initialImagePath:path});
  say('درخواست شما ثبت شد و در صف رسیدگی قرار گرفت.');$('initialImage').value='';await loadOrders();
 }catch(e){say(friendly(e),true);}
});
$('refreshOrders').addEventListener('click',async()=>{try{await loadOrders();say('وضعیت درخواست‌ها به‌روزرسانی شد.');}catch(e){say(friendly(e),true);}});
start();
setInterval(()=>{if(user)loadOrders().catch(()=>{});},30000);
