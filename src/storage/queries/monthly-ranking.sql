-- Рейтинг за предыдущий календарный месяц. Параметр :as_of, например '2026-12-06'.
WITH totals AS (
    SELECT type_code, property_id, count(*) AS operation_count,
           sum(amount_kopecks) AS total_kopecks
    FROM operations
    WHERE status_code = 'completed'
      AND operation_date >= date(:as_of, 'start of month', '-1 month')
      AND operation_date < date(:as_of, 'start of month')
    GROUP BY type_code, property_id
), ranked AS (
    SELECT *, row_number() OVER (
        PARTITION BY type_code ORDER BY total_kopecks DESC, property_id
    ) AS position
    FROM totals
)
SELECT r.type_code, t.name AS type_name, r.position, r.property_id,
       p.full_address AS address, r.operation_count, r.total_kopecks
FROM ranked AS r
JOIN v_property_register AS p ON p.id = r.property_id
JOIN operation_types AS t ON t.code = r.type_code
WHERE r.position <= 5
ORDER BY r.type_code, r.position;
