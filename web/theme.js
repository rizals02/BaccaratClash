// Runs before the page is drawn, so that a saved choice does not flash the other theme first.
try {
  const saved = localStorage.getItem('clash.theme');
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;
} catch { /* follow the system */ }
