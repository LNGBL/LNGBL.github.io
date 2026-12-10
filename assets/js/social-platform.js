(() => {
  const rulesDialog = document.getElementById('rulesDialog');
  const reportDialog = document.getElementById('reportDialog');
  const rulesForm = document.getElementById('rulesForm');
  const agree = document.getElementById('agreeRules');
  const composer = document.getElementById('composer');
  const postText = document.getElementById('postText');
  const counter = document.getElementById('counter');
  const postList = document.getElementById('postList');
  const toast = document.getElementById('toast');
  let activeReportPost = null;
  let toastTimer;

  // Preview-only gate. Production must persist acceptance server-side before enabling account actions.
  if (!sessionStorage.getItem('lb-preview-rules-accepted')) rulesDialog.showModal();

  function notify(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  }

  rulesForm.addEventListener('submit', event => {
    if (!agree.checked) { event.preventDefault(); return; }
    sessionStorage.setItem('lb-preview-rules-accepted', 'yes');
    rulesDialog.close();
    event.preventDefault();
  });

  postText.addEventListener('input', () => {
    counter.textContent = postText.value.length + ' / 1200';
  });

  composer.addEventListener('submit', event => {
    event.preventDefault();
    const value = postText.value.trim();
    if (!value) return;
    const language = document.getElementById('postLanguage').value;
    const post = document.createElement('article');
    post.className = 'post card';
    post.dataset.language = language;
    const head = document.createElement('div');
    head.className = 'post-head';
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = 'Y';
    const identity = document.createElement('div');
    identity.className = 'identity';
    const name = document.createElement('strong');
    name.textContent = 'You';
    const handle = document.createElement('span');
    handle.textContent = language === 'fa' ? '@you · فارسی' : '@you · English';
    identity.append(name, handle);
    head.append(avatar, identity);
    const copy = document.createElement('p');
    copy.className = 'post-copy';
    copy.textContent = value;
    if (language === 'fa') copy.dir = 'rtl';
    const actions = document.createElement('div');
    actions.className = 'post-actions';
    [['reply','↩ Reply'],['like','♡ Like'],['report','⚑ Report']].forEach(([action,label]) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'action-button'; button.dataset.action = action; button.textContent = label;
      actions.append(button);
    });
    post.append(head, copy, actions);
    postList.prepend(post);
    composer.reset();
    counter.textContent = '0 / 1200';
    notify('Preview post added locally. It has not been published to a server.');
  });

  postList.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const post = button.closest('.post');
    if (button.dataset.action === 'like') {
      button.classList.toggle('liked');
      button.textContent = button.classList.contains('liked') ? '♥ Liked' : '♡ Like';
    } else if (button.dataset.action === 'reply') {
      notify('Replies are part of the next backend implementation phase.');
    } else if (button.dataset.action === 'report') {
      activeReportPost = post;
      reportDialog.showModal();
    }
  });

  document.getElementById('reportForm').addEventListener('submit', event => {
    if (event.submitter?.value !== 'report') return;
    event.preventDefault();
    const reason = document.getElementById('reportReason').value;
    if (activeReportPost) activeReportPost.dataset.reported = 'true';
    reportDialog.close();
    notify('Preview report recorded locally. No token was deducted.');
    activeReportPost = null;
    // Production: submit a private report to the moderation queue; never punish from report count alone.
    void reason;
  });

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(item => {
      item.classList.toggle('active', item === tab);
      item.setAttribute('aria-selected', item === tab ? 'true' : 'false');
    });
    notify(tab.textContent + ' feed preview selected.');
  }));
})();