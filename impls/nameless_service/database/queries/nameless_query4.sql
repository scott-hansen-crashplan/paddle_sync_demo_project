COPY (SELECT
    nameless_column,
    nameless_column,
    nameless_column ->> 'nameless_bson_field' AS alias
FROM
    nameless_table
WHERE
    alias ->> 'nameless_bson_field' = 'Something'
ORDER BY
    alias ASC)
TO STDOUT WITH (FORMAT CSV, HEADER TRUE);