-- Назначение выводится из роли владельца. После продажи сохраняется вид сделки.
CREATE VIEW v_listings AS
SELECT p.*, CASE WHEN p.sale_status='Продан' THEN 'Продажа'
                 WHEN c.type_code='seller' THEN 'Продажа'
                 WHEN c.type_code='landlord' THEN 'Аренда' END AS purpose
FROM v_property_details p LEFT JOIN clients c ON c.id=p.owner_id;

CREATE VIEW v_commitments AS
SELECT * FROM operations WHERE status_code <> 'cancelled'
  AND (type_code='sale' OR rent_end IS NULL OR rent_end >= date('now','localtime'));

CREATE TRIGGER listing_owner_insert BEFORE INSERT ON properties
WHEN NEW.owner_id IS NULL OR EXISTS (SELECT 1 FROM clients WHERE id=NEW.owner_id AND type_code NOT IN ('seller','landlord'))
BEGIN SELECT RAISE(ABORT, 'invalid listing owner'); END;

CREATE TRIGGER listing_owner_update BEFORE UPDATE OF owner_id ON properties
WHEN NEW.owner_id IS NOT OLD.owner_id
BEGIN
    SELECT RAISE(ABORT, 'invalid listing owner') WHERE NEW.owner_id IS NULL OR
        EXISTS (SELECT 1 FROM clients WHERE id=NEW.owner_id AND type_code NOT IN ('seller','landlord'));
    SELECT RAISE(ABORT, 'owner locked') WHERE EXISTS (
        SELECT 1 FROM v_commitments o WHERE o.property_id=OLD.id
        AND (o.owner_id IS NOT NULL AND o.owner_id<>NEW.owner_id OR
          (SELECT type_code FROM clients WHERE id=NEW.owner_id)<>
            CASE o.type_code WHEN 'sale' THEN 'seller' ELSE 'landlord' END)
    );
END;

CREATE TRIGGER listing_role_update BEFORE UPDATE OF type_code ON clients
WHEN OLD.type_code<>NEW.type_code
BEGIN
    SELECT RAISE(ABORT, 'role locked') WHERE EXISTS (
        SELECT 1 FROM properties p WHERE p.owner_id=OLD.id AND
        (NEW.type_code NOT IN ('seller','landlord') OR
         EXISTS (SELECT 1 FROM v_commitments o WHERE o.property_id=p.id))
    ) OR EXISTS (SELECT 1 FROM v_commitments WHERE client_id=OLD.id);
END;

-- Общая проверка после записи видит итоговую строку и откатывает весь оператор.
CREATE VIEW v_deal_checks AS
SELECT o.id,
       p.owner_id IS NOT o.owner_id OR a.type_code <>
         CASE o.type_code WHEN 'sale' THEN 'seller' ELSE 'landlord' END AS wrong_owner,
       b.type_code <> CASE o.type_code WHEN 'sale' THEN 'buyer' ELSE 'tenant' END AS wrong_client,
       EXISTS (SELECT 1 FROM v_commitments other WHERE other.property_id=o.property_id
          AND other.id<>o.id AND other.type_code<>o.type_code) AS incompatible
FROM operations o JOIN properties p ON p.id=o.property_id
JOIN clients a ON a.id=o.owner_id JOIN clients b ON b.id=o.client_id;

CREATE TRIGGER listing_deal_insert AFTER INSERT ON operations
BEGIN
    SELECT CASE WHEN wrong_owner OR incompatible THEN RAISE(ABORT, 'wrong listing')
                WHEN wrong_client THEN RAISE(ABORT, 'wrong client') END
    FROM v_deal_checks WHERE id=NEW.id;
END;

CREATE TRIGGER listing_deal_update AFTER UPDATE ON operations
WHEN (NEW.status_code<>'cancelled' OR NEW.property_id<>OLD.property_id OR NEW.type_code<>OLD.type_code
      OR NEW.client_id<>OLD.client_id OR NEW.owner_id IS NOT OLD.owner_id)
 AND (OLD.status_code<>'completed' OR NEW.status_code<>OLD.status_code
     OR NEW.property_id<>OLD.property_id OR NEW.type_code<>OLD.type_code OR NEW.client_id<>OLD.client_id
     OR NEW.owner_id IS NOT OLD.owner_id OR NEW.rent_end IS NOT OLD.rent_end OR NEW.operation_date<>OLD.operation_date)
BEGIN
    SELECT CASE WHEN wrong_owner OR incompatible THEN RAISE(ABORT, 'wrong listing')
                WHEN wrong_client THEN RAISE(ABORT, 'wrong client') END
    FROM v_deal_checks WHERE id=NEW.id;
END;
