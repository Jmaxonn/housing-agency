INSERT INTO property_types (code, name) VALUES
    ('apartment', 'Квартира'), ('house', 'Дом'), ('room', 'Комната');

INSERT INTO client_types (code, name) VALUES
    ('buyer', 'Покупатель'), ('seller', 'Продавец'),
    ('tenant', 'Арендатор'), ('landlord', 'Арендодатель');

INSERT INTO operation_types (code, name) VALUES
    ('sale', 'Продажа'), ('rent', 'Аренда');

INSERT INTO operation_statuses (code, name) VALUES
    ('planned', 'Планируется'), ('completed', 'Завершена'), ('cancelled', 'Отменена');
