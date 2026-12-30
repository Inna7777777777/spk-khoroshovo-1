(async function loadApprovedOperatorProfile() {
  const target = document.getElementById('operator-meta');
  if (!target) return;
  try {
    const response = await fetch('/api/public/privacy/operator', {
      credentials: 'omit',
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error('PROFILE_UNAVAILABLE');
    const payload = await response.json();
    if (payload.configured !== true || !payload.operator) throw new Error('PROFILE_NOT_PUBLISHED');
    const operator = payload.operator;
    const rows = [
      ['Оператор', operator.legalName],
      ['ИНН', operator.inn],
      ['ОГРН', operator.ogrn],
      ['Адрес', operator.address],
      ['Контакт', operator.contact],
      ['Версия политики', operator.policyVersion]
    ].filter(([, value]) => typeof value === 'string' && value.trim());
    target.replaceChildren();
    for (const [label, value] of rows) {
      const strong = document.createElement('b');
      strong.textContent = label + ': ';
      const span = document.createElement('span');
      span.textContent = value;
      target.append(strong, span, document.createElement('br'));
    }
  } catch {
    target.textContent = 'Оператор: СПК «ХОРОШОВО-1». Регистрационные реквизиты, юридический адрес и официальные контакты опубликованы в разделе «Контакты» на главной странице.';
  }
})();
