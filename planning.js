(() => {
  let checkedUser, checkGeneration = 0;
  const dialog = document.getElementById('stockAlertsDialog');
  document.getElementById('closeStockAlerts').addEventListener('click', () => dialog.close());

  function addTable(title, headers, rows) {
    if (!rows.length) return;
    const heading = document.createElement('h3');
    heading.textContent = title;
    const wrapper = document.createElement('div');
    wrapper.className = 'stock-scroll';
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const label of headers) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      header.append(th);
    }
    const body = table.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      for (const value of values) row.insertCell().textContent = value;
    }
    wrapper.append(table);
    document.getElementById('stockAlertsContent').append(heading, wrapper);
  }


  const content = document.getElementById('stockAlertsContent');
  const allowed = () => isAdmin() && canPermission('read') && !document.getElementById('appShell').hidden;
  function reset() {
    checkedUser = undefined;
    checkGeneration++;
    if (dialog.open) dialog.close();
    content.replaceChildren();
  }

  async function check(manual) {
    if (!allowed()) return reset();
    const id = session.user.id;
    if (!manual && id === checkedUser) return;
    if (checkedUser !== id) reset();
    checkedUser = id;
    const ticket = ++checkGeneration;
    const current = () => ticket === checkGeneration && allowed() && session.user.id === id;
    try {
      const { data, error } = await client.rpc('gestock_alerts');
      if (!current()) return;
      if (error) throw new Error(error.message);
      const empty = !data.expiries.length && !data.minimums.length;
      if (empty && !manual) return;
      document.getElementById('stockAlertsTitle').textContent = manual ? 'ALERTAS' : 'NOVOS ALERTAS';
      content.replaceChildren();
      if (empty) content.textContent = 'Não existem alertas ativos.';
      const format = value => BigInt(value).toLocaleString('pt-PT');
      addTable('Stock baixo ou esgotado · Armazém de Saúde',
        ['Material', 'Marca', 'Disponível', 'Limite de alerta'],
        data.minimums.map(item => [item.name, item.brand, format(item.available), format(item.minimum)]));
      addTable('Lotes vencidos ou a vencer no próximo mês',
        ['Material', 'Marca', 'Lote', 'Validade', 'Armazém', 'Posto Médico'],
        data.expiries.map(lot => [lot.name, lot.brand, lot.lot, lot.expiry.split('-').reverse().join('/'),
          format(lot.central), format(lot.medical)]));
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    } catch {
      if (current()) notify('Não foi possível consultar os alertas de stock.');
    }
  }
  window.addEventListener('gestock:session', () => check(false));
  window.addEventListener('gestock:alerts', () => check(true));
  window.addEventListener('gestock:render', () => {
    if (checkedUser && (!allowed() || checkedUser !== session.user.id)) reset();
  });
})();
