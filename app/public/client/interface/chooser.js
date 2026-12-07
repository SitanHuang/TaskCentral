window.InterfaceChooser = (() => {
  const assets = new URL('.', document.currentScript.src);
  const options = [
    { name: 'Classic', value: false, image: 'classic.png', description: 'The original layout keeps tabs across the top and saved filters above your task list. Open a task to edit its details in one form.' },
    { name: 'Workspace', value: true, image: 'workspace.png', description: 'Browse tasks by project or find a task by name from any view. On a phone, switch between Home, Log, and Plan from the bottom bar.' }
  ];
  let firstVisitDialog;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function render(container, dialog) {
    const current = document.body.dataset.interface === 'workspace';
    let saved = back.data.settings.workspace;
    let selection = dialog ? undefined : saved ?? current;
    let saving = false;

    const form = element('form', 'tc-interface');
    const title = element(dialog ? 'h2' : 'h3', 'tc-interface-title', dialog ? 'Choose your interface' : 'Interface');
    const group = element('fieldset', 'tc-interface-group');
    const cards = element('div', 'tc-interface-cards');
    group.append(element('legend', 'tc-interface-visually-hidden', 'Available interfaces'), cards);
    const controls = options.map(option => {
      const card = element('label', 'tc-interface-card');
      const preview = element('img', 'tc-interface-preview');
      preview.alt = '';
      preview.loading = 'lazy';
      preview.src = new URL(option.image, assets).href;
      const text = element('span', 'tc-interface-copy');
      const header = element('span', 'tc-interface-card-heading');
      const radio = element('input', 'tc-interface-radio');
      radio.type = 'radio';
      radio.name = 'taskcentral-interface';
      radio.value = option.name;
      radio.checked = selection === option.value;
      const state = element('small', 'tc-interface-state');
      header.append(radio, element('strong', '', option.name), state);
      text.append(header, element('span', 'tc-interface-description', option.description));
      card.append(preview, text);
      cards.append(card);
      radio.addEventListener('change', () => {
        selection = option.value;
        message.textContent = '';
        update();
      });
      return {option, radio, state};
    });
    const footer = element('div', 'tc-interface-footer');
    const confirm = element('button', 'tc-interface-confirm');
    const message = element('p', 'tc-interface-message');
    confirm.type = 'submit';
    message.setAttribute('role', 'status');
    message.setAttribute('aria-live', 'polite');

    form.append(title);
    if (dialog) {
      title.id = 'tc-interface-dialog-title';
      title.tabIndex = -1;
      title.autofocus = true;
      dialog.setAttribute('aria-labelledby', title.id);
    }
    form.append(element('p', 'tc-interface-help', 'Both layouts use the same tasks and time log. You can switch at any time.'));
    form.append(group, footer);
    if (!back.su) footer.append(message, confirm);
    container.replaceChildren(form);

    function update() {
      for (const {option, radio, state} of controls) {
        state.textContent = option.value === current ? 'Current' : option.value === saved ? 'Saved' : '';
        state.hidden = !state.textContent;
        radio.disabled = Boolean(back.su) || saving;
      }
      const selected = options.find(option => option.value === selection);
      confirm.hidden = !dialog && selection === saved && selection === current;
      confirm.disabled = saving || !selected || confirm.hidden;
      confirm.textContent = saving ? 'Saving…' : selected ? 'Use ' + selected.name : 'Continue';
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (back.su || confirm.disabled || saving) return;
      saving = true;
      message.textContent = '';
      update();
      try {
        await back.save_interface(selection);
      } catch (error) {
        saving = false;
        update();
        message.textContent = 'Your choice could not be saved. Try again.';
        console.error('Could not save the interface preference.', error);
        confirm.focus();
        return;
      }
      if (selection !== current) {
        location.reload();
        return;
      }
      saved = selection;
      saving = false;
      update();
      if (dialog) dialog.close();
      else {
        message.textContent = 'Interface saved.';
        controls.find(({option}) => option.value === selection).radio.focus();
      }
    });
    update();
  }

  function firstVisit() {
    if (back.su || back.data.settings.workspace !== undefined || firstVisitDialog) return;
    const dialog = element('dialog', 'tc-interface-dialog');
    firstVisitDialog = dialog;
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.addEventListener('close', () => {
      dialog.remove();
      firstVisitDialog = undefined;
    }, {once:true});
    document.body.append(dialog);
    render(dialog, dialog);
    dialog.showModal();
  }

  function settings(container) {
    render(container);
  }

  return {firstVisit, settings};
})();
