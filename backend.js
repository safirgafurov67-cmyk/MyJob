(function () {
  firebase.initializeApp(window.FIREBASE_CONFIG);
  var auth = firebase.auth(), fs = firebase.firestore(), P = (window.Capacitor && Capacitor.Plugins) || {};
  try { fs.enablePersistence({ synchronizeTabs: true }).catch(function () {}); } catch (e) {}

  window.notify = function (m) {
    try {
      if (P.LocalNotifications) P.LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 2e9), title: 'My Job', body: m }] }).catch(function () {});
      else if (window.Notification && Notification.permission === 'granted') new Notification('My Job', { body: m });
    } catch (e) {}
  };
  try { if (P.LocalNotifications) P.LocalNotifications.requestPermissions(); } catch (e) {}

  window.syncReminders = function (tasks) {
    var LN = P.LocalNotifications; if (!LN) return;
    function hid(str) { var h = 0; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return Math.abs(h) % 2000000000; }
    var now = Date.now(), list = [];
    tasks.forEach(function (t) {
      if (t.done || !t.date) return;
      var d = new Date(t.date + 'T' + (t.tm || '09:00') + ':00').getTime();
      [[d - 9e5, 'Скоро срок: '], [d, 'Срок вышел: ']].forEach(function (x, k) {
        if (x[0] > now) list.push({ id: hid(t.id + t.date + k), title: 'My Job', body: x[1] + t.title, schedule: { at: new Date(x[0]) } });
      });
    });
    list.sort(function (a, b) { return a.schedule.at - b.schedule.at; });
    LN.getPending().then(function (r) { return r.notifications.length ? LN.cancel({ notifications: r.notifications }) : null; })
      .then(function () { if (list.length) return LN.schedule({ notifications: list.slice(0, 60) }); }).catch(function () {});
  };

  var dl = { save: function (o) {
    if (P.Filesystem && P.Share) return P.Filesystem.writeFile({ path: o.filename, data: o.data, directory: 'CACHE', encoding: 'utf8' }).then(function (r) { return P.Share.share({ title: o.filename, url: r.uri }); });
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([o.data], { type: 'text/csv' })); a.download = o.filename;
    document.body.appendChild(a); a.click(); a.remove(); return Promise.resolve();
  } };

  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:99;background:var(--bg);color:var(--tx);overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 24px) 16px 24px';
  document.body.appendChild(box);
  var so = document.createElement('div');
  so.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 6px);right:10px;z-index:50;display:none;gap:6px';
  so.innerHTML = '<button style="font-size:12px;padding:4px 8px" onclick="__out()">Выйти</button><button style="font-size:12px;padding:4px 8px" onclick="__del()">Удалить аккаунт</button>';
  document.body.appendChild(so);
  var cur = null;
  window.__out = function () { auth.signOut(); };
  window.__del = function () {
    var u = auth.currentUser; if (!u || !cur) return;
    if (!confirm('Удалить аккаунт и данные? Это нельзя отменить.' + (cur.role === 'director' ? ' Будут удалены все данные компании.' : ''))) return;
    var pw = prompt('Введите пароль для подтверждения'); if (!pw) return;
    var org = fs.collection('orgs').doc(cur.orgId);
    function wipe(c) { return org.collection(c).get().then(function (q) { return Promise.all(q.docs.map(function (d) { return d.ref.delete(); })); }); }
    u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, pw)).then(function () {
      if (cur.role === 'director') return Promise.all(['tasks', 'emps', 'notes', 'log'].map(wipe)).then(function () { return org.delete(); });
      return fs.doc('users/' + u.uid).get().then(function (s) { var e = s.data().empId; return e ? org.collection('emps').doc(e).update({ uid: '' }) : null; });
    }).then(function () { return fs.doc('users/' + u.uid).delete(); })
      .then(function () { return u.delete(); })
      .then(function () { alert('Аккаунт удалён'); location.reload(); })
      .catch(function () { alert('Не удалось удалить. Проверьте пароль и связь и повторите.'); });
  };

  var mode = 'in', role = 'director', msg = '';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function field(id, ph, type) { return '<input id="' + id + '" type="' + (type || 'text') + '" placeholder="' + ph + '" style="width:100%;margin-bottom:8px">'; }
  function v(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
  function shell(inner) {
    box.style.display = 'block'; so.style.display = 'none';
    box.innerHTML = '<div style="max-width:380px;margin:0 auto"><h1 style="margin:0 0 4px">My Job</h1><p class="mu">Задачи и команда</p>' + inner + (msg ? '<p class="er">' + esc(msg) + '</p>' : '') + '</div>';
  }
  function showAuth() {
    shell(field('em', 'Почта', 'email') + field('pw', 'Пароль (от 6 знаков)', 'password') +
      '<button class="p" style="width:100%" onclick="__go()">' + (mode === 'in' ? 'Войти' : 'Создать аккаунт') + '</button>' +
      '<p><button class="g" onclick="__sw()">' + (mode === 'in' ? 'Нет аккаунта? Регистрация' : 'Уже есть аккаунт? Войти') + '</button></p>' +
      (mode === 'in' ? '<p><button class="g" onclick="__reset()">Забыли пароль?</button></p>' : ''));
  }
  function showProfile() {
    shell('<p>Кто вы?</p><label><input type="radio" name="r" ' + (role === 'director' ? 'checked' : '') + ' onchange="__role(\'director\')"> Директор (создать компанию)</label><br>' +
      '<label><input type="radio" name="r" ' + (role === 'employee' ? 'checked' : '') + ' onchange="__role(\'employee\')"> Сотрудник (есть код компании)</label>' +
      '<div style="margin:12px 0">' + (role === 'employee' ? field('code', 'Код компании') : '') + '</div>' +
      '<button class="p" style="width:100%" onclick="__prof()">Продолжить</button>');
  }
  window.__sw = function () { mode = mode === 'in' ? 'up' : 'in'; msg = ''; showAuth(); };
  window.__role = function (r) { role = r; msg = ''; showProfile(); };
  window.__reset = function () { var e = v('em'); if (!e) { msg = 'Введите почту'; showAuth(); return; } auth.sendPasswordResetEmail(e).then(function () { msg = 'Письмо для сброса отправлено'; showAuth(); }, function () { msg = 'Не удалось отправить письмо'; showAuth(); }); };
  window.__go = function () {
    var e = v('em'), p = document.getElementById('pw').value; msg = '';
    (mode === 'in' ? auth.signInWithEmailAndPassword(e, p) : auth.createUserWithEmailAndPassword(e, p)).catch(function (x) {
      msg = /weak/.test(x.code) ? 'Пароль слишком короткий' : /email-already/.test(x.code) ? 'Эта почта уже зарегистрирована' : /invalid-email/.test(x.code) ? 'Неверная почта' : mode === 'in' ? 'Неверная почта или пароль' : 'Не удалось создать аккаунт';
      showAuth(); document.getElementById('em').value = e;
    });
  };
  window.__prof = function () {
    var u = auth.currentUser; if (!u) return; msg = '';
    if (role === 'director') {
      var code = Math.random().toString(36).slice(2, 8).toUpperCase();
      fs.doc('orgs/' + code).set({ ownerUid: u.uid, createdAt: Date.now() })
        .then(function () { return fs.doc('users/' + u.uid).set({ orgId: code, role: 'director', empId: '' }); })
        .then(function () { route(u); }).catch(function (e) { msg = 'Ошибка: ' + (e && e.code ? e.code : e); showProfile(); });
    } else {
      var c = v('code').toUpperCase(); if (!c) { msg = 'Введите код'; showProfile(); return; }
      fs.doc('users/' + u.uid).set({ orgId: c, role: 'employee', empId: '' })
        .then(function () { route(u); }).catch(function (e) { msg = 'Ошибка: ' + (e && e.code ? e.code : e); showProfile(); });
    }
  };
  function start(u, d) {
    var org = fs.collection('orgs').doc(d.orgId);
    window.orgCode = d.orgId;
    window.onLink = function (i, on) { fs.doc('users/' + u.uid).update({ empId: on ? i : '' }).catch(function () {}); };
    cur = d; box.style.display = 'none'; so.style.display = 'flex';
    window.startApp({ dbh: { collection: function (c) { return org.collection(c); } }, uid: u.uid, role: d.role, dl: dl });
  }
  function route(u) {
    fs.doc('users/' + u.uid).get().then(function (s) { if (s.exists) start(u, s.data()); else showProfile(); }, function () { msg = 'Нет связи с сервером'; showAuth(); });
  }
  auth.onAuthStateChanged(function (u) { if (u) route(u); else { window.location.hash = ''; showAuth(); } });
})();
