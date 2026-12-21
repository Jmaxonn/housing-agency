import { invalid } from '../domain/errors.mjs';
import { Registry } from '../domain/registries.mjs';
import { calendarDate, choice, clean, identifier } from '../domain/validation.mjs';

export function filters(index, query, dictionaries) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) invalid('query', 'Проверьте параметры поиска.');
  const conditions = [];
  const values = [];
  const fields = index === Registry.OPERATIONS ? ['search', 'kind', 'home', 'client', 'status', 'from', 'to'] : ['search', 'kind'];
  const dateRange = {};
  if (index === Registry.PROPERTIES) fields.push('purpose', 'listingStatus', 'saleStatus', 'rentStatus');
  if (index === Registry.CLIENTS) fields.push('owners');
  for (const [field, value] of Object.entries(query)) {
    if (!fields.includes(field)) invalid(field, 'Неизвестный фильтр.');
    if (value === '' || value === undefined) continue;
    if (field === 'search') {
      const term = clean(value, field).toLowerCase();
      if (!term) continue;
      const columns = [['full_address', 'owner_name'], ['full_name', 'phone'], ['address', 'full_name', 'owner_name']][index];
      conditions.push('(' + columns.map(column => `contains_ci(${column}, ?)`).join(' OR ') + ')');
      for (const column of columns) {
        const digits = term.replace(/[ ()-]/g, '');
        values.push(column === 'phone' && digits ? digits : term);
      }
    } else if (field === 'owners') {
      if (value !== '1') invalid(field, 'Для отбора владельцев укажите 1.');
      conditions.push("type_code IN ('seller','landlord')");
    } else if (field === 'purpose') {
      if (!['Аренда', 'Продажа'].includes(value)) invalid(field, 'Выберите назначение объекта.');
      conditions.push('purpose = ?');
      values.push(value);
    } else if (field === 'listingStatus') {
      if (!['Свободен', 'В резерве', 'Сдан', 'Уточнить срок', 'Доступен', 'Продан'].includes(value)) invalid(field, 'Выберите статус объекта.');
      conditions.push("CASE purpose WHEN 'Аренда' THEN rent_status WHEN 'Продажа' THEN sale_status END = ?");
      values.push(value);
    } else if (field === 'rentStatus') {
      if (!['Свободен', 'В резерве', 'Сдан', 'Уточнить срок'].includes(value)) invalid(field, 'Выберите статус аренды.');
      conditions.push("purpose='Аренда' AND rent_status = ?");
      values.push(value);
    } else if (field === 'saleStatus') {
      if (!['Доступен', 'В резерве', 'Продан'].includes(value)) invalid(field, 'Выберите статус продажи.');
      conditions.push("purpose='Продажа' AND sale_status = ?");
      values.push(value);
    } else if (field === 'kind' || field === 'status') {
      conditions.push(field === 'kind' ? 'type_code = ?' : 'status_code = ?');
      values.push(choice(dictionaries[field === 'kind' ? index : 3], value, field));
    } else if (field === 'home' || field === 'client') {
      conditions.push(field === 'home' ? 'property_id = ?' : '? IN (client_id, owner_id)');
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
