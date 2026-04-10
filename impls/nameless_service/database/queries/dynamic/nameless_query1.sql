COPY (
    SELECT
      nameless_column,
      nameless_column,
      nameless_column,
      nameless_column,
      nameless_column,
      nameless_column ->> 'nameless_bson_field' AS alias,
      nameless_column ->> 'nameless_bson_field' AS alias
    FROM
      nameless_table
    WHERE
      alias ->> 'nameless_bson_field' = '$SUB_ID'
    ORDER BY
        nameless_column DESC -- This is important, must delete newer nameless_columns first
) TO STDOUT WITH (FORMAT CSV, HEADER TRUE);