-- Дневная сводка. Параметр :day, например '2026-11-02'.
SELECT d.operation_date, d.type_code, t.name AS type_name,
       d.operation_count, d.total_kopecks
FROM v_daily_completed_operations AS d
JOIN operation_types AS t ON t.code = d.type_code
WHERE d.operation_date = :day
ORDER BY d.type_code;
