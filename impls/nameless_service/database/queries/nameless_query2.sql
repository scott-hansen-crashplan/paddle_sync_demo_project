COPY (
    SELECT
        le.nameless_column,
        le.nameless_column,
        le.nameless_column,
        le.nameless_column AS alias,
        le.nameless_column,
        le.nameless_column ->> 'nameless_bson_field' AS alias,
        c.nameless_column,
        l.nameless_column,
        le.nameless_column ->> 'nameless_bson_field' AS alias
    FROM
        nameless_table1 le
--     Get extra info from other tables for QA, not critical if no match
    LEFT JOIN
        nameless_table c ON (c.nameless_column = le.nameless_column)
    LEFT JOIN
        nameless_table l ON (l.nameless_column = c.nameless_column)
    WHERE
        le.nameless_column ->> 'nameless_bson_field' IS NOT NULL
        AND le.nameless_column ->> 'nameless_bson_field' <> ''
        AND le.nameless_column ->> 'nameless_bson_field' IS NOT NULL
        AND le.nameless_column ->> 'nameless_bson_field' <> ''
    ORDER BY
        le.nameless_column DESC
)
TO STDOUT WITH (FORMAT CSV, HEADER TRUE);