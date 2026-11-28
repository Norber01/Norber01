/* "Install app" buttons.
 *
 * Android (Chrome, Samsung Internet, Edge): the browser offers to install the app; we keep that
 * offer and show our own buttons, which open it. Chrome then builds a real app for the phone
 * (no "unknown app" warning, no Play Store needed).
 * iPhone/iPad: browsers can't install from a button, so the buttons show the
 * "Share → Add to Home Screen" steps instead.
 * The buttons stay hidden when the app is already installed (opened from its icon or the APK).
 */
(function () {
  'use strict';

  const buttons = Array.from(document.querySelectorAll('[data-install]'));
  const help = document.getElementById('installHelp');
  if (!buttons.length) return;

  const installed = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true;
  const isApple = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  let offer = null;

  function show(on) {
    buttons.forEach(b => { b.hidden = !on; });
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    offer = e;
    show(!installed());
  });

  window.addEventListener('appinstalled', () => {
    offer = null;
    show(false);
  });

  if (isApple && !installed()) show(true);

  buttons.forEach(b => b.addEventListener('click', async () => {
    if (offer) {
      const prompt = offer;
      offer = null;
      prompt.prompt();
      const choice = await prompt.userChoice.catch(() => null);
      if (choice && choice.outcome === 'accepted') show(false);
      return;
    }
    if (help && typeof help.showModal === 'function') help.showModal();
  }));

  if (help) {
    help.querySelector('button').addEventListener('click', () => help.close());
  }
})();
