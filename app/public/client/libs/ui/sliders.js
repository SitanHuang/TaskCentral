for (const input of document.querySelectorAll('.progress-num-input input[type=range]')) {
  const button = input.nextElementSibling;
  function display() {
    const percent = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100;
    input.style.setProperty('--range-position', percent + '%');
    button.textContent = input.value;
  }

  $(input).on('input change', display);
  display();
  button.onclick = async () => {
    const min = Number(input.min), max = Number(input.max);
    const value = await ui_prompt(`Enter ${input.name} (${min}–${max})`, input.value,
      { input: 'number', min, max, valMinMax: true });
    if (value === null || value === '') return;
    input.value = value;
    $(input).trigger('change');
    if (input.closest('#add-form')) ui_home_add_input_focus();
  };
}
