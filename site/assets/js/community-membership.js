import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
const supabase=createClient('https://ocxeyponzzcvlrvwndji.supabase.co','sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg',{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);let user=null,plans=[],activeOrder=null;
async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('langblue-subscription-orders',{body:{action,...extra}});if(error)throw error;if(!data?.ok)throw new Error(data?.error||'REQUEST_FAILED');return data;}
function notice(msg,error=false){$('membershipNotice').textContent=msg;$('membershipNotice').className=error?'order-alert':'order-ok';}
function money(n){return Number(n||0).toLocaleString('fa-IR')+' تومان';}
function stage(s){return ({requested:'در انتظار توضیحات و بررسی',quoted:'منتظر پرداخت',payment_reported:'اعلام پرداخت؛ منتظر بررسی مدیر',delivery_wait:'ارسال خودکار کد پس از پایان مهلت ۱۰ ساعته',delivery_blocked:'ارسال کد فعلاً متوقف است؛ موجودی کد باید بررسی شود',overdue:'در انتظار بررسی تکمیلی',delivered:'کد وریفای در همین گفت‌وگو ارسال شد',cancelled:'لغوشده'})[s]||s;}
async function loadPlans(){const d=await call('community_membership_catalog');plans=d.plans||[];$('membershipPlans').innerHTML='';for(const p of plans){const b=document.createElement('button');b.type='button';b.className='order-plan';b.innerHTML='<strong>'+p.label+'</strong><br><span>'+money(p.price_toman)+'</span><br><small>انتخاب و ورود به دایرکت خصوصی</small>';b.onclick=()=>createOrder(p.plan_id);$('membershipPlans').append(b);}}
async function createOrder(planId){try{if(!user)throw new Error('ابتدا وارد حساب LangBlue شوید.');const d=await call('membership_create_order',{planId});activeOrder=d.order.id;notice('درخواست '+d.order.request_ref+' ساخته شد. جزئیات محصول و مقدار را در دایرکت بنویسید.');await loadThreads();$('membershipChatCard').scrollIntoView({behavior:'smooth'});}catch(e){notice(e.message||'ثبت درخواست انجام نشد.',true);}}
function createGuidedRequestForm(order){
 const form=document.createElement('form');form.className='membership-guided-form';
 const steps=[
  {title:'نوع درخواست',hint:'مشخص کنید این عضویت برای چه کاری است.',field:'requestType',options:[['new','عضویت جدید'],['renew','تمدید عضویت'],['upgrade','ارتقای عضویت'],['other','درخواست یا خدمت دیگر']]},
  {title:'تعداد حساب‌ها',hint:'این درخواست برای چند حساب است؟',field:'quantity',options:[['۱ حساب','۱ حساب'],['۲ حساب','۲ حساب'],['۳ حساب یا بیشتر','۳ حساب یا بیشتر']]},
  {title:'زمان فعال‌سازی',hint:'چه زمانی می‌خواهید عضویت فعال شود؟',field:'timing',options:[['در اولین فرصت','در اولین فرصت'],['در تاریخ دیگری','در تاریخ دیگری'],['نیاز به هماهنگی دارم','نیاز به هماهنگی دارم']]}
 ];
 const values={requestType:'new',quantity:'۱ حساب',timing:'در اولین فرصت'};
 let current=0;
 const progress=document.createElement('div');progress.className='membership-step-progress';
 const heading=document.createElement('strong');heading.className='membership-step-heading';
 const hint=document.createElement('p');hint.className='order-muted';
 const choices=document.createElement('div');choices.className='membership-step-choices';
 const detail=document.createElement('textarea');detail.maxLength=3000;detail.placeholder='جزئیات بیشتر، شرایط خاص یا پرسش خود را اینجا بنویسید…';
 detail.setAttribute('aria-label','توضیحات بیشتر');
 const actions=document.createElement('div');actions.className='membership-step-actions';
 const back=document.createElement('button');back.type='button';back.textContent='مرحله قبل';
 const next=document.createElement('button');next.type='button';next.textContent='مرحله بعد';
 const submit=document.createElement('button');submit.type='submit';submit.textContent='ارسال درخواست نهایی';
 const status=document.createElement('p');status.className='order-muted membership-step-status';status.setAttribute('aria-live','polite');
 function render(){
  progress.innerHTML='';
  for(let i=0;i<4;i++){const dot=document.createElement('span');dot.className=i===current?'active':i<current?'done':'';dot.textContent=String(i+1);progress.append(dot);}
  choices.innerHTML='';detail.hidden=current!==3;back.hidden=current===0;next.hidden=current===3;submit.hidden=current!==3;
  if(current<3){const step=steps[current];heading.textContent='مرحله '+(current+1)+' از ۴: '+step.title;hint.textContent=step.hint;
   for(const [value,label] of step.options){const labelEl=document.createElement('label');labelEl.className='membership-step-choice';const input=document.createElement('input');input.type='radio';input.name='membership-'+step.field;input.value=value;input.checked=values[step.field]===value;input.addEventListener('change',()=>{values[step.field]=value;});labelEl.append(input,document.createTextNode(label));choices.append(labelEl);}
  }else{heading.textContent='مرحله ۴ از ۴: توضیحات بیشتر';hint.textContent='اگر نکته‌ای درباره درخواست، تعداد حساب‌ها یا زمان فعال‌سازی وجود دارد، اینجا بنویسید. می‌توانید این بخش را خالی بگذارید.';}
  status.textContent='پس از ارسال، مدیر درخواست را بررسی می‌کند و مبلغ و اطلاعات پرداخت را در همین دایرکت می‌فرستد.';
 }
 back.addEventListener('click',()=>{current=Math.max(0,current-1);render();});
 next.addEventListener('click',()=>{if(current===0&&!values.requestType)return;current=Math.min(3,current+1);render();});
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  const planLabel=plans.find(p=>p.plan_id===order.plan_id)?.label||order.plan_id;
  const requestLabels={new:'عضویت جدید',renew:'تمدید عضویت',upgrade:'ارتقای عضویت',other:'درخواست یا خدمت دیگر'};
  const timingLabels={'در اولین فرصت':'در اولین فرصت','در تاریخ دیگری':'در تاریخ دیگری','نیاز به هماهنگی دارم':'نیاز به هماهنگی دارم'};
  const item=requestLabels[values.requestType]+' · پلن انتخاب‌شده: '+planLabel;
  const message='زمان فعال‌سازی: '+timingLabels[values.timing]+'\nتوضیحات تکمیلی: '+detail.value.trim();
  submit.disabled=true;status.textContent='در حال ثبت درخواست…';
  try{await call('membership_send_message',{orderId:order.id,item,quantity:values.quantity,message});await loadThreads();}
  catch(err){submit.disabled=false;status.textContent=err.message||'ثبت درخواست انجام نشد.';status.classList.add('is-error');}
 });
 actions.append(back,next,submit);form.append(progress,heading,hint,choices,detail,actions,status);render();return form;
}
function renderMembershipRoadmap(order){
 const stages=[['درخواست','ثبت جزئیات'],['بررسی','تعیین مبلغ'],['پرداخت','تأیید مدیر'],['آماده‌سازی','مهلت تحویل'],['تکمیل','تحویل نهایی']];
 const index=({requested:0,quoted:1,payment_reported:2,delivery_wait:3,delivery_blocked:3,overdue:3,delivered:4,cancelled:-1})[order.order_stage]??0;
 const wrap=document.createElement('div');wrap.className='membership-stage-roadmap';wrap.setAttribute('aria-label','مراحل سفارش');
 stages.forEach((item,i)=>{const step=document.createElement('div');step.className='membership-roadmap-step'+(i<index?' done':i===index?' current':'');const n=document.createElement('span');n.textContent=String(i+1);const t=document.createElement('strong');t.textContent=item[0];const small=document.createElement('small');small.textContent=item[1];step.append(n,t,small);wrap.append(step);});
 return wrap;
}
function renderMessages(order,messages){const box=document.createElement('div');box.className='order-card';const h=document.createElement('div');h.className='order-toolbar';const title=document.createElement('strong');title.textContent=order.request_ref+' · '+(plans.find(p=>p.plan_id===order.plan_id)?.label||order.plan_id);const status=document.createElement('span');status.className='order-status';status.textContent=stage(order.order_stage);h.append(title,status);box.append(h);const details=document.createElement('p');details.className='order-muted';details.textContent='پلن: '+money(order.plan_price_toman)+(order.quote_toman?' · مبلغ نهایی: '+money(order.quote_toman):'');box.append(details);
const thread=document.createElement('div');thread.className='membership-thread';for(const m of messages.filter(x=>x.order_id===order.id)){const item=document.createElement('div');item.className='membership-message '+(m.sender_user_id===user.id?'mine':'theirs');const p=document.createElement('p');p.textContent=m.body;const time=document.createElement('small');time.textContent=new Date(m.created_at).toLocaleString('fa-IR');item.append(p,time);thread.append(item);}box.append(thread);
box.append(renderMembershipRoadmap(order));
if(order.feedback_rating){const feedback=document.createElement('p');feedback.className='order-ok';feedback.textContent=order.feedback_rating==='like'?'بازخورد شما ثبت شد: 👍 لایک. سپاس از ارزیابی شما.':'بازخورد شما ثبت شد: 👎 دیسلایک. سپاس از اینکه اطلاع دادید.';box.append(feedback);}
else if(order.order_stage==='delivered'){
 const feedback=document.createElement('section');feedback.className='order-card membership-feedback';
 const prompt=document.createElement('p');prompt.textContent='آیا کد و فرایند فعال‌سازی برای شما درست و رضایت‌بخش بود؟ یکی از گزینه‌ها را انتخاب کنید تا درخواست از صف پیگیری مدیر خارج و گفت‌وگو بسته شود.';feedback.append(prompt);
 const actions=document.createElement('div');actions.className='order-actions';
 const like=document.createElement('button');like.type='button';like.textContent='👍 لایک · همه‌چیز درست بود';
 const dislike=document.createElement('button');dislike.type='button';dislike.textContent='👎 دیسلایک · مشکل داشتم';
 async function submitFeedback(rating){
  like.disabled=true;dislike.disabled=true;
  try{await call('membership_feedback',{orderId:order.id,rating});notice('بازخورد ثبت شد؛ درخواست از صف انتظار مدیر خارج شد.');await loadThreads();}
  catch(err){like.disabled=false;dislike.disabled=false;notice(err.message||'ثبت بازخورد انجام نشد.',true);}
 }
 like.addEventListener('click',()=>submitFeedback('like'));
 dislike.addEventListener('click',()=>submitFeedback('dislike'));
 actions.append(like,dislike);feedback.append(actions);box.append(feedback);
}
if(order.conversation_closed_at){const closed=document.createElement('p');closed.className='order-muted';closed.textContent=order.feedback_rating?'این گفت‌وگو پس از ثبت بازخورد بسته شده است. کد و پیام‌های قبلی همچنان در سابقه شما قابل مشاهده‌اند.':'این گفت‌وگو پس از ۱۴ روز عدم فعالیت بسته شده است.';box.append(closed);}
if(!order.conversation_closed_at&&order.order_stage!=='cancelled'){
 if(order.order_stage==='requested'&&order.requested_items==='در انتظار توضیحات کاربر'){box.append(createGuidedRequestForm(order));}
 else{const form=document.createElement('form');form.className='membership-send';const input=document.createElement('textarea');input.maxLength=5000;input.required=true;input.placeholder='پیام خود را در این گفت‌وگوی خصوصی بنویسید…';const send=document.createElement('button');send.type='submit';send.textContent='ارسال پیام';form.append(input,send);form.onsubmit=async e=>{e.preventDefault();try{await call('membership_send_message',{orderId:order.id,message:input.value});input.value='';await loadThreads();}catch(err){notice(err.message,true);}};box.append(form);}
}
if(order.order_stage==='quoted'){const p=document.createElement('p');p.className='order-alert';p.textContent='اطلاعات پرداخت در پیام مدیر ارسال شده است. پس از واریز، دکمه زیر را بزنید تا مدیر پرداخت را بررسی کند و در مرحله بعد ربات فعال شود.';const b=document.createElement('button');b.textContent='پرداخت را انجام داده‌ام';b.onclick=async()=>{try{await call('membership_report_payment',{orderId:order.id});notice('اعلام پرداخت ثبت شد؛ منتظر بررسی مدیر باشید.');await loadThreads();}catch(e){notice(e.message,true);}};box.append(p,b);}
if(order.delivery_due_at){const p=document.createElement('p');p.className='order-muted';p.textContent='موعد ارسال خودکار کد در همین گفت‌وگو: '+new Date(order.delivery_due_at).toLocaleString('fa-IR');box.append(p);}
if(order.order_stage==='delivery_blocked'){const p=document.createElement('p');p.className='order-alert';p.textContent='در حال حاضر کد آماده برای این پلن در مخزن موجود نیست. درخواست شما حذف نشده و پس از تأمین موجودی دوباره بررسی می‌شود.';box.append(p);}
return box;}
async function loadThreads(){const d=await call('membership_thread');const root=$('membershipThreads');root.innerHTML='';if(!d.orders.length){root.textContent='هنوز درخواست عضویتی ندارید.';return;}for(const o of d.orders){root.append(renderMessages(o,d.messages));}}
async function boot(){const {data:{user:u}}=await supabase.auth.getUser();user=u;if(!user){notice('برای انتخاب عضویت ابتدا از صفحه اصلی LangBlue وارد شوید.',true);return;}try{await loadPlans();await loadThreads();}catch(e){notice(e.message||'خطا در دریافت اطلاعات.',true);}setInterval(()=>loadThreads().catch(()=>{}),15000);}
boot();
