import { invalid } from '../domain/errors.mjs';
import { Registry } from '../domain/registries.mjs';
import { calendarDate, choice, clean, identifier } from '../domain/validation.mjs';

export function filters(index, query, dictionaries) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) invalid('query', 'Проверьте параметры поиска.');
  const conditions = [];
  const values = [];
  const fields = index === Registry.OPERATIONS ? ['search', 'kind', 'home', 'client', 'status', 'from', 'to'] : ['search', 'kind'];
  const dateRange = {};
  for (const [field, value] of Object.entries(query)) {
    if (!fields.includes(field)) invalid(field, 'Неизвестный фильтр.');
    if (value === '' || value === undefined) continue;
    if (field === 'search') {
      const term = clean(value, field).toLowerCase();
      if (!term) continue;
      const columns = [['address'], ['full_name', 'phone'], ['address', 'full_name']][index];
      conditions.push('(' + columns.map(column => `contains_ci(${column}, ?)`).join(' OR ') + ')');
      for (const column of columns) {
        const digits = term.replace(/[ ()-]/g, '');
        values.push(column === 'phone' && digits ? digits : term);
      }
    } else if (field === 'kind' || field === 'status') {
      conditions.push(field === 'kind' ? 'type_code = ?' : 'status_code = ?');
      values.push(choice(dictionaries[field === 'kind' ? index : 3], value, field));
    } else if (field === 'home' || field === 'client') {
      conditions.push(field === 'home' ? 'property_id = ?' : 'client_id = ?');
      values.push(identifier(value, field));
    } else {
      dateRange[field] = calendarDate(value, field);
      conditions.push(field === 'from' ? 'operation_date >= ?' : 'operation_date <= ?');
      values.push(dateRange[field]);
    }
  }
  if (dateRange.from > dateRange.to) invalid('from', 'Начальная дата позже конечной.');
  return { where: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '', values };
}
