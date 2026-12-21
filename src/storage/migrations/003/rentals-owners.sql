-- Старые карточки и договоры остаются доступны до уточнения недостающих данных.
ALTER TABLE properties ADD COLUMN owner_id INTEGER REFERENCES clients(id) ON DELETE RESTRICT;
ALTER TABLE operations ADD COLUMN owner_id INTEGER REFERENCES clients(id) ON DELETE RESTRICT
    CHECK (owner_id IS NULL OR owner_id <> client_id);
ALTER TABLE operations ADD COLUMN rent_end TEXT CHECK (rent_end IS NULL OR (
    type_code = 'rent' AND length(rent_end) = 10 AND instr(rent_end, char(0)) = 0
    AND rent_end GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(rent_end, '+0 days') IS rent_end AND rent_end >= operation_date
));
CREATE INDEX idx_property_owner ON properties(owner_id);
CREATE INDEX idx_operation_owner ON operations(owner_id);
CREATE INDEX idx_rental_period ON operations(property_id, operation_date, rent_end)
    WHERE type_code='rent' AND status_code <> 'cancelled';

CREATE VIEW v_rentals AS
SELECT id, property_id, operation_date, rent_end, status_code,
       coalesce(rent_end, '9999-12-31') AS last_day
FROM operations WHERE type_code='rent' AND status_code <> 'cancelled';

-- Обе границы входят в срок. Проверки срабатывают и при параллельной записи.
CREATE TRIGGER rental_insert BEFORE INSERT ON operations
WHEN NEW.type_code='rent' AND NEW.status_code <> 'cancelled'
BEGIN
    SELECT RAISE(ABORT, 'missing rent end') WHERE NEW.rent_end IS NULL;
    SELECT RAISE(ABORT, 'rent overlap') WHERE EXISTS (
        SELECT 1 FROM v_rentals WHERE property_id=NEW.property_id
        AND operation_date<=NEW.rent_end AND last_day>=NEW.operation_date
    );
END;

CREATE TRIGGER rental_update BEFORE UPDATE ON operations
WHEN NEW.type_code='rent' AND NEW.status_code <> 'cancelled'
BEGIN
    SELECT RAISE(ABORT, 'missing rent end') WHERE NEW.rent_end IS NULL;
    SELECT RAISE(ABORT, 'rent overlap') WHERE EXISTS (
        SELECT 1 FROM v_rentals WHERE property_id=NEW.property_id AND id<>OLD.id
        AND operation_date<=NEW.rent_end AND last_day>=NEW.operation_date
    );
END;

CREATE TRIGGER operation_parties_insert BEFORE INSERT ON operations
WHEN NEW.owner_id IS NULL
BEGIN SELECT RAISE(ABORT, 'missing owner'); END;

CREATE TRIGGER operation_parties_update BEFORE UPDATE ON operations
WHEN NEW.owner_id IS NULL AND (OLD.owner_id IS NOT NULL OR NEW.status_code <> 'cancelled')
BEGIN SELECT RAISE(ABORT, 'missing owner'); END;

-- Сохраняем исходного владельца. Отмена продажи возвращает его автоматически.
CREATE VIEW v_property_details AS
SELECT p.*, c.id AS current_owner_id, c.full_name AS owner_name,
       CASE WHEN r.id IS NULL THEN 'Свободен'
            WHEN r.rent_end IS NULL THEN 'Уточнить срок'
            WHEN r.status_code='planned' THEN 'В резерве'
            ELSE 'Сдан' END AS rent_status,
       r.rent_end AS occupied_through
FROM v_property_register p
LEFT JOIN clients c ON c.id = CASE WHEN p.sale_status='Продан' AND p.sales_count=1
    THEN (SELECT o.client_id FROM operations o WHERE o.property_id=p.id
          AND o.type_code='sale' AND o.status_code='completed')
    WHEN p.sale_status<>'Продан' THEN p.owner_id END
LEFT JOIN operations r ON r.id=(
    SELECT id FROM v_rentals WHERE property_id=p.id
      AND date('now','localtime') BETWEEN operation_date AND last_day
    ORDER BY operation_date DESC, id DESC LIMIT 1
);

DROP VIEW v_operation_register;
CREATE VIEW v_operation_register AS
SELECT o.id, o.property_id, o.client_id, o.owner_id, o.type_code, o.status_code,
       o.operation_date, o.rent_end, o.amount_kopecks, p.full_address AS address,
       c.full_name, landlord.full_name AS owner_name, t.name AS type_name, s.name AS status_name
FROM operations AS o
JOIN v_property_register AS p ON p.id=o.property_id
JOIN clients AS c ON c.id=o.client_id
LEFT JOIN clients AS landlord ON landlord.id=o.owner_id
JOIN operation_types AS t ON t.code=o.type_code
JOIN operation_statuses AS s ON s.code=o.status_code;
