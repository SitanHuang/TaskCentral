function fzy_compile(q) {
  if (q.indexOf('\\v') == 0)
    return new RegExp(q.substring(2));
  q = ("^[^.]*" + q
    .replace(/\*/g, '␞')
    .replace(/\./g, '[^.]*\\.[^.]*')
    .replace(/([a-z])/gi, '[^.]*$1[^.]*') + '[^.]*$')
    .replace(/\[\^\.\]\*\[\^\.\]\*/g, '[^.]*')
    .replace(/\[\^\.\]\*\.\*/g, '.*')
    .replace(/␞/g, '.*?');

  return new RegExp(q, 'i');
}

function fzy_compile_name(q) {
  if (q.indexOf('\\v') == 0)
    return new RegExp(q.substring(2));
  else
    return new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function task_search_matcher(query) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return task => {
    const text = (task.name + ' ' + (task.project || '')).toLowerCase();
    return words.every(word => text.includes(word));
  };
}

function project_choice_matcher(pattern) {
  const glob = fzy_compile(pattern || '*');
  const term = pattern.toLowerCase();
  return name => name.toLowerCase().includes(term) || glob.test(name);
}
