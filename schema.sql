CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, digest text NOT NULL
);
CREATE TABLE IF NOT EXISTS seats (
 id text PRIMARY KEY, price integer NOT NULL, owner uuid REFERENCES users,
 expires bigint, ticket text,
 CHECK ((expires IS NULL OR (owner IS NOT NULL AND ticket IS NULL))
 AND (owner IS NULL OR expires IS NOT NULL OR ticket IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS by_owner ON seats(owner);
INSERT INTO seats(id,price,ticket)
SELECT chr(65+i)||j, CASE WHEN i<2 THEN 2499 WHEN i<6 THEN 1499 ELSE 799 END,
 CASE WHEN (i*17+j*7)%13<3 THEN 'demo' END
FROM generate_series(0,7) i CROSS JOIN generate_series(1,14) j
ON CONFLICT DO NOTHING;
