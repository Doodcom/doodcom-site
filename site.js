// The menu, on every page.
(function () {
  // Signed in on doodcom.com/account: show the username instead of Register / Sign in.
  try {
    for (var key of ['doodcom-main', 'doodcom-hub']) {
      var s = JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(key) || 'null');
      var u = s && (s.user || (s.currentSession && s.currentSession.user));
      if (!u) continue;
      var name = (u.user_metadata && u.user_metadata.username) || (u.email || '').split('@')[0];
      document.querySelectorAll('#nav [data-me]').forEach(function (me) {
        me.textContent = name || 'My account'; me.title = 'My account'; me.hidden = false;
      });
      document.querySelectorAll('#nav [data-out]').forEach(function (a) { a.hidden = true; });
      break;
    }
  } catch (e) {}
  var nav = document.getElementById('nav'), burger = document.getElementById('burger'), drawer = document.getElementById('drawer');
  function open(on) { drawer.classList.toggle('open', on); burger.setAttribute('aria-expanded', on); burger.setAttribute('aria-label', on ? 'Close the menu' : 'Open the menu'); }
  burger.addEventListener('click', function () { open(!drawer.classList.contains('open')); });
  drawer.addEventListener('click', function (e) { if (e.target.closest('a')) open(false); });
  addEventListener('keydown', function (e) { if (e.key === 'Escape' && drawer.classList.contains('open')) { open(false); burger.focus(); } });
  addEventListener('scroll', function () { nav.classList.toggle('stuck', scrollY > 10); }, { passive: true });
})();
