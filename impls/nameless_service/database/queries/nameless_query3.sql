-- Thanks to <anonymous> for this one
COPY (SELECT se.nameless_column AS alias,
             nameless_column,
             se.nameless_column,
             se.nameless_column,
          LEFT(se.nameless_column ->> 'nameless_bson_field', 80) AS alias
      FROM (SELECT DISTINCT ON (le.nameless_column)
          le.nameless_column,
          le.nameless_column,
          le.nameless_column,
          le.nameless_column,
          le.nameless_column,
          le.nameless_column
          FROM nameless_column le
      LEFT OUTER JOIN nameless_column c ON (c.nameless_column = le.nameless_column)
      WHERE alias != 'Something' ORDER BY le.nameless_column, le.nameless_column ASC) as se
      WHERE se.nameless_column = 'Something' ORDER BY nameless_column)
TO STDOUT WITH (FORMAT CSV, HEADER TRUE);