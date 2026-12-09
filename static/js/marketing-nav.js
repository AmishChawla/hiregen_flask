(() => {
  const header = document.querySelector('.marketing-header');
  if (!header) return;

  document.addEventListener('click', event => {
    header.querySelectorAll('details[open]').forEach(disclosure => {
      if (!disclosure.contains(event.target)) disclosure.open = false;
    });
  });

  header.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const disclosure = event.target.closest('details[open]');
    if (!disclosure) return;

    disclosure.open = false;
    disclosure.querySelector('summary').focus();
  });
})();
