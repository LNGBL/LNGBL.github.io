const field=document.getElementById('postText');
const tools=document.getElementById('writingTools');
if(field&&tools){
 const snippets={
  prompt:"A question I have been thinking about is…\n\nWhat makes this interesting to me is…\n\nI'd like to hear how others see it.",
  quote:"“Add a short quotation here.”\n\n— Source",
  outline:"Topic:\n\nMain idea:\n\nOne example:\n\nQuestion for the community:"
 };
 tools.addEventListener('click',event=>{
  const button=event.target.closest('[data-insert]');
  if(!button||field.disabled)return;
  const value=snippets[button.dataset.insert];if(!value)return;
  const start=field.selectionStart??field.value.length,end=field.selectionEnd??field.value.length;
  const before=field.value.slice(0,start),after=field.value.slice(end);
  const spacer=before&&!before.endsWith('\n')?'\n\n':'';
  field.value=before+spacer+value+after;
  const cursor=(before+spacer+value).length;
  field.focus();field.setSelectionRange(cursor,cursor);
  field.dispatchEvent(new Event('input',{bubbles:true}));
 });
}
