(() => {
  const key = 'gestock.theme';
  const root = document.documentElement;
  const moon = '<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>';
  const sun = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>';
  function apply(value) {
    const dark = value === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    for (const button of document.querySelectorAll('.theme-toggle')) {
      button.title = dark ? 'Ativar modo claro' : 'Ativar modo noite';
      button.setAttribute('aria-pressed', String(dark));
      button.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (dark ? sun : moon) + '</svg>';
    }
  }
  try { apply(localStorage.getItem(key)); } catch { apply('light'); }
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    for (const button of document.querySelectorAll('.theme-toggle')) {
      button.addEventListener('click', () => {
        apply(root.dataset.theme === 'dark' ? 'light' : 'dark');
        try { localStorage.setItem(key, root.dataset.theme); } catch { /* Session only */ }
      });
    }
  });
})();
