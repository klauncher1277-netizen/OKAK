function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => copyFallback(text));
  }
  return copyFallback(text);
}

function copyFallback(text) {
  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(input);
  input.focus();
  input.select();
  input.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(input);
  return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
}

function selectAndCopy(inputEl, buttonEl, defaultLabel) {
  const text = inputEl.value;
  inputEl.focus();
  inputEl.select();
  inputEl.setSelectionRange(0, text.length);
  return copyToClipboard(text).then(
    () => {
      if (buttonEl) {
        buttonEl.textContent = 'Скопировано!';
        setTimeout(() => { buttonEl.textContent = defaultLabel; }, 2000);
      }
    },
    () => {
      if (buttonEl) buttonEl.textContent = 'Выделите и Ctrl+C';
      inputEl.focus();
      inputEl.select();
    }
  );
}
