# Plain SQL migrations

Migrations remain plain PostgreSQL/PostGIS SQL files. The active migration set
is in `Backend/migrations/`; those files are executed through
`src/db/migrate.ts` or the existing migration script. Do not edit applied
migrations. Add the next numbered file in `Backend/migrations/`.
