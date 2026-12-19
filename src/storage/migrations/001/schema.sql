-- Версия 1. Выполняется внутри транзакции после включения foreign_keys.
CREATE TABLE property_types (
    code TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE client_types (
    code TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE operation_types (
    code TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE operation_statuses (
    code TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id BETWEEN 1 AND 9007199254740991),
    type_code TEXT NOT NULL REFERENCES property_types(code)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    address TEXT NOT NULL CHECK (
        length(address) BETWEEN 1 AND 250 AND instr(address, char(0)) = 0
        AND address = trim(address, char(9,10,11,12,13,32,160,8239,12288))
    ),
    area_centi_m2 INTEGER NOT NULL CHECK (area_centi_m2 BETWEEN 1 AND 9007199254740991),
    offer_price_kopecks INTEGER NOT NULL CHECK (offer_price_kopecks BETWEEN 1 AND 999999999999)
) STRICT;

CREATE TABLE clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id BETWEEN 1 AND 9007199254740991),
    type_code TEXT NOT NULL REFERENCES client_types(code)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    full_name TEXT NOT NULL CHECK (
        length(full_name) BETWEEN 1 AND 150 AND instr(full_name, char(0)) = 0
        AND full_name = trim(full_name, char(9,10,11,12,13,32,160,8239,12288))
    ),
    phone TEXT NOT NULL CHECK (
        instr(phone, char(0)) = 0
        AND length(phone) - (substr(phone, 1, 1) = '+') BETWEEN 10 AND 15
        AND substr(phone, 1 + (substr(phone, 1, 1) = '+')) NOT GLOB '*[^0-9]*'
    ),
    email TEXT CHECK (email IS NULL OR (
        instr(email, char(0)) = 0 AND email GLOB '?*@?*'
        AND email NOT GLOB '*@*@*'
        AND email NOT GLOB ('*[' || char(9,10,11,12,13,32,160,8239,12288) || ']*')
    ))
) STRICT;

CREATE TABLE operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id BETWEEN 1 AND 9007199254740991),
    property_id INTEGER NOT NULL REFERENCES properties(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    client_id INTEGER NOT NULL REFERENCES clients(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    type_code TEXT NOT NULL REFERENCES operation_types(code)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    status_code TEXT NOT NULL DEFAULT 'planned' REFERENCES operation_statuses(code)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    operation_date TEXT NOT NULL CHECK (
        length(operation_date) = 10 AND instr(operation_date, char(0)) = 0
        AND operation_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND operation_date >= '0001-01-01'
        AND date(operation_date, '+0 days') IS operation_date
    ),
    amount_kopecks INTEGER NOT NULL CHECK (amount_kopecks BETWEEN 1 AND 999999999999)
) STRICT;

CREATE INDEX idx_properties_type ON properties(type_code);
CREATE INDEX idx_clients_type ON clients(type_code);
CREATE INDEX idx_operations_property_date ON operations(property_id, operation_date DESC, id DESC);
CREATE INDEX idx_operations_client_date ON operations(client_id, operation_date DESC, id DESC);
CREATE INDEX idx_operations_status_date ON operations(status_code, operation_date DESC, id DESC);
CREATE INDEX idx_operations_type_date ON operations(type_code, operation_date DESC, id DESC);
CREATE INDEX idx_operations_date ON operations(operation_date DESC, id DESC);

-- Проверяем и запись через псевдоним rowid, поэтому триггер срабатывает на любой UPDATE.
CREATE TRIGGER properties_keep_id BEFORE UPDATE ON properties
WHEN NEW.id <> OLD.id BEGIN SELECT RAISE(ABORT, 'immutable property id'); END;
CREATE TRIGGER clients_keep_id BEFORE UPDATE ON clients
WHEN NEW.id <> OLD.id BEGIN SELECT RAISE(ABORT, 'immutable client id'); END;
CREATE TRIGGER operations_keep_id BEFORE UPDATE ON operations
WHEN NEW.id <> OLD.id BEGIN SELECT RAISE(ABORT, 'immutable operation id'); END;

CREATE VIEW v_operation_register AS
SELECT o.id, o.property_id, o.client_id, o.type_code, o.status_code,
       o.operation_date, o.amount_kopecks, p.address, c.full_name,
       t.name AS type_name, s.name AS status_name
FROM operations AS o
JOIN properties AS p ON p.id = o.property_id
JOIN clients AS c ON c.id = o.client_id
JOIN operation_types AS t ON t.code = o.type_code
JOIN operation_statuses AS s ON s.code = o.status_code;

CREATE VIEW v_daily_completed_operations AS
SELECT operation_date, type_code, count(*) AS operation_count,
       sum(amount_kopecks) AS total_kopecks
FROM operations
WHERE status_code = 'completed'
GROUP BY operation_date, type_code;
