-- Старые карточки без номера сохраняем. Уточнить номер нужно при редактировании.
ALTER TABLE properties ADD COLUMN apartment_no INTEGER
    CHECK (apartment_no IS NULL OR (type_code <> 'house' AND apartment_no BETWEEN 1 AND 999999));

CREATE TRIGGER properties_unit_insert BEFORE INSERT ON properties
WHEN NEW.type_code IN ('apartment', 'room') AND NEW.apartment_no IS NULL
BEGIN SELECT RAISE(ABORT, 'missing apartment number'); END;

CREATE TRIGGER properties_unit_update BEFORE UPDATE ON properties
WHEN NEW.type_code IN ('apartment', 'room') AND NEW.apartment_no IS NULL
BEGIN SELECT RAISE(ABORT, 'missing apartment number'); END;

-- Проверка в самом операторе записи. В старых файлах уже могут быть повторы.
CREATE INDEX idx_property_sales ON operations(property_id, status_code)
    WHERE type_code = 'sale' AND status_code IN ('planned', 'completed');

CREATE VIEW v_active_sales AS
SELECT id, property_id, status_code FROM operations
WHERE type_code = 'sale' AND status_code IN ('planned', 'completed');

CREATE TRIGGER operations_sale_insert BEFORE INSERT ON operations
WHEN NEW.type_code = 'sale' AND NEW.status_code IN ('planned', 'completed')
  AND EXISTS (SELECT 1 FROM v_active_sales WHERE property_id = NEW.property_id)
BEGIN SELECT RAISE(ABORT, 'sale already exists'); END;

CREATE TRIGGER operations_sale_update BEFORE UPDATE ON operations
WHEN NEW.type_code = 'sale' AND NEW.status_code IN ('planned', 'completed')
  AND (OLD.type_code <> NEW.type_code OR OLD.property_id <> NEW.property_id
       OR OLD.status_code <> NEW.status_code)
  AND EXISTS (SELECT 1 FROM v_active_sales WHERE property_id = NEW.property_id AND id <> OLD.id)
BEGIN SELECT RAISE(ABORT, 'sale already exists'); END;

CREATE VIEW v_property_register AS
SELECT p.*,
       p.address || coalesce(', кв. ' || p.apartment_no, '') AS full_address,
       CASE WHEN EXISTS (SELECT 1 FROM v_active_sales s WHERE s.property_id = p.id AND s.status_code = 'completed')
                 THEN 'Продан'
            WHEN EXISTS (SELECT 1 FROM v_active_sales s WHERE s.property_id = p.id AND s.status_code = 'planned')
                 THEN 'В резерве'
            ELSE 'Доступен' END AS sale_status,
       (SELECT count(*) FROM v_active_sales s WHERE s.property_id = p.id) AS sales_count
FROM properties p;

DROP VIEW v_operation_register;
CREATE VIEW v_operation_register AS
SELECT o.id, o.property_id, o.client_id, o.type_code, o.status_code,
       o.operation_date, o.amount_kopecks, p.full_address AS address, c.full_name,
       t.name AS type_name, s.name AS status_name
FROM operations AS o
JOIN v_property_register AS p ON p.id = o.property_id
JOIN clients AS c ON c.id = o.client_id
JOIN operation_types AS t ON t.code = o.type_code
JOIN operation_statuses AS s ON s.code = o.status_code;
