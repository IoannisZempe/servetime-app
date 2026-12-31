(() => {
  let installPrompt,
    ready = false;
  const status = document.querySelector('#connection');
  const update = () => {
    status.hidden = navigator.onLine;
    status.textContent = navigator.onLine
      ? ''
      : ready
        ? 'Offline · Recipe links need internet.'
        : 'Offline · Keep this page open while you cook.';
  };
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    document.querySelector('[data-action="install"]')?.remove();
  });
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
  if ('serviceWorker' in navigator && window.isSecureContext && window.top === window.self) {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        ready = true;
        update();
      })
      .catch(() => {
        ready = false;
        update();
      });
  }
  window.Device = {
    installed: () => navigator.standalone || matchMedia('(display-mode: standalone)').matches,
    offlineReady: () => ready,
    async prompt() {
      if (!installPrompt) return false;
      const event = installPrompt;
      installPrompt = null;
      try {
        await event.prompt();
        await event.userChoice;
        return true;
      } catch {
        return false;
      }
    },
  };
})();
