function ui_plan_override_fields(container, task, onChange) {
  function fill(name, items, automatic) {
    const field = container.querySelector('select[name=' + name + ']');
    field.replaceChildren(new Option(automatic ? 'Auto (' + automatic.name + ')' : 'Auto', ''),
      ...items.map(item => new Option(item.name, item.id)));
    field.value = items.some(item => item.id == task[name]) ? task[name] : '';
    field.onchange = () => onChange(name, field.value);
  }
  fill('area', area_list(), area_of_auto(task));
  fill('kind', kind_list(), kind_get(area_of(task)?.kind));
}
